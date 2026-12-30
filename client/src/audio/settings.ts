import { unit } from './sound'

export const buses = Object.freeze(['master', 'engine', 'tyre', 'ui'] as const)
export type Bus = typeof buses[number]
export type AudioSettings = Record<Bus, number> & { muted: boolean }

const key = 'night-slide.audio.v1'

export function readSettings(): AudioSettings {
  const result = { master: .7, engine: .74, tyre: .65, ui: .58, muted: false }
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (data && typeof data === 'object') {
      const stored = data as Record<string, unknown>
      for (const bus of buses) {
        const value = stored[bus]
        if (typeof value === 'number' && Number.isFinite(value)) result[bus] = unit(value)
      }
      result.muted = stored.muted === true
    }
  } catch {
    // Private storage may be blocked or the saved JSON may be damaged.
  }
  return result
}

export function saveSettings(settings: AudioSettings) {
  try {
    localStorage.setItem(key, JSON.stringify(settings))
  } catch {
    // Keep the in-session mix when storage is disabled.
  }
}
