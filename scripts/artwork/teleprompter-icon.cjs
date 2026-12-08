'use strict'

// Offline asset authoring: node scripts/artwork/teleprompter-icon.cjs
const { createHash } = require('node:crypto')
const { writeFile } = require('node:fs/promises')
const path = require('node:path')
const sharp = require('sharp')
const { render } = require('./studio-render.cjs')
const { box, group, rod } = require('./studio-shapes.cjs')

const coral = '#df796d'
const frame = '#394152'
const stand = '#536073'
const glass = '#27394f'
const script = '#d1f1f5'
const matte = [1, 2, 3]

function teleprompter() {
  // A tapered hood, inset glass and angled monitor identify the practical rig.
  const hood = box([0, .51, -.13], [2.65, 1.54, .95], .14, coral, .46, .28)
  for (const [p] of hood.vertices) {
    const taper = (.345 - p[2]) / .95
    p[0] *= 1 - .22 * taper
    p[1] = .51 + (p[1] - .51) * (1 - .05 * taper)
  }

  const cue = {
    vertices: [[-.91, .62, .522], [-.91, .42, .522], [-.76, .52, .522]]
      .map(point => [point, [0, 0, 1]]),
    faces: [[0, 1, 2]],
    color: '#f4ae85',
    metal: .04,
    roughness: .48,
  }
  const head = group([
    hood,
    box([0, .51, .34], [2.72, 1.56, .24], .12, coral, .50, .24),
    box([0, .51, .45], [2.48, 1.32, .075], .036, frame, .40, .31),
    box([0, .52, .49], [2.30, 1.15, .058], .027, glass, .12, .27),
    cue,
    ...[.76, .52, .28].map((y, i) =>
      rod([-.62, y, .517], [i === 2 ? .25 : .70, y, .517], .043, script, .04, .48)),
    box([0, -.30, .24], [2.78, .22, .57], .105, coral, .43, .28),
    box([0, -.25, .41], [2.33, .10, .24], .049, frame, .38, .27),
  ], [-3, 0, 0])

  return [
    ...head,
    box([0, -.49, .03], [.39, .29, .30], .08, stand, .67, .26),
    rod([0, -.57, .03], [0, -.86, .03], .11, stand, .71, .24),
    rod([0, -.79, .03], [-.68, -1.28, -.20], .078, stand, .54, .29),
    rod([0, -.79, .03], [.68, -1.28, -.20], .078, stand, .54, .29),
    rod([0, -.79, .03], [0, -1.28, .62], .078, stand, .54, .29),
  ]
}

async function main() {
  const size = 512
  const inset = 53
  const { data, raw } = render({
    shapes: teleprompter(), background: '#010203', view: [0, .31, 1],
  }, size - 2 * inset)
  const canvas = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pixel = (y * size + x) * 3
      const inside = x >= inset && x < size - inset && y >= inset && y < size - inset
      const source = ((y - inset) * raw.width + x - inset) * 3
      if (inside && !matte.every((value, channel) => data[source + channel] === value)) {
        data.copy(canvas, pixel, source, source + 3)
        continue
      }
      // Cool cyclorama, soft wall-to-floor bounce and a diffuse contact shadow.
      const u = x / size
      const v = y / size
      const bounce = Math.exp(-(((u - .43) / .59) ** 2 + ((v - .68) / .35) ** 2))
      const floor = 1 / (1 + Math.exp(-24 * (v - .63)))
      const shadow = Math.exp(-(((u - .50) / .23) ** 2 + ((v - .83) / .038) ** 2))
      const base = [184, 197, 216]
      const glow = [22, 21, 17]
      for (let c = 0; c < 3; c++) {
        canvas[pixel + c] = Math.round(base[c] + glow[c] * bounce + 8 * floor - 23 * shadow)
      }
    }
  }

  const bytes = await sharp(canvas, { raw: { width: size, height: size, channels: 3 } })
    .resize(256, 256).webp({ quality: 95, effort: 6 }).toBuffer()
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const file = `teleprompter.${hash}.webp`
  await writeFile(path.join(__dirname, '../../public/images/modules/catalog', file), bytes)
  console.log(file)
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})