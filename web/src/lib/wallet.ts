"use client";

import type { Transaction, VersionedTransaction } from "@solana/web3.js";
import { createStore } from "./store";
import {
  createInstantWallet,
  getTradeWalletState,
  importInstantWallet,
  INSTANT_WALLET_ID,
  type InstantWalletRecord,
  loadInstantWallet,
  migrateLegacyPlaintextWallet,
  removeEncryptedTradeWallet,
  signWithSecret,
  subscribeTradeWallet,
  TradeWalletPasscodeError,
  unlockTradeWallet,
} from "./trade-wallet";

type Key = { toString(): string };

// A wallet extension that injects itself into the page.
type InjectedWallet = {
  publicKey?: Key | null;
  isConnected?: boolean;
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey?: Key } | void>;
  disconnect(): Promise<void>;
  /** Signs without sending. The wallet may hand back a new transaction object. */
  signTransaction?<T>(transaction: T): Promise<T>;
  /** The same for several transactions, which the wallet shows as one request. */
  signAllTransactions?<T>(transactions: T[]): Promise<T[]>;
  /** Signs a text, which moves nothing. */
  signMessage?(message: Uint8Array, display?: "utf8"): Promise<{ signature: Uint8Array } | Uint8Array>;
  on?(event: string, handler: (...args: unknown[]) => void): void;
};

// A wallet that announces itself to the page instead of putting itself into it (the Wallet
// Standard), as far as this site uses one. MetaMask's Solana accounts are reached this way only.
type StandardAccount = { address: string; chains: readonly string[] };
type StandardWallet = {
  name: string;
  chains: readonly string[];
  accounts: readonly StandardAccount[];
  features: {
    "standard:connect"?: { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly StandardAccount[] }> };
    "standard:disconnect"?: { disconnect(): Promise<void> };
    "standard:events"?: {
      on(event: "change", listener: (changed: { accounts?: readonly StandardAccount[] }) => void): () => void;
    };
    "solana:signTransaction"?: {
      supportedTransactionVersions?: readonly (number | "legacy")[];
      signTransaction(
        ...inputs: { account: StandardAccount; transaction: Uint8Array; chain: string }[]
      ): Promise<{ signedTransaction: Uint8Array }[]>;
    };
    "solana:signMessage"?: {
      signMessage(...inputs: { account: StandardAccount; message: Uint8Array }[]): Promise<{ signature: Uint8Array }[]>;
    };
  };
};

const onSolana = (chain: string) => chain.startsWith("solana:");
/** The name the Wallet Standard gives Solana's main network. */
const MAINNET = "solana:mainnet";
const chainOf = ({ chains }: StandardAccount) => (chains.includes(MAINNET) ? MAINNET : (chains.find(onSolana) ?? MAINNET));
/** How long a wallet is given to bring back the session of an earlier visit. */
const SESSION_MS = 2_500;

/** The wallets that have announced themselves to this page. */
const announced: StandardWallet[] = [];
const adapted = new WeakMap<StandardWallet, InjectedWallet>();

