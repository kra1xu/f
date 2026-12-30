import { CONFIG } from '@night-slide/shared'
import type { EventBus, VehicleState } from '@night-slide/shared'
import type { TrackWorld } from '../world/TrackWorld'
import { NearMiss } from './NearMiss'

const dt = CONFIG.FIXED_DT
const grace = Math.round(CONFIG.chainGrace / dt)
const interval = Math.round(CONFIG.multiplierSeconds / dt)

export class ScoreSystem {
  private readonly near: NearMiss
  private readonly unsub: (() => void)[]
  private tick = 0
  private chain = 0
  private factor = 1
  private driftTicks = 0
  private direction = 0
  private gap = 0
  private segment = 0
  private distance = 0
  private score = 0
  private contact = false
  private skip = false
  private paused = false
  private ended = false
  private bonusAt = -Infinity

  constructor(private readonly events: EventBus, private readonly world: TrackWorld,
    private readonly authority: 'solo' | 'multiplayer' = 'solo') {
    this.near = new NearMiss(world)
    this.unsub = [
      events.on('state:changed', ({ current }) => {
        this.paused = current !== 'DRIVING'
      }),
      events.on('vehicle:collision', ({ impactSpeed }) => {
        if (!this.active) return
        this.contact = true
        if (impactSpeed > CONFIG.lossSpeed) this.lose('collision')
      }),
      events.on('vehicle:reset', () => {
        if (!this.active) return
        this.near.reset()
        this.lose('reset')
      }),
    ]
  }

  private get active() { return !this.ended && !this.paused && this.authority === 'solo' }
  get banked() { return this.score }
  get pending() { return this.chain }
  get multiplier() { return this.factor }
  get graceLeft() { return this.chain ? (grace - this.gap) * dt : 0 }
  get nearBonus() { return this.tick - this.bonusAt < 1 / dt }

  private endSegment() {
    if (!this.segment) return
    const duration = this.segment * dt, distance = this.distance
    this.segment = this.distance = 0
    this.events.emit('drift:end', { duration, distance })
  }

  private clear() {
    this.chain = this.driftTicks = this.gap = this.direction = 0
    this.factor = 1
    this.endSegment()
  }

  private lose(reason: 'collision' | 'reset') {
    this.skip = true
    this.bonusAt = -Infinity
    const points = Math.floor(this.chain + 1e-8)
    this.clear()
    if (points > 0) this.events.emit('score:lost', { points, reason })
  }

  private bank() {
    // Consume first. Synchronous event listeners can never bank this chain twice.
    const points = Math.floor(this.chain + 1e-8)
    this.score += points
    this.clear()
    if (points) this.events.emit('score:banked', { points, total: this.score })
  }

  fixedUpdate(previous: Pick<VehicleState, 'x' | 'z'>, car: Readonly<VehicleState>) {
    if (!this.active) return
    this.tick++
    const surface = this.world.sample(car.x, car.z)
    const speed = Math.hypot(car.vx, car.vy)
    const travel = Math.hypot(car.x - previous.x, car.z - previous.z)
    const angle = Math.abs(car.slipAngle) * 180 / Math.PI
    // Reject a spinning chassis without translation and very tight constant-radius donuts.
    const valid = !this.skip && surface.onTrack && car.gear > 0 && car.vx > 0 &&
      speed >= CONFIG.scoreMinSpeed && travel >= speed * dt * .25 &&
      speed > Math.abs(car.yawRate) * 5
    const bonus = this.near.update(car, this.tick, valid, this.contact)
    this.contact = this.skip = false
    if (bonus) {
      this.chain += bonus
      this.bonusAt = this.tick
    }
    if (!valid || !(angle >= CONFIG.scoreMinAngle && angle <= CONFIG.scoreMaxAngle)) {
      this.endSegment()
      if (this.chain && (!bonus || this.direction !== 0) && ++this.gap >= grace) this.bank()
      return
    }
    const sign = Math.sign(car.slipAngle)
    if (this.direction && sign !== this.direction) {
      this.endSegment()
      this.factor = Math.min(CONFIG.maxMultiplier, this.factor + 1)
    }
    if (!this.segment) this.events.emit('drift:start', {
      slipAngle: car.slipAngle, speed, surface: surface.surface,
    })
    this.direction = sign
    this.segment++
    this.distance += travel
    this.gap = 0
    this.chain += speed * angle / 30 * this.factor * dt
    if (++this.driftTicks % interval === 0) this.factor = Math.min(CONFIG.maxMultiplier, this.factor + 1)
  }

  finish() {
    if (!this.active) return
    this.ended = true
    this.bank()
  }

  dispose() {
    this.ended = true
    for (const off of this.unsub) off()
  }
}
