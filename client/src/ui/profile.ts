import type { NetworkClient } from '../net/NetworkClient'
import { t } from './dictionary'
import type { EventBus } from '@night-slide/shared'
import { CONFIG } from '@night-slide/shared'
import type { StateMachine } from '../core/StateMachine'
import type { GameSession } from '../game/GameSession'
import { level, modes, type Mode } from '../game/progression'
import type { SaveStore } from '../game/SaveStore'

function node(id: string) {
  const el = document.getElementById(id)
  if (!el) throw new Error('Missing profile element ' + id)
  return el
}

function text(el: HTMLElement, value: string) {
  if (el.textContent !== value) el.textContent = value
}

const value = (mode: Mode, best: number) => mode === 'timeTrial' ? best.toFixed(3) + ' ' + t('seconds') : best + ' ' + t('pts')

export function bindProfile(game: GameSession, store: SaveStore, machine: StateMachine,
  track: () => string, signal: AbortSignal, events?: EventBus, net?: NetworkClient) {
  const mode = node('mode'), bar = node('grace')
  if (!(mode instanceof HTMLSelectElement && bar instanceof HTMLProgressElement)) throw Error('Invalid HUD')
  const grace = bar
  const change = (key: string, value: string | number | boolean) =>
    events?.emit('settings:changed', { key, value })
  const settings = store.data.settings
  mode.value = settings.mode
  mode.addEventListener('change', () => {
    change('mode', modes[mode.selectedIndex]!)
    mode.focus()
    render()
  }, { signal })
  for (const id of ['time', 'quality'] as const) {
    const control = node(id)
    if (!(control instanceof HTMLSelectElement)) throw Error(id)
    if (control.selectedIndex !== settings[id]) {
      control.selectedIndex = settings[id]
      control.dispatchEvent(new Event('change'))
    }
    control.addEventListener('change', () => change(id, control.selectedIndex), { signal })
  }
  for (const id of ['snow', 'reduce', 'showCompass', 'showHints', 'brightness'] as const) {
    const control = node(id)
    if (!(control instanceof HTMLInputElement)) throw Error(id)
    const event = id === 'brightness' ? 'input' : 'change'
    const initial = settings[id]
    if (typeof initial === 'boolean' && initial !== control.checked) {
      control.checked = initial
      control.dispatchEvent(new Event(event))
    } else if (typeof initial === 'number' && initial !== control.valueAsNumber) {
      control.value = String(initial)
      control.dispatchEvent(new Event(event))
    }
    control.addEventListener(event, () => {
      change(id, id === 'brightness' ? control.valueAsNumber : control.checked)
    }, { signal })
  }
  const career = node('career'), rank = node('rank'), personal = node('personal')
  const board = node('scoreboard'), banked = node('banked'), chain = node('chain')
  const report = node('report'), warning = node('saveWarning')
  const reset = node('resetData')
  const confirm = node('confirm')
  const cancel = () => { confirm.hidden = true }
  node('settings').addEventListener('toggle', cancel, { signal })
  node('cancel').addEventListener('click', () => { cancel(); reset.focus() }, { signal })
  reset.addEventListener('click', () => {
    confirm.hidden = false
    node('cancel').focus()
  }, { signal })
  node('erase').addEventListener('click', () => {
    if (machine.current !== 'MENU') return
    events?.emit('ui:click', { action: 'confirm-reset' })
    cancel()
    render()
  }, { signal })
  let lastMenu = ''
  let lastState = ''
  function render() {
    const state = machine.current, profile = store.data
    const selected = profile.settings.mode
    const menu = state === 'MENU'
    const results = state === 'RESULTS'
    if (state !== lastState) {
      lastState = state
      node('time').hidden = mode.hidden = career.hidden = reset.hidden = !menu
      report.hidden = !results
      const trial = game.mode === 'timeTrial'
      board.hidden = state !== 'DRIVING' || (trial && game.ghostSeconds === undefined)
      grace.hidden = trial
      if (trial && game.ghostSeconds !== undefined) {
        text(banked, value('timeTrial', game.ghostSeconds))
        text(chain, t('ghost'))
      }
    }
    if (warning.hidden !== (store.status === 'ready')) warning.hidden = store.status === 'ready'
    if (!warning.hidden) {
      const problem = store.status === 'newer' ? t('newer')
        : store.status === 'corrupt' ? t('corrupt')
        : store.status === 'changed' ? t('changed') : t('storage')
      text(warning, problem + ' · ' + t('temporary'))
    }
    const best = profile.bests[track()]?.[selected]
    const score = net?.room ? net.score ?? { banked:0, pending:0, multiplier:1, graceLeft:0 } : game.score
    if (menu) {
      const signature = document.documentElement.lang + selected + track() + profile.totalPoints + '/' + best
      if (signature !== lastMenu) {
        lastMenu = signature
        const title = t((['rookie','artist','masterLine','legend'] as const)[Math.min(3, level(profile.totalPoints))]!)
        text(rank, t('level') + ' ' + level(profile.totalPoints) + ' · ' + title + ' · ' + profile.totalPoints + ' ' + t('pts'))
        const goal = selected === 'scoreAttack' ? CONFIG.attackSeconds + ' ' + t('seconds') : selected === 'timeTrial' ? t('lap') : t('unlimited')
        text(personal, goal + ' · ' + t('best') + ' ' + (best ? value(selected, best) : '—'))
      }
    }
    if (score && !board.hidden && game.mode !== 'timeTrial') {
      text(banked, score.banked + ' ' + t('pts'))
      text(chain, ('nearBonus' in score && score.nearBonus ? t('near') + ' · ' : '') + '+' + Math.floor(score.pending) + '  ×' + score.multiplier)
      const fraction = score.graceLeft / CONFIG.chainGrace
      if (grace.value !== fraction) grace.value = fraction
    }
    if (results && score) {
      const metric = game.mode === 'timeTrial' ? game.elapsed : score.banked
      const result = game.complete ? value(game.mode, metric) : t('incomplete')
      const replay = game.ghostResult
      const note = replay === 'saved' ? t('ghostSaved') : replay === 'temporary' ? t('ghostTemporary')
        : replay === 'limit' ? t('ghostLimit') : ''
      const summary = result + ' · ' + t('best') + ' ' + (best ? value(game.mode, best) : '—')
      text(report, net?.room ? result : summary + ' · ' + (note || t('level') + ' ' + level(profile.totalPoints)))
    }
  }
  return { render }
}
