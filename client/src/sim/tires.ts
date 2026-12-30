import { bodyAxes } from '@night-slide/shared'
import type { InputState, VehicleState, WorldQuery } from '@night-slide/shared'
import type { VehicleTuning } from './tuning'

function axle(limit: number, requested: number, lateral: number) {
  const fx = Math.max(-limit, Math.min(limit, requested))
  const capacity = Math.sqrt(Math.max(0, limit * limit - fx * fx))
  return { fx, fy: capacity * lateral }
}

/** Resolve front and rear tire forces in newtons, with signed body-axis drive. */
export function tireForces(
  state: Readonly<VehicleState>, input: Readonly<InputState>, world: WorldQuery,
  t: Readonly<VehicleTuning>, rearGrip: number, dt: number, gradeForce = 0,
) {
  const { x, z, psi, vx, vy, yawRate: r, steerAngle: delta } = state
  const { a, b, m, B, C } = t
  const { forward } = bodyAxes(psi)
  const frontSurface = world.sample(x + forward.x * a, z + forward.z * a).surface
  const rearSurface = world.sample(x - forward.x * b, z - forward.z * b).surface
  const muF = t.muFront * t.surfaceMu[frontSurface]
  const muR = t.muRear * t.surfaceMu[rearSurface]

  const v = Math.abs(vx)
  const direction = vx < 0 ? -1 : 1
  // In reverse, the wheel's rolling direction is reflected about the lateral axis.
  const alphaF = Math.atan2(vy + a * r, v) - direction * delta
  const alphaR = Math.atan2(vy - b * r, v)
  const lateralF = -Math.sin(C * Math.atan(B * alphaF))
  const lateralR = -Math.sin(C * Math.atan(B * alphaR)) * rearGrip

  const drive = (state.gear < 0 ? -1 : 1) * input.throttle
    * Math.min(t.driveForce, t.drivePower / Math.max(v, 1))
  const drag = vx * (t.quadraticDrag * v + t.linearDrag)
  // Stop at zero when the remaining momentum is smaller than one brake impulse.
  const coast = (dt > 0 ? vx * m / dt : 0) + drive - drag + gradeForce
  const brake = Math.sign(coast) * Math.min(Math.abs(coast), t.brakeForce * input.brake)
  const requestedF = -brake * t.frontBrakeBias
  const requestedR = drive - brake * (1 - t.frontBrakeBias)

  const weight = m * 9.81
  const length = a + b
  const sin = Math.sin(delta)
  // Solve the coupling between longitudinal force and axle load without a
  // previous-frame acceleration cache. Transfer is positive under acceleration.
  function resolve(net: number) {
    const loadF = Math.min(weight, Math.max(0, (weight * b - net * t.cgHeight) / length))
    const loadR = weight - loadF
    const front = axle(muF * loadF, requestedF, lateralF)
    const rear = axle(muR * loadR, requestedR, lateralR)
    const fx = front.fx + rear.fx - drag
    return { front, rear, loadF, loadR, fx, net: fx - front.fy * sin }
  }
  let forces = resolve(drive - brake - drag)
  for (let i = 0; i < 4; i++) {
    const next = resolve(forces.net)
    if (Math.abs(next.net - forces.net) < 0.01) return next
    forces = next
  }
  return forces
}
