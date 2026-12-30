import { CONFIG } from '@night-slide/shared'
import type { System } from '@night-slide/shared'

type Clock = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>

export class GameLoop {
  private previous: number | undefined
  private accumulator = 0
  private pending: number | undefined
  private paused = false
  private disposed = false

  constructor(
    private readonly target: Pick<System, 'fixedUpdate' | 'update'> & { poll?(): void },
    private readonly clock: Clock = window,
  ) {}

  start(): void {
    if (!this.disposed && this.pending === undefined) {
      this.pending = this.clock.requestAnimationFrame(this.frame)
    }
  }

  restart(): void {
    this.previous = undefined
    this.accumulator = 0
    this.paused = false
    this.start()
  }

  setPaused(value: boolean): void {
    if (this.paused === value) return
    this.paused = value
    this.previous = undefined
  }

  private readonly frame = (now: number): void => {
    if (this.disposed) return
    this.pending = undefined
    this.start()
    this.target.poll?.()
    if (this.paused || this.disposed) return
    const elapsed = (now - (this.previous ?? now)) / 1000
    this.previous = now
    const dt = Math.min(CONFIG.MAX_FRAME_DT, Math.max(0, elapsed))
    this.accumulator += dt
    let steps = 0
    // Allow for sub-picosecond rounding at exact frame boundaries.
    while (this.accumulator + 1e-12 >= CONFIG.FIXED_DT) {
      this.accumulator = Math.max(0, this.accumulator - CONFIG.FIXED_DT)
      this.target.fixedUpdate?.(CONFIG.FIXED_DT)
      if (this.disposed || this.paused || this.previous === undefined) return
      if (++steps === CONFIG.MAX_SUB_STEPS) {
        this.accumulator = 0
        break
      }
    }
    this.target.update?.(dt, this.accumulator / CONFIG.FIXED_DT)
  }

  dispose(): void {
    this.disposed = true
    if (this.pending !== undefined) this.clock.cancelAnimationFrame(this.pending)
    this.pending = undefined
  }
}
