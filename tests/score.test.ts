import { expect, it, vi } from 'vitest'
import { CONFIG, EventBus } from '@night-slide/shared'
import { createVehicleState, stepVehicle } from '../client/src/sim/vehicle'
import { DEFAULT_TUNING } from '../client/src/sim/tuning'
import { createTracks } from '../client/src/world/tracks'
import { TrackWorld } from '../client/src/world/TrackWorld'
import type { Wall } from '../client/src/world/TrackData'
import { ScoreSystem } from '../client/src/game/ScoreSystem'
import { NearMiss, clearance } from '../client/src/game/NearMiss'

const base = createTracks()[0]!
const world = new TrackWorld({ ...base, walls: [], lot: { ...base.lot!, width: 4000, depth: 4000 } })
const rad = Math.PI / 180
const contact = { nx: 1, nz: 0, depth: .01, px: 0, pz: 0 }

function fixture(track = world) {
  const events = new EventBus()
  const score = new ScoreSystem(events, track)
  const car = { ...createVehicleState(), vx: 15, slipAngle: 30 * rad }
  const bank = vi.fn(), lost = vi.fn()
  events.on('score:banked', bank)
  events.on('score:lost', lost)
  const advance = (n: number, angle = 30) => {
    car.slipAngle = angle * rad
    for (let i = 0; i < n; i++) {
      const previous = { x: car.x, z: car.z }
      car.x += car.vx * CONFIG.FIXED_DT
      score.fixedUpdate(previous, car)
    }
  }
  return { score, events, car, advance, bank, lost }
}

it.each([12, 30, -30, -100, 100])('applies the exact rate at %i degrees and the minimum speed', angle => {
  const { car, advance, score } = fixture()
  car.vx = 8
  advance(120, angle)
  expect(score.pending).toBeCloseTo(8 * Math.abs(angle) / 30)
})

it('rejects both angle extremes, low speed, reverse gear, backward travel and off-track movement', () => {
  const { car, advance, score } = fixture()
  advance(30, 11.99)
  advance(30, -100.01)
  car.vx = 7.999
  advance(30)
  car.vx = -20
  advance(30)
  car.gear = -1
  car.vx = 20
  advance(30)
  car.gear = 1
  car.z = 3000
  advance(30)
  expect(score.pending).toBe(0)
  expect(score.banked).toBe(0)
})

it('rejects stationary spinning and tight donuts despite high wheel speed', () => {
  const { car, advance, score } = fixture()
  for (let i = 0; i < 400; i++) {
    car.psi += .02
    score.fixedUpdate(car, car)
  }
  car.vx = 10
  car.yawRate = 3
  advance(400)
  expect(score.pending).toBe(0)
})

it('uses total speed and increases only after each 240 eligible ticks up to ×5', () => {
  const { advance, score, car } = fixture()
  car.vx = 12
  car.vy = 9
  advance(239)
  expect(score.multiplier).toBe(1)
  advance(1)
  expect(score.pending).toBeCloseTo(30)
  expect(score.multiplier).toBe(2)
  advance(1200)
  expect(score.multiplier).toBe(5)
  expect(score.pending).toBeCloseTo(30 * (1 + 2 + 3 + 4 + 5 + 5))
})

it('awards one bonus per switch before expiry, preserves active ticks and ignores same-side reentry', () => {
  const { advance, score, events } = fixture()
  const start = vi.fn(), end = vi.fn()
  events.on('drift:start', start)
  events.on('drift:end', end)
  advance(120)
  advance(179, 0)
  expect(score.graceLeft).toBeCloseTo(CONFIG.FIXED_DT)
  advance(1, -30)
  expect(score.multiplier).toBe(2)
  advance(1, 0)
  advance(118, -30)
  expect(score.multiplier).toBe(2)
  advance(1, -30)
  expect(score.multiplier).toBe(3)
  expect(start).toHaveBeenCalledTimes(3)
  expect(end.mock.calls[0]?.[0]).toEqual({ duration: 1, distance: 15 })
  for (let i = 0; i < 8; i++) advance(1, i % 2 ? -30 : 30)
  expect(score.multiplier).toBe(5)
})

it('banks exactly once at 1.5 s, resets the chain and does not award an expired switch', () => {
  const { advance, score, bank } = fixture()
  advance(240)
  advance(179, 0)
  expect(bank).not.toHaveBeenCalled()
  advance(1, 0)
  expect(score.pending).toBe(0)
  expect(bank).toHaveBeenCalledWith({ points: 30, total: 30 })
  advance(300, 0)
  advance(120, -30)
  expect(score.multiplier).toBe(1)
  score.finish()
  score.finish()
  expect(score.banked).toBe(45)
  expect(bank).toHaveBeenCalledTimes(2)
})

