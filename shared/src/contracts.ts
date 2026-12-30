/** Normalized control values. Validate at the input boundary with validInput. */
export interface InputState {
  steer: number // [-1, 1], positive turns left
  throttle: number // [0, 1]
  brake: number // [0, 1]
  handbrake: boolean
  reset: boolean
  pause: boolean
}

export function validInput(input: InputState): boolean {
  return input.steer >= -1 && input.steer <= 1
    && input.throttle >= 0 && input.throttle <= 1
    && input.brake >= 0 && input.brake <= 1
}

/** Metres, seconds, radians. Y is up. Body axes are forward and left. */
export interface VehicleState {
  x: number
  y: number
  z: number
  psi: number
  vx: number
  vy: number
  yawRate: number
  steerAngle: number
  rpm: number
  gear: number
  slipAngle: number
  drifting: boolean
}

export function bodyAxes(psi: number) {
  const c = Math.cos(psi)
  const s = Math.sin(psi)
  return {
    forward: { x: c, y: 0, z: -s },
    left: { x: -s, y: 0, z: -c },
  }
}

export type SurfaceId = 'asphalt' | 'wet' | 'snow' | 'grass'

export interface SurfaceSample {
  height: number
  pitch: number
  /** Forward heading of the grade. Bank is positive when the left edge rises. */
  heading?: number
  bank: number
  surface: SurfaceId
  onTrack: boolean
}

/** Centred footprint. Length follows forward, width follows left. */
export interface OrientedBox {
  x: number
  z: number
  psi: number
  halfLength: number
  halfWidth: number
}

export interface Contact {
  nx: number
  nz: number
  depth: number
  px: number
  pz: number
}

export interface WorldQuery {
  sample(x: number, z: number): SurfaceSample
  collide(box: OrientedBox): Contact[]
}

export interface System {
  fixedUpdate?(dt: number): void
  update?(dt: number, alpha: number): void
  dispose(): void
}
