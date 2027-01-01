import { askHeld, readHolders } from "@/lib/holders-server";
import { readPage } from "@/lib/market-page";
import { DOORS, doorOf } from "@/lib/open-api";
import { isTooMuch } from "@/lib/pace";

export const dynamic = "force-dynamic";

/** Twenty questions a second. Answers that lie at the edge are not even counted. */
const MOST_REQUESTS = 1_200;

/** Anybody's page may ask, from a browser too. */
const say = (body: object, status: number, seconds = 0) =>
  Response.json(body, {
    status,
    headers: {
      "access-control-allow-origin": "*",
      "cache-control": seconds ? `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=${seconds * 5}` : "no-store",
    },
  });

/** What our engine knows about coins, with a name for every figure. The address by itself says what there is. */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const doors = Object.fromEntries(DOORS.map(([at, says]) => [`/api/v1${at}`, says]));
  if (!path.length) return say({ doors }, 200, 60);
  if (isTooMuch(request, "v1", MOST_REQUESTS)) return say({ error: "Too many requests. Ask again in a moment." }, 429);

  const door = doorOf(path.map(decoded), new URL(request.url).searchParams);
  if (!door) return say({ error: "There is nothing at this address.", doors }, 404);
  const [text, held] = await Promise.all([
    path[0] === "holders" ? readHolders(path[1], door.seconds) : readPage(door.page, door.seconds, true),
    // The engine counts the holders of a coin only if it has seen it from its first trade on. The database counts those of all.
    path[0] === "coin" ? askHeld(path[1], "limit=1").catch(() => null) : null,
  ]);
  if (text === undefined) return say({ error: "This cannot be read right now." }, 503);
  const page = text && door.tell(JSON.parse(text));
  const told = page && "holders" in page && page.holders === null ? { ...page, holders: held?.count ?? null } : page;
  return told ? say(told, 200, door.seconds) : say({ error: "We do not know this coin." }, 404, door.seconds);
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
