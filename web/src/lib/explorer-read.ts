// Pure Blood Explorer query classifier, program registry, and local-state / RPC data parsers.
// Kept free of `server-only` and `@solana/web3.js` so Node unit tests import it directly.

import { base58 } from "./base58.ts";
import { clientName } from "./clients.ts";
import { KNOWN_FUNDERS, type FunderKind, type NodeSafety } from "./forensics-read.ts";
import { plain, short } from "./format.ts";
import { MASK_KIND, ORIGIN, toMaskKindCode, toOriginCode } from "./trade-origin.ts";

export type { FunderKind, NodeSafety };

export type ExplorerQueryKind = "slot" | "tx" | "address" | "search";
export type ExplorerTxStatus = "ok" | "failed" | "unknown";

const SLOT_RE = /^\d{1,12}$/;
const TX_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const MEMO_V1_PROGRAM = "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo";
const MEMO_V2_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const LAMPORTS_PER_SOL = 1_000_000_000;
const FUNDING_MIN_SOL = 0.001;
const MAX_AMOUNT = 1e24;
const MAX_USD = 1e15;

const PROGRAM_LABELS: ReadonlyMap<string, string> = new Map<string, string>([
  // Native & core Solana programs
  [SYSTEM_PROGRAM, "System Program"],
  [TOKEN_PROGRAM, "SPL Token"],
  [TOKEN_2022_PROGRAM, "Token-2022"],
  [ATA_PROGRAM, "Associated Token"],
  [COMPUTE_BUDGET_PROGRAM, "Compute Budget"],
  [MEMO_V1_PROGRAM, "Memo v1"],
  [MEMO_V2_PROGRAM, "Memo v2"],
  ["metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s", "Metaplex Metadata"],
  ["AddressLookupTab1e1111111111111111111111111", "Address Lookup Table"],
  ["Vote111111111111111111111111111111111111111", "Vote Program"],
  ["Stake11111111111111111111111111111111111111", "Stake Program"],
  ["Ed25519SigVerify111111111111111111111111111", "Ed25519"],
  ["KeccakSecp256k11111111111111111111111111111", "Secp256k1"],
  ["Secp256r1SigVerify1111111111111111111111111", "Secp256r1"],
  ["BPFLoaderUpgradeab1e11111111111111111111111", "BPF Upgradeable Loader"],
  ["BPFLoader2111111111111111111111111111111111", "BPF Loader v2"],
  ["BPFLoader1111111111111111111111111111111111", "BPF Loader v1"],
  ["LoaderV411111111111111111111111111111111111", "Loader v4"],
  ["NativeLoader1111111111111111111111111111111", "Native Loader"],
  ["Config1111111111111111111111111111111111111", "Config Program"],

  // Launchpads, AMMs, and DEX venues
  [PUMP_PROGRAM, "pump.fun"],
  ["pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA", "PumpSwap"],
  ["pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ", "pump.fun Fees"],
  ["MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e", "pump.fun Mayhem"],
  ["PLafnwrJGwLXdytfQE37dTrVnjRii9gbGUkt88ioFqm", "Blood AMM"],
  ["675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", "Raydium AMM v4"],
  ["5quBtoiQqxF9Jv6KYKctB59NT3gtJD2Y65kdnB1Uev3h", "Raydium Stable"],
  ["CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", "Raydium CPMM"],
  ["CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", "Raydium CLMM"],
  ["routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS", "Raydium Route"],
  ["LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj", "Raydium LaunchLab"],
  ["cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG", "Meteora DAMM v2"],
  ["LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", "Meteora DLMM"],
  ["Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB", "Meteora Pools"],
  ["dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN", "Meteora DBC"],
  ["whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", "Orca Whirlpool"],
  ["PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY", "Phoenix"],
  ["opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb", "OpenBook v2"],
  ["MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG", "Moonshot"],
  ["boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4", "Boop"],

  // Trading terminals, routers, aggregators, and guards
  ["FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9", "Axiom"],
  ["VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4", "Axiom Vault"],
  ["BSfD6SHZigAfDWSjzD5Q41jw8LmKwtmjskPH9XW1mrRW", "Photon"],
  ["b1oomGGqPKGD6errbyfbVMBuzSC8WtAAYo8MwNafWW1", "Bloom"],
  ["term9YPb9mzAsABaqN71A4xdbxHmpBNZavpBiQKZzN3", "Padre"],
  ["9Fox6i7oT8p4qHn76Qj3dks8RRMGsXQyfMSBScA5yVyX", "Padre"],
  ["MaestroAAe9ge5HTc64VbBQZ6fP77pwvrhM8i1XWSAx", "Maestro"],
  ["NoVA1TmDUqksaj2hB1nayFkPysjJbFiU76dT4qPw2wm", "Nova"],
  ["BANANAjs7FJiPQqJTGFzkZJndT9o7UmKiYYGaJz6frGu", "Banana Gun"],
  ["6m2CDdhRgxpH4WjvdzxAYbGxwdGUz5MziiL5jek2kBma", "OKX DEX"],
  ["HV1KXxWFaSeriyFvXyx48FqG9BoFbfinB8njCJonqP7K", "OKX Router"],
  ["DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH", "DFlow"],
  ["L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95", "Lighthouse"],
  ["JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "Aggregator v6"],
  ["JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB", "Aggregator v4"],
  ["DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M", "DCA Program"],
  ["jupoNjAxXgZ4rjzxzPMP4oxduvQsQtZzyknqvzYNrNu", "Limit Order v1"],
  ["j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X", "Limit Order v2"],
]);

const DEX_AND_ROUTER_PROGRAMS = new Set<string>([
  PUMP_PROGRAM,
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "PLafnwrJGwLXdytfQE37dTrVnjRii9gbGUkt88ioFqm",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "5quBtoiQqxF9Jv6KYKctB59NT3gtJD2Y65kdnB1Uev3h",
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  "routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS",
  "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj",
  "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB",
  "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN",
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY",
  "opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb",
  "MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG",
  "boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4",
  "FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9",
  "BSfD6SHZigAfDWSjzD5Q41jw8LmKwtmjskPH9XW1mrRW",
  "b1oomGGqPKGD6errbyfbVMBuzSC8WtAAYo8MwNafWW1",
  "term9YPb9mzAsABaqN71A4xdbxHmpBNZavpBiQKZzN3",
  "9Fox6i7oT8p4qHn76Qj3dks8RRMGsXQyfMSBScA5yVyX",
  "MaestroAAe9ge5HTc64VbBQZ6fP77pwvrhM8i1XWSAx",
  "NoVA1TmDUqksaj2hB1nayFkPysjJbFiU76dT4qPw2wm",
  "BANANAjs7FJiPQqJTGFzkZJndT9o7UmKiYYGaJz6frGu",
  "6m2CDdhRgxpH4WjvdzxAYbGxwdGUz5MziiL5jek2kBma",
  "HV1KXxWFaSeriyFvXyx48FqG9BoFbfinB8njCJonqP7K",
  "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
  "JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB",
]);

const BOILERPLATE_PROGRAMS = new Set<string>([
  COMPUTE_BUDGET_PROGRAM,
  ATA_PROGRAM,
  MEMO_V1_PROGRAM,
  MEMO_V2_PROGRAM,
  "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95",
]);

export interface ExplorerBlockRow {
  slot: number;
  parent: number | null;
  at: number | null;
  lateMs: number | null;
  txCount: number | null;
  ran: number | null;
  passed: number | null;
  execUs: number | null;
  births: number;
  swaps: number;
  fundings: number;
  maskedCount: number;
  hash: string | null;
  leader: string | null;
  leaderName: string | null;
  shreds: number | null;
  signatures: number | null;
  source: "blood" | "rpc";
}

export interface ExplorerTxSummary {
  sig: string;
  slot: number | null;
  at: number | null;
  ok: boolean | null;
  status: ExplorerTxStatus;
  execVerified?: boolean;
  kind: "buy" | "sell" | "create" | "funding" | "transfer" | "other";
  signer: string | null;
  mint: string | null;
  symbol: string | null;
  sol: number | null;
  usd: number | null;
  origin: number;
  masked: number;
  maskKind: number;
  units: number | null;
  fee: number | null;
}

export interface ExplorerFundingEdge {
  wallet: string;
  funder: string;
  funderLabel: string | null;
  funderKind: FunderKind | null;
  sol: number;
  at: number | null;
  slot: number | null;
}

export interface ExplorerOverviewData {
  at: number;
  solPrice: number | null;
  slot: number;
  /** Null here and below if the one who counts them has not answered. */
  passedBlocks: number | null;
  missedBlocks: number | null;
  nodes: number | null;
  svmReady: boolean;
  svmCoins: number | null;
  svmTrades: number | null;
  svmFunders: number | null;
  svmMeanUs: number | null;
  /** Every account there is on Solana, and how many of them hold a token: our state server has them all. */
  accounts: number | null;
  tokenAccounts: number | null;
  blocks: ExplorerBlockRow[];
  txs: ExplorerTxSummary[];
  fundings: ExplorerFundingEdge[];
}

export interface ExplorerBlockDetailData {
  block: ExplorerBlockRow;
  txs: ExplorerTxSummary[];
}

export type ExplorerBlockData = ExplorerBlockDetailData;

export interface ExplorerBalanceDelta {
  account: string;
  before: number;
  after: number;
  delta: number;
  mint?: string;
  symbol?: string | null;
  owner?: string | null;
}

export interface ExplorerInstructionSummary {
  program: string;
  programName: string | null;
  type: string | null;
  accounts: string[];
}

export interface ExplorerTxDetailData {
  sig: string;
  slot: number | null;
  at: number | null;
  ok: boolean | null;
  status: ExplorerTxStatus;
  execVerified?: boolean;
  /** How it ended was read out of the chain's public block archive. Our engine did not run it. */
  archived?: boolean;
  err: string | null;
  source: "blood" | "blood+rpc" | "rpc";
  kind: ExplorerTxSummary["kind"];
  signer: string | null;
  mint: string | null;
  symbol: string | null;
  name: string | null;
  sol: number | null;
  usd: number | null;
  tokens: number | null;
  priceUsd: number | null;
  origin: number;
  masked: number;
  maskKind: number;
  program: string | null;
  programName: string | null;
  fee: number | null;
  units: number | null;
  accountCount: number | null;
  ixCount: number | null;
  funder: string | null;
  funderLabel: string | null;
  solChanges: ExplorerBalanceDelta[];
  tokenChanges: ExplorerBalanceDelta[];
  instructions: ExplorerInstructionSummary[];
  logs: string[];
  signers?: string[];
  programs?: string[];
}

export type ExplorerTxData = ExplorerTxDetailData;

export interface ExplorerAddressPosition {
  mint: string;
  symbol: string;
  name: string;
  /** Null if the wallet has more accounts than our list, and this coin is not among them. */
  amount: number | null;
  /** Null if the coin has no price that anybody knows, and then nobody knows the gain either. */
  worthUsd: number | null;
  boughtUsd: number;
  soldUsd: number;
  pnlUsd: number | null;
  buys: number;
  sells: number;
  early: boolean;
  firstSlot: number | null;
  received: number;
}

export interface ExplorerAddressTrade {
  sig: string;
  mint: string;
  symbol: string;
  at: number;
  buy: boolean;
  sol: number;
  usd: number;
  tokens: number;
  priceUsd: number;
  origin: number;
  masked: number;
  maskKind: number;
}

export interface ExplorerNvmeToken {
  pubkey: string;
  mint: string;
  amountRaw: string;
  decimals: number;
  uiAmount: number;
  uiAmountString: string;
  program: "spl-token" | "token-2022";
  symbol: string | null;
  name: string | null;
  priceUsd: number | null;
  valueUsd: number | null;
}

export interface ExplorerNvmeSignature {
  signature: string;
  slot: number;
  /** Unix timestamp in seconds (null if unavailable). */
  blockTime: number | null;
  ok: boolean | null;
  status: ExplorerTxStatus;
  execVerified: boolean;
  err: string | null;
}

export interface ParsedStateAddressAccount {
  slot: number;
  known: boolean;
  sure: boolean;
  stale: boolean;
  changedSlot: number | null;
  account: NonNullable<ExplorerAddressData["account"]> | null;
  solBalance: number | null;
}

export interface ParsedStateAddressTokens {
  slot: number;
  complete: boolean;
  tokens: ExplorerNvmeToken[];
  emptyCount: number;
}

export interface ParsedStateAddressSignatures {
  slot: number;
  complete: boolean;
  indexedSince: number | null;
  signatures: ExplorerNvmeSignature[];
}

export interface ExplorerAddressData {
  address: string;
  kind: "wallet" | "mint" | "pool" | "program";
  source: "blood" | "blood+rpc" | "rpc";
  label: string | null;
  labelKind: FunderKind | null;
  solPrice: number | null;
  solBalance: number | null;
  account: {
    lamports: number;
    owner: string;
    ownerName: string | null;
    executable: boolean;
    dataLen: number;
  } | null;
  fundingChain: ExplorerFundingEdge[];
  fundedChildren: ExplorerFundingEdge[];
  mintInfo: {
    mint: string;
    name: string;
    symbol: string;
    maker: string | null;
    made: number | null;
    slot: number | null;
    priceUsd: number | null;
    supply: number | null;
    mcapUsd: number | null;
    holders: number | null;
    whole: boolean;
    bonded: number | null;
    pool: string | null;
    safety: NodeSafety | null;
  } | null;
  maker: { made: number; bonded: number } | null;
  stats: {
    coinsTraded: number;
    holdingsCount: number;
    buys: number;
    sells: number;
    boughtUsd: number;
    soldUsd: number;
    holdingsUsd: number;
    /** Null if one of the coins that are held has no price. */
    pnlUsd: number | null;
    earlyCount: number;
    hiddenSplitCount: number;
  };
  terminals: { code: number; count: number; maskedCount: number }[];
  maskEvents: { real: number; decoy: number; maskKind: number; count: number }[];
  positions: ExplorerAddressPosition[];
  trades: ExplorerAddressTrade[];
  rpcTokens: { mint: string; amount: number }[];
  nvmeTokens?: ExplorerNvmeToken[];
  nvmeTokensComplete?: boolean;
  nvmeSignatures?: ExplorerNvmeSignature[];
  /** False if Blood SVM did not answer: then nobody knows the trades, the positions and who was funded. */
  traced?: boolean;
  dataSource?: "blood-svm" | "blood-state" | "mixed";
  rpcCalls?: number;
}

type Raw = Record<string, unknown>;

const VALID_TX_KINDS = new Set<ExplorerTxSummary["kind"]>([
  "buy",
  "sell",
  "create",
  "funding",
  "transfer",
  "other",
]);

const VALID_FUNDER_KINDS = new Set<FunderKind>(["cex", "bridge", "mixer", "bot", "wallet"]);
const VALID_ADDRESS_KINDS = new Set<ExplorerAddressData["kind"]>(["wallet", "mint", "pool", "program"]);

function record(value: unknown): Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isAddress(value: unknown): value is string {
  return typeof value === "string" && ADDRESS_RE.test(value);
}

function isSig(value: unknown): value is string {
  return typeof value === "string" && TX_SIG_RE.test(value);
}

function isNonSystemAddress(value: unknown): value is string {
  return isAddress(value) && value !== SYSTEM_PROGRAM;
}

function finiteNumber(value: unknown, min = -MAX_AMOUNT, max = MAX_AMOUNT): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value >= min && value <= max ? value : null;
}

function finiteNonNeg(value: unknown, max = MAX_AMOUNT): number | null {
  return finiteNumber(value, 0, max);
}

function positiveNum(value: unknown, max = MAX_AMOUNT): number | null {
  const n = finiteNumber(value, 0, max);
  return n !== null && n > 0 ? n : null;
}

function positiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const n = Math.floor(value);
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

function nonNegIntOrNull(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const n = Math.floor(value);
  return Number.isSafeInteger(n) ? n : null;
}

function nonNegInt(value: unknown): number {
  return nonNegIntOrNull(value) ?? 0;
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = plain(value, max);
  return cleaned.length > 0 ? cleaned : null;
}

/** Normalizes Unix timestamps in seconds or milliseconds to milliseconds; 0 or invalid returns null. */
function toUnixMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value > 1e12 ? Math.round(value) : Math.round(value * 1000);
}

function round9(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1e9) / 1e9;
}

function round6(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1e6) / 1e6;
}

function parseLamports(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function coerceFunderKind(value: unknown): FunderKind | null {
  return typeof value === "string" && VALID_FUNDER_KINDS.has(value as FunderKind) ? (value as FunderKind) : null;
}

function coerceTxKind(value: unknown): ExplorerTxSummary["kind"] {
  if (typeof value === "number") return explorerKindName(value);
  if (typeof value === "string") {
    const low = value.trim().toLowerCase();
    if (low === "birth" || low === "launch") return "create";
    if (low === "fund") return "funding";
    if (VALID_TX_KINDS.has(low as ExplorerTxSummary["kind"])) return low as ExplorerTxSummary["kind"];
  }
  return "other";
}

function parseNodeSafetyObject(raw: unknown): NodeSafety | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = record(raw);
  if (typeof s.mintable !== "boolean" || typeof s.freezable !== "boolean") return null;
  const lockKind: "curve" | "burned" | null =
    s.lockKind === "curve" || s.lockKind === "burned" ? s.lockKind : null;
  const rawLocked = finiteNonNeg(s.locked, 100);
  return {
    mintable: s.mintable,
    freezable: s.freezable,
    mutable: typeof s.mutable === "boolean" ? s.mutable : null,
    transferFeePct: finiteNonNeg(s.transferFeePct, 100),
    permanentDelegate: s.permanentDelegate === true,
    transferHook: s.transferHook === true,
    defaultFrozen: s.defaultFrozen === true,
    closeAuthority: s.closeAuthority === true,
    lockKind,
    locked: lockKind !== null ? (rawLocked ?? 100) : null,
    lpMint: isAddress(s.lpMint) ? s.lpMint : null,
  };
}

