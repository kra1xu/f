export const PROTOCOL_VERSION = 1
export const courses = Object.freeze(['Harbor Yard', 'Falcon Pass', 'Pine Lot'] as const)
export type Course = typeof courses[number]
export type Period = 'weekly' | 'monthly' | 'all'
export type ControlFrame = [steer: number, throttle: number, brake: number, handbrake: boolean, reset: boolean, assist: boolean]
export interface PoseReport { x: number; y: number; z: number; speed: number }
export interface CarPacket extends PoseReport {
  id: string
  nick: string
  psi: number
  model: number
  paint: number
  tick: number
  epoch: number
}
export interface RoomInfo {
  id: string
  name: string
  track: Course
  kind: 'public' | 'player' | 'private'
  count: number
  capacity: number
}
export type ClientMessage =
  | { type: 'hello'; version: number }
  | { type: 'guest'; key: string }
  | { type: 'leave' | 'logout' | 'sleep' | 'restart' }
  | { type: 'pong'; nonce: number }
  | { type: 'login' | 'register'; nick: string; password: string }
  | { type: 'recover'; nick: string; password: string; recovery: string }
  | { type: 'delete'; password: string }
  | { type: 'list'; track: Course | ''; kind: 'public' | 'player' | ''; available: boolean; page: number }
  | { type: 'create'; name: string; track: Course; private: boolean }
  | { type: 'join'; room: string }
  | { type: 'rank'; track: Course | ''; period: Period }
  | { type: 'drive'; seq: number; frames: ControlFrame[]; pose: PoseReport; model: number; paint: number }

export type NetError = 'version' | 'invalid' | 'auth' | 'taken' | 'full' | 'missing' | 'joined'
  | 'rate' | 'motion' | 'timeout' | 'busy' | 'offline' | 'replaced' | 'hostLeft' | 'sleeping'
export type ServerMessage =
  | { type: 'ready'; version: number }
  | { type: 'ping'; nonce: number }
  | { type: 'error'; reason: NetError; detail?: string }
  | { type: 'identity'; nick: string; guest: boolean; recovery?: string }
  | { type: 'deleted' | 'logout' | 'left' }
  | { type: 'rooms'; rooms: RoomInfo[]; more: boolean }
  | { type: 'joined'; room: RoomInfo; id: string; code?: string }
  | { type: 'rank'; rows: { nick: string; points: number }[] }
  | { type: 'car'; car: CarPacket }
  | { type: 'remove'; id: string }
  | { type: 'score'; banked: number; pending: number; multiplier: number; graceLeft: number }