/** An announced wallet in the shape of an injected one, so that the rest of this file knows one kind. */
function adapt(standard: StandardWallet): InjectedWallet {
  const made = adapted.get(standard);
  if (made) return made;

  let account: StandardAccount | null = null;
  const handlers: Array<(...args: unknown[]) => void> = [];
  const ofSolana = (accounts: readonly StandardAccount[] | undefined) =>
    accounts?.find((one) => one.chains.some(onSolana)) ?? null;
  const key = (): Key | null => {
    const address = account?.address;
    return address ? { toString: () => address } : null;
  };
  /** The account of a session the wallet still has with this site, once the wallet has brought it back. */
  const session = () =>
    new Promise<StandardAccount | null>((resolve) => {
      const until = Date.now() + SESSION_MS;
      const look = () => {
        const found = ofSolana(standard.accounts);
        if (found || Date.now() > until) resolve(found);
        else setTimeout(look, 100);
      };
      look();
    });

  try {
    standard.features["standard:events"]?.on("change", ({ accounts }) => {
      if (!accounts) return;
      account = ofSolana(accounts);
      for (const handler of handlers) handler(key());
    });
  } catch {
    // A wallet that reports no changes: its account stays as it was connected.
  }

  const shaped: InjectedWallet = {
    get publicKey() {
      return key();
    },
    async connect(options) {
      if (options?.onlyIfTrusted) {
        // Asked quietly, the wallet is only looked at: not every wallet keeps its window shut
        // when it is asked to connect without one.
        account = await session();
        if (!account) throw new Error("The wallet has no session with this site");
      } else {
        const connecting = standard.features["standard:connect"];
        if (!connecting) throw new Error("The wallet cannot connect");
        const { accounts } = await connecting.connect();
        account = ofSolana(accounts) ?? ofSolana(standard.accounts);
        if (!account) throw new Error("The wallet named no Solana account");
      }
      return { publicKey: key() ?? undefined };
    },
    async disconnect() {
      account = null;
      await standard.features["standard:disconnect"]?.disconnect();
    },
    async signTransaction<T>(transaction: T): Promise<T> {
      return (await shaped.signAllTransactions!([transaction]))[0];
    },
    async signAllTransactions<T>(transactions: T[]): Promise<T[]> {
      const signing = standard.features["solana:signTransaction"];
      const signer = account;
      if (!signing || !signer) throw new Error("The wallet cannot sign transactions");
      const web3 = await import("@solana/web3.js");
      // Such a wallet takes transactions as bytes and hands bytes back.
      const versioned = (transaction: T) => transaction instanceof web3.VersionedTransaction;
      const inputs = transactions.map((transaction) => {
        if (!versioned(transaction) && !(transaction instanceof web3.Transaction)) throw new Error("Not a transaction");
        const bytes = versioned(transaction)
          ? (transaction as VersionedTransaction).serialize()
          : (transaction as Transaction).serialize({ requireAllSignatures: false, verifySignatures: false });
        return { account: signer, transaction: bytes, chain: chainOf(signer) };
      });
      const signed = await signing.signTransaction(...inputs);
      if (signed.length < transactions.length) throw new Error("The wallet signed nothing");
      return transactions.map((transaction, i) => {
        const answer = new Uint8Array(signed[i].signedTransaction);
        return (versioned(transaction) ? web3.VersionedTransaction.deserialize(answer) : web3.Transaction.from(answer)) as T;
      });
    },
    async signMessage(message) {
      const signing = standard.features["solana:signMessage"];
      if (!signing || !account) throw new Error("The wallet cannot sign a text");
      return (await signing.signMessage({ account, message }))[0];
    },
    on(event, handler) {
      if (event === "accountChanged") handlers.push(handler);
    },
  };
  adapted.set(standard, shaped);
  return shaped;
}

/** An announced wallet of that name that holds Solana accounts and signs for them. */
function announcedAs(name: string): InjectedWallet | undefined {
  const standard = announced.find(
    (one) =>
      typeof one?.name === "string" &&
      one.name.startsWith(name) &&
      one.chains.some(onSolana) &&
      one.features["standard:connect"] !== undefined &&
      one.features["solana:signTransaction"] !== undefined,
  );
  return standard && adapt(standard);
}

type WalletWindow = Window & {
  phantom?: { solana?: InjectedWallet };
  solflare?: InjectedWallet;
  backpack?: { solana?: InjectedWallet } | InjectedWallet;
  solana?: InjectedWallet;
};

type Known = {
  id: string;
  name: string;
  /** The wallet's own logo, a file in `public/wallets`. */
  logo: string;
  /** Whether that logo is a mark without a tile of its own. */
  bare?: boolean;
  /** Where the wallet can be had. */
  url: string;
  /** Opens a page inside the wallet's app on a phone, where the wallet can sign for it. */
  app: (page: string, site: string) => string;
  /** The wallet as it puts itself into the page, or as it has announced itself. */
  find: (page: WalletWindow) => InjectedWallet | undefined;
  /** How the wallet marks itself in the place several wallets share, if it goes there. */
  mark?: "isPhantom" | "isSolflare" | "isBackpack";
};