/** Classifies a Blood Explorer search bar input into slot, tx signature, address, or token search. */
export function classifyExplorerQuery(input: string): { kind: ExplorerQueryKind; value: string } | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (value.length === 0) return null;
  if (SLOT_RE.test(value) && Number(value) > 0) return { kind: "slot", value };
  if (TX_SIG_RE.test(value)) return { kind: "tx", value };
  if (ADDRESS_RE.test(value)) return { kind: "address", value };
  if (value.length >= 1 && value.length <= 64) return { kind: "search", value };
  return null;
}

/** Maps well-known Solana native, DEX, launchpad, and terminal router program IDs to clean labels. */
export function programLabel(address: string): string | null {
  if (typeof address !== "string") return null;
  return PROGRAM_LABELS.get(address) ?? null;
}

/** Whether coins are traded with this program. */
export const isTrader = (program: string | null): boolean => program !== null && DEX_AND_ROUTER_PROGRAMS.has(program);

/** Converts Blood SVM explorer transaction kind codes into canonical ExplorerTxSummary kind names. */
export function explorerKindName(code: number): ExplorerTxSummary["kind"] {
  switch (code) {
    case 1:
      return "buy";
    case 2:
      return "sell";
    case 3:
      return "create";
    case 4:
      return "funding";
    case 5:
      return "transfer";
    default:
      return "other";
  }
}

export interface ExplorerLeaderSources {
  /** Prophet `/v1/schedule`, `/state/schedule`, or `/schedule` JSON payload. */
  schedule?: unknown;
  /** Explicit slot -> base58 leader pubkey lookup map. */
  slotLeaders?: ReadonlyMap<number, string> | Record<string, string>;
  /** Optional `getSlotLeaders(startSlot, limit)` slice (`string[]` or JSON-RPC `{ result: string[] }`). */
  slotLeadersRange?: { startSlot: number; leaders: unknown };
}

interface LeaderLookup {
  bySlot: Map<number, string>;
  byTurn: Map<number, string>;
}

interface LiveBlockMeta {
  slot: number;
  parent: number | null;
  at: number | null;
  lateMs: number | null;
  txCount: number | null;
  hash: string | null;
  leader: string | null;
  leaderName: string | null;
  shreds: number | null;
  signatures: number | null;
}

const SLOTS_PER_LEADER_TURN = 4;

function cleanLeaderKey(value: unknown): string | null {
  if (isNonSystemAddress(value)) return value;
  return null;
}

function parseBadge(badge: unknown): { leader: string | null; leaderName: string | null } {
  if (typeof badge === "string") {
    return { leader: cleanLeaderKey(badge), leaderName: null };
  }
  if (Array.isArray(badge)) {
    const leader = cleanLeaderKey(badge[1]) ?? cleanLeaderKey(badge[0]);
    const clientCode = typeof badge[2] === "number" && Number.isFinite(badge[2]) ? badge[2] : null;
    const leaderName = clientCode !== null && clientCode !== 65535 ? clientName(clientCode) : null;
    return { leader, leaderName };
  }
  if (badge && typeof badge === "object") {
    const obj = record(badge);
    const leader =
      cleanLeaderKey(obj.leader) ??
      cleanLeaderKey(obj.who) ??
      cleanLeaderKey(obj.pubkey) ??
      cleanLeaderKey(obj.key) ??
      cleanLeaderKey(obj.identity) ??
      cleanLeaderKey(obj.validator) ??
      cleanLeaderKey(obj.name);
    const clientCode = typeof obj.client === "number" && Number.isFinite(obj.client) ? obj.client : null;
    const explicitName = cleanText(obj.leaderName ?? obj.leader_name ?? obj.clientName ?? obj.client_name, 40);
    const leaderName =
      explicitName ?? (clientCode !== null && clientCode !== 65535 ? clientName(clientCode) : null);
    return { leader, leaderName };
  }
  return { leader: null, leaderName: null };
}

function addLeaderForSlot(lookup: LeaderLookup, slot: number | null, leader: string | null): void {
  if (slot === null || slot <= 0 || !leader) return;
  if (!lookup.bySlot.has(slot)) lookup.bySlot.set(slot, leader);
  const turn = Math.floor(slot / SLOTS_PER_LEADER_TURN);
  if (turn > 0 && !lookup.byTurn.has(turn)) lookup.byTurn.set(turn, leader);
}

/**
 * Parses a Solana JSON-RPC `getSlotLeaders(startSlot, limit)` response (`{ result: string[] }`
 * or raw `string[]`) into a `Map<slot, leaderPubkey>`.
 */
export function parseSlotLeadersRange(startSlot: number, raw: unknown): Map<number, string> {
  const out = new Map<number, string>();
  if (!Number.isSafeInteger(startSlot) || startSlot <= 0 || raw == null) return out;
  const arr = Array.isArray(raw) ? raw : Array.isArray(record(raw).result) ? (record(raw).result as unknown[]) : [];
  for (let i = 0; i < arr.length; i++) {
    const leader = cleanLeaderKey(arr[i]);
    if (leader) out.set(startSlot + i, leader);
  }
  return out;
}

function extractScheduleLeaders(sources?: ExplorerLeaderSources): LeaderLookup {
  const lookup: LeaderLookup = { bySlot: new Map(), byTurn: new Map() };
  if (!sources) return lookup;

  if (sources.slotLeaders instanceof Map) {
    for (const [slot, value] of sources.slotLeaders) {
      if (Number.isSafeInteger(slot) && slot > 0) {
        addLeaderForSlot(lookup, slot, cleanLeaderKey(value));
      }
    }
  } else if (sources.slotLeaders && typeof sources.slotLeaders === "object") {
    for (const [slotKey, value] of Object.entries(sources.slotLeaders)) {
      const slot = positiveInt(Number(slotKey));
      addLeaderForSlot(lookup, slot, cleanLeaderKey(value));
    }
  }

  if (sources.slotLeadersRange) {
    const rangeMap = parseSlotLeadersRange(
      sources.slotLeadersRange.startSlot,
      sources.slotLeadersRange.leaders,
    );
    for (const [slot, leader] of rangeMap) {
      addLeaderForSlot(lookup, slot, leader);
    }
  }

  const schedRoot = record(sources.schedule);
  const schedContainers = [schedRoot, record(schedRoot.schedule), record(schedRoot.result)];
  for (const sched of schedContainers) {
    if (Object.keys(sched).length === 0) continue;

    // Prophet `/v1/schedule`, `/state/schedule`, `/schedule` turn arrays (`upcoming`, `turns`, `recent`, `slots`).
    for (const key of ["upcoming", "turns", "recent", "slots"] as const) {
      for (const item of list(sched[key])) {
        if (Array.isArray(item)) {
          const turnOrSlot = positiveInt(item[0]);
          const leader = cleanLeaderKey(item[1]);
          if (turnOrSlot !== null && leader) {
            if (key === "slots") {
              addLeaderForSlot(lookup, turnOrSlot, leader);
            } else {
              if (!lookup.byTurn.has(turnOrSlot)) lookup.byTurn.set(turnOrSlot, leader);
              const baseSlot = turnOrSlot * SLOTS_PER_LEADER_TURN;
              for (let off = 0; off < SLOTS_PER_LEADER_TURN; off++) {
                if (!lookup.bySlot.has(baseSlot + off)) lookup.bySlot.set(baseSlot + off, leader);
              }
            }
          }
          continue;
        }
        if (item && typeof item === "object") {
          const obj = record(item);
          const { leader } = parseBadge(obj.leader ?? obj.who ?? obj.pubkey ?? obj.identity ?? obj.validator ?? obj);
          if (!leader) continue;
          const slot = positiveInt(obj.slot);
          const turn = positiveInt(obj.turn) ?? (slot !== null ? Math.floor(slot / SLOTS_PER_LEADER_TURN) : null);
          if (turn !== null && !lookup.byTurn.has(turn)) {
            lookup.byTurn.set(turn, leader);
          }
          if (slot !== null) {
            if (slot % SLOTS_PER_LEADER_TURN === 0 && (obj.turn !== undefined || key === "upcoming" || key === "turns")) {
              for (let off = 0; off < SLOTS_PER_LEADER_TURN; off++) {
                if (!lookup.bySlot.has(slot + off)) lookup.bySlot.set(slot + off, leader);
              }
            } else {
              addLeaderForSlot(lookup, slot, leader);
            }
          } else if (turn !== null) {
            const baseSlot = turn * SLOTS_PER_LEADER_TURN;
            for (let off = 0; off < SLOTS_PER_LEADER_TURN; off++) {
              if (!lookup.bySlot.has(baseSlot + off)) lookup.bySlot.set(baseSlot + off, leader);
            }
          }
        }
      }
    }

    // Direct slot -> leader map (`bySlot` or `leaders`).
    for (const mapKey of ["bySlot", "leaders"] as const) {
      const slotMap = record(sched[mapKey]);
      for (const [slotStr, val] of Object.entries(slotMap)) {
        const slot = positiveInt(Number(slotStr));
        const { leader } = parseBadge(val);
        addLeaderForSlot(lookup, slot, leader);
      }
    }
  }

  return lookup;
}

/**
 * Populates missing `leader` fields on block rows using exact slot matches, Prophet schedule
 * lookups, and same-4-slot Solana leader-turn propagation. Never overwrites an existing leader.
 */
export function applyLeaderFallbacks(
  blocks: ExplorerBlockRow[],
  sources?: ExplorerLeaderSources,
): ExplorerBlockRow[] {
  const lookup = extractScheduleLeaders(sources);

  // Seed same-turn lookup from any blocks in the batch that already carry a verified leader.
  for (const b of blocks) {
    if (b.leader && isNonSystemAddress(b.leader)) {
      const turn = Math.floor(b.slot / SLOTS_PER_LEADER_TURN);
      if (turn > 0 && !lookup.byTurn.has(turn)) {
        lookup.byTurn.set(turn, b.leader);
      }
    }
  }

  return blocks.map((b) => {
    if (b.leader) return b;
    const turn = Math.floor(b.slot / SLOTS_PER_LEADER_TURN);
    const resolved = lookup.bySlot.get(b.slot) ?? lookup.byTurn.get(turn) ?? null;
    return resolved ? { ...b, leader: resolved } : b;
  });
}

function parseLiveBlockListEntry(entry: unknown): LiveBlockMeta | null {
  if (Array.isArray(entry)) {
    const slot = positiveInt(entry[0]);
    if (slot === null) return null;
    let hash = cleanText(entry[1], 64);
    if (hash === SYSTEM_PROGRAM) hash = null;
    const { leader, leaderName } = parseBadge(entry[2]);
    return {
      slot,
      parent: positiveInt(entry[8]),
      at: toUnixMs(entry[6]),
      lateMs: nonNegIntOrNull(entry[7]),
      txCount: nonNegIntOrNull(entry[4]),
      hash,
      leader,
      leaderName,
      shreds: nonNegIntOrNull(entry[3]),
      signatures: nonNegIntOrNull(entry[5]),
    };
  }
  if (entry && typeof entry === "object") {
    const obj = record(entry);
    const slot = positiveInt(obj.slot);
    if (slot === null) return null;
    let hash = cleanText(obj.hash ?? obj.blockhash ?? obj.id, 64);
    if (hash === SYSTEM_PROGRAM) hash = null;
    const badge = parseBadge(
      obj.leader ?? obj.who ?? obj.validator ?? obj.leaderKey ?? obj.leader_pubkey ?? obj.badge,
    );
    const leaderName =
      cleanText(obj.leaderName ?? obj.leader_name, 40) ?? badge.leaderName;
    return {
      slot,
      parent: positiveInt(obj.parent ?? obj.parentSlot ?? obj.parent_slot),
      at: toUnixMs(obj.at ?? obj.made ?? obj.made_ms ?? obj.blockTime ?? obj.block_time),
      lateMs: nonNegIntOrNull(obj.lateMs ?? obj.late_ms ?? obj.late),
      txCount: nonNegIntOrNull(obj.txCount ?? obj.tx_count ?? obj.transactions ?? obj.txs),
      hash,
      leader: badge.leader,
      leaderName,
      shreds: nonNegIntOrNull(obj.shreds),
      signatures: nonNegIntOrNull(obj.signatures),
    };
  }
  return null;
}

function parseLiveBlocksMap(liveJson: unknown): {
  bySlot: Map<number, LiveBlockMeta>;
  byTurn: Map<number, { leader: string; leaderName: string | null }>;
} {
  const bySlot = new Map<number, LiveBlockMeta>();
  const byTurn = new Map<number, { leader: string; leaderName: string | null }>();
  const root = record(liveJson);
  const nested = record(root.live);
  const containers = [root, nested];

  const recordMeta = (meta: LiveBlockMeta, overwriteExisting: boolean) => {
    const existing = bySlot.get(meta.slot);
    if (!existing) {
      bySlot.set(meta.slot, meta);
    } else if (overwriteExisting || (!existing.leader && meta.leader)) {
      bySlot.set(meta.slot, {
        ...existing,
        parent: existing.parent ?? meta.parent,
        at: existing.at ?? meta.at,
        lateMs: existing.lateMs ?? meta.lateMs,
        txCount: existing.txCount ?? meta.txCount,
        hash: existing.hash ?? meta.hash,
        leader: existing.leader ?? meta.leader,
        leaderName: existing.leaderName ?? meta.leaderName,
        shreds: existing.shreds ?? meta.shreds,
        signatures: existing.signatures ?? meta.signatures,
      });
    }
    if (meta.leader) {
      const turn = Math.floor(meta.slot / SLOTS_PER_LEADER_TURN);
      if (turn > 0 && !byTurn.has(turn)) {
        byTurn.set(turn, { leader: meta.leader, leaderName: meta.leaderName });
      }
    }
  };

  for (const src of containers) {
    if (Object.keys(src).length === 0) continue;

    // `/live` emits `blocks` (Past[]); also accept `past`, `recent`, and `recentBlocks` aliases.
    for (const key of ["blocks", "past", "recent", "recentBlocks"] as const) {
      if (!Array.isArray(src[key])) continue;
      for (const entry of src[key] as unknown[]) {
        const meta = parseLiveBlockListEntry(entry);
        if (meta) recordMeta(meta, false);
      }
    }

    // Include the active passed table block if present and not already listed.
    const table = record(src.block);
    const tableSlot = positiveInt(table.slot);
    if (tableSlot !== null) {
      const { leader, leaderName } = parseBadge(table.leader ?? table.who);
      if (table.phase === "passed") {
        let hash = cleanText(table.id ?? table.blockhash ?? table.hash, 64);
        if (hash === SYSTEM_PROGRAM) hash = null;
        recordMeta(
          {
            slot: tableSlot,
            parent: positiveInt(table.parent ?? table.parentSlot),
            at: toUnixMs(table.made ?? table.at),
            lateMs: nonNegIntOrNull(table.late ?? table.lateMs),
            txCount: nonNegIntOrNull(table.transactions ?? table.txCount),
            hash,
            leader,
            leaderName,
            shreds: null,
            signatures: nonNegIntOrNull(table.signatures),
          },
          false,
        );
      } else if (leader) {
        const turn = Math.floor(tableSlot / SLOTS_PER_LEADER_TURN);
        if (turn > 0 && !byTurn.has(turn)) byTurn.set(turn, { leader, leaderName });
      }

      const heirSlot = positiveInt(table.heir);
      const nextBadge = parseBadge(table.next);
      if (heirSlot !== null && nextBadge.leader) {
        const heirTurn = Math.floor(heirSlot / SLOTS_PER_LEADER_TURN);
        if (heirTurn > 0 && !byTurn.has(heirTurn)) {
          byTurn.set(heirTurn, { leader: nextBadge.leader, leaderName: nextBadge.leaderName });
        }
      }
    }
  }

  return { bySlot, byTurn };
}

function liveMetaToBlockRow(meta: LiveBlockMeta): ExplorerBlockRow {
  return {
    slot: meta.slot,
    parent: meta.parent,
    at: meta.at,
    lateMs: meta.lateMs,
    txCount: meta.txCount,
    ran: null,
    passed: null,
    execUs: null,
    births: 0,
    swaps: 0,
    fundings: 0,
    maskedCount: 0,
    hash: meta.hash,
    leader: meta.leader,
    leaderName: meta.leaderName,
    shreds: meta.shreds,
    signatures: meta.signatures,
    source: "blood",
  };
}

