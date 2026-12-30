import { afterEach, expect, it, vi } from 'vitest'
import { CONFIG, EventBus } from '@night-slide/shared'
import { createVehicleState } from '../client/src/sim/vehicle'
import { AudioEngine } from '../client/src/audio/AudioEngine'
import { Mixer } from '../client/src/audio/Mixer'
import { engineHz, tyreSound, collisionLevel } from '../client/src/audio/sound'
import { readSettings } from '../client/src/audio/settings'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('maps reported RPM to 40–200 Hz, estimates missing RPM and leaves the vehicle untouched', () => {
  const car = Object.freeze(createVehicleState())
  expect(engineHz(car, 0)).toBe(40)
  expect(engineHz({ ...car, rpm: 900 }, 1)).toBe(40)
  expect(engineHz({ ...car, rpm: 4200 }, 0)).toBe(120)
  expect(engineHz({ ...car, rpm: 8000 }, 0)).toBe(200)
  expect(engineHz({ ...car, vx: -35 }, .7)).toBeGreaterThan(engineHz(car, .7))
  expect(car.rpm).toBe(0)
})

it('screeches above 8 degrees, saturates at 35 and muffles both level and pitch on snow', () => {
  const s = { ...createVehicleState(), vx: 30, slipAngle: CONFIG.screechStart }
  expect(tyreSound(s, 'wet').gain).toBe(0)
  s.slipAngle = -CONFIG.screechFull
  const loud = tyreSound(s, 'asphalt')
  expect(tyreSound({ ...s, slipAngle: 1.2 }, 'asphalt')).toEqual(loud)
  expect(tyreSound({ ...s, vx: 0 }, 'asphalt').gain).toBe(0)
  for (const key of ['gain', 'frequency'] as const) {
    expect(tyreSound(s, 'snow')[key]).toBeLessThan(loud[key])
    expect(tyreSound({ ...s, vx: 8 }, 'asphalt')[key]).toBeLessThan(loud[key])
    expect(tyreSound({ ...s, slipAngle: .26 }, 'asphalt')[key]).toBeLessThan(loud[key])
  }
})

it('persists mute and all volumes with safe defaults for corrupted or unavailable storage', () => {
  let saved = ''
  vi.stubGlobal('localStorage', {
    setItem: (_key: string, value: string) => { saved = value },
    getItem: () => saved,
  })
  const engine = new AudioEngine(new EventBus())
  engine.setMuted(true)
  engine.setVolume('master', .4)
  engine.setVolume('engine', .2)
  engine.setVolume('tyre', .6)
  engine.setVolume('ui', .8)
  const copy = new AudioEngine(new EventBus())
  expect(copy.levels).toEqual({ muted: true, master: .4, engine: .2, tyre: .6, ui: .8 })
  saved = '{'
  expect(readSettings().muted).toBe(false)
  vi.stubGlobal('localStorage', { getItem() { throw Error() }, setItem() { throw Error() } })
  expect(readSettings().master).toBeGreaterThan(0)
  expect(() => engine.setMuted(false)).not.toThrow()
  engine.dispose()
  copy.dispose()
})

function param() {
  return {
    value: 0, setTargetAtTime: vi.fn(), cancelAndHoldAtTime: vi.fn(), cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
  }
}

class Context {
  readonly destination = {}
  readonly levels: ReturnType<typeof param>[] = []
  readonly frequencies: ReturnType<typeof param>[] = []
  state = 'running'
  sampleRate = 4000
  currentTime = 0
  close = vi.fn(async () => { this.state = 'closed' })
  resume = vi.fn(async () => { this.state = 'running' })
  createGain() {
    const gain = param()
    this.levels.push(gain)
    return { gain, connect: vi.fn() }
  }
  createOscillator() {
    const frequency = param()
    this.frequencies.push(frequency)
    return { frequency, connect: vi.fn(), start: vi.fn() }
  }
  createBiquadFilter() { return { frequency: param(), Q: param(), connect: vi.fn() } }
  createBufferSource() { return { connect: vi.fn(), start: vi.fn() } }
  createBuffer() { return { getChannelData: () => new Float32Array(this.sampleRate * 2) } }
}

