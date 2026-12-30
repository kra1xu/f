import { CONFIG } from '@night-slide/shared'
import type { SurfaceId, VehicleState } from '@night-slide/shared'
import { DEFAULT_TUNING } from '../sim/tuning'

export function unit(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

export function engineHz(s: Readonly<VehicleState>, throttle: number) {
  // The current drivetrain reports zero until an RPM source is supplied.
  const rpm = s.rpm > 0 ? s.rpm : CONFIG.idleRpm + Math.abs(s.vx) * 102 + unit(throttle) * 1050
  const t = unit((rpm - CONFIG.idleRpm) / (CONFIG.redlineRpm - CONFIG.idleRpm))
  return CONFIG.engineMinHz + (CONFIG.engineMaxHz - CONFIG.engineMinHz) * t
}

export function tyreSound(s: Readonly<VehicleState>, surface: SurfaceId) {
  const slip = unit((Math.abs(s.slipAngle) - CONFIG.screechStart) / (CONFIG.screechFull - CONFIG.screechStart))
  const speed = unit(Math.hypot(s.vx, s.vy) / 18)
  const snow = surface === 'snow'
  return {
    gain: slip * speed * (snow ? .19 : .63),
    frequency: (980 + 1450 * slip + 620 * speed) * (snow ? .42 : 1),
  }
}

export function collisionLevel(impactSpeed: number) {
  const impulse = DEFAULT_TUNING.m * (1 + CONFIG.restitution) * impactSpeed
  return Math.sqrt(unit(impulse / 30000))
}
