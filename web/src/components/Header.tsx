"use client";

import { ArrowUpRight, GithubLogo, XLogo } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { count } from "@/lib/format";
import { BARS, CROSS, DOWN, GLYPHS, TRACKER } from "@/lib/glyphs";
import { BLOOD, type Entry, leaves, ON_X, OURS } from "@/lib/pages";
import { useWalletTracker } from "@/lib/use-wallet-tracker";
import { toggleWalletTracker } from "@/lib/wallet-tracker";
import { CoinChip } from "./Coin";
import { Mark } from "./Mark";
import { Pixels } from "./Pixels";
import { Vein } from "./Vein";
import { WalletButton } from "./wallet/WalletButton";
import { Way } from "./Way";

const MAIN: Entry[] = [
  ["/", "Swap"],
  ["/screener", "Screener"],
  ["/pools", "Pools"],
  ["/launchpad", "Launchpad"],
  ["/explorer", "Explorer"],
  ["/rpc", "RPC"],
  ["/docs", "Docs"],
];
const MORE: [string, Entry[]][] = [
  [
    "Look closer",
    [
      ["/physics", "Physics"],
      ["/shreds", "Shreds"],
      ["/race", "Slot race"],
      ["/alpenglow", "Alpenglow"],
      ["/pulse", "Pulse"],
      ["/verify", "Verify"],
      ["/nodes", "Nodes"],
      ["/bank", "Blood bank"],
      ["/clients", "Blood count"],
      ["/reach", "Reach"],
      ["/replay", "Replay"],
      ["/record", "Signed record"],
    ],
  ],
  [
    "Build",
    [
      ["/verify-rpc", "Verify RPC"],
      ["/zk", "ZK Observatory"],
      ["/trace", "sBPF Trace"],
      ["/studio", "Blood Studio"],
      ["/roadmap", "Roadmap"],
      ["/source", "Source"],
      ["/api/live", "Live feed"],
      [OURS, "GitHub"],
      [BLOOD, "Blood language"],
    ],
  ],
];
/** What goes on for a few days only. It stands in both menus in a frame that shines. */
const EVENT = "/hackathon";
/** The buttons beside the wallet. */
const TOOL = "pixel-box flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 text-white/85 transition-colors hover:text-white";
/** The words of the menu, light enough for the black and for the blood behind them. */
const WORD = "font-pixel leading-none [text-shadow:0_2px_0_rgba(20,3,8,0.55)]";

/** What stands in it at which width is said here once, in the classes: the picture of the server has the same shape as the
 *  page with its scripts, and nothing moves when they come. */
