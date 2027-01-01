"use client";

import { ArrowRight, Check, CircleNotch, Copy, Play } from "@phosphor-icons/react";
import { Fragment, type RefObject, useEffect, useRef, useState } from "react";
import { type Kit, KITS, type Piece, run } from "@/lib/build-with";
import { useCopied } from "@/lib/use-copied";
import { Button, ButtonLink } from "../Button";
import { Pixels } from "../Pixels";

/** What the hackathon can be built with: pick one, take its address and its code, and see what it answers. */
export function BuildWith({ place }: { place: RefObject<HTMLElement | null> }) {
  const [kit, setKit] = useState(KITS[0]);
  return (
    <section ref={place} className="wrap scroll-mt-[84px] pb-4 pt-12 sm:pt-16">
      <h2 className="font-display text-[38px] leading-[1.06] sm:text-[48px]">Build with our RPC and APIs</h2>
      <p className="mt-3 text-[18px] text-white/80 sm:text-[20px]">Free. No key, no sign-up.</p>
      <div role="tablist" aria-label="RPC and APIs" className="mt-6 grid grid-cols-3 gap-2.5 sm:gap-3 lg:grid-cols-6">
        {KITS.map((one) => (
          <button key={one.name} type="button" role="tab" aria-selected={one === kit} aria-controls="kit" onClick={() => setKit(one)} className="pixel-box grid h-[108px] content-center justify-items-center gap-3 text-white/85 transition-colors hover:text-white hover:[--edge:#df2f34] aria-selected:text-white aria-selected:[--edge:#ff8470] aria-selected:[--fill:#951627] sm:h-[132px]">
            <Pixels art={one.art} className="size-[44px] sm:size-[55px]" />
            <span className="font-pixel text-[20px] leading-none sm:text-[25px]">{one.name}</span>
          </button>
        ))}
      </div>
      <Panel key={kit.name} kit={kit} />
    </section>
  );
}

function Panel({ kit }: { kit: Kit }) {
  const [piece, setPiece] = useState(kit.pieces[0]);
  return (
    <div id="kit" role="tabpanel" aria-label={kit.name} className="card mt-3 grid gap-x-9 gap-y-7 p-4 sm:p-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <div className="flex min-w-0 flex-col">
        <p className="text-[18px] leading-[1.5] text-white/85">{kit.says}</p>
        <Address of={piece.address ?? kit.address} />
        <ul className="mt-4 grid gap-1.5">
          {kit.pieces.map((one) => (
            <li key={one.name}>
              <button type="button" aria-pressed={one === piece} onClick={() => setPiece(one)} className="w-full rounded-[11px] border border-transparent px-3.5 py-2.5 text-left transition-colors hover:bg-white/5 aria-pressed:border-[#951627] aria-pressed:bg-[#1d080d]">
                <span className="block font-mono text-[16px] leading-[1.4] [overflow-wrap:anywhere]">{one.name}</span>
                <span className="mt-0.5 block text-[16px] leading-[1.4] text-white/65">{one.says}</span>
              </button>
            </li>
          ))}
        </ul>
        {kit.more && <ButtonLink href={kit.more[0]} look="quiet" after={ArrowRight} className="mt-5 self-start">{kit.more[1]}</ButtonLink>}
      </div>
      <Program key={piece.name} piece={piece} />
    </div>
  );
}

function Address({ of }: { of: string }) {
  const [done, copy] = useCopied();
  return (
    <div className="mt-4 flex min-h-[58px] items-center gap-2 rounded-[13px] border border-white/25 bg-black/80 py-1.5 pl-4 pr-1.5">
      <span className="min-w-0 flex-1 text-[17px] font-semibold leading-[1.25] [overflow-wrap:anywhere]">{of.split(/(?<=\w\/)/).map((part, i) => <Fragment key={i}>{part}<wbr /></Fragment>)}</span>
      <button type="button" onClick={() => copy(of)} aria-label="Copy the address" className="grid size-[46px] shrink-0 place-items-center rounded-[10px] bg-blood text-white transition-colors hover:bg-[#df2f34]">
        {done ? <Check size={20} weight="bold" /> : <Copy size={20} weight="bold" />}
      </button>
    </div>
  );
}

const BLACK = "overflow-auto rounded-[13px] bg-black p-4 font-mono text-[15px] leading-[1.65] outline-offset-2 sm:p-5";

function Program({ piece: { name, code, ask } }: { piece: Piece }) {
  const [done, copy] = useCopied();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const asked = useRef<AbortController | null>(null);
  useEffect(() => () => asked.current?.abort(), []);

  const go = async () => {
    asked.current?.abort();
    const mine = (asked.current = new AbortController());
    setBusy(true);
    setAnswer("");
    try {
      await run(ask!, (text) => !mine.signal.aborted && setAnswer(text), mine.signal);
    } catch {
      if (!mine.signal.aborted) setAnswer("No answer came. Please try again.");
    }
    if (!mine.signal.aborted) setBusy(false);
  };

  return (
    <div className="flex min-w-0 flex-col">
      <pre tabIndex={0} aria-label={`Code for ${name}`} className={`${BLACK} text-[#ffdac8]`}>{code}</pre>
      <div className="mt-3 flex gap-3">
        {ask && <Button onClick={() => void go()} className="min-w-[112px]">{busy ? <CircleNotch size={19} weight="bold" className="animate-spin" /> : <Play size={18} weight="fill" />} Run</Button>}
        <Button look="quiet" icon={done ? Check : Copy} onClick={() => copy(code)} className="min-w-[122px]">{done ? "Copied" : "Copy"}</Button>
      </div>
      {answer && <pre tabIndex={0} aria-label="Answer" aria-live="polite" className={`${BLACK} mt-3 max-h-[380px] text-[#9be8b2]`}>{answer}</pre>}
    </div>
  );
}
