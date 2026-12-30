import { CONFIG } from '@night-slide/shared'
import type { EventBus, SessionState } from '@night-slide/shared'

const transitions: Record<SessionState, readonly SessionState[]> = {
  BOOT: ['MENU', 'ERROR'],
  MENU: ['GARAGE', 'LOADING', 'ERROR'],
  GARAGE: ['MENU', 'LOADING', 'ERROR'],
  LOADING: ['COUNTDOWN', 'MENU', 'ERROR'],
  COUNTDOWN: ['DRIVING', 'PAUSED', 'LOADING', 'MENU', 'ERROR'],
  DRIVING: ['PAUSED', 'RESULTS', 'LOADING', 'MENU', 'ERROR'],
  PAUSED: ['COUNTDOWN', 'DRIVING', 'LOADING', 'MENU', 'ERROR'],
  RESULTS: ['MENU', 'GARAGE', 'LOADING', 'ERROR'],
  ERROR: ['BOOT', 'MENU'],
}

const hz = Math.round(1 / CONFIG.FIXED_DT)

export class StateMachine {
  private state: SessionState = 'BOOT'
  private suspended: 'COUNTDOWN' | 'DRIVING' = 'COUNTDOWN'
  private remaining = 0
  private elapsed = 0

  constructor(private readonly events: EventBus, private readonly dev = import.meta.env.DEV) {}

  get current(): SessionState { return this.state }
  get acceptsInput(): boolean { return this.state === 'DRIVING' }
  get secondsLeft(): number { return Math.ceil(this.remaining / hz) }
  get drivingSeconds(): number { return this.elapsed / hz }

  transition(next: SessionState): boolean {
    const previous = this.state
    const wrongResume = previous === 'PAUSED' &&
      (next === 'DRIVING' || next === 'COUNTDOWN') && next !== this.suspended
    const earlyGo = previous === 'COUNTDOWN' && next === 'DRIVING' && this.remaining > 0
    if (!transitions[previous].includes(next) || wrongResume || earlyGo) {
      if (this.dev) throw new Error('Invalid transition ' + previous + ' → ' + next)
      return false
    }
    if (next === 'PAUSED' && (previous === 'COUNTDOWN' || previous === 'DRIVING')) {
      this.suspended = previous
    }
    if (next === 'LOADING') {
      this.elapsed = 0
      this.remaining = CONFIG.COUNTDOWN_SECONDS * hz
    }
    this.state = next
    this.events.emit('state:changed', { previous, current: next })
    if (next === 'COUNTDOWN' && previous === 'LOADING') {
      this.events.emit('countdown:tick', { secondsLeft: this.secondsLeft })
    }
    return true
  }

  restart(): void {
    if (this.transition('LOADING')) this.transition('COUNTDOWN')
  }

  togglePause(): void {
    if (this.state === 'PAUSED') this.transition(this.suspended)
    else if (this.state === 'DRIVING' || this.state === 'COUNTDOWN') this.transition('PAUSED')
  }

  fixedUpdate(): void {
    if (this.state === 'DRIVING') this.elapsed++
    if (this.state !== 'COUNTDOWN') return
    this.remaining--
    if (this.remaining % hz !== 0) return
    if (this.remaining === 0) this.transition('DRIVING')
    this.events.emit('countdown:tick', { secondsLeft: this.secondsLeft })
  }
}
