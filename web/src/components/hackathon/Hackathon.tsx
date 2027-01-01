"use client";

import { ArrowDown } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { clock, PRIZES, type Project, projects } from "@/lib/hackathon";
import { REVIEWER } from "@/lib/hackathon-review";
import { Trophies } from "@/lib/trophies";
import { wallet } from "@/lib/wallet";
import { Button } from "../Button";
import { Panorama } from "../Panorama";
import { BuildWith } from "./BuildWith";
import { EntryForm } from "./EntryForm";
import { Submissions } from "./Submissions";

const Review = dynamic(() => import("./Review").then((file) => file.Review));

/** The hackathon: the prizes on their podium, how long it goes on, the form to enter, the projects, and what to build with. */
export function Hackathon() {
  const [trophies] = useState(() => new Trophies());
  const [form, kits, desk] = [useRef<HTMLDivElement>(null), useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const [shown, setShown] = useState<Project[]>([]);
  const [waiting, setWaiting] = useState(0);
  const isReviewer = wallet.use().externalAddress === REVIEWER;
  const look = useCallback(() => void projects().then(setShown, () => {}), []);
  useEffect(look, [look]);
  const to = (place: RefObject<HTMLElement | null>) => place.current?.scrollIntoView({ behavior: "smooth" });
  return (
    <>
      <Panorama
        title="Blood Client Hackathon"
        lead="Build anything on top of Blood Client. Seven days, three prizes."
        show={trophies}
        whole
        over={<p className="sr-only">{`First prize ${PRIZES[0]}, second ${PRIZES[1]}, third ${PRIZES[2]}.`}</p>}
        card={<EntryForm place={form} />}
      >
        <Countdown />
        <div className="mt-5 flex flex-wrap gap-3">
          <Button onClick={() => to(form)} className="lg:hidden">Submit your project</Button>
          <Button look="quiet" icon={ArrowDown} onClick={() => to(kits)}>Tools to build with</Button>
          {isReviewer && <Button look="bone" onClick={() => to(desk)}>Review{waiting > 0 && ` ${waiting}`}</Button>}
        </div>
      </Panorama>
      {isReviewer && <Review place={desk} onWord={look} onWaiting={setWaiting} />}
      <Submissions projects={shown} />
      <BuildWith place={kits} />
    </>
  );
}

const UNITS = ["days", "hours", "min", "sec"];

/** How long until it begins, and from then on until it ends. The server does not know when somebody looks, so it leaves the figures out. */
function Countdown() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const told = now === null ? null : clock(now);
  return (
    <div role="timer" aria-live="off">
      <p className="h-6 text-[17px] font-semibold leading-6 text-[#ffb0ab]">{now === null ? "" : (told?.word ?? "It is over")}</p>
      <ul className="mt-2.5 flex gap-2.5">
        {UNITS.map((unit, i) => (
          <li key={unit} className="pixel-box grid w-[68px] justify-items-center pb-2 pt-2.5 [--edge:#951627] [--fill:#1d080d]">
            <span className="font-pixel text-[40px] leading-[0.8] tabular-nums">{now === null ? "\u00a0" : String(told?.left[i] ?? 0).padStart(2, "0")}</span>
            <span className="mt-1.5 text-[15px] font-medium leading-none text-white/75">{unit}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
