export const CONFIG = Object.freeze({
  FIXED_DT: 1 / 120,
  sendHz: 20, interpolationMs: 100, extrapolationMs: 250, playerCapacity: 8, publicCapacity: 30,
  heartbeatMs: 5000, timeoutMs: 15000, maxMessage: 2048, messageRate: 40, maxNetworkSpeed: 70,
  MAX_FRAME_DT: 0.25,
  COUNTDOWN_SECONDS: 3,
  MAX_SUB_STEPS: 8,
  SKY_SEED: 0x51de,
  GRID_METRES: 1,
  MAX_PIXEL_RATIO: 2,
  chaseDistance: 6.5, chaseHeight: 2.4, kPos: 6, kYaw: 4, velocityThreshold: 3,
  minFov: 65, maxFov: 78, maxShake: 0.15, shakeSeconds: 0.3,
  maxPitch: Math.PI / 60, maxRoll: Math.PI / 36,
  smokePool: 600, smokeSlip: 8 * Math.PI / 180, smokeSpeed: 5, skidSegments: 2000,
  padDeadzone: 0.12,
  steerExpo: 1.6,
  keySteerAttack: 4,
  keySteerRelease: 6,
  touchRadius: 70,
  pressBuffer: 100,
  triggerDeadzone: 0.05,
  cellSize: 8,
  sampleSpacing: 2,
  checkpointExtra: 2,
  carLength: 4.4,
  carWidth: 1.8,
  restitution: 0.2,
  tangentialLoss: 0.1,
  collisionStep: 0.4,
  stuckSpeed: 0.5,
  stuckSeconds: 3,
  offTrackRespawn: 4,
  idleRpm: 900, redlineRpm: 7500, engineMinHz: 40, engineMaxHz: 200,
  screechStart: 8 * Math.PI / 180, screechFull: 35 * Math.PI / 180,
  audioSmoothing: 0.05, collisionVoices: 4, collisionCooldown: 0.12,
  scoreMinAngle: 12, scoreMaxAngle: 100, scoreMinSpeed: 8, multiplierSeconds: 2,
  maxMultiplier: 5, chainGrace: 1.5, nearDistance: 1.2, nearPoints: 100,
  nearCooldown: 2, lossSpeed: 3, attackSeconds: 120, pointsPerLevel: 5000,
})

/** Mulberry32. Each closure owns its unsigned 32-bit state and yields [0, 1). */
export function createPrng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let bits = Math.imul(state ^ (state >>> 15), state | 1)
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61)
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296
  }
}
