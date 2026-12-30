import { expect, it } from 'vitest'
import { CONFIG } from '@night-slide/shared'
import type { InputState, WorldQuery } from '@night-slide/shared'
import { DEFAULT_TUNING as t } from '../client/src/sim/tuning'
import { tireForces } from '../client/src/sim/tires'
import { createVehicleState, stepVehicle } from '../client/src/sim/vehicle'
import { FlatWorld } from '../client/src/world/FlatWorld'

const dt = CONFIG.FIXED_DT
const flat = new FlatWorld()
const neutral: InputState = {
  steer: 0, throttle: 0, brake: 0, handbrake: false, reset: false, pause: false,
}

it('matches the slip curve and attenuates only the rear axle with handbrake', () => {
  const car = { ...createVehicleState(), vx: 20, vy: -4, yawRate: 0.6, steerAngle: -0.07 }
  const f = tireForces(car, neutral, flat, t, 1, dt)
  const frontSlip = Math.atan2(-4 + 1.25 * 0.6, 20) + 0.07
  const rearSlip = Math.atan2(-4 - 1.35 * 0.6, 20)
  expect(f.front.fy).toBeCloseTo(-1.15 * f.loadF * Math.sin(1.4 * Math.atan(8 * frontSlip)))
  expect(f.rear.fy).toBeCloseTo(-f.loadR * Math.sin(1.4 * Math.atan(8 * rearSlip)))
  const locked = tireForces(car, neutral, flat, t, t.handbrakeGrip, dt)
  expect(locked.front).toEqual(f.front)
  expect(locked.rear.fy).toBeCloseTo(f.rear.fy * 0.45)
})

it('moves load rearward on throttle, forward on braking and respects 65% front bias', () => {
  const car = { ...createVehicleState(), vx: 20 }
  const coast = tireForces(car, neutral, flat, t, 1, dt)
  const drive = tireForces(car, { ...neutral, throttle: 0.5 }, flat, t, 1, dt)
  const brake = tireForces(car, { ...neutral, brake: 0.5 }, flat, t, 1, dt)
  expect(drive.rear.fx).toBe(3500)
  expect(Math.abs(drive.front.fx)).toBe(0)
  expect(drive.loadR).toBeGreaterThan(coast.loadR)
  expect(brake.loadF).toBeGreaterThan(coast.loadF)
  expect(brake.front.fx).toBeCloseTo(-3575)
  expect(brake.rear.fx).toBeCloseTo(-1925)
  for (const f of [coast, drive, brake]) {
    expect(f.loadF + f.loadR).toBeCloseTo(1200 * 9.81)
    expect(f.loadF).toBeCloseTo((1200 * 9.81 * 1.35 - f.net * 0.5) / 2.6)
  }
})

it('uses each contact surface and reserves lateral capacity inside each friction circle', () => {
  const car = { ...createVehicleState(), vx: 16, vy: 5, psi: Math.PI / 2 }
  const split: WorldQuery = {
    sample(x, z) {
      return { ...flat.sample(x, z), height: 2, surface: z < 0 ? 'wet' : 'snow' }
    },
    collide: box => flat.collide(box),
  }
  const coasting = tireForces(car, neutral, split, t, 1, dt)
  const powering = tireForces(car, { ...neutral, throttle: 1 }, split, t, 1, dt)
  const braking = tireForces(car, { ...neutral, brake: 1 }, split, t, 1, dt)
  expect(Math.abs(powering.rear.fy)).toBeLessThan(Math.abs(coasting.rear.fy))
  expect(Math.abs(braking.front.fy)).toBeLessThan(Math.abs(coasting.front.fy))
  for (const { front, rear, loadF, loadR } of [coasting, powering, braking]) {
    expect(Math.hypot(front.fx, front.fy)).toBeLessThanOrEqual(1.15 * 0.75 * loadF + 1e-8)
    expect(Math.hypot(rear.fx, rear.fy)).toBeLessThanOrEqual(0.45 * loadR + 1e-8)
  }
  stepVehicle(car, neutral, split, t, dt)
  expect(car.y).toBe(2)
})

it('rate limits steering and smoothly reduces steering lock at speed', () => {
  const rad = Math.PI / 180
  const car = createVehicleState()
  const left = { ...neutral, steer: 1 }
  stepVehicle(car, left, flat, t, dt)
  expect(car.steerAngle).toBeCloseTo(220 * rad * dt)
  stepVehicle(car, left, flat, t, 0.25)
  expect(car.steerAngle).toBeCloseTo(38 * rad)
  stepVehicle(car, neutral, flat, t, dt)
  expect(car.steerAngle).toBeCloseTo((38 - 300 * dt) * rad)
  car.vx = 45
  stepVehicle(car, left, flat, t, dt)
  expect(car.steerAngle).toBeCloseTo(22 * rad)
})

it('only adds steering toward the velocity vector and lets the driver oppose or exceed it', () => {
  function steer(command: number, assist: number, vx = 20) {
    const car = { ...createVehicleState(), vx, vy: -6 }
    const tuning = { ...t, counterSteerAssist: assist }
    stepVehicle(car, { ...neutral, steer: command }, flat, tuning, dt)
    return car.steerAngle
  }
  expect(steer(0, 0)).toBe(0)
  expect(steer(0, 0.35)).toBeLessThan(0)
  expect(steer(0, 0.35, -20)).toBeGreaterThan(0)
  expect(steer(0.01, 0.35)).toBe(steer(0.01, 0))
  expect(steer(-0.01, 0.35)).toBeLessThan(steer(-0.01, 0))
  expect(steer(-1, 0.35)).toBe(steer(-1, 0))
})

it('has continuous yaw and lateral velocity across 3 m/s', () => {
  function sample(vx: number) {
    const car = { ...createVehicleState(), vx, steerAngle: 0.25 }
    return stepVehicle(car, { ...neutral, steer: 0.5 }, flat, t, dt)
  }
  const below = sample(3 - 1e-6)
  const above = sample(3 + 1e-6)
  expect(below.yawRate).toBeCloseTo(above.yawRate, 6)
  expect(below.vy).toBeCloseTo(above.vy, 6)
})

it('rejects invalid time and control samples without poisoning motion', () => {
  const car = { ...createVehicleState(), vx: 20 }
  const initial = { ...car }
  for (const value of [NaN, Infinity, -Infinity, -1]) {
    stepVehicle(car, neutral, flat, t, value)
    stepVehicle(car, { ...neutral, brake: value }, flat, t, dt)
  }
  expect(car).toEqual(initial)
})
