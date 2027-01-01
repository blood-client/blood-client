import { atNode } from "./door.ts";
import { GLYPHS } from "./glyphs.ts";
import { DOORS } from "./open-api.ts";

// What somebody can build with: our addresses, and for each of them things to ask, as code that runs the way it stands there. The button beside it
// runs the same question, so what the page shows cannot differ from what it does.

const RPC = "https://rpc.bloodclient.app";
const SOCKET = "wss://rpc.bloodclient.app";
const GRPC = "https://grpc.bloodclient.app";
const SHREDS = "https://shreds.bloodclient.app";
const COINS = "https://bloodclient.app/api/v1";
const CHAIN = "https://node.bloodclient.app/state";
const REPO = "https://github.com/blood-client/blood-client";

const BLOOD = "SNKYX2Lf3g146FMDXri48Cqi9cWi3SStbno74Ndpump";
/** Our own wallet: it buys back and burns, and everybody may look at it. */
const WALLET = "PLaT9j1G4fh8iKeeevYCtmSy6yt1ZTdRCmDgjd9QAeE";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
/** One of its buybacks, of 29 December 2026, and the block that it is in. */
const SIGNATURE = "64ATEQ6BwQiMSngDny8CWiWb1q54ZgKcWuogDu46wEZK6scA9gv3xBGp7uLDGQiE7mq2k3YYWxKfnZbbZaWWVvmJ";
const SLOT = "487301030";

/** A `url` has the name of its `slot` between braces where the value goes. */
export type Question =
  | { by: "get"; url: string; slot?: [name: string, value: string] }
  | { by: "rpc"; method: string; params: unknown[] }
  | { by: "socket"; method: string; params: unknown[] };
export type Piece = { name: string; says: string; code: string; ask?: Question; address?: string };
export type Kit = { name: string; art: string; says: string; address: string; pieces: Piece[]; more?: [href: string, label: string] };

/** A value the way somebody writes it into a program. */
function js(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(js).join(", ")}]`;
  if (value && typeof value === "object") return `{ ${Object.entries(value).map(([key, one]) => `${key}: ${js(one)}`).join(", ")} }`;
  return JSON.stringify(value);
}

const message = ({ method, params }: { method: string; params: unknown[] }, indent: string) =>
  ["jsonrpc: \"2.0\"", "id: 1", `method: ${js(method)}`, `params: [${params.length > 1 ? `\n${params.map((one) => `${indent}  ${js(one)},\n`).join("")}${indent}` : params.map(js).join("")}]`].map((line) => `${indent}${line},\n`).join("");

/** Where such a question goes. */
export const urlOf = ({ url, slot }: Extract<Question, { by: "get" }>) => (slot ? url.replace(`{${slot[0]}}`, encodeURIComponent(slot[1])) : url);

/** The program that asks this. */
export function codeOf(ask: Question): string {
  if (ask.by === "get") {
    const [name, value] = ask.slot ?? [];
    const url = name ? `\`${ask.url.replace(`{${name}}`, `$\{${name}}`)}\`` : js(ask.url);
    return `${name ? `const ${name} = ${js(value)};\n` : ""}const answer = await fetch(${url});\n\nconsole.log(await answer.json());`;
  }
  if (ask.by === "rpc") {
    return `const answer = await fetch("${RPC}", {\n  method: "POST",\n  headers: { "content-type": "application/json" },\n  body: JSON.stringify({\n${message(ask, "    ")}  }),\n});\n\nconsole.log(await answer.json());`;
  }
  return `const socket = new WebSocket("${SOCKET}");\n\nsocket.onopen = () => socket.send(JSON.stringify({\n${message(ask, "  ")}}));\nsocket.onmessage = ({ data }) => console.log(JSON.parse(data));`;
}

