import { expect, it, vi } from 'vitest'
import { bodyAxes, CONFIG, EventBus } from '@night-slide/shared'
import type { InputState, WorldQuery } from '@night-slide/shared'
import { createVehicleState, stepVehicle } from '../client/src/sim/vehicle'
import { DEFAULT_TUNING } from '../client/src/sim/tuning'
import { TrackWorld } from '../client/src/world/TrackWorld'
import { TrackRun } from '../client/src/world/TrackRun'
import { createTracks } from '../client/src/world/tracks'
import { carBox, resolveWalls, segmentContact } from '../client/src/world/collision'
import { SpatialHash } from '../client/src/world/SpatialHash'
import { catmullRom } from '../client/src/world/spline'
import type { Gate, Pose, Wall } from '../client/src/world/TrackData'

const tracks = createTracks()
const dt = CONFIG.FIXED_DT
const coast: InputState = {
  throttle: 0, steer: 0, brake: 0, reset: false, pause: false, handbrake: false,
}

function offset(g: Pose, distance: number, across = 0) {
  const { forward, left } = bodyAxes(g.psi)
  return { x: g.x + distance * forward.x + across * left.x, z: g.z + distance * forward.z + across * left.z }
}

function cross(run: TrackRun, gate: Gate, direction = 1, across = 0, gear = 1) {
  const car = { ...createVehicleState(), ...offset(gate, direction, across), psi: gate.psi, vx: gear * 20 }
  run.update(offset(gate, -direction, across), car, coast, dt)
}

for (const track of tracks) {
  const world = new TrackWorld(track)
  it(track.name + ' validates spawn, all gates and full driving centreline', () => {
    const poses = [track.spawn, ...track.checkpoints, ...track.sections]
    for (const pose of poses) {
      const sample = world.sample(pose.x, pose.z)
      expect(sample.onTrack).toBe(true)
      expect(sample.height).toBeCloseTo(pose.y, 5)
      expect(world.collide(carBox(pose))).toEqual([])
    }
    for (const pose of [track.spawn, ...track.checkpoints]) {
      for (const prop of track.props) {
        if (prop.kind === 'cone') continue
        const { forward, left } = bodyAxes(prop.psi)
        const dx = pose.x - prop.x, dz = pose.z - prop.z
        const inside = Math.abs(forward.x * dx + forward.z * dz) < prop.length / 2 &&
          Math.abs(left.x * dx + left.z * dz) < prop.width / 2
        expect(inside).toBe(false)
      }
    }
    for (const gate of track.checkpoints) {
      const section = track.sections.find(s => s.x === gate.x && s.z === gate.z)
      expect(gate.width).toBe(section!.width + 2)
    }
    for (let i = 0; i < track.sections.length; i++) {
      const a = track.sections[i]!, b = track.sections[(i + 1) % track.sections.length]!
      expect(Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y)).toBeLessThan(2.01)
    }
    for (const [i, point] of track.points.entries()) expect(catmullRom(track.points, i)).toEqual(point)
  })

  it(track.name + ' ignores backward laps, backing through gates and skipped or missed gates', () => {
    const events = new EventBus()
    const finish = vi.fn()
    events.on('track:finish', finish)
    const run = new TrackRun(world, events)
    const gates = track.checkpoints
    for (let i = track.sections.length; i > 0; i--) {
      const pose = track.sections[i - 1]!
      const previous = track.sections[i % track.sections.length]!
      run.update(previous, { ...createVehicleState(), ...pose, psi: pose.psi + Math.PI, vx: 10 }, coast, dt)
    }
    for (let lap = 0; lap < 3; lap++) {
      for (const gate of Array.from(gates).reverse()) cross(run, gate, -1)
      for (const gate of gates) cross(run, gate, 1, 0, -1)
    }
    cross(run, gates[1]!)
    cross(run, gates[0]!, 1, gates[0]!.width / 2 + 0.1)
    expect(run.nextGate).toBe(0)
    expect(run.laps).toBe(0)
    expect(finish).not.toHaveBeenCalled()
    for (const gate of gates) cross(run, gate)
    expect(run.laps).toBe(1)
    expect(finish).toHaveBeenCalledTimes(1)
    expect(run.nextGate).toBe(0)
  })

  it(track.name + ' has a clear straight launch through the first gate', () => {
    const run = new TrackRun(world)
    const car = createVehicleState()
    run.respawn(car)
    const input = { ...coast, throttle: 1 }
    const hit = vi.fn()
    for (let tick = 0; run.nextGate === 0 && tick * dt < 8; tick++) {
      const from = { x: car.x, z: car.z }
      stepVehicle(car, input, world, DEFAULT_TUNING, dt, hit)
      run.update(from, car, input, dt)
    }
    expect(run.nextGate).toBe(1)
    expect(hit).not.toHaveBeenCalled()
  })

  it(track.name + ' can be driven through every gate without collisions or recovery', () => {
    const events = new EventBus()
    const run = new TrackRun(world, events)
    const car = createVehicleState()
    run.respawn(car)
    const recovered = vi.fn(), impact = vi.fn()
    events.on('vehicle:reset', recovered)
    const path = track.sections
    let target = 0
    // Follow a short lookahead point using only the driver's controls.
    for (let tick = 0; tick * dt < track.length / 5 && !run.laps; tick++) {
      const point = path[target % path.length]!
      const dx = point.x - car.x, dz = point.z - car.z
      if (Math.hypot(dx, dz) < 7) target++
      const angle = Math.atan2(-dz, dx) - car.psi
      const input = {
        ...coast,
        steer: Math.max(-1, Math.min(1, 1.4 * Math.sin(angle))),
        throttle: Math.max(0, Math.min(0.35, (8 - car.vx) * 0.6)),
        brake: Math.max(0, Math.min(1, (car.vx - 8) * 0.5)),
      }
      const from = { x: car.x, z: car.z }
      stepVehicle(car, input, world, DEFAULT_TUNING, dt, impact)
      run.update(from, car, input, dt)
    }
    expect(impact).not.toHaveBeenCalled()
    expect(recovered).not.toHaveBeenCalled()
    expect(run.laps).toBe(1)
  })
}

