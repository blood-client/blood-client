import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The script that looks at the site after a deployment, against a site and a node made of thin air. What must be called broken
// is called broken, and nothing else.

/** Proofs as our state server gives them out: its own test writes them. The account in them is the coin of this site. */
const PROOFS = JSON.parse(readFileSync(new URL("../../packages/verify/fixtures/served-proofs.json", import.meta.url), "utf8"));
const COIN: string = PROOFS.account.pubkey;
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POOL = "7xH9W2u7EJdvoDxmheTrCL46TMByQAVMNXrAEUy77Bbi";
const WALLET = "PLaT9j1G4fh8iKeeevYCtmSy6yt1ZTdRCmDgjd9QAeE";
const NEWEST = PROOFS.block.slot + 20;
const [SOL_USD, PRICE, SUPPLY] = [60, 0.0003, 1e9];

/** How things stand. Everything is fine unless a test says otherwise. */
const FINE = {
  /** So many seconds ago the engine last knew the price. */
  known: 1,
  /** What the engine says a coin costs, and what is in its pool. */
  price: PRICE,
  pool: PRICE,
  /** What the pools of SOL and USDC say, and how old the newest block is. */
  venue: SOL_USD,
  late: 1,
  balance: "2000000000",
  valid: true,
  compiler: true,
  /** So often a route fails before it answers. */
  fails: {} as Record<string, number>,
  proof: PROOFS.block as Record<string, unknown>,
  transaction: PROOFS.transaction as Record<string, unknown>,
};
type World = typeof FINE;

const row = (mint: string, ticker: string, price: number, pool: string) => [mint, ticker, ticker, 1, price, price / SOL_USD, SUPPLY, 1, 1, 1, 1, 1, null, 1, pool, 1, null, 0, 0, 0, 1];
const signature: string = PROOFS.transaction.txSignature;

function rpc(world: World, method: string, params: unknown[]): unknown {
  if (method === "getSlot") return NEWEST;
  if (method === "getSlotLeaders") return params[0] === PROOFS.block.slot ? [PROOFS.block.leader] : [];
  if (method === "isBlockhashValid") return { value: world.valid };
  if (method === "getProgramAccounts") return { value: [] };
  if (method === "getBalance") return { value: 2_000_000_000 };
  if (method === "getMultipleAccounts") return { context: { slot: NEWEST - 200 }, value: [{}, {}] };
  throw new Error(`nobody answers ${method}`);
}

