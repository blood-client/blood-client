import type { Frame, Stats } from "./market.ts";
import { isAddress, record } from "./market-read.ts";
import { type Ours, readCoins, readOurCandles, readOurHolders, readOurPools, readOurTrades } from "./ours-read.ts";
import { terminalMeta } from "./trade-origin.ts";

// What our engine knows about coins, for everybody: https://bloodclient.app/api/v1. The engine writes short rows for this site, and here every
// figure gets a name. Money is in dollars, a share or a change in percent, a time in seconds like the ones of Solana, and null is what nobody knows.

const FRAMES = ["1m", "5m", "1h", "6h", "24h"] as const;
const WIDES = [1, 15, 60, 300, 900, 3_600, 14_400, 86_400];
const [MOST_CANDLES, CANDLES, WIDE] = [1_000, 300, 60];

/** Everything one can ask for, behind the address, and what comes back. */
export const DOORS: readonly (readonly [path: string, says: string])[] = [
  ["/coin/<mint>", "Price, market cap, liquidity, holders, volume"],
  ["/trades/<mint>", "Who bought and sold, and for how much"],
  ["/candles/<mint>", "The chart, from one second to one day"],
  ["/holders/<mint>", "The largest holders and what they have made"],
  ["/bundles/<mint>", "Wallets that belong together, and who paid them"],
  ["/pools/<mint>", "Every pool it trades in"],
  ["/new", "Coins that were just made"],
  ["/top/<1m, 5m, 1h, 6h or 24h>", "The coins with the most volume"],
  ["/find/<words>", "Coins by name or symbol"],
];

/** A page of the engine, for how many seconds it is good, and what somebody gets to read of it. */
export type Door = { page: string; seconds: number; tell: (page: unknown) => object | null };

const seconds = (at: number | null) => (at === null ? null : Math.floor(at / 1000));

function told(stats: Stats | undefined) {
  if (!stats) return null;
  const { change, buys, sells, bought, sold, traders, part } = stats;
  return { change, buys, sells, bought, sold, volume: bought + sold, traders, complete: !part };
}

function coinOf({ market: m }: Ours) {
  return {
    mint: m.mint,
    name: m.name,
    symbol: m.symbol,
    image: `https://bloodclient.app/api/coin-image/${m.mint}`,
    price: m.price,
    marketCap: m.cap,
    liquidity: m.liquidity,
    supply: m.supply,
    holders: m.holders,
    launchpad: m.launchpad,
    creator: m.maker,
    pool: m.pool,
    created: seconds(m.made),
    bonded: seconds(m.bonded),
    curve: m.curve,
    top10: m.top,
    dev: m.dev,
    snipers: m.snipers,
    stats: { "1m": told(m.minute), ...Object.fromEntries(FRAMES.slice(1).map((frame) => [frame, told(m.stats[frame as Frame])])) },
  };
}

const coins = (page: unknown) => {
  const read = readCoins(page);
  return read && { time: seconds(read.at), coins: read.coins.map(coinOf) };
};

function trades(page: unknown) {
  const read = readOurTrades(page);
  return read && {
    trades: read.trades.map(({ id, tx, at, buy, usd, sol, amount, price, trader, origin }) => ({
      id: Number(id),
      signature: tx,
      time: seconds(at),
      side: buy ? "buy" : "sell",
      usd,
      sol,
      amount,
      price,
      trader,
      terminal: terminalMeta(origin)?.name ?? null,
    })),
    before: read.next && Number(read.next),
  };
}

function holders(page: unknown) {
  const read = readOurHolders(page);
  return read && { holders: read.map(({ address, amount, share, name, kind, sol, gained, gain }) => ({ address, amount, share, kind, name, sol, profit: gained, profitPercent: gain })) };
}

function pools(page: unknown) {
  const read = readOurPools(page);
  return read && { liquidity: read.liquidity, pools: read.pools.map(({ address, dex, against, liquidity, volume, trades: count, change, made }) => ({ address, dex, pair: against, liquidity, volume, trades: count, change, created: seconds(made) })) };
}

/** The bundles are written with names already. What only draws the map of this site stays at home. */
function bundles(page: unknown) {
  const { mint, groups, wallets, funders, funded, transfers } = record(page);
  return Array.isArray(groups) ? { mint, groups, wallets, funders, funded, transfers } : null;
}

const numberOf = (text: string | null, or: number) => (text && /^\d{1,12}$/.test(text) ? Number(text) : or);

/** Where a path behind the address leads, or null if there is nothing. */
export function doorOf([what = "", which = "", ...rest]: string[], asked: URLSearchParams): Door | null {
  if (rest.length) return null;
  if (what === "new" && !which) return { page: "/market/new", seconds: 2, tell: coins };
  if (what === "top" && (FRAMES as readonly string[]).includes(which)) return { page: `/market/top/${which}`, seconds: 3, tell: coins };
  if (what === "find") {
    const words = which.trim().slice(0, 60);
    return !words || words === "." || words === ".." || /[/?#\\]/.test(words) ? null : { page: `/market/find/${encodeURIComponent(words)}`, seconds: 5, tell: coins };
  }
  if (!isAddress(which)) return null;
  if (what === "coin") {
    return {
      page: `/market/of/${which}`,
      seconds: 2,
      tell: (page) => {
        const read = coins(page);
        const coin = read?.coins.find(({ mint }) => mint === which);
        return coin ? { time: read!.time, ...coin } : null;
      },
    };
  }
  if (what === "trades") {
    const before = numberOf(asked.get("before"), 0);
    return { page: `/market/trades/${which}${before ? `/${before}` : ""}`, seconds: 2, tell: trades };
  }
  if (what === "candles") {
    const wide = numberOf(asked.get("seconds"), WIDE);
    if (!WIDES.includes(wide)) return null;
    const count = Math.min(Math.max(numberOf(asked.get("count"), CANDLES), 1), MOST_CANDLES);
    const before = numberOf(asked.get("before"), 0);
    return {
      page: `/market/candles/${which}/${wide}/${count}${before ? `/${before}` : ""}`,
      seconds: 2,
      tell: (page) => {
        const read = readOurCandles(page, { what: "price", unit: "usd" });
        return read && { seconds: wide, candles: read.candles };
      },
    };
  }
  if (what === "holders") return { page: `/market/holders/${which}`, seconds: 5, tell: holders };
  if (what === "pools") return { page: `/market/pools/${which}`, seconds: 5, tell: pools };
  if (what === "bundles") return { page: `/market/bundles/${which}`, seconds: 5, tell: bundles };
  return null;
}
