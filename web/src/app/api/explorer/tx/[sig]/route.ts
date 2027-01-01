import { aboutOf } from "@/lib/about-server";
import {
  type ExplorerTxDetailData,
  mergeTxDetail,
  parseRpcTx,
  parseStateTxDetail,
  parseSvmTx,
} from "@/lib/explorer-read";
import { readMarket, readState } from "@/lib/node";
import { isTooMuch } from "@/lib/pace";
import { inTime } from "@/lib/patience";
import { refuse, rpc, shared } from "@/lib/rpc";

export const dynamic = "force-dynamic";
export const preferredRegion = ["fra1", "cdg1", "lhr1"];

const TX_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const MOST_REQUESTS = 120;
const RPC_TIMEOUT_MS = 5_000;
/** So long the page waits for the whole transaction when the most important things are known without it. */
const WHOLE_MS = 1_200;
/** So long it waits for the name of a coin that our engine did not see being traded in it, as in all from before it began. */
const NAME_MS = 700;

type TxBloodSource = "blood-svm" | "blood-state" | "mixed";

function parseJson(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function respondWithHeaders(body: ExplorerTxDetailData, seconds: number, bloodSource: TxBloodSource): Response {
  const response = shared(body, seconds);
  response.headers.set("X-Blood-Source", bloodSource);
  response.headers.set("X-Blood-Rpc-Calls", "0");
  return response;
}

/**
 * Transaction detail endpoint. Three of our own servers are asked at once: Blood SVM knows what a trade was about and how
 * it ended, Blood State has the bytes, and our RPC writes the transaction out whole, those of version 1 as well.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ sig: string }> },
) {
  if (isTooMuch(request, "explorer-tx", MOST_REQUESTS)) {
    return refuse("Too much at once. Wait a minute.", 429);
  }

  const { sig } = await params;
  if (!TX_SIG_RE.test(sig)) {
    return refuse("Invalid transaction signature.", 400);
  }

  // Null if our RPC knows that there is none, undefined if it cannot tell.
  const written = rpc<unknown>("getTransaction", sig, {
    encoding: "jsonParsed",
    maxSupportedTransactionVersion: 1,
    commitment: "confirmed",
  }).catch(() => undefined);
  const [svmText, stateText] = await Promise.all([
    readMarket(`/market/explorer/tx/${sig}`, 10),
    readState(`/state/tx/${sig}`, 10),
  ]);

  const blood = parseSvmTx(parseJson(svmText));
  const stateTx = parseStateTxDetail(sig, parseJson(stateText));
  const known = mergeTxDetail(blood, stateTx);
  const whole = await inTime(written, known ? WHOLE_MS : RPC_TIMEOUT_MS, undefined);
  const rpcTx = parseRpcTx(sig, whole);
  const detail = mergeTxDetail(known, rpcTx);

  if (!detail) {
    return whole === null
      ? refuse("There is no such transaction in our blocks.", 404)
      : refuse("This transaction cannot be read right now.", 502);
  }

  if (detail.mint && !detail.symbol) {
    const about = await inTime(aboutOf(detail.mint, { skipJson: true }).catch(() => null), NAME_MS, null);
    detail.symbol = about?.symbol || null;
    detail.name ??= about?.name || null;
  }

  const settled = rpcTx !== null && detail.status !== "unknown";
  return respondWithHeaders(detail, settled ? 60 : 10, !blood ? "blood-state" : stateTx || rpcTx ? "mixed" : "blood-svm");
}