// The wallets the window names, in its order.
const KNOWN: Known[] = [
  {
    id: "phantom",
    name: "Phantom",
    logo: "/wallets/phantom.png",
    url: "https://phantom.com/download",
    app: (page, site) => `https://phantom.app/ul/browse/${page}?ref=${site}`,
    find: (page) => page.phantom?.solana,
    mark: "isPhantom",
  },
  {
    id: "metamask",
    name: "MetaMask",
    logo: "/wallets/metamask.png",
    bare: true,
    url: "https://metamask.io/download",
    app: (page) => `https://metamask.app.link/dapp/${decodeURIComponent(page).replace(/^https?:\/\//, "")}`,
    find: () => announcedAs("MetaMask"),
  },
  {
    id: "solflare",
    name: "Solflare",
    logo: "/wallets/solflare.png",
    url: "https://solflare.com/download",
    app: (page, site) => `https://solflare.com/ul/v1/browse/${page}?ref=${site}`,
    find: (page) => page.solflare,
    mark: "isSolflare",
  },
  {
    id: "backpack",
    name: "Backpack",
    logo: "/wallets/backpack.png",
    bare: true,
    url: "https://backpack.app/download",
    app: (page, site) => `https://backpack.app/ul/v1/browse/${page}?ref=${site}`,
    find: (page) =>
      page.backpack && "solana" in page.backpack ? page.backpack.solana : (page.backpack as InjectedWallet | undefined),
    mark: "isBackpack",
  },
];

/** A wallet that sits where Solana wallets used to put themselves and is none of the named ones. */
const UNNAMED = { id: "browser", name: "Browser wallet" };

/** A wallet the visitor can choose. */
export type WalletOption = {
  id: string;
  name: string;
  /** The wallet's logo. Null for a wallet the site does not know by name. */
  logo: string | null;
  /** Whether the logo is a mark without a tile of its own. */
  bare: boolean;
  /** Whether the wallet is in this browser. One that is not leads to where it can be had. */
  installed: boolean;
  url: string;
};

/** The page that is open, inside the app of a wallet. */
export function insideApp(id: string): string | null {
  const known = KNOWN.find((one) => one.id === id);
  return known ? known.app(encodeURIComponent(location.href), encodeURIComponent(location.origin)) : null;
}

export type WalletDialogView = "default" | "instant" | "fund";
export type WalletMode = "instant" | "external";

export type WalletState = {
  address: string | null;
  /** The connected wallet, by the id the window knows it under, or `INSTANT_WALLET_ID` in instant mode. */
  walletId: string | null;
  /** Whether the local Instant Trade Wallet is currently the active signer. */
  instant: boolean;
  /** Address of the local Instant Trade Wallet stored in this browser, if any. */
  instantAddress: string | null;
  /** Address of the linked external browser extension wallet, if any. */
  externalAddress: string | null;
  /** Id of the linked external browser extension wallet, if any. */
  externalWalletId: string | null;
  /** The wallet that was asked to connect and has not answered yet. */
  connecting: string | null;
  /** Whether the wallet window is open: the wallets to choose from, or the connected one. */
  open: boolean;
  /** Active view inside the wallet dialog. */
  dialogView: WalletDialogView;
  /** The wallet that said no last. */
  refused: string | null;
  /** The Instant Wallet that was just removed, until the window closes or shows something else. */
  removed: { address: string; backedUp: boolean } | null;
};

export const wallet = createStore<WalletState>({
  address: null,
  walletId: null,
  instant: false,
  instantAddress: null,
  externalAddress: null,
  externalWalletId: null,
  connecting: null,
  open: false,
  dialogView: "default",
  refused: null,
  removed: null,
});

const options = createStore<{ list: WalletOption[] }>({ list: [] });

