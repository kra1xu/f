import { t } from './dictionary'
import type { EventBus } from '@night-slide/shared'
import { level } from '../game/progression'
import type { SaveStore } from '../game/SaveStore'
import type { StateMachine } from '../core/StateMachine'
import type { WorldView } from '../render/WorldView'
import { models, paints } from '../render/coupe'

export function bindGarage(view: WorldView, machine: StateMachine, signal: AbortSignal, store?: SaveStore, events?: EventBus) {
  function node(id: string) {
    const el = document.getElementById(id)
    if (!el) throw new Error('Missing garage element ' + id)
    return el
  }
  const open = node('garage'), panel = node('custom')
  open.addEventListener('click', () => machine.transition('GARAGE'), { signal })
  let model = store?.data.settings.model ?? 0, paint = store?.data.settings.paint ?? 0
  if (model || paint) view.setCar(model, paint)
  const colors = ['glacier','cherry','ember','citrine','mint','pulse','iris','carbon'] as const
  const refresh = () => {
    node('paintName').textContent = models[model] + ' · ' + t(colors[paint]!)
    for (const b of parentButtons()) {
      const i = Number(b.dataset.index)
      const body = b.parentElement?.id === 'bodies'
      const name = body ? models[i]! : t(colors[i]!)
      const locked = !!store && level(store.data.totalPoints) < 1 &&
        (body ? i === 2 && !ownedModel : i === 7 && !ownedPaint)
      b.title = name + (locked ? ' · ' + t('locked') : '')
      b.setAttribute('aria-label', b.title)
      b.disabled = locked
      if (body) b.textContent = name + (locked ? ' · ' + t('level') + ' 1' : '')
      else b.textContent = locked ? '🔒' : ''
    }
  }
  const ownedModel = model === 2, ownedPaint = paint === 7
  const parentButtons = () => panel.querySelectorAll<HTMLButtonElement>('button')
  function buttons(id: string, values: readonly string[], choose: (index: number) => void) {
    const parent = node(id)
    parent.replaceChildren()
    const buttons = values.map((value, i) => {
      const button = document.createElement('button')
      button.setAttribute('aria-pressed', String(i === (id === 'paints' ? paint : model)))
      if (id === 'paints') {
        button.style.setProperty('--swatch', value)
      }
      button.dataset.index = String(i)
      button.addEventListener('click', () => {
        for (const b of buttons) b.setAttribute('aria-pressed', String(b === button))
        choose(i)
        view.setCar(model, paint)
        events?.emit('settings:changed', { key: id === 'bodies' ? 'model' : 'paint', value: i })
        refresh()
      }, { signal })
      parent.append(button)
      return button
    })
  }
  buttons('bodies', models, i => { model = i })
  buttons('paints', paints, i => { paint = i })
  document.addEventListener('translated', refresh, { signal })
  const phase = node('time'), quality = node('quality')
  const snow = node('snow'), reduce = node('reduce')
  if (!(phase instanceof HTMLSelectElement && quality instanceof HTMLSelectElement &&
        snow instanceof HTMLInputElement && reduce instanceof HTMLInputElement)) throw new Error('Invalid settings')
  const times = ['day', 'dawn', 'dusk', 'night'] as const
  const tiers = ['auto', 'high', 'medium', 'low'] as const
  phase.addEventListener('change', () => view.setDaylight(times[phase.selectedIndex]!), { signal })
  quality.addEventListener('change', () => view.setQuality(tiers[quality.selectedIndex]!), { signal })
  snow.addEventListener('change', () => view.setSnow(snow.checked), { signal })
  reduce.addEventListener('change', () => view.setReduced(reduce.checked), { signal })
  reduce.checked = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce.checked) view.setReduced(true)
  return {
    sync() {
      if (machine.current === 'GARAGE') refresh()
      open.hidden = machine.current !== 'MENU'
      panel.hidden = machine.current !== 'GARAGE'
    },
  }
}