function parseSvmBlockRow(
  entry: unknown,
  liveMeta?: LiveBlockMeta,
  fallbackLeader?: { leader: string | null; leaderName: string | null },
): ExplorerBlockRow | null {
  let slot: number | null = null;
  let parent: number | null = null;
  let at: number | null = null;
  let lateMs: number | null = null;
  let txCount: number | null = null;
  let ran: number | null = null;
  let passed: number | null = null;
  let execUs: number | null = null;
  let births = 0;
  let swaps = 0;
  let fundings = 0;
  let maskedCount = 0;
  let hash: string | null = null;
  let leader: string | null = null;
  let leaderName: string | null = null;
  let shreds: number | null = null;
  let signatures: number | null = null;

  if (Array.isArray(entry)) {
    // Compact SVM tuple: [slot, parent, at, lateMs, txCount, ran, passed, execUs, births, swaps, fundings, maskedCount, hash?, leader?, leaderName?]
    slot = positiveInt(entry[0]);
    parent = positiveInt(entry[1]);
    at = toUnixMs(entry[2]);
    lateMs = nonNegIntOrNull(entry[3]);
    txCount = nonNegIntOrNull(entry[4]);
    ran = nonNegIntOrNull(entry[5]);
    passed = nonNegIntOrNull(entry[6]);
    execUs = nonNegIntOrNull(entry[7]);
    births = nonNegInt(entry[8]);
    swaps = nonNegInt(entry[9]);
    fundings = nonNegInt(entry[10]);
    maskedCount = nonNegInt(entry[11]);
    hash = cleanText(entry[12], 64);
    if (hash === SYSTEM_PROGRAM) hash = null;
    if (entry.length > 13 && entry[13] != null) {
      const badge = parseBadge(entry[13]);
      leader = badge.leader;
      leaderName = cleanText(entry[14], 40) ?? badge.leaderName;
    }
  } else if (entry && typeof entry === "object") {
    const obj = record(entry);
    slot = positiveInt(obj.slot);
    parent = positiveInt(obj.parent ?? obj.parentSlot);
    at = toUnixMs(obj.at ?? obj.made ?? obj.blockTime);
    lateMs = nonNegIntOrNull(obj.lateMs ?? obj.late_ms ?? obj.late);
    txCount = nonNegIntOrNull(obj.txCount ?? obj.tx_count ?? obj.txsCount ?? obj.transactions ?? obj.seen);
    ran = nonNegIntOrNull(obj.ran);
    passed = nonNegIntOrNull(obj.passed);
    execUs = nonNegIntOrNull(obj.execUs ?? obj.exec_us);
    births = nonNegInt(obj.births);
    swaps = nonNegInt(obj.swaps);
    fundings = nonNegInt(obj.fundings);
    maskedCount = nonNegInt(obj.maskedCount ?? obj.masked_count ?? obj.masked);
    hash = cleanText(obj.hash ?? obj.blockhash ?? obj.id, 64);
    if (hash === SYSTEM_PROGRAM) hash = null;
    const badge = parseBadge(obj.leader ?? obj.who ?? obj.validator ?? obj.leaderKey ?? obj.leader_pubkey);
    leader = badge.leader;
    leaderName = cleanText(obj.leaderName ?? obj.leader_name, 40) ?? badge.leaderName;
    shreds = nonNegIntOrNull(obj.shreds);
    signatures = nonNegIntOrNull(obj.signatures);
  }

  if (slot === null) return null;

  return {
    slot,
    parent: parent ?? liveMeta?.parent ?? null,
    at: at ?? liveMeta?.at ?? null,
    lateMs: lateMs ?? liveMeta?.lateMs ?? null,
    txCount: txCount ?? liveMeta?.txCount ?? null,
    ran,
    passed,
    execUs,
    births,
    swaps,
    fundings,
    maskedCount,
    hash: hash ?? liveMeta?.hash ?? null,
    leader: leader ?? liveMeta?.leader ?? fallbackLeader?.leader ?? null,
    leaderName: leaderName ?? liveMeta?.leaderName ?? fallbackLeader?.leaderName ?? null,
    shreds: shreds ?? liveMeta?.shreds ?? null,
    signatures: signatures ?? liveMeta?.signatures ?? null,
    source: "blood",
  };
}

function resolveTupleTxStatus(rawVal: unknown): {
  ok: boolean | null;
  status: ExplorerTxStatus;
  execVerified: boolean;
} {
  if (rawVal === 1 || rawVal === true) {
    return { ok: true, status: "ok", execVerified: true };
  }
  if (rawVal === 0 || rawVal === false) {
    return { ok: false, status: "failed", execVerified: true };
  }
  return { ok: null, status: "unknown", execVerified: false };
}

function isExplicitlyUnverifiedRecord(obj: Raw, parent?: Raw): boolean {
  if (
    obj.execVerified === false ||
    obj.exec_verified === false ||
    obj.bloodUnverified === true ||
    obj.unverified === true ||
    obj.status === "unknown" ||
    obj.status === "unverified" ||
    ("meta" in obj && obj.meta === null)
  ) {
    return true;
  }
  if (
    parent &&
    (parent.execVerified === false ||
      parent.exec_verified === false ||
      parent.bloodUnverified === true ||
      parent.unverified === true ||
      parent.status === "unknown" ||
      parent.status === "unverified" ||
      ("meta" in parent && parent.meta === null))
  ) {
    return true;
  }
  return false;
}

function resolveSvmObjectStatus(
  obj: Raw,
  parent?: Raw,
): { ok: boolean | null; status: ExplorerTxStatus; execVerified: boolean; err: string | null } {
  if (isExplicitlyUnverifiedRecord(obj, parent)) {
    return { ok: null, status: "unknown", execVerified: false, err: null };
  }
  const hasErr = obj.err !== null && obj.err !== undefined && obj.err !== "";
  const errText = hasErr ? formatStateErr(obj.err) : null;
  const explicitVerified =
    obj.execVerified === true ||
    obj.exec_verified === true ||
    parent?.execVerified === true ||
    parent?.exec_verified === true;
  if (explicitVerified) {
    if (hasErr || obj.ok === false || obj.ok === 0) {
      return { ok: false, status: "failed", execVerified: true, err: errText };
    }
    return { ok: true, status: "ok", execVerified: true, err: null };
  }
  if (hasErr || obj.ok === false || obj.ok === 0) {
    return { ok: false, status: "failed", execVerified: true, err: errText };
  }
  if (obj.ok === true || obj.ok === 1) {
    return { ok: true, status: "ok", execVerified: true, err: null };
  }
  return { ok: null, status: "unknown", execVerified: false, err: null };
}

function resolveStateStatus(obj: Raw): {
  ok: boolean | null;
  status: ExplorerTxStatus;
  execVerified: boolean;
  err: string | null;
} {
  if (isExplicitlyUnverifiedRecord(obj)) {
    return { ok: null, status: "unknown", execVerified: false, err: null };
  }
  const explicitVerified = obj.execVerified === true || obj.exec_verified === true;
  if (!explicitVerified) {
    return { ok: null, status: "unknown", execVerified: false, err: null };
  }
  const hasErr = obj.err !== null && obj.err !== undefined && obj.err !== "";
  if (hasErr || obj.ok === false || obj.ok === 0) {
    return {
      ok: false,
      status: "failed",
      execVerified: true,
      err: hasErr ? formatStateErr(obj.err) : null,
    };
  }
  return { ok: true, status: "ok", execVerified: true, err: null };
}

/** The engine writes a plain payment down without running it, and calls it fine. How it ended nobody has looked at. */
const isUnrun = (kind: ExplorerTxSummary["kind"], status: ExplorerTxStatus, units: number | null) => kind === "funding" && status === "ok" && !units;

function parseSvmTxSummary(entry: unknown, defaultSlot: number | null = null, defaultAt: number | null = null): ExplorerTxSummary | null {
  let sig: string | null = null;
  let slot: number | null = defaultSlot;
  let at: number | null = defaultAt;
  let ok: boolean | null = null;
  let status: ExplorerTxStatus = "unknown";
  let execVerified = false;
  let kind: ExplorerTxSummary["kind"] = "other";
  let signer: string | null = null;
  let mint: string | null = null;
  let symbol: string | null = null;
  let sol: number | null = null;
  let usd: number | null = null;
  let origin = 0;
  let masked = 0;
  let maskKind = 0;
  let units: number | null = null;
  let fee: number | null = null;

  if (Array.isArray(entry)) {
    // Compact SVM tuple: [sig, slot, at, ok, kind, signer, mint, symbol, sol, usd, origin, masked, maskKind, units?, fee?]
    sig = isSig(entry[0]) ? entry[0] : null;
    slot = positiveInt(entry[1]) ?? defaultSlot;
    at = toUnixMs(entry[2]) ?? defaultAt;
    const resolved = resolveTupleTxStatus(entry[3]);
    ok = resolved.ok;
    status = resolved.status;
    execVerified = resolved.execVerified;
    kind = coerceTxKind(entry[4]);
    signer = isNonSystemAddress(entry[5]) ? entry[5] : null;
    mint = isNonSystemAddress(entry[6]) ? entry[6] : null;
    symbol = cleanText(entry[7], 20);
    sol = finiteNonNeg(entry[8], 1e9);
    usd = finiteNonNeg(entry[9], MAX_USD);
    origin = toOriginCode(entry[10]);
    masked = toOriginCode(entry[11]);
    maskKind = toMaskKindCode(entry[12]);
    units = nonNegIntOrNull(entry[13]);
    fee = nonNegIntOrNull(entry[14]);
  } else if (entry && typeof entry === "object") {
    const obj = record(entry);
    const rawSig = obj.sig ?? obj.signature ?? obj.tx;
    sig = isSig(rawSig) ? rawSig : null;
    slot = positiveInt(obj.slot) ?? defaultSlot;
    at = toUnixMs(obj.at ?? obj.blockTime) ?? defaultAt;
    const resolved = resolveSvmObjectStatus(obj);
    ok = resolved.ok;
    status = resolved.status;
    execVerified = resolved.execVerified;
    kind = coerceTxKind(obj.kind);
    signer = isNonSystemAddress(obj.signer ?? obj.trader ?? obj.wallet)
      ? ((obj.signer ?? obj.trader ?? obj.wallet) as string)
      : null;
    mint = isNonSystemAddress(obj.mint) ? obj.mint : null;
    symbol = cleanText(obj.symbol, 20);
    sol = finiteNonNeg(obj.sol, 1e9);
    usd = finiteNonNeg(obj.usd, MAX_USD);
    origin = toOriginCode(obj.origin);
    masked = toOriginCode(obj.masked);
    maskKind = toMaskKindCode(obj.maskKind ?? obj.mask_kind);
    units = nonNegIntOrNull(obj.units ?? obj.cu);
    fee = nonNegIntOrNull(obj.fee);
  }

  if (!sig) return null;
  const unrun = isUnrun(kind, status, units);
  return {
    sig,
    slot,
    at,
    ok: unrun ? null : ok,
    status: unrun ? "unknown" : status,
    execVerified: execVerified && !unrun,
    kind,
    signer,
    mint,
    symbol,
    sol,
    usd,
    origin,
    masked,
    maskKind,
    units,
    fee,
  };
}

function parseFundingEdge(entry: unknown, defaultFunder?: string): ExplorerFundingEdge | null {
  let wallet: unknown;
  let funder: unknown;
  let sol: number | null = null;
  let at: number | null = null;
  let slot: number | null = null;
  let rawLabel: string | null = null;
  let rawKind: FunderKind | null = null;

  if (Array.isArray(entry)) {
    if (typeof entry[1] === "number" && defaultFunder) {
      // Compact SVM fundedChildren tuple: [wallet, sol, at, slot]
      wallet = entry[0];
      funder = defaultFunder;
      sol = finiteNonNeg(entry[1], 1e9);
      at = toUnixMs(entry[2]);
      slot = positiveInt(entry[3]);
    } else {
      // Compact SVM funding tuple: [wallet, funder, sol, at, slot?]
      wallet = entry[0];
      funder = entry[1];
      sol = finiteNonNeg(entry[2], 1e9);
      at = toUnixMs(entry[3]);
      slot = positiveInt(entry[4]);
    }
  } else if (entry && typeof entry === "object") {
    const obj = record(entry);
    wallet = obj.wallet ?? obj.to;
    funder = obj.funder ?? obj.from ?? defaultFunder;
    sol = finiteNonNeg(obj.sol ?? obj.fundedSol, 1e9);
    if (sol === null && typeof obj.lamports === "number" && Number.isFinite(obj.lamports) && obj.lamports >= 0) {
      sol = round9(obj.lamports / LAMPORTS_PER_SOL);
    }
    at = toUnixMs(obj.at ?? obj.fundedAt);
    slot = positiveInt(obj.slot);
    rawLabel = cleanText(obj.funderLabel ?? obj.label, 40);
    rawKind = coerceFunderKind(obj.funderKind ?? obj.kind);
  }

  if (!isAddress(wallet) || !isNonSystemAddress(funder) || wallet === funder) return null;
  const known = KNOWN_FUNDERS.get(funder);
  return {
    wallet,
    funder,
    funderLabel: rawLabel ?? known?.label ?? null,
    funderKind: rawKind ?? known?.kind ?? "wallet",
    sol: sol ?? 0,
    at,
    slot,
  };
}

/**
 * Parses and merges Blood SVM `/market/explorer/overview`, `/live`, `/market/state`, `/state/health`, and optional
 * Prophet schedule / `getSlotLeaders` sources into the Explorer overview snapshot at 0 external RPC.
 */
export function parseSvmOverview(
  svmJson: unknown,
  liveJson: unknown,
  stateJson: unknown,
  leaderSources?: ExplorerLeaderSources,
  healthJson?: unknown,
): ExplorerOverviewData {
  const svm = record(svmJson);
  const health = record(healthJson);
  const liveRoot = record(liveJson);
  const liveNested = record(liveRoot.live);
  const live = Object.keys(liveNested).length > 0 ? { ...liveNested, ...liveRoot } : liveRoot;
  const state = record(stateJson);

  const { bySlot: liveBySlot, byTurn: liveByTurn } = parseLiveBlocksMap(liveJson);
  const blockMap = new Map<number, ExplorerBlockRow>();

  for (const rawBlock of list(svm.blocks)) {
    const rawSlot = Array.isArray(rawBlock) ? positiveInt(rawBlock[0]) : positiveInt(record(rawBlock).slot);
    const liveMeta = rawSlot !== null ? liveBySlot.get(rawSlot) : undefined;
    const turnMeta =
      rawSlot !== null && !liveMeta?.leader
        ? liveByTurn.get(Math.floor(rawSlot / SLOTS_PER_LEADER_TURN))
        : undefined;
    const parsed = parseSvmBlockRow(rawBlock, liveMeta, turnMeta);
    if (parsed) blockMap.set(parsed.slot, parsed);
  }

  // Merge any recent passed blocks from `/live` not yet present in SVM's overview ring (e.g., right after boot).
  for (const [slot, liveMeta] of liveBySlot) {
    if (!blockMap.has(slot)) {
      blockMap.set(slot, liveMetaToBlockRow(liveMeta));
    }
  }

  const sortedBlocks = [...blockMap.values()].sort((a, b) => b.slot - a.slot).slice(0, 64);
  const blocks = applyLeaderFallbacks(sortedBlocks, leaderSources);

  const txs: ExplorerTxSummary[] = [];
  const seenSigs = new Set<string>();
  for (const rawTx of list(svm.txs)) {
    const parsed = parseSvmTxSummary(rawTx);
    if (!parsed || seenSigs.has(parsed.sig)) continue;
    seenSigs.add(parsed.sig);
    txs.push(parsed);
  }

  const fundings: ExplorerFundingEdge[] = [];
  const seenFunding = new Set<string>();
  for (const rawEdge of list(svm.fundings)) {
    const parsed = parseFundingEdge(rawEdge);
    if (!parsed) continue;
    const key = `${parsed.wallet}:${parsed.funder}:${parsed.slot ?? 0}`;
    if (seenFunding.has(key)) continue;
    seenFunding.add(key);
    fundings.push(parsed);
  }

  const solPrice = positiveNum(svm.solPrice ?? svm.sol, 1e6) ?? positiveNum(state.sol, 1e6) ?? null;

  const at =
    Math.max(
      toUnixMs(live.at) ?? 0,
      toUnixMs(liveNested.at) ?? 0,
      toUnixMs(svm.at) ?? 0,
      toUnixMs(state.at) ?? 0,
      blocks[0]?.at ?? 0,
    ) || 0;

  const slot = Math.max(
    positiveInt(live.slot) ?? 0,
    positiveInt(liveNested.slot) ?? 0,
    positiveInt(svm.slot) ?? 0,
    positiveInt(state.slot) ?? 0,
    blocks[0]?.slot ?? 0,
  );

  const svmReady =
    state.ready === true ||
    state.ready === 1 ||
    svm.svmReady === true ||
    svm.ready === true ||
    svm.ready === 1;

  return {
    at,
    solPrice,
    slot,
    passedBlocks: nonNegIntOrNull(live.passed ?? liveNested.passed),
    missedBlocks: nonNegIntOrNull(live.missed ?? liveNested.missed),
    nodes: nonNegIntOrNull(live.nodes ?? liveNested.nodes),
    svmReady,
    svmCoins: nonNegIntOrNull(state.coins ?? svm.coins ?? svm.svmCoins),
    svmTrades: nonNegIntOrNull(state.trades ?? svm.trades ?? svm.svmTrades),
    svmFunders: nonNegIntOrNull(state.funders ?? svm.funders ?? svm.svmFunders),
    svmMeanUs: nonNegIntOrNull(state.mean_us ?? state.meanUs ?? svm.mean_us ?? svm.meanUs ?? svm.svmMeanUs),
    // Before the server has read its first snapshot it says 0, and that is not a number of accounts.
    accounts: positiveInt(health.accountsCount),
    tokenAccounts: positiveInt(health.ownerTokensCount),
    blocks,
    txs,
    fundings,
  };
}

