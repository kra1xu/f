import { t } from './dictionary'
import type { StateMachine } from '../core/StateMachine'

export function bindSession(machine: StateMachine, restart: () => void, signal: AbortSignal,
  remaining?: () => number | undefined) {
  function node(id: string) {
    const element = document.getElementById(id)
    if (!element) throw new Error('Missing session element ' + id)
    return element
  }
  const clock = node('clock')
  const count = node('count')
  const solo = node('solo')
  const pause = node('pause')
  const again = node('restart')
  const menu = node('menu')
  const finish = node('finish')

  solo.addEventListener('click', restart, { signal })
  again.addEventListener('click', restart, { signal })
  pause.addEventListener('click', () => machine.togglePause(), { signal })
  finish.addEventListener('click', () => machine.transition('RESULTS'), { signal })
  menu.addEventListener('click', () => machine.transition('MENU'), { signal })
  const suspend = () => {
    if (machine.current === 'COUNTDOWN' || machine.current === 'DRIVING') machine.togglePause()
  }
  document.addEventListener('freeze', suspend, { signal })
  window.addEventListener('pagehide', suspend, { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend()
  }, { signal })

  function render() {
    const state = machine.current
    const elapsed = machine.drivingSeconds
    const text = state === 'PAUSED' ? t('paused')
      : state === 'RESULTS' ? t('results')
      : state === 'COUNTDOWN' ? String(machine.secondsLeft)
      : state === 'DRIVING' && elapsed < 0.75 ? t('go') : ''
    if (count.textContent !== text) count.textContent = text
    const left = remaining?.()
    const time = (left ?? elapsed).toFixed(2) + ' ' + t('seconds')
    if (clock.textContent !== time) clock.textContent = time
  }

  return {
    render,
    sync() {
      const state = machine.current
      solo.hidden = state !== 'MENU' && state !== 'GARAGE'
      pause.hidden = !['DRIVING', 'COUNTDOWN', 'PAUSED'].includes(state)
      pause.dataset.word = state === 'PAUSED' ? 'resume' : 'pause'
      pause.textContent = t(pause.dataset.word === 'resume' ? 'resume' : 'pause')
      again.hidden = pause.hidden && state !== 'RESULTS'
      menu.hidden = state !== 'GARAGE' && state !== 'RESULTS' && state !== 'PAUSED'
      finish.hidden = state !== 'DRIVING'
      clock.hidden = again.hidden
      render()
    },
  }
}
