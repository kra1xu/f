import type { EventBus, VehicleState } from '@night-slide/shared'
import type { TrackRun } from '../world/TrackRun'
import type { TrackData } from '../world/TrackData'
import { t } from './dictionary'

export function bindHud(events: EventBus, signal: AbortSignal) {
  const map = document.querySelector<HTMLCanvasElement>('#map')!
  const ctx = map.getContext('2d')!
  const toast = document.getElementById('toast')!
  const speed = document.getElementById('speed')!, gear = document.getElementById('gear')!
  const angle = document.getElementById('angle')!, slip = document.querySelector<HTMLProgressElement>('#slip')!
  let until = 0
  function show(text: string) {
    toast.textContent = text
    toast.hidden = false
    until = performance.now() + 2000
  }
  const off = [
    events.on('score:banked', e => show(t('earned') + ' +' + e.points)),
    events.on('score:lost', e => show(t('lost') + ' −' + e.points)),
    events.on('vehicle:reset', () => show(t('reset'))),
    events.on('state:changed', () => { toast.hidden = true }),
  ]
  signal.addEventListener('abort', () => off.forEach(f => f()), { once: true })
  let track: TrackData | undefined
  let path = new Path2D()
  let cx = 0, cz = 0, scale = 1
  function build(data: TrackData) {
    track = data
    const xs = data.sections.map(p => p.x), zs = data.sections.map(p => p.z)
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs)
    cx = Math.min(...xs) + w / 2
    cz = Math.min(...zs) + h / 2
    scale = 238 / Math.max(w, h)
    path = new Path2D()
    for (const p of data.sections) path.lineTo(150 + (p.x - cx) * scale, 150 + (p.z - cz) * scale)
    path.closePath()
  }
  function label(element: HTMLElement, value: string) {
    if (element.textContent !== value) element.textContent = value
  }
  function update(run: TrackRun, car: VehicleState) {
    if (!toast.hidden && performance.now() >= until) toast.hidden = true
    label(speed, String(Math.round(Math.hypot(car.vx, car.vy) * 3.6)))
    label(gear, String(car.gear))
    const degrees = Math.abs(car.slipAngle) * 180 / Math.PI
    if (slip.value !== degrees) slip.value = degrees
    label(angle, Math.round(degrees) + '°')
    const data = run.world.data
    if (track !== data) build(data)
    ctx.clearRect(0, 0, 300, 300)
    ctx.lineWidth = 9
    ctx.strokeStyle = '#dbd6fa'
    ctx.stroke(path)
    const gate = data.checkpoints[run.nextGate]!
    ctx.fillStyle = '#56ffed'
    ctx.beginPath()
    ctx.arc(150 + (gate.x - cx) * scale, 150 + (gate.z - cz) * scale, 15, 0, Math.PI * 2)
    ctx.fill()
    const pos = (v: number) => Math.max(19, Math.min(281, 150 + v * scale))
    ctx.save()
    ctx.translate(pos(car.x - cx), pos(car.z - cz))
    ctx.rotate(-car.psi)
    ctx.beginPath()
    ctx.moveTo(20, 0)
    ctx.lineTo(-14, -14)
    ctx.lineTo(-9, 0)
    ctx.lineTo(-14, 14)
    ctx.closePath()
    ctx.strokeStyle = '#100e24'
    ctx.stroke()
    ctx.fillStyle = '#ff6699'
    ctx.fill()
    ctx.restore()
  }
  return { update }
}