/** The wallets that are in this browser, by id. */
function injected(): Map<string, InjectedWallet> {
  const found = new Map<string, InjectedWallet>();
  if (typeof window === "undefined") return found;
  const page = window as WalletWindow;
  for (const known of KNOWN) {
    const provider = known.find(page);
    if (provider && typeof provider.connect === "function") found.set(known.id, provider);
  }
  // The shared place often holds one of the named wallets again.
  const shared = page.solana;
  if (shared && typeof shared.connect === "function") {
    const named = KNOWN.some(
      (known) =>
        found.get(known.id) === shared || (known.mark !== undefined && shared[known.mark] === true && found.has(known.id)),
    );
    if (!named) found.set(UNNAMED.id, shared);
  }
  return found;
}

/** The wallets in the window's own order, whichever of them are in the browser. */
function detect(): WalletOption[] {
  const found = injected();
  const list: WalletOption[] = KNOWN.map((known) => ({
    id: known.id,
    name: known.name,
    logo: known.logo,
    bare: known.bare === true,
    installed: found.has(known.id),
    url: known.url,
  }));
  if (found.has(UNNAMED.id)) list.push({ ...UNNAMED, logo: null, bare: false, installed: true, url: "" });
  return list;
}

let listening = false;

/** Looks which wallets are in the browser. A wallet may arrive after the page, so this is asked again. */
export function findWallets(): void {
  if (!listening && typeof window !== "undefined") {
    listening = true;
    // A wallet announces itself to the page (the Wallet Standard). One that is there already
    // answers the call below, one that arrives later calls by itself.
    const registry = Object.freeze({
      register: (...wallets: StandardWallet[]) => {
        for (const one of wallets) if (one && !announced.includes(one)) announced.push(one);
        findWallets();
        void restoreWallet();
        return () => {};
      },
    });
    window.addEventListener("wallet-standard:register-wallet", (event) => {
      try {
        (event as CustomEvent<(api: typeof registry) => void>).detail(registry);
      } catch {
        // A wallet that announces itself some other way is not listed by its name.
      }
      findWallets();
    });
    try {
      window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: registry }));
    } catch {
      // No wallet was told: the ones that inject themselves are found all the same.
    }
    // A wallet may have been installed while the page was in the background.
    window.addEventListener("focus", () => findWallets());
  }
  const list = detect();
  const before = options.get().list;
  const same =
    list.length === before.length &&
    list.every((option, index) => option.id === before[index]?.id && option.installed === before[index]?.installed);
  if (!same) options.set({ list });
}

/** What the active wallet is called. */
export const walletName = (): string => {
  const { instant, walletId } = wallet.get();
  return instant ? "The Blood Instant Wallet" : (detect().find(({ id }) => id === walletId && id !== UNNAMED.id)?.name ?? "Your wallet");
};

/** The wallets to choose from, as `findWallets` last saw them. */
export function useWalletOptions(): WalletOption[] {
  return options.use().list;
}

// The browser remembers which external wallet and mode were last used, so the next visit picks them up again.
const REMEMBERED = "wallet";
const REMEMBERED_MODE = "blood.walletMode";

function remember(id: string | null): void {
  try {
    if (id) localStorage.setItem(REMEMBERED, id);
    else localStorage.removeItem(REMEMBERED);
  } catch {
    // A browser that keeps nothing: the wallet is chosen again next time.
  }
}

function remembered(): string | null {
  try {
    return localStorage.getItem(REMEMBERED);
  } catch {
    return null;
  }
}

function rememberMode(mode: WalletMode | null): void {
  try {
    if (mode) localStorage.setItem(REMEMBERED_MODE, mode);
    else localStorage.removeItem(REMEMBERED_MODE);
  } catch {
    // Storage unavailable: mode resets on the next visit.
  }
}

function rememberedMode(): WalletMode | null {
  try {
    const saved = localStorage.getItem(REMEMBERED_MODE);
    return saved === "instant" || saved === "external" ? saved : null;
  } catch {
    return null;
  }
}

/** The linked external browser extension wallet. */
let active: InjectedWallet | null = null;
let externalAddress: string | null = null;
let externalWalletId: string | null = null;

