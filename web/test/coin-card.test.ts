import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { resolve } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import ts from "typescript";
import type { Candle } from "../src/lib/candles.ts";
import type { Card, Image } from "../src/lib/coin-card.ts";
import { took } from "./clock.ts";
import { mute, NODE, type Page, site } from "./site.ts";

// The picture that stands for a coin wherever its link is shared: how it is drawn, who gets it, and who gets the site's.

type Next = (what: string, context: object) => unknown;
type Hook = (what: string, context: object, next: Next) => unknown;
/** One file of the scenes' kit has code that Node alone cannot read, and `proxy.ts` needs the real Next. */
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: Hook; load: Hook }) => void };
registerHooks({
  resolve: (specifier, context, next) => next(specifier === "next/server" && (context as { parentURL?: string }).parentURL?.includes("/src/proxy.ts") ? "next/server.js" : specifier, context),
  load: (url, context, next) => {
    const [file] = url.split("?");
    // What the pools say that our engine does not read has tests of its own.
    if (file.endsWith("/src/lib/unread/server.ts")) return { format: "module", source: "export const readUnread = (mint) => globalThis.unread(mint);", shortCircuit: true };
    if (!file.endsWith("/src/lib/drips.ts")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(file), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { fetch: realFetch } = globalThis;
after(() => {
  globalThis.fetch = realFetch;
});

const WEB = resolve(import.meta.dirname, "..");
const { columns, FACE, HIGH, paintCard, spelled, WIDE } = await import("../src/lib/coin-card.ts");
const { SPILL } = await import("../src/lib/pixels.ts");
const { moreSigns } = await import("../src/lib/signs.ts");
const { letter } = await import("../src/lib/letters.ts");
const more = await moreSigns();

/** A life of `many` candles that goes up and down. */
const life = (many: number): Candle[] =>
  Array.from({ length: many }, (_, i) => {
    const [open, close] = [i, i + 1].map((n) => 5_000 + 3_000 * Math.sin(n / 7));
    return { time: 1_798_000_000 + i * 60, open, close, high: Math.max(open, close) + 200, low: Math.min(open, close) - 200, volume: 10 };
  });
const NOTHING: Card = { ticker: null, name: null, cap: null, change: null, candles: [] };
const FULL: Card = { ticker: "$SOCK", name: "SockCoin", cap: "$249K", change: 15_000, candles: life(260) };
const face: Image = { width: FACE, height: FACE, pixels: new Uint32Array(FACE * FACE).fill(0xff336699) };
const paint = (card: Partial<Card>, own: Image | null = face) => paintCard({ ...NOTHING, ...card }, own, null, more);

/** The smallest box around everything in which two cards differ, or null if they are the same. */
function between(one: Uint32Array, two: Uint32Array) {
  let [left, top, right, bottom] = [WIDE, HIGH, -1, -1];
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      if (one[y * WIDE + x] === two[y * WIDE + x]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

describe("the drawing", () => {
  test("every sign of a card has room between the coin's picture and the edge, however long the words are", () => {
    const tickers = ["$A", "$SOCK", "$THEWHITEROOM", `$${"W".repeat(20)}`, "$貓", "$金狗金狗金狗金狗金狗", "$🔥"];
    const names = [null, "Māo", "RUG RUG RUG HE RUGGED IT BEFORE THE OTHERS COULD", "大きな猫".repeat(12)];
    const worth: [string | null, number | null][] = [["$249K", 15_000], ["$88.8M", -99.99], ["$888B", 888_888_888], ["<$0.01", null], [null, -12.5], [null, null]];
    for (const own of [face, null]) {
      const empty = paint({}, own);
      const [left, right] = own ? [410, 1150] : [50, 795];
      tickers.forEach((ticker, i) => {
        const [cap, change] = worth[i % worth.length];
        for (const name of names) {
          const box = between(empty, paint({ ticker, name, cap, change }, own));
          assert.ok(box && box.left >= left - 5 && box.right <= right && box.top >= 25 && box.bottom < 390, `${ticker} ${name} ${cap}: ${JSON.stringify(box)}`);
        }
      });
    }
  });

  test("nothing on a card is larger than what the coin is worth", () => {
    const high = (card: Partial<Card>, without: Partial<Card>) => {
      const { top, bottom } = between(paint(without), paint(card))!;
      return bottom - top;
    };
    for (const cap of ["$1.05K", "$249K", "$88.8M"]) {
      const all = { ticker: "$A", name: "A", cap, change: -99.7 };
      const own = high(all, { ...all, cap: null, ticker: null });
      for (const part of ["ticker", "name", "change"] as const) assert.ok(high(all, { ...all, [part]: null }) < own, `${part} beside ${cap}`);
    }
  });

  test("what nobody knows is not there, and nothing says so", () => {
    const { ticker, cap } = FULL;
    // A change that rounds to nothing, and a name in letters that we cannot draw right.
    assert.equal(between(paint({ ticker, cap, change: 0.004 }), paint({ ticker, cap })), null);
    assert.equal(between(paint({ ticker, cap, name: "بيتكوين" }), paint({ ticker, cap })), null);
    // Five candles are no life yet.
    assert.equal(between(paint({ ticker, cap, candles: life(5) }), paint({ ticker, cap })), null);
    assert.notEqual(between(paint({ ticker, cap, candles: life(6) }), paint({ ticker, cap })), null);
  });

  test("the candles are the coin's whole life, and no more than there is room for", () => {
    for (const many of [6, 55, 56, 260, 301]) {
      const [all, drawn] = [life(many), columns(life(many), 55)];
      assert.ok(drawn.length <= 55 && drawn.length >= Math.min(many, 28), `${many} become ${drawn.length}`);
      assert.deepEqual([drawn[0].open, drawn.at(-1)!.close], [all[0].open, all.at(-1)!.close]);
      assert.deepEqual([Math.max(...drawn.map(({ high }) => high)), Math.min(...drawn.map(({ low }) => low))], [Math.max(...all.map(({ high }) => high)), Math.min(...all.map(({ low }) => low))]);
      drawn.slice(1).forEach(({ open }, i) => assert.equal(open, drawn[i].close));
    }
  });

  test("a name is written as it is or not at all, and only little pictures may be missing", () => {
    const signs = (words: string) => spelled(words, more)?.length;
    assert.equal(signs("Māo 貓"), 5);
    assert.equal(signs("Кот κατ 고양이"), 11);
    // A sign that only changes the one before it is none.
    assert.equal(signs("👍🏽"), 1);
    assert.equal(signs("A\u200b\u0007B"), 2);
    for (const words of ["بيتكوين", "ביטקוין", "บิตคอยน์", "Dog بي"]) assert.equal(spelled(words, more), null, words);
    assert.equal(spelled("  ", more), null);
    // Without the file with the signs there are still our own letters.
    assert.equal(spelled("SOCK", () => undefined)?.length, 4);
    assert.equal(spelled("貓", () => undefined), null);
    for (const char of "$0123456789.,+-%<KMBT…") assert.ok(letter(char), `our letters have ${char}`);
  });

  test("the coin's own picture is on it, pixel by pixel", () => {
    const pixels = paint(FULL);
    for (const [x, y] of [[210, 200], [120, 200], [300, 200], [210, 90]]) assert.equal(pixels[y * WIDE + x], 0xff336699);
    assert.ok(!paint(FULL, null).includes(0xff336699));
    assert.ok(pixels.every((colour) => colour >>> 24 === 255) && pixels.includes(SPILL[13]));
  });
});

const [COIN, OTHER] = ["DrC3PH4es5G8yDqyMeds9VV6x7qnvfZaZVEYSDp6pump", "9999999999999999999999999999999999999999999"];
const [AT, MADE] = [1_798_668_521, 1_798_652_783];
/** What our engine says about it, with a stretch of a day in the end. */
const row = (more: Record<number, unknown> = {}): unknown[] =>
  Object.assign([COIN, "SockCoin", "SOCK", MADE, 0.00025, 4e-6, 982_827_650, 18_883, 2_809], { 25: [15_000, 9, 9, 900, 900, 9, 1, 1], 29: 0, 30: 0, ...more });
const PNG = await sharp({ create: { width: 256, height: 200, channels: 3, background: "#336699" } }).png().toBuffer();
const PICTURE = `https://bloodclient.app/api/coin-image/${COIN}`;
const pages = (more: Record<string, Page> = {}): Record<string, Page> => ({
  [`/market/of/${COIN}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [row()] }),
  [`/market/of/${OTHER}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [] }),
  "/market/candles/*": () => ({ at: AT, whole: 1, sol: 59, supply: 982_827_650, candles: life(262).map(({ time, open, high, low, close }) => [time, open / 1e9, high / 1e9, low / 1e9, close / 1e9, 1_000, 59]) }),
  [PICTURE]: () => new Response(new Uint8Array(PNG)),
  ...more,
});
const OF_THE_SITE = readFileSync(resolve(WEB, "public/og.jpg"));
const drawing = () => {
  const { queue, process } = sharp.counters();
  return queue + process > 0;
};

type Get = (request: Request, context: { params: Promise<{ mint: string }> }) => Promise<Response>;
async function link(more?: Record<string, Page>) {
  const home = site(pages(more));
  const { GET } = await home.load<{ GET: Get }>("app/screener/[mint]/card.jpg/route.ts");
  /** What an app gets for the link of this coin, and how long it waits. */
  const open = async (mint = COIN, search = "") => {
    const [answer, ms] = await took(() => GET(new Request(`https://bloodclient.app/screener/${mint}/card.jpg${search}`), { params: Promise.resolve({ mint }) }), drawing);
    const bytes = Buffer.from(await answer.arrayBuffer());
    assert.deepEqual([answer.status, answer.headers.get("content-type")], [200, "image/jpeg"]);
    return { bytes, ms, isOurs: bytes.equals(OF_THE_SITE), kept: answer.headers.get("cache-control") };
  };
  return { ...home, open, questions: () => [...home.asked.values()].reduce((sum, times) => sum + times, 0) };
}
const FOR_A_MINUTE = "public, max-age=0, s-maxage=60";
const FOR_A_MOMENT = "public, max-age=0, s-maxage=2";

describe("the link of a coin", () => {
  test("shows its card, drawn once for everybody who asks within a minute", async () => {
    const { open, questions, asked } = await link();
    const first = await open();
    const { width, height, format } = await sharp(first.bytes).metadata();
    assert.deepEqual([width, height, format, first.isOurs, first.kept], [WIDE, HIGH, "jpeg", false, FOR_A_MINUTE]);
    const { data } = await sharp(first.bytes).extract({ left: 200, top: 190, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    [0x33, 0x66, 0x99].forEach((part, i) => assert.ok(Math.abs(data[i] - part) < 6, "with its own picture"));
    // It was made four hours ago, so a candle for every minute shows all of it.
    assert.ok(asked.has(`/market/candles/${COIN}/60/301`), [...asked.keys()].join(" "));
    const before = questions();
    // An address with something else behind it gets past the CDN, and no further than this.
    const [second, third] = [await open(COIN, "?1"), await open(COIN, "?2")];
    assert.ok(second.bytes.equals(first.bytes) && third.bytes.equals(first.bytes));
    assert.equal(questions(), before);
  });

  test("that our engine does not know shows the site, after one cheap question", async () => {
    const { open, asked, questions } = await link();
    for (const _ of [1, 2, 3]) assert.deepEqual([(await open(OTHER, `?${_}`)).isOurs, asked.get(`/market/of/${OTHER}`), questions()], [true, 1, 1]);
    // And what is no address at all is not even asked for.
    for (const mint of ["abc", "0".repeat(43), "..%2f..%2fetc", `${COIN}x`.padEnd(60, "x")]) assert.ok((await open(mint)).isOurs);
    assert.equal(questions(), 1);
  });

  test("shows the site for a moment while the engine says nothing, and nobody waits longer than an app does", async () => {
    for (const away of [mute, (() => new Response("", { status: 502 })) as Page, (() => new Response("<html>")) as Page]) {
      const { open } = await link({ [`/market/of/${COIN}`]: away });
      // The picture of the site is read from the disk only once.
      await open(OTHER);
      const { isOurs, kept, ms } = await open();
      assert.deepEqual([isOurs, kept, ms <= 1_500], [true, FOR_A_MOMENT, true], `${ms} ms`);
    }
  });

  test("has the candles even if the first question for them gets lost on its way", async () => {
    let times = 0;
    const answer = pages()["/market/candles/*"];
    const whole = await (await link()).open();
    for (const lost of [mute, (() => new Response("", { status: 502 })) as Page]) {
      times = 0;
      const { bytes, kept, ms } = await (await link({ "/market/candles/*": (body) => (times++ ? answer(body) : lost(body)) })).open();
      assert.deepEqual([bytes.equals(whole.bytes), kept, times, ms <= 700], [true, FOR_A_MINUTE, 2, true], `${ms} ms`);
    }
    // Somebody has traded it today, so an engine that has no candle at all has not found them yet.
    const none: Page = () => ({ at: AT, whole: 1, sol: 59, supply: 982_827_650, candles: [] });
    assert.equal((await (await link({ "/market/candles/*": none })).open()).kept, FOR_A_MOMENT);
    const quiet = await link({ "/market/candles/*": none, [`/market/of/${COIN}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [row({ 25: null })] }) });
    assert.equal((await quiet.open()).kept, FOR_A_MINUTE);
  });

  test("does without a picture or candles that are late, and has them soon after", async () => {
    let late = true;
    const { open } = await link({ [PICTURE]: () => (late ? mute("") : new Response(new Uint8Array(PNG))) });
    const { now } = Date;
    const poor = await open();
    assert.deepEqual([poor.isOurs, poor.kept, poor.ms <= 2_500], [false, FOR_A_MOMENT, true], `${poor.ms} ms`);
    late = false;
    // Two seconds after that answer, which itself has taken two and a half.
    Date.now = () => now() + 5_000;
    const good = await open().finally(() => (Date.now = now));
    assert.deepEqual([good.isOurs, good.kept, good.bytes.equals(poor.bytes)], [false, FOR_A_MINUTE, false]);

    const { isOurs, kept, ms } = await (await link({ "/market/candles/*": mute })).open();
    assert.deepEqual([isOurs, kept, ms <= 2_500], [false, FOR_A_MOMENT, true], `${ms} ms`);
  });

  test("has no hole where a coin has no picture, or one that is broken", async () => {
    const none = await (await link({ [PICTURE]: () => new Response("", { status: 404 }) })).open();
    // A new one can have it in a moment.
    assert.deepEqual([none.isOurs, none.kept], [false, FOR_A_MOMENT]);
    const broken = await (await link({ [PICTURE]: () => new Response("no picture") })).open();
    assert.ok(!broken.isOurs && broken.bytes.equals(none.bytes));
  });

  test("tells nothing about a price that next to no money lies behind", async () => {
    const hollow = await link({ [`/market/of/${COIN}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [row({ 29: 1 })] }) });
    const { isOurs, bytes } = await hollow.open();
    assert.ok(!isOurs && ![...hollow.asked.keys()].some((path) => path.startsWith("/market/candles/")));
    const bare = await link({ [`/market/of/${COIN}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [row({ 4: null, 25: null })] }) });
    assert.ok(bytes.equals((await bare.open()).bytes), "neither a value nor a change");
  });

  test("tells of an old coin what its page tells, out of the pools that our engine does not read", async () => {
    const told = globalThis as unknown as { unread: (mint: string) => Promise<unknown> };
    const [price, money] = [0.00025, 40_000];
    const pool = { address: OTHER, dex: "Orca", against: "SOL", price, money, coins: money / price };
    /** Its card if the engine has `own` about it, and the other pools `say` this. */
    const cardWith = async (own: Record<number, unknown>, say: () => Promise<unknown>, candles?: Page) => {
      told.unread = say;
      const { open, asked } = await link({ [`/market/of/${COIN}`]: () => ({ at: AT, since: 1_798_453_281, sol: 59, rows: [row(own)] }), ...(candles && { "/market/candles/*": candles }) });
      return { ...(await open()), hasAsked: [...asked.keys()].some((path) => path.startsWith("/market/candles/")) };
    };
    const never = () => assert.fail("nobody asks for them");
    const NO_CANDLES: Page = () => ({ at: AT, whole: 1, sol: 59, supply: 982_827_650, candles: [] });
    const [QUIET, LIVELY] = [[0, 0, 0, 0, 0, 0, 0, 0], [5, 9, 9, 900, 900, 9, 1, 1]];

    // The engine's own pool is nearly empty and nobody trades there: what the others say it is worth, and no more than that.
    const plain = await cardWith({ 25: null }, never, NO_CANDLES);
    const old = await cardWith({ 3: 0, 4: 0.0002, 24: QUIET, 29: 1 }, async () => ({ supply: 982_827_650, pools: [pool] }));
    assert.ok(old.bytes.equals(plain.bytes) && old.kept === FOR_A_MINUTE);
    // One that goes along with them has the coin's candles and its change.
    const along = await cardWith({ 3: 0, 4: price, 24: LIVELY, 29: 1 }, async () => ({ supply: 982_827_650, pools: [pool] }));
    assert.ok(along.bytes.equals((await cardWith({ 3: 0 }, never)).bytes) && along.hasAsked);
    // There are none, or nobody can say so: then it is not told, and in the second case only for a moment.
    const bare = await cardWith({ 29: 1 }, never);
    for (const [say, kept] of [[async () => null, FOR_A_MINUTE], [() => Promise.reject(new Error()), FOR_A_MOMENT], [() => new Promise(() => {}), FOR_A_MOMENT]] as const) {
      const card = await cardWith({ 3: 0, 24: LIVELY, 29: 1 }, say);
      assert.deepEqual([card.bytes.equals(bare.bytes), card.kept, card.ms <= 2_500], [true, kept, true], `${card.ms} ms`);
    }
  });

  test("stays what it is however often somebody asks", async () => {
    const { open } = await link();
    const { bytes } = await open();
    for (let i = 0; i < 59; i++) await open(COIN, `?${i}`);
    const tooMuch = await open(COIN, "?60");
    // The CDN may not keep this one, or it would be what everybody else gets.
    assert.deepEqual([tooMuch.isOurs, tooMuch.kept, bytes.length > 0], [true, "no-store", true]);
  });
});

const [main, screener] = ["bloodclient.app", "screener.bloodclient.app"];
const CARD = `https://bloodclient.app/screener/${COIN}/card.jpg?`;
async function bots(card: Page = () => new Response("", { status: 404 }), count: Page = card) {
  const { load, asked } = site({ [`${CARD}*`]: card, "https://bloodclient.app/replay/card.jpg?*": count });
  const { NextRequest } = await import("next/server.js");
  const { proxy } = await load<{ proxy: (request: object, event: { waitUntil: (work: Promise<unknown>) => void }) => Promise<Response> }>("proxy.ts");
  /** What goes on after the answer. */
  const later: Promise<unknown>[] = [];
  const event = { waitUntil: (work: Promise<unknown>) => void later.push(work) };
  return { asked, later, ask: (host: string, path: string, agent: string) => proxy(new NextRequest(`https://${host}${path}`, { headers: { host, "user-agent": agent } }), event) };
}

describe("the bots that make a preview of a link", () => {
  test("get the count of /replay, and the picture of the site while nobody says how many blocks it is", async () => {
    const { ask } = await bots();
    for (const agent of ["Twitterbot/1.0", "TelegramBot (like TwitterBot)"]) {
      const page = await (await ask(main, "/replay", agent)).text();
      assert.match(page.match(/og:image" content="([^"]*)"/)![1], /^https:\/\/bloodclient\.app\/replay\/card\.jpg\?\d+$/, agent);
    }
    for (const [said, isOurs, kept] of [[{ slot: 488230364, inARow: 15580 }, false, "public, max-age=60, s-maxage=60"], [{ error: "not found" }, true, "no-store"]] as const) {
      const { load } = site({ "/replay/state": () => said });
      const { GET } = await load<{ GET: (request: Request) => Promise<Response> }>("app/replay/card.jpg/route.ts");
      const answer = await GET(new Request("https://bloodclient.app/replay/card.jpg?1"));
      const bytes = Buffer.from(await answer.arrayBuffer());
      assert.deepEqual([answer.status, answer.headers.get("content-type"), answer.headers.get("cache-control"), bytes.equals(OF_THE_SITE), bytes.length > 50_000], [200, "image/jpeg", kept, isOurs, true]);
    }
  });

  test("get the podium of /hackathon", async () => {
    const { ask, asked } = await bots();
    const page = await (await ask(main, "/hackathon", "Twitterbot/1.0")).text();
    assert.equal(page.match(/og:image" content="([^"]*)"/)![1], "https://bloodclient.app/hackathon.jpg?v=2");
    assert.equal(asked.size, 0);
    const picture = readFileSync(resolve(WEB, "public/hackathon.jpg"));
    assert.deepEqual([...picture.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  });

  test("of X do not wait for the drawing, and it goes on after the answer", async () => {
    for (const path of ["/replay", `/screener/${COIN}`]) {
      const { ask, asked, later } = await bots(mute);
      const [, ms] = await took(() => ask(main, path, "Twitterbot/1.0"));
      assert.deepEqual([ms, asked.size, later.length], [0, 1, 1], path);
    }
  });

  test("get the card of a coin at both addresses, the picture of the site everywhere else, and never a word", async () => {
    const { ask, asked } = await bots();
    const card = new RegExp(`^https://bloodclient\\.app/screener/${COIN}/card\\.jpg\\?\\d+$`);
    const places: [host: string, path: string, isCoin: boolean][] = [
      [main, `/screener/${COIN}`, true], [screener, `/${COIN}`, true], [screener, `/screener/${COIN}`, true],
      [main, "/", false], [main, "/screener", false], [main, "/launchpad", false], [main, `/${COIN}`, false], [main, `/screener/${COIN}/x`, false], [main, "/screener/abc", false], [screener, "/", false],
    ];
    for (const agent of ["TelegramBot (like TwitterBot)", "Twitterbot/1.0", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)", "WhatsApp/2.23.20.0", "facebookexternalhit/1.1"]) {
      for (const [host, path, isCoin] of places) {
        const page = await (await ask(host, path, agent)).text();
        const tags = [...page.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)].map(([, name, content]) => [name, content] as const);
        assert.deepEqual(tags.map(([name]) => name), ["og:image", "og:image:type", "og:image:width", "og:image:height", "twitter:card", "twitter:image"], `${agent} ${host}${path}`);
        const [, picture] = tags[0];
        assert.equal(tags[5][1], picture);
        if (isCoin) assert.match(picture, card, `${host}${path}`);
        else assert.equal(picture, "https://bloodclient.app/og.jpg?v=9", `${host}${path}`);
        assert.equal(page.replace(/<[^>]*>/g, ""), "", "a picture and nothing else");
        assert.doesNotMatch(page, /title|description|site_name/);
      }
    }
    // Whoever reads the page gets the page, at once.
    asked.clear();
    assert.equal(await (await ask(main, `/screener/${COIN}`, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140")).text(), "");
    assert.equal(asked.size, 0);
  });

  test("get their answer once the card is drawn, and do not wait long for it", async () => {
    for (const [card, wait] of [[() => new Response(new Uint8Array(PNG)), 0], [() => new Response("", { status: 404 }), 0], [mute, 1_000]] as [Page, number][]) {
      const { ask, asked } = await bots(card);
      const [answer, ms] = await took(() => ask(screener, `/${COIN}`, "TelegramBot (like TwitterBot)"));
      // It is the very address that the bot comes for in a moment.
      const [, picture] = (await answer.text()).match(/og:image" content="([^"]+)"/)!;
      assert.deepEqual([[...asked], picture.startsWith(CARD), ms], [[[picture, 1]], true, wait]);
    }
    const { ask, asked } = await bots();
    await ask(main, "/launchpad", "TelegramBot (like TwitterBot)");
    assert.equal(asked.size, 0);
    // Whoever only says that he is a bot cannot have us draw for ever.
    for (let i = 0; i < 70; i++) assert.match(await (await ask(main, `/screener/${COIN}`, "Twitterbot/1.0")).text(), /card\.jpg/);
    const times = [...asked.values()].reduce((sum, one) => sum + one, 0);
    assert.ok(times > 50 && times <= 60, `${times} times`);
  });

  test("find the picture where the proxy does not stand in the way", () => {
    const [, matcher] = readFileSync(resolve(WEB, "src/proxy.ts"), "utf8").match(/matcher: \["([^"]+)"\]/)!;
    const pattern = new RegExp(`^${matcher.replaceAll("\\\\", "\\")}$`);
    assert.ok(pattern.test(`/screener/${COIN}`) && !pattern.test(`/screener/${COIN}/card.jpg`) && !pattern.test("/og.jpg"));
    assert.ok(NODE.startsWith("https://"));
  });
});
