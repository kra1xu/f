import { CONFIG } from '@night-slide/shared'
import { editing } from './controls'
import type { Action, Controls } from './controls'

const codes = Object.freeze([
  'KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight', 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown',
  'Space', 'KeyR', 'KeyC', 'Escape', 'KeyP',
])

export class Keyboard {
  private readonly held = new Set<string>()
  private steer = 0

  bind(signal: AbortSignal, enabled: () => boolean, activate: (action?: Action) => void) {
    window.addEventListener('keydown', event => {
      const code = event.code
      if (!enabled() || !codes.includes(code) || event.altKey || event.ctrlKey ||
          event.metaKey || event.isComposing || editing(event.composedPath()[0] ?? null)) return
      event.preventDefault()
      if (event.repeat || this.held.has(code)) return
      this.held.add(code)
      if (code === 'Escape' || code === 'KeyP') activate('pause')
      else if (code === 'KeyR') activate('reset')
      else if (code === 'KeyC') activate('camera')
      else activate()
    }, { signal })
    window.addEventListener('keyup', e => this.held.delete(e.code), { signal })
  }

  sample(dt: number): Controls {
    const down = (a: string, b: string) => Number(this.held.has(a) || this.held.has(b))
    const target = down('KeyA', 'ArrowLeft') - down('KeyD', 'ArrowRight')
    const step = (target ? CONFIG.keySteerAttack : CONFIG.keySteerRelease) * dt
    this.steer += Math.max(-step, Math.min(step, target - this.steer))
    return {
      steer: this.steer,
      throttle: down('KeyW', 'ArrowUp'),
      brake: down('KeyS', 'ArrowDown'),
      handbrake: this.held.has('Space'),
    }
  }

  clear() {
    this.held.clear()
    this.steer = 0
  }
}
