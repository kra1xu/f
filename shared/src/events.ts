import type { Contact, SurfaceId } from './contracts'

export type SessionState = 'BOOT' | 'MENU' | 'GARAGE' | 'LOADING' | 'COUNTDOWN'
  | 'DRIVING' | 'PAUSED' | 'RESULTS' | 'ERROR'

export type GameState = SessionState | 'ready' | 'countdown' | 'running' | 'paused' | 'finished'

export interface GameEvents {
  'state:changed': { previous: GameState, current: GameState }
  'countdown:tick': { secondsLeft: number }
  'vehicle:collision': { contact: Contact, impactSpeed: number }
  'vehicle:reset': { x: number, y: number, z: number, psi: number }
  'track:checkpoint': { index: number, lap: number, elapsed: number }
  'track:finish': { laps: number, elapsed: number, score: number }
  'drift:start': { slipAngle: number, speed: number, surface: SurfaceId }
  'drift:end': { duration: number, distance: number }
  'score:banked': { points: number, total: number }
  'score:lost': { points: number, reason: 'collision' | 'reset' | 'off-track' | 'spin' }
  'settings:changed': { key: string, value: string | number | boolean }
  'ui:click': { action: string }
}

type Listener<T> = (payload: T) => void

/** Synchronous dispatch. Subscription changes take effect on the next emit. */
export class EventBus<Events extends object = GameEvents> {
  private readonly listeners: { [K in keyof Events]?: Set<Listener<Events[K]>> } =
    Object.create(null)

  on<K extends keyof Events>(name: K, listener: Listener<Events[K]>): () => void {
    const group = this.listeners[name] ??= new Set<Listener<Events[K]>>()
    const subscription: Listener<Events[K]> = payload => listener(payload)
    group.add(subscription)
    return () => { group.delete(subscription) }
  }

  emit<K extends keyof Events>(name: K, payload: Events[K]): void {
    const group = this.listeners[name]
    if (group) {
      for (const listener of Array.from(group)) listener(payload)
    }
  }
}
