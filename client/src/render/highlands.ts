import { createPrng } from '@night-slide/shared'
import type { Point, Section } from '../world/TrackData'
import type { GeometryBatch } from './geometry'

/** Outside the continuous rails, carve a pass into a faceted mountain range. */
export function highlands(batch: GeometryBatch, sections: readonly Section[]) {
  const rand = createPrng(0x301b)
  const xs = sections.map(s => s.x), zs = sections.map(s => s.z)
  const minX = Math.min(...xs) - 320, maxX = Math.max(...xs) + 320
  const minZ = Math.min(...zs) - 320, maxZ = Math.max(...zs) + 320
  const cell = 12

  function vertex(x: number, z: number): Point {
    let squared = Infinity, floor = 0, width = 0
    for (const s of sections) {
      const d = (x - s.x) ** 2 + (z - s.z) ** 2
      if (d >= squared) continue
      squared = d
      floor = s.y
      width = s.width
    }
    // Leave room for a full terrain triangle under the narrowest bends.
    const distance = Math.sqrt(squared) - width / 2
    const base = floor - 5
    if (distance <= cell * 1.5) return { x, y: base, z }
    const crest = Math.min(1, (distance - cell * 1.5) / 85)
    const waves = Math.sin(.035 * x + .012 * z) + .66 * Math.cos(.042 * z - .02 * x)
    const ridge = 19 + 13 * waves + 6 * rand()
    const rise = Math.max(0, distance - 70) * (.25 + .11 * waves)
    const y = base + crest * ridge + rise
    return { x, y, z }
  }

  function rock(a: Point, b: Point, c: Point) {
    const level = (a.y + b.y + c.y) / 3
    const grade = (b.y - a.y) * Math.sign(b.x - a.x)
    const tint = level > 105 ? 0xb9a4d1 : level > 65 ? 0x705482 : 0x48365d
    batch.triangle(a, b, c, tint, .6 + .32 * Math.tanh(grade * .35) + .1 * rand())
  }

  let previous: Point[] = []
  for (let z = minZ; z <= maxZ; z += cell) {
    const row: Point[] = []
    for (let x = minX; x <= maxX; x += cell) {
      const point = vertex(x, z)
      const i = row.length
      if (i && previous.length) {
        rock(previous[i - 1]!, previous[i]!, row[i - 1]!)
        rock(point, row[i - 1]!, previous[i]!)
      }
      row.push(point)
    }
    previous = row
  }
}