/** The newer overview, and what the older one had wherever the newer one knows nothing: one of our servers may be away for a moment. */
export function keepKnown(next: ExplorerOverviewData, last: ExplorerOverviewData | null): ExplorerOverviewData {
  if (!last) return next;
  const known = Object.entries(next).filter(([, value]) => value !== null && !(Array.isArray(value) && value.length === 0));
  return { ...last, ...Object.fromEntries(known), slot: Math.max(next.slot, last.slot) };
}

/**
 * Parses a Blood SVM `/market/explorer/block/<slot>` payload and enriches it with `/live`
 * and optional Prophet schedule metadata, or falls back cleanly to `/live` alone when the slot
 * is in the live passed ring.
 */
export function parseSvmBlock(
  slot: number,
  svmJson: unknown,
  liveJson: unknown,
  leaderSources?: ExplorerLeaderSources,
): ExplorerBlockDetailData | null {
  if (!Number.isSafeInteger(slot) || slot <= 0) return null;

  const { bySlot: liveBySlot, byTurn: liveByTurn } = parseLiveBlocksMap(liveJson);
  const liveMeta = liveBySlot.get(slot);
  const turnMeta = !liveMeta?.leader ? liveByTurn.get(Math.floor(slot / SLOTS_PER_LEADER_TURN)) : undefined;

  if (svmJson && typeof svmJson === "object" && !Array.isArray(svmJson)) {
    const page = record(svmJson);
    const blockSource = page.block && typeof page.block === "object" ? page.block : page;
    const rawBlockObj = Array.isArray(blockSource)
      ? blockSource
      : { ...record(blockSource), slot: positiveInt(record(blockSource).slot) ?? slot };
    const hasBlockSignal =
      Array.isArray(blockSource) ||
      positiveInt(record(blockSource).slot) !== null ||
      Array.isArray(page.txs) ||
      nonNegIntOrNull(record(blockSource).txCount ?? record(blockSource).tx_count) !== null;

    if (hasBlockSignal) {
      const parsedBlock = parseSvmBlockRow(rawBlockObj, liveMeta, turnMeta);
      if (parsedBlock && parsedBlock.slot === slot) {
        const [block] = applyLeaderFallbacks([parsedBlock], leaderSources);
        const txs: ExplorerTxSummary[] = [];
        const seen = new Set<string>();
        for (const rawTx of list(page.txs)) {
          const parsed = parseSvmTxSummary(rawTx, slot, block.at);
          if (!parsed || seen.has(parsed.sig)) continue;
          seen.add(parsed.sig);
          txs.push(parsed);
        }
        return { block, txs };
      }
    }
  }

  if (liveMeta) {
    const [block] = applyLeaderFallbacks([liveMetaToBlockRow(liveMeta)], leaderSources);
    return {
      block,
      txs: [],
    };
  }

  return null;
}

/**
 * A block of the engine with all that is in it. The engine keeps only the transactions that mean something to it, and knows
 * more about them than anybody else, so they come first and the others after them.
 */
export function withOthers(known: ExplorerBlockDetailData, whole: ExplorerBlockDetailData | null): ExplorerBlockDetailData {
  if (!whole) return known;
  const has = new Set(known.txs.map(({ sig }) => sig));
  return { ...known, txs: [...known.txs, ...whole.txs.filter(({ sig }) => !has.has(sig))] };
}

function extractRpcAccountKeys(tx: Raw): { keys: string[]; signers: Set<string> } {
  const message = record(record(tx.transaction).message);
  const meta = record(tx.meta);
  const keys: string[] = [];
  const signers = new Set<string>();

  for (const entry of list(message.accountKeys)) {
    if (typeof entry === "string") {
      keys.push(entry);
    } else if (entry && typeof entry === "object") {
      const obj = record(entry);
      const pubkey = typeof obj.pubkey === "string" ? obj.pubkey : "";
      keys.push(pubkey);
      if (obj.signer === true && isAddress(pubkey)) signers.add(pubkey);
    }
  }

  const loaded = record(meta.loadedAddresses);
  for (const addr of list(loaded.writable)) {
    if (typeof addr === "string") keys.push(addr);
  }
  for (const addr of list(loaded.readonly)) {
    if (typeof addr === "string") keys.push(addr);
  }

  if (signers.size === 0 && keys.length > 0 && isAddress(keys[0])) {
    signers.add(keys[0]);
  }

  return { keys, signers };
}

function extractInstructionAccounts(ix: Raw, keys: string[]): string[] {
  const accounts: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: unknown) => {
    let addr: string | null = null;
    if (isAddress(candidate)) {
      addr = candidate;
    } else if (typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0 && candidate < keys.length) {
      if (isAddress(keys[candidate])) addr = keys[candidate];
    }
    if (addr && !seen.has(addr)) {
      seen.add(addr);
      accounts.push(addr);
    }
  };

  if (Array.isArray(ix.accounts)) {
    for (const acc of ix.accounts) add(acc);
  }

  if (accounts.length === 0) {
    const info = record(record(ix.parsed).info);
    // Preserve semantic source -> destination order (RPC jsonParsed keys arrive alphabetically).
    const orderedKeys = [
      "source",
      "from",
      "payer",
      "fundingAccount",
      "authority",
      "owner",
      "destination",
      "to",
      "newAccount",
      "recipient",
      "mint",
      "account",
    ];
    for (const k of orderedKeys) {
      if (isAddress(info[k])) add(info[k]);
    }
    for (const val of Object.values(info)) {
      if (isAddress(val)) add(val);
    }
  }

  return accounts;
}

function parseRpcInstruction(ix: Raw, keys: string[]): ExplorerInstructionSummary | null {
  let program: string | null = null;
  if (isAddress(ix.programId)) {
    program = ix.programId;
  } else if (
    typeof ix.programIdIndex === "number" &&
    Number.isInteger(ix.programIdIndex) &&
    ix.programIdIndex >= 0 &&
    ix.programIdIndex < keys.length &&
    isAddress(keys[ix.programIdIndex])
  ) {
    program = keys[ix.programIdIndex];
  }
  if (!program) return null;

  const parsed = record(ix.parsed);
  const type = cleanText(parsed.type, 48);
  const rawProgramName = cleanText(ix.program, 40);
  const programName = programLabel(program) ?? rawProgramName;
  const accounts = extractInstructionAccounts(ix, keys);

  return { program, programName, type, accounts };
}

