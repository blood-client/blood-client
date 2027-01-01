import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  allIpsPublic,
  BoundedImageLruCache,
  COIN_IMAGE_CACHE_CONTROL,
  COIN_IMAGE_MAX_BYTES,
  deriveMetaplexMetadataPda,
  extractMetadataImageUrl,
  METAPLEX_METADATA_PROGRAM_ID,
  pictureType,
  readBoundedBytes,
  validateCoinImageUrl,
} from "../src/lib/coin-image.ts";
import {
  mergeTxDetail,
  parseRpcTx,
  parseStateAddressSignatures,
  parseStateBlockDetail,
  parseStateTxDetail,
  parseSvmTx,
} from "../src/lib/explorer-read.ts";
import { extractStreamEvents, parseChannels } from "../src/lib/stream-read.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, "..");

// Exact audit tx from 09a6eca (slot 487726820)
const AUDIT_TX_SIG =
  "3YUNtZ1kgK5ytw7GtWpXKpotZBjxVq4Lt37zdzfsQ6766M4zy75R4ieGJgVRyfCaTb4L2DhGAoKFWNrtamgJmem9";
const AUDIT_SLOT = 487_726_820;
const WALLET_A = "PLaT9j1G4fh8iKeeevYCtmSy6yt1ZTdRCmDgjd9QAeE";
const MINT_A = "SNKYX2Lf3g146FMDXri48Cqi9cWi3SStbno74Ndpump";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";

function readWebFile(relPath: string): string {
  return readFileSync(resolve(WEB_ROOT, relPath), "utf8");
}

