import { CONFIG } from '@night-slide/shared'

export const modes = Object.freeze(['freeDrive', 'scoreAttack', 'timeTrial'] as const)
export type Mode = typeof modes[number]
export type Bests = Record<string, Partial<Record<Mode, number>>>

export function level(totalPoints: number) {
  return Math.floor(Math.sqrt(totalPoints / CONFIG.pointsPerLevel))
}

export function unlocks(totalPoints: number) {
  return ['Rookie', 'Slide artist', 'Line master', 'Night legend'].slice(0, level(totalPoints) + 1)
}

export function isBetter(mode: Mode, value: number, previous?: number) {
  return value > 0 && (previous === undefined || (mode === 'timeTrial' ? value < previous : value > previous))
}
