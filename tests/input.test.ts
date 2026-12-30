import { afterEach, expect, it, vi } from 'vitest'
import { CONFIG, validInput } from '@night-slide/shared'
import { deadzone, PressBuffer, steerCurve } from '../client/src/input/controls'
import type { PadSnapshot } from '../client/src/input/gamepad'
import { InputManager } from '../client/src/input/InputManager'

afterEach(() => { vi.unstubAllGlobals() })

const dt = CONFIG.FIXED_DT
function pad(axis: number, gas = 0, button = -1): PadSnapshot {
  return {
    index: 0, connected: true, axes: [axis],
    buttons: Array.from({ length: 10 }, (_, i) => ({
      value: i === 7 ? gas : Number(i === button), pressed: i === button, touched: false,
    })),
  }
}

it('rescales both signs past the deadzone and preserves full lock', () => {
  for (const sign of [1, -1]) {
    expect(deadzone(0.12 * sign, 0.12)).toBe(0)
    expect(deadzone(0.56 * sign, 0.12)).toBeCloseTo(0.5 * sign)
    expect(deadzone(2 * sign, 0.12)).toBe(sign)
    expect(steerCurve(0.5 * sign)).toBeCloseTo(sign * 0.5 ** 1.6)
  }
  expect(steerCurve(NaN)).toBe(0)
})

it('expires at 100ms, consumes once and preserves separate quick presses', () => {
  const b = new PressBuffer()
  b.press(0)
  expect(b.take(100)).toBe(true)
  expect(b.take(100)).toBe(false)
  b.press(200)
  expect(b.take(301)).toBe(false)
  b.press(400)
  b.press(425)
  expect([b.take(430), b.take(431), b.take(432)]).toEqual([true, true, false])
})

it('merges by latest activity without an idle or held pad stealing ownership', () => {
  const input = new InputManager()
  input.activate('keyboard', 'reset', 10)
  input.pollPads([pad(0.12, 0.05)])
  expect(input.activeDevice).toBe('keyboard')
  expect(input.sample(dt, 25).reset).toBe(true)
  input.pollPads([pad(-0.56, 0.525)])
  const state = input.sample(dt)
  expect(validInput(state)).toBe(true)
  expect(state.steer).toBeCloseTo(0.5 ** 1.6)
  expect(state.throttle).toBeCloseTo(0.5)
  input.activate('touch', 'camera')
  input.pollPads([pad(-0.56, 0.525)])
  expect(input.activeDevice).toBe('touch')
  expect(input.takeCamera()).toBe(true)
  expect(input.sample(dt).throttle).toBe(0)
  input.pollPads([pad(1, 0.9)])
  expect(input.activeDevice).toBe('gamepad')
  expect(input.sample(dt).steer).toBe(-1)
  input.pollPads([null])
  expect(input.activeDevice).toBeUndefined()
  expect(input.sample(dt).throttle).toBe(0)
})

it('does not re-fire held pad buttons across frames or pause transitions', () => {
  const input = new InputManager()
  for (const [action, button] of [['pause', 9], ['reset', 3]] as const) {
    input.pollPads([pad(0, 0, button)])
    expect(input.sample(dt)[action]).toBe(true)
    input.clear()
    input.pollPads([pad(0, 0, button)])
    expect(input.sample(dt)[action]).toBe(false)
    input.pollPads([pad(0)])
  }
})

function keyboard() {
  const win = new EventTarget()
  const doc = new EventTarget()
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('HTMLElement', class {})
  const input = new InputManager()
  const controller = new AbortController()
  input.bind(new EventTarget() as HTMLElement, controller.signal, () => true)
  const key = (code: string, type = 'keydown', repeat = false) => {
    win.dispatchEvent(Object.assign(new Event(type), { code, repeat }))
  }
  return { input, key, win, doc, controller }
}

it('ramps by seconds and ignores repeat for reset, pause and camera', () => {
  const { input, key } = keyboard()
  key('KeyA')
  key('KeyW')
  key('Space')
  expect(input.sample(0.1)).toMatchObject({ steer: 0.4, throttle: 1, handbrake: true })
  key('KeyA', 'keyup')
  expect(input.sample(0.05).steer).toBeCloseTo(0.1)
  for (const code of ['KeyR', 'Escape', 'KeyC']) {
    key(code)
    key(code)
    key(code, 'keydown', true)
  }
  expect(input.sample(dt)).toMatchObject({ reset: true, pause: true })
  expect(input.sample(dt)).toMatchObject({ reset: false, pause: false })
  expect([input.takeCamera(), input.takeCamera()]).toEqual([true, false])
})

it.each(['blur', 'pointercancel', 'visibilitychange'])('clears held and buffered input on %s', type => {
  const { input, key, win, doc, controller } = keyboard()
  key('ArrowRight')
  key('KeyW')
  key('Space')
  input.sample(0.2)
  key('KeyR')
  key('Escape')
  const target = type === 'visibilitychange' ? doc : win
  target.dispatchEvent(new Event(type))
  win.dispatchEvent(new Event('focus'))
  key('KeyW', 'keydown', true)
  expect(input.sample(dt)).toEqual({
    steer: 0, throttle: 0, brake: 0, handbrake: false, reset: false, pause: false,
  })
  controller.abort()
  key('KeyW')
  expect(input.sample(dt).throttle).toBe(0)
})

it('requires a released trigger after clearing even if a different pad button activates', () => {
  const input = new InputManager()
  input.pollPads([pad(0, 0.9)])
  input.clear()
  input.pollPads([pad(0, 0.85, 0)])
  expect(input.sample(dt)).toMatchObject({ throttle: 0, handbrake: true })
  input.pollPads([pad(0)])
  input.pollPads([pad(0, 1)])
  expect(input.sample(dt).throttle).toBe(1)
})
