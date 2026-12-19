import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/http/is-same-origin-request";
import { cancelPosCheckout } from "@/app/pos/checkout-cancel-boundary";
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from "@/lib/http/read-limited-request-body";

// Cancellable precommit payments include the original checkout snapshot for
// server-side fingerprinting. Use the same bounded read as checkout itself.
const MAX_BODY_BYTES = 1024 * 1024;
const headers = {
  "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** Closing a payment attempt never implies consent to cancel its order. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden POS request origin." }, { status: 403, headers });
  }
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON POS request." }, { status: 415, headers });
  }
  let input: unknown;
  try {
    input = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, MAX_BODY_BYTES)));
  } catch (error) {
    return NextResponse.json({ error: "Invalid checkout cancellation request." }, {
      status: error instanceof RequestBodyTooLargeError ? 413 : 400, headers,
    });
  }
  const result = await cancelPosCheckout(input);
  return NextResponse.json(result.body, { status: result.status, headers });
}