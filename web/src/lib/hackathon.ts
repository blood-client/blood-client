import { ask, sleep, Unsaid } from "./ask.ts";
import { decodeBase58 } from "./base58.ts";
import { linkOf } from "./launchpad-form.ts";

// The hackathon: its days, what there is to win, and what somebody says to enter. Our own server keeps the entries
// (`node/shelf.blood`), where nobody can read them from outside.

/** It has begun on the evening of 1 January, and it goes on for seven days: to 8 January, 20:00 UTC. */
export const FROM = Date.UTC(2027, 0, 1, 19);
export const TO = Date.UTC(2027, 0, 8, 20);
export const PRIZES = ["$1,000", "$500", "$250"] as const;
export const KINDS = ["Terminal", "Tracker", "Alerts", "Indexer", "Other"] as const;

export const SHELF = "https://node.bloodclient.app/shelf";
/** The line may break. Then it is sent again: an entry may be there twice, and the later one counts. */
const [TRIES, WAIT_MS, PATIENCE_MS] = [4, 2_000, 20_000];

export type Entry = { name: string; kind: (typeof KINDS)[number] | ""; about: string; link: string; github: string; video: string; contact: string; wallet: string };
export const EMPTY: Entry = { name: "", kind: "", about: "", link: "", github: "", video: "", contact: "", wallet: "" };
/** A project that everybody may see: one that was let through, without how to reach who made it. */
export type Project = { entry: string; name: string; kind: (typeof KINDS)[number]; about: string; link?: string; github?: string; video?: string };
/** What is wrong, in a sentence, and which field it is about. */
export type Wrong = { why: string; at: keyof Entry };

/** What the clock says now, or null once it is over. */
export function clock(now: number): { word: "Starts in" | "Ends in"; left: [days: number, hours: number, minutes: number, seconds: number] } | null {
  if (now >= TO) return null;
  const left = Math.ceil(((now < FROM ? FROM : TO) - now) / 1000);
  return { word: now < FROM ? "Starts in" : "Ends in", left: [Math.floor(left / 86_400), Math.floor(left / 3_600) % 24, Math.floor(left / 60) % 60, left % 60] };
}

export function isWallet(text: string): boolean {
  try {
    return decodeBase58(text).length === 32;
  } catch {
    return false;
  }
}

/** The entry as it can be sent, trimmed and with whole links, or the first thing that is wrong with it. */
export function check(entry: Entry): Entry | Wrong {
  const sent = Object.fromEntries(Object.entries(entry).map(([key, text]) => [key, text.trim()])) as Entry;
  if (!sent.name) return { why: "Your project needs a name.", at: "name" };
  if (!sent.kind) return { why: "Pick what it is.", at: "kind" };
  if (!sent.about) return { why: "Say what it does.", at: "about" };
  if (!sent.link && !sent.github) return { why: "Add a link to it, or its GitHub.", at: "link" };
  for (const at of ["link", "github", "video"] as const) {
    if (!sent[at]) continue;
    const link = linkOf(sent[at]);
    if (!link) return { why: "That is not a link.", at };
    sent[at] = link;
  }
  if (!sent.contact) return { why: "Tell us where to reach you.", at: "contact" };
  if (!sent.wallet) return { why: "Add the wallet for the prize.", at: "wallet" };
  if (!isWallet(sent.wallet)) return { why: "That is not a Solana wallet.", at: "wallet" };
  return sent;
}

export async function enter(entry: Entry): Promise<void> {
  for (let left = TRIES; ; left--) {
    try {
      await ask(`${SHELF}/entry`, { method: "POST", body: JSON.stringify(entry), signal: AbortSignal.timeout(PATIENCE_MS) });
      return;
    } catch (error) {
      if (!(error instanceof Unsaid) || left <= 1) throw error;
      await sleep(WAIT_MS);
    }
  }
}

/** The projects that were let through, the newest first. */
export async function projects(): Promise<Project[]> {
  for (let left = TRIES; ; left--) {
    try {
      return (await ask<{ entries: Project[] }>(`${SHELF}/entries`)).entries;
    } catch (error) {
      if (left <= 1) throw error;
      await sleep(WAIT_MS);
    }
  }
}

/** When an entry came, in milliseconds. Its name begins with that. */
export const cameAt = (entry: string): number => Number(entry.slice(0, 13));
