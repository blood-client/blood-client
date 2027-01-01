// Every page of the site, for the menus and the footer.

export type Entry = [href: string, name: string];

/** Everything that runs here, open to read. */
export const OURS = "https://github.com/blood-client/blood-client";
/** Anomaly's language, which the node and the AMM are written in. */
export const BLOOD = "https://github.com/anomalyco/blood";
/** The project's account on X. As long as there is none, nothing on the site leads there. */
export const ON_X: string | null = null;

export const TRADE: Entry[] = [
  ["/", "Swap"],
  ["/screener", "Screener"],
  ["/pools", "Pools"],
  ["/launchpad", "Launchpad"],
  ["/bank", "Blood bank"],
];
export const NODE: Entry[] = [
  ["/explorer", "Explorer"],
  ["/rpc", "RPC"],
  ["/verify", "Verify"],
  ["/replay", "Replay"],
  ["/nodes", "Nodes"],
  ["/pulse", "Pulse"],
  ["/clients", "Blood count"],
  ["/reach", "Reach"],
];
export const CODE: Entry[] = [
  ["/hackathon", "Hackathon"],
  ["/roadmap", "Roadmap"],
  ["/docs", "Docs"],
  ["/source", "Source"],
  ["/record", "Signed record"],
  ["/api/live", "Live feed"],
  [OURS, "GitHub"],
  [BLOOD, "Blood language"],
];

export const leaves = (href: string) => href.startsWith("http") || href.startsWith("/api");
