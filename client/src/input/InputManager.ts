import type { InputState } from '@night-slide/shared'
import { editing, neutral, PressBuffer } from './controls'
import type { Action, Controls, Device } from './controls'
import { Keyboard } from './keyboard'
import { Gamepads, type PadSnapshot } from './gamepad'
import { TouchControls } from './touch'

export class InputManager {
  private readonly keyboard = new Keyboard()
  private readonly touch = new TouchControls()
  private readonly pads = new Gamepads()
  private readonly presses = {
    reset: new PressBuffer(), pause: new PressBuffer(), camera: new PressBuffer(),
  }
  private device: Device | undefined
  private blurred = false
  private typing = false

  get activeDevice() { return this.device }

  bind(root: HTMLElement, signal: AbortSignal, enabled: () => boolean) {
    const clear = () => this.clear()
    const available = () => enabled() && !document.hidden && !this.blurred && !this.typing
    this.keyboard.bind(signal, available, action => this.activate('keyboard', action))
    this.touch.bind(root, signal, action => {
      if (available()) this.activate('touch', action)
      else this.touch.clear()
    })
    window.addEventListener('blur', () => { this.blurred = true; clear() }, { signal })
    window.addEventListener('focus', () => { this.blurred = false }, { signal })
    window.addEventListener('pointercancel', clear, { capture: true, signal })
    document.addEventListener('visibilitychange', clear, { signal })
    window.matchMedia?.('(orientation: landscape)').addEventListener('change', clear, { signal })
    document.addEventListener('focusin', e => {
      this.typing = editing(e.composedPath()[0] ?? null)
      if (this.typing) clear()
    }, { signal })
    document.addEventListener('focusout', () => { this.typing = false }, { signal })
    window.addEventListener('gamepaddisconnected', e => {
      if (this.pads.disconnect(e.gamepad.index)) this.lostPad()
    }, { signal })
    signal.addEventListener('abort', clear, { once: true })
  }

  private lostPad() {
    if (this.device === 'gamepad') this.clear()
  }

  poll() {
    if (this.blurred || document.hidden || this.typing || editing(document.activeElement)) return
    let pads: (Gamepad | null)[] = []
    try {
      pads = navigator.getGamepads?.() ?? []
    } catch {
      // A permissions policy can disable the API inside an iframe.
      this.lostPad()
    }
    this.pollPads(pads)
  }

  pollPads(pads: readonly (PadSnapshot | null)[]) {
    this.pads.poll(pads, actions => {
      this.activate('gamepad')
      for (const action of actions) this.activate('gamepad', action)
    }, () => this.lostPad())
  }

  activate(device: Device, action?: Action, now = performance.now()) {
    if (device !== this.device) {
      this.clearPresses()
      this.device = device
    }
    if (action) this.presses[action].press(now)
  }

  takePause(now = performance.now()) { return this.presses.pause.take(now) }
  takeCamera(now = performance.now()) { return this.presses.camera.take(now) }

  sample(dt: number, now = performance.now()): InputState {
    const keys = this.keyboard.sample(dt)
    const source: Controls = this.device === 'keyboard' ? keys
      : this.device === 'gamepad' ? this.pads.controls
      : this.device === 'touch' ? this.touch.controls : neutral()
    return {
      ...source, reset: this.presses.reset.take(now), pause: this.takePause(now),
    }
  }

  private clearPresses() {
    for (const buffer of Object.values(this.presses)) buffer.clear()
  }

  clear() {
    this.device = undefined
    this.clearPresses()
    this.keyboard.clear()
    this.touch.clear()
    this.pads.clear()
  }
}
