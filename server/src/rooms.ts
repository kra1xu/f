import { randomBytes, randomInt } from 'node:crypto'
import { CONFIG, courses, type Course, type RoomInfo, type ServerMessage, type ClientMessage } from '@night-slide/shared'
import { createTracks } from '../../client/src/world/tracks'
import { TrackWorld } from '../../client/src/world/TrackWorld'
import type { Accounts } from './accounts'
import { Drive } from './drive'

export interface Driver {
  id: string
  nick: string
  account: number | undefined
  send: (msg: ServerMessage) => void
  room: Room | undefined
  drive: Drive | undefined
}
interface Room {
  info: RoomInfo
  host?: Driver
  code?: string
  players: Set<Driver>
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function code() {
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
}
export class Rooms {
  private readonly rooms = new Map<string, Room>()
  private readonly codes = new Map<string, Room>()
  private readonly worlds = new Map(createTracks().map(t => [t.name, new TrackWorld(t)]))
  private epoch = 0
  constructor() {
    courses.forEach((track, i) => {
      const id = 'public-' + i
      this.rooms.set(id, { players: new Set(), info: {
        id, name: track, track, kind: 'public', count: 0, capacity: CONFIG.publicCapacity,
      } })
    })
  }
  list(p: Driver, m: Extract<ClientMessage, { type: 'list' }>) {
    const rooms = Array.from(this.rooms.values(), r => r.info)
      .filter(r => r.kind !== 'private' && (!m.track || r.track === m.track) &&
        (!m.kind || r.kind === m.kind) && (!m.available || r.count < r.capacity))
    const offset = m.page * 6
    p.send({ type: 'rooms', rooms: rooms.slice(offset, offset + 6), more: rooms.length > offset + 6 })
  }
  create(p: Driver, name: string, track: Course, privateRoom: boolean, now: number) {
    if (p.room) return p.send({ type: 'error', reason: 'joined' })
    const id = randomBytes(8).toString('hex')
    const room: Room = { host: p, players: new Set(), info: { id, name, track,
      kind: privateRoom ? 'private' : 'player', count: 0, capacity: CONFIG.playerCapacity } }
    if (privateRoom) {
      do { room.code = code() } while (this.codes.has(room.code))
      this.codes.set(room.code, room)
    }
    this.rooms.set(id, room)
    this.join(p, room.code ?? id, now)
  }
  join(p: Driver, key: string, now: number) {
    if (p.room) return p.send({ type: 'error', reason: 'joined' })
    const room = this.codes.get(key) ?? this.rooms.get(key)
    if (!room || (room.code && room.code !== key)) return p.send({ type: 'error', reason: 'missing' })
    if (room.players.size >= room.info.capacity) return p.send({ type: 'error', reason: 'full' })
    room.players.add(p)
    room.info.count = room.players.size
    p.room = room
    this.restart(p, now)
    p.send({ type: 'joined', room: room.info, id: p.id, ...(room.code ? { code: room.code } : {}) })
    for (const other of room.players) {
      if (other.drive?.packet) p.send({ type: 'car', car: other.drive.packet })
    }
  }
  restart(p: Driver, now: number) {
    if (!p.room) return p.send({ type: 'error', reason: 'missing' })
    if (p.drive) this.removeCar(p, p.room)
    p.drive = new Drive(this.worlds.get(p.room.info.track)!, now, ++this.epoch * 1000000)
  }
  private removeCar(p: Driver, room: Room) {
    p.drive?.score.dispose()
    p.drive = undefined
    for (const other of room.players) if (other !== p) other.send({ type: 'remove', id: p.id })
  }
  leave(p: Driver) {
    const room = p.room
    if (!room) return
    room.players.delete(p)
    p.room = undefined
    this.removeCar(p, room)
    room.info.count = room.players.size
    if (p !== room.host) return
    this.rooms.delete(room.info.id)
    if (room.code) this.codes.delete(room.code)
    for (const other of room.players) {
      other.drive?.score.dispose()
      other.drive = other.room = undefined
      other.send({ type: 'error', reason: 'hostLeft' })
    }
    room.players.clear()
  }
  drive(p: Driver, m: Extract<ClientMessage, { type: 'drive' }>, now: number, db: Accounts) {
    const { room, drive } = p
    if (!room || !drive) return p.send({ type: 'error', reason: 'missing' })
    if (!drive.advance(m, now, p.id, p.nick)) {
      this.leave(p)
      return p.send({ type: 'error', reason: 'motion' })
    }
    const { banked, pending, multiplier, graceLeft } = drive.score
    const delta = drive.credit()
    if (delta && p.account) db.bank(p.account, room.info.track, delta)
    p.send({ type: 'score', banked, pending, multiplier, graceLeft })
    for (const other of room.players) if (other !== p) other.send({ type: 'car', car: drive.packet! })
  }
}