function stripCommentsPreserveStrings(source: string): string {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < len && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = source[i];
        out += c;
        if (c === "\\" && i + 1 < len) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Item 2d: Third-State "unknown" (NEVER call unverified/missing txs ok: true!)
// ---------------------------------------------------------------------------

test("Item 2d regression (audit tx 3YUNtZ1... slot 487726820): parseStateTxDetail never marks execVerified:false or meta:null as ok:true", () => {
  // Case A: explicit execVerified: false with err: null
  const unverifiedFlag = parseStateTxDetail(AUDIT_TX_SIG, {
    found: true,
    slot: AUDIT_SLOT,
    blockTime: 1_750_000_000,
    fee: 5_000,
    err: null,
    execVerified: false,
    meta: null,
    signers: [WALLET_A],
    programs: [SYSTEM_PROGRAM],
  });
  assert.ok(unverifiedFlag);
  assert.equal(unverifiedFlag.ok, null, "Unverified state tx must NEVER be ok: true");
  assert.equal((unverifiedFlag as unknown as { status?: string }).status, "unknown");
  assert.equal((unverifiedFlag as unknown as { execVerified?: boolean }).execVerified, false);

  // Case B: omitted execVerified (raw non-executing block indexer row)
  const omittedFlag = parseStateTxDetail(AUDIT_TX_SIG, {
    found: true,
    slot: AUDIT_SLOT,
    blockTime: 1_750_000_000,
    fee: 5_000,
    err: null,
    signers: [WALLET_A],
    programs: [SYSTEM_PROGRAM],
  });
  assert.ok(omittedFlag);
  assert.equal(omittedFlag.ok, null, "State tx without execVerified: true must NEVER be ok: true");
  assert.equal((omittedFlag as unknown as { status?: string }).status, "unknown");

  // Case C: execVerified: true with err: null -> verified ok
  const verifiedOk = parseStateTxDetail(AUDIT_TX_SIG, {
    found: true,
    slot: AUDIT_SLOT,
    blockTime: 1_750_000_000,
    fee: 5_000,
    err: null,
    execVerified: true,
    signers: [WALLET_A],
    programs: [SYSTEM_PROGRAM],
  });
  assert.ok(verifiedOk);
  assert.equal(verifiedOk.ok, true);
  assert.equal((verifiedOk as unknown as { status?: string }).status, "ok");

  // Case D: execVerified: true with non-null err -> verified failed
  const verifiedFail = parseStateTxDetail(AUDIT_TX_SIG, {
    found: true,
    slot: AUDIT_SLOT,
    blockTime: 1_750_000_000,
    fee: 5_000,
    err: { InstructionError: [0, { Custom: 1 }] },
    execVerified: true,
    signers: [WALLET_A],
    programs: [SYSTEM_PROGRAM],
  });
  assert.ok(verifiedFail);
  assert.equal(verifiedFail.ok, false);
  assert.equal((verifiedFail as unknown as { status?: string }).status, "failed");

  // Case E: mergeTxDetail preserves unknown when only unverified stateTx is present
  const merged = mergeTxDetail(null, unverifiedFlag);
  assert.ok(merged);
  assert.equal(merged.ok, null);
  assert.equal((merged as unknown as { status?: string }).status, "unknown");
});

test("a result out of the block archive is never said to be from our own run", () => {
  const said = { found: true, slot: AUDIT_SLOT, blockTime: 1_750_000_000, fee: 5_000, err: null, execVerified: true, signers: [WALLET_A], programs: [SYSTEM_PROGRAM] };
  const archived = parseStateTxDetail(AUDIT_TX_SIG, { ...said, source: "archive" });
  const ours = parseStateTxDetail(AUDIT_TX_SIG, said);
  const rpc = parseRpcTx(AUDIT_TX_SIG, { slot: AUDIT_SLOT, blockTime: 1_750_000_000, meta: { err: null, fee: 5_000 }, transaction: { message: { accountKeys: [WALLET_A] } } });
  const engine = parseSvmTx({ sig: AUDIT_TX_SIG, slot: AUDIT_SLOT, ok: true, status: "ok", execVerified: true, kind: "buy", units: 1 });
  assert.ok(archived && ours && rpc && engine);

  // The RPC's answer adds the details and changes nothing about who ran it.
  const page = mergeTxDetail(mergeTxDetail(null, archived), rpc);
  assert.equal(page?.ok, true);
  assert.equal(page?.archived, true);
  assert.equal(mergeTxDetail(ours, rpc)?.archived, false);
  // What our engine ran as well is its own.
  assert.equal(mergeTxDetail(mergeTxDetail(engine, archived), rpc)?.archived, false);
});

test("Item 2d: parseStateBlockDetail, parseStateAddressSignatures, parseSvmTx, parseRpcTx never treat missing/unverified status as ok:true", () => {
  // 1. State block detail with bare signature string and unverified object entry
  const stateBlock = parseStateBlockDetail(AUDIT_SLOT, {
    found: true,
    slot: AUDIT_SLOT,
    blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N",
    parentSlot: AUDIT_SLOT - 1,
    blockTime: 1_750_000_000,
    txCount: 2,
    signatures: [
      AUDIT_TX_SIG,
      {
        signature: "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW",
        err: null,
        execVerified: false,
      },
    ],
  });
  assert.ok(stateBlock);
  assert.equal(stateBlock.txs[0].ok, null);
  assert.equal((stateBlock.txs[0] as unknown as { status?: string }).status, "unknown");
  assert.equal(stateBlock.txs[1].ok, null);
  assert.equal((stateBlock.txs[1] as unknown as { status?: string }).status, "unknown");

  // 2. State address signatures with execVerified: false / omitted
  const sigs = parseStateAddressSignatures({
    slot: AUDIT_SLOT,
    complete: false,
    signatures: [
      { signature: AUDIT_TX_SIG, slot: AUDIT_SLOT, blockTime: 1_750_000_000, err: null, execVerified: false },
      {
        signature: "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW",
        slot: AUDIT_SLOT,
        blockTime: 1_750_000_000,
        err: null,
      },
    ],
  });
  assert.ok(sigs);
  assert.equal(sigs.signatures[0].ok, null);
  assert.equal((sigs.signatures[0] as unknown as { status?: string }).status, "unknown");
  assert.equal(sigs.signatures[1].ok, null);
  assert.equal((sigs.signatures[1] as unknown as { status?: string }).status, "unknown");

  // 3. SVM tx with execVerified: false or meta: null or missing ok
  const svmUnverified = parseSvmTx({
    tx: {
      sig: AUDIT_TX_SIG,
      slot: AUDIT_SLOT,
      execVerified: false,
      meta: null,
    },
  });
  assert.ok(svmUnverified);
  assert.equal(svmUnverified.ok, null);
  assert.equal((svmUnverified as unknown as { status?: string }).status, "unknown");

  // 4. RPC tx with meta: null
  const rpcMetaNull = parseRpcTx(AUDIT_TX_SIG, {
    slot: AUDIT_SLOT,
    blockTime: 1_750_000_000,
    meta: null,
    transaction: {
      signatures: [AUDIT_TX_SIG],
      message: { accountKeys: [WALLET_A, SYSTEM_PROGRAM], instructions: [] },
    },
  });
  assert.ok(rpcMetaNull);
  assert.equal(rpcMetaNull.ok, null);
  assert.equal((rpcMetaNull as unknown as { status?: string }).status, "unknown");
});

test("Item 2d: stream-read.ts and CoinPage.tsx never treat missing/unverified status as ok:true", () => {
  const seen = new Set<string>();
  const events = extractStreamEvents(
    {
      slot: AUDIT_SLOT,
      at: 1_750_000_000,
      swaps: [
        {
          sig: AUDIT_TX_SIG,
          slot: AUDIT_SLOT,
          at: 1_750_000_000,
          execVerified: false,
          meta: null,
          kind: "buy",
          signer: WALLET_A,
          mint: MINT_A,
          symbol: "BLOOD",
          sol: 1.0,
          usd: 150,
        },
      ],
    },
    seen,
    parseChannels("swaps"),
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.ok, null);
  assert.equal(events[0].payload.status, "unknown");

  const coinPageSrc = stripCommentsPreserveStrings(readWebFile("src/components/market/CoinPage.tsx"));
  assert.equal(
    coinPageSrc.includes("payload.ok !== false && payload.ok !== 0"),
    false,
    "CoinPage.tsx must NOT treat missing/null payload.ok as true",
  );
});

// ---------------------------------------------------------------------------
// 2. Item 6: Zero Outside Services in Web Code & CSP + Local Coin Image Proxy
// ---------------------------------------------------------------------------

test("Item 6: ZERO Jupiter, GeckoTerminal, Helius, or pump.fun CDN URLs across owned web files and CSP", () => {
  const ownedNoExternalFiles = [
    "src/lib/jupiter.ts",
    "src/lib/candles.ts",
    "src/lib/token-facts.ts",
    "src/lib/tokens.ts",
    "src/lib/more.ts",
    "src/lib/rpc.ts",
    "src/lib/forensics/server.ts",
    "src/lib/market.ts",
    "src/lib/holders.ts",
    "src/lib/traders.ts",
    "src/lib/trades.ts",
    "src/components/market/chart/follow.ts",
    "src/components/market/pool.ts",
    "src/app/api/coin/route.ts",
    "src/app/api/tokens/search/route.ts",
    "src/app/api/tx/[signature]/route.ts",
    "src/app/api/maker/[wallet]/route.ts",
    "src/components/Picture.tsx",
    "src/lib/picture.ts",
    "src/components/market/Head.tsx",
    "src/components/screener/parts.tsx",
  ] as const;

  const forbiddenUrls = [
    "datapi.jup.ag",
    "lite-api.jup.ag",
    "quote-api.jup.ag",
    "api.jup.ag",
    "static.datapi.jup.ag",
    "api.geckoterminal.com",
    "helius-rpc.com",
    "HELIUS_API_KEY",
    "images.pump.fun",
  ] as const;

  for (const rel of ownedNoExternalFiles) {
    const src = readWebFile(rel);
    for (const needle of forbiddenUrls) {
      assert.equal(
        src.includes(needle),
        false,
        `${rel} must NOT reference forbidden outside service "${needle}"`,
      );
    }
  }

  // rpc.ts must point strictly to our own Blood RPC and contain zero public fallback RPCs
  const rpcSrc = readWebFile("src/lib/rpc.ts");
  assert.equal(rpcSrc.includes("api.mainnet-beta.solana.com"), false, "rpc.ts must not reference api.mainnet-beta.solana.com");
  assert.equal(rpcSrc.includes("solana-rpc.publicnode.com"), false, "rpc.ts must not reference solana-rpc.publicnode.com");
  assert.ok(rpcSrc.includes("rpc.bloodclient.app"), "rpc.ts must default to https://rpc.bloodclient.app");

  // next.config.ts CSP connect-src must strip Helius, Jupiter, GeckoTerminal, and pump.fun CDN
  const nextConfigSrc = readWebFile("next.config.ts");
  for (const forbidden of [
    "helius-rpc.com",
    "lite-api.jup.ag",
    "quote-api.jup.ag",
    "api.jup.ag",
    "api.geckoterminal.com",
    "images.pump.fun",
  ]) {
    assert.equal(
      nextConfigSrc.includes(forbidden),
      false,
      `next.config.ts CSP must NOT include "${forbidden}"`,
    );
  }

  // Local coin image proxy route must exist, and it is the only way to a coin's picture (test/pictures.test.ts has the rest)
  assert.equal(
    existsSync(resolve(WEB_ROOT, "src/app/api/coin-image/[mint]/route.ts")),
    true,
    "web/src/app/api/coin-image/[mint]/route.ts must exist",
  );
  assert.ok(
    readWebFile("src/lib/picture.ts").includes("/api/coin-image/"),
    "pictureOf must serve coin images via /api/coin-image/",
  );

  // Scene.tsx must delete "External fallback only for unexecuted replay."
  const sceneSrc = readWebFile("src/components/Scene.tsx");
  assert.equal(
    sceneSrc.includes("External fallback only for unexecuted replay"),
    false,
    'Scene.tsx must not claim "External fallback only for unexecuted replay"',
  );

  // /api/tx/[signature]/route.ts must return honest status: "unknown" for unverified txs and never call Helius
  const txRouteSrc = readWebFile("src/app/api/tx/[signature]/route.ts");
  assert.equal(txRouteSrc.includes("crossCheckVerifiedRpc"), false, "/api/tx/[signature] must not cross-check external RPC");
  assert.ok(txRouteSrc.includes('"unknown"'), '/api/tx/[signature] must return honest status: "unknown" when unverified');
});

// ---------------------------------------------------------------------------
// 3. Rule 4: Zero "not live" / "sample" / "devnet" / "test" Status Words in UI
// ---------------------------------------------------------------------------

test("Rule 4: owned UI components contain zero forbidden status words (not live, sample, devnet, speed test) and hide empty placeholder boxes", () => {
  const uiChecks: ReadonlyArray<readonly [file: string, forbidden: RegExp, reason: string]> = [
    ["src/components/alpenglow/AlpenglowClient.tsx", /\bsamples?\b/i, "AlpenglowClient must not display 'sample(s)' in UI"],
    ["src/components/alpenglow/AlpenglowClient.tsx", /\bTests PS-P\b/, "AlpenglowClient must not display 'Tests' in UI"],
    ["src/components/alpenglow/AlpenglowClient.tsx", /No live Shadow-Rotor slot/, "AlpenglowClient must hide empty Rotor panel instead of placeholder box"],
    ["src/components/physics/PhysicsClient.tsx", /\(\{hist\.length\} samples\)/, "PhysicsClient must not display 'samples' in UI"],
    ["src/components/rpc/RpcWorkbench.tsx", /Awaiting sample/i, "RpcWorkbench must not display 'Awaiting sample'"],
    ["src/components/rpc/RpcWorkbench.tsx", /rpc-fallback|fallback for unexecuted/i, "RpcWorkbench must not display external fallback claims"],
    ["src/lib/road.ts", /\bNOT yet live\b/i, "road.ts must not display 'NOT yet live'"],
    ["src/components/docs/chapters/ForensicsEngine.tsx", /jupiter-fallback|Last-resort fallback/i, "ForensicsEngine docs must not document Jupiter fallback"],
    ["src/components/docs/chapters/BloodRpcApi.tsx", /Live RPC Speed Test/i, "BloodRpcApi docs must use 'Live RPC Speed Benchmark' not 'Speed Test'"],
  ];

  for (const [rel, pattern, reason] of uiChecks) {
    const src = readWebFile(rel);
    assert.doesNotMatch(src, pattern, `${rel}: ${reason}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Local Coin Image Proxy (`/api/coin-image/[mint]` + `coin-image.ts`)
// ---------------------------------------------------------------------------

test("Local Coin Image Proxy: Metaplex PDA derivation, strict SSRF blocking, kinds of pictures, 20 MB cap, and bounded LRU cache", async () => {
  // 1. Canonical Metaplex Metadata PDA derivation (USDC mint)
  assert.equal(METAPLEX_METADATA_PROGRAM_ID, "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
  const usdcPda = deriveMetaplexMetadataPda("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.equal(usdcPda, "5x38Kp4hvdomTCnCrAny4UtMUt5rQBdB6px2K1Ui45Wq");
  assert.equal(deriveMetaplexMetadataPda("not-a-mint"), null);

  // 2. Strict SSRF URL validation: https-only, no IP literals, no localhost/private, no creds/ports/traversal
  const blockedUrls = [
    "http://cdn.example.com/logo.png",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://127.0.0.1/logo.png",
    "https://10.0.0.5/logo.png",
    "https://169.254.169.254/latest/meta-data/",
    "https://192.168.1.1/logo.png",
    "https://[::1]/logo.png",
    "https://localhost/logo.png",
    "https://blood.local/logo.png",
    "https://metadata.internal/logo.png",
    "https://user:pass@cdn.example.com/logo.png",
    "https://cdn.example.com:8443/logo.png",
    "https://cdn.example.com/../secret.png",
  ];
  for (const bad of blockedUrls) {
    assert.equal(validateCoinImageUrl(bad), null, `SSRF validator must reject "${bad}"`);
  }

  assert.equal(
    validateCoinImageUrl("ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/logo.png"),
    "https://ipfs.filebase.io/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/logo.png",
  );
  assert.equal(
    validateCoinImageUrl("https://arweave.net/abcdefghijklmnopqrstuvwxyz0123456789"),
    "https://arweave.net/abcdefghijklmnopqrstuvwxyz0123456789",
  );

  // DNS public IP checks
  assert.equal(allIpsPublic(["1.1.1.1", "8.8.8.8"]), true);
  assert.equal(allIpsPublic(["1.1.1.1", "127.0.0.1"]), false);
  assert.equal(allIpsPublic(["10.0.0.1"]), false);
  assert.equal(allIpsPublic(["169.254.169.254"]), false);
  assert.equal(allIpsPublic(["::1"]), false);
  assert.equal(allIpsPublic([]), false);

  // 3. Strict image allowlist, by the bytes themselves (reject HTML/JSON, and an SVG that brings definitions of its own)
  const kind = (text: string) => pictureType(Uint8Array.from(text, (one) => one.charCodeAt(0)));
  assert.equal(kind("\x89PNG\r\n\x1a\n\0\0\0\rIHDR"), "image/png");
  assert.equal(kind("\xff\xd8\xff\xe0\0\x10JFIF"), "image/jpeg");
  assert.equal(kind("GIF89a\x01\0\x01\0"), "image/gif");
  assert.equal(kind("RIFF\x24\0\0\0WEBPVP8 "), "image/webp");
  assert.equal(kind("\0\0\0 ftypavif\0\0\0\0avifmif1"), "image/avif");
  assert.equal(kind("\0\0\0 ftypisom\0\0\x02\0isomiso2avc1mp41"), null);
  assert.equal(kind("RIFF\x24\0\0\0WAVEfmt "), null);
  assert.equal(kind('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/svg+xml");
  assert.equal(kind('<?xml version="1.0"?>\n<!-- a <b> --><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg width="1"/>'), "image/svg+xml");
  assert.equal(kind('<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>'), null);
  assert.equal(kind("<html><svg/></html>"), null);
  assert.equal(kind("<!doctype html><script>"), null);
  assert.equal(kind('{"image":1}'), null);
  assert.equal(kind(""), null);

  // 4. Hard cap enforcement
  assert.equal(COIN_IMAGE_MAX_BYTES, 20 * 1024 * 1024);
  assert.equal(COIN_IMAGE_CACHE_CONTROL, "public, max-age=86400, immutable");
  const okBytes = await readBoundedBytes(new Response(new Uint8Array([137, 80, 78, 71])), 1024);
  assert.deepEqual(Array.from(okBytes ?? []), [137, 80, 78, 71]);
  const tooLargeByStream = await readBoundedBytes(new Response(new Uint8Array(2048)), 1024);
  assert.equal(tooLargeByStream, null);
  const tooLargeByHeader = await readBoundedBytes(
    new Response(new Uint8Array([1, 2, 3]), { headers: { "content-length": String(COIN_IMAGE_MAX_BYTES + 1) } }),
  );
  assert.equal(tooLargeByHeader, null);

  // 5. Metadata JSON image extraction
  assert.equal(
    extractMetadataImageUrl({ image: "http://insecure.example.com/a.png", icon: "https://cdn.example.com/b.png" }),
    "https://cdn.example.com/b.png",
  );

  // 6. Bounded LRU byte cache (evicts oldest on entry/byte limit, refreshes recency on get)
  const cache = new BoundedImageLruCache({ maxEntries: 2, maxTotalBytes: COIN_IMAGE_MAX_BYTES, ttlMs: 10_000 });
  cache.set("mint1", new Uint8Array([1, 2, 3]), "image/png", 1_000);
  cache.set("mint2", new Uint8Array([4, 5, 6]), "image/webp", 1_001);
  // Touch mint1 so mint2 becomes least-recently-used
  assert.ok(cache.get("mint1", 1_002));
  cache.set("mint3", new Uint8Array([7, 8, 9]), "image/jpeg", 1_003);
  assert.equal(cache.size, 2);
  assert.ok(cache.get("mint1", 1_004), "Most-recently-used entry must stay cached");
  assert.equal(cache.get("mint2", 1_004), null, "Least-recently-used entry must be evicted");
  assert.ok(cache.get("mint3", 1_004));
  // TTL expiration
  assert.equal(cache.get("mint1", 20_000), null, "Expired entries must not be returned");

  // 7. Route contract check
  const routeSrc = readWebFile("src/app/api/coin-image/[mint]/route.ts");
  assert.ok(routeSrc.includes("readFromNode"));
  assert.ok(routeSrc.includes("readFromChain"));
  assert.ok(routeSrc.includes("COIN_IMAGE_CACHE_CONTROL"));
  assert.ok(routeSrc.includes("BoundedImageLruCache"));
  assert.equal(routeSrc.includes("images.pump.fun"), false);
});
