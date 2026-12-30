import { CONFIG } from '@night-slide/shared'
import { deadzone, neutral, steerCurve } from './controls'
import type { Action, Controls } from './controls'

export type PadSnapshot = Pick<Gamepad, 'buttons' | 'axes' | 'connected' | 'index'>

type PadState = Controls & Record<Action, boolean>

function read(pad: PadSnapshot): PadState {
  const pressed = (i: number) => pad.buttons[i]?.pressed ?? false
  const trigger = (i: number) => deadzone(Math.max(0, pad.buttons[i]?.value ?? 0), CONFIG.triggerDeadzone)
  return {
    steer: steerCurve(deadzone(-(pad.axes[0] ?? 0), CONFIG.padDeadzone)),
    throttle: trigger(7), brake: trigger(6), handbrake: pressed(0),
    reset: pressed(3), camera: pressed(2), pause: pressed(9),
  }
}

export class Gamepads {
  private readonly previous = new Map<number, PadState>()
  private readonly blocked = new Map<number, Set<keyof PadState>>()
  private selected: number | undefined
  controls = neutral()

  disconnect(index: number) {
    this.blocked.delete(index)
    this.previous.delete(index)
    if (this.selected !== index) return false
    this.selected = undefined
    this.controls = neutral()
    return true
  }

  poll(pads: readonly (PadSnapshot | null)[], activate: (actions: Action[]) => void, lost: () => void) {
    const connected = pads.filter((p): p is PadSnapshot => Boolean(p?.connected))
    for (const id of this.previous.keys()) {
      if (!connected.some(p => p.index === id) && this.disconnect(id)) lost()
    }
    for (const pad of connected) {
      const next = read(pad)
      const blocked = this.blocked.get(pad.index)
      if (blocked) {
        for (const key of blocked) {
          if (!next[key]) blocked.delete(key)
          else if (key === 'steer' || key === 'throttle' || key === 'brake') next[key] = 0
          else next[key] = false
        }
      }
      const prev = this.previous.get(pad.index)
      const actions: Action[] = []
      for (const action of ['reset', 'camera', 'pause'] as const) {
        if (next[action] && !prev?.[action]) actions.push(action)
      }
      const moved = (['steer', 'throttle', 'brake'] as const).some(key =>
        next[key] !== 0 && (!prev?.[key] || Math.abs(next[key] - prev[key]) > 0.002))
      if (moved || (next.handbrake && !prev?.handbrake) || actions.length) {
        this.selected = pad.index
        activate(actions)
      }
      if (this.selected === pad.index) {
        const { steer, throttle, brake, handbrake } = next
        this.controls = { steer, throttle, brake, handbrake }
      }
      this.previous.set(pad.index, next)
    }
  }

  clear() {
    // A held control must return to neutral before it can act again.
    for (const [id, pad] of this.previous) {
      const held = this.blocked.get(id) ?? new Set<keyof PadState>()
      for (const key of Object.keys(pad) as (keyof PadState)[]) {
        if (pad[key]) held.add(key)
      }
      this.blocked.set(id, held)
    }
    this.selected = undefined
    this.controls = neutral()
  }
}
