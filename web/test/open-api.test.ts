import assert from "node:assert/strict";
import { test } from "node:test";
import { KITS, urlOf } from "../src/lib/build-with.ts";
import { DOORS, doorOf } from "../src/lib/open-api.ts";

const MINT = "SNKYX2Lf3g146FMDXri48Cqi9cWi3SStbno74Ndpump";
const POOL = "7xH9W2u7EJdvoDxmheTrCL46TMByQAVMNXrAEUy77Bbi";
const MAKER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const SIG = "2".repeat(88);
const door = (path: string, asked = "") => doorOf(path.split("/").filter(Boolean), new URLSearchParams(asked));

const stat = [12.5, 4, 2, 320, 110, 5, 8.2, 4.1];
const head = { at: 1_800_004_000, since: 1_800_000_000, sol: 50, whole: 1, knownSlot: 9 };
const row = [MINT, "Blood", "BLOOD", 1_800_000_500, 0.0005, 0.00001, 1_000_000_000, 12_000, 42, 18.5, 4.2, 9.1, 100, 1_800_001_000, POOL, null, MAKER, 2, 1, 0, 1_800_003_990, stat, stat, stat, stat, stat];

test("everything that the page names can be asked for", () => {
  const market = KITS.find(({ name }) => name === "Market API")!;
  assert.equal(market.pieces.length, DOORS.length);
  for (const { name, ask } of market.pieces) {
    assert.ok(ask?.by === "get");
    const url = new URL(urlOf(ask));
    assert.ok(url.pathname.startsWith("/api/v1/"), name);
    assert.ok(doorOf(url.pathname.split("/").slice(3).map(decodeURIComponent), url.searchParams), name);
  }
});

test("a path that leads nowhere asks the engine nothing", () => {
  for (const path of ["nothing", "coin", "coin/So1", `coin/${MINT}/more`, "top/2h", "top", "new/1", "find", "find/..", "find/a%2Fb".replace("%2F", "\\"), "trades/abc"]) assert.equal(door(path), null, path);
  assert.equal(door(`candles/${MINT}`, "seconds=7"), null);
});

test("a chart is as wide and as long as somebody asks, within what the engine has", () => {
  assert.equal(door(`candles/${MINT}`)!.page, `/market/candles/${MINT}/60/300`);
  assert.equal(door(`candles/${MINT}`, "seconds=3600&count=5000&before=1800000000")!.page, `/market/candles/${MINT}/3600/1000/1800000000`);
  assert.equal(door(`candles/${MINT}`, "count=0")!.page, `/market/candles/${MINT}/60/1`);
  assert.equal(door(`trades/${MINT}`, "before=42")!.page, `/market/trades/${MINT}/42`);
  assert.equal(door("find/blood client")!.page, "/market/find/blood%20client");
});

test("a coin has a name for every figure, and its times are in seconds", () => {
  const coin = door(`coin/${MINT}`)!.tell({ ...head, rows: [row] }) as Record<string, unknown>;
  const hour = (coin.stats as Record<string, unknown>)["1h"];
  assert.deepEqual({ ...coin, stats: null }, {
    time: 1_800_004_000, mint: MINT, name: "Blood", symbol: "BLOOD", image: `https://bloodclient.app/api/coin-image/${MINT}`, price: 0.0005, marketCap: 500_000,
    liquidity: 24_000, supply: 1_000_000_000, holders: 42, launchpad: "pump.fun", creator: MAKER, pool: POOL, created: 1_800_000_500, bonded: 1_800_001_000,
    curve: 100, top10: 18.5, dev: 4.2, snipers: 9.1, stats: null,
  });
  assert.deepEqual(hour, { change: 12.5, buys: 4, sells: 2, bought: 320, sold: 110, volume: 430, traders: 5, complete: true });
  assert.equal(door(`coin/${POOL}`)!.tell({ ...head, rows: [row] }), null);
  assert.equal(door(`coin/${MINT}`)!.tell({ error: "no" }), null);
});

test("trades and candles are in dollars", () => {
  const { trades } = door(`trades/${MINT}`)!.tell({ ...head, trades: [[42, SIG, 1_800_000_050, 1, 100, 2, 200_000, 0.0005, MAKER]] }) as { trades: object[] };
  assert.deepEqual(trades, [{ id: 42, signature: SIG, time: 1_800_000_050, side: "buy", usd: 100, sol: 2, amount: 200_000, price: 0.0005, trader: MAKER, terminal: null }]);
  const { candles } = door(`candles/${MINT}`)!.tell({ ...head, supply: 1_000, candles: [[1_800_000_040, 0.01, 0.03, 0.01, 0.02, 5, 50]] }) as { candles: object[] };
  assert.deepEqual(candles, [{ time: 1_800_000_040, open: 0.5, high: 1.5, low: 0.5, close: 1, volume: 250 }]);
});
