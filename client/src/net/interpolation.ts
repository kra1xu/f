import { CONFIG, type CarPacket } from '@night-slide/shared'

interface Sample { at: number; car: CarPacket }

export class RemoteBuffer {
  private readonly histories = new Map<string, Sample[]>()
  remove(id: string) { this.histories.delete(id) }
  clear() { this.histories.clear() }

  push(car: CarPacket, at: number) {
    const history = this.histories.get(car.id) ?? []
    const last = history.at(-1)
    if (last && (last.car.epoch > car.epoch ||
      (last.car.epoch === car.epoch && last.car.tick >= car.tick))) return
    if (last && (last.car.epoch !== car.epoch || at - last.at > 500)) history.length = 0
    history.push({ at, car })
    if (history.length > 12) history.shift()
    this.histories.set(car.id, history)
  }

  sample(now: number) {
    const time = now - CONFIG.interpolationMs
    const result: CarPacket[] = []
    for (const history of this.histories.values()) {
      while (history.length > 2 && history[1]!.at <= time) history.shift()
      const a = history[0]!, b = history[1]
      if (!b || time <= a.at) { result.push(a.car); continue }
      const extrapolating = time > b.at
      const duration = Math.max(1, b.at - a.at)
      const u = extrapolating
        ? 1 + Math.min(time - b.at, CONFIG.extrapolationMs) / Math.max(duration, 1000 / CONFIG.sendHz)
        : (time - a.at) / duration
      const delta = b.car.psi - a.car.psi
      result.push({
        ...b.car, x: a.car.x + (b.car.x - a.car.x) * u, z: a.car.z + (b.car.z - a.car.z) * u,
        y: a.car.y + (b.car.y - a.car.y) * u,
        psi: a.car.psi + Math.atan2(Math.sin(delta), Math.cos(delta)) * u,
      })
    }
    return result
  }
}