const asks = (name: string, says: string, ask: Question): Piece => ({ name, says, code: codeOf(ask), ask });
const call = (method: string, says: string, ...params: unknown[]) => asks(method, says, { by: "rpc", method, params });
const hear = (method: string, says: string, ...params: unknown[]) => asks(method, says, { by: "socket", method, params });

const STREAM = `// npm install @triton-one/yellowstone-grpc@4
import Yellowstone, { CommitmentLevel } from "@triton-one/yellowstone-grpc";

const Client = Yellowstone.default ?? Yellowstone;
const client = new Client("${GRPC}", undefined, undefined);
const stream = await client.subscribe();

stream.on("data", ({ transaction }) => {
  if (transaction) console.log(transaction.slot, transaction.transaction);
});
stream.write({
  transactions: {
    pump: {
      accountInclude: ["${PUMP}"],
      accountExclude: [],
      accountRequired: [],
    },
  },
  commitment: CommitmentLevel.PROCESSED,
  accounts: {}, slots: {}, transactionsStatus: {},
  blocks: {}, blocksMeta: {}, entry: {}, accountsDataSlice: [],
});`;

const ENTRIES = `// npm install @grpc/grpc-js
import { Client, credentials } from "@grpc/grpc-js";

const client = new Client("${SHREDS.slice(8)}:443", credentials.createSsl());
const bytes = (message) => message;

client
  .makeServerStreamRequest("/shredstream.ShredstreamProxy/SubscribeEntries", bytes, bytes, Buffer.alloc(0))
  .on("data", (entries) => console.log(entries.length, "bytes"));`;

/** What to put where the address of a coin page has a hole. */
const FILLED: Record<string, [name: string, value: string]> = { "<mint>": ["coin", BLOOD], "<1m, 5m, 1h, 6h or 24h>": ["time", "1h"], "<words>": ["words", "blood"] };

