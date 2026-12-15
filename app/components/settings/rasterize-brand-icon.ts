// Browsers decode both bitmap- and PNG-backed ICO frames. Send only raster pixels
// to the same server-validated upload path as regular images.
export async function rasterizeBrandIcon(file: File): Promise<Blob> {
  const src = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = src
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight || Math.max(image.naturalWidth, image.naturalHeight) > 256) throw new Error()
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext("2d")
    if (!context) throw new Error()
    context.drawImage(image, 0, 0)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(), "image/png"))
  } catch {
    throw new Error("Choose a readable ICO image or use a PNG icon instead.")
  } finally {
    URL.revokeObjectURL(src)
  }
}