import { expect, it, vi } from 'vitest'
import { CONFIG, EventBus } from '@night-slide/shared'
import { StateMachine } from '../client/src/core/StateMachine'
import { SaveStore, SAVE_KEY } from '../client/src/game/SaveStore'
import { GameSession } from '../client/src/game/GameSession'
import { level, unlocks, type Mode } from '../client/src/game/progression'
import { createVehicleState } from '../client/src/sim/vehicle'
import { createTracks } from '../client/src/world/tracks'
import { TrackWorld } from '../client/src/world/TrackWorld'
import { TrackRun } from '../client/src/world/TrackRun'

function memory(raw: string | null = null) {
  return {
    raw,
    getItem(key: string) { return key === SAVE_KEY ? this.raw : null },
    setItem(key: string, value: string) { if (key === SAVE_KEY) this.raw = value },
  }
}

it('calculates level boundaries and awards titles once', () => {
  expect([0, 4999, 5000, 19999, 20000, 45000, 125000].map(level)).toEqual([0, 0, 1, 1, 2, 3, 5])
  const disk = memory()
  const save = new SaveStore(() => disk)
  save.record('A', 'freeDrive', 5000)
  save.record('A', 'freeDrive', 1)
  expect(save.data.unlocks).toEqual(unlocks(5001))
  expect(new SaveStore(() => disk).data).toEqual(save.data)
})

it('migrates partial v1 settings and records on the next explicit change', () => {
  const prior = JSON.stringify({ version: 1, settings: { muted: true }, points: 6000,
    unlocks: ['Founding driver'], bests: { Harbor: { freeDrive: 400 } } })
  const disk = memory(prior)
  const save = new SaveStore(() => disk)
  expect(save.status).toBe('ready')
  expect(save.data.totalPoints).toBe(6000)
  expect(save.data.unlocks).toContain('Founding driver')
  expect(save.data.settings.muted).toBe(true)
  expect(disk.raw).toBe(prior)
  save.configure({ quality: 2 })
  expect(JSON.parse(disk.raw!)).toMatchObject({ version: 2, settings: { muted: true, quality: 2 },
    totalPoints: 6000, bests: { Harbor: { freeDrive: 400 } } })
})

it('imports legacy audio only for the first profile and resets explicitly', () => {
  const disk = memory()
  const save = new SaveStore(() => disk, { muted: true, ui: .33 })
  expect(save.data.settings.muted).toBe(true)
  save.configure({ mode: 'scoreAttack', snow: true, model: 2, paint: 4 })
  expect(new SaveStore(() => disk).data.settings).toEqual(save.data.settings)
  expect(save.reset()).toBe(true)
  expect(new SaveStore(() => disk, { muted: true }).data.settings.muted).toBe(false)
})

it.each(['{', '', 'null', '[]', '{"version":99}', '{"version":2}', '{"version":1,"points":-7}',
  '{"version":1,"points":0,"settings":{"mode":"race"}}',
  '{"version":1,"points":0,"bests":{"X":{"timeTrial":-1}}}',
  '{"version":1,"points":0,"bests":{"__proto__":{}}}',
  '{"version":1,"points":0,"unlocks":[42]}',
  '{"version":1,"points":0,"settings":{"master":5}}',
])('protects invalid or future data %s', raw => {
  const disk = memory(raw)
  const save = new SaveStore(() => disk)
  expect(save.status).toBe(raw.includes('99') ? 'newer' : 'corrupt')
  expect(save.data.totalPoints).toBe(0)
  save.record('Pine Lot', 'freeDrive', 30, 30)
  save.configure({ muted: true })
  expect(disk.raw).toBe(raw)
  expect(save.reset()).toBe(true)
  expect(new SaveStore(() => disk).status).toBe('ready')
})

it('refuses to overwrite a save that changed after loading', () => {
  const disk = memory()
  const save = new SaveStore(() => disk)
  disk.raw = '{"version":100}'
  save.record('A', 'freeDrive', 500)
  expect(save.status).toBe('changed')
  expect(disk.raw).toBe('{"version":100}')
})

it('survives denied storage acquisition, reads and writes', () => {
  const deny = () => { throw Error('unavailable') }
  for (const source of [deny, () => ({ getItem: deny, setItem: deny }),
    () => ({ getItem: () => null, setItem: deny })]) {
    const save = new SaveStore(source)
    save.record('A', 'scoreAttack', 300, 300)
    expect(save.status).toBe('unavailable')
    expect(save.data.totalPoints).toBe(300)
    expect(save.reset()).toBe(false)
  }
})

it('separates tracks and modes and keeps the highest scores and shortest time', () => {
  const disk = memory()
  const save = new SaveStore(() => disk)
  for (const n of [10, 4, 20, 7]) {
    save.record('A', 'timeTrial', 0, n)
    save.record('A', 'scoreAttack', 0, n)
  }
  save.record('A', 'freeDrive', 0, 38)
  save.record('B', 'freeDrive', 0, 30)
  expect(new SaveStore(() => disk).data.bests).toEqual({
    A: { freeDrive: 38, timeTrial: 4, scoreAttack: 20 }, B: { freeDrive: 30 },
  })
})

const track = createTracks()[0]!
const world = new TrackWorld({ ...track, lot: { ...track.lot!, width: 5000 }, walls: [] })