/** What the site and the node say at an address: a status and a body, or only a body if all is well. */
function reply(world: World, path: string, body: { method: string; params: unknown[] } | null): unknown {
  const [ms, seconds] = [Date.now(), Math.floor(Date.now() / 1000)];
  const [, , what, ...rest] = path.split("/");
  if (path === "/state/rpc") return { result: rpc(world, body!.method, body!.params) };
  if (path === "/state/v1/proof/epoch") return { latestProofSlot: NEWEST };
  if (path === "/state/v1/proof/block/latest") return world.proof;
  if (path === `/state/v1/proof/tx/${signature}?v=3`) return world.transaction;
  if (path === `/state/v1/proof/account/${COIN}`) return PROOFS.account;
  if (!path.startsWith("/api/")) return `<html><head><title>${path}</title></head></html>`;

  const token = (mint: string, price: number) => ({ mint, symbol: mint === COIN ? "BLOOD" : "SOL", price });
  const coins = [row(COIN, "BLOOD", world.price, POOL), ...Array.from({ length: 12 }, (_, i) => row(`${i}pump`, `C${i}`, world.price, POOL))];
  // What a pool of concentrated liquidity counts in: so many steps of a thousandth, from the smallest unit of one to that of the other.
  const step = Math.round(Math.log(world.venue / 1000) / Math.log(1.001));
  switch (what) {
    case "explorer":
      if (rest[0] === "overview") {
        const blocks = Array.from({ length: 10 }, (_, i) => ({ slot: NEWEST - i, at: ms - world.late * 1000 - i * 220 }));
        return { at: ms, solPrice: SOL_USD, slot: NEWEST, nodes: 3900, blocks, txs: [{ sig: signature, slot: NEWEST }] };
      }
      if (rest[0] === "block") return { block: { slot: Number(rest[1]), txCount: 500 }, txs: [{}] };
      if (rest[0] === "tx") return { sig: rest[1], status: "ok", kind: "swap", slot: NEWEST };
      return { kind: "wallet", solBalance: Number(world.balance) / 1e9 };
    case "live": return { at: ms, slot: NEWEST, nodes: 3900 };
    case "v1": return { price: world.price, marketCap: world.price * SUPPLY, holders: 861 };
    case "replay": return { ready: true, at: seconds, coins: 60_000, ran: 9 };
    case "tx": return { status: "done", slot: NEWEST };
    case "coin": return { coin: token(COIN, world.price) };
    case "curve": return { coin: { decimals: 6, quote: { mint: SOL, decimals: 9 }, at: "pool", curve: null, pool: { coins: "1000000000", quote: String(Math.round((world.pool / SOL_USD) * 1e12)) } } };
    case "candles": return { candles: [{ time: seconds, close: world.price * SUPPLY }] };
    case "market":
      if (rest[0] === "of") return { rows: coins.slice(0, 1) };
      if (rest[0] === "top") return { rows: coins };
      if (rest[0] === "candles") return { candles: [], known: seconds - world.known };
      if (rest[0] === "trades") return { trades: [[1, signature, seconds - world.known]] };
      return { pools: [[POOL, "PumpSwap"]] };
    case "coins": return { at: ms, newest: [{}] };
    case "about": return { name: "Blood Client", symbol: "BLOOD", image: "/api/coin-image/x" };
    case "safety": return { score: 90 };
    case "tokens":
      if (rest[0] === "search?q=BLOOD") return { tokens: [token(COIN, world.price)] };
      return rest[0] ? { token: token(COIN, world.price) } : { tokens: [token(SOL, SOL_USD)] };
    case "venues": return { venues: rest[0] === SOL && rest[1] === USDC ? [{ kind: "dlmm", a: { mint: SOL }, holds: { width: 10, at: step } }] : [] };
    case "launch-curve": return [404, { error: "This is no LaunchLab or DBC curve." }];
    case "blockhash?pools=1": return { blockhash: "x", open: true };
    case "fees": return { at: ms, tiers: { standard: { microLamportsPerCu: 1000 } } };
    case "send": return [400, { error: "This is no transaction." }];
    case "pools": return { pools: [] };
    case "wallet": return { sol: world.balance, tokens: [], slot: NEWEST };
    case "bank": return { at: ms, waiting: 1, wallet: WALLET, coin: { price: world.pool } };
    case "studio": return { ok: true, compilerConnected: world.compiler, elapsed_ms: 5 };
    default: return [404, { error: `nothing at ${path}` }];
  }
}

