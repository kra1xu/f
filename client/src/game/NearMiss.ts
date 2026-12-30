import { CONFIG } from '@night-slide/shared'
import type { VehicleState } from '@night-slide/shared'
import type { TrackWorld } from '../world/TrackWorld'
import type { Point, Wall } from '../world/TrackData'
import { carBox, segmentContact } from '../world/collision'

/** Minimum distance between a finite segment and the oriented vehicle footprint. */
export function clearance(car: Readonly<VehicleState>, wall: Wall) {
  const box = carBox(car)
  if (segmentContact(box, wall)) return 0
  const c = Math.cos(car.psi), s = Math.sin(car.psi)
  const ax = (wall.a.x - car.x) * c - (wall.a.z - car.z) * s
  const az = (wall.a.x - car.x) * s + (wall.a.z - car.z) * c
  const dx = (wall.b.x - wall.a.x) * c - (wall.b.z - wall.a.z) * s
  const dz = (wall.b.x - wall.a.x) * s + (wall.b.z - wall.a.z) * c
  const length2 = dx * dx + dz * dz
  const { halfLength: l, halfWidth: w } = box
  const endpoint = (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - l), Math.max(0, Math.abs(z) - w))
  let best = Math.min(endpoint(ax, az), endpoint(ax + dx, az + dz))
  if (!length2) return best
  for (let i = 0; i < 4; i++) {
    const x = (i & 1 ? l : -l) - ax, z = (i & 2 ? w : -w) - az
    const t = Math.max(0, Math.min(1, (x * dx + z * dz) / length2))
    best = Math.min(best, Math.hypot(x - t * dx, z - t * dz))
  }
  return best
}

export class NearMiss {
  private readonly ids = new Map<Wall, number>()
  private readonly active = new Map<number, boolean>()
  private readonly next = new Map<number, number>()
  private readonly seen = new Set<number>()

  constructor(private readonly world: TrackWorld) {
    // TrackData shares endpoint objects within each rail or solid perimeter.
    const groups = new Map<Point, number>()
    for (const wall of world.data.walls) {
      const id = groups.get(wall.a) ?? groups.get(wall.b) ?? groups.size
      groups.set(wall.a, id)
      groups.set(wall.b, id)
      this.ids.set(wall, id)
    }
  }

  reset() { this.active.clear() }

  update(car: Readonly<VehicleState>, tick: number, valid: boolean, contact: boolean) {
    this.seen.clear()
    const radius = Math.hypot(CONFIG.carLength, CONFIG.carWidth) / 2 + CONFIG.nearDistance
    for (const wall of this.world.nearbyWalls(car.x, car.z, radius)) {
      const d = clearance(car, wall)
      if (d > CONFIG.nearDistance + 1e-9) continue
      const id = this.ids.get(wall)!
      this.seen.add(id)
      const eligible = this.active.get(id) ?? tick >= (this.next.get(id) ?? 0)
      this.active.set(id, eligible && valid && !contact && d > 1e-5)
    }
    let points = 0
    for (const [id, eligible] of this.active) {
      if (this.seen.has(id)) continue
      this.active.delete(id)
      if (!valid || contact || !eligible) continue
      points += CONFIG.nearPoints
      this.next.set(id, tick + Math.round(CONFIG.nearCooldown / CONFIG.FIXED_DT))
    }
    return points
  }
}