const watched = new WeakSet<InjectedWallet>();

/**
 * Single source of truth for the active unlocked Instant Trade Wallet.
 * Always reads live from `trade-wallet.ts` and verifies the address matches the active vault state;
 * NEVER caches a stale copy in `wallet.ts`.
 */
function getActiveInstantRecord(): InstantWalletRecord | null {
  const vaultState = getTradeWalletState();
  if (vaultState.status !== "unlocked" || !vaultState.publicKey) return null;
  const record = loadInstantWallet();
  if (!record) return null;
  if (record.address !== vaultState.publicKey) return null;
  if (record.secret.every((byte) => byte === 0)) return null;
  return record;
}

/** Derives the active wallet state cleanly from the live trade-wallet vault, external wallet state, and preferred mode. */
function syncState(modePref?: WalletMode, extra?: Partial<WalletState>): void {
  const current = wallet.get();
  const desired: WalletMode =
    modePref ?? (current.instant ? "instant" : current.address ? "external" : rememberedMode() ?? (remembered() ? "external" : "instant"));
  const instantAddr = getActiveInstantRecord()?.address ?? null;
  const extAddr = externalAddress;
  const extId = externalWalletId;

  let address: string | null = null;
  let walletId: string | null = null;
  let instant = false;

  if (desired === "instant" && instantAddr) {
    address = instantAddr;
    walletId = INSTANT_WALLET_ID;
    instant = true;
  } else if (extAddr && extId) {
    address = extAddr;
    walletId = extId;
    instant = false;
  } else if (instantAddr) {
    address = instantAddr;
    walletId = INSTANT_WALLET_ID;
    instant = true;
  }

  wallet.set({
    ...(instantAddr ? { removed: null } : {}),
    ...extra,
    address,
    walletId,
    instant,
    instantAddress: instantAddr,
    externalAddress: extAddr,
    externalWalletId: extId,
  });
}

// Keep `wallet` store strictly synchronized with every vault unlock, create, import, switch, migrate, lock, or removal.
subscribeTradeWallet(() => {
  syncState();
});

function watch(provider: InjectedWallet): void {
  if (watched.has(provider) || !provider.on) return;
  watched.add(provider);
  const gone = () => {
    if (active !== provider) return;
    active = null;
    externalAddress = null;
    externalWalletId = null;
    syncState();
  };
  provider.on("disconnect", gone);
  provider.on("accountChanged", (key) => {
    if (active !== provider) return;
    const address = key && typeof key === "object" && "toString" in key ? String(key) : null;
    if (address) {
      externalAddress = address;
      syncState();
    } else {
      gone();
    }
  });
}

function addressOf(provider: InjectedWallet, result: { publicKey?: Key } | void): string | null {
  return (result && result.publicKey ? result.publicKey : provider.publicKey)?.toString() ?? null;
}

// Whoever asked for a wallet waits here until one is connected or the window is closed.
let waiting: Array<(address: string | null) => void> = [];

function settle(address: string | null): void {
  const list = waiting;
  waiting = [];
  for (const resolve of list) resolve(address);
}

/** Opens the wallet window: the wallets to choose from, the connected one, or a specific Instant Wallet view. */
export function openWalletDialog(view?: WalletDialogView): void;
export function openWalletDialog(event: { preventDefault(): void }): void;
export function openWalletDialog(viewOrEvent?: WalletDialogView | { preventDefault(): void }): void {
  findWallets();
  const dialogView: WalletDialogView =
    viewOrEvent === "instant" || viewOrEvent === "fund" || viewOrEvent === "default" ? viewOrEvent : "default";
  wallet.set({ open: true, dialogView, refused: null, removed: null });
}

/** Closes the window. A wallet that was asked and has not answered is waited for no longer. */
export function closeWalletDialog(): void {
  wallet.set({ open: false, connecting: null, dialogView: "default", removed: null });
  settle(wallet.get().address);
}

/**
 * Asks for a wallet. Resolves to its address: at once when one is connected, otherwise after the
 * visitor has chosen one in the window. Resolves to null when the window is closed without one.
 */