function play(mode: Mode, multiplayer = false) {
  const events = new EventBus()
  const disk = memory()
  const save = new SaveStore(() => disk)
  const game = new GameSession(events, save)
  const machine = new StateMachine(events)
  machine.transition('MENU')
  machine.transition('LOADING')
  game.start(world, mode, multiplayer ? 'multiplayer' : 'solo')
  machine.transition('COUNTDOWN')
  const car = { ...createVehicleState(), vx: 15, slipAngle: Math.PI / 6 }
  const ticks = (n: number) => {
    let stops = 0
    for (let i = 0; i < n; i++) {
      const prev = { x: car.x, z: car.z }
      car.x += car.vx * CONFIG.FIXED_DT
      if (game.fixedUpdate(prev, car)) stops++
    }
    return stops
  }
  ticks(10)
  expect(game.elapsed).toBe(0)
  for (let i = 0; i < 360; i++) machine.fixedUpdate()
  return { events, machine, ticks, game, car, save }
}

it('limits attack to exactly 14400 driving ticks including the final score, with no double credit', () => {
  const { machine, game, ticks, save, events } = play('scoreAttack')
  const bank = vi.fn()
  events.on('score:banked', bank)
  ticks(120)
  machine.togglePause()
  ticks(500)
  expect(game.remaining).toBe(119)
  machine.togglePause()
  expect(ticks(14279)).toBe(0)
  expect(game.remaining).toBeCloseTo(CONFIG.FIXED_DT)
  expect(ticks(1)).toBe(1)
  machine.transition('RESULTS')
  game.score?.finish()
  expect(ticks(50)).toBe(0)
  expect(game.elapsed).toBe(120)
  expect(save.data.bests[track.name]?.scoreAttack).toBe(8700)
  expect(save.data.totalPoints).toBe(8700)
  expect(bank).toHaveBeenCalledOnce()
  game.dispose()
})

it('free drive banks on end, freezes grace during pause and ignores duplicate bank events', () => {
  const { machine, ticks, save, car, events, game } = play('freeDrive')
  ticks(120)
  car.slipAngle = 0
  ticks(179)
  machine.togglePause()
  ticks(900)
  expect(save.data.totalPoints).toBe(0)
  machine.togglePause()
  ticks(1)
  expect(save.data.totalPoints).toBe(15)
  events.emit('score:banked', { points: 15, total: 15 })
  car.slipAngle = Math.PI / 6
  ticks(120)
  machine.transition('RESULTS')
  expect(save.data.totalPoints).toBe(30)
  expect(game.score?.banked).toBe(30)
  expect(save.data.bests[track.name]?.freeDrive).toBe(30)
})

it('time trial records only a valid finish and cannot bank drift points', () => {
  const { ticks, save, game, events } = play('timeTrial')
  expect(ticks(1199)).toBe(0)
  expect(game.score?.pending).toBe(0)
  events.emit('track:finish', { laps: 1, elapsed: 10, score: 0 })
  expect(ticks(1)).toBe(1)
  expect(save.data.bests[track.name]?.timeTrial).toBe(10)
  expect(save.data.totalPoints).toBe(0)
})

it.each(['timeTrial', 'scoreAttack'] as const)('discards incomplete %s records', mode => {
  const { machine, ticks, save } = play(mode)
  ticks(360)
  machine.transition('RESULTS')
  expect(save.data.bests).toEqual({})
})

it('multiplayer playback and network notifications cannot bank or advance local progression', () => {
  const { ticks, machine, game, save, events } = play('freeDrive', true)
  const bank = vi.fn()
  events.on('score:banked', bank)
  ticks(600)
  machine.transition('RESULTS')
  expect(bank).not.toHaveBeenCalled()
  events.emit('score:banked', { points: 5000, total: 5000 })
  expect(game.score?.banked).toBe(0)
  expect(save.data.totalPoints).toBe(0)
})

it('finishes time trial on the last ordered gate and includes the crossing tick', () => {
  const { car, game, events, save } = play('timeTrial')
  const run = new TrackRun(world, events)
  const input = { throttle: 1, steer: 0, brake: 0, handbrake: false, reset: false, pause: false }
  const gates = world.data.checkpoints
  const cross = (index: number) => {
    const gate = gates[index]!
    const dx = Math.cos(gate.psi) * .05, dz = -Math.sin(gate.psi) * .05
    const before = { x: gate.x - dx, z: gate.z - dz }
    Object.assign(car, { x: gate.x + dx, z: gate.z + dz, psi: gate.psi })
    run.update(before, car, input, CONFIG.FIXED_DT)
    return game.fixedUpdate(before, car)
  }
  expect(cross(gates.length - 1)).toBe(false)
  expect(run.nextGate).toBe(0)
  for (let i = 0; i < gates.length; i++) expect(cross(i)).toBe(i === gates.length - 1)
  expect(run.laps).toBe(1)
  expect(save.data.bests[track.name]?.timeTrial).toBe((gates.length + 1) * CONFIG.FIXED_DT)
})

it('retires unbanked chains across 50 restarts and credits the final run once', () => {
  const { machine, game, ticks, events, save } = play('freeDrive')
  const bank = vi.fn()
  events.on('score:banked', bank)
  for (let i = 0; i < 50; i++) {
    ticks(120)
    const previous = game.score!
    machine.transition('LOADING')
    game.start(world, 'freeDrive')
    machine.transition('COUNTDOWN')
    for (let j = 0; j < 360; j++) machine.fixedUpdate()
    previous.finish()
    expect(game.score?.pending).toBe(0)
  }
  ticks(120)
  machine.transition('RESULTS')
  expect(bank).toHaveBeenCalledOnce()
  expect(save.data.totalPoints).toBe(15)
})

it('retains banked progression but no record when ending a score attack early', () => {
  const { machine, ticks, save, car } = play('scoreAttack')
  ticks(120)
  car.slipAngle = 0
  ticks(180)
  car.slipAngle = Math.PI / 6
  ticks(120)
  machine.transition('RESULTS')
  expect(save.data.totalPoints).toBe(15)
  expect(save.data.bests).toEqual({})
})
