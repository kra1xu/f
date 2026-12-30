import { t } from './dictionary'
import { CONFIG } from '@night-slide/shared'
import type { SurfaceId } from '@night-slide/shared'

export function bindDisplay(surface: SurfaceId, signal: AbortSignal) {
  const element = (id: string) => {
    const node = document.getElementById(id)
    if (!node) throw new Error('Missing display element ' + id)
    return node
  }
  const screen = element('screen')
  const compass = element('compass')
  const hints = element('hints')
  const dial = document.querySelector<HTMLElement>('.dial')
  const brightness = document.querySelector<HTMLInputElement>('#brightness')
  if (!dial || !brightness) throw new Error('Missing display controls')

  element('surface').textContent = t(surface)
  element('spacing').textContent = CONFIG.GRID_METRES + ' ' + t('metres')
  screen.hidden = !document.fullscreenEnabled
  screen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      screen.title = t('unavailable')
    }
  }, { signal })
  document.addEventListener('fullscreenchange', () => {
    const full = Boolean(document.fullscreenElement)
    screen.title = t(full ? 'exit' : 'full')
    screen.setAttribute('aria-label', screen.title)
    screen.querySelector('path')?.setAttribute('d', full
      ? 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4'
      : 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5')
  }, { signal })

  element('showCompass').addEventListener('change', event => {
    if (event.target instanceof HTMLInputElement) compass.hidden = !event.target.checked
  }, { signal })
  element('showHints').addEventListener('change', event => {
    if (event.target instanceof HTMLInputElement) hints.hidden = !event.target.checked
  }, { signal })

  return {
    onReset(reset: () => void) {
      element('reset').addEventListener('click', reset, { signal })
      compass.addEventListener('click', reset, { signal })
    },
    onBrightness(change: (value: number) => void) {
      brightness.addEventListener('input', () => {
        element('level').textContent = brightness.value + '%'
        change(brightness.valueAsNumber / 100)
      }, { signal })
    },
    showHeading(angle: number) {
      dial.style.setProperty('--heading', angle + 'rad')
    },
  }
}
