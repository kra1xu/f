import { CONFIG } from '@night-slide/shared'
import { neutral, steerCurve } from './controls'
import type { Action } from './controls'

export class TouchControls {
  readonly controls = neutral()
  private readonly owners = new Map<number, HTMLElement>()

  bind(root: HTMLElement, signal: AbortSignal, activate: (action?: Action) => void) {
    const move = (event: PointerEvent) => {
      const el = this.owners.get(event.pointerId)
      if (el?.dataset.control !== 'steer') return
      const rect = el.getBoundingClientRect()
      const offset = (rect.left + rect.width / 2 - event.clientX) / CONFIG.touchRadius
      this.controls.steer = steerCurve(offset)
      el.style.setProperty('--shift', -Math.max(-1, Math.min(1, offset)) * CONFIG.touchRadius + 'px')
      activate()
    }
    root.addEventListener('pointerdown', event => {
      if (!(event.target instanceof Element) || event.button !== 0) return
      const el = event.target.closest<HTMLElement>('[data-control]')
      if (!el || Array.from(this.owners.values()).includes(el)) return
      event.preventDefault()
      el.setPointerCapture(event.pointerId)
      this.owners.set(event.pointerId, el)
      el.classList.add('pressed')
      const key = el.dataset.control
      if (key === 'steer') return move(event)
      if (key === 'reset' || key === 'camera') return activate(key)
      if (key === 'handbrake') this.controls.handbrake = true
      if (key === 'brake' || key === 'throttle') this.controls[key] = 1
      activate()
    }, { signal })
    root.addEventListener('pointermove', move, { signal })
    root.addEventListener('pointerup', e => this.release(e.pointerId), { signal })
    root.addEventListener('lostpointercapture', e => this.release(e.pointerId), { signal })
  }

  private release(id: number) {
    const el = this.owners.get(id)
    if (!el) return
    this.owners.delete(id)
    const key = el.dataset.control
    if (key === 'steer' || key === 'brake' || key === 'throttle') this.controls[key] = 0
    if (key === 'handbrake') this.controls.handbrake = false
    el.classList.remove('pressed')
    el.style.removeProperty('--shift')
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
  }

  clear() {
    for (const id of this.owners.keys()) this.release(id)
  }
}
