"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ButtonLink } from "@/components/Button";
import { Panorama } from "@/components/Panorama";
import { Face } from "@/components/Picture";
import { Tower, useTowers } from "@/components/Towers";
import type { ExplorerTxDetailData } from "@/lib/explorer-read";
import { coinName, did, ends, everyone, purpose, since, sol } from "@/lib/explorer-words";
import { Flight } from "@/lib/flight";
import { count } from "@/lib/format";
import { amount, dollars, price } from "@/lib/money";
import { describeTradeOrigin } from "@/lib/trade-origin";
import { ExplorerSearch } from "./ExplorerSearch";
import { Changes, Instructions } from "./Instructions";
import { Glyph, Mask } from "./Mask";
import { Facts, Hash, More, Strip, TIME, useFirst, useRead } from "./Rows";

/** One transaction: a drop as large as it was worth, on its way from the one to the other. */
export function ExplorerTxView({ sig }: { sig: string }) {
  const { data, gone } = useRead<ExplorerTxDetailData>(`/api/explorer/tx/${sig}`);
  const program = data && purpose(data);
  // Something is always sent along when a program is used. That is not what it was for.
  const tx = useMemo(() => (data?.kind === "transfer" && purpose(data) ? { ...data, kind: "other" as const } : data), [data]);
  const [flight] = useState(() => new Flight());
  const spots = useTowers(flight);
  const pair = tx ? ends(tx) : [null, null];
  const [from, to] = pair;

  useEffect(() => {
    if (tx) flight.send(tx.usd, tx.status === "failed", from?.kind ?? null, to?.kind ?? null);
    // The two ends only change with the transaction.
  }, [flight, tx]);

  const coin = tx && coinName(tx);
  const when = tx?.at ? since(tx.at) : "";
  const title = !tx ? "Transaction" : `${did(tx)} ${coin ?? (tx.kind === "other" ? (to?.name ?? "a program") : "SOL")}`;
  const lead = gone ?? (!tx ? "One transaction on Solana." : tx.status === "failed" ? `It failed${when && ` ${when}`}, and nothing moved.` : tx.usd ? `Worth ${dollars(tx.usd)}, ${when || "on Solana"}.` : `It went through${when && ` ${when}`}.`);
  const mask = tx && describeTradeOrigin(tx.origin, tx.masked, tx.maskKind);
  const accounts = useMemo(() => (tx?.instructions.length ? everyone(tx) : []), [tx]);
  const first = useFirst(accounts);
  const large = tx && figures(tx, coin, accounts.length);
  const stands = (label: string) => large?.some(([, said]) => said === label);

  return (
    <main className="wrap pt-6 sm:pt-7">
      <div className="relative">
        <Panorama title={title} lead={lead} show={flight} high="lg:min-h-[560px]" pace={30}>
          <ExplorerSearch />
        </Panorama>
        {spots.map((spot, i) => {
          const end = pair[i];
          return end && <Tower key={i} spot={spot} href={end.href} word={i ? "To" : "From"} name={end.name}>{end.mint && <Face mint={end.mint} className="size-full" />}</Tower>;
        })}
      </div>

      {!gone && <Strip items={large ?? ["Worth", "SOL", "Coins", "Price"].map((label) => ["…", label])} />}
      {tx && <Mask real={tx.origin} decoy={tx.masked} maskKind={tx.maskKind} />}
      <Facts
        two
        items={[
          ["Signature", <Hash key="s" value={sig} />, true],
          ["Block", tx?.slot && <Link href={`/explorer/block/${tx.slot}`} prefetch={false} className="transition-colors hover:text-accent">{count(tx.slot)}</Link>],
          ["Time", tx?.at && new Date(tx.at).toLocaleString("en-US", TIME)],
          ["Signed by", tx?.signer && <Hash brief value={tx.signer} href={`/explorer/address/${tx.signer}`} />],
          ["Funded by", tx?.funder && tx.funder !== tx.signer && <Hash brief value={tx.funder} href={`/explorer/address/${tx.funder}`} note={tx.funderLabel} />],
          ["Made with", mask && !mask.isMasked && <span className="inline-flex items-center gap-2"><Glyph code={mask.real.code} /> {mask.real.name}</span>],
          ["Program", program && <Hash brief value={program} href={`/explorer/address/${program}`} />],
          ["Fee", tx?.fee && !stands("Fee in SOL") && `${sol(tx.fee / 1e9)} SOL`],
          ["Compute units", tx?.units && !stands("Compute units") && count(tx.units)],
          ["Checked by", tx?.execVerified && !tx.archived && tx.source !== "rpc" && "Our own SVM, which ran it"],
          ["Read from", tx?.archived && "Our own database, filled from Solana's public block archive, its signature checked by us"],
          ["Error", tx?.err && <span className="break-all font-mono text-[14px] text-down">{tx.err}</span>, true],
        ]}
      />
      {tx && tx.instructions.length > 0 && <Instructions all={tx.instructions} kind={tx.kind} mint={tx.mint} err={tx.err} after={<ButtonLink look="quiet" href={`/trace/${sig}`}>Run it again</ButtonLink>} />}
      {tx && tx.solChanges.length + tx.tokenChanges.length > 0 && <Changes all={[...tx.solChanges, ...tx.tokenChanges]} names={tx.mint && coin ? { [tx.mint]: coin } : {}} />}
      {accounts.length > 0 && (
        <section className="card mt-4 px-5 pb-1.5 pt-4">
          <h2 className="font-display text-[20px] leading-[1.13]">Accounts</h2>
          <ul className="mt-2 grid gap-x-10 text-[15px] lg:grid-cols-2">
            {first.shown.map(({ address, signs, program: name }) => (
              <li key={address} className="-mb-px flex min-h-[42px] items-center justify-between gap-x-4 border-b border-white/[0.08] py-1">
                <Hash brief value={address} href={`/explorer/address/${address}`} />
                {(signs || name) && <span className="shrink-0 text-[14px] text-white/55">{signs ? "Signer" : name}</span>}
              </li>
            ))}
          </ul>
          {first.left > 0 && <More {...first} className="my-2.5" />}
        </section>
      )}
      {tx && tx.logs.length > 0 && (
        <section className="card mt-4 px-5 pb-5 pt-4">
          <h2 className="font-display text-[20px] leading-[1.13]">Logs</h2>
          <pre className="mt-3 max-h-[480px] overflow-auto whitespace-pre-wrap break-all font-mono text-[14px] leading-[1.6] text-white/75">{tx.logs.join("\n")}</pre>
        </section>
      )}
    </main>
  );
}

/** What is known of its size, up to four numbers: what it moved comes first, then what it took. */
function figures(tx: ExplorerTxDetailData, coin: string | null, accounts: number): [string, string][] {
  const trade = tx.kind === "buy" || tx.kind === "sell";
  const all: [string | null, string][] = [
    [tx.usd ? dollars(tx.usd) : null, "Worth"],
    [tx.sol && (trade || (!coin && tx.kind !== "other")) ? sol(tx.sol) : null, tx.kind === "buy" ? "SOL paid" : tx.kind === "sell" ? "SOL received" : "SOL sent"],
    [coin && tx.tokens ? amount(tx.tokens) : null, coin ?? ""],
    [trade && tx.priceUsd ? price(tx.priceUsd) : null, "Price"],
    [tx.fee ? sol(tx.fee / 1e9) : null, "Fee in SOL"],
    [tx.units ? count(tx.units) : null, "Compute units"],
    [tx.instructions.length ? count(tx.instructions.length) : null, "Instructions"],
    [accounts ? count(accounts) : null, "Accounts"],
  ];
  return all.filter((one): one is [string, string] => one[0] !== null).slice(0, 4);
}
