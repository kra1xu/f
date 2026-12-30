import type { SurfaceId } from '@night-slide/shared'

const radians = Math.PI / 180

/** SI units, including radians and radians per second for steering. */
export interface VehicleTuning {
  m: number
  Iz: number
  a: number
  b: number
  cgHeight: number
  driveForce: number
  drivePower: number
  quadraticDrag: number
  linearDrag: number
  brakeForce: number
  frontBrakeBias: number
  B: number
  C: number
  muFront: number
  muRear: number
  surfaceMu: Readonly<Record<SurfaceId, number>>
  steerLow: number
  steerHigh: number
  steerHighSpeed: number
  steerRate: number
  returnRate: number
  handbrakeGrip: number
  recoverySeconds: number
  counterSteerAssist: number
  driftEnter: number
  driftExit: number
  driftDelay: number
  blendSpeed: number
  maxYawRate: number
}

export const DEFAULT_TUNING: Readonly<VehicleTuning> = Object.freeze({
  m: 1200,
  Iz: 1800,
  a: 1.25,
  b: 1.35,
  cgHeight: 0.5,
  driveForce: 7000,
  drivePower: 220000,
  quadraticDrag: 1.1,
  linearDrag: 12,
  brakeForce: 11000,
  frontBrakeBias: 0.65,
  B: 8,
  C: 1.4,
  muFront: 1.15,
  muRear: 1,
  surfaceMu: Object.freeze({ asphalt: 1, wet: 0.75, snow: 0.45, grass: 0.55 }),
  steerLow: 38 * radians,
  steerHigh: 22 * radians,
  steerHighSpeed: 40,
  steerRate: 220 * radians,
  returnRate: 300 * radians,
  handbrakeGrip: 0.45,
  recoverySeconds: 0.35,
  counterSteerAssist: 0.35,
  driftEnter: 12 * radians,
  driftExit: 7 * radians,
  driftDelay: 0.15,
  blendSpeed: 3,
  maxYawRate: 3,
})
