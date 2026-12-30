import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial,
} from 'three'
import type { DisposalBag } from '../core/Lifecycle'
import type { Point } from '../world/TrackData'

export function raised(p: Point, amount: number): Point {
  return { x: p.x, y: p.y + amount, z: p.z }
}

export function between(a: Point, b: Point, f: number): Point {
  return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z) }
}

/** Batch static, hand-shaded faces into one draw call per material. */
export class GeometryBatch {
  private readonly positions: number[] = []
  private readonly colors: number[] = []
  private readonly tint = new Color()

  triangle(a: Point, b: Point, c: Point, color: number, light = 1) {
    const { r, g, b: blue } = this.tint.setHex(color).multiplyScalar(light)
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z)
      this.colors.push(r, g, blue)
    }
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: number, light = 1) {
    this.triangle(a, b, c, color, light)
    this.triangle(a, c, d, color, light)
  }

  panel(a: Point, b: Point, height: number, color: number, light = 1) {
    this.quad(a, b, raised(b, height), raised(a, height), color, light)
  }

  box(x: number, y: number, z: number, width: number, height: number, depth: number, color: number) {
    const corner = (dx: number, dz: number) => ({
      x: x + dx * width / 2, y, z: z + dz * depth / 2,
    })
    const a = corner(-1, -1), b = corner(1, -1), c = corner(1, 1), d = corner(-1, 1)
    this.panel(a, b, height, color, 0.9)
    this.panel(b, c, height, color, 0.6)
    this.panel(c, d, height, color, 0.8)
    this.panel(d, a, height, color, 0.47)
    this.quad(raised(a, height), raised(b, height), raised(c, height), raised(d, height), color)
    this.quad(a, b, c, d, color, 0.24)
  }

  mesh(bag: DisposalBag, textured = false) {
    const geometry = bag.own(new BufferGeometry())
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    if (textured) {
      const uv: number[] = []
      for (let i = 0; i < this.positions.length; i += 3) {
        uv.push(this.positions[i]! / 12, this.positions[i + 2]! / 12)
      }
      geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    }
    const material = bag.own(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }))
    return new Mesh(geometry, material)
  }
}