export function connectWallet(view: WalletDialogView = "default"): Promise<string | null> {
  const current = wallet.get().address;
  if (current) return Promise.resolve(current);
  openWalletDialog(view);
  return new Promise((resolve) => waiting.push(resolve));
}

// Every question put to a wallet has a number, so that a refusal of an older question is told
// from the refusal of the last one.
let question = 0;
/** How often a wallet that has not answered is looked at: one may connect and never say so. */
const LOOK_MS = 400;

/**
 * Connects the external browser wallet the visitor chose in the window. A wallet may never answer:
 * its window stayed behind another one, or the wallet was restarted under the open page. So nothing
 * here waits for good. The visitor can choose the same wallet again, another one, or close the window.
 */
export async function chooseWallet(id: string): Promise<void> {
  const provider = injected().get(id);
  if (!provider) return;
  const mine = ++question;
  wallet.set({ connecting: id, refused: null });
  /** Whether the visitor still waits for this wallet. */
  const wanted = () => wallet.get().connecting === id;
  let look: ReturnType<typeof setInterval> | undefined;
  try {
    const address = await new Promise<string | null>((resolve, reject) => {
      provider.connect().then((result) => resolve(addressOf(provider, result)), reject);
      look = setInterval(() => {
        if (!wanted()) resolve(null);
        else if (provider.isConnected !== false && provider.publicKey) resolve(provider.publicKey.toString());
      }, LOOK_MS);
    });
    // An answer nobody waits for any more changes nothing.
    if (!wanted()) return;
    if (!address) throw new Error("The wallet named no account");
    const current = wallet.get();
    const stayInstant = current.instant && getActiveInstantRecord() !== null;
    const keepDialogOpen = stayInstant && current.dialogView !== "default";
    active = provider;
    externalAddress = address;
    externalWalletId = id;
    watch(provider);
    remember(id);
    if (stayInstant) {
      syncState("instant", {
        connecting: null,
        refused: null,
        ...(keepDialogOpen ? {} : { open: false, dialogView: "default" }),
      });
    } else {
      rememberMode("external");
      syncState("external", { connecting: null, refused: null, open: false, dialogView: "default" });
    }
    settle(wallet.get().address);
  } catch {
    // Only a no to the last question is the visitor's answer.
    if (mine !== question || !wanted()) return;
    wallet.set({ connecting: null, refused: id });
  } finally {
    clearInterval(look);
  }
}

/** Disconnects only the linked external browser extension wallet without deleting the local Instant Wallet. */
export async function disconnectExternalWallet(): Promise<void> {
  const provider = active;
  active = null;
  externalAddress = null;
  externalWalletId = null;
  remember(null);
  if (getActiveInstantRecord()) {
    rememberMode("instant");
    syncState("instant");
  } else {
    rememberMode(null);
    syncState("external");
  }
  try {
    await provider?.disconnect();
  } catch {
    // It is forgotten here either way.
  }
}

/** Disconnects the external browser wallet and closes the dialog, falling back cleanly to the local Instant Wallet if present. */
export async function disconnectWallet(): Promise<void> {
  const provider = active;
  active = null;
  externalAddress = null;
  externalWalletId = null;
  remember(null);
  if (getActiveInstantRecord()) {
    rememberMode("instant");
    syncState("instant", { open: false, connecting: null, dialogView: "default" });
  } else {
    rememberMode(null);
    syncState("external", { open: false, connecting: null, dialogView: "default" });
  }
  try {
    await provider?.disconnect();
  } catch {
    // It is forgotten here either way.
  }
}

const SWITCHED_ERROR = "Another wallet was chosen in the meantime. Try again.";

/**
 * Activates instant signing mode for the currently unlocked vault wallet.
 * If the vault is not yet unlocked, requires `passcode` to unlock, migrate, or create an encrypted wallet.
 */
