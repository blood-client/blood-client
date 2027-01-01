"use client";

import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { type FormEvent, type HTMLAttributes, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Said } from "@/lib/ask";
import { BELL, GLYPHS, STAR, TRACKER } from "@/lib/glyphs";
import { check, clock, EMPTY, type Entry, enter, KINDS, type Wrong } from "@/lib/hackathon";
import { wallet } from "@/lib/wallet";
import { Button } from "../Button";
import { Pixels } from "../Pixels";

const ART: Record<(typeof KINDS)[number], [art: string, size: string]> = {
  Terminal: [GLYPHS["/screener"], "size-[22px]"],
  Tracker: [TRACKER, "h-[14px] w-[22px] my-1"],
  Alerts: [BELL, "size-[22px]"],
  Indexer: [GLYPHS["/explorer"], "size-[22px]"],
  Other: [STAR, "size-[22px]"],
};
const LABEL = "flex items-baseline justify-between gap-2 text-[16px] font-medium leading-6 text-white/85";
const BOX = "pixel-box mt-1 w-full px-3.5 text-[17px] outline-none transition-colors placeholder:text-white/40 focus:[--edge:#ff8470]";
/** What somebody typed stays in the browser, so that an entry can be changed on another day. */
const KEPT = "hackathon-entry";

/** The form to enter the hackathon. Whoever sent it can change it and send it again. */
export function EntryForm({ place }: { place: RefObject<HTMLDivElement | null> }) {
  const [entry, setEntry] = useState<Entry>(EMPTY);
  const [wrong, setWrong] = useState<Partial<Wrong> | null>(null);
  const [stage, setStage] = useState<"open" | "sending" | "in">("open");
  const [isOver, setOver] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const { address } = wallet.use();

  useEffect(() => {
    setOver(!clock(Date.now()));
    try {
      const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null");
      if (kept) setEntry({ ...EMPTY, ...kept });
    } catch {
      // Without it the form begins empty.
    }
  }, []);

  const change = (some: Partial<Entry>) => {
    const next = { ...entry, ...some };
    setEntry(next);
    setWrong(null);
    try {
      localStorage.setItem(KEPT, JSON.stringify(next));
    } catch {
      // Then it is not there another day.
    }
  };
  const go = async (event?: FormEvent) => {
    event?.preventDefault();
    if (stage === "sending") return;
    const sent = check(entry);
    if ("why" in sent) {
      setWrong(sent);
      form.current?.querySelector<HTMLElement>(`[name="${sent.at}"]`)?.focus();
      return;
    }
    setWrong(null);
    setStage("sending");
    try {
      await enter(sent);
      setStage("in");
      place.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
      setStage("open");
      setWrong({ why: error instanceof Said ? error.message : "It could not be sent. Please try again." });
    }
  };

  const text = (name: keyof Entry, label: ReactNode, more: { placeholder?: string; inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"]; className?: string }, beside?: ReactNode) => (
    <label className="block min-w-0">
      <span className={LABEL}>{label} {beside}</span>
      <input name={name} value={entry[name]} onChange={(event) => change({ [name]: event.target.value })} aria-invalid={wrong?.at === name || undefined} autoComplete="off" spellCheck={false} {...more} className={`${BOX} h-[46px] ${wrong?.at === name ? "[--edge:#ff8470]" : ""} ${more.className ?? ""}`} />
    </label>
  );

  return (
    <div ref={place} className="card scroll-mt-[76px] self-center rounded-[24px] border-white/14 bg-[#0a0a0b] p-3.5 pt-4 max-sm:-mx-3 sm:p-6 lg:[@media(height<700px)]:py-4">
      {isOver || stage === "in" ? (
        <div className="grid min-h-[480px] content-center justify-items-center text-center">
          <Pixels art={GLYPHS["/hackathon"]} className="size-[88px]" />
          <h2 className="mt-6 max-w-full text-balance font-display text-[32px] leading-[1.13] [overflow-wrap:anywhere]">{stage === "in" ? `${entry.name.trim()} is in` : "Submissions are closed"}</h2>
          {stage === "in" && (
            <>
              <p className="mt-3 max-w-full text-[17px] leading-relaxed text-white/80 [overflow-wrap:anywhere]">Once we approve it, everybody finds it on this page.</p>
              <Button look="quiet" onClick={() => setStage("open")} className="mt-7 h-[54px] px-7 text-[18px]">Change something</Button>
              <p className="mt-3.5 text-[16px] text-white/65">The last one you send counts.</p>
            </>
          )}
        </div>
      ) : (
        <form ref={form} onSubmit={(event) => void go(event)} noValidate className="grid gap-3.5">
          <h2 className="font-display text-[28px] leading-[1.13]">Submit your project</h2>
          {text("name", "Project name", {})}
          <fieldset>
            <legend className={LABEL}>What is it?</legend>
            <div className="mt-1 grid grid-cols-5 gap-2">
              {KINDS.map((kind) => (
                <label key={kind} className={`pixel-box flex h-[62px] cursor-pointer flex-col items-center justify-center gap-1.5 text-white/85 transition-colors hover:[--edge:#df2f34] has-checked:text-white has-checked:[--edge:#ff8470] has-checked:[--fill:#951627] has-focus-visible:[--edge:#fff4ec] ${wrong?.at === "kind" ? "[--edge:#ff8470]" : ""}`}>
                  <input type="radio" name="kind" value={kind} checked={entry.kind === kind} onChange={() => change({ kind })} className="sr-only" />
                  <Pixels art={ART[kind][0]} className={ART[kind][1]} />
                  <span className="font-pixel text-[19px] leading-none">{kind}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className={LABEL}>What does it do?</span>
            <textarea name="about" value={entry.about} onChange={(event) => change({ about: event.target.value })} rows={2} aria-invalid={wrong?.at === "about" || undefined} className={`${BOX} block resize-none py-2.5 leading-[1.4] ${wrong?.at === "about" ? "[--edge:#ff8470]" : ""}`} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            {text("link", "Link", { placeholder: "yourproject.com", inputMode: "url" })}
            {text("github", "GitHub", { placeholder: "github.com/you/it", inputMode: "url" })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {text("video", "Video", { inputMode: "url" }, <span className="text-[15px] text-white/55">optional</span>)}
            {text("contact", "X or Telegram", { placeholder: "@you" })}
          </div>
          {text("wallet", "Solana wallet for the prize", { className: "font-mono text-[15px]" }, address && entry.wallet.trim() !== address && (
            <button type="button" onClick={() => change({ wallet: address })} className="text-[15px] font-semibold text-accent transition-colors hover:text-white">Use mine</button>
          ))}
          <button type="submit" hidden />
          <div>
            <Button onClick={() => void go()} className="h-[56px] w-full rounded-[13px] text-[19px]">
              {stage === "sending" ? <><CircleNotch size={22} weight="bold" className="animate-spin" /> Sending</> : "Submit"}
            </Button>
            <p aria-live="polite" className="mt-3 flex min-h-6 items-center justify-center gap-2 text-center text-[16px] leading-6 text-white/65">
              {wrong ? <span className="flex items-center gap-2 text-white"><WarningCircle size={20} weight="fill" className="shrink-0 text-accent" />{wrong.why}</span> : "You can send it again. The last one counts."}
            </p>
          </div>
        </form>
      )}
    </div>
  );
}
