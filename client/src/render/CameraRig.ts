import { PerspectiveCamera, Vector3 } from 'three'
import { CONFIG } from '@night-slide/shared'
import type { VehicleState } from '@night-slide/shared'
import type { Wall } from '../world/TrackData'
import type { FeelHooks } from '../input/controls'
import { arc } from './motion'

export type ViewMode = 'chase' | 'high' | 'hood' | 'menu' | 'garage' | 'results'

/** Ray against the same finite vertical panels used by the road and obstacle meshes. */
export function rayFraction(origin: Readonly<Vector3>, end: Readonly<Vector3>, walls: readonly Wall[]) {
  const x = end.x - origin.x, z = end.z - origin.z
  const length = Math.max(.001, origin.distanceTo(end))
  let nearest = 1
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]!
    const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z
    const det = x * dz - z * dx
    if (Math.abs(det) < 1e-9) continue
    const ox = w.a.x - origin.x, oz = w.a.z - origin.z
    const t = (ox * dz - oz * dx) / det
    if (t <= 0 || t > nearest) continue
    const u = (ox * z - oz * x) / det
    if (u < 0 || u > 1) continue
    const y = origin.y + t * (end.y - origin.y) - w.a.y - u * (w.b.y - w.a.y)
    if (y >= -.2 && y <= w.height + .2) nearest = Math.max(0, t - .27 / length)
  }
  return nearest
}

export class CameraRig implements FeelHooks {
  readonly camera = new PerspectiveCamera(65, 1, .07, 3200)
  private readonly origin = new Vector3()
  private readonly arm = new Vector3()
  private readonly desired = new Vector3()
  private readonly target = new Vector3()
  private yaw = 0
  private slip = 0
  private boost = 0
  private shake = 0
  private remaining = 0
  private snapNext = true
  private angle = 0
  private distance = 10
  private elevation = .23
  private width = 1
  private height = 1
  reduced = false
  mode: ViewMode = 'menu'

  snap() {
    this.snapNext = true
    this.remaining = this.boost = this.slip = 0
  }

  setMode(mode: ViewMode) {
    this.mode = mode
    this.angle = mode === 'garage' ? -1.02 : mode === 'results' ? .85 : 0
    this.distance = mode === 'garage' ? 6.05 : mode === 'results' ? 7 : 10
    this.elevation = mode === 'garage' ? .18 : .23
    this.snap()
    this.resize(this.width, this.height)
  }

  resize(w: number, h: number) {
    this.width = w
    this.height = h
    const driving = this.mode === 'chase' || this.mode === 'high'
    let offset = .14
    if (driving && w < h) offset = Math.max(-.04, Math.min(.09, .31 - 234 / h))
    else if (driving && h < 680) offset = .07
    if (this.mode === 'garage') offset = this.height < 670 ? -.07 : -.04
    if (this.mode === 'hood') offset = .04
    this.camera.setViewOffset(w, h, 0, -h * offset, w, h)
  }

  orbit(dx: number, dy: number) {
    this.angle -= dx * .004
    this.elevation = Math.max(.09, Math.min(.75, this.elevation + dy * .003))
    return this.angle
  }

  zoom(factor: number) { this.distance = Math.max(3.6, Math.min(38, this.distance * factor)) }
  fovBoost(amount: number) { this.boost = Math.min(1, Math.max(0, amount)) }

  cameraImpulse(strength: number) {
    this.shake = Math.max(this.shake * this.remaining / CONFIG.shakeSeconds, Math.min(1, Math.max(0, strength)))
    this.remaining = CONFIG.shakeSeconds
  }

  update(s: Readonly<VehicleState>, walls: readonly Wall[], dt: number, pitch: number) {
    const { camera, origin, target, desired, arm, mode } = this
    const c = Math.cos(s.psi), sin = Math.sin(s.psi)
    const speed = Math.hypot(s.vx, s.vy)
    origin.set(s.x, s.y + .76, s.z)
    target.copy(origin)
    const blend = this.snapNext ? 1 : 1 - Math.exp(-CONFIG.kPos * dt)
    let fov: number = CONFIG.minFov
    if (mode === 'chase' || mode === 'high') {
      if (speed < CONFIG.velocityThreshold) this.slip = 0
      else {
        this.slip += arc(Math.atan2(s.vy, s.vx) - this.slip)
        if (s.vx > 0) this.slip = arc(this.slip)
      }
      const aim = s.psi + .5 * this.slip
      this.yaw += arc(aim - this.yaw) * (this.snapNext ? 1 : 1 - Math.exp(-CONFIG.kYaw * dt))
      const range = mode === 'high' ? 12 : CONFIG.chaseDistance
      const height = mode === 'high' ? 8 : CONFIG.chaseHeight
      desired.set(-range * Math.cos(this.yaw), height - .76 - range * Math.tan(pitch), range * Math.sin(this.yaw))
      arm.lerp(desired, blend)
      // Filter the boom relative to the interpolated car so speed does not stretch the chase distance.
      if (arm.lengthSq() < 4) arm.copy(desired)
      camera.position.copy(origin).add(arm)
      target.y += .18
    } else if (mode === 'hood') {
      camera.position.set(s.x + c * 1.08, s.y + 1.24 + pitch, s.z - sin * 1.08)
      target.set(s.x + c * 14, s.y + .43 + 14 * Math.tan(pitch), s.z - sin * 14)
    } else {
      if (mode === 'results' && !this.reduced) this.angle += dt * .34
      const angle = s.psi - this.angle
      const d = this.distance * Math.max(1, (mode === 'garage' ? 1.04 : .53) * this.height / this.width)
      const radius = d * Math.cos(this.elevation)
      camera.position.set(s.x - radius * Math.cos(angle), origin.y + d * Math.sin(this.elevation),
        s.z + radius * Math.sin(angle))
      fov = mode === 'garage' ? 46 : 58
    }
    const driving = mode === 'hood' || mode === 'chase' || mode === 'high'
    if (driving && !this.reduced) fov += this.boost * (CONFIG.maxFov - CONFIG.minFov)
    if (this.remaining > 0 && !this.reduced) {
      const t = this.remaining
      const amount = CONFIG.maxShake * this.shake * t / CONFIG.shakeSeconds * .707
      camera.position.x += Math.sin(t * 133) * amount
      camera.position.y += Math.cos(t * 109) * amount
    }
    this.remaining = Math.max(0, this.remaining - dt)
    const fraction = rayFraction(origin, camera.position, walls)
    camera.position.lerp(origin, 1 - fraction)
    camera.lookAt(target)
    const next = camera.fov + (fov - camera.fov) * blend
    if (next !== camera.fov) {
      camera.fov = next
      camera.updateProjectionMatrix()
    }
    this.snapNext = false
  }
}