export const KITS: Kit[] = [
  {
    name: "RPC",
    art: GLYPHS["/rpc"],
    says: "Every Solana method, sending too. Give this address to web3.js or any other library.",
    address: RPC,
    pieces: [
      call("getBalance", "The SOL of a wallet", WALLET),
      call("getTokenAccountsByOwner", "The coins of a wallet", WALLET, { programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" }, { encoding: "jsonParsed" }),
      call("getSignaturesForAddress", "What a wallet did", WALLET, { limit: 5 }),
      call("getTransaction", "One transaction in full", SIGNATURE, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }),
      call("getPriorityFeeEstimate", "What a fast transaction costs now", { accountKeys: [PUMP], options: { includeAllPriorityFeeLevels: true } }),
    ],
    more: ["/rpc", "All methods"],
  },
  {
    name: "WebSocket",
    art: GLYPHS["/api/live"],
    says: "Hear about a wallet, a coin or a transaction the moment something happens.",
    address: SOCKET,
    pieces: [
      hear("logsSubscribe", "Every transaction of a coin, a wallet or a program", { mentions: [PUMP] }, { commitment: "processed" }),
      hear("accountSubscribe", "An account, whenever it changes", "SysvarC1ock11111111111111111111111111111111", { encoding: "jsonParsed", commitment: "processed" }),
      hear("slotSubscribe", "Every new block"),
    ],
    more: ["/docs/rpc-api", "All subscriptions"],
  },
  {
    name: "gRPC",
    art: GLYPHS["/shreds"],
    says: "Every transaction of Solana as one stream. Yellowstone and ShredStream, so bots that speak them only change the address.",
    address: GRPC,
    pieces: [
      { name: "Yellowstone", says: "Transactions, accounts and blocks, with filters", code: STREAM },
      { name: "ShredStream", says: "The raw entries of a block, before anybody has run them", code: ENTRIES, address: SHREDS },
    ],
  },
  {
    name: "Market API",
    art: GLYPHS["/screener"],
    says: "Everything our screener knows about a coin: price, trades, chart, holders, bundles and pools.",
    address: COINS,
    pieces: DOORS.map(([path, says]) => {
      const hole = /<.*>/.exec(path)?.[0];
      const slot = hole ? FILLED[hole] : undefined;
      return asks(path.replace(/<1m.*>/, "<time>"), says, { by: "get", url: `${COINS}${hole ? path.replace(hole, `{${slot![0]}}`) : path}`, slot });
    }),
  },
  {
    name: "Explorer API",
    art: GLYPHS["/explorer"],
    says: "Transactions, blocks and wallets, straight out of our own database.",
    address: CHAIN,
    pieces: [
      asks("/signatures/<address>", "Everything a wallet did, newest first", { by: "get", url: `${CHAIN}/signatures/{wallet}?limit=5`, slot: ["wallet", WALLET] }),
      asks("/tx/<signature>", "What happened to a transaction", { by: "get", url: `${CHAIN}/tx/{signature}`, slot: ["signature", SIGNATURE] }),
      asks("/tokens/<wallet>", "Every coin in a wallet", { by: "get", url: `${CHAIN}/tokens/{wallet}`, slot: ["wallet", WALLET] }),
      asks("/holders/<mint>", "Everybody who holds a coin", { by: "get", url: `${CHAIN}/holders/{coin}?limit=5`, slot: ["coin", BLOOD] }),
      asks("/block/<slot>", "All transactions of a block", { by: "get", url: `${CHAIN}/block/{slot}`, slot: ["slot", SLOT] }),
    ],
  },
  {
    name: "Source",
    art: GLYPHS["/source"],
    says: "All of it is open, under the MIT license. Run it yourself or build on a part of it.",
    address: REPO,
    pieces: [
      { name: "Your own node", says: "It finds the network by itself. No RPC behind it", code: `git clone ${REPO}\ncd blood-client\n\n# Your node, and the site on http://localhost:4710\nnpm run play` },
      { name: "Your own database", says: "Every account and transaction on your machine", code: `git clone ${REPO}\ncd blood-client\n\ndocker build -t bloodclient .\ndocker run --rm -p 8090:8090 -v blood-state-data:/data bloodclient state` },
    ],
    more: [REPO, "GitHub"],
  },
];

/** Beyond this an answer is cut: a page is no place for megabytes. */
const SHOWN = 6_000;
const [PATIENCE_MS, LISTENS_MS, HEARD] = [15_000, 8_000, 5];
const words = (text: string) => {
  let nice = text;
  try {
    nice = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    // Then it stays as it came.
  }
  return nice.length > SHOWN ? `${nice.slice(0, SHOWN)}\n…` : nice;
};

/** Asks it for real. `tell` gets what came so far, and of a socket that is the first few messages. */
export async function run(ask: Question, tell: (text: string) => void, over: AbortSignal): Promise<void> {
  if (ask.by !== "socket") {
    const signal = AbortSignal.any([over, AbortSignal.timeout(PATIENCE_MS)]);
    const answer = ask.by === "get"
      ? await fetch(urlOf(ask), { signal })
      // Plain text, so that the browser does not ask first whether it may.
      : await fetch(atNode(RPC), { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: ask.method, params: ask.params }), signal });
    return tell(words(await answer.text()));
  }
  await new Promise<void>((done, failed) => {
    const [socket, heard]: [WebSocket, string[]] = [new WebSocket(atNode(`${SOCKET}/ws`)), []];
    const end = () => {
      clearTimeout(timer);
      socket.close();
      if (heard.length) done();
      else failed(new Error("nothing came"));
    };
    const timer = setTimeout(end, LISTENS_MS);
    over.addEventListener("abort", end);
    socket.onopen = () => socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: ask.method, params: ask.params }));
    socket.onerror = end;
    socket.onmessage = ({ data }) => {
      heard.push(words(String(data)).slice(0, SHOWN / HEARD));
      tell(heard.join("\n\n"));
      if (heard.length >= HEARD) end();
    };
  });
}
