import { GhostRecorder, sampleGhost, type GhostPose, type GhostRun } from './Ghost'
import { CONFIG } from '@night-slide/shared'
import type { EventBus, VehicleState } from '@night-slide/shared'
import type { TrackWorld } from '../world/TrackWorld'
import { ScoreSystem } from './ScoreSystem'
import type { SaveStore } from './SaveStore'
import type { Mode } from './progression'

const limit = Math.round(CONFIG.attackSeconds / CONFIG.FIXED_DT)

export class GameSession {
  private playback: GhostRun | undefined
  private playbackEnded = false
  private recording: GhostRecorder | undefined
  private readonly pose: GhostPose = { x:0, y:0, z:0, psi:0, pitch:0, roll:0, steer:0, spin:0 }
  private rewind = false
  private outcome: 'saved' | 'temporary' | 'skipped' | 'limit' | undefined
  private readonly unsub: (() => void)[]
  private ticks = 0
  private credited = 0
  private running = false
  private finished = false
  private lap = false
  private solo = true
  private track = ''
  private selected: Mode = 'freeDrive'
  private scoring: ScoreSystem | undefined

  constructor(private readonly events: EventBus, private readonly save: SaveStore) {
    this.unsub = [
      events.on('state:changed', ({ current }) => {
        if (current === 'RESULTS' && this.running) this.finish()
        this.running = current === 'DRIVING' && !this.finished
        if (current === 'MENU' || current === 'LOADING' || current === 'ERROR') {
          this.playback = this.recording = undefined
          this.scoring?.dispose()
        }
      }),
      events.on('vehicle:reset', () => {
        if (!this.running || !this.recording) return
        this.ticks = 0
        this.lap = this.running = false
        this.rewind = true
        this.playbackEnded = false
        this.recording = undefined
        if (this.playback) sampleGhost(this.playback, 0, this.pose)
      }),
      events.on('track:finish', () => {
        if (this.running && this.selected === 'timeTrial') this.lap = true
      }),
    ]
  }

  start(world: TrackWorld, mode: Mode, authority: 'solo' | 'multiplayer' = 'solo') {
    this.scoring?.dispose()
    this.track = world.data.name
    this.selected = mode
    this.solo = authority === 'solo'
    this.finished = this.running = this.lap = false
    this.ticks = this.credited = 0
    this.rewind = false
    this.playbackEnded = false
    this.outcome = undefined
    const trial = this.solo && mode === 'timeTrial'
    this.playback = trial ? this.save.ghostFor(this.track) : undefined
    if (this.playback) sampleGhost(this.playback, 0, this.pose)
    this.recording = trial ? new GhostRecorder(world, this.save.data.settings.model) : undefined
    this.scoring = new ScoreSystem(this.events, world, authority)
  }

  get restartRequested() { return this.rewind }
  get ghostModel() { return this.playback?.model }
  get ghostSeconds() { return this.playback && this.playback.ticks * CONFIG.FIXED_DT }
  get ghostResult() { return this.outcome }

  ghostPose(alpha: number): Readonly<GhostPose> | undefined {
    if (!this.playback || this.finished) return
    if (!this.running) return this.playbackEnded ? undefined : this.pose
    // Match interpolation between the player's previous and current fixed snapshots.
    const tick = Math.max(0, this.ticks - 1 + alpha)
    this.playbackEnded = tick > this.playback.ticks
    if (this.playbackEnded) return
    return sampleGhost(this.playback, tick, this.pose)
  }

  get mode() { return this.selected }
  get score() { return this.scoring }
  get elapsed() { return this.ticks * CONFIG.FIXED_DT }
  get remaining() { return Math.max(0, (limit - this.ticks) * CONFIG.FIXED_DT) }
  get complete() {
    return this.mode === 'freeDrive' || (this.mode === 'scoreAttack' ? this.ticks >= limit : this.lap)
  }

  private credit(final: boolean) {
    if (!this.solo || !this.scoring) return
    const points = this.scoring.banked
    const delta = points - this.credited
    if (!delta && !final) return
    this.credited = points
    const best = this.mode === 'freeDrive' || (final && this.complete)
      ? this.mode === 'timeTrial' ? this.elapsed : points
      : undefined
    this.save.record(this.track, this.mode, delta, best)
  }

  private finish(car?: Readonly<VehicleState>) {
    if (this.finished) return
    this.finished = true
    this.running = false
    if (this.complete) this.scoring?.finish()
    this.credit(true)
    if (this.recording && car && this.lap) {
      const run = this.recording.finish(car)
      this.outcome = run ? this.save.keepGhost(run) : 'limit'
    }
    this.recording = undefined
    this.scoring?.dispose()
  }

  /** Exactly one call after physics and TrackRun per driving tick. True requests RESULTS. */
  fixedUpdate(previous: Pick<VehicleState, 'x' | 'z'>, car: Readonly<VehicleState>) {
    if (!this.running || this.finished) return false
    this.ticks++
    this.recording?.fixedUpdate(car)
    if (this.mode !== 'timeTrial') this.scoring?.fixedUpdate(previous, car)
    if (this.mode !== 'freeDrive' && this.complete) {
      this.finish(car)
      return true
    }
    this.credit(false)
    return false
  }

  dispose() {
    this.playback = this.recording = undefined
    this.running = false
    this.scoring?.dispose()
    for (const off of this.unsub) off()
  }
}