function parseTokenUiAmount(rawBalance: Raw): number | null {
  const ui = record(rawBalance.uiTokenAmount);
  if (typeof ui.uiAmount === "number" && Number.isFinite(ui.uiAmount)) return ui.uiAmount;
  if (typeof ui.uiAmountString === "string" && ui.uiAmountString.length > 0) {
    const parsed = Number(ui.uiAmountString);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof ui.amount === "string" && /^\d+$/.test(ui.amount) && typeof ui.decimals === "number" && Number.isInteger(ui.decimals)) {
    const parsed = Number(ui.amount) / 10 ** Math.min(Math.max(ui.decimals, 0), 18);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Parses a Solana JSON-RPC `getTransaction` (`jsonParsed`) response into `ExplorerTxDetailData`.
 */
export function parseRpcTx(sig: string, rpcTx: unknown): ExplorerTxDetailData | null {
  if (!isSig(sig) || !rpcTx || typeof rpcTx !== "object" || Array.isArray(rpcTx)) return null;
  const raw = record(rpcTx);
  if (!raw.transaction && !raw.meta && positiveInt(raw.slot) === null) return null;

  const hasMetaObject = raw.meta !== null && typeof raw.meta === "object" && !Array.isArray(raw.meta);
  const meta = hasMetaObject ? (raw.meta as Raw) : {};
  const message = record(record(raw.transaction).message);
  const slot = positiveInt(raw.slot);
  const at = toUnixMs(raw.blockTime);

  let ok: boolean | null = null;
  let status: ExplorerTxStatus = "unknown";
  let execVerified = false;
  let err: string | null = null;

  if (!isExplicitlyUnverifiedRecord(raw) && hasMetaObject && "err" in meta) {
    if (meta.err === null) {
      ok = true;
      status = "ok";
      execVerified = true;
    } else if (meta.err !== undefined) {
      ok = false;
      status = "failed";
      execVerified = true;
      err = typeof meta.err === "string" ? cleanText(meta.err, 240) : cleanText(JSON.stringify(meta.err), 240);
    }
  }

  const { keys, signers } = extractRpcAccountKeys(raw);
  const signer = isNonSystemAddress(keys[0]) ? keys[0] : ([...signers].find(isNonSystemAddress) ?? null);
  const fee = nonNegIntOrNull(meta.fee);
  const units = nonNegIntOrNull(meta.computeUnitsConsumed);

  // SOL balance deltas
  const preBalances = list(meta.preBalances);
  const postBalances = list(meta.postBalances);
  const solChanges: ExplorerBalanceDelta[] = [];
  const balLen = Math.min(keys.length, preBalances.length, postBalances.length);
  for (let i = 0; i < balLen; i++) {
    const account = keys[i];
    const pre = preBalances[i];
    const post = postBalances[i];
    if (!isAddress(account) || typeof pre !== "number" || typeof post !== "number") continue;
    if (pre === post) continue;
    const before = round9(pre / LAMPORTS_PER_SOL);
    const after = round9(post / LAMPORTS_PER_SOL);
    const delta = round9((post - pre) / LAMPORTS_PER_SOL);
    if (delta === 0) continue;
    solChanges.push({ account, before, after, delta });
  }

  // SPL / Token-2022 balance deltas
  const tokenMap = new Map<
    string,
    { account: string; mint: string; owner: string | null; before: number; after: number }
  >();
  const ingestTokenBalance = (entry: unknown, isPost: boolean) => {
    const b = record(entry);
    const idx = typeof b.accountIndex === "number" && Number.isInteger(b.accountIndex) ? b.accountIndex : -1;
    const account = idx >= 0 && idx < keys.length && isAddress(keys[idx]) ? keys[idx] : "";
    const mint = isAddress(b.mint) ? b.mint : "";
    if (!account || !mint) return;
    const amount = parseTokenUiAmount(b);
    if (amount === null) return;
    const owner = isAddress(b.owner) ? b.owner : null;
    const key = `${account}:${mint}`;
    const existing = tokenMap.get(key) ?? { account, mint, owner, before: 0, after: 0 };
    if (owner && !existing.owner) existing.owner = owner;
    if (isPost) existing.after = amount;
    else existing.before = amount;
    tokenMap.set(key, existing);
  };

  for (const b of list(meta.preTokenBalances)) ingestTokenBalance(b, false);
  for (const b of list(meta.postTokenBalances)) ingestTokenBalance(b, true);

  const tokenChanges: ExplorerBalanceDelta[] = [];
  for (const item of tokenMap.values()) {
    const delta = round9(item.after - item.before);
    if (delta === 0) continue;
    tokenChanges.push({
      account: item.account,
      before: round9(item.before),
      after: round9(item.after),
      delta,
      mint: item.mint,
      symbol: item.mint === WSOL_MINT ? "WSOL" : null,
      owner: item.owner,
    });
  }

  // Instructions (top-level for display + inner for classification)
  const rawTopIxs = list(message.instructions).map(record);
  const rawInnerIxs = list(meta.innerInstructions).flatMap((group) => list(record(group).instructions).map(record));

  const instructions: ExplorerInstructionSummary[] = [];
  for (const ix of rawTopIxs) {
    const parsedIx = parseRpcInstruction(ix, keys);
    if (parsedIx) instructions.push(parsedIx);
  }

  const allParsedIxs: ExplorerInstructionSummary[] = [...instructions];
  for (const ix of rawInnerIxs) {
    const parsedIx = parseRpcInstruction(ix, keys);
    if (parsedIx) allParsedIxs.push(parsedIx);
  }

  const logs = list(meta.logMessages).filter((line): line is string => typeof line === "string");

  // Pick primary program (prefer DEX/router > non-boilerplate/non-system > first instruction)
  let primaryProgram: string | null = null;
  for (const ix of allParsedIxs) {
    if (DEX_AND_ROUTER_PROGRAMS.has(ix.program)) {
      primaryProgram = ix.program;
      break;
    }
  }
  if (!primaryProgram) {
    for (const ix of instructions) {
      if (!BOILERPLATE_PROGRAMS.has(ix.program) && ix.program !== SYSTEM_PROGRAM) {
        primaryProgram = ix.program;
        break;
      }
    }
  }
  if (!primaryProgram && instructions.length > 0) {
    primaryProgram = instructions[0].program;
  }

  // Detect transaction kind and core amounts
  const hasDexProgram = allParsedIxs.some((ix) => DEX_AND_ROUTER_PROGRAMS.has(ix.program));
  const hasMintInit =
    allParsedIxs.some((ix) => ix.type === "initializeMint" || ix.type === "initializeMint2") ||
    (allParsedIxs.some((ix) => ix.program === PUMP_PROGRAM) &&
      logs.some((line) => /Instruction:\s*Create(?:V2)?\b/i.test(line)));

  // Summarize SOL transfers from SystemProgram instructions
  let systemTransferLamports = 0;
  let systemTransferFrom: string | null = null;
  let systemTransferTo: string | null = null;
  for (const ix of [...rawTopIxs, ...rawInnerIxs]) {
    const isSystem = ix.program === "system" || ix.programId === SYSTEM_PROGRAM;
    if (!isSystem) continue;
    const parsed = record(ix.parsed);
    const type = typeof parsed.type === "string" ? parsed.type : "";
    if (type !== "transfer" && type !== "createAccount" && type !== "transferWithSeed" && type !== "createAccountWithSeed") {
      continue;
    }
    const info = record(parsed.info);
    const lamports = parseLamports(info.lamports);
    const src = isAddress(info.source) ? info.source : null;
    const dst = isAddress(type.startsWith("createAccount") ? info.newAccount : info.destination)
      ? ((type.startsWith("createAccount") ? info.newAccount : info.destination) as string)
      : null;
    if (lamports > systemTransferLamports && src && dst && src !== dst) {
      systemTransferLamports = lamports;
      systemTransferFrom = src;
      systemTransferTo = dst;
    }
  }

  // Primary non-WSOL token change (prefer signer's own balance change)
  const nonWsolChanges = tokenChanges.filter((c) => c.mint && c.mint !== WSOL_MINT);
  const signerTokenChange = signer
    ? nonWsolChanges.find((c) => c.owner === signer || c.account === signer) ?? null
    : null;
  const primaryTokenChange =
    signerTokenChange ??
    nonWsolChanges.reduce<ExplorerBalanceDelta | null>(
      (best, cur) => (!best || Math.abs(cur.delta) > Math.abs(best.delta) ? cur : best),
      null,
    );

  // Compute signer's net SOL + WSOL delta (excluding tx fee for swap leg accuracy)
  let signerSolDelta = 0;
  if (signer) {
    const native = solChanges.find((c) => c.account === signer);
    if (native) {
      const feeSol = fee !== null ? fee / LAMPORTS_PER_SOL : 0;
      signerSolDelta += native.delta + feeSol;
    }
    for (const c of tokenChanges) {
      if (c.mint === WSOL_MINT && (c.owner === signer || c.account === signer)) {
        signerSolDelta += c.delta;
      }
    }
    signerSolDelta = round9(signerSolDelta);
  }

  let kind: ExplorerTxSummary["kind"] = "other";
  let mint: string | null = primaryTokenChange?.mint ?? null;
  let tokens: number | null = primaryTokenChange ? Math.abs(primaryTokenChange.delta) : null;
  let sol: number | null = null;
  let funder: string | null = null;
  let funderLabel: string | null = null;

  if (hasMintInit) {
    kind = "create";
    if (!mint) {
      const initIx = allParsedIxs.find((ix) => ix.type === "initializeMint" || ix.type === "initializeMint2");
      if (initIx && initIx.accounts.length > 0) mint = initIx.accounts[0];
    }
    if (Math.abs(signerSolDelta) > 0) sol = round6(Math.abs(signerSolDelta));
  } else if (primaryTokenChange && (hasDexProgram || (signerTokenChange && Math.abs(signerSolDelta) > 0.0001))) {
    const tokenDelta = signerTokenChange ? signerTokenChange.delta : primaryTokenChange.delta;
    kind = tokenDelta > 0 ? "buy" : "sell";
    tokens = Math.abs(tokenDelta);
    if (Math.abs(signerSolDelta) > 0) {
      sol = round6(Math.abs(signerSolDelta));
    } else {
      const wsolLeg = tokenChanges.find((c) => c.mint === WSOL_MINT);
      if (wsolLeg) sol = round6(Math.abs(wsolLeg.delta));
    }
  } else if (nonWsolChanges.length > 0) {
    kind = "transfer";
    tokens = primaryTokenChange ? Math.abs(primaryTokenChange.delta) : null;
  } else if (systemTransferLamports > 0) {
    const transferredSol = round6(systemTransferLamports / LAMPORTS_PER_SOL);
    sol = transferredSol;
    const onlySystemAndBoilerplate = allParsedIxs.every(
      (ix) => ix.program === SYSTEM_PROGRAM || BOILERPLATE_PROGRAMS.has(ix.program),
    );
    if (onlySystemAndBoilerplate && transferredSol >= FUNDING_MIN_SOL) {
      kind = "funding";
      funder = systemTransferFrom;
      if (funder) funderLabel = KNOWN_FUNDERS.get(funder)?.label ?? null;
    } else {
      kind = "transfer";
      if (systemTransferFrom && systemTransferTo && !funder) {
        funder = systemTransferFrom;
        funderLabel = KNOWN_FUNDERS.get(funder)?.label ?? null;
      }
    }
  }

  return {
    sig,
    slot,
    at,
    ok,
    status,
    execVerified,
    err,
    source: "rpc",
    kind,
    signer,
    mint,
    symbol: null,
    name: null,
    sol,
    usd: null,
    tokens,
    priceUsd: null,
    origin: ORIGIN.NONE,
    masked: ORIGIN.NONE,
    maskKind: MASK_KIND.NONE,
    program: primaryProgram,
    programName: primaryProgram ? programLabel(primaryProgram) : null,
    fee,
    units,
    accountCount: keys.length > 0 ? keys.length : null,
    ixCount: instructions.length,
    funder,
    funderLabel,
    solChanges,
    tokenChanges,
    instructions,
    logs,
  };
}

/**
 * Parses a Solana JSON-RPC `getBlock` (`jsonParsed`, `transactionDetails: "full"`) response into
 * `ExplorerBlockDetailData`, extracting the block leader from `rewards` (`rewardType: "Fee"`)
 * or optional Prophet schedule sources when present.
 */
export function parseRpcBlock(
  slot: number,
  rpcBlock: unknown,
  leaderSources?: ExplorerLeaderSources,
): ExplorerBlockDetailData | null {
  if (!Number.isSafeInteger(slot) || slot <= 0) return null;
  if (!rpcBlock || typeof rpcBlock !== "object" || Array.isArray(rpcBlock)) return null;

  const raw = record(rpcBlock);
  const hash = cleanText(raw.blockhash, 64);
  const rawTxs = list(raw.transactions);
  if (!hash && rawTxs.length === 0 && positiveInt(raw.parentSlot) === null) return null;

  const parent = positiveInt(raw.parentSlot);
  const at = toUnixMs(raw.blockTime);

  // Extract block leader from explicit fields or `rewards` (`rewardType: "Fee"`).
  let leader = parseBadge(raw.leader ?? raw.who ?? raw.validator).leader;
  if (!leader) {
    for (const entry of list(raw.rewards)) {
      const r = record(entry);
      const rewardType = typeof r.rewardType === "string" ? r.rewardType.trim().toLowerCase() : "";
      if (rewardType === "fee") {
        const candidate = cleanLeaderKey(r.pubkey);
        if (candidate) {
          leader = candidate;
          break;
        }
      }
    }
  }

  let passed = 0;
  let unknown = 0;
  let births = 0;
  let swaps = 0;
  let fundings = 0;
  let signatures = 0;

  const txs: ExplorerTxSummary[] = [];
  const votes: ExplorerTxSummary[] = [];
  const VOTE_PROGRAM = "Vote111111111111111111111111111111111111111";

  for (const item of rawTxs) {
    const txObj = record(item);
    const sigs = list(record(txObj.transaction).signatures).filter((s): s is string => typeof s === "string");
    signatures += sigs.length;
    const sig = sigs[0];
    if (!isSig(sig)) continue;

    const detail = parseRpcTx(sig, { ...txObj, slot, blockTime: raw.blockTime });
    if (!detail) continue;

    if (detail.ok === true) passed += 1;
    else if (detail.ok === null) unknown += 1;
    if (detail.kind === "create") births += 1;
    else if (detail.kind === "buy" || detail.kind === "sell") swaps += 1;
    else if (detail.kind === "funding") fundings += 1;

    const summary: ExplorerTxSummary = {
      sig: detail.sig,
      slot,
      at,
      ok: detail.ok,
      status: detail.status,
      execVerified: detail.execVerified,
      kind: detail.kind,
      signer: detail.signer,
      mint: detail.mint,
      symbol: detail.symbol,
      sol: detail.sol,
      usd: detail.usd,
      origin: detail.origin,
      masked: detail.masked,
      maskKind: detail.maskKind,
      units: detail.units,
      fee: detail.fee,
    };

    const isVoteOnly = detail.instructions.length > 0 && detail.instructions.every((ix) => ix.program === VOTE_PROGRAM);
    if (!isVoteOnly) {
      txs.push(summary);
    } else {
      votes.push(summary);
    }
  }

  const [block] = applyLeaderFallbacks(
    [
      {
        slot,
        parent,
        at,
        lateMs: null,
        txCount: rawTxs.length,
        ran: null,
        passed: unknown > 0 ? null : passed,
        execUs: null,
        births,
        swaps,
        fundings,
        maskedCount: 0,
        hash,
        leader,
        leaderName: null,
        shreds: null,
        signatures: signatures > 0 ? signatures : null,
        source: "rpc",
      },
    ],
    leaderSources,
  );

  return {
    block,
    txs: [...txs, ...votes],
  };
}

function parseBalanceDeltaList(rawList: unknown): ExplorerBalanceDelta[] {
  const out: ExplorerBalanceDelta[] = [];
  for (const item of list(rawList)) {
    const obj = record(item);
    const account = isAddress(obj.account) ? obj.account : null;
    const before = finiteNumber(obj.before);
    const after = finiteNumber(obj.after);
    const delta = finiteNumber(obj.delta) ?? (before !== null && after !== null ? round9(after - before) : null);
    if (!account || before === null || after === null || delta === null) continue;
    const entry: ExplorerBalanceDelta = { account, before, after, delta };
    if (isAddress(obj.mint)) entry.mint = obj.mint;
    if (obj.symbol !== undefined) entry.symbol = cleanText(obj.symbol, 20);
    if (obj.owner !== undefined) entry.owner = isAddress(obj.owner) ? obj.owner : null;
    out.push(entry);
  }
  return out;
}

function parseInstructionSummaryList(rawList: unknown): ExplorerInstructionSummary[] {
  const out: ExplorerInstructionSummary[] = [];
  for (const item of list(rawList)) {
    const obj = record(item);
    const program = isAddress(obj.program) ? obj.program : null;
    if (!program) continue;
    out.push({
      program,
      programName: cleanText(obj.programName, 48) ?? programLabel(program),
      type: cleanText(obj.type, 48),
      accounts: list(obj.accounts).filter(isAddress),
    });
  }
  return out;
}

/**
 * Parses Blood SVM `/market/explorer/tx/<sig>` JSON into `ExplorerTxDetailData`.
 */
export function parseSvmTx(svmJson: unknown): ExplorerTxDetailData | null {
  if (!svmJson || typeof svmJson !== "object" || Array.isArray(svmJson)) return null;
  const page = record(svmJson);
  const raw = page.tx && typeof page.tx === "object" && !Array.isArray(page.tx) ? record(page.tx) : page;

  const rawSig = raw.sig ?? raw.signature ?? page.sig;
  if (!isSig(rawSig)) return null;

  const resolvedStatus = resolveSvmObjectStatus(raw, page);
  const ok = resolvedStatus.ok;
  const status = resolvedStatus.status;
  const execVerified = resolvedStatus.execVerified;
  const err = resolvedStatus.err;
  const kind = coerceTxKind(raw.kind);
  const units = nonNegIntOrNull(raw.units ?? raw.cu);
  const unrun = isUnrun(kind, status, units);
  const program = isAddress(raw.program) ? raw.program : null;
  const programName = cleanText(raw.programName ?? raw.program_name, 48) ?? (program ? programLabel(program) : null);
  const funder = isNonSystemAddress(raw.funder) ? raw.funder : null;
  const funderLabel =
    cleanText(raw.funderLabel ?? raw.funder_label, 40) ?? (funder ? (KNOWN_FUNDERS.get(funder)?.label ?? null) : null);

  return {
    sig: rawSig,
    slot: positiveInt(raw.slot ?? page.slot),
    at: toUnixMs(raw.at ?? page.at),
    ok: unrun ? null : ok,
    status: unrun ? "unknown" : status,
    execVerified: execVerified && !unrun,
    err,
    source: "blood",
    kind,
    signer: isNonSystemAddress(raw.signer ?? raw.trader ?? raw.wallet)
      ? ((raw.signer ?? raw.trader ?? raw.wallet) as string)
      : null,
    mint: isNonSystemAddress(raw.mint) ? raw.mint : null,
    symbol: cleanText(raw.symbol, 20),
    name: cleanText(raw.name, 60),
    sol: finiteNonNeg(raw.sol, 1e9),
    usd: finiteNonNeg(raw.usd, MAX_USD),
    tokens: finiteNonNeg(raw.tokens ?? raw.amount, MAX_AMOUNT),
    priceUsd: finiteNonNeg(raw.priceUsd ?? raw.price_usd ?? raw.price, MAX_USD),
    origin: toOriginCode(raw.origin),
    masked: toOriginCode(raw.masked),
    maskKind: toMaskKindCode(raw.maskKind ?? raw.mask_kind),
    program,
    programName,
    fee: nonNegIntOrNull(raw.fee),
    units,
    accountCount: nonNegIntOrNull(raw.accountCount ?? raw.account_count ?? raw.accounts),
    ixCount: nonNegIntOrNull(raw.ixCount ?? raw.ix_count ?? raw.instructions_count),
    funder,
    funderLabel,
    solChanges: parseBalanceDeltaList(raw.solChanges ?? raw.sol_changes),
    tokenChanges: parseBalanceDeltaList(raw.tokenChanges ?? raw.token_changes),
    instructions: parseInstructionSummaryList(raw.instructions),
    logs: list(raw.logs).filter((line): line is string => typeof line === "string"),
  };
}

function mergeUniqueAddresses(a?: readonly string[], b?: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of [a, b]) {
    if (!list) continue;
    for (const addr of list) {
      if (isAddress(addr) && !seen.has(addr)) {
        seen.add(addr);
        out.push(addr);
      }
    }
  }
  return out;
}

function isProgramStubOnly(instructions: readonly ExplorerInstructionSummary[]): boolean {
  return (
    instructions.length > 0 &&
    instructions.every((ix) => ix.accounts.length === 0 && ix.type === null)
  );
}

/**
 * Combines Blood SVM's zero-RPC terminal/masking/trade verdict with Level 3 Blood State NVMe
 * or RPC on-chain transaction details (balance deltas, instruction breakdown, and program logs).
 * Preserves `source: "blood"` when both sides come from Blood tiers (0 RPC).
 */
export function mergeTxDetail(
  blood: ExplorerTxDetailData | null,
  rpc: ExplorerTxDetailData | null,
): ExplorerTxDetailData | null {
  if (!blood && !rpc) return null;
  if (blood && !rpc) return blood;
  if (!blood && rpc) return rpc;

  const b = blood!;
  const r = rpc!;
  const program = b.program ?? r.program;
  const programName = b.programName ?? r.programName ?? (program ? programLabel(program) : null);
  const funder = b.funder ?? r.funder;
  const funderLabel =
    b.funderLabel ?? r.funderLabel ?? (funder ? (KNOWN_FUNDERS.get(funder)?.label ?? null) : null);
  const bStatus: ExplorerTxStatus = b.status ?? (b.ok === true ? "ok" : b.ok === false ? "failed" : "unknown");
  const rStatus: ExplorerTxStatus = r.status ?? (r.ok === true ? "ok" : r.ok === false ? "failed" : "unknown");
  const bVerified = b.execVerified ?? bStatus !== "unknown";
  const rVerified = r.execVerified ?? rStatus !== "unknown";

  let status: ExplorerTxStatus = "unknown";
  let ok: boolean | null = null;
  let execVerified = false;
  let err: string | null = null;

  if ((rVerified && rStatus === "failed") || (bVerified && bStatus === "failed")) {
    status = "failed";
    ok = false;
    execVerified = true;
    err = (rVerified ? r.err : null) ?? (bVerified ? b.err : null) ?? r.err ?? b.err;
  } else if ((rVerified && rStatus === "ok") || (bVerified && bStatus === "ok")) {
    status = "ok";
    ok = true;
    execVerified = true;
    err = null;
  }
  const source: ExplorerTxDetailData["source"] =
    b.source === "blood" && r.source === "blood"
      ? "blood"
      : b.source === "rpc" && r.source === "rpc"
        ? "rpc"
        : "blood+rpc";

  const instructions =
    r.instructions.length > 0 && !(b.instructions.length > 0 && isProgramStubOnly(r.instructions))
      ? r.instructions
      : b.instructions;

  const hasSigners = b.signers !== undefined || r.signers !== undefined;
  const hasPrograms = b.programs !== undefined || r.programs !== undefined;

  return {
    sig: b.sig || r.sig,
    slot: b.slot ?? r.slot,
    at: b.at ?? r.at,
    ok,
    status,
    execVerified,
    // What our engine ran itself needs no archive.
    archived: b.archived ?? (bVerified ? false : (r.archived ?? false)),
    err,
    source,
    kind: b.kind !== "other" ? b.kind : r.kind,
    signer: b.signer ?? r.signer,
    mint: b.mint ?? r.mint,
    symbol: b.symbol ?? r.symbol,
    name: b.name ?? r.name,
    sol: b.sol !== null && b.sol > 0 ? b.sol : (r.sol ?? b.sol),
    usd: b.usd !== null && b.usd > 0 ? b.usd : (r.usd ?? b.usd),
    tokens: b.tokens !== null && b.tokens > 0 ? b.tokens : (r.tokens ?? b.tokens),
    priceUsd: b.priceUsd !== null && b.priceUsd > 0 ? b.priceUsd : (r.priceUsd ?? b.priceUsd),
    origin: b.origin !== ORIGIN.NONE ? b.origin : r.origin,
    masked: b.masked !== ORIGIN.NONE ? b.masked : r.masked,
    maskKind: b.maskKind !== MASK_KIND.NONE ? b.maskKind : r.maskKind,
    program,
    programName,
    fee: r.fee !== null && r.fee > 0 ? r.fee : (b.fee ?? r.fee),
    units: r.units !== null && r.units > 0 ? r.units : b.units !== null && b.units > 0 ? b.units : (r.units ?? b.units),
    accountCount: r.accountCount ?? b.accountCount,
    ixCount: r.ixCount ?? b.ixCount,
    funder,
    funderLabel,
    solChanges: r.solChanges.length > 0 ? r.solChanges : b.solChanges,
    tokenChanges: r.tokenChanges.length > 0 ? r.tokenChanges : b.tokenChanges,
    instructions,
    logs: r.logs.length > 0 ? r.logs : b.logs,
    ...(hasSigners ? { signers: mergeUniqueAddresses(b.signers, r.signers) } : {}),
    ...(hasPrograms ? { programs: mergeUniqueAddresses(b.programs, r.programs) } : {}),
  };
}

/** The engine writes 0 for the worth of what it has no price for. Only of nothing is that the worth. */
function worthOf(value: unknown, amount: number): number | null {
  const worth = finiteNonNeg(value, MAX_USD) ?? 0;
  return worth > 0 || amount === 0 ? worth : null;
}

const gainOf = (worthUsd: number | null, soldUsd: number, boughtUsd: number) => (worthUsd === null ? null : soldUsd + worthUsd - boughtUsd);

function parseAddressPosition(entry: unknown): ExplorerAddressPosition | null {
  if (Array.isArray(entry)) {
    const mint = isAddress(entry[0]) ? entry[0] : null;
    if (!mint) return null;
    const symbol = cleanText(entry[1], 20) ?? short(mint, 4);
    const name = cleanText(entry[2], 60) ?? symbol;
    const amount = finiteNonNeg(entry[3]) ?? 0;
    const worthUsd = worthOf(entry[4], amount);
    const boughtUsd = finiteNonNeg(entry[5], MAX_USD) ?? 0;
    const soldUsd = finiteNonNeg(entry[6], MAX_USD) ?? 0;
    // As `svm/explorer.blood` writes it:
    // ["mint","symbol","name",amount,worthUsd,boughtUsd,soldUsd,gainUsd,buys,sells,early_01,firstSlot,received]
    // Only the engine knows which of the coins that were sold it had seen being bought. An older one leaves its gain out.
    const [gain, buys, sells, early, firstSlot, received] = entry.length > 12 ? entry.slice(7) : [null, ...entry.slice(7)];
    return {
      mint,
      symbol,
      name,
      amount,
      worthUsd,
      boughtUsd,
      soldUsd,
      pnlUsd: worthUsd === null ? null : finiteNumber(gain, -MAX_USD, MAX_USD),
      buys: nonNegInt(buys),
      sells: nonNegInt(sells),
      early: early === 1 || early === true,
      firstSlot: positiveInt(firstSlot),
      received: finiteNonNeg(received) ?? 0,
    };
  }
  if (!entry || typeof entry !== "object") return null;
  const obj = record(entry);
  const mint = isAddress(obj.mint) ? obj.mint : null;
  if (!mint) return null;
  const symbol = cleanText(obj.symbol, 20) ?? short(mint, 4);
  const name = cleanText(obj.name, 60) ?? symbol;
  const amount = finiteNonNeg(obj.amount) ?? 0;
  const worthUsd = worthOf(obj.worthUsd ?? obj.worth_usd ?? obj.worth, amount);
  const boughtUsd = finiteNonNeg(obj.boughtUsd ?? obj.bought_usd ?? obj.bought, MAX_USD) ?? 0;
  const soldUsd = finiteNonNeg(obj.soldUsd ?? obj.sold_usd ?? obj.sold, MAX_USD) ?? 0;
  const pnlUsd =
    (worthUsd === null ? null : finiteNumber(obj.pnlUsd ?? obj.pnl_usd ?? obj.pnl, -MAX_USD, MAX_USD)) ?? gainOf(worthUsd, soldUsd, boughtUsd);
  return {
    mint,
    symbol,
    name,
    amount,
    worthUsd,
    boughtUsd,
    soldUsd,
    pnlUsd,
    buys: nonNegInt(obj.buys),
    sells: nonNegInt(obj.sells),
    early: obj.early === 1 || obj.early === true,
    firstSlot: positiveInt(obj.firstSlot ?? obj.first_slot),
    received: finiteNonNeg(obj.received) ?? 0,
  };
}

function parseAddressTrade(entry: unknown): ExplorerAddressTrade | null {
  if (Array.isArray(entry)) {
    // Compact SVM tuple: [sig, mint, symbol, at, buy, sol, usd, tokens, priceUsd, origin, masked, maskKind]
    const sig = isSig(entry[0]) ? entry[0] : null;
    const mint = isAddress(entry[1]) ? entry[1] : null;
    const at = toUnixMs(entry[3]);
    if (!sig || !mint || at === null) return null;
    return {
      sig,
      mint,
      symbol: cleanText(entry[2], 20) ?? short(mint, 4),
      at,
      buy: entry[4] === 1 || entry[4] === true,
      sol: finiteNonNeg(entry[5], 1e9) ?? 0,
      usd: finiteNonNeg(entry[6], MAX_USD) ?? 0,
      tokens: finiteNonNeg(entry[7], MAX_AMOUNT) ?? 0,
      priceUsd: finiteNonNeg(entry[8], MAX_USD) ?? 0,
      origin: toOriginCode(entry[9]),
      masked: toOriginCode(entry[10]),
      maskKind: toMaskKindCode(entry[11]),
    };
  }
  if (!entry || typeof entry !== "object") return null;
  const obj = record(entry);
  const rawSig = obj.sig ?? obj.signature ?? obj.tx;
  const sig = isSig(rawSig) ? rawSig : null;
  const mint = isAddress(obj.mint) ? obj.mint : null;
  const at = toUnixMs(obj.at ?? obj.blockTime);
  if (!sig || !mint || at === null) return null;
  return {
    sig,
    mint,
    symbol: cleanText(obj.symbol, 20) ?? short(mint, 4),
    at,
    buy: obj.buy === true || obj.buy === 1 || obj.side === "buy",
    sol: finiteNonNeg(obj.sol, 1e9) ?? 0,
    usd: finiteNonNeg(obj.usd, MAX_USD) ?? 0,
    tokens: finiteNonNeg(obj.tokens ?? obj.amount, MAX_AMOUNT) ?? 0,
    priceUsd: finiteNonNeg(obj.priceUsd ?? obj.price_usd ?? obj.price, MAX_USD) ?? 0,
    origin: toOriginCode(obj.origin),
    masked: toOriginCode(obj.masked),
    maskKind: toMaskKindCode(obj.maskKind ?? obj.mask_kind),
  };
}

/**
 * Parses Blood SVM `/market/explorer/address/<address>` JSON into `ExplorerAddressData`.
 */
export function parseSvmAddress(address: string, svmJson: unknown): ExplorerAddressData | null {
  if (!isAddress(address) || !svmJson || typeof svmJson !== "object" || Array.isArray(svmJson)) return null;
  const page = record(svmJson);
  if (typeof page.address === "string" && page.address !== address && !isAddress(page.address)) return null;

  const solPrice = positiveNum(page.solPrice ?? page.sol, 1e6);

  // Account state from Blood SVM store
  let account: ExplorerAddressData["account"] = null;
  if (page.account && typeof page.account === "object" && !Array.isArray(page.account)) {
    const acc = record(page.account);
    const lamports = nonNegIntOrNull(acc.lamports);
    const owner = isAddress(acc.owner) ? acc.owner : null;
    if (lamports !== null && owner) {
      account = {
        lamports,
        owner,
        ownerName: cleanText(acc.ownerName ?? acc.owner_name, 48) ?? programLabel(owner),
        executable: acc.executable === true || acc.executable === 1,
        dataLen: nonNegInt(acc.dataLen ?? acc.data_len ?? acc.space),
      };
    }
  }

  const solBalance =
    finiteNonNeg(page.solBalance ?? page.sol_balance, 1e9) ??
    (account ? round9(account.lamports / LAMPORTS_PER_SOL) : null);

  // Funding ancestry & funded children
  const fundingChain = list(page.fundingChain ?? page.funding_chain ?? page.funders)
    .map((entry) => parseFundingEdge(entry))
    .filter((edge): edge is ExplorerFundingEdge => edge !== null);

  const fundedChildren = list(page.fundedChildren ?? page.funded_children ?? page.funded)
    .map((entry) => parseFundingEdge(entry, address))
    .filter((edge): edge is ExplorerFundingEdge => edge !== null);

  // Mint info (if this address is a Blood-tracked token mint)
  let mintInfo: ExplorerAddressData["mintInfo"] = null;
  const rawMint = page.mintInfo ?? page.mint_info ?? page.coin;
  if (rawMint && typeof rawMint === "object" && !Array.isArray(rawMint)) {
    const m = record(rawMint);
    const mintAddr = isAddress(m.mint) ? m.mint : address;
    const symbol = cleanText(m.symbol, 20) ?? short(mintAddr, 4);
    const name = cleanText(m.name, 60) ?? symbol;
    const priceUsd = positiveNum(m.priceUsd ?? m.price_usd ?? m.price, MAX_USD);
    const supply = positiveNum(m.supply, MAX_AMOUNT);
    const mcapUsd =
      positiveNum(m.mcapUsd ?? m.mcap_usd ?? m.mcap ?? m.cap, MAX_USD) ??
      (priceUsd !== null && supply !== null ? priceUsd * supply : null);
    mintInfo = {
      mint: mintAddr,
      name,
      symbol,
      maker: isNonSystemAddress(m.maker) ? m.maker : null,
      made: toUnixMs(m.made),
      slot: positiveInt(m.slot ?? m.birthSlot ?? m.birth_slot),
      priceUsd,
      supply,
      mcapUsd,
      holders: nonNegIntOrNull(m.holders),
      whole: m.whole === true || m.whole === 1,
      bonded: toUnixMs(m.bonded),
      pool: isNonSystemAddress(m.pool) ? m.pool : null,
      safety: parseNodeSafetyObject(m.safety),
    };
  }

  // Maker stats
  let maker: ExplorerAddressData["maker"] = null;
  if (page.maker && typeof page.maker === "object" && !Array.isArray(page.maker)) {
    const mk = record(page.maker);
    const made = nonNegInt(mk.made);
    const bonded = Math.min(nonNegInt(mk.bonded), made);
    if (made > 0 || bonded > 0) maker = { made, bonded };
  }

  // Positions and trades
  const positions = list(page.positions)
    .map(parseAddressPosition)
    .filter((p): p is ExplorerAddressPosition => p !== null);

  const trades = list(page.trades)
    .map(parseAddressTrade)
    .filter((t): t is ExplorerAddressTrade => t !== null);

  // Portfolio stats (use explicit SVM stats if provided, else derive from positions)
  const rawStats = page.stats && typeof page.stats === "object" && !Array.isArray(page.stats) ? record(page.stats) : null;
  const derivedHoldingsCount = positions.filter((p) => p.amount).length;
  const derivedBuys = positions.reduce((sum, p) => sum + p.buys, 0);
  const derivedSells = positions.reduce((sum, p) => sum + p.sells, 0);
  const derivedBoughtUsd = positions.reduce((sum, p) => sum + p.boughtUsd, 0);
  const derivedSoldUsd = positions.reduce((sum, p) => sum + p.soldUsd, 0);
  const derivedHoldingsUsd = positions.reduce((sum, p) => sum + (p.worthUsd ?? 0), 0);
  const pricedAll = positions.every((p) => p.pnlUsd !== null) && (rawStats?.pnlUsd ?? rawStats?.pnl_usd) !== null;
  const derivedPnlUsd = positions.reduce((sum, p) => sum + (p.pnlUsd ?? 0), 0);
  const buys = nonNegInt(rawStats?.buys ?? derivedBuys);
  const sells = nonNegInt(rawStats?.sells ?? derivedSells);
  const derivedEarlyCount = positions.filter((p) => p.early).length;
  const derivedHiddenSplitCount = positions.filter((p) => p.received > 0 && p.buys === 0).length;

  const stats: ExplorerAddressData["stats"] = {
    coinsTraded: nonNegInt(rawStats?.coinsTraded ?? rawStats?.coins_traded ?? positions.length),
    holdingsCount: nonNegInt(rawStats?.holdingsCount ?? rawStats?.holdings_count ?? derivedHoldingsCount),
    buys,
    sells,
    boughtUsd: finiteNonNeg(rawStats?.boughtUsd ?? rawStats?.bought_usd, MAX_USD) ?? derivedBoughtUsd,
    soldUsd: finiteNonNeg(rawStats?.soldUsd ?? rawStats?.sold_usd, MAX_USD) ?? derivedSoldUsd,
    holdingsUsd: finiteNonNeg(rawStats?.holdingsUsd ?? rawStats?.holdings_usd, MAX_USD) ?? derivedHoldingsUsd,
    // Whoever has not traded has won nothing and lost nothing, whatever was sent to them.
    pnlUsd: pricedAll && buys + sells > 0 ? (finiteNumber(rawStats?.pnlUsd ?? rawStats?.pnl_usd, -MAX_USD, MAX_USD) ?? derivedPnlUsd) : null,
    earlyCount: nonNegInt(rawStats?.earlyCount ?? rawStats?.early_count ?? derivedEarlyCount),
    hiddenSplitCount: nonNegInt(rawStats?.hiddenSplitCount ?? rawStats?.hidden_split_count ?? derivedHiddenSplitCount),
  };

  // Terminal usage breakdown (parse explicit array or derive from trades)
  const terminals: ExplorerAddressData["terminals"] = [];
  if (Array.isArray(page.terminals)) {
    for (const item of page.terminals) {
      let code: number;
      let count: number;
      let maskedCount: number;
      if (Array.isArray(item)) {
        code = toOriginCode(item[0]);
        count = nonNegInt(item[1]);
        maskedCount = nonNegInt(item[2]);
      } else {
        const obj = record(item);
        code = toOriginCode(obj.code ?? obj.origin);
        count = nonNegInt(obj.count);
        maskedCount = nonNegInt(obj.maskedCount ?? obj.masked_count ?? obj.masked);
      }
      if (code !== ORIGIN.NONE && count > 0) {
        terminals.push({ code, count, maskedCount });
      }
    }
  } else if (trades.length > 0) {
    const byTerm = new Map<number, { count: number; maskedCount: number }>();
    for (const t of trades) {
      if (t.origin === ORIGIN.NONE) continue;
      const cur = byTerm.get(t.origin) ?? { count: 0, maskedCount: 0 };
      cur.count += 1;
      if (t.masked !== ORIGIN.NONE && t.masked !== t.origin) cur.maskedCount += 1;
      byTerm.set(t.origin, cur);
    }
    for (const [code, counts] of [...byTerm.entries()].sort((a, b) => b[1].count - a[1].count || a[0] - b[0])) {
      terminals.push({ code, count: counts.count, maskedCount: counts.maskedCount });
    }
  }

  // Mask events breakdown (parse explicit array or derive from trades)
  const maskEvents: ExplorerAddressData["maskEvents"] = [];
  const rawMaskEvents = page.maskEvents ?? page.mask_events;
  if (Array.isArray(rawMaskEvents)) {
    for (const item of rawMaskEvents) {
      let real: number;
      let decoy: number;
      let maskKind: number;
      let count: number;
      if (Array.isArray(item)) {
        real = toOriginCode(item[0]);
        decoy = toOriginCode(item[1]);
        maskKind = toMaskKindCode(item[2]);
        count = nonNegInt(item[3]);
      } else {
        const obj = record(item);
        real = toOriginCode(obj.real ?? obj.origin);
        decoy = toOriginCode(obj.decoy ?? obj.masked);
        maskKind = toMaskKindCode(obj.maskKind ?? obj.mask_kind);
        count = nonNegInt(obj.count);
      }
      if (decoy !== ORIGIN.NONE && count > 0) {
        maskEvents.push({ real, decoy, maskKind, count });
      }
    }
  } else if (trades.length > 0) {
    const byMask = new Map<string, { real: number; decoy: number; maskKind: number; count: number }>();
    for (const t of trades) {
      if (t.masked === ORIGIN.NONE || t.masked === t.origin) continue;
      const key = `${t.origin}:${t.masked}:${t.maskKind}`;
      const cur = byMask.get(key) ?? { real: t.origin, decoy: t.masked, maskKind: t.maskKind, count: 0 };
      cur.count += 1;
      byMask.set(key, cur);
    }
    maskEvents.push(...[...byMask.values()].sort((a, b) => b.count - a.count));
  }

  // Kind classification
  let kind: ExplorerAddressData["kind"] = "wallet";
  if (typeof page.kind === "string" && VALID_ADDRESS_KINDS.has(page.kind as ExplorerAddressData["kind"])) {
    kind = page.kind as ExplorerAddressData["kind"];
  } else if (account?.executable || programLabel(address)) {
    kind = "program";
  } else if (mintInfo) {
    kind = "mint";
  } else if (page.isPool === true || page.pool === true) {
    kind = "pool";
  }

  const knownFunder = KNOWN_FUNDERS.get(address);
  const label = cleanText(page.label, 48) ?? knownFunder?.label ?? programLabel(address) ?? null;
  const labelKind = coerceFunderKind(page.labelKind ?? page.label_kind) ?? knownFunder?.kind ?? null;

  const rpcTokens: ExplorerAddressData["rpcTokens"] = [];
  for (const item of list(page.rpcTokens ?? page.rpc_tokens)) {
    const obj = record(item);
    const mint = isAddress(obj.mint) ? obj.mint : null;
    const amount = finiteNonNeg(obj.amount);
    if (mint && amount !== null && amount > 0) rpcTokens.push({ mint, amount });
  }

  const source: ExplorerAddressData["source"] =
    page.source === "blood+rpc" || page.source === "rpc" ? page.source : "blood";

  return {
    address,
    kind,
    source,
    label,
    labelKind,
    solPrice,
    solBalance,
    account,
    fundingChain,
    fundedChildren,
    mintInfo,
    maker,
    stats,
    terminals,
    maskEvents,
    positions,
    trades,
    rpcTokens,
  };
}

const KNOWN_NVME_MINTS: ReadonlyMap<string, { symbol: string; name: string; decimals: number; price?: number }> = new Map([
  [WSOL_MINT, { symbol: "WSOL", name: "Wrapped SOL", decimals: 9 }],
  ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", { symbol: "USDC", name: "USD Coin", decimals: 6, price: 1 }],
  ["Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", { symbol: "USDT", name: "Tether USD", decimals: 6, price: 1 }],
  ["J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", { symbol: "JitoSOL", name: "Jito Staked SOL", decimals: 9 }],
  ["mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", { symbol: "mSOL", name: "Marinade Staked SOL", decimals: 9 }],
]);

function base64ByteLength(b64: string): number {
  const clean = b64.replace(/\s+/g, "");
  if (clean.length === 0) return 0;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** Normalizes Unix timestamps in seconds (or milliseconds) to Unix seconds; 0 or invalid returns null. */
function toUnixSec(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const sec = value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  return sec > 0 && Number.isSafeInteger(sec) ? sec : null;
}

function formatNvmeUiAmountString(amountRaw: string, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(18, Math.floor(decimals)));
  const normalized = amountRaw.replace(/^0+(?=\d)/, "");
  if (!/^\d+$/.test(normalized) || normalized === "0") return "0";
  if (safeDecimals === 0) return normalized;
  const padded = normalized.padStart(safeDecimals + 1, "0");
  const whole = padded.slice(0, padded.length - safeDecimals);
  const frac = padded.slice(padded.length - safeDecimals).replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole;
}

function normalizeNvmeTokenProgram(value: unknown): "spl-token" | "token-2022" {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === TOKEN_2022_PROGRAM) return "token-2022";
    const lower = trimmed.toLowerCase();
    if (lower === "token-2022" || lower === "spl-token-2022" || lower === "token2022") {
      return "token-2022";
    }
  }
  return "spl-token";
}