it('indexes negative cells, boundary hits and spanning objects without duplicates', () => {
  const hash = new SpatialHash<number>()
  hash.insert(5, 16, -24, -10, 0)
  expect(Array.from(hash.query(-16, -16, 16, 16))).toEqual([5])
  expect(hash.query(16, 0).has(5)).toBe(true)
  expect(hash.query(-17, -10).size).toBe(0)
})

const wall: Wall = {
  a: { x: 0, z: -30, y: 0 }, b: { x: 0, z: 30, y: 0 },
  kind: 'rail', height: 1, color: 0xffffff,
}
const barrier = new TrackWorld({ ...tracks[0]!, walls: [wall], props: [] })

it('resolves two-sided oriented contacts, segment ends, rebound and tangential loss', () => {
  const car = { ...createVehicleState(), x: -2, vx: 10, vy: 5 }
  resolveWalls(car, barrier)
  expect(car.x).toBeCloseTo(-2.2, 4)
  expect(car.vx).toBeCloseTo(-2)
  expect(car.vy).toBeCloseTo(4.5)
  expect(barrier.collide(carBox(car))).toEqual([])
  car.x = 2
  car.vx = 10
  resolveWalls(car, barrier)
  expect(car.vx).toBe(10)
  expect(car.x).toBeGreaterThan(2.2)
  expect(segmentContact(carBox({ x: 0, z: 30.8, psi: 0 }), wall)?.depth).toBeCloseTo(0.1)
  expect(segmentContact(carBox({ x: 1.1, z: 0, psi: Math.PI / 2 }), wall)).toBeUndefined()
})

