import { CONFIG, EventBus, type CarPacket, type ClientMessage } from '@night-slide/shared'
import { ScoreSystem } from '../../client/src/game/ScoreSystem'
import { DEFAULT_TUNING } from '../../client/src/sim/tuning'
import { createVehicleState, stepVehicle } from '../../client/src/sim/vehicle'
import { TrackRun } from '../../client/src/world/TrackRun'
import type { TrackWorld } from '../../client/src/world/TrackWorld'

type Batch = Extract<ClientMessage, { type: 'drive' }>

export class Drive {
  private readonly car = createVehicleState()
  private readonly events = new EventBus()
  private readonly run: TrackRun
  private readonly world: TrackWorld
  private readonly tuning = { ...DEFAULT_TUNING }
  readonly score: ScoreSystem
  private seq = 0
  private last: number
  private budget = 100
  private epoch: number
  packet: CarPacket | undefined
  private credited = 0

  constructor(world: TrackWorld, now: number, epoch: number) {
    this.world = world
    this.last = now
    this.epoch = epoch
    this.run = new TrackRun(world, this.events)
    this.run.respawn(this.car)
    this.score = new ScoreSystem(this.events, world)
    this.events.on('vehicle:reset', () => { this.epoch++ })
  }

  advance(batch: Batch, now: number, id: string, nick: string) {
    const cost = 1000 / CONFIG.sendHz
    this.budget = Math.min(250, this.budget + Math.max(0, now - this.last))
    this.last = now
    if (batch.seq !== this.seq || this.budget < cost) return false
    this.budget -= cost
    const car = this.car
    for (const [steer, throttle, brake, handbrake, reset, assist] of batch.frames) {
      this.tuning.counterSteerAssist = assist ? DEFAULT_TUNING.counterSteerAssist : 0
      const input = { steer, throttle, brake, handbrake, reset, pause: false }
      const previous = { x: car.x, z: car.z }
      stepVehicle(car, input, this.world, this.tuning, CONFIG.FIXED_DT, (contact, impactSpeed) =>
        this.events.emit('vehicle:collision', { contact, impactSpeed }))
      this.run.update(previous, car, input, CONFIG.FIXED_DT)
      this.score.fixedUpdate(previous, car)
    }
    const { x, y, z, psi } = car
    const speed = Math.hypot(car.vx, car.vy)
    const p = batch.pose
    if (!(speed <= CONFIG.maxNetworkSpeed && Math.abs(speed - p.speed) <= 2 &&
          Math.hypot(x - p.x, y - p.y, z - p.z) <= 2)) return false
    this.packet = { id, nick, x, y, z, psi, speed, model: batch.model, paint: batch.paint,
      tick: ++this.seq, epoch: this.epoch }
    return true
  }

  credit() {
    const delta = this.score.banked - this.credited
    this.credited += delta
    return delta
  }
}