export async function enableInstantWallet(passcode?: string): Promise<string> {
  let address = getActiveInstantRecord()?.address;
  if (!address) {
    if (typeof passcode !== "string") {
      throw new TradeWalletPasscodeError(
        "Unlock or create your encrypted Trade Wallet with a passcode first.",
      );
    }
    const vaultState = getTradeWalletState();
    const open =
      vaultState.status === "locked"
        ? unlockTradeWallet
        : vaultState.status === "legacy_unencrypted"
          ? migrateLegacyPlaintextWallet
          : createInstantWallet;
    const record = await open(passcode);
    // This copy of the key is nobody's: the open wallet has its own, which locking wipes.
    record.secret.fill(0);
    address = record.address;
  }
  const verified = getActiveInstantRecord();
  if (!verified || verified.address !== address) throw new Error(SWITCHED_ERROR);
  rememberMode("instant");
  syncState("instant", { connecting: null, refused: null });
  settle(verified.address);
  return verified.address;
}

/** Imports an existing secret key or encrypted backup with a required passcode, activates instant mode, and returns its address. */
export async function importAndEnableInstantWallet(secretInput: string, passcode: string): Promise<string> {
  const record = await importInstantWallet(secretInput, passcode);
  record.secret.fill(0);
  const verified = getActiveInstantRecord();
  if (!verified || verified.address !== record.address) throw new Error(SWITCHED_ERROR);
  rememberMode("instant");
  syncState("instant", { connecting: null, refused: null });
  settle(verified.address);
  return verified.address;
}

/** Switches seamlessly between instant and external signing modes without disconnecting the linked external wallet. */
export function setWalletMode(mode: WalletMode): void {
  if (mode === "instant") {
    if (!getActiveInstantRecord()) return;
    rememberMode("instant");
    syncState("instant");
    return;
  }
  if (!externalAddress || !active) return;
  rememberMode("external");
  syncState("external");
}

/** Removes the active (or specified) local Instant Trade Wallet without touching other saved wallets, falling back to external if connected. */
export function deleteInstantWallet(targetPublicKey?: string): void {
  const publicKey = targetPublicKey ?? getActiveInstantRecord()?.address ?? getTradeWalletState().publicKey;
  if (publicKey) {
    const state = getTradeWalletState();
    const removed = { address: publicKey, backedUp: state.publicKey === publicKey && state.backedUp };
    removeEncryptedTradeWallet(publicKey);
    wallet.set({ removed });
  }
  if (externalAddress && active) {
    rememberMode("external");
    syncState("external");
  } else {
    rememberMode(null);
    syncState("external");
  }
}

let restoring = false;

/** Syncs any unlocked local Instant Wallet and silently reconnects any remembered external wallet in parallel. */
export async function restoreWallet(): Promise<void> {
  const live = getActiveInstantRecord();
  if (live) {
    const savedMode = rememberedMode();
    const hasExternal = Boolean(remembered());
    const preferInstant = savedMode === "instant" || (!savedMode && !hasExternal);
    syncState(preferInstant ? "instant" : "external");
  } else {
    syncState();
  }

  const id = remembered();
  if (!id || restoring || externalAddress || active) return;
  const provider = injected().get(id);
  if (!provider) return;
  restoring = true;
  try {
    const address = addressOf(provider, await provider.connect({ onlyIfTrusted: true }));
    // The visitor may have connected an external wallet in the window in the meantime.
    if (!address || externalAddress || active || wallet.get().connecting) return;
    active = provider;
    externalAddress = address;
    externalWalletId = id;
    watch(provider);
    const savedMode = rememberedMode();
    const hasInstant = getActiveInstantRecord() !== null;
    const desired: WalletMode =
      savedMode === "instant" ? "instant" : savedMode === "external" ? "external" : hasInstant ? "instant" : "external";
    syncState(desired);
  } catch {
    // It trusts this site no longer: nothing to restore.
  } finally {
    restoring = false;
  }
}

/** Signs a transaction strictly with the linked external browser extension wallet. */
export async function signExternalTransaction<T>(transaction: T): Promise<T> {
  if (!active?.signTransaction) throw new Error("Connect an external wallet like Phantom first.");
  return active.signTransaction(transaction);
}

