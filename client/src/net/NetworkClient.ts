import { CONFIG, PROTOCOL_VERSION, parseReply } from '@night-slide/shared'
import type { ClientMessage, ServerMessage, ControlFrame, InputState, VehicleState } from '@night-slide/shared'
import { RemoteBuffer } from './interpolation'

type Joined = Extract<ServerMessage, { type: 'joined' }>
type Score = Extract<ServerMessage, { type: 'score' }>

export class NetworkClient {
  readonly cars = new RemoteBuffer()
  room: Joined | undefined
  score: Score | undefined
  private socket: WebSocket | undefined
  private readonly key = Array.from(crypto.getRandomValues(new Uint8Array(32)),
    n => n.toString(16).padStart(2, '0')).join('')
  private frames: ControlFrame[] = []
  private seq = 0
  private since = 0
  private ready = false
  private readonly notify: (message: ServerMessage) => void

  constructor(notify: (message: ServerMessage) => void) { this.notify = notify }

  connect() {
    if (this.socket) return
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
    if (scheme === 'ws:' && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)) {
      this.notify({ type: 'error', reason: 'offline' })
      return
    }
    if (navigator.onLine === false) return this.disconnect()
    let ws: WebSocket
    try {
      ws = new WebSocket(scheme + '//' + location.host + '/network')
    } catch {
      return this.disconnect()
    }
    this.socket = ws
    this.since = performance.now()
    ws.onopen = () => {
      if (this.socket === ws) this.send({ type: 'hello', version: PROTOCOL_VERSION })
    }
    ws.onmessage = event => {
      if (this.socket !== ws) return
      const m = typeof event.data === 'string' ? parseReply(event.data) : undefined
      if (!m || (!this.ready && m.type !== 'ready' && m.type !== 'error')) return this.disconnect('invalid')
      this.since = performance.now()
      if (m.type === 'ping') return this.send({ type: 'pong', nonce: m.nonce })
      if (m.type === 'ready') {
        if (this.ready) return this.disconnect('invalid')
        if (m.version !== PROTOCOL_VERSION) return this.disconnect('version')
        this.ready = true
      }
      if (m.type === 'car') {
        if (this.room && m.car.id !== this.room.id) this.cars.push(m.car, this.since)
        return
      }
      if (m.type === 'remove') return this.cars.remove(m.id)
      if (m.type === 'score') {
        if (this.room) this.score = m
        return
      }
      if (m.type === 'joined') {
        this.clear()
        this.room = m
      }
      if (m.type === 'error') {
        if (m.reason === 'version' || m.reason === 'replaced' || m.reason === 'timeout' || m.reason === 'rate' || m.reason === 'invalid') return this.disconnect(m.reason)
        if (['sleeping','motion','hostLeft','missing'].includes(m.reason)) this.clear()
      }
      if (m.type === 'logout' || m.type === 'deleted') this.clear()
      this.notify(m)
    }
    ws.onclose = () => { if (this.socket === ws) this.disconnect() }
  }

  get connected() { return this.ready }
  guest() { this.send({ type: 'guest', key: this.key }) }

  send(m: ClientMessage) {
    const ws = this.socket
    if (ws?.readyState !== WebSocket.OPEN || (!this.ready && m.type !== 'hello')) return
    const text = JSON.stringify(m)
    if (ws.bufferedAmount > 65536) return this.disconnect()
    try { ws.send(text) } catch { this.disconnect() }
  }

  start() {
    if (!this.room) return
    this.frames = []
    this.seq = 0
    this.score = undefined
    this.send({ type: 'restart' })
  }

  step(input: InputState, car: VehicleState, model: number, paint: number, assist: boolean) {
    if (!this.room) return
    this.frames.push([input.steer, input.throttle, input.brake, input.handbrake, input.reset, assist])
    if (this.frames.length < Math.round(1 / CONFIG.FIXED_DT / CONFIG.sendHz)) return
    const { x, y, z } = car
    this.send({ type: 'drive', seq: this.seq++, frames: this.frames, model, paint,
      pose: { x, y, z, speed: Math.hypot(car.vx, car.vy) } })
    this.frames = []
  }

  poll() {
    if (this.socket && performance.now() - this.since >= CONFIG.timeoutMs) this.disconnect('timeout')
  }
  leave(sleep = false) {
    if (!this.room) return
    this.send({ type: sleep ? 'sleep' : 'leave' })
    this.clear()
  }
  private clear() {
    this.room = this.score = undefined
    this.cars.clear()
    this.frames = []
  }
  disconnect(reason: 'version' | 'offline' | 'replaced' | 'invalid' | 'timeout' | 'rate' = 'offline') {
    this.dispose()
    this.notify({ type: 'error', reason })
  }
  dispose() {
    this.clear()
    this.ready = false
    const socket = this.socket
    this.socket = undefined
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null
      socket.close()
    }
  }
}
