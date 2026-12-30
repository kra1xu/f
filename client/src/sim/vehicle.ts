import { CONFIG, bodyAxes, validInput } from '@night-slide/shared'
import type { InputState, VehicleState, WorldQuery } from '@night-slide/shared'
import type { VehicleTuning } from './tuning'
import { resolveWalls, type ImpactHandler } from '../world/collision'
import { tireForces } from './tires'

/** Optional memory keeps a plain VehicleState usable on its first step. */
export interface VehicleSimState extends VehicleState {
  driftSeconds?: number
  recoveryLeft?: number
}

export function createVehicleState(): VehicleSimState {
  return {
    x: 0, y: 0, z: 0, psi: 0, vx: 0, vy: 0, yawRate: 0, steerAngle: 0,
    rpm: 0, gear: 1, slipAngle: 0, drifting: false, driftSeconds: 0, recoveryLeft: 0,
  }
}

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value))
}

function steering(
  state: Readonly<VehicleState>, steer: number, speed: number, t: Readonly<VehicleTuning>, dt: number,
): number {
  const u = Math.min(1, speed / t.steerHighSpeed)
  const limit = t.steerLow + (t.steerHigh - t.steerLow) * u
  let target = steer * limit
  const beta = Math.atan2(state.vy, Math.abs(state.vx))
  const alignment = state.vx < 0 ? -beta : beta
  // Never oppose the driver, decrease their request or steer past alignment.
  if (speed >= t.blendSpeed && Math.abs(beta) > t.driftExit &&
      alignment * target >= 0 && Math.abs(target) < Math.abs(alignment)) {
    target += (alignment - target) * Math.max(0, Math.min(1, t.counterSteerAssist))
  }
  const rate = steer === 0 ? t.returnRate : t.steerRate
  const difference = clamp(target, limit) - state.steerAngle
  return clamp(state.steerAngle + clamp(difference, rate * dt), limit)
}

function updateDrift(state: VehicleSimState, t: Readonly<VehicleTuning>, dt: number): void {
  state.slipAngle = Math.atan2(state.vy, Math.abs(state.vx))
  const slip = Math.abs(state.slipAngle)
  if (slip < t.driftExit) state.drifting = false
  if (slip <= t.driftEnter) {
    state.driftSeconds = 0
  } else {
    state.driftSeconds = Math.min(t.driftDelay, (state.driftSeconds ?? 0) + dt)
    if (state.driftSeconds + 1e-12 >= t.driftDelay) state.drifting = true
  }
}

