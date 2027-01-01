import { ArrowUpRight } from "@phosphor-icons/react";
import { BELL, GLYPHS, STAR, TRACKER } from "@/lib/glyphs";
import type { Project } from "@/lib/hackathon";
import { ButtonLink } from "../Button";
import { Pixels } from "../Pixels";

const SIGNS: Record<string, string> = { Terminal: GLYPHS["/screener"], Tracker: TRACKER, Alerts: BELL, Indexer: GLYPHS["/explorer"] };

/** The projects that were let through. Without one there is nothing here. */
export function Submissions({ projects }: { projects: Project[] }) {
  if (!projects.length) return null;
  return (
    <section className="wrap pt-12 sm:pt-16">
      <h2 className="font-display text-[38px] leading-[1.06] sm:text-[48px]">Submissions</h2>
      <ul className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => (
          <li key={project.entry} className="card flex min-w-0 flex-col p-4 sm:p-6">
            <Name of={project}>{project.kind}</Name>
            <p className="mb-5 mt-4 line-clamp-6 whitespace-pre-line text-[17px] leading-[1.5] text-white/85 [overflow-wrap:anywhere]">{project.about}</p>
            <Links of={project} className="mt-auto" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The sign of a project, its name, and a line under it. */
export function Name({ of: { kind, name }, children }: { of: Project; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <span className="pixel-box grid size-[76px] shrink-0 place-items-center [--edge:#951627] [--fill:#1d080d]"><Pixels art={SIGNS[kind] ?? STAR} className="w-[44px]" /></span>
      <div className="min-w-0">
        <h3 className="line-clamp-2 font-display text-[25px] leading-[1.15] [overflow-wrap:anywhere]">{name}</h3>
        <p className="mt-1.5 font-pixel text-[21px] leading-none text-[#ffb0ab]">{children}</p>
      </div>
    </div>
  );
}

const hostOf = (link: string) => new URL(link).hostname.replace(/^www\./, "");

/** Where a project is. The pages behind it are not ours, so the first one is called by its own address. */
export function Links({ of: { link, github, video }, className = "" }: { of: Project; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-2.5 ${className}`}>
      {link && <ButtonLink href={link} look="quiet" after={ArrowUpRight}><span className="max-w-[210px] truncate">{hostOf(link)}</span></ButtonLink>}
      {github && <ButtonLink href={github} look="quiet" after={ArrowUpRight}>GitHub</ButtonLink>}
      {video && <ButtonLink href={video} look="quiet" after={ArrowUpRight}>Video</ButtonLink>}
    </div>
  );
}
