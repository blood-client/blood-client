// Asks a deployed site for everything that a visitor needs, prints one line for each and fails if one of them is broken:
//   node web/scripts/check-site.mjs [https://bloodclient.app] [--wallet <address>] [--coin <mint>] [--rpc <address>]
// It asks nobody but the site and our own node. A price counts only if it is of now and if the pool of the coin says the same.
import { parseArgs } from "node:util";
import { check } from "../src/lib/verify-page.ts";

// Node calls it an experiment that it can read TypeScript. Nobody has to hear that here.
process.removeAllListeners("warning");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    coin: { type: "string", default: "SNKYX2Lf3g146FMDXri48Cqi9cWi3SStbno74Ndpump" },
    wallet: { type: "string" },
    rpc: { type: "string", default: "https://node.bloodclient.app/state/rpc" },
    key: { type: "string" },
  },
});
const SITE = (positionals[0] ?? "https://bloodclient.app").replace(/\/+$/, "");
const { coin: COIN, rpc: RPC, key: KEY } = values;
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** The program of our own pools, and how long the account of one is. */
const [POOLS, POOL_LEN] = ["PLafnwrJGwLXdytfQE37dTrVnjRii9gbGUkt88ioFqm", 216];

/** So many seconds a price, a block, the bank and what the state server says of an account may be old. */
const [PRICE_OLD, BLOCK_OLD, BANK_OLD, ACCOUNT_OLD] = [60, 30, 120, 300];
/** So far apart two answers about the price of SOL, of our coin and of a coin that everybody trades may be. */
const [SOL_OFF, COIN_OFF, HOT_OFF] = [0.01, 0.03, 0.15];
/** An engine that does not say how old its price is has missed trades if the pool was used so many seconds after the last one it knows. */
const MISSED = 600;
/** One answer may take so long, and all of them together. */
const [PATIENCE_MS, ALL_MS] = [12_000, 50_000];
/** The CDN takes more questions at the same moment for an attack. */
const AT_ONCE = 8;

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

