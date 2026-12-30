import { CONFIG, courses } from '@night-slide/shared'
import { decodeGhost, encodeGhost, ghostKey } from './ghostCodec'
import type { GhostRun } from './Ghost'
import { isBetter, modes, unlocks, type Bests, type Mode } from './progression'

export const SAVE_KEY = 'night-slide.save'
export interface StoragePort {
  removeItem?(key: string): void
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface Preferences {
  language?: 'pl' | 'en'
  assist?: boolean
  mode: Mode
  brightness: number
  time: number
  quality: number
  snow: boolean
  reduce: boolean | null
  showCompass: boolean
  showHints: boolean
  model: number
  paint: number
  master: number
  engine: number
  tyre: number
  ui: number
  muted: boolean
}

export interface SaveData {
  version: 2
  settings: Preferences
  unlocks: string[]
  totalPoints: number
  bests: Bests
}

type Status = 'ready' | 'corrupt' | 'newer' | 'unavailable' | 'changed'

function defaults(): SaveData {
  return {
    version: 2, totalPoints: 0, unlocks: unlocks(0), bests: {},
    settings: {
      mode: 'freeDrive', time: 2, quality: 0, brightness: 100, model: 0, paint: 0,
      snow: false, reduce: null, showCompass: true, showHints: true,
      master: .7, engine: .74, tyre: .65, ui: .58, muted: false,
    },
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(v: unknown, max = Number.MAX_SAFE_INTEGER): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max
}

function preferences(value: unknown): value is Preferences {
  if (!object(value)) return false
  return (value.language === undefined || value.language === 'pl' || value.language === 'en') &&
    (value.assist === undefined || typeof value.assist === 'boolean') && modes.some(m => value.mode === m) && integer(value.time, 3) && integer(value.quality, 3) &&
    integer(value.brightness, 150) && integer(value.model, 2) && integer(value.paint, 7) &&
    (value.reduce === null || typeof value.reduce === 'boolean') &&
    ['showCompass', 'showHints', 'snow', 'muted'].every(k => typeof value[k] === 'boolean') &&
    ['master', 'engine', 'tyre', 'ui'].every(k => {
      const n = value[k]
      return typeof n === 'number' && n >= 0 && n <= 1
    })
}

function validTrack(track: string) {
  return track.length > 0 && track.length <= 100 && !(track in Object.prototype)
}

function records(value: unknown): value is Bests {
  if (!object(value)) return false
  return Object.entries(value).every(([track, row]) =>
    validTrack(track) && object(row) && Object.entries(row).every(([key, n]) =>
      modes.some(m => key === m) && typeof n === 'number' && n > 0 &&
      (key === 'timeTrial' ? Number.isFinite(n) : integer(n))))
}

// Version 1 stored points and optional partial preferences. Version 2 uses totalPoints.
function decode(raw: string): SaveData | 'corrupt' | 'newer' {
  const data: unknown = JSON.parse(raw)
  if (!object(data) || !integer(data.version)) return 'corrupt'
  if (data.version > 2) return 'newer'
  if (data.version === 1) {
    if (data.settings !== undefined && !object(data.settings)) return 'corrupt'
    data.totalPoints = data.totalPoints ?? data.points
    data.settings = { ...defaults().settings, ...data.settings }
    if (data.bests === undefined) data.bests = {}
    if (data.unlocks === undefined) data.unlocks = []
  } else if (data.version !== 2) return 'corrupt'
  if (!integer(data.totalPoints) || !preferences(data.settings) || !records(data.bests) ||
      !Array.isArray(data.unlocks) || !data.unlocks.every(v => typeof v === 'string')) return 'corrupt'
  return {
    version: 2, settings: data.settings, totalPoints: data.totalPoints, bests: data.bests,
    unlocks: Array.from(new Set([...data.unlocks, ...unlocks(data.totalPoints)])),
  }
}

export class SaveStore {
  private readonly ghosts = new Map<string, GhostRun>()
  private snapshot = defaults()
  private original: string | null = null
  private state: Status = 'ready'

  constructor(private readonly storage: () => StoragePort, legacy?: Partial<Preferences>) {
    try {
      this.original = storage().getItem(SAVE_KEY)
      if (this.original === null) {
        const merged = { ...this.snapshot.settings, ...legacy }
        if (preferences(merged)) this.snapshot.settings = merged
        return
      }
      this.state = 'corrupt'
      const result = decode(this.original)
      if (typeof result === 'string') this.state = result
      else {
        this.snapshot = result
        this.state = 'ready'
      }
    } catch {
      if (this.original === null) this.state = 'unavailable'
    }
  }

  get status() { return this.state }
  get data(): Readonly<SaveData> { return this.snapshot }

  private persist() {
    if (this.state !== 'ready') return
    try {
      const storage = this.storage()
      if (storage.getItem(SAVE_KEY) !== this.original) {
        this.state = 'changed'
        return
      }
      const raw = JSON.stringify(this.snapshot)
      storage.setItem(SAVE_KEY, raw)
      this.original = raw
    } catch {
      this.state = 'unavailable'
    }
  }

  configure(patch: Partial<Preferences>) {
    const next = { ...this.snapshot.settings, ...patch }
    if (!preferences(next)) return
    this.snapshot.settings = next
    this.persist()
  }

  record(track: string, mode: Mode, earned: number, result?: number) {
    if (!validTrack(track) || !integer(earned) || !integer(this.snapshot.totalPoints + earned)) return
    const row = this.snapshot.bests[track] ?? {}
    const better = result !== undefined && Number.isFinite(result) &&
      (mode === 'timeTrial' || integer(result)) && isBetter(mode, result, row[mode])
    if (!earned && !better) return
    this.snapshot.totalPoints += earned
    this.snapshot.unlocks = Array.from(new Set([...this.snapshot.unlocks, ...unlocks(this.snapshot.totalPoints)]))
    if (better) {
      row[mode] = result
      this.snapshot.bests[track] = row
    }
    this.persist()
  }

  ghostFor(track: string): GhostRun | undefined {
    if (!validTrack(track)) return
    const cached = this.ghosts.get(track)
    try {
      const raw = this.storage().getItem(ghostKey(track))
      const disk = raw === null ? undefined : decodeGhost(raw, track)
      if (disk && (!cached || disk.ticks < cached.ticks)) {
        this.ghosts.set(track, disk)
        return disk
      }
    } catch {
      return cached
    }
    return cached
  }

  keepGhost(run: GhostRun): 'saved' | 'temporary' | 'skipped' {
    const { track, ticks } = run
    if (!validTrack(track)) return 'skipped'
    const best = this.snapshot.bests[track]?.timeTrial
    const current = this.ghostFor(track)
    if ((best !== undefined && ticks * CONFIG.FIXED_DT > best + 1e-9) ||
        (current && ticks >= current.ticks)) return 'skipped'
    const raw = encodeGhost(run)
    if (!raw) return 'skipped'
    this.ghosts.set(track, run)
    if (this.state !== 'ready') return 'temporary'
    try {
      const storage = this.storage()
      const key = ghostKey(track)
      const stored = storage.getItem(key)
      if (stored !== null) {
        const previous = decodeGhost(stored, track)
        if (!previous) return 'temporary'
        if (previous.ticks <= ticks) {
          this.ghosts.set(track, previous)
          return 'skipped'
        }
      }
      if (storage.getItem(SAVE_KEY) !== this.original || storage.getItem(key) !== stored) return 'temporary'
      storage.setItem(key, raw)
      return 'saved'
    } catch {
      return 'temporary'
    }
  }

  /** Only the explicitly confirmed reset command may replace a protected save. */
  reset() {
    const clean = defaults()
    try {
      const raw = JSON.stringify(clean)
      const storage = this.storage()
      storage.setItem(SAVE_KEY, raw)
      const tracks = new Set([...courses, ...Object.keys(this.snapshot.bests), ...this.ghosts.keys()])
      this.ghosts.clear()
      for (const track of tracks) storage.removeItem?.(ghostKey(track))
      this.original = raw
      this.state = 'ready'
      this.snapshot = clean
      return true
    } catch {
      this.state = 'unavailable'
      return false
    }
  }
}
