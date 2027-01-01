import { type NextFetchEvent, type NextRequest, NextResponse } from "next/server";
import { isScreener, mainOf } from "@/lib/hosts";
import { isTooMuch } from "@/lib/pace";

// A shared link shows only a picture: preview bots receive the card of a coin, the count of /replay, the podium of /hackathon, or `public/og.jpg` for every other page, and
// nothing else (no title, no description, no site_name) so social cards render a clean full-bleed image.
const PREVIEW_BOTS =
  /TelegramBot|Twitterbot|Discordbot|facebookexternalhit|Facebot|Slackbot|WhatsApp|LinkedInBot|SkypeUriPreview|Pinterest|redditbot|Embedly|Iframely|vkShare|Mastodon|Bluesky/i;

/** The bot of X itself. Telegram's says that it is like this one, with a capital B. */
const X_BOT = /^Twitterbot\b/;

/** Changes whenever `public/og.jpg` does, so apps that cached an older preview fetch the new image. */
const PICTURE = "/og.jpg?v=9";
/** Pages with a picture of their own in `public`. */
const OF_A_PAGE: Record<string, string> = { "/hackathon": "/hackathon.jpg?v=1" };
/** A coin's address. */
const COIN = /^\/[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** Apps keep a picture for as long as they like, so the card of a coin gets a new address every ten minutes. */
const CARD_MS = 600_000;
/** So long a bot may wait for its answer while the card is drawn, and so often in a minute. */
const [HEAD_START_MS, HEAD_STARTS] = [1_000, 60];
const WIDTH = 1200;
const HEIGHT = 630;

/** The coin of a page, with the slash before it, or null. Right behind the first slash it stands only at the screener's own address. */
function coinOf(path: string, host: string): string | null {
  const coin = path.startsWith("/screener/") ? path.slice("/screener".length) : isScreener(host) ? path : "";
  return COIN.test(coin) ? coin : null;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function previewOriginFor(request: NextRequest): string {
  const host = request.headers.get("host") ?? "";
  if (isScreener(host)) return mainOf(host);
  if (host && !host.includes("localhost") && !host.startsWith("127.0.0.1")) {
    return mainOf(host);
  }
  return request.nextUrl.origin;
}

export async function proxy(request: NextRequest, event?: Pick<NextFetchEvent, "waitUntil">) {
  const agent = request.headers.get("user-agent") ?? "";
  if (!PREVIEW_BOTS.test(agent)) return lead(request);

  const { pathname } = request.nextUrl;
  const coin = coinOf(pathname, request.headers.get("host") ?? "");
  const card = coin ? `/screener${coin}/card.jpg` : pathname === "/replay" ? "/replay/card.jpg" : null;
  const picture = `${previewOriginFor(request)}${card ? `${card}?${Math.floor(Date.now() / CARD_MS)}` : (OF_A_PAGE[pathname] ?? PICTURE)}`;
  // A moment later the bot comes for the card, so it is drawn right now: what belongs on it can take a while the first time.
  if (card && !isTooMuch(request, "head-start", HEAD_STARTS)) {
    const drawn = fetch(picture, { signal: AbortSignal.timeout(HEAD_START_MS) })
      .then((answer) => answer.arrayBuffer())
      .catch(() => undefined);
    // X asks while somebody still writes the post. For a page that answers at once its bot comes for the picture within a second. This one waited
    // for the drawing, and on 31 December the bot came a minute later.
    if (X_BOT.test(agent)) event?.waitUntil(drawn);
    else await drawn;
  }

  const meta = (property: string, content: string | number) =>
    `<meta property="${property}" content="${escapeAttr(String(content))}">`;
  const named = (name: string, content: string) =>
    `<meta name="${name}" content="${escapeAttr(content)}">`;
  const tags =
    meta("og:image", picture) +
    meta("og:image:type", "image/jpeg") +
    meta("og:image:width", WIDTH) +
    meta("og:image:height", HEIGHT) +
    named("twitter:card", "summary_large_image") +
    named("twitter:image", picture);
  const html = `<!doctype html><html><head>${tags}</head><body></body></html>`;
  return new NextResponse(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      vary: "user-agent",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

/** The screener's own address shows the screener, with a coin right behind the slash. All else is at the main one. */
function lead(request: NextRequest): NextResponse {
  const host = request.headers.get("host") ?? "";
  if (!isScreener(host)) return NextResponse.next();
  const url = request.nextUrl.clone();
  const { pathname: path } = url;
  if (path === "/" || COIN.test(path)) {
    url.pathname = path === "/" ? "/screener" : `/screener${path}`;
    return NextResponse.rewrite(url);
  }
  if (path === "/screener" || path.startsWith("/screener/")) {
    url.pathname = path.slice("/screener".length) || "/";
    return NextResponse.redirect(url);
  }
  // At home Next takes both addresses for the same one, and would lead in a circle.
  return host.includes("localhost") ? NextResponse.next() : NextResponse.redirect(new URL(`${path}${url.search}`, mainOf(host)));
}

export const config = {
  // Pages only: files, the feed and framework assets pass through untouched.
  matcher: ["/((?!_next/|api/|.*\\..*).*)"],
};
