import { CONFIG } from '@night-slide/shared'
import type { InputState } from '@night-slide/shared'

export interface FeelHooks {
  cameraImpulse(strength: number): void
  fovBoost(amount: number): void
}

export type Device = 'keyboard' | 'touch' | 'gamepad'
export type Controls = Omit<InputState, 'reset' | 'pause'>
export type Action = 'reset' | 'pause' | 'camera'

export function neutral(): Controls {
  return { steer: 0, throttle: 0, brake: 0, handbrake: false }
}

export function deadzone(value: number, threshold: number): number {
  if (!Number.isFinite(value) || Math.abs(value) <= threshold || threshold >= 1) return 0
  return Math.sign(value) * (Math.min(1, Math.abs(value)) - threshold) / (1 - threshold)
}

export function steerCurve(value: number): number {
  const x = deadzone(value, 0)
  return Math.sign(x) * Math.abs(x) ** CONFIG.steerExpo
}

export class PressBuffer {
  private readonly queue: number[] = []

  press(now: number): void {
    this.expire(now)
    this.queue.push(now + CONFIG.pressBuffer)
  }

  private expire(now: number): void {
    while (this.queue[0] !== undefined && this.queue[0] < now) this.queue.shift()
  }

  take(now: number): boolean {
    this.expire(now)
    return this.queue.shift() !== undefined
  }

  clear(): void { this.queue.length = 0 }
}

export function editing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('input, textarea, select, [role="textbox"]')))
}
