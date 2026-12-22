import { createBandGeometry, getMachineRotation } from '@/app/components/auth/glass-machine/geometry'

describe('Glass machine', () => {
  it('produces a closed band with unit surface normals and valid triangle indices', () => {
    const segments = 32
    const sides = 16
    const { vertices, indices } = createBandGeometry(segments, sides)
    const count = (segments + 1) * (sides + 1)
    expect(vertices).toHaveLength(count * 6)
    expect(indices).toHaveLength(segments * sides * 6)
    expect(indices.every(index => index < count)).toBe(true)
    for (let i = 0; i < vertices.length; i += 6) {
      expect(Math.hypot(...vertices.slice(i + 3, i + 6))).toBeCloseTo(1, 5)
    }
    const ring = (sides + 1) * 6
    for (let i = 0; i < ring; i++) {
      expect(vertices[i]).toBeCloseTo(vertices[segments * ring + i], 5)
    }
  })

  it('turns in depth without stretching the three linked bands', () => {
    const start = getMachineRotation(-.38, .62, 0)
    const next = getMachineRotation(-.38, .62, 3)
    expect(next[2]).not.toBeCloseTo(start[2])
    for (const matrix of [start, next]) {
      for (let i = 0; i < 9; i += 3) {
        expect(Math.hypot(...matrix.slice(i, i + 3))).toBeCloseTo(1, 5)
      }
    }
  })
})