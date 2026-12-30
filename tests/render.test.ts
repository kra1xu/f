import { expect, it } from 'vitest'
import { CONFIG } from '@night-slide/shared'
import { DisposalBag } from '../client/src/core/Lifecycle'
import { createVehicleState } from '../client/src/sim/vehicle'
import { CameraRig, rayFraction } from '../client/src/render/CameraRig'
import { BodyMotion, arc, interpolate } from '../client/src/render/motion'
import { QualityManager } from '../client/src/render/QualityManager'
import { Effects, sliding } from '../client/src/render/Effects'
import { createCoupe, models, paints } from '../client/src/render/coupe'
import type { Wall } from '../client/src/world/TrackData'

const pi = Math.PI
const empty: Wall[] = []

it.each([30, 144])('interpolates steady 120 Hz motion without repeated frames at %i Hz', hz => {
  const view = new CameraRig()
  view.setMode('chase')
  const s = createVehicleState()
  let last = 0
  for (let frame = 0; frame < hz * 4; frame++) {
    const clock = frame * 120 / hz
    const tick = Math.floor(clock)
    const a = Object.freeze({ ...createVehicleState(), vx: 30, x: tick * .25 })
    const b = Object.freeze({ ...a, x: a.x + .25 })
    interpolate(s, a, b, clock - tick)
    view.update(Object.freeze({ ...s }), empty, 1 / hz, 0)
    const x = view.camera.position.x
    if (frame) expect(x - last).toBeCloseTo(30 / hz, 9)
    expect(s.x - x).toBeCloseTo(6.5)
    expect(view.camera.position.y).toBeCloseTo(2.4)
    last = x
  }
})

it('crosses the heading seam by the short arc and snaps immediately after teleport', () => {
  const a = Object.freeze({ ...createVehicleState(), psi: pi - .01, vx: 20 })
  const b = Object.freeze({ ...a, psi: -pi + .01 })
  expect(interpolate(createVehicleState(), a, b, .5).psi).toBeCloseTo(pi)
  const rig = new CameraRig()
  rig.setMode('chase')
  rig.update(a, empty, 1 / 60, 0)
  const before = rig.camera.position.clone()
  rig.update(b, empty, 1 / 60, 0)
  expect(rig.camera.position.distanceTo(before)).toBeLessThan(.02)
  rig.snap()
  rig.update({ ...b, x: 120, psi: 0, vx: 0, vy: 2 }, empty, 1 / 60, 0)
  expect(rig.camera.position.x).toBeCloseTo(113.5)
  expect(rig.camera.position.z).toBeCloseTo(0)
})

it('blends heading with world velocity, decays limited shake and honors reduced motion', () => {
  const s = Object.freeze({ ...createVehicleState(), vx: 10, vy: 10 })
  const rig = new CameraRig()
  rig.setMode('chase')
  rig.fovBoost(2)
  rig.update(s, empty, 0, 0)
  const p = rig.camera.position.clone()
  expect(Math.atan2(p.z, -p.x)).toBeCloseTo(pi / 8)
  expect(rig.camera.fov).toBe(78)
  rig.cameraImpulse(4)
  rig.update(s, empty, .1, 0)
  expect(rig.camera.position.distanceTo(p)).toBeGreaterThan(0)
  for (let i = 0; i < 13; i++) {
    rig.update(s, empty, .02, 0)
    expect(rig.camera.position.distanceTo(p)).toBeLessThanOrEqual(.15)
  }
  expect(rig.camera.position.distanceTo(p)).toBeCloseTo(0)
  rig.reduced = true
  rig.cameraImpulse(1)
  rig.update(s, empty, .1, 0)
  expect(rig.camera.position.distanceTo(p)).toBeCloseTo(0)
  expect(rig.camera.fov).toBeLessThan(78)
})