it.each([0, 0.45, Math.PI / 2, Math.PI])('cannot tunnel at 60 m/s with heading %f', psi => {
  const car = { ...createVehicleState(), x: -6, psi, vx: 60 * Math.cos(psi), vy: -60 * Math.sin(psi) }
  const impact = vi.fn()
  stepVehicle(car, coast, barrier, DEFAULT_TUNING, 0.25, impact)
  expect(impact).toHaveBeenCalled()
  expect(car.x).toBeLessThan(-0.9)
  expect(barrier.collide(carBox(car))).toEqual([])
})

it('bounds translation per contact query below 0.4 m', () => {
  const car = { ...createVehicleState(), vx: 60 }
  const positions = [0]
  const world: WorldQuery = {
    sample: (x, z) => barrier.sample(x, z),
    collide(box) { positions.push(box.x); return [] },
  }
  stepVehicle(car, coast, world, DEFAULT_TUNING, 0.25)
  expect(positions.length).toBeGreaterThan(38)
  positions.slice(1).forEach((x, i) => expect(x - positions[i]!).toBeLessThanOrEqual(0.4))
})

it('stops 60 m/s impacts against the actual cargo, guardrail and pine trunk walls', () => {
  const tree = tracks[2]!.props.find(p => p.kind === 'pine')!
  const runs = [
    { track: tracks[0]!, x: -54, z: 6, psi: Math.PI },
    { track: tracks[1]!, x: 0, z: 0, psi: 0 },
    { track: tracks[2]!, x: tree.x - 3.5, z: tree.z, psi: 0 },
  ]
  for (const { track, x, z, psi } of runs) {
    const world = new TrackWorld(track)
    const car = { ...createVehicleState(), x, z, psi, vx: 60 }
    expect(world.collide(carBox(car))).toEqual([])
    const impact = vi.fn()
    stepVehicle(car, coast, world, DEFAULT_TUNING, .125, impact)
    expect(impact).toHaveBeenCalled()
    expect(car.vx).toBeLessThan(0)
    expect(world.collide(carBox(car))).toEqual([])
  }
})

it('models grade in both directions and keeps every rail on its rendered road edge', () => {
  const pass = tracks[1]!
  const world = new TrackWorld(pass)
  expect(pass.length).toBeGreaterThanOrEqual(2000)
  expect(pass.length).toBeLessThanOrEqual(3000)
  const hill = pass.sections.find(s => world.sample(s.x, s.z).pitch > 0.05)!
  for (const sign of [-1, 1]) {
    const car = { ...createVehicleState(), ...hill, psi: hill.psi + (sign < 0 ? Math.PI : 0) }
    stepVehicle(car, coast, world, DEFAULT_TUNING, dt)
    expect(car.vx * sign).toBeLessThan(0)
  }
  const vertices = new Set(world.triangles.flatMap(t => [t.a, t.b, t.c]))
  for (const w of pass.walls) {
    expect(vertices.has(w.a) && vertices.has(w.b)).toBe(true)
  }
})

it('respawns forward at the last accepted gate with no residual motion', () => {
  const world = new TrackWorld(tracks[1]!)
  const run = new TrackRun(world)
  const gate = world.data.checkpoints[0]!
  cross(run, gate)
  const car = { ...createVehicleState(), vx: 42, z: 2000, drifting: true, yawRate: 1, gear: -1 }
  for (let i = 0; i < 479; i++) run.update(car, car, coast, dt)
  expect(car.z).toBe(2000)
  run.update(car, car, coast, dt)
  expect(car).toEqual({ ...createVehicleState(), ...offset(gate, 0), y: world.sample(gate.x, gate.z).height, psi: gate.psi })
  expect(run.nextGate).toBe(1)
  car.x += 1
  const stuck = { ...coast, throttle: 1 }
  for (let i = 0; i < 359; i++) run.update(car, car, stuck, dt)
  expect(car.x).toBe(gate.x + 1)
  run.update(car, car, stuck, dt)
  expect(car.x).toBe(gate.x)
  car.x += 1
  run.update(car, car, { ...coast, reset: true }, dt)
  expect(car.x).toBe(gate.x)
})