function integrate(
  s: VehicleSimState, input: Readonly<InputState>, world: WorldQuery, t: Readonly<VehicleTuning>, dt: number,
  impact?: ImpactHandler,
) {
  const { vx, vy, yawRate, psi } = s
  const speed = Math.hypot(vx, vy)
  const delta = steering(s, input.steer, speed, t, dt)
  s.steerAngle = delta
  s.recoveryLeft = input.handbrake ? t.recoverySeconds : Math.max(0, (s.recoveryLeft ?? 0) - dt)
  const lock = input.handbrake ? 1 : t.recoverySeconds > 0 ? s.recoveryLeft / t.recoverySeconds : 0
  const grip = 1 - (1 - t.handbrakeGrip) * lock
  const ground = world.sample(s.x, s.z)
  const relative = psi - (ground.heading ?? psi)
  const grade = Math.tan(ground.pitch), bank = Math.tan(ground.bank)
  const gravity = -9.81 / Math.hypot(1, grade, bank)
  const gx = gravity * (grade * Math.cos(relative) + bank * Math.sin(relative))
  const gy = gravity * (bank * Math.cos(relative) - grade * Math.sin(relative))
  const { fx, front, rear, net } = tireForces(s, input, world, t, grip, dt, gx * t.m)

  const fyFront = front.fy * Math.cos(delta)
  const ax = net / t.m + gx
  const ay = (rear.fy + fyFront) / t.m + gy
  const torque = t.a * fyFront - t.b * rear.fy
  const dynamicYaw = clamp(yawRate + dt * torque / t.Iz, t.maxYawRate)

  // Project low-speed motion onto the no-slip rolling direction. The
  // signed projection makes left lock produce clockwise yaw in reverse.
  const u = Math.min(speed / t.blendSpeed, 1)
  const dynamic = u * u * (3 - 2 * u)
  const beta = Math.atan(t.b * Math.tan(delta) / (t.a + t.b))
  const rolling = vx * Math.cos(beta) + vy * Math.sin(beta) + (fx / t.m + gx) * dt
  const kx = rolling * Math.cos(beta)
  const ky = rolling * Math.sin(beta)
  const nextYaw = clamp((1 - dynamic) * ky / t.b + dynamic * dynamicYaw, t.maxYawRate)
  const turn = 0.5 * (yawRate + nextYaw) * dt

  // Impulse in the original body frame, then rotate into the new frame.
  // This integrates the +vy*r and -vx*r terms without adding kinetic energy.
  const ix = vx + ax * dt
  const iy = vy + ay * dt
  const cos = Math.cos(turn)
  const sin = Math.sin(turn)
  s.vx = (1 - dynamic) * kx + dynamic * (ix * cos + iy * sin)
  s.vy = (1 - dynamic) * ky + dynamic * (iy * cos - ix * sin)
  s.yawRate = nextYaw
  if (input.brake > 0 && Math.hypot(s.vx, s.vy) < 1e-4) {
    s.vx = s.vy = s.yawRate = 0
  }
  s.psi = Math.atan2(Math.sin(psi + turn), Math.cos(psi + turn))

  if (!Number.isFinite(s.vx) || !Number.isFinite(s.vy) || !Number.isFinite(s.psi) ||
      !Number.isFinite(s.recoveryLeft)) {
    s.psi = psi
    clearMotion(s)
    return
  }
  const old = bodyAxes(psi)
  const next = bodyAxes(s.psi)
  const avgX = (vx * old.forward.x + vy * old.left.x + s.vx * next.forward.x + s.vy * next.left.x) / 2
  const avgZ = (vx * old.forward.z + vy * old.left.z + s.vx * next.forward.z + s.vy * next.left.z) / 2
  s.x += dt * avgX
  s.z += dt * avgZ
  resolveWalls(s, world, impact)
  const height = world.sample(s.x, s.z).height
  if (Number.isFinite(height)) s.y = height
  updateDrift(s, t, dt)
}

function clearMotion(state: VehicleSimState) {
  state.vx = state.vy = state.yawRate = state.steerAngle = state.rpm = 0
  state.slipAngle = state.driftSeconds = state.recoveryLeft = 0
  state.drifting = false
}

/** Advance in place and return the same state. Pass simulated seconds from fixedUpdate. */
export function stepVehicle(
  state: VehicleSimState, input: Readonly<InputState>, world: WorldQuery,
  tuning: Readonly<VehicleTuning>, dt: number, impact?: ImpactHandler,
): VehicleSimState {
  // Sanitize imported snapshots before their coordinates reach the world.
  if (!Number.isFinite(state.x)) state.x = 0
  if (!Number.isFinite(state.y)) state.y = 0
  if (!Number.isFinite(state.z)) state.z = 0
  if (!Number.isFinite(state.psi)) state.psi = 0
  if (!Number.isFinite(state.gear)) state.gear = 1
  if (input.reset || !Number.isFinite(state.vx) || !Number.isFinite(state.vy) ||
      !Number.isFinite(state.yawRate) || !Number.isFinite(state.steerAngle) ||
      !Number.isFinite(state.rpm) || !Number.isFinite(state.slipAngle) ||
      !Number.isFinite(state.driftSeconds ?? 0) || !Number.isFinite(state.recoveryLeft ?? 0)) {
    clearMotion(state)
    return state
  }
  if (input.pause || !Number.isFinite(dt) || dt <= 0 || !validInput(input)) return state
  const duration = Math.min(dt, CONFIG.MAX_FRAME_DT)
  // Budget for translation, rotation of the outer corner and acceleration.
  const radius = Math.hypot(CONFIG.carLength, CONFIG.carWidth) / 2
  const frames = Math.ceil(duration / CONFIG.FIXED_DT)
  for (let i = 0; i < frames; i++) {
    const h = duration / frames
    const travel = (Math.hypot(state.vx, state.vy) + radius * tuning.maxYawRate + 30 * h) * h
    const steps = Math.max(1, Math.ceil(travel / CONFIG.collisionStep))
    if (!Number.isFinite(steps) || steps > 1024) {
      clearMotion(state)
      break
    }
    for (let j = 0; j < steps; j++) integrate(state, input, world, tuning, h / steps, impact)
  }
  return state
}
