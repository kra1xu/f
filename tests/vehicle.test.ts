import { expect, it } from 'vitest'
import { CONFIG, createPrng } from '@night-slide/shared'
import type { InputState, VehicleState } from '@night-slide/shared'
import { GameLoop } from '../client/src/core/GameLoop'
import { DEFAULT_TUNING as tuning } from '../client/src/sim/tuning'
import { createVehicleState, stepVehicle } from '../client/src/sim/vehicle'
import type { VehicleSimState } from '../client/src/sim/vehicle'
import { FlatWorld } from '../client/src/world/FlatWorld'

const dt = CONFIG.FIXED_DT
const world = new FlatWorld()
const neutral: InputState = {
  steer: 0, throttle: 0, brake: 0, handbrake: false, reset: false, pause: false,
}

function run(s: VehicleSimState, controls: Partial<InputState>, ticks = 1) {
  const input = { ...neutral, ...controls }
  for (let i = 0; i < ticks; i++) stepVehicle(s, input, world, tuning, dt)
}

it('rests without input and cannot launch on steering or brake alone', () => {
  const car = createVehicleState()
  run(car, {}, 1200)
  expect(car).toEqual(createVehicleState())
  run(car, { steer: 1, brake: 1 }, 240)
  expect([car.x, car.z, car.psi, car.vx, car.vy, car.yawRate]).toEqual([0, 0, 0, 0, 0, 0])
})

it('settles at the power/drag equilibrium without a speed clamp', () => {
  const car = createVehicleState()
  run(car, { throttle: 1 }, 120 * 120)
  expect(car.vx).toBeGreaterThan(53)
  expect(car.vx).toBeLessThan(57)
  expect(1.1 * car.vx ** 3 + 12 * car.vx ** 2).toBeCloseTo(220000, 0)
  expect([car.z, car.psi, car.vy, car.yawRate]).toEqual([0, 0, 0, 0])
})

it('mirrors positions, tire response, heading and drift through a direction change', () => {
  const left = { ...createVehicleState(), vx: 20 }
  const right = { ...left }
  for (let i = 0; i < 720; i++) {
    const steer = i < 36 ? 0.5 : i < 420 ? -0.22 : 0.12
    const input = { steer, throttle: i < 36 ? 0.5 : 0.4, handbrake: i < 36 }
    run(left, input)
    run(right, { ...input, steer: -steer })
    expect(right.x).toBeCloseTo(left.x, 9)
    expect(right.vx).toBeCloseTo(left.vx, 9)
    expect(right.drifting).toBe(left.drifting)
    for (const key of ['z', 'psi', 'yawRate', 'vy', 'steerAngle', 'slipAngle'] as const) {
      expect(right[key]).toBeCloseTo(-left[key], 9)
    }
  }
})

it('stays finite for 60 s of repeatable random driving and caps yaw', () => {
  const random = createPrng(0x5eed)
  const car = { ...createVehicleState(), vx: 32 }
  let peak = 0
  for (let i = 0; i < 7200; i++) {
    run(car, {
      steer: 2 * random() - 1, throttle: random(), brake: random() ** 7,
      handbrake: random() < 0.08,
    })
    if (!Object.values(car).every(v => typeof v === 'boolean' || Number.isFinite(v))) {
      throw new Error('Non-finite state at tick ' + i)
    }
    peak = Math.max(peak, Math.abs(car.yawRate))
  }
  expect(peak).toBeLessThanOrEqual(tuning.maxYawRate)
  car.yawRate = 100
  run(car, {})
  expect(Math.abs(car.yawRate)).toBeLessThanOrEqual(tuning.maxYawRate)
})

it('initiates at 20 m/s and holds a forward drift under throttle and counter-steer', () => {
  const car = { ...createVehicleState(), vx: 20 }
  const control = { ...car }
  run(car, { throttle: 0.5, steer: 0.5, handbrake: true }, 36)
  run(control, { throttle: 0.5, steer: 0.5 }, 36)
  const hold = { throttle: 0.4, steer: -0.22 }
  run(car, hold, 48)
  run(control, hold, 48)
  expect(control.drifting).toBe(false)
  expect(car.recoveryLeft).toBe(0)
  for (let tick = 0; tick < 480; ++tick) {
    run(car, hold)
    expect(car.drifting).toBe(true)
    expect(car.vx).toBeGreaterThan(12)
    expect(car.yawRate).toBeGreaterThan(0)
    expect(car.steerAngle).toBeLessThan(0)
    expect(car.slipAngle).toBeLessThan(-tuning.driftEnter)
    expect(car.slipAngle).toBeGreaterThan(-Math.PI / 4)
  }
})