/** Runs the script against such a site. Gives its lines by name, and whether it passed. */
async function look(change: Partial<World>): Promise<{ passed: boolean; lines: Map<string, { state: string; says: string }>; text: string }> {
  const world = { ...FINE, ...change, fails: { ...change.fails } };
  const server = createServer(async (request, response) => {
    let asked = "";
    for await (const piece of request) asked += piece;
    const path = request.url!;
    if (world.fails[path]-- > 0) return void response.writeHead(502, { "content-type": "application/json" }).end('{"error":"Try again."}');
    if (path === "/api/stream") {
      // It never ends by itself.
      response.writeHead(200, { "content-type": "text/event-stream" });
      return void response.write(`event: hello\ndata: {}\n\nevent: blocks\ndata: ${JSON.stringify({ slot: NEWEST, at: Date.now() - world.late * 1000 })}\n\n`);
    }
    if (path.startsWith("/api/coin-image/")) return void response.writeHead(200, { "content-type": "image/png" }).end("x");
    const said = reply(world, path, asked && path === "/state/rpc" ? JSON.parse(asked) : null);
    const [status, body] = Array.isArray(said) ? said : [200, said];
    response.writeHead(status, { "content-type": typeof body === "string" ? "text/html" : "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const script = fileURLToPath(new URL("../scripts/check-site.mjs", import.meta.url));
  const [code, text] = await new Promise<[number, string]>((done) => {
    execFile(process.execPath, [script, site, "--rpc", `${site}/state/rpc`, "--coin", COIN, "--key", PROOFS.epoch.attestationPubkey], (error, stdout, stderr) => done([error ? Number(error.code) : 0, stdout + stderr]));
  });
  server.closeAllConnections();
  server.close();
  const lines = new Map([...text.matchAll(/^(OK|WARN|BROKEN) +(?:[\d-]{3} +[\d.]+ s)? +(\S.*?)  +(.*)$/gm)].map(([, state, name, says]) => [name, { state, says }]));
  return { passed: code === 0, lines, text };
}

/** A long address as its line shows it. */
const lined = (name: string) => (name.length > 62 ? `${name.slice(0, 40)}…${name.slice(-20)}` : name);
const broken = (lines: Map<string, { state: string }>) => [...lines].filter(([, { state }]) => state === "BROKEN").map(([name]) => name);
/** Every line that shows what our engine says the coin costs. */
const PRICES = ["/api/coin", `/api/market/of/${COIN}`, `/api/candles/${COIN}`, `/api/tokens/${COIN}`];

test("a site on which everything works passes, and every line says so", async () => {
  const { passed, lines, text } = await look({});
  assert.deepEqual([...lines].filter(([, { state }]) => state !== "OK"), [], text);
  assert.ok(passed, text);
  assert.ok(lines.size >= 45, `${lines.size} lines`);
  for (const [name, steps] of [["a block", 3], ["a transaction", 6], ["an account", 5]]) assert.match(lines.get(`proof of ${name}`)!.says, new RegExp(`^${steps} steps hold`));
});

test("a price of an hour ago is broken, also if it happens to be the right one", async () => {
  const { passed, lines, text } = await look({ known: 3_600 });
  assert.ok(!passed);
  assert.deepEqual(broken(lines), [...PRICES.slice(0, 3), lined(`/api/market/trades/${COIN}`), PRICES[3]], text);
  for (const name of PRICES) assert.match(lines.get(name)!.says, /60 min old/);
});

test("a price that is not the one of the pool is broken, however new it is", async () => {
  const { passed, lines, text } = await look({ price: PRICE * 1.3 });
  assert.ok(!passed);
  assert.deepEqual(broken(lines), [...PRICES.slice(0, 3), "/api/market/top/1h", PRICES[3]], text);
  assert.match(lines.get("/api/coin")!.says, /its pool says \$0\.000300/);
});

test("it finds what else a visitor would stumble over", async () => {
  const [short, sol] = [`/api/venues/${COIN}/${SOL}`, `/api/venues/${SOL}/${USDC}`];
  const { passed, lines, text } = await look({
    venue: SOL_USD * 1.05,
    late: 600,
    balance: "0",
    valid: false,
    compiler: false,
    proof: { ...PROOFS.block, lastBlockhash: WALLET },
    transaction: PROOFS.splitTransaction,
    fails: { [short]: 1, "/api/fees": 99 },
  });
  assert.ok(!passed);
  assert.deepEqual(broken(lines), ["/api/explorer/overview", "/api/stream", lined(sol), "/api/blockhash?pools=1", "/api/fees", `/api/wallet/${WALLET}`, "/api/studio/check", "proof of a block", "proof of a transaction"], text);
  assert.match(lines.get("proof of a block")!.says, /^refused: The block ends with another blockhash\./);
  // It is a good one, but of another transaction.
  assert.match(lines.get("proof of a transaction")!.says, /^refused: This is the proof of something else\./);
  // What answers only the second time is no reason to stop, but it is said.
  assert.deepEqual(lines.get(lined(short)), { state: "WARN", says: "no venues besides the pool above, but only when asked twice: 502" });
});

test("a site that is not there fails, and soon", async () => {
  const script = fileURLToPath(new URL("../scripts/check-site.mjs", import.meta.url));
  const from = Date.now();
  const code = await new Promise((done) => execFile(process.execPath, [script, "http://127.0.0.1:9", "--rpc", "http://127.0.0.1:9/state/rpc"], (error) => done(error?.code)));
  assert.equal(code, 1);
  assert.ok(Date.now() - from < 55_000);
});