it('loses only pending points on hard impacts and resets, suppressing the incident tick', () => {
  const { advance, events, score, lost } = fixture()
  advance(120)
  advance(180, 0)
  advance(120)
  events.emit('vehicle:collision', { contact, impactSpeed: 3 })
  expect(score.pending).toBeCloseTo(15)
  events.emit('vehicle:collision', { contact, impactSpeed: 3.001 })
  advance(1)
  expect(score.pending).toBe(0)
  expect(lost).toHaveBeenCalledWith({ points: 15, reason: 'collision' })
  advance(240)
  events.emit('vehicle:reset', { x: 0, y: 0, z: 0, psi: 0 })
  expect(lost).toHaveBeenCalledWith({ points: 30, reason: 'reset' })
  expect(score.multiplier).toBe(1)
  expect(score.banked).toBe(15)
})

const wall: Wall = {
  a: { x: -8, y: 0, z: 0 }, b: { x: 8, y: 0, z: 0 }, color: 0, kind: 'rail', height: 1,
}
const second: Wall = { ...wall, a: { ...wall.a, z: 10 }, b: { ...wall.b, z: 10 } }
const course = new TrackWorld({ ...base, walls: [wall, second] })

it('measures 1.2 m from the actual footprint including rotated boxes and wall endpoints', () => {
  const car = { ...createVehicleState(), z: 2.1 }
  expect(clearance(car, wall)).toBeCloseTo(1.2)
  car.x = 11.1
  expect(clearance(car, wall)).toBeCloseTo(1.5)
  car.psi = Math.PI / 2
  car.x = 0
  expect(clearance(car, wall)).toBe(0)
})

it('pays on clean exit, once per wall, with a two-second cooldown per wall', () => {
  const near = new NearMiss(course)
  const car = createVehicleState()
  function check(tick: number, z: number, hit = false, valid = true) {
    car.z = z
    return near.update(car, tick, valid, hit)
  }
  expect(check(1, 2.101)).toBe(0)
  expect(check(2, 2.1)).toBe(0)
  expect(check(3, 1.1)).toBe(0)
  expect(check(4, 4)).toBe(100)
  check(5, 1.5)
  expect(check(6, 4)).toBe(0)
  check(7, 8)
  expect(check(8, 5)).toBe(100)
  check(244, 2)
  expect(check(245, 4)).toBe(100)
  check(500, 2)
  check(501, 1, true)
  expect(check(502, 4)).toBe(0)
  check(503, 2, false, false)
  expect(check(504, 4)).toBe(0)
  check(505, .9)
  expect(check(506, 4)).toBe(0)
})

it('keeps a clean pass unbanked until grace and cancels contact on a connected rail', () => {
  const continued = { ...wall, a: wall.b, b: { ...wall.b, x: 14 } }
  const { car, advance, score, events } = fixture(new TrackWorld({ ...base, walls: [wall, continued] }))
  car.z = 2
  car.x = 7
  advance(15, 0)
  expect(score.pending).toBe(0)
  events.emit('vehicle:collision', { impactSpeed: 1, contact })
  advance(66, 0)
  expect(score.pending).toBe(0)
  car.x = -12
  advance(240, 0)
  expect(score.pending).toBe(100)
  advance(180, 0)
  expect(score.banked).toBe(100)
})

it('replays the same controls through physics to the same nonzero score and event sequence', () => {
  function replay() {
    const { car, events, score } = fixture()
    car.vx = 20
    const trace: number[] = []
    events.on('score:banked', e => trace.push(e.total))
    for (let tick = 0; tick < 564; tick++) {
      const before = { ...car }
      const kick = tick < 36
      stepVehicle(car, {
        throttle: kick ? .5 : .4, steer: kick ? .5 : -.22, brake: 0, handbrake: kick, reset: false, pause: false,
      }, world, DEFAULT_TUNING, CONFIG.FIXED_DT)
      score.fixedUpdate(before, car)
    }
    score.finish()
    return { trace, points: score.banked }
  }
  const first = replay()
  expect(first.points).toBeGreaterThan(0)
  expect(first).toEqual(replay())
})

it('rejects repeated four-metre circles with real translation and sustained slip', () => {
  const { car, score } = fixture()
  car.vx = 10 * Math.cos(car.slipAngle)
  car.vy = 10 * Math.sin(car.slipAngle)
  car.yawRate = 2.5
  car.x = 4
  for (let i = 1; i <= 1200; i++) {
    const before = { x: car.x, z: car.z }
    const turn = i * car.yawRate * CONFIG.FIXED_DT
    car.psi = turn + Math.PI / 2 - car.slipAngle
    car.x = 4 * Math.cos(turn)
    car.z = -4 * Math.sin(turn)
    score.fixedUpdate(before, car)
  }
  score.finish()
  expect(score.banked).toBe(0)
})

it('consumes the chain before calling synchronous bank listeners', () => {
  const { events, score, advance, bank } = fixture()
  events.on('score:banked', () => score.finish())
  advance(120)
  advance(180, 0)
  expect(bank).toHaveBeenCalledOnce()
  expect(score.banked).toBe(15)
})
