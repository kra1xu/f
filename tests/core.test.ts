import { expect, it, vi } from 'vitest'
import { CONFIG, EventBus } from '@night-slide/shared'
import type { SessionState } from '@night-slide/shared'
import { GameLoop } from '../client/src/core/GameLoop'
import { DisposalBag } from '../client/src/core/Lifecycle'
import { StateMachine } from '../client/src/core/StateMachine'

class Frames {
  readonly queue = new Map<number, FrameRequestCallback>()
  private id = 0

  requestAnimationFrame(fn: FrameRequestCallback) {
    this.queue.set(++this.id, fn)
    return this.id
  }

  cancelAnimationFrame(id: number) { this.queue.delete(id) }

  frame(ms: number) {
    expect(this.queue.size).toBe(1)
    for (const [id, fn] of Array.from(this.queue)) {
      this.queue.delete(id)
      fn(ms)
    }
  }
}

it.each([30, 60, 144])('runs exactly 1200 ticks in 10 seconds at %i Hz', fps => {
  const clock = new Frames()
  const fixedUpdate = vi.fn()
  const loop = new GameLoop({ fixedUpdate }, clock)
  loop.start()
  for (let frame = 0; frame <= fps * 10; frame++) clock.frame(frame * 1000 / fps)
  expect(fixedUpdate).toHaveBeenCalledTimes(1200)
  expect(fixedUpdate).toHaveBeenCalledWith(CONFIG.FIXED_DT)
})

it('clamps a five second stall, drops debt, and interpolates subsequent frames', () => {
  const clock = new Frames()
  const fixedUpdate = vi.fn()
  const update = vi.fn()
  const loop = new GameLoop({ fixedUpdate, update }, clock)
  loop.start()
  clock.frame(0)
  clock.frame(5000)
  expect(fixedUpdate).toHaveBeenCalledTimes(8)
  expect(update).toHaveBeenLastCalledWith(0.25, 0)
  clock.frame(5012.5)
  expect(fixedUpdate).toHaveBeenCalledTimes(9)
  expect(update.mock.lastCall?.[1]).toBeCloseTo(0.5)
  loop.setPaused(true)
  clock.frame(9000)
  loop.setPaused(false)
  clock.frame(12000)
  expect(fixedUpdate).toHaveBeenCalledTimes(9)
  expect(update.mock.lastCall?.[1]).toBeCloseTo(0.5)
})

it('keeps one frame and one subscription across 50 restarts, then releases both', () => {
  const bag = new DisposalBag()
  const events = new EventBus()
  const state = new StateMachine(events)
  state.transition('MENU')
  const clock = new Frames()
  const loop = bag.own(new GameLoop({ fixedUpdate: () => state.fixedUpdate() }, clock))
  const tick = vi.fn()
  bag.own(events.on('countdown:tick', tick))
  bag.own(events.on('state:changed', event => {
    if (event.current === 'LOADING') loop.restart()
  }))
  const target = new EventTarget()
  target.addEventListener('restart', () => state.restart(), { signal: bag.signal })
  loop.start()
  for (let i = 1; i <= 50; i++) {
    target.dispatchEvent(new Event('restart'))
    clock.frame(i * 5000)
    expect(state.secondsLeft).toBe(3)
    expect(tick).toHaveBeenCalledTimes(i)
  }
  const resource = { dispose: vi.fn() }
  bag.own(resource)
  bag.own(resource)
  bag.dispose()
  bag.dispose()
  state.transition('MENU')
  target.dispatchEvent(new Event('restart'))
  expect(state.current).toBe('MENU')
  events.emit('countdown:tick', { secondsLeft: 2 })
  expect(tick).toHaveBeenCalledTimes(50)
  expect(clock.queue.size).toBe(0)
  expect(resource.dispose).toHaveBeenCalledTimes(1)
})

function advance(state: StateMachine, steps: number) {
  for (let i = 0; i < steps; i++) state.fixedUpdate()
}

it('gates input for 360 simulation ticks, freezes both timers and emits GO once', () => {
  const events = new EventBus()
  const state = new StateMachine(events)
  const ticks: number[] = []
  events.on('countdown:tick', event => ticks.push(event.secondsLeft))
  state.transition('MENU')
  state.restart()
  advance(state, 119)
  state.togglePause()
  advance(state, 800)
  expect(ticks).toEqual([3])
  state.togglePause()
  advance(state, 240)
  expect(ticks).toEqual([3, 2, 1])
  expect(state.acceptsInput).toBe(false)
  state.fixedUpdate()
  expect(ticks).toEqual([3, 2, 1, 0])
  expect(state.acceptsInput).toBe(true)
  advance(state, 120)
  state.togglePause()
  advance(state, 800)
  expect(state.drivingSeconds).toBe(1)
  state.togglePause()
  expect(state.current).toBe('DRIVING')
})

const allowed: Record<SessionState, SessionState[]> = {
  BOOT: ['MENU', 'ERROR'],
  MENU: ['LOADING', 'GARAGE', 'ERROR'],
  GARAGE: ['MENU', 'LOADING', 'ERROR'],
  LOADING: ['MENU', 'COUNTDOWN', 'ERROR'],
  COUNTDOWN: ['PAUSED', 'LOADING', 'MENU', 'ERROR'],
  DRIVING: ['RESULTS', 'LOADING', 'PAUSED', 'MENU', 'ERROR'],
  PAUSED: ['DRIVING', 'LOADING', 'MENU', 'ERROR'],
  RESULTS: ['LOADING', 'MENU', 'GARAGE', 'ERROR'],
  ERROR: ['MENU', 'BOOT'],
}

function reach(from: SessionState, dev: boolean) {
  const machine = new StateMachine(new EventBus(), dev)
  if (from === 'BOOT') return machine
  machine.transition('MENU')
  if (from === 'MENU') return machine
  if (from === 'GARAGE' || from === 'ERROR' || from === 'LOADING') {
    machine.transition(from)
    return machine
  }
  machine.restart()
  if (from !== 'COUNTDOWN') advance(machine, 360)
  if (from === 'RESULTS' || from === 'PAUSED') machine.transition(from)
  return machine
}

const states = Object.keys(allowed) as SessionState[]
for (const from of states) {
  for (const to of states) {
    it(from + ' → ' + to, () => {
      const machine = reach(from, true)
      expect(machine.current).toBe(from)
      if (allowed[from].includes(to)) {
        expect(machine.transition(to)).toBe(true)
        expect(machine.current).toBe(to)
      } else {
        expect(() => machine.transition(to)).toThrow('Invalid transition')
        expect(machine.current).toBe(from)
        const production = reach(from, false)
        expect(production.transition(to)).toBe(false)
        expect(production.current).toBe(from)
      }
    })
  }
}

it('cannot bypass GO through a paused countdown', () => {
  const machine = reach('COUNTDOWN', true)
  machine.togglePause()
  expect(() => machine.transition('DRIVING')).toThrow()
  expect(machine.transition('COUNTDOWN')).toBe(true)
})
