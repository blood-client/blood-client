import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HOUSE } from "../src/lib/amm.ts";
import { codeOf, KITS, urlOf } from "../src/lib/build-with.ts";
import { cameAt, check, clock, EMPTY, type Entry, FROM, TO } from "../src/lib/hackathon.ts";
import { latest, type Received, REVIEWER, sentence } from "../src/lib/hackathon-review.ts";

const WALLET = "PLaT9j1G4fh8iKeeevYCtmSy6yt1ZTdRCmDgjd9QAeE";
const whole = (more: Partial<Entry> = {}): Entry => ({ ...EMPTY, name: " Vein ", kind: "Tracker", about: "Follows wallets.", link: "vein.app", contact: "@vein", wallet: ` ${WALLET} `, ...more });
const at = (more: Partial<Entry>) => (check(whole(more)) as { at?: string }).at;

test("an entry goes out trimmed and with whole links", () => {
  assert.deepEqual(check(whole({ github: "github.com/you/vein" })), { name: "Vein", kind: "Tracker", about: "Follows wallets.", link: "https://vein.app/", github: "https://github.com/you/vein", video: "", contact: "@vein", wallet: WALLET });
  assert.equal(at({ link: "", github: "github.com/you/vein" }), undefined);
});

test("what is missing or wrong is said at its field", () => {
  for (const key of ["name", "kind", "about", "link", "contact", "wallet"] as const) assert.equal(at({ [key]: key === "kind" ? "" : "  " }), key);
  assert.equal(at({ video: "not a link" }), "video");
  assert.equal(at({ wallet: "0x1234" }), "wallet");
  assert.equal(at({ wallet: WALLET.slice(1) }), "wallet");
});

test("the clock runs to the first second, then to the last one", () => {
  assert.deepEqual(clock(FROM - 90_061_000), { word: "Starts in", left: [1, 1, 1, 1] });
  assert.deepEqual(clock(FROM), { word: "Ends in", left: [7, 1, 0, 0] });
  assert.deepEqual(clock(TO - 1), { word: "Ends in", left: [0, 0, 0, 1] });
  assert.equal(clock(TO), null);
});

test("the code on the page asks the same as the button beside it", () => {
  for (const { name, ask, code } of KITS.flatMap(({ pieces }) => pieces)) {
    assert.doesNotMatch(code, /undefined\b(?!, undefined|\))|[^$]\{\w+\}`/, name);
    if (!ask) continue;
    assert.equal(code, codeOf(ask), name);
    if (ask.by !== "get") {
      // The object in the code is the question itself.
      const said = /JSON\.stringify\((\{[\s\S]*?\n {0,2}\})\)/.exec(code)![1];
      assert.deepEqual(new Function(`return ${said}`)(), { jsonrpc: "2.0", id: 1, method: ask.method, params: ask.params }, name);
      continue;
    }
    const [held, url] = [/^const (\w+) = (".*");/.exec(code), /fetch\((.+)\);/.exec(code)![1]];
    assert.equal(new Function(held?.[1] ?? "none", `return ${url}`)(held && JSON.parse(held[2])), urlOf(ask), name);
  }
});

test("a project stands in the review once, as it was sent last", () => {
  const sent = (entry: string, verdict: Received["verdict"], more: Partial<Received> = {}): Received => ({ entry, verdict, name: "Vein", kind: "Tracker", about: "", contact: "@vein", wallet: WALLET, ...more });
  const told = (...all: Received[]) => latest(all).map(({ entry, times, old }) => [entry, times, old]);
  // The newest comes first. An earlier version stays on the page until something is said about the new one.
  assert.deepEqual(told(sent("3", "", { name: "VEIN" }), sent("2", "yes"), sent("1", "no")), [["3", 3, true]]);
  assert.deepEqual(told(sent("3", ""), sent("2", "no"), sent("1", "yes")), [["3", 3, false]]);
  assert.deepEqual(told(sent("2", "no"), sent("1", "yes")), [["2", 2, false]]);
  assert.deepEqual(told(sent("2", "yes"), sent("1", "", { name: "Artery" })), [["2", 1, false], ["1", 1, false]]);
  assert.equal(cameAt("1798848001000-6991067f"), 1_798_848_001_000);
});

test("the wallet signs the sentence that the server reads", () => {
  const server = readFileSync(new URL("../../node/shelf_review.blood", import.meta.url), "utf8");
  assert.ok(server.includes(`"${sentence(7).replace("7", "$until")}"`));
  assert.equal(REVIEWER, HOUSE.toBase58());
});