it('requires 18 consecutive ticks above 12 degrees and exits below 7 degrees', () => {
  const car = { ...createVehicleState(), vx: 25, vy: -9 }
  run(car, {}, 17)
  expect(car.drifting).toBe(false)
  car.vy = -4
  run(car, {})
  expect(car.driftSeconds).toBe(0)
  car.vy = -9
  run(car, {}, 17)
  expect(car.drifting).toBe(false)
  run(car, {})
  expect(car.drifting).toBe(true)
  car.vy = -4
  run(car, {})
  expect(car.drifting).toBe(true)
  car.vy = -1
  run(car, {})
  expect(car.drifting).toBe(false)
})

it('freezes and restores independent timers and resets all motion in place', () => {
  const car = { ...createVehicleState(), vx: 20, vy: -6, rpm: 5300 }
  run(car, { handbrake: true, steer: 0.2 }, 9)
  const saved = { ...car }
  expect(saved.recoveryLeft).toBe(0.35)
  run(car, { pause: true }, 120)
  expect(car).toEqual(saved)
  run(car, {}, 21)
  expect(car.recoveryLeft).toBeCloseTo(0.175)
  run(car, {}, 21)
  expect(car.recoveryLeft).toBe(0)
  run(saved, {}, 42)
  expect(car).toEqual(saved)
  const { x, y, z, psi } = car
  run(car, { reset: true, throttle: 1, steer: -1, handbrake: true })
  expect(car).toEqual({ ...createVehicleState(), x, y, z, psi })
})

it.each([1, 3, 15])('reverses steering yaw at %i m/s and brakes to rest in either direction', v => {
  for (const direction of [-1, 1]) {
    const car = { ...createVehicleState(), vx: direction * v, gear: direction }
    run(car, { steer: 0.2 }, 24)
    expect(car.x * direction).toBeGreaterThan(0)
    expect(car.yawRate * direction).toBeGreaterThan(0)
    const stopping = { ...createVehicleState(), vx: direction * v, gear: direction }
    for (let i = 0; i < 480; i++) {
      run(stopping, { brake: 1 })
      expect(stopping.vx * direction >= 0).toBe(true)
    }
    expect(stopping.vx).toBe(0)
    run(stopping, { throttle: 0.5 }, 60)
    expect(stopping.vx * direction).toBeGreaterThan(0)
    run(stopping, { steer: 0.5, brake: 1 }, 120)
    expect([stopping.vx, stopping.vy, stopping.yawRate, stopping.slipAngle]).toEqual([0, 0, 0, 0])
  }
})

it('uses the same trajectory at 30, 60 and 144 rendered frames per second', () => {
  function replay(fps: number) {
    const car: VehicleState = { ...createVehicleState(), vx: 20 }
    let frame: FrameRequestCallback | undefined
    let tick = 0
    const clock = {
      requestAnimationFrame(fn: FrameRequestCallback) { frame = fn; return 1 },
      cancelAnimationFrame() { frame = undefined },
    }
    const loop = new GameLoop({
      fixedUpdate(seconds) {
        const input = tick++ < 36
          ? { ...neutral, throttle: 0.5, steer: 0.5, handbrake: true }
          : { ...neutral, throttle: 0.4, steer: -0.22 }
        stepVehicle(car, input, world, tuning, seconds)
      },
    }, clock)
    loop.start()
    for (let i = 0; i <= 4 * fps; i++) frame?.(i * 1000 / fps)
    loop.dispose()
    expect(tick).toBe(480)
    return car
  }
  const reference = replay(60)
  expect(replay(30)).toEqual(reference)
  expect(replay(144)).toEqual(reference)
})

it('recovers a corrupt vehicle snapshot before querying the world', () => {
  const car = { ...createVehicleState(), x: Infinity, z: 9, psi: NaN, yawRate: Infinity, vy: -2 }
  run(car, { throttle: 1 })
  expect(car).toEqual({ ...createVehicleState(), z: 9 })
})