it('limits thumps by impulse and time, cycling four reusable voices', () => {
  expect(collisionLevel(4)).toBeLessThan(collisionLevel(10))
  expect(collisionLevel(60)).toBe(1)
  const context = new Context()
  const mixer = new Mixer(context as unknown as AudioContext)
  for (const t of [0, .05, .119, .12, .26, .4, .55]) {
    context.currentTime = t
    mixer.collision(12)
  }
  const voices = context.frequencies.slice(4)
  expect(voices.map(v => v.setValueAtTime.mock.calls.length)).toEqual([2, 1, 1, 1])
  mixer.silence()
  for (const voice of context.levels.slice(-4)) {
    expect(voice.linearRampToValueAtTime.mock.lastCall?.[0]).toBe(0)
  }
})

it('builds once on activation, gates loops by state and ramps out for every interruption', () => {
  const context = new Context()
  const create = vi.fn(function () { return context })
  vi.stubGlobal('AudioContext', create)
  const events = new EventBus()
  const engine = new AudioEngine(events)
  const sample = () => engine.update(createVehicleState(), .7, 'asphalt')
  sample()
  expect(create).not.toHaveBeenCalled()
  engine.activate()
  engine.activate()
  expect(create).toHaveBeenCalledTimes(1)
  const drive = vi.spyOn(Mixer.prototype, 'drive')
  const silence = vi.spyOn(Mixer.prototype, 'silence')
  sample()
  expect(drive).not.toHaveBeenCalled()
  events.emit('state:changed', { previous: 'MENU', current: 'COUNTDOWN' })
  events.emit('countdown:tick', { secondsLeft: 3 })
  events.emit('ui:click', { action: 'start' })
  expect(context.frequencies[2]!.setValueAtTime).toHaveBeenCalledOnce()
  expect(context.frequencies[3]!.setValueAtTime).toHaveBeenCalledOnce()
  events.emit('state:changed', { previous: 'COUNTDOWN', current: 'DRIVING' })
  for (let i = 1; i <= 100; i++) {
    context.currentTime = i * .02
    sample()
  }
  expect(context.frequencies).toHaveLength(8)
  expect(drive).toHaveBeenCalledTimes(100)
  expect(context.frequencies[0]!.setTargetAtTime.mock.lastCall?.[2]).toBe(.05)
  events.emit('vehicle:reset', { x: 0, y: 0, z: 0, psi: 0 })
  engine.setHidden(true)
  sample()
  engine.setHidden(false)
  engine.setMuted(true)
  sample()
  engine.setMuted(false)
  events.emit('state:changed', { previous: 'DRIVING', current: 'PAUSED' })
  sample()
  events.emit('state:changed', { previous: 'PAUSED', current: 'LOADING' })
  sample()
  expect(silence).toHaveBeenCalledTimes(6)
  expect(drive).toHaveBeenCalledTimes(100)
  engine.dispose()
  expect(context.close).toHaveBeenCalledOnce()
  events.emit('vehicle:reset', { x: 0, y: 0, z: 0, psi: 0 })
  expect(silence).toHaveBeenCalledTimes(6)
})

it('continues without Web Audio or with denied creation and rejected resume', async () => {
  const context = new Context()
  context.state = 'suspended'
  context.resume.mockRejectedValue(Error('blocked'))
  for (const factory of [undefined, class { constructor() { throw Error('denied') } },
    function () { return context }]) {
    vi.stubGlobal('AudioContext', factory)
    const engine = new AudioEngine(new EventBus())
    engine.activate()
    await Promise.resolve()
    engine.update(createVehicleState(), 1, 'grass')
    engine.dispose()
  }
  expect(context.resume).toHaveBeenCalledOnce()
})
