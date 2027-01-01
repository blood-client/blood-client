import { ask, Said } from "./ask.ts";
import { type Project, SHELF } from "./hackathon.ts";

// What only the one who runs the hackathon does: read all entries, and say which ones everybody may see. Our server asks for a sentence
// signed by this wallet (`node/shelf_review.blood`), so the address here only decides who gets to see the button.

export const REVIEWER = "87Ef24NgfZrKUJRPB7vtTk1wLsnHWumh4Ekx6RbcWPPs";

/** An entry with all that was sent, and the last word about it. */
export type Received = Project & { contact: string; wallet: string; verdict: "yes" | "no" | "" };
/** A project as it was sent last. `times` is how often it came, and `old` whether the page still shows an earlier version of it. */
export type Latest = Received & { times: number; old: boolean };

/** A signature, and the second until which it holds. */
export type Pass = { until: number; seal: string };
const KEPT = "hackathon-review";
const HOLDS = 30 * 86_400;

export const sentence = (until: number) => `bloodclient.app: review the submissions of the hackathon until ${until}`;

/** The pass of an earlier visit, as long as it holds. */
export function keptPass(now = Date.now()): Pass | null {
  try {
    const pass = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Pass | null;
    return pass && pass.until > now / 1000 + 60 ? pass : null;
  } catch {
    return null;
  }
}

function keep(pass: Pass | null): void {
  try {
    if (pass) localStorage.setItem(KEPT, JSON.stringify(pass));
    else localStorage.removeItem(KEPT);
  } catch {
    // Then the wallet is asked again another day.
  }
}

/** Has the wallet sign once for the next thirty days. */
export async function makePass(sign: (words: string) => Promise<Uint8Array>): Promise<Pass> {
  const until = Math.floor(Date.now() / 1000) + HOLDS;
  const seal = Array.from(await sign(sentence(until)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const pass = { until, seal };
  keep(pass);
  return pass;
}

/** All entries, the newest first. With a word about one of them, that is said before. */
export async function review(pass: Pass, word?: { entry: string; verdict: "yes" | "no" }): Promise<Received[]> {
  try {
    return (await ask<{ entries: Received[] }>(`${SHELF}/review`, { method: "POST", body: JSON.stringify({ ...pass, ...word }) })).entries;
  } catch (error) {
    // The server does not take the pass: the wallet has to sign again.
    if (error instanceof Said && /does not review/.test(error.message)) keep(null);
    throw error;
  }
}

/** Every project once, as it was sent last. Who changes something sends it again, with the same wallet and the same name. */
export function latest(all: Received[]): Latest[] {
  const sent = new Map<string, Received[]>();
  for (const entry of all) {
    const project = `${entry.wallet} ${entry.name.toLowerCase()}`;
    sent.set(project, [...(sent.get(project) ?? []), entry]);
  }
  // The newest version about which something was said is the one that counts on the page.
  return [...sent.values()].map((versions) => ({ ...versions[0], times: versions.length, old: !versions[0].verdict && versions.find(({ verdict }) => verdict)?.verdict === "yes" }));
}
