import { bodyAxes, CONFIG } from '@night-slide/shared'
import type { Contact, OrientedBox, VehicleState, WorldQuery } from '@night-slide/shared'
import type { Wall } from './TrackData'

export function carBox(pose: Pick<VehicleState, 'x' | 'z' | 'psi'>): OrientedBox {
  return {
    x: pose.x, z: pose.z, psi: pose.psi,
    halfLength: CONFIG.carLength / 2, halfWidth: CONFIG.carWidth / 2,
  }
}

/** Box face normals plus the segment normal form the complete separating axes. */
export function segmentContact(box: OrientedBox, wall: Wall): Contact | undefined {
  const { forward, left } = bodyAxes(box.psi)
  const dx = wall.b.x - wall.a.x, dz = wall.b.z - wall.a.z
  const length = Math.hypot(dx, dz)
  if (length < 1e-10) return
  const x = wall.a.x - box.x, z = wall.a.z - box.z
  let depth = Infinity, nx = 0, nz = 0
  let begin = 0, end = 1
  for (const axis of [forward, left, { x: -dz / length, z: dx / length }]) {
    const radius = box.halfLength * Math.abs(forward.x * axis.x + forward.z * axis.z)
      + box.halfWidth * Math.abs(left.x * axis.x + left.z * axis.z)
    const start = x * axis.x + z * axis.z
    const delta = dx * axis.x + dz * axis.z
    const plus = radius + Math.max(start, start + delta)
    const minus = radius - Math.min(start, start + delta)
    if (plus <= 1e-9 || minus <= 1e-9) return
    if (Math.min(plus, minus) < depth) {
      depth = Math.min(plus, minus)
      const sign = plus < minus ? 1 : -1
      nx = sign * axis.x
      nz = sign * axis.z
    }
    // Clip the segment against the box to locate a point on the contact patch.
    if (Math.abs(delta) > 1e-10) {
      const t0 = (-radius - start) / delta, t1 = (radius - start) / delta
      begin = Math.max(begin, Math.min(t0, t1))
      end = Math.min(end, Math.max(t0, t1))
    }
  }
  const t = (begin + end) / 2
  return { nx, nz, depth, px: wall.a.x + t * dx, pz: wall.a.z + t * dz }
}

export type ImpactHandler = (contact: Contact, impactSpeed: number) => void

export function resolveWalls(car: VehicleState, world: WorldQuery, impact?: ImpactHandler): void {
  for (let pass = 0; pass < 8; pass++) {
    // Re-query after each displacement. Adjacent segments can share a contact.
    let hit: Contact | undefined
    for (const c of world.collide(carBox(car))) {
      if (!hit || c.depth > hit.depth) hit = c
    }
    if (!hit) break
    const { nx, nz, depth } = hit
    car.x += nx * (depth + 1e-6)
    car.z += nz * (depth + 1e-6)
    const { forward, left } = bodyAxes(car.psi)
    const fx = nx * forward.x + nz * forward.z
    const fy = nx * left.x + nz * left.z
    const inward = -(fx * car.vx + fy * car.vy)
    if (inward <= 0) continue
    const keep = 1 - CONFIG.tangentialLoss
    const rebound = inward * (CONFIG.restitution + keep)
    car.vx = keep * car.vx + rebound * fx
    car.vy = keep * car.vy + rebound * fy
    impact?.(hit, inward)
  }
}
