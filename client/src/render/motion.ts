import { CONFIG } from '@night-slide/shared'
import type { VehicleState } from '@night-slide/shared'

export function arc(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

export function interpolate(out: VehicleState, a: Readonly<VehicleState>, b: Readonly<VehicleState>, t: number) {
  out.x = a.x + (b.x - a.x) * t
  out.y = a.y + (b.y - a.y) * t
  out.z = a.z + (b.z - a.z) * t
  out.psi = a.psi + arc(b.psi - a.psi) * t
  out.vx = a.vx + (b.vx - a.vx) * t
  out.vy = a.vy + (b.vy - a.vy) * t
  out.yawRate = a.yawRate + (b.yawRate - a.yawRate) * t
  out.steerAngle = a.steerAngle + (b.steerAngle - a.steerAngle) * t
  out.slipAngle = a.slipAngle + (b.slipAngle - a.slipAngle) * t
  out.rpm = a.rpm + (b.rpm - a.rpm) * t
  out.gear = b.gear
  out.drifting = b.drifting
  return out
}

class Spring {
  value = 0
  velocity = 0

  advance(load: number, limit: number, dt: number) {
    // Exact critically damped response to a constant target over this interval.
    const target = Math.max(-1, Math.min(1, load)) * limit
    const displacement = this.value - target
    const k = 12
    const decay = Math.exp(-k * dt)
    const v = this.velocity + k * displacement
    this.value = Math.max(-limit, Math.min(limit, target + (displacement + v * dt) * decay))
    this.velocity = (this.velocity - v * k * dt) * decay
  }
}

export class BodyMotion {
  readonly pitch = new Spring()
  readonly roll = new Spring()
  spin = 0
  private vx = 0
  private vy = 0

  snap(s: Readonly<VehicleState>) {
    this.vx = s.vx
    this.vy = s.vy
    this.pitch.value = this.roll.value = this.pitch.velocity = this.roll.velocity = this.spin = 0
  }

  update(s: Readonly<VehicleState>, dt: number, reduced: boolean) {
    if (dt <= 0) return
    const scale = reduced ? .2 : 1
    const ax = (s.vx - this.vx) / dt - s.vy * s.yawRate
    const ay = (s.vy - this.vy) / dt + s.vx * s.yawRate
    this.pitch.advance(ax / 9 * scale, CONFIG.maxPitch, dt)
    this.roll.advance(-ay / 10 * scale, CONFIG.maxRoll, dt)
    this.spin = arc(this.spin - (s.vx + this.vx) * .5 * dt / .36)
    this.vx = s.vx
    this.vy = s.vy
  }
}
