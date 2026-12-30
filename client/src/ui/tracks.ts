import { t } from './dictionary'
import type { VehicleState } from '@night-slide/shared'
import type { TrackData } from '../world/TrackData'
import type { TrackRun } from '../world/TrackRun'

export function bindTracks(tracks: readonly TrackData[], signal: AbortSignal, select: (data: TrackData) => void) {
  function node(id: string) {
    const el = document.getElementById(id)
    if (!el) throw new Error('Missing track element ' + id)
    return el
  }
  let index = 0
  function show(step: number) {
    index = (index + step + tracks.length) % tracks.length
    const data = tracks[index]!
    if (step) select(data)
    document.title = t('brand') + ' — ' + data.name
    node('trackName').textContent = data.name
    node('trackIndex').textContent = t('track') + ' ' + String(index + 1).padStart(2, '0') + ' / ' + tracks.length
    node('surface').textContent = t(data.sections[0]!.surface)
    node('spacing').textContent = data.length > 1000
      ? (data.length / 1000).toFixed(2) + ' ' + t('km') : Math.round(data.length) + ' ' + t('metres')
  }
  node('prev').addEventListener('click', () => show(-1), { signal })
  node('next').addEventListener('click', () => show(1), { signal })
  document.addEventListener('translated', () => show(0), { signal })
  show(0)
  const arrow = node('direction')
  const progress = node('progress')
  return {
    choose(name: string) {
      const target = tracks.findIndex(track => track.name === name)
      if (target >= 0) show(target - index)
    },
    update(run: TrackRun, car: VehicleState) {
      const gates = run.world.data.checkpoints
      const next = gates[run.nextGate]!
      const dx = next.x - car.x, dz = next.z - car.z
      arrow.style.transform = 'rotate(' + (car.psi - Math.atan2(-dz, dx)) + 'rad)'
      const distance = Math.round(Math.hypot(dx, dz))
      const label = run.world.sample(car.x, car.z).onTrack ? t('gate') + ' ' + (run.nextGate + 1) + '/' + gates.length
        : t('off')
      const text = label + ' · ' + distance + ' ' + t('metres') + ' · ' + t('laps') + ' ' + run.laps
      if (text !== progress.textContent) progress.textContent = text
    },
  }
}
