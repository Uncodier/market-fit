// Adapted from the Makinari commercial site’s Impossible Machine.
type Vector3 = readonly [number, number, number]

interface BandGeometry {
  /** Interleaved local position and smooth normal. */
  vertices: Float32Array
  indices: Uint16Array
}

const TAU = Math.PI * 2

/** Fixed perpendicular planes with cyclic over/under crossings, not nested rings. */
export function getBandPose(band: number): Vector3 {
  if (band === 0) return [Math.PI / 2, 0, 0]
  if (band === 1) return [0, Math.PI / 2, 0]
  return [0, 0, Math.PI / 2]
}

/** Rounded rectangular section, not a faceted torus. */
export function createBandGeometry(segments = 144, sides = 40): BandGeometry {
  if (segments < 8 || sides < 8 || (segments + 1) * (sides + 1) > 65535) throw new Error('Invalid band resolution')
  const vertices = new Float32Array((segments + 1) * (sides + 1) * 6)
  const indices = new Uint16Array(segments * sides * 6)
  const point = (angle: number, edge: number): Vector3 => {
    const rounded = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), .48)
    // Each oval passes outside one neighbour and inside the other. The .48
    // radial separation at crossings keeps the solid bands from intersecting.
    const radius = 1 + .24 * Math.cos(angle * 2) + .106 * rounded(Math.cos(edge))
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, .20 * rounded(Math.sin(edge))]
  }
  let offset = 0
  for (let segment = 0; segment <= segments; segment++) {
    for (let side = 0; side <= sides; side++) {
      const angle = segment / segments * TAU, edge = side / sides * TAU
      const p = point(angle, edge)
      const a = point(angle + .0001, edge), b = point(angle - .0001, edge)
      const c = point(angle, edge + .0001), d = point(angle, edge - .0001)
      const u = a.map((v, i) => v - b[i]), v = c.map((v, i) => v - d[i])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const length = Math.hypot(...n)
      vertices.set([...p, ...n.map(value => value / length)], offset)
      offset += 6
    }
  }
  offset = 0
  for (let segment = 0; segment < segments; segment++) {
    for (let side = 0; side < sides; side++) {
      const a = segment * (sides + 1) + side, b = a + sides + 1
      indices.set([a, b, b + 1, a, b + 1, a + 1], offset)
      offset += 6
    }
  }
  return { vertices, indices }
}

/** Column-major XYZ Euler matrix, shared by normals and positions on the GPU. */
export function rotationMatrix([x, y, z]: Vector3): Float32Array {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z)
  return new Float32Array([
    cy * cz, cx * sz + sx * sy * cz, sx * sz - cx * sy * cz,
    -cy * sz, cx * cz - sx * sy * sz, sx * cz + cx * sy * sz,
    sy, -sx * cy, cx * cy,
  ])
}

/** Apply shared Y and Z turns after the initial tilt, keeping all bands linked. */
export function getMachineRotation(pitch: number, yaw: number, time: number): Float32Array {
  const matrix = rotationMatrix([pitch, yaw, -.14])
  const angle = time * .18, cosine = Math.cos(angle), sine = Math.sin(angle)
  const roll = time * .09, rollCosine = Math.cos(roll), rollSine = Math.sin(roll)
  for (let column = 0; column < 3; column++) {
    const offset = column * 3, x = matrix[offset], y = matrix[offset + 1], z = matrix[offset + 2]
    const turnedX = cosine * x + sine * z
    matrix[offset] = rollCosine * turnedX - rollSine * y
    matrix[offset + 1] = rollSine * turnedX + rollCosine * y
    matrix[offset + 2] = -sine * x + cosine * z
  }
  return matrix
}