export function Header() {
  const path = usePathname();
  // Not the path: the screener's own address has another one for the same page.
  const here = `/${useSelectedLayoutSegment() ?? ""}`;
  const inMore = MORE.some(([, entries]) => entries.some(([href]) => href === here));
  const [open, setOpen] = useState<"more" | "all" | null>(null);
  const bar = useRef<HTMLElement>(null);
  const { wallets: trackedWallets, unreadCount, connected: trackerConnected } = useWalletTracker();

  useEffect(() => setOpen(null), [path]);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !bar.current?.contains(event.target as Node)) setOpen(null);
    };
    addEventListener("pointerdown", away);
    addEventListener("keydown", away);
    return () => {
      removeEventListener("pointerdown", away);
      removeEventListener("keydown", away);
    };
  }, [open]);

  const trackerAlive = trackerConnected && trackedWallets.length > 0;
  const tracker = (
    <>
      <Pixels art={TRACKER} className={`h-[14px] w-[22px] shrink-0 transition-opacity ${trackerAlive ? "" : "opacity-75"}`} />
      {trackedWallets.length > 0 && <span className="font-pixel text-[21px] leading-none tabular-nums text-white/75">{count(trackedWallets.length)}</span>}
    </>
  );

  return (
    <header ref={bar} className="sticky top-0 z-30 isolate bg-ink">
      <Vein bar={bar} />
      <div className="mx-auto flex h-[61px] w-full max-w-[1800px] items-center gap-3 px-3.5 sm:px-5 xl:gap-4 2xl:gap-6">
        <Way href="/" aria-label="Blood Client" className="flex shrink-0 items-center gap-2.5">
          <Mark className="h-[40px] sm:h-[46px]" />
          <span className="whitespace-nowrap font-pixel text-[22px] leading-none max-[21.4rem]:hidden sm:text-[30px]">Blood Client</span>
        </Way>

        <nav aria-label="Main" className="flex h-full items-center whitespace-nowrap text-[23px] max-xl:hidden min-[1500px]:text-[24px]">
          {MAIN.map(([href, name]) => {
            const active = here === href;
            return (
              <Way key={href} href={href} aria-current={active ? "page" : undefined} data-tab={active ? "on" : href === "/rpc" ? "warm" : ""} className={`relative flex h-full items-center gap-2 px-2 min-[1340px]:px-2.5 min-[1760px]:px-3 ${href === "/launchpad" ? "hover:[&>svg]:animate-lift" : ""} ${active ? "text-white" : "text-white/85 hover:text-white"}`}>
                <Pixels art={GLYPHS[href]} className="size-[22px] shrink-0 max-[1759px]:hidden" />
                <span className={WORD}>{name}</span>
              </Way>
            );
          })}
          <div className="relative flex h-full items-center">
            <button type="button" onClick={() => setOpen(open === "more" ? null : "more")} aria-expanded={open === "more"} data-tab={inMore || open === "more" ? "on" : ""} className="flex h-full items-center gap-2 px-2.5 text-white/85 hover:text-white aria-expanded:text-white min-[1700px]:px-3">
              <span className={WORD}>More</span>
              <Pixels art={DOWN} className={`h-[10px] w-[14px] shrink-0 transition-transform duration-200 ${open === "more" ? "rotate-180" : ""}`} />
            </button>
            <AnimatePresence>
              {open === "more" && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="pixel-box absolute -right-24 top-[calc(100%+8px)] grid w-[500px] grid-cols-2 gap-x-3 p-4 shadow-[0_30px_60px_rgba(0,0,0,0.7)]"
                >
                  <span aria-hidden className="runs absolute inset-x-1.5 top-0" />
                  {MORE.map(([name, entries]) => (
                    <div key={name} className="pt-4">
                      <p className="px-2.5 font-pixel text-[22px] leading-none text-accent">{name}</p>
                      <ul className="mt-1.5">{entries.map((entry) => <li key={entry[0]}><Line entry={entry} here={here} /></li>)}</ul>
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <Way href={EVENT} aria-current={here === EVENT ? "page" : undefined} className={`shine ml-2 flex h-[42px] items-center gap-2 px-3 min-[1340px]:ml-3 min-[1340px]:px-3.5 ${here === EVENT ? "[--fill:#951627]" : ""}`}>
            <Pixels art={GLYPHS[EVENT]} className="size-[22px] shrink-0 max-[1339px]:hidden" />
            <span className={WORD}>Hackathon</span>
          </Way>
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-3">
          <CoinChip />
          <button
            type="button"
            data-tracker-trigger="true"
            onClick={toggleWalletTracker}
            title="Live Wallet Tracker (Blood Geyser WS)"
            aria-label={unreadCount > 0 ? `Wallet Tracker, ${unreadCount} unread alerts` : `Wallet Tracker, ${trackedWallets.length} tracked`}
            className={`${TOOL} px-2 ${unreadCount > 0 ? "" : "max-sm:hidden"}`}
          >
            {tracker}
            {unreadCount > 0 && <span aria-hidden className="size-2 shrink-0 bg-accent" />}
          </button>
          <a href={OURS} target="_blank" rel="noreferrer" aria-label="Blood Client on GitHub" className={`${TOOL} max-sm:hidden xl:max-[1599px]:hidden`}>
            <GithubLogo size={22} weight="fill" />
          </a>
          {ON_X && (
            <a href={ON_X} target="_blank" rel="noreferrer" aria-label="Blood Client on X" className={`${TOOL} max-[1599px]:hidden`}>
              <XLogo size={20} weight="bold" />
            </a>
          )}
          <WalletButton />
          <button type="button" onClick={() => setOpen(open === "all" ? null : "all")} aria-expanded={open === "all"} aria-label="Menu" className={`${TOOL} xl:hidden`}>
            <Pixels art={open === "all" ? CROSS : BARS} className="size-[22px]" />
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open === "all" && (
          <motion.nav aria-label="All pages" initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }} className="relative max-h-[calc(100dvh-61px)] overflow-y-auto overflow-x-hidden bg-ink xl:hidden">
            <div className="mx-auto w-full max-w-[1600px] px-3.5 pb-6 pt-4 sm:px-5">
              <Way href={EVENT} aria-current={here === EVENT ? "page" : undefined} className={`shine mb-4 flex h-[64px] items-center justify-center gap-3.5 ${here === EVENT ? "[--fill:#951627]" : ""}`}>
                <Pixels art={GLYPHS[EVENT]} className="size-[33px]" />
                <span className="font-pixel text-[28px] leading-none">Hackathon</span>
              </Way>
              <ul className="grid grid-cols-4 gap-2.5 sm:gap-3">
                {MAIN.map(([href, name]) => <li key={href}><Tile href={href} name={name} active={here === href} /></li>)}
                <li>
                  <button
                    type="button"
                    data-tracker-trigger="true"
                    onClick={() => {
                      setOpen(null);
                      toggleWalletTracker();
                    }}
                    className={`${TILE} w-full`}
                  >
                    <Pixels art={TRACKER} className="h-[21px] w-[33px]" />
                    <span className="font-pixel text-[20px] leading-none">Tracker</span>
                  </button>
                </li>
              </ul>
              <div className="mt-5 grid grid-cols-2 gap-x-3">
                {MORE.map(([name, entries]) => (
                  <div key={name}>
                    <p className="font-pixel text-[21px] leading-none text-accent">{name}</p>
                    <ul className="-mx-2 mt-1">{entries.map((entry) => <li key={entry[0]}><Line entry={entry} here={here} /></li>)}</ul>
                  </div>
                ))}
              </div>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

const TILE = "pixel-box flex h-[84px] flex-col items-center justify-center gap-2.5 text-white/90 transition-colors";

/** One of the main pages in the menu of a phone. */
function Tile({ href, name, active }: { href: string; name: string; active: boolean }) {
  return (
    <Way href={href} aria-current={active ? "page" : undefined} className={`${TILE} ${active ? "[--edge:#ff8470] [--fill:#951627]" : ""}`}>
      <Pixels art={GLYPHS[href]} className="size-[33px]" />
      <span className="font-pixel text-[20px] leading-none">{name}</span>
    </Way>
  );
}

/** A line of a menu. */
function Line({ entry: [href, name], here }: { entry: Entry; here: string }) {
  const look = `group/line flex min-h-10 items-center gap-3 px-2.5 text-[22px] transition-colors hover:bg-[#6e1021] hover:text-white max-sm:min-h-11 max-sm:gap-2.5 max-sm:px-2 max-sm:text-[20px] ${here === href ? "bg-[#4d0d1a] text-white" : "text-white/85"}`;
  const inside = (
    <>
      {href === OURS ? <GithubLogo size={22} weight="fill" className="shrink-0" /> : <Pixels art={GLYPHS[href]} className={`size-[22px] shrink-0 ${href === "/pulse" ? "animate-throb motion-reduce:animate-none" : ""}`} />}
      <span className="font-pixel leading-none">{name}</span>
    </>
  );
  if (leaves(href)) return <a href={href} target="_blank" rel="noreferrer" className={look}>{inside} <ArrowUpRight size={15} className="ml-auto shrink-0 text-white/45" /></a>;
  return <Way href={href} className={look}>{inside}</Way>;
}
