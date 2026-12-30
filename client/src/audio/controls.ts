import { t } from '../ui/dictionary'
import type { EventBus } from '@night-slide/shared'
import { editing } from '../input/controls'
import { buses } from './settings'
import type { AudioEngine } from './AudioEngine'

export function bindAudio(engine: AudioEngine, events: EventBus, signal: AbortSignal) {
  const panel = document.getElementById('mix')
  const mute = document.getElementById('mute')
  if (!panel || !mute) throw new Error('Missing audio controls')
  const sync = () => {
    const muted = engine.levels.muted
    mute.setAttribute('aria-pressed', String(muted))
    mute.title = t(muted ? 'unmute' : 'mute')
    mute.setAttribute('aria-label', mute.title)
  }
  sync()
  const toggle = () => {
    engine.setMuted(!engine.levels.muted)
    sync()
  }
  mute.addEventListener('click', toggle, { signal })
  const gesture = (e: Event) => {
    if (e.isTrusted) engine.activate()
  }
  window.addEventListener('pointerdown', gesture, { signal, capture: true })
  window.addEventListener('pointerup', gesture, { signal, capture: true })
  window.addEventListener('keydown', e => {
    if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (editing(e.target) && !(e.target instanceof HTMLInputElement && e.target.type === 'range')) return
    gesture(e)
    if (e.code === 'KeyM') {
      e.preventDefault()
      toggle()
    }
  }, { signal, capture: true })
  document.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (!button || button.closest('#touch')) return
    gesture(event)
    events.emit('ui:click', { action: button.id || button.title || button.textContent || 'select' })
  }, { signal })
  const visibility = () => engine.setHidden(document.hidden)
  document.addEventListener('visibilitychange', visibility, { signal })
  window.addEventListener('pagehide', () => engine.setHidden(true), { signal })
  window.addEventListener('pageshow', visibility, { signal })
  visibility()
  document.addEventListener('translated', sync, { signal })
  panel.replaceChildren()
  for (const bus of buses) {
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.id = 'volume-' + bus
    slider.min = '0'
    slider.max = '100'
    slider.value = String(Math.round(engine.levels[bus] * 100))
    const label = document.createElement('label')
    label.htmlFor = slider.id
    const name = document.createElement('span')
    name.dataset.word = bus
    name.textContent = t(bus)
    label.append(name)
    const output = document.createElement('output')
    output.value = slider.value + '%'
    label.append(output)
    slider.addEventListener('input', () => {
      engine.setVolume(bus, slider.valueAsNumber / 100)
      output.value = slider.value + '%'
    }, { signal })
    panel.append(label, slider)
  }
}
