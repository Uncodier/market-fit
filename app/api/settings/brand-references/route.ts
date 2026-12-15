import { randomUUID } from "node:crypto"
import sharp from "sharp"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import { brandObjectPath, brandSiteId, MAX_BRAND_FILE_BYTES } from "@/lib/branding/visual-references"
import { identifyCanvasUpload } from "@/lib/canvas/source-formats"
import { isSameOriginRequest } from "@/lib/http/is-same-origin-request"
import { readLimitedRequestBody, RequestBodyTooLargeError } from "@/lib/http/read-limited-request-body"
import { userCanOnSite } from "@/lib/permissions/site-access"

const headers = { "Cache-Control": "private, no-store" }
function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers })
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return failure("Origin not allowed.", 403)
  const site = brandSiteId.safeParse(request.headers.get("x-site-id"))
  if (!site.success) return failure("Invalid project.", 400)
  const mime = request.headers.get("content-type")
  if (!mime || !["image/png", "image/jpeg", "image/webp"].includes(mime)) return failure("Unsupported image type.", 415)
  const access = await requireSiteAccess(request, site.data)
  if (access.error) return access.error
  if (!await userCanOnSite(access.supabase, site.data, "update")) return failure("You cannot edit this project.", 403)

  let image: Buffer
  try {
    const bytes = await readLimitedRequestBody(request, MAX_BRAND_FILE_BYTES)
    if (identifyCanvasUpload(bytes, "").mime !== mime) return failure("The file does not match its image type.", 415)
    image = await sharp(bytes, { limitInputPixels: 24_000_000, failOn: "warning", ignoreIcc: true })
      .timeout({ seconds: 5 }).autoOrient().resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 88 }).toBuffer()
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return failure("Choose an image no larger than 4 MiB.", 413)
    return failure("Choose a readable image of at most 24 megapixels.", 422)
  }

  const filename = `${randomUUID()}.webp`
  const { error } = await access.supabase.storage.from("assets").upload(brandObjectPath(site.data, filename), image, {
    contentType: "image/webp", upsert: false,
  })
  if (error) return failure("The reference image could not be uploaded.", 502)
  return Response.json({ filename }, { status: 201, headers })
}