function parseRawUintString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    return trimmed.replace(/^0+(?=\d)/, "");
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value).toString();
  }
  return null;
}

function formatStateErr(value: unknown): string {
  if (typeof value === "string") {
    return cleanText(value, 240) ?? "Transaction failed";
  }
  try {
    return cleanText(JSON.stringify(value), 240) ?? "Transaction failed";
  } catch {
    return "Transaction failed";
  }
}

/**
 * Parses Blood State NVMe `GET /state/account/<address>` JSON into normalized account metadata,
 * preserving `known`, `sure`, and `stale` flags so callers can satisfy the 0-RPC waterfall safely.
 */
export function parseStateAddressAccount(raw: unknown): ParsedStateAddressAccount | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = record(raw);
  if (typeof obj.known !== "boolean" || typeof obj.sure !== "boolean") return null;

  const slot = nonNegInt(obj.slot);
  const known = obj.known;
  const stale = obj.stale === true;
  const changedSlot = positiveInt(obj.changedSlot ?? obj.changed_slot);

  const rawAcc = obj.account;
  const truncated =
    obj.truncated === true ||
    (rawAcc !== null && typeof rawAcc === "object" && !Array.isArray(rawAcc) && record(rawAcc).truncated === true);
  if (truncated) {
    return { slot, known, sure: false, stale, changedSlot, account: null, solBalance: null };
  }

  if (rawAcc !== null && rawAcc !== undefined) {
    if (typeof rawAcc !== "object" || Array.isArray(rawAcc)) {
      return { slot, known, sure: false, stale, changedSlot, account: null, solBalance: null };
    }
    const acc = record(rawAcc);
    const lamports = nonNegIntOrNull(acc.lamports);
    const owner = isAddress(acc.owner) ? acc.owner : null;
    if (lamports === null || !owner) {
      return { slot, known, sure: false, stale, changedSlot, account: null, solBalance: null };
    }
    const rawB64 =
      typeof acc.dataBase64 === "string"
        ? acc.dataBase64
        : typeof acc.data_base64 === "string"
          ? acc.data_base64
          : "";
    const dataLen = nonNegIntOrNull(acc.space ?? acc.dataLen ?? acc.data_len) ?? base64ByteLength(rawB64);
    const account: NonNullable<ExplorerAddressData["account"]> = {
      lamports,
      owner,
      ownerName: programLabel(owner),
      executable: acc.executable === true || acc.executable === 1,
      dataLen,
    };
    return {
      slot,
      known,
      sure: obj.sure,
      stale,
      changedSlot,
      account,
      solBalance: round9(lamports / LAMPORTS_PER_SOL),
    };
  }

  // Provably absent account in a complete NVMe snapshot corresponds to 0 SOL at 0 RPC.
  const solBalance = known && obj.sure && !stale ? 0 : null;
  return {
    slot,
    known,
    sure: obj.sure,
    stale,
    changedSlot,
    account: null,
    solBalance,
  };
}

/**
 * Parses Blood State NVMe `GET /state/tokens/<address>?limit=200` JSON into sorted non-zero
 * `ExplorerNvmeToken` entries enriched with Blood SVM `positions` metadata and valuation.
 * Zero-balance empty ATAs are filtered out of `tokens` and counted in `emptyCount`.
 * A list that was refused or cut before the first token is null: nobody knows whether there is one.
 */
export function parseStateAddressTokens(
  raw: unknown,
  positions: readonly ExplorerAddressPosition[] = [],
  solPrice: number | null = null,
  costs: ReadonlyMap<string, { symbol: string; name: string; price: number | null }> = new Map(),
): ParsedStateAddressTokens | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = record(raw);
  if (!Array.isArray(obj.tokens)) return null;

  const slot = nonNegInt(obj.slot);
  const complete = obj.complete === true;

  const positionByMint = new Map<string, ExplorerAddressPosition>();
  for (const pos of positions) {
    if (!pos || !isAddress(pos.mint)) continue;
    const existing = positionByMint.get(pos.mint);
    if (!existing || (!existing.worthUsd && pos.worthUsd)) {
      positionByMint.set(pos.mint, pos);
    }
  }

  const validSolPrice =
    typeof solPrice === "number" && Number.isFinite(solPrice) && solPrice > 0 && solPrice <= MAX_USD
      ? solPrice
      : null;

  const tokens: ExplorerNvmeToken[] = [];
  const seenPubkeys = new Set<string>();
  let emptyCount = 0;

  for (const entry of obj.tokens) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = record(entry);
    const pubkey = isAddress(item.pubkey) ? item.pubkey : null;
    const mint = isAddress(item.mint) ? item.mint : null;
    const amountRaw = parseRawUintString(item.amount);
    if (!pubkey || !mint || amountRaw === null) continue;
    if (seenPubkeys.has(pubkey)) continue;
    seenPubkeys.add(pubkey);

    if (amountRaw === "0") {
      emptyCount += 1;
      continue;
    }

    const knownMint = KNOWN_NVME_MINTS.get(mint);
    const rawDecimals = item.decimals;
    const decimals =
      typeof rawDecimals === "number" && Number.isInteger(rawDecimals) && rawDecimals >= 0 && rawDecimals <= 18
        ? rawDecimals
        : (knownMint?.decimals ?? 0);

    const uiAmountString = formatNvmeUiAmountString(amountRaw, decimals);
    const parsedUi = Number(uiAmountString);
    const uiAmount = Number.isFinite(parsedUi) && parsedUi >= 0 ? parsedUi : 0;

    const pos = positionByMint.get(mint);
    // What it costs on its page, if it has one.
    const cost = costs.get(mint);
    // Without a name a coin goes by its address, which is no name.
    const called = (text: string | undefined, most: number) => (text === short(mint, 4) ? null : cleanText(text, most));
    const symbol = called(pos?.symbol, 20) ?? knownMint?.symbol ?? called(cost?.symbol, 20);
    const name = called(pos?.name, 60) ?? knownMint?.name ?? called(cost?.name, 60);

    let priceUsd: number | null = null;
    if (cost) {
      priceUsd = cost.price;
    } else if (pos?.amount && pos.worthUsd) {
      const derived = pos.worthUsd / pos.amount;
      if (Number.isFinite(derived) && derived > 0 && derived <= MAX_USD) {
        priceUsd = derived;
      }
    } else if (mint === WSOL_MINT && validSolPrice !== null) {
      priceUsd = validSolPrice;
    } else if (knownMint?.price) {
      priceUsd = knownMint.price;
    }

    let valueUsd: number | null = null;
    if (priceUsd !== null && uiAmount > 0) {
      const computed = uiAmount * priceUsd;
      if (Number.isFinite(computed) && computed > 0 && computed <= MAX_USD) {
        valueUsd = computed >= 1e-4 ? round6(computed) : computed;
      }
    }

    tokens.push({
      pubkey,
      mint,
      amountRaw,
      decimals,
      uiAmount,
      uiAmountString,
      program: normalizeNvmeTokenProgram(item.program),
      symbol,
      name,
      priceUsd,
      valueUsd,
    });
  }

  tokens.sort((a, b) => {
    if (a.valueUsd !== null && b.valueUsd !== null) {
      if (b.valueUsd !== a.valueUsd) return b.valueUsd - a.valueUsd;
    } else if (a.valueUsd !== null) {
      return -1;
    } else if (b.valueUsd !== null) {
      return 1;
    }
    if (b.uiAmount !== a.uiAmount) return b.uiAmount - a.uiAmount;
    return a.mint.localeCompare(b.mint) || a.pubkey.localeCompare(b.pubkey);
  });

  if (!complete && tokens.length === 0) return null;
  return {
    slot,
    complete,
    tokens,
    emptyCount,
  };
}

/** The same amount, but for what is lost when a number is written down. */
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(a, b);

/**
 * What a wallet holds, as the chain has it. The engine adds it up from the trades that it has seen, and where it had not
 * known an account before a trade it took a guess: a wallet with nothing seemed to hold a billion coins. So an amount of
 * the engine is never shown, and its gain only where it had the amount right. What it has no name for gets the one that the
 * chain says.
 */
export function asHeld(
  { positions, stats, trades }: Pick<ExplorerAddressData, "positions" | "stats" | "trades">,
  tokens: ParsedStateAddressTokens | null,
): Pick<ExplorerAddressData, "positions" | "stats" | "trades"> {
  const held = new Map<string, { amount: number } & Pick<ExplorerNvmeToken, "priceUsd" | "symbol" | "name">>();
  for (const { mint, uiAmount, priceUsd, symbol, name } of tokens?.tokens ?? []) held.set(mint, { amount: (held.get(mint)?.amount ?? 0) + uiAmount, priceUsd, symbol, name });
  const called = (what: "symbol" | "name", mint: string, said: string) => (said === short(mint, 4) && held.get(mint)?.[what]) || said;
  const real = positions.map((one) => {
    const has = held.get(one.mint);
    const amount = tokens?.complete ? (has?.amount ?? 0) : null;
    const worthUsd = amount === 0 ? 0 : amount === null || !has || has.priceUsd === null ? null : amount * has.priceUsd;
    // The engine reckons with its own price, which may be that of a small pool.
    const pnlUsd = amount !== null && same(amount, one.amount ?? -1) && worthUsd !== null && one.pnlUsd !== null ? one.pnlUsd + worthUsd - (one.worthUsd ?? 0) : null;
    return { ...one, symbol: called("symbol", one.mint, one.symbol), name: called("name", one.mint, one.name), amount, worthUsd, pnlUsd };
  });
  // The engine lists the positions that are worth the most, by its own books.
  const whole = positions.length >= stats.coinsTraded;
  return {
    positions: real,
    trades: trades.map((one) => ({ ...one, symbol: called("symbol", one.mint, one.symbol) })),
    stats: {
      ...stats,
      holdingsCount: real.filter(({ amount }) => amount).length,
      holdingsUsd: real.reduce((sum, { worthUsd }) => sum + (worthUsd ?? 0), 0),
      pnlUsd: whole && real.length && stats.buys + stats.sells > 0 ? real.reduce<number | null>((sum, { pnlUsd }) => (sum === null || pnlUsd === null ? null : sum + pnlUsd), 0) : null,
    },
  };
}

/**
 * Parses Blood State NVMe `GET /state/signatures/<address>?limit=50` JSON into deduplicated
 * `ExplorerNvmeSignature` rows preserving newest-first slot order.
 */
export function parseStateAddressSignatures(raw: unknown): ParsedStateAddressSignatures | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = record(raw);
  if (!Array.isArray(obj.signatures)) return null;

  const slot = nonNegInt(obj.slot);
  const complete = obj.complete === true;
  const indexedSince = positiveInt(obj.indexedSince ?? obj.indexed_since);

  const signatures: ExplorerNvmeSignature[] = [];
  const seen = new Set<string>();

  for (const entry of obj.signatures) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = record(entry);
    const rawSig = item.signature ?? item.sig;
    if (!isSig(rawSig) || seen.has(rawSig)) continue;
    const itemSlot = nonNegIntOrNull(item.slot);
    if (itemSlot === null) continue;
    seen.add(rawSig);

    const resolved = resolveStateStatus(item);
    signatures.push({
      signature: rawSig,
      slot: itemSlot,
      blockTime: toUnixSec(item.blockTime ?? item.block_time),
      ok: resolved.ok,
      status: resolved.status,
      execVerified: resolved.execVerified,
      err: resolved.err,
    });
  }

  // Without the older ones an empty list does not say that there are none.
  if (!complete && signatures.length === 0) return null;
  return {
    slot,
    complete,
    indexedSince,
    signatures,
  };
}

const BASE64_DECODE = new Int8Array(128).fill(-1);
{
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < alphabet.length; i++) BASE64_DECODE[alphabet.charCodeAt(i)] = i;
}

function decodeBase64Bytes(input: string): Uint8Array | null {
  const clean = input.replace(/\s+/g, "");
  if (clean.length === 0 || clean.length % 4 !== 0) return null;
  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const outLen = (clean.length * 3) / 4 - pad;
  if (outLen <= 0 || outLen > 65_536) return null;
  const out = new Uint8Array(outLen);
  let outPos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const v0 = c0 < 128 ? BASE64_DECODE[c0] : -1;
    const v1 = c1 < 128 ? BASE64_DECODE[c1] : -1;
    const isPad2 = c2 === 61 && i + 4 === clean.length && c3 === 61;
    const isPad3 = c3 === 61 && i + 4 === clean.length;
    const v2 = isPad2 ? 0 : c2 < 128 ? BASE64_DECODE[c2] : -1;
    const v3 = isPad3 ? 0 : c3 < 128 ? BASE64_DECODE[c3] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null;
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outPos++] = (triple >> 16) & 0xff;
    if (!isPad2 && outPos < outLen) out[outPos++] = (triple >> 8) & 0xff;
    if (!isPad3 && outPos < outLen) out[outPos++] = triple & 0xff;
  }
  return out;
}

function readCompactU16(bytes: Uint8Array, cursor: { pos: number }): number | null {
  if (cursor.pos >= bytes.length) return null;
  const first = bytes[cursor.pos++];
  if (first < 0x80) return first;
  if (cursor.pos >= bytes.length) return null;
  const second = bytes[cursor.pos++];
  if (second === 0) return null;
  if (second < 0x80) return (first & 0x7f) | (second << 7);
  if (cursor.pos >= bytes.length) return null;
  const third = bytes[cursor.pos++];
  if (third === 0 || third > 0x03) return null;
  return (first & 0x7f) | ((second & 0x7f) << 7) | (third << 14);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readU64LE(bytes: Uint8Array, offset: number): number | null {
  const lo = readU32LE(bytes, offset);
  const hi = readU32LE(bytes, offset + 4);
  const value = hi * 4_294_967_296 + lo;
  return Number.isSafeInteger(value) ? value : null;
}

function decodeWireInstructionType(program: string, data: Uint8Array): string | null {
  if (program === SYSTEM_PROGRAM && data.length >= 4) {
    switch (readU32LE(data, 0)) {
      case 0:
        return "createAccount";
      case 1:
        return "assign";
      case 2:
        return "transfer";
      case 3:
        return "createAccountWithSeed";
      case 4:
        return "advanceNonceAccount";
      case 5:
        return "withdrawNonceAccount";
      case 6:
        return "initializeNonceAccount";
      case 8:
        return "allocate";
      case 11:
        return "transferWithSeed";
      default:
        return null;
    }
  }
  if ((program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM) && data.length >= 1) {
    switch (data[0]) {
      case 0:
        return "initializeMint";
      case 1:
        return "initializeAccount";
      case 3:
        return "transfer";
      case 4:
        return "approve";
      case 5:
        return "revoke";
      case 6:
        return "setAuthority";
      case 7:
        return "mintTo";
      case 8:
        return "burn";
      case 9:
        return "closeAccount";
      case 10:
        return "freezeAccount";
      case 11:
        return "thawAccount";
      case 12:
        return "transferChecked";
      case 13:
        return "approveChecked";
      case 14:
        return "mintToChecked";
      case 15:
        return "burnChecked";
      case 16:
        return "initializeAccount2";
      case 17:
        return "syncNative";
      case 18:
        return "initializeAccount3";
      case 20:
        return "initializeMint2";
      default:
        return null;
    }
  }
  if (program === COMPUTE_BUDGET_PROGRAM && data.length >= 1) {
    switch (data[0]) {
      case 1:
        return "requestHeapFrame";
      case 2:
        return "setComputeUnitLimit";
      case 3:
        return "setComputeUnitPrice";
      case 4:
        return "setLoadedAccountsDataSizeLimit";
      default:
        return null;
    }
  }
  if (program === ATA_PROGRAM) {
    if (data.length === 0 || data[0] === 0) return "create";
    if (data[0] === 1) return "createIdempotent";
    return null;
  }
  if (program === MEMO_V1_PROGRAM || program === MEMO_V2_PROGRAM) {
    return "memo";
  }
  return null;
}

interface DecodedRawSolanaTx {
  signers: string[];
  programs: string[];
  accountCount: number;
  ixCount: number;
  instructions: ExplorerInstructionSummary[];
  hasMintInit: boolean;
  initMintAddress: string | null;
  hasTokenTransfer: boolean;
  tokenTransferMint: string | null;
  tokenTransferAmount: number | null;
  systemTransferLamports: number;
  systemTransferFrom: string | null;
  systemTransferTo: string | null;
}

/**
 * Pure zero-dependency decoder for raw Solana wire transactions (Legacy and Versioned v0).
 * Extracts signers, invoked programs, top-level instructions, and simple transfer metadata
 * without requiring `@solana/web3.js` or Node-only globals. Never throws on malformed bytes.
 */
function decodeRawSolanaTx(rawBase64: string): DecodedRawSolanaTx | null {
  if (!rawBase64) return null;
  const bytes = decodeBase64Bytes(rawBase64);
  if (!bytes || bytes.length < 68) return null;

  const cursor = { pos: 0 };
  const sigCount = readCompactU16(bytes, cursor);
  if (sigCount === null || sigCount === 0 || sigCount > 127) return null;
  const sigBytesLen = sigCount * 64;
  if (cursor.pos + sigBytesLen >= bytes.length) return null;
  cursor.pos += sigBytesLen;

  const firstMsgByte = bytes[cursor.pos++];
  let versioned = false;
  let numRequiredSignatures: number;
  if ((firstMsgByte & 0x80) !== 0) {
    const version = firstMsgByte & 0x7f;
    if (version !== 0 || cursor.pos >= bytes.length) return null;
    versioned = true;
    numRequiredSignatures = bytes[cursor.pos++];
  } else {
    numRequiredSignatures = firstMsgByte;
  }

  if (cursor.pos + 2 > bytes.length) return null;
  const numReadonlySigned = bytes[cursor.pos++];
  const numReadonlyUnsigned = bytes[cursor.pos++];
  if (
    numRequiredSignatures === 0 ||
    numRequiredSignatures !== sigCount ||
    numReadonlySigned >= numRequiredSignatures
  ) {
    return null;
  }

  const staticKeyCount = readCompactU16(bytes, cursor);
  if (
    staticKeyCount === null ||
    staticKeyCount === 0 ||
    staticKeyCount > 256 ||
    numRequiredSignatures + numReadonlyUnsigned > staticKeyCount
  ) {
    return null;
  }
  if (cursor.pos + staticKeyCount * 32 + 32 > bytes.length) return null;

  const staticKeys: string[] = [];
  for (let i = 0; i < staticKeyCount; i++) {
    staticKeys.push(base58(bytes.subarray(cursor.pos, cursor.pos + 32)));
    cursor.pos += 32;
  }

  // Skip 32-byte recentBlockhash.
  cursor.pos += 32;

  const ixCount = readCompactU16(bytes, cursor);
  if (ixCount === null || ixCount > 256) return null;

  const programs: string[] = [];
  const seenPrograms = new Set<string>();
  const instructions: ExplorerInstructionSummary[] = [];
  let hasMintInit = false;
  let initMintAddress: string | null = null;
  let hasTokenTransfer = false;
  let tokenTransferMint: string | null = null;
  let tokenTransferAmount: number | null = null;
  let systemTransferLamports = 0;
  let systemTransferFrom: string | null = null;
  let systemTransferTo: string | null = null;

  for (let i = 0; i < ixCount; i++) {
    if (cursor.pos >= bytes.length) return null;
    const programIdIndex = bytes[cursor.pos++];
    const acctLen = readCompactU16(bytes, cursor);
    if (acctLen === null || cursor.pos + acctLen > bytes.length) return null;
    const acctIndices = bytes.subarray(cursor.pos, cursor.pos + acctLen);
    cursor.pos += acctLen;

    const dataLen = readCompactU16(bytes, cursor);
    if (dataLen === null || cursor.pos + dataLen > bytes.length) return null;
    const ixData = bytes.subarray(cursor.pos, cursor.pos + dataLen);
    cursor.pos += dataLen;

    if (programIdIndex >= staticKeys.length) continue;
    const program = staticKeys[programIdIndex];
    if (!isAddress(program)) continue;

    if (!seenPrograms.has(program)) {
      seenPrograms.add(program);
      programs.push(program);
    }

    const type = decodeWireInstructionType(program, ixData);
    const rawAccounts: string[] = [];
    for (let a = 0; a < acctIndices.length; a++) {
      const idx = acctIndices[a];
      if (idx < staticKeys.length && isAddress(staticKeys[idx])) {
        rawAccounts.push(staticKeys[idx]);
      }
    }

    // Align source -> destination ordering for transferChecked and transferWithSeed.
    let orderedAccounts = rawAccounts;
    if (type === "transferChecked" && acctIndices.length >= 3) {
      const src = acctIndices[0] < staticKeys.length ? staticKeys[acctIndices[0]] : null;
      const mint = acctIndices[1] < staticKeys.length ? staticKeys[acctIndices[1]] : null;
      const dst = acctIndices[2] < staticKeys.length ? staticKeys[acctIndices[2]] : null;
      const rest = rawAccounts.filter((k) => k !== src && k !== dst && k !== mint);
      orderedAccounts = [src, dst, ...rest, mint].filter((k): k is string => k !== null);
    } else if (type === "transferWithSeed" && acctIndices.length >= 3) {
      const src = acctIndices[0] < staticKeys.length ? staticKeys[acctIndices[0]] : null;
      const base = acctIndices[1] < staticKeys.length ? staticKeys[acctIndices[1]] : null;
      const dst = acctIndices[2] < staticKeys.length ? staticKeys[acctIndices[2]] : null;
      const rest = rawAccounts.filter((k) => k !== src && k !== dst && k !== base);
      orderedAccounts = [src, dst, base, ...rest].filter((k): k is string => k !== null);
    }

    const accounts: string[] = [];
    const seenAccounts = new Set<string>();
    for (const acc of orderedAccounts) {
      if (!seenAccounts.has(acc)) {
        seenAccounts.add(acc);
        accounts.push(acc);
      }
    }

    instructions.push({
      program,
      programName: programLabel(program),
      type,
      accounts,
    });

    if (type === "initializeMint" || type === "initializeMint2") {
      hasMintInit = true;
      if (!initMintAddress && acctIndices.length > 0 && acctIndices[0] < staticKeys.length) {
        const candidate = staticKeys[acctIndices[0]];
        if (isNonSystemAddress(candidate)) initMintAddress = candidate;
      }
    } else if (
      program === SYSTEM_PROGRAM &&
      (type === "transfer" || type === "createAccount" || type === "transferWithSeed") &&
      ixData.length >= 12
    ) {
      const lamports = readU64LE(ixData, 4);
      const srcIdx = acctIndices.length > 0 ? acctIndices[0] : 255;
      const dstIdx = type === "transferWithSeed" ? (acctIndices.length > 2 ? acctIndices[2] : 255) : (acctIndices.length > 1 ? acctIndices[1] : 255);
      const src = srcIdx < staticKeys.length ? staticKeys[srcIdx] : null;
      const dst = dstIdx < staticKeys.length ? staticKeys[dstIdx] : null;
      if (lamports !== null && lamports > systemTransferLamports && src && dst && src !== dst) {
        systemTransferLamports = lamports;
        systemTransferFrom = src;
        systemTransferTo = dst;
      }
    } else if (
      (program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM) &&
      (type === "transfer" || type === "transferChecked")
    ) {
      hasTokenTransfer = true;
      if (type === "transferChecked" && ixData.length >= 10 && acctIndices.length >= 3) {
        const mintIdx = acctIndices[1];
        const candidateMint = mintIdx < staticKeys.length ? staticKeys[mintIdx] : null;
        const rawAmt = readU64LE(ixData, 1);
        const decimals = ixData[9];
        if (
          candidateMint &&
          isNonSystemAddress(candidateMint) &&
          candidateMint !== WSOL_MINT &&
          rawAmt !== null &&
          decimals <= 18
        ) {
          const ui = round9(rawAmt / 10 ** decimals);
          if (ui > 0 && (tokenTransferAmount === null || ui > tokenTransferAmount)) {
            tokenTransferMint = candidateMint;
            tokenTransferAmount = ui;
          }
        }
      }
    }
  }

  let altAccountCount = 0;
  if (versioned && cursor.pos < bytes.length) {
    const lookupCount = readCompactU16(bytes, cursor);
    if (lookupCount === null || lookupCount > 64) return null;
    for (let i = 0; i < lookupCount; i++) {
      if (cursor.pos + 32 > bytes.length) return null;
      cursor.pos += 32;
      const wLen = readCompactU16(bytes, cursor);
      if (wLen === null || cursor.pos + wLen > bytes.length) return null;
      cursor.pos += wLen;
      const rLen = readCompactU16(bytes, cursor);
      if (rLen === null || cursor.pos + rLen > bytes.length) return null;
      cursor.pos += rLen;
      altAccountCount += wLen + rLen;
    }
  }

  return {
    signers: staticKeys.slice(0, numRequiredSignatures),
    programs,
    accountCount: staticKeys.length + altAccountCount,
    ixCount,
    instructions,
    hasMintInit,
    initMintAddress,
    hasTokenTransfer,
    tokenTransferMint,
    tokenTransferAmount,
    systemTransferLamports,
    systemTransferFrom,
    systemTransferTo,
  };
}

/**
 * Parses Level 3 Blood State NVMe `GET /state/block/<slot>` JSON into `ExplorerBlockDetailData`
 * at 0 external RPC, enriching leader/shred metadata from `/live` and Prophet schedules when available.
 * Returns `null` when `stateJson` is null, malformed, or does not represent a valid block for `slot`.
 */
export function parseStateBlockDetail(
  slot: number,
  stateJson: unknown,
  liveJson?: unknown,
  leaderSources?: ExplorerLeaderSources,
): ExplorerBlockDetailData | null {
  if (!Number.isSafeInteger(slot) || slot <= 0) return null;
  if (!stateJson || typeof stateJson !== "object" || Array.isArray(stateJson)) return null;

  const obj = record(stateJson);
  if (obj.found !== true) return null;

  const parsedSlot = positiveInt(obj.slot);
  if (parsedSlot === null || parsedSlot !== slot) return null;

  const liveMaps = liveJson ? parseLiveBlocksMap(liveJson) : null;
  const liveMeta = liveMaps?.bySlot.get(slot);
  const turnMeta =
    !liveMeta?.leader && liveMaps
      ? liveMaps.byTurn.get(Math.floor(slot / SLOTS_PER_LEADER_TURN))
      : undefined;
  const stateBadge = parseBadge(obj.leader ?? obj.who ?? obj.validator ?? obj.leaderKey);

  let hash = cleanText(obj.blockhash ?? obj.hash, 64);
  if (hash === SYSTEM_PROGRAM) hash = null;
  hash = hash ?? liveMeta?.hash ?? null;

  const parent = positiveInt(obj.parentSlot ?? obj.parent_slot ?? obj.parent) ?? liveMeta?.parent ?? null;
  const at = toUnixMs(obj.blockTime ?? obj.block_time ?? obj.at) ?? liveMeta?.at ?? null;

  const txs: ExplorerTxSummary[] = [];
  const seen = new Set<string>();
  let totalValidSigs = 0;

  // The state lists them twice: only with their signatures, and with how they ended.
  const rows = list(obj.transactions);
  for (const entry of rows.length ? rows : list(obj.signatures)) {
    let sig: string | null = null;
    let ok: boolean | null = null;
    let status: ExplorerTxStatus = "unknown";
    let execVerified = false;
    let signer: string | null = null;
    let fee: number | null = null;
    let itemAt = at;

    if (typeof entry === "string") {
      sig = isSig(entry) ? entry : null;
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const item = record(entry);
      const rawSig = item.signature ?? item.sig;
      sig = isSig(rawSig) ? rawSig : null;
      const resolved = resolveStateStatus(item);
      ok = resolved.ok;
      status = resolved.status;
      execVerified = resolved.execVerified;
      signer = isNonSystemAddress(item.signer) ? item.signer : null;
      fee = nonNegIntOrNull(item.fee);
      itemAt = toUnixMs(item.blockTime ?? item.block_time ?? item.at) ?? at;
    }

    if (!sig || seen.has(sig)) continue;
    seen.add(sig);
    totalValidSigs += 1;

    txs.push({
      sig,
      slot,
      at: itemAt,
      ok,
      status,
      execVerified,
      kind: "other",
      signer,
      mint: null,
      symbol: null,
      sol: null,
      usd: null,
      origin: ORIGIN.NONE,
      masked: ORIGIN.NONE,
      maskKind: MASK_KIND.NONE,
      units: null,
      fee,
    });
  }

  const txCount = nonNegIntOrNull(obj.txCount ?? obj.tx_count) ?? liveMeta?.txCount ?? totalValidSigs;
  const signatures = liveMeta?.signatures ?? (totalValidSigs > 0 ? totalValidSigs : null);

  const [block] = applyLeaderFallbacks(
    [
      {
        slot,
        parent,
        at,
        lateMs: liveMeta?.lateMs ?? null,
        txCount,
        ran: null,
        passed: null,
        execUs: null,
        births: 0,
        swaps: 0,
        fundings: 0,
        maskedCount: 0,
        hash,
        leader: stateBadge.leader ?? liveMeta?.leader ?? turnMeta?.leader ?? null,
        leaderName:
          cleanText(obj.leaderName ?? obj.leader_name, 40) ??
          stateBadge.leaderName ??
          liveMeta?.leaderName ??
          turnMeta?.leaderName ??
          null,
        shreds: liveMeta?.shreds ?? null,
        signatures,
        source: "blood",
      },
    ],
    leaderSources,
  );

  return {
    block,
    txs,
  };
}

/**
 * Parses Level 3 Blood State NVMe `GET /state/tx/<sig>` JSON into `ExplorerTxDetailData`
 * at 0 RPC, decoding wire-level signers, programs, and top-level instructions from `rawBase64`
 * when available and falling back cleanly to indexed metadata otherwise.
 */
export function parseStateTxDetail(sig: string, stateJson: unknown): ExplorerTxDetailData | null {
  if (!isSig(sig)) return null;
  if (!stateJson || typeof stateJson !== "object" || Array.isArray(stateJson)) return null;

  const obj = record(stateJson);
  if (obj.found !== true) return null;

  const slot = positiveInt(obj.slot);
  if (slot === null) return null;

  const resolvedStatus = resolveStateStatus(obj);
  const ok = resolvedStatus.ok;
  const status = resolvedStatus.status;
  const execVerified = resolvedStatus.execVerified;
  const err = resolvedStatus.err;
  const at = toUnixMs(obj.blockTime ?? obj.block_time ?? obj.at);
  const fee = nonNegIntOrNull(obj.fee);
  const units = nonNegIntOrNull(obj.units ?? obj.unitsConsumed ?? obj.units_consumed ?? obj.cu);
  const logs = list(obj.logs).filter((line): line is string => typeof line === "string");

  const rawBase64 =
    typeof obj.rawBase64 === "string"
      ? obj.rawBase64
      : typeof obj.raw_base64 === "string"
        ? obj.raw_base64
        : "";
  const decoded = decodeRawSolanaTx(rawBase64);

  const jsonSigners = list(obj.signers).filter(isAddress);
  const jsonPrograms = list(obj.programs).filter(isAddress);
  const signers = mergeUniqueAddresses(jsonSigners, decoded?.signers);
  const programs = mergeUniqueAddresses(jsonPrograms, decoded?.programs);
  const signer = signers.find(isNonSystemAddress) ?? null;

  const instructions: ExplorerInstructionSummary[] =
    decoded && decoded.instructions.length > 0
      ? decoded.instructions
      : programs.map((program) => ({
          program,
          programName: programLabel(program),
          type: null,
          accounts: [],
        }));

  // Choose primary program: DEX/router > non-boilerplate app program > System Program > first.
  let primaryProgram: string | null = null;
  for (const prog of programs) {
    if (DEX_AND_ROUTER_PROGRAMS.has(prog)) {
      primaryProgram = prog;
      break;
    }
  }
  if (!primaryProgram) {
    for (const prog of programs) {
      if (!BOILERPLATE_PROGRAMS.has(prog) && prog !== SYSTEM_PROGRAM) {
        primaryProgram = prog;
        break;
      }
    }
  }
  if (!primaryProgram) {
    for (const prog of programs) {
      if (!BOILERPLATE_PROGRAMS.has(prog)) {
        primaryProgram = prog;
        break;
      }
    }
  }
  if (!primaryProgram && programs.length > 0) {
    primaryProgram = programs[0];
  }

  const hasDexProgram = programs.some((p) => DEX_AND_ROUTER_PROGRAMS.has(p));
  const onlySystemAndBoilerplate =
    programs.length > 0 && programs.every((p) => p === SYSTEM_PROGRAM || BOILERPLATE_PROGRAMS.has(p));

  let kind: ExplorerTxSummary["kind"] = "other";
  let mint: string | null = null;
  let tokens: number | null = null;
  let sol: number | null = null;
  let funder: string | null = null;
  let funderLabel: string | null = null;

  if (decoded?.hasMintInit) {
    kind = "create";
    mint = decoded.initMintAddress;
  } else if (decoded && decoded.systemTransferLamports > 0 && onlySystemAndBoilerplate) {
    const transferredSol = round6(decoded.systemTransferLamports / LAMPORTS_PER_SOL);
    sol = transferredSol;
    funder = decoded.systemTransferFrom;
    funderLabel = funder ? (KNOWN_FUNDERS.get(funder)?.label ?? null) : null;
    kind = transferredSol >= FUNDING_MIN_SOL ? "funding" : "transfer";
  } else if (decoded?.hasTokenTransfer && !hasDexProgram) {
    kind = "transfer";
    mint = decoded.tokenTransferMint;
    tokens = decoded.tokenTransferAmount;
  } else if (decoded && decoded.systemTransferLamports > 0 && !hasDexProgram) {
    sol = round6(decoded.systemTransferLamports / LAMPORTS_PER_SOL);
    funder = decoded.systemTransferFrom;
    funderLabel = funder ? (KNOWN_FUNDERS.get(funder)?.label ?? null) : null;
    kind = "transfer";
  }

  const accountCount = nonNegIntOrNull(obj.accountCount ?? obj.account_count) ?? decoded?.accountCount ?? null;
  const ixCount = nonNegIntOrNull(obj.ixCount ?? obj.ix_count) ?? decoded?.ixCount ?? null;

  return {
    sig,
    slot,
    at,
    ok,
    status,
    execVerified,
    ...(obj.source === "archive" ? { archived: true } : {}),
    err,
    source: "blood",
    kind,
    signer,
    mint,
    symbol: null,
    name: null,
    sol,
    usd: null,
    tokens,
    priceUsd: null,
    origin: ORIGIN.NONE,
    masked: ORIGIN.NONE,
    maskKind: MASK_KIND.NONE,
    program: primaryProgram,
    programName: primaryProgram ? programLabel(primaryProgram) : null,
    fee,
    units,
    accountCount,
    ixCount,
    funder,
    funderLabel,
    solChanges: [],
    tokenChanges: [],
    instructions,
    logs,
    signers,
    programs,
  };
}
