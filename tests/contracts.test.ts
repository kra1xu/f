import { describe, expect, it, vi } from 'vitest'
import { bodyAxes, CONFIG, createPrng, EventBus, validInput } from '@night-slide/shared'
import type { InputState, WorldQuery } from '@night-slide/shared'
import { FlatWorld } from '../client/src/world/FlatWorld'

describe('EventBus', () => {
  it('unsubscribes one registration at a time even with duplicate listeners', () => {
    const bus = new EventBus()
    const listener = vi.fn()
    const stop = bus.on('ui:click', listener)
    const stopSecond = bus.on('ui:click', listener)
    bus.emit('ui:click', { action: 'open' })
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    stop()
    bus.emit('ui:click', { action: 'close' })
    expect(listener).toHaveBeenLastCalledWith({ action: 'close' })
    stopSecond()
    bus.emit('ui:click', { action: 'ignored' })
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('isolates instances and names, and snapshots listeners before dispatch', () => {
    const bus = new EventBus()
    const calls: number[] = []
    bus.on('countdown:tick', () => stop())
    const stop = bus.on('countdown:tick', tick => calls.push(tick.secondsLeft))
    new EventBus().emit('countdown:tick', { secondsLeft: 4 })
    bus.emit('ui:click', { action: 'test' })
    bus.emit('countdown:tick', { secondsLeft: 3 })
    bus.emit('countdown:tick', { secondsLeft: 2 })
    expect(calls).toEqual([3])
  })
})

it('repeats seeded sequences independently and keeps samples in [0, 1)', () => {
  const a = createPrng(0)
  const b = createPrng(0)
  const c = createPrng(1)
  const sequence = Array.from({ length: 256 }, a)
  expect(sequence).toEqual(Array.from({ length: 256 }, b))
  expect(sequence).not.toEqual(Array.from({ length: 256 }, c))
  expect(sequence.every(value => value >= 0 && value < 1)).toBe(true)
})

it('returns level asphalt without barriers, including far from the origin', () => {
  const world: WorldQuery = new FlatWorld()
  for (const x of [-1e6, 0, 1e6]) {
    expect(world.sample(x, -x)).toEqual({
      height: 0, pitch: 0, bank: 0, surface: 'asphalt', onTrack: true,
    })
    expect(world.collide({ x, z: -x, psi: Math.PI, halfWidth: 1, halfLength: 2 })).toEqual([])
  }
})

it('turns the forward axis towards -Z and the left axis towards -X', () => {
  expect(bodyAxes(0).forward.x).toBe(1)
  expect(bodyAxes(0).left.z).toBe(-1)
  const axes = bodyAxes(Math.PI / 2)
  expect(axes.forward.z).toBeCloseTo(-1)
  expect(axes.left.x).toBeCloseTo(-1)
})

it('checks inclusive input ranges and rejects NaN', () => {
  const input: InputState = {
    steer: -1, throttle: 0, brake: 1, handbrake: false, reset: false, pause: false,
  }
  expect(validInput(input)).toBe(true)
  expect(validInput({ ...input, steer: 1 })).toBe(true)
  expect(validInput({ ...input, steer: -1.01 })).toBe(false)
  expect(validInput({ ...input, throttle: NaN })).toBe(false)
  expect(validInput({ ...input, brake: 1.1 })).toBe(false)
})

it('freezes the timing contract', () => {
  expect(Object.isFrozen(CONFIG)).toBe(true)
  expect(CONFIG.FIXED_DT).toBe(1 / 120)
  expect(CONFIG.MAX_FRAME_DT).toBe(0.25)
})
