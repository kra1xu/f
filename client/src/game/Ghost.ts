import { CONFIG, type VehicleState } from '@night-slide/shared'
import type { TrackWorld } from '../world/TrackWorld'

export const GHOST_HZ = 20
export const GHOST_MAX_TICKS = Math.round(600 / CONFIG.FIXED_DT)
export const GHOST_STEP = Math.round(1 / (CONFIG.FIXED_DT * GHOST_HZ))
export const GHOST_STRIDE = 8

export interface GhostRun {
  readonly track: string
  readonly model: number
  readonly ticks: number
  readonly samples: Int16Array
}

export interface GhostPose {
  x: number
  y: number
  z: number
  psi: number
  pitch: number
  roll: number
  steer: number
  spin: number
}

type Pose = Pick<VehicleState, 'x' | 'y' | 'z' | 'psi' | 'steerAngle'>
const spinPeriod = Math.PI * 8

/** The start pose and final partial interval are explicit. Intermediate timestamps are implicit. */
export class GhostRecorder {
  private readonly data = new Int16Array((GHOST_MAX_TICKS / GHOST_STEP + 1) * GHOST_STRIDE)
  private length = 0
  private ticks = 0
  private spin = 0
  private valid = true

  constructor(private readonly world: TrackWorld, private readonly model: number) {
    const { x, z, psi } = world.data.spawn
    this.write({ x, z, psi, y: world.sample(x, z).height, steerAngle: 0 })
  }

  private put(value: number) {
    const n = Math.round(value)
    if (!Number.isFinite(n) || n < -32768 || n > 32767) this.valid = false
    this.data[this.length++] = n
  }

  private write(pose: Pose) {
    const road = this.world.sample(pose.x, pose.z)
    const angle = pose.psi - (road.heading ?? pose.psi)
    const c = Math.cos(angle), s = Math.sin(angle)
    const grade = Math.tan(road.pitch), bank = Math.tan(road.bank)
    this.put(pose.x * 50)
    this.put(pose.y * 100)
    this.put(pose.z * 50)
    this.put(pose.psi * 10000)
    this.put(Math.atan(grade * c + bank * s) * 10000)
    this.put(Math.atan(grade * s - bank * c) * 10000)
    this.put(pose.steerAngle * 10000)
    this.put(this.spin * 1000)
  }

  fixedUpdate(car: Readonly<VehicleState>) {
    if (!this.valid || ++this.ticks > GHOST_MAX_TICKS) {
      this.valid = false
      return
    }
    this.spin = (this.spin - car.vx * CONFIG.FIXED_DT / .36) % spinPeriod
    if (this.ticks % GHOST_STEP === 0) this.write(car)
  }

  finish(car: Readonly<VehicleState>): GhostRun | undefined {
    if (!this.valid || this.ticks === 0) return
    if (this.ticks % GHOST_STEP !== 0) this.write(car)
    if (!this.valid) return
    this.valid = false
    return { track: this.world.data.name, model: this.model, ticks: this.ticks,
      samples: this.data.slice(0, this.length) }
  }
}

function linear(data: Int16Array, i: number, u: number, scale: number) {
  return (data[i]! + (data[i + GHOST_STRIDE]! - data[i]!) * u) / scale
}

/** Caller owns out. Fractional time is in simulation ticks, including render alpha. */
export function sampleGhost(run: GhostRun, tick: number, out: GhostPose) {
  const t = Math.max(0, Math.min(run.ticks, tick))
  const data = run.samples
  const i = Math.min(Math.floor(t / GHOST_STEP) * GHOST_STRIDE, data.length - 2 * GHOST_STRIDE)
  const start = i / GHOST_STRIDE * GHOST_STEP
  const u = (t - start) / Math.min(GHOST_STEP, run.ticks - start)
  out.x = linear(data, i, u, 50)
  out.y = linear(data, i + 1, u, 100)
  out.z = linear(data, i + 2, u, 50)
  const yaw = data[i + 3]! / 10000
  const delta = data[i + 3 + GHOST_STRIDE]! / 10000 - yaw
  out.psi = yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * u
  out.pitch = linear(data, i + 4, u, 10000)
  out.roll = linear(data, i + 5, u, 10000)
  out.steer = linear(data, i + 6, u, 10000)
  const spin = data[i + 7]! / 1000
  const turn = data[i + 7 + GHOST_STRIDE]! / 1000 - spin
  out.spin = spin + (turn - Math.round(turn / spinPeriod) * spinPeriod) * u
  return out
}