/** Has the linked external wallet sign a sentence. It moves nothing and costs nothing. */
export async function signSentence(words: string): Promise<Uint8Array> {
  if (!active?.signMessage) throw new Error("The wallet cannot sign a text");
  const signed = await active.signMessage(new TextEncoder().encode(words), "utf8");
  return signed instanceof Uint8Array ? signed : new Uint8Array(signed.signature);
}

function requireActiveInstantSigner(expectedAddress?: string | null): InstantWalletRecord {
  const state = getTradeWalletState();
  const record = getActiveInstantRecord();
  if (!record) {
    if (state.status === "locked") {
      throw new Error("Trade wallet is locked. Unlock with your passcode to sign.");
    }
    if (state.status === "legacy_unencrypted") {
      throw new Error("Set a passcode for your Instant Wallet first.");
    }
    throw new Error("Create or import an Instant Trade Wallet first.");
  }
  if (expectedAddress && record.address !== expectedAddress) throw new Error(SWITCHED_ERROR);
  return record;
}

/** Signs a transaction strictly with the active unlocked browser-local Instant Trade Wallet (zero popup). */
export async function signInstantTransaction<T>(transaction: T): Promise<T> {
  const record = requireActiveInstantSigner(wallet.get().instantAddress);
  return signWithSecret(transaction, record.secret);
}

/**
 * Has the active wallet sign a transaction and returns the signed one. In instant mode, signs locally
 * with zero popup using the verified active vault wallet; otherwise delegates to the linked external wallet.
 */
export async function signTransaction<T>(transaction: T): Promise<T> {
  const current = wallet.get();
  if (current.instant) {
    const record = requireActiveInstantSigner(current.address);
    return signWithSecret(transaction, record.secret);
  }
  if (!active?.signTransaction) throw new Error("The wallet cannot sign transactions");
  return active.signTransaction(transaction);
}

/**
 * Has the active wallet sign several transactions. In instant mode, signs all locally with zero popup
 * using the verified active vault wallet; otherwise uses the external wallet's batch signer or signs each in turn.
 */
export async function signTransactions<T>(transactions: T[]): Promise<T[]> {
  const current = wallet.get();
  if (current.instant) {
    const record = requireActiveInstantSigner(current.address);
    const signed: T[] = [];
    for (const transaction of transactions) signed.push(await signWithSecret(transaction, record.secret));
    return signed;
  }
  if (!active?.signTransaction) throw new Error("The wallet cannot sign transactions");
  if (transactions.length > 1 && active.signAllTransactions) return active.signAllTransactions(transactions);
  const signed: T[] = [];
  for (const transaction of transactions) signed.push(await active.signTransaction(transaction));
  return signed;
}


/** The announced wallet with the connected account in it, if it signs transactions of version 1. The older way into a wallet
 *  has no word for whether it does. */
function largeSigner() {
  const { instant, address } = wallet.get();
  if (instant || !address) return null;
  for (const { accounts, features } of announced) {
    const signing = features["solana:signTransaction"];
    const account = accounts.find((one) => one.address === address);
    if (account && signing?.supportedTransactionVersions?.includes(1)) return { signing, account };
  }
  return null;
}

/** Whether the active wallet signs transactions of version 1, which may be three times as long. Our own always does. */
export const signsLarge = (): boolean => wallet.get().instant || largeSigner() !== null;

/** Has the active wallet sign transactions that are written down already, all with one question. */
export async function signWritten(transactions: Uint8Array[]): Promise<Uint8Array[]> {
  const { close, isLarge, open } = await import("./pad/message.ts");
  const large = transactions.some(isLarge) ? largeSigner() : null;
  if (!large) return (await signTransactions(transactions.map(open))).map(close);
  const signed = await large.signing.signTransaction(...transactions.map((transaction) => ({ account: large.account, transaction, chain: chainOf(large.account) })));
  return signed.map(({ signedTransaction }) => new Uint8Array(signedTransaction));
}
