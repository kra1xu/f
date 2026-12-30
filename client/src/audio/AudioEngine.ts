import type { EventBus, SurfaceId, VehicleState } from '@night-slide/shared'
import { DisposalBag } from '../core/Lifecycle'
import { Mixer } from './Mixer'
import { readSettings, saveSettings, type AudioSettings, type Bus } from './settings'
import { unit } from './sound'

export class AudioEngine {
  private readonly bag = new DisposalBag()
  private readonly settings: AudioSettings
  private context: AudioContext | undefined
  private mixer: Mixer | undefined
  private driving = false
  private countdown = false
  private hidden = false
  private failed = false
  private pending = false

  constructor(private readonly events: EventBus, private readonly profile?: Readonly<AudioSettings>) {
    const { master, engine, tyre, ui, muted } = profile ?? readSettings()
    this.settings = { master, engine, tyre, ui, muted }
    this.bag.own(events.on('state:changed', ({ current }) => {
      this.driving = current === 'DRIVING'
      this.countdown = current === 'COUNTDOWN'
      if (!this.driving) this.mixer?.silence()
    }))
    this.bag.own(events.on('vehicle:reset', () => this.mixer?.silence()))
    this.bag.own(events.on('vehicle:collision', ({ impactSpeed }) => {
      if (this.driving && this.audible) this.mixer?.collision(impactSpeed)
    }))
    this.bag.own(events.on('countdown:tick', ({ secondsLeft }) => {
      if ((this.countdown || this.driving) && this.audible) this.mixer?.countdown(secondsLeft)
    }))
    this.bag.own(events.on('ui:click', () => {
      if (this.audible) this.mixer?.uiClick()
    }))
  }

  get levels(): Readonly<AudioSettings> { return this.settings }
  private get audible() {
    return !this.hidden && !this.settings.muted && this.context?.state === 'running'
  }

  /** Called synchronously by the page's trusted gesture handlers. */
  activate() {
    if (this.failed || this.hidden || this.pending || this.bag.signal.aborted) return
    try {
      if (!this.context) {
        if (typeof AudioContext !== 'function') return
        this.context = new AudioContext()
        this.mixer = new Mixer(this.context)
        this.mixer.mix(this.settings, this.hidden)
      }
      if (this.context.state !== 'running' && this.context.state !== 'closed') {
        this.pending = true
        const done = () => { this.pending = false }
        void this.context.resume().then(done, done)
      }
    } catch {
      this.failed = true
      this.close()
    }
  }

  private close() {
    const context = this.context
    this.context = undefined
    this.mixer = undefined
    if (!context || context.state === 'closed') return
    try {
      void context.close().catch(() => undefined)
    } catch {
      // A revoked context may already be unavailable.
    }
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden
    if (hidden) this.mixer?.silence()
    this.mixer?.mix(this.settings, hidden)
  }

  setMuted(muted: boolean) {
    this.settings.muted = muted
    if (muted) this.mixer?.silence()
    this.changed('muted', muted)
  }

  setVolume(bus: Bus, value: number) {
    this.settings[bus] = unit(value)
    this.changed(bus, this.settings[bus])
  }

  private changed(key: string, value: number | boolean) {
    this.mixer?.mix(this.settings, this.hidden)
    if (!this.profile) saveSettings(this.settings)
    this.events.emit('settings:changed', { key: 'audio.' + key, value })
  }

  update(state: Readonly<VehicleState>, throttle: number, surface: SurfaceId) {
    if (this.driving && this.audible) this.mixer?.drive(state, throttle, surface)
  }

  dispose() {
    this.bag.dispose()
    this.close()
  }
}