/** Something that a visitor would see broken. */
class Broken extends Error {}
/** Something to look at that breaks nothing by itself. */
class Doubt extends Error {}
const broken = (says) => {
  throw new Broken(says);
};
const doubt = (says) => {
  throw new Doubt(says);
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const END = AbortSignal.timeout(ALL_MS);
let running = 0;
const queue = [];
async function inTurn(run) {
  if (running >= AT_ONCE) await new Promise((next) => queue.push(next));
  running++;
  try {
    return await run();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** Asks an address once and gives what came back, whatever it is. `until` ends an answer that goes on for ever. */
const askOnce = (path, init = {}, until = null) =>
  inTurn(async () => {
    const from = performance.now();
    const answer = { status: 0, text: "", json: null, date: NaN, kind: "", source: "", ms: 0 };
    const stop = new AbortController();
    try {
      const reply = await fetch(path.startsWith("/") ? SITE + path : path, { ...init, signal: AbortSignal.any([stop.signal, END, AbortSignal.timeout(PATIENCE_MS)]) });
      answer.status = reply.status;
      answer.date = Date.parse(reply.headers.get("date") ?? "");
      answer.kind = reply.headers.get("content-type") ?? "";
      answer.source = reply.headers.get("x-blood-source") ?? "";
      for await (const piece of reply.body?.pipeThrough(new TextDecoderStream()) ?? []) {
        answer.text += piece;
        if (until?.test(answer.text)) break;
      }
      if (answer.kind.includes("json")) answer.json = JSON.parse(answer.text);
    } catch (error) {
      answer.status = 0;
      answer.text = /Timeout|Abort/.test(error.name) ? "no answer in time" : `no answer: ${error.cause?.code ?? error.message}`;
    } finally {
      stop.abort();
    }
    answer.ms = performance.now() - from;
    return answer;
  });

/** Asks, and once more if that went wrong: whoever looks at a page asks again as well. */
async function ask(path, init, until) {
  const answer = await askOnce(path, init, until);
  if (answer.status && answer.status < 500) return answer;
  await sleep(1_500);
  const second = await askOnce(path, init, until);
  return second.status && second.status < 500 ? { ...second, first: answer.status || answer.text } : second;
}
const post = (path, body) => ask(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const answers = new Map();
/** For what more than one line needs. */
const once = (path) => answers.get(path) ?? answers.set(path, ask(path)).get(path);

/** The JSON of an answer. */
const of = ({ status, json, text }) => (status === 200 && json ? json : broken(json?.error ?? (status === 200 ? "this is no JSON" : status ? "" : text)));

/** Asks our own RPC. */
async function rpc(method, params = []) {
  const { result, error } = of(await post(RPC, { jsonrpc: "2.0", id: 1, method, params }));
  if (error) throw Object.assign(new Broken(error.message), { data: error.data });
  return result;
}

// ---------------------------------------------------------------------------
// Time and prices
// ---------------------------------------------------------------------------

const list = (value) => (Array.isArray(value) ? value : []);
const count = (n) => Number(n).toLocaleString("en-US");
const dollars = (n) => (n > 0 ? `$${n >= 1000 ? count(Math.round(n)) : n >= 1 ? n.toFixed(2) : n.toPrecision(3)}` : "no price");
const ago = (seconds) => {
  const s = Math.max(0, Math.round(seconds));
  return s < 120 ? `${s} s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
};
const fresh = (seconds, most) => (seconds <= most ? `${ago(seconds)} old` : broken(`${ago(seconds)} old`));
const far = (one, other, most) => !(one > 0 && other > 0) || Math.abs(one / other - 1) > most;

/** What the explorer shows first: the newest blocks and transactions, and the price of SOL. */
const chain = once("/api/explorer/overview").then(({ json, date }) => {
  const [blocks, txs] = [list(json?.blocks), list(json?.txs)];
  const [newest, oldest] = [blocks[0], blocks.at(-1)];
  // The clock of this PC may be wrong. That of the site is not.
  const drift = Number.isFinite(date) ? date - Date.now() : 0;
  const pace = newest?.slot > oldest?.slot ? (newest.at - oldest.at) / 1000 / (newest.slot - oldest.slot) : 0;
  return { sol: json?.solPrice, slot: json?.slot ?? 0, at: newest?.at ?? json?.at ?? 0, blocks, txs, drift, pace: pace > 0.1 && pace < 1 ? pace : 0.25 };
});
const now = async () => (Date.now() + (await chain).drift) / 1000;
/** How many seconds ago a slot was. */
const sinceSlot = async (slot, newest) => Math.max(0, (newest ?? (await rpc("getSlot"))) - slot) * (await chain).pace;

const row = async () => list(of(await once(`/api/market/of/${COIN}`)).rows)[0] ?? [];

/** What a coin costs by the reserves of its own curve or pool. */
async function poolPrice(mint = COIN, answer = null) {
  const { coin } = of(answer ?? (await ask(`/api/curve/${mint}`)));
  const { coins, quote, extra = "0" } = coin.pool ?? coin.curve ?? broken("neither a curve nor a pool");
  const paid = ((Number(quote) + Number(extra)) / Number(coins)) * 10 ** (coin.decimals - coin.quote.decimals);
  const rate = coin.quote.mint === SOL ? (await chain).sol : of(await once(`/api/tokens/${coin.quote.mint}`)).token.price;
  return { at: coin.at, paid, usd: paid * rate };
}

/** So many seconds ago what our engine says of the coin was last true. */
const engineAge = (async () => {
  const { known } = of(await once(`/api/market/candles/${COIN}/60/1`));
  if (known !== undefined) return (await now()) - known;
  // It does not say so by itself. Then it has missed something if the chain has seen the pool in use long after the last trade it knows.
  const [, , last = 0] = list(list(of(await once(`/api/market/trades/${COIN}`)).trades)[0]);
  const used = await rpc("getSignaturesForAddress", [(await row())[14] ?? COIN, { limit: 1 }]).catch((error) => error.data?.unverifiedSignatures);
  if (!list(used).length) return doubt("nobody says how old it is");
  return (await now()) - (await sinceSlot(used[0].slot)) > last + MISSED ? (await now()) - last : 0;
})();
engineAge.catch(() => {});

/** Judges a price of the coin that `read` finds in an answer. */
async function price(read, answer, again, fromEngine = true) {
  const pool = () => poolPrice().then(({ usd }) => usd, () => null);
  let [usd, real] = [await read(of(answer)), await pool()];
  if (real && far(usd, real, COIN_OFF)) {
    // Somebody may have traded between the two.
    await sleep(2_500);
    [usd, real] = await Promise.all([again().then((answer) => read(of(answer))), pool()]);
  }
  const age = fromEngine ? await engineAge.catch(() => null) : 0;
  const [old, other] = [age > PRICE_OLD, real && far(usd, real, COIN_OFF)];
  const says = `${dollars(usd)}${age && usd > 0 ? `, ${ago(age)} old` : ""}`;
  if (!(usd > 0) || old || other) broken(`${says}${other ? `, but its pool says ${dollars(real)}` : ""}`);
  if (!real) doubt(`${says}, and its pool cannot be read`);
  return age === null ? doubt(`${says}, and nobody says how old it is`) : says;
}

// ---------------------------------------------------------------------------
// What is asked for. Each says in a few words what came back, or throws what is wrong with it.
// ---------------------------------------------------------------------------

const lines = [];
const verdict = (error) => ({
  state: error instanceof Doubt ? "WARN" : "BROKEN",
  says: error instanceof Broken || error instanceof Doubt ? error.message : `it is not what this script knows: ${error.message}`,
});
/** A page or a route. `path` may take a moment to find out, `again` asks once more. */
function line(path, judge, how = ask) {
  lines.push(
    (async () => {
      const seen = { name: path.name ?? path, answer: null };
      try {
        seen.name = await path;
        seen.answer = await how(seen.name);
        const says = await judge(seen.answer, async () => (seen.answer = await how(seen.name)));
        return seen.answer.first ? { ...seen, state: "WARN", says: `${says}, but only when asked twice: ${seen.answer.first}` } : { ...seen, state: "OK", says };
      } catch (error) {
        return { ...seen, ...verdict(error) };
      }
    })(),
  );
}
/** Our node itself, which has no address on the site. */
const nodeLine = (name, run) => lines.push(run().then((says) => ({ name, state: "OK", says }), (error) => ({ name, ...verdict(error) })));

/** A path with something in it that another answer has to tell first. */
const after = (promise, make) => {
  const path = promise.then(make);
  path.catch(() => {});
  return Object.assign(path, { name: make("…") });
};
const block = chain.then(({ blocks }) => blocks[Math.min(8, blocks.length - 1)]?.slot ?? broken("the explorer has no blocks"));
const signature = chain.then(({ txs }) => txs.at(-1)?.sig ?? broken("the explorer has no transactions"));
const wallet = (async () => values.wallet ?? (await once("/api/bank")).json?.wallet ?? POOLS)();
for (const promise of [block, signature]) promise.catch(() => {});

// The chain
line("/api/explorer/overview", async (answer) => {
  const { nodes } = of(answer);
  const { slot, at, sol } = await chain;
  const age = fresh((await now()) - at / 1000, BLOCK_OLD);
  return sol > 0 ? `slot ${count(slot)}, ${age}, ${count(nodes ?? 0)} nodes` : broken("no price of SOL");
}, once);
line("/api/live", async (answer) => {
  const { at, slot, nodes } = of(answer);
  return slot > 0 ? `${count(nodes)} nodes, ${fresh((await now()) - at / 1000, BLOCK_OLD)}` : broken("no slot");
});
line("/api/stream", async ({ status, text }) => {
  const event = /event: blocks\ndata: (.*)\n/.exec(text)?.[1];
  if (status !== 200 || !event) broken("no block comes");
  const { slot, at } = JSON.parse(event);
  return `block ${count(slot)}, ${fresh((await now()) - at / 1000, BLOCK_OLD)}`;
}, (path) => ask(path, {}, /event: blocks\ndata: .*\n/));
line("/api/replay", async (answer) => {
  const { ready, at, coins, ran } = of(answer);
  const age = fresh((await now()) - at, BLOCK_OLD);
  return ready === false ? broken(`the price engine is not ready, it has run ${count(ran ?? 0)} transactions`) : `${count(coins)} coins, ${age}`;
});
line(after(block, (slot) => `/api/explorer/block/${slot}`), async (answer) => {
  const { block: shown, txs } = of(answer);
  return shown?.slot === (await block) && shown.txCount > 0 ? `${count(shown.txCount)} transactions, ${list(txs).length} listed` : broken("another block, or an empty one");
});
line(after(signature, (sig) => `/api/explorer/tx/${sig}`), async (answer) => {
  const { sig, status, kind, slot } = of(answer);
  return sig === (await signature) && slot > 0 ? `${kind ?? "transaction"}, ${status}` : broken("another transaction");
});
line(after(signature, (sig) => `/api/tx/${sig}`), (answer) => {
  const { status, slot } = of(answer);
  return slot > 0 ? `${status}, in slot ${count(slot)}` : broken(`${status}: nobody would ever hear that a trade is done`);
});

// The coin
line("/api/coin", async (answer, again) => {
  const { coin } = of(answer);
  return coin?.mint === COIN ? `${coin.symbol} ${await price((body) => body.coin?.price, answer, again)}` : broken("another coin, or none");
});
line(`/api/curve/${COIN}`, async (answer) => {
  const { at, paid, usd } = await poolPrice(COIN, answer);
  return usd > 0 ? `${at}, ${dollars(usd)}, ${paid.toPrecision(4)} of what it trades against${answer.source && `, from ${answer.source}`}` : broken("no price");
});
line(`/api/market/of/${COIN}`, (answer, again) => price((body) => list(body.rows)[0]?.[4], answer, again));
line(`/api/candles/${COIN}`, async (answer, again) => {
  const supply = (await row())[6];
  return `${list(of(answer).candles).length} candles, ${await price((body) => list(body.candles).at(-1)?.close / supply, answer, again)}`;
});
line(`/api/market/trades/${COIN}`, async (answer) => {
  const trades = list(of(answer).trades);
  if (!trades.length) broken("no trades");
  const age = await engineAge;
  const last = `the last of ${trades.length} trades was ${ago((await now()) - trades[0][2])} ago`;
  return age > PRICE_OLD ? broken(`${last}, and what came after it is missing`) : last;
}, once);
line(`/api/market/pools/${COIN}`, async (answer) => {
  const pools = list(of(answer).pools);
  const known = (await row())[14];
  return pools.some(([address]) => !known || address === known) ? `${pools.length} pools` : broken(`the pool of the coin is not among ${pools.length}`);
});
line(`/api/v1/coin/${COIN}`, async (answer) => {
  const { price, marketCap, holders } = of(answer);
  return price > 0 && marketCap > 0 ? `$${count(Math.round(marketCap))}, ${count(holders ?? 0)} holders` : broken("a coin without a price");
});
line("/api/market/top/1h", async (answer) => {
  const rows = list(of(answer).rows);
  const priced = rows.filter((one) => one[4] > 0);
  if (priced.length < 10) broken(`only ${priced.length} of ${rows.length} coins have a price`);
  // Three of them that anybody may click on: each has a price to trade at, and the list shows about the same.
  const some = priced.filter(([mint]) => mint.endsWith("pump") && mint !== COIN).slice(0, 3);
  const wrong = await Promise.all(some.map(async ([mint, , ticker, , usd]) => {
    const real = await poolPrice(mint).then((pool) => pool.usd, () => null);
    return real === null ? `${ticker} has no price to trade at` : far(usd, real, HOT_OFF) ? `${ticker} is ${dollars(usd)} here and ${dollars(real)} in its pool` : null;
  }));
  const says = wrong.filter(Boolean).join(", ");
  if (wrong.filter(Boolean).length > 1) broken(says);
  return says ? doubt(`${rows.length} coins, but ${says}`) : `${rows.length} coins, three of them looked up in their pools`;
});
line("/api/coins", async (answer) => {
  const { at, newest } = of(answer);
  return list(newest).length ? `${newest.length} new coins, ${fresh((await now()) - at / 1000, PRICE_OLD)}` : broken("no new coins");
});
line(`/api/about/${COIN}`, (answer) => {
  const { name, symbol, image } = of(answer);
  return symbol && image ? `${name}, with a picture` : broken("no name or no picture");
});
line(`/api/coin-image/${COIN}`, ({ status, kind }) => (status === 200 && kind.startsWith("image/") ? kind : broken("no picture")));
line(`/api/safety/${COIN}`, (answer) => {
  const { score, locked, top10Pct } = of(answer);
  return Number.isFinite(score) ? `score ${score}, ${locked ?? "?"}% locked, top 10 hold ${top10Pct ?? "?"}%` : broken("no score");
});

// Swapping
line("/api/tokens", async (answer) => {
  const tokens = list(of(answer).tokens);
  const usd = tokens.find(({ mint }) => mint === SOL)?.price;
  const { sol } = await chain;
  return far(usd, sol, SOL_OFF) ? broken(`SOL is ${dollars(usd)} here and ${dollars(sol)} in the engine`) : `${tokens.length} tokens, SOL ${dollars(usd)}`;
});
line(`/api/tokens/${COIN}`, (answer, again) => price((body) => body.token?.price, answer, again));
line(after(row(), (one) => `/api/tokens/search?q=${encodeURIComponent(one[2] ?? COIN)}`), (answer) => {
  const found = list(of(answer).tokens);
  const at = found.findIndex(({ mint }) => mint === COIN);
  if (at < 0) broken(found.length ? `ours is not among ${found.length}` : "nothing found");
  return at ? doubt(`${found.length} found, ours is number ${at + 1}`) : `${found.length} found, ours first`;
});
line(`/api/venues/${COIN}/${SOL}`, (answer) => `${list(of(answer).venues).length || "no"} venues besides the pool above`);
line(`/api/venues/${SOL}/${USDC}`, async (answer) => {
  const { sol } = await chain;
  const prices = list(of(answer).venues).flatMap(({ kind, a, holds }) => {
    const inB = kind === "clmm" || kind === "orca" ? (Number(holds.root) / 2 ** 64) ** 2 : kind === "dlmm" ? (1 + holds.width / 1e4) ** holds.at : 0;
    return inB ? [(a.mint === SOL ? inB : 1 / inB) * 1000] : [];
  });
  const near = prices.filter((usd) => !far(usd, sol, SOL_OFF));
  if (!prices.length) broken("no venue has a price");
  return near.length * 2 >= prices.length ? `${prices.length} venues, SOL ${dollars(near[0])}` : broken(`${near.length} of ${prices.length} venues are near ${dollars(sol)}`);
});
line(`/api/launch-curve/${COIN}`, (answer) => (answer.status === 404 && answer.json?.error ? "this coin has none" : of(answer) && "it has one"));
line("/api/blockhash?pools=1", async (answer) => {
  const { blockhash, open } = of(answer);
  const { value } = await rpc("isBlockhashValid", [blockhash, { commitment: "processed" }]);
  return value ? `good to sign with, our pools are ${open ? "open" : "closed"}` : broken("no transaction can be sent with it any more");
});
line("/api/fees", async (answer) => {
  const { at, tiers } = of(answer);
  const age = fresh((await now()) - at / 1000, BLOCK_OLD);
  return tiers?.standard?.microLamportsPerCu > 0 ? `${count(tiers.standard.microLamportsPerCu)} micro-lamports, ${age}` : broken("no price for the usual speed");
});
line("/api/send", ({ status, json }) => (status === 400 && json?.error ? "refuses what is no transaction" : broken("this is not how it refuses one")), (path) => post(path, {}));
line("/api/pools", async (answer) => {
  const shown = list(of(answer).pools).length;
  const { value } = await rpc("getProgramAccounts", [POOLS, { encoding: "base64", dataSlice: { offset: 0, length: 0 }, filters: [{ dataSize: POOL_LEN }], withContext: true }]);
  return shown >= list(value).length ? `${shown}, as on the chain` : broken(`${shown}, but there are ${value.length} on the chain`);
});

// The wallet
line(after(wallet, (address) => `/api/wallet/${address}`), async (answer, again) => {
  const { sol, tokens, slot } = of(answer);
  const real = await rpc("getBalance", [await wallet]).then(({ value }) => value, () => null);
  const held = `${(Number(sol) / 1e9).toFixed(3)} SOL, ${list(tokens).length} tokens`;
  if (real > 0 && !(Number(sol) > 0)) broken(`${held}, but the chain has ${(real / 1e9).toFixed(3)} SOL`);
  const age = slot ? `, ${fresh(await sinceSlot(slot), ACCOUNT_OLD)}` : "";
  const ours = ({ tokens }) => list(tokens).find(({ mint }) => mint === COIN)?.price;
  return `${held}${age}${ours({ tokens }) === undefined ? "" : `, ours at ${await price(ours, answer, again)}`}`;
});
line(after(wallet, (address) => `/api/explorer/address/${address}`), async (answer, again) => {
  const both = async (answer) => [of(answer).solBalance, Number(of(await ask(`/api/wallet/${await wallet}`)).sol) / 1e9];
  const apart = ([here, there]) => !(Math.abs(here - there) <= 0.05 + there * 0.05);
  let held = await both(answer);
  if (apart(held)) held = await sleep(2_500).then(again).then(both);
  return apart(held) ? broken(`${held[0]} SOL, but ${held[1]} SOL in the wallet window`) : `${of(answer).kind}, ${held[0].toFixed(3)} SOL`;
});

// The bank, the studio, and what the page about the RPC checks
line("/api/bank", async (answer, again) => {
  const { at, waiting } = of(answer);
  const age = fresh((await now()) - at / 1000, BANK_OLD);
  return `${await price((body) => body.coin?.price, answer, again, false)}, ${(waiting ?? 0).toFixed(2)} SOL waiting, ${age}`;
});
line("/api/studio/check", (answer) => {
  const { ok, compilerConnected, elapsed_ms: ms } = of(answer);
  return ok && compilerConnected ? `checked a program in ${ms} ms` : broken("the compiler does not answer, only the examples work");
}, (path) => post(path, { source: `pub fn main() -> u64 { return ${Date.now() % 100_000} }\n` }));

const PROOFS = RPC.replace(/\/rpc$/, "/v1/proof");
for (const [subject, name] of [["block", "proof of a block"], ["tx", "proof of a transaction"], ["account", "proof of an account"]]) {
  nodeLine(name, async () => {
    const { latestProofSlot } = of(await once(`${PROOFS}/epoch`));
    const sig = subject === "tx" && ((await chain).txs.find(({ slot }) => slot <= latestProofSlot)?.sig ?? (await signature));
    const path = { block: "block/latest", tx: `tx/${sig}?v=3`, account: `account/${COIN}` }[subject];
    // The same check as on the page about it
    const look = async () => {
      const proof = of(await ask(`${PROOFS}/${path}`));
      const slot = Number(subject === "account" ? proof.l1BlockAnchor?.slot : proof.slot);
      const [leader] = await rpc("getSlotLeaders", [slot, 1]);
      const { outcome, why, steps } = await check({ subject, query: { block: slot, tx: sig, account: COIN }[subject], proof, leader, problem: "" }, KEY);
      return outcome === "proven" ? `${steps.length} steps hold, ${fresh(await sinceSlot(slot), ACCOUNT_OLD)}` : broken(`${outcome}: ${why}`);
    };
    return look().catch(async (error) => {
      await sleep(1_500);
      return doubt(`${await look()}, but the one before: ${error.message}`);
    });
  });
}

// Our RPC
nodeLine("the RPC", async () => {
  const [slot, { slot: seen }] = [await rpc("getSlot"), await chain];
  return slot >= seen - BLOCK_OLD * 5 ? `slot ${count(slot)}` : broken(`slot ${count(slot)}, ${count(seen - slot)} behind the engine`);
});
nodeLine("accounts of the RPC", async () => {
  const newest = await rpc("getSlot");
  const { context, value } = await rpc("getMultipleAccounts", [[(await row())[14] ?? COIN, COIN], { encoding: "base64" }]);
  return list(value).every(Boolean) ? `our coin and its pool, ${fresh(await sinceSlot(context.slot, newest), ACCOUNT_OLD)}` : broken("our coin or its pool is not there");
});
const OURS = new URL(SITE).host === "bloodclient.app";
if (OURS) {
  // The CDN in front of the RPC takes only so many questions a day. The site must not need it.
  nodeLine("rpc.bloodclient.app", async () => {
    const { status, json, text } = await post("https://rpc.bloodclient.app", { jsonrpc: "2.0", id: 1, method: "getSlot" });
    return json?.result > 0 ? `slot ${count(json.result)}` : doubt(`${status || text}: no answer for anybody who has this address, the site does without it`);
  });
}

// The pages
for (const path of [
  ...["/", "/screener", `/screener/${COIN}`, "/swap", "/pools", "/explorer", "/bank", "/studio", "/docs", "/verify-rpc", "/rpc", "/replay", "/hackathon"],
  after(block, (slot) => `/explorer/block/${slot}`),
  after(signature, (sig) => `/explorer/tx/${sig}`),
  after(wallet, (address) => `/explorer/address/${address}`),
  ...(OURS ? ["https://screener.bloodclient.app/"] : []),
]) {
  line(path, ({ status, text }) => {
    const title = /<title>([^<]*)/.exec(text)?.[1];
    return status === 200 && title ? `"${title}"` : broken(title ? `"${title}"` : text.slice(0, 60));
  });
}

// ---------------------------------------------------------------------------

const short = (name) => (name.length > 62 ? `${name.slice(0, 40)}…${name.slice(-20)}` : name);
const totals = { OK: 0, WARN: 0, BROKEN: 0 };
for (const job of lines) {
  const { name, answer, state, says } = await job;
  totals[state]++;
  const took = answer ? `${String(answer.status || "---").padStart(3)} ${(answer.ms / 1000).toFixed(1).padStart(4)} s` : " ".repeat(10);
  console.log(`${state.padEnd(6)}  ${took}  ${short(name).padEnd(62)}  ${says}`);
}
console.log(`\n${SITE}: ${totals.OK} OK, ${totals.WARN} to look at, ${totals.BROKEN} BROKEN, in ${Math.round(performance.now() / 1000)} s`);
process.exitCode = totals.BROKEN ? 1 : 0;
