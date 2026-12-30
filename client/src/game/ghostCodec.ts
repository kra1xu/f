import { GHOST_HZ, GHOST_MAX_TICKS, GHOST_STEP, GHOST_STRIDE, type GhostRun } from './Ghost'

export const GHOST_VERSION = 1
export const GHOST_MAX_BYTES = 256 * 1024
export const ghostKey = (track: string) => 'night-slide.ghost.' + track
const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

// Base64url without padding. Each signed word is stored high byte first on all platforms.
function pack(samples: Int16Array) {
  let bits = 0, count = 0, result = ''
  for (const n of samples) {
    bits = (bits << 16) | (n & 65535)
    count += 16
    while (count >= 6) {
      count -= 6
      result += digits[(bits >>> count) & 63]
    }
  }
  if (count) result += digits[(bits << (6 - count)) & 63]
  return result
}

function unpack(text: string, size: number) {
  if (text.length !== Math.ceil(size * 16 / 6)) return
  const result = new Int16Array(size)
  let bits = 0, count = 0, i = 0
  for (const c of text) {
    const n = digits.indexOf(c)
    if (n < 0) return
    bits = (bits << 6) | n
    count += 6
    if (count >= 16) {
      count -= 16
      result[i++] = bits >>> count
    }
  }
  if (i !== size || (bits & ((1 << count) - 1)) !== 0) return
  return result
}

// Detect accidental changes to the complete header or sample data.
function checksum(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}

function size(ticks: number) {
  return (Math.ceil(ticks / GHOST_STEP) + 1) * GHOST_STRIDE
}
function valid(track: string, model: unknown, ticks: unknown) {
  return /^[\x20-\x7e]{1,100}$/.test(track) &&
    typeof model === 'number' && Number.isInteger(model) && model >= 0 && model <= 2 &&
    typeof ticks === 'number' && Number.isInteger(ticks) && ticks > 0 && ticks <= GHOST_MAX_TICKS
}

function sane(data: Int16Array) {
  for (let i = 0; i < data.length; i += GHOST_STRIDE) {
    if (Math.abs(data[i + 3]!) > 31416 || Math.abs(data[i + 4]!) > 15708 ||
        Math.abs(data[i + 5]!) > 15708 || Math.abs(data[i + 6]!) > 10000 ||
        Math.abs(data[i + 7]!) > 25133) return false
  }
  return true
}

export function encodeGhost(run: GhostRun): string | undefined {
  const { track, model, ticks, samples } = run
  if (!valid(track, model, ticks) || !(samples instanceof Int16Array) ||
      samples.length !== size(ticks) || !sane(samples)) return
  const header = { version: GHOST_VERSION, hz: GHOST_HZ, track, model, ticks, data: pack(samples) }
  const raw = JSON.stringify({ ...header, checksum: checksum(JSON.stringify(header)) })
  return raw.length <= GHOST_MAX_BYTES ? raw : undefined
}

export function decodeGhost(raw: string, expected: string): GhostRun | undefined {
  if (raw.length > GHOST_MAX_BYTES || /[^\x20-\x7e]/.test(raw)) return
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 7) return
    const { version, hz, track, model, ticks, data, checksum: stored } = value as Record<string, unknown>
    if (version !== GHOST_VERSION || hz !== GHOST_HZ || track !== expected ||
        typeof ticks !== 'number' || typeof model !== 'number' || typeof data !== 'string' ||
        !valid(track, model, ticks) || data.length !== Math.ceil(size(ticks) * 16 / 6)) return
    if (stored !== checksum(JSON.stringify({ version, hz, track, model, ticks, data }))) return
    const samples = unpack(data, size(ticks))
    if (samples && sane(samples)) return { track, model, ticks, samples }
  } catch {
    return undefined
  }
}
