"use client";

import { Check, CircleNotch, Copy, WarningCircle, X } from "@phosphor-icons/react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Said } from "@/lib/ask";
import { since } from "@/lib/explorer-words";
import { cameAt } from "@/lib/hackathon";
import { keptPass, type Latest, latest, makePass, type Pass, type Received, review } from "@/lib/hackathon-review";
import { useCopied } from "@/lib/use-copied";
import { signSentence } from "@/lib/wallet";
import { Button } from "../Button";
import { Links, Name } from "./Submissions";

const PILES = [["", "Waiting"], ["yes", "On the page"], ["no", "Rejected"]] as const;
const AGAIN_MS = 30_000;

/** All entries, for the one who runs the hackathon: what is approved here is on the page for everybody. The wallet signs once, and then
 *  this opens by itself for thirty days. */
export function Review({ place, onWord, onWaiting }: { place: RefObject<HTMLElement | null>; onWord: () => void; onWaiting: (many: number) => void }) {
  const [pass, setPass] = useState<Pass | null>(null);
  const [all, setAll] = useState<Received[] | null>(null);
  const [pile, setPile] = useState<(typeof PILES)[number][0]>("");
  const [busy, setBusy] = useState("");
  const [wrong, setWrong] = useState("");
  const turn = useRef(0);

  const load = async (pass: Pass, word?: { entry: string; verdict: "yes" | "no" }) => {
    const mine = ++turn.current;
    try {
      const found = await review(pass, word);
      if (word) onWord();
      if (mine !== turn.current) return;
      setAll(found);
      onWaiting(latest(found).filter(({ verdict }) => !verdict).length);
      setWrong("");
    } catch (error) {
      if (mine !== turn.current) return;
      if (!keptPass()) setPass(null);
      if (word || !all) setWrong(error instanceof Said ? error.message : "It did not work. Please try again.");
    }
  };
  useEffect(() => {
    const kept = keptPass();
    setPass(kept);
    if (kept) void load(kept);
  }, []);
  useEffect(() => {
    if (!pass) return;
    const timer = setInterval(() => !document.hidden && !busy && void load(pass), AGAIN_MS);
    return () => clearInterval(timer);
  }, [pass, busy]);

  const open = async () => {
    setBusy("open");
    setWrong("");
    try {
      const made = await makePass(signSentence);
      setPass(made);
      await load(made);
    } catch {
      setWrong("The wallet has to sign once.");
    }
    setBusy("");
  };
  const say = async (entry: string, verdict: "yes" | "no") => {
    if (!pass || busy) return;
    setBusy(entry + verdict);
    await load(pass, { entry, verdict });
    setBusy("");
  };

  const projects = all && latest(all);
  const here = projects?.filter(({ verdict }) => verdict === pile);
  return (
    <section ref={place} className="wrap scroll-mt-[84px] pt-12 sm:pt-16">
      <h2 className="font-display text-[38px] leading-[1.06] sm:text-[48px]">Review</h2>
      <p className="mt-3 text-[18px] text-white/80 sm:text-[20px]">Only you see this. What you approve is on the page for everybody.</p>
      {wrong && <p role="alert" className="mt-5 flex items-center gap-2 text-[17px]"><WarningCircle size={21} weight="fill" className="shrink-0 text-accent" />{wrong}</p>}
      {!pass ? (
        <Button onClick={() => void open()} className="mt-6 h-[54px] px-7 text-[18px]">{busy && <Turns />} Open the submissions</Button>
      ) : !projects ? (
        !wrong && <p className="mt-8 flex items-center gap-2.5 text-[17px] text-white/75"><Turns /> Loading</p>
      ) : (
        <>
          <div role="tablist" aria-label="Submissions" className="mt-6 flex flex-wrap gap-2.5">
            {PILES.map(([one, name]) => (
              <button key={name} type="button" role="tab" aria-selected={one === pile} onClick={() => setPile(one)} className="pixel-box flex h-[48px] items-center gap-2.5 px-4 font-pixel text-[23px] leading-none text-white/85 transition-colors hover:text-white hover:[--edge:#df2f34] aria-selected:text-white aria-selected:[--edge:#ff8470] aria-selected:[--fill:#951627]">
                {name} <span className="tabular-nums text-[#ffb0ab]">{projects.filter(({ verdict }) => verdict === one).length}</span>
              </button>
            ))}
          </div>
          <ul className="card mt-3 divide-y divide-white/10 px-4 sm:px-7">
            {here!.map((project) => <Sheet key={project.entry} of={project} busy={busy} say={say} />)}
            {!here!.length && <li className="py-8 text-[17px] text-white/70">{pile ? "None." : "Nothing is waiting."}</li>}
          </ul>
        </>
      )}
    </section>
  );
}

const Turns = () => <CircleNotch size={20} weight="bold" className="animate-spin" />;

function Sheet({ of, busy, say }: { of: Latest; busy: string; say: (entry: string, verdict: "yes" | "no") => Promise<void> }) {
  const { entry, verdict, times, old } = of;
  const word = (to: "yes" | "no", name: string) => (
    <Button look={to === "yes" ? "blood" : "quiet"} onClick={() => void say(entry, to)} className="min-w-[146px] flex-1 lg:flex-none">
      {busy === entry + to ? <Turns /> : to === "yes" ? <Check size={19} weight="bold" /> : <X size={19} weight="bold" />} {name}
    </Button>
  );
  return (
    <li className="grid gap-x-10 gap-y-5 py-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <Name of={of}>{[of.kind, since(cameAt(entry)), times > 1 && `sent ${times} times`].filter(Boolean).join(" · ")}</Name>
        {old && <p className="mt-4 text-[17px] text-[#ffb0ab]">An earlier version is on the page. Approve this one to replace it.</p>}
        <p className="mt-4 max-w-[80ch] whitespace-pre-line text-[17px] leading-[1.5] text-white/90 [overflow-wrap:anywhere]">{of.about}</p>
        <Links of={of} className="mt-4" />
        <div className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
          <Fact name="Contact" text={of.contact} />
          <Fact name="Wallet" text={of.wallet} />
        </div>
      </div>
      <div className="flex gap-3 lg:flex-col">
        {verdict !== "yes" && word("yes", "Approve")}
        {verdict !== "no" && word("no", verdict ? "Take it off" : "Reject")}
      </div>
    </li>
  );
}

/** Something only the reviewer gets to read, with a button that copies it. */
function Fact({ name, text }: { name: string; text: string }) {
  const [done, copy] = useCopied();
  return (
    <p className="flex min-w-0 items-center gap-2 text-[16px] leading-6">
      <span className="text-white/65">{name}</span>
      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{text}</span>
      <button type="button" onClick={() => copy(text)} aria-label={`Copy the ${name.toLowerCase()}`} className="grid size-8 shrink-0 place-items-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white">
        {done ? <Check size={17} weight="bold" /> : <Copy size={17} weight="bold" />}
      </button>
    </p>
  );
}