it('shortens the camera ray at a finite wall and clears low walls', () => {
  const rig = new CameraRig()
  const a = rig.camera.position.clone().set(0, .76, 0)
  const b = a.clone().set(-6.5, 2.4, 0)
  const wall: Wall = {
    a: { x: -4, y: 0, z: -2 }, b: { x: -4, y: 0, z: 2 },
    color: 0, kind: 'container', height: 3,
  }
  expect(rayFraction(a, b, [wall])).toBeLessThan(4 / 6.5)
  expect(rayFraction(a, b, [{ ...wall, height: .9 }])).toBe(1)
  expect(rayFraction(a, b.setZ(8), [wall])).toBe(1)
})

it('limits spring angles and signed wheel spin, then clears both on snap', () => {
  const m = new BodyMotion()
  const s = createVehicleState()
  for (let i = 0; i < 120; i++) {
    s.vx++
    s.vy++
    m.update(s, 1 / 120, false)
  }
  expect(m.pitch.value).toBeCloseTo(pi / 60)
  expect(m.roll.value).toBeCloseTo(-pi / 36)
  expect(m.spin).toBeCloseTo(arc(-60 / .36))
  m.snap(s)
  expect([m.pitch.value, m.roll.value, m.spin]).toEqual([0, 0, 0])
})

it('renders three distinct shells in eight paints with independent steering', () => {
  const bag = new DisposalBag()
  expect(models).toHaveLength(3)
  expect(new Set(paints).size).toBe(8)
  const shapes = new Set<number>()
  for (let i = 0; i < 3; i++) {
    const car = createCoupe(bag, i, i)
    shapes.add(car.geometry.getAttribute('position').count)
    car.animate(-1, .32, .03, -.05)
    const wheels = car.children[0]!.children.slice(1)
    expect(wheels.map(w => w.rotation.y)).toEqual([.32, .32, 0, 0])
    expect(wheels.every(w => w.rotation.x === -1)).toBe(true)
  }
  expect(shapes.size).toBe(3)
  bag.dispose()
})

it('starts at rear slip only, breaks both trails on grip or reset and reuses bounded buffers', () => {
  const bag = new DisposalBag()
  const fx = new Effects(bag)
  const s = { ...createVehicleState(), vx: 10, yawRate: 1.2 }
  expect(sliding({ ...s, vx: 5 })).toBe(false)
  expect(sliding({ ...s, yawRate: 1 })).toBe(false)
  expect(sliding(s)).toBe(true)
  const emit = () => {
    s.x += .3
    fx.update(s, .02, 0, 0, 1, 600)
  }
  const sizes = () => fx.group.children.map(o => 'geometry' in o ?
    (o.geometry as { drawRange: { count: number } }).drawRange.count : 0)
  emit()
  emit()
  expect(sizes().slice(0, 2)).toEqual([6, 6])
  s.yawRate = 0
  emit()
  s.yawRate = 1.2
  emit()
  fx.reset()
  s.x = 200
  emit()
  expect(sizes().slice(0, 2)).toEqual([6, 6])
  for (let i = 0; i < 2100; i++) emit()
  expect(sizes().slice(0, 3)).toEqual([12000, 12000, CONFIG.smokePool])
  fx.impact({ px: 0, pz: 0, depth: .1, nx: 1, nz: 0 }, 0, 12)
  expect(sizes()[3]).toBeGreaterThan(0)
  fx.reset(true)
  expect(sizes().slice(0, 4)).toEqual([0, 0, 0, 0])
  bag.dispose()
})

it('caps pixel density, starts low on touch devices and adapts to slow frames', () => {
  const desktop = new QualityManager(false, 3)
  expect(desktop.ratio).toBe(2)
  const phone = new QualityManager(true, 3)
  expect(phone.ratio).toBeLessThanOrEqual(1)
  for (let i = 0; i < 130; i++) desktop.observe(1 / 30)
  expect(desktop.detail).toBeLessThan(.5)
  desktop.select('high')
  for (let i = 0; i < 70; i++) desktop.observe(1 / 25)
  expect(desktop.ratio).toBe(2)
})
