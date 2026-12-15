export function downloadSettingsQr(containerId: string, filename: string, quality?: 'print') {
  const svg = document.getElementById(containerId)?.querySelector("svg")
  if (!svg) return
  const source = svg.cloneNode(true) as SVGSVGElement
  let margin = 0
  if (quality === 'print') {
    // react-qr-code uses one viewBox unit per module. Rasterize the vector
    // at integer module boundaries, with a four-module white quiet zone.
    const modules = Number(svg.getAttribute('viewBox')?.split(/\s+/)[2])
    if (!Number.isInteger(modules) || modules < 21 || modules > 177) return
    const scale = Math.ceil(1200 / modules)
    margin = 4 * scale
    source.setAttribute('width', String(modules * scale))
    source.setAttribute('height', String(modules * scale))
  }
  const blob = new Blob([new XMLSerializer().serializeToString(source)], { type: "image/svg+xml" })
  const url = URL.createObjectURL(blob)
  const image = new Image()
  image.onload = () => {
    try {
      if (quality === 'print' && !svg.isConnected) return
      const canvas = document.createElement("canvas")
      canvas.width = image.width + 2 * margin
      canvas.height = image.height + 2 * margin
      const context = canvas.getContext("2d")
      if (!context) return
      context.fillStyle = "white"
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, margin, margin)
      const link = document.createElement("a")
      link.download = filename
      link.href = canvas.toDataURL("image/png")
      link.click()
    } finally { URL.revokeObjectURL(url) }
  }
  image.onerror = () => URL.revokeObjectURL(url)
  image.src = url
}

export function selfServiceLocationUrl(locationId: string, origin = "https://www.makinari.com") {
  const base = new URL(origin)
  if (base.hostname === "app.makinari.com") base.hostname = "www.makinari.com"
  return new URL(`/shop/${encodeURIComponent(locationId)}/`, base).toString()
}