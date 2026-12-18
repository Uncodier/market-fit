import { isSameOriginRequest } from "@/lib/http/is-same-origin-request";
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from "@/lib/http/read-limited-request-body";
import { submitPosSyncReport } from "@/app/pos/support-report-boundary";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

/** A cashier request must not wait behind catalog/automatic-report Server Actions. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Forbidden POS request origin." }, { status: 403, headers });
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "Expected a JSON POS request." }, { status: 415, headers });
  }
  let input: unknown;
  try {
    input = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 32_768)));
  } catch (error) {
    return Response.json({ error: "Invalid POS sync error report" }, { status: error instanceof RequestBodyTooLargeError ? 413 : 400, headers });
  }
  const { body, status } = await submitPosSyncReport(input, true);
  return Response.json(body, { status, headers });
}