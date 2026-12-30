import type { StateMachine } from '../core/StateMachine'

export function bindNavigation(machine: StateMachine, signal: AbortSignal) {
  const panel = document.getElementById('settings')!
  const dialog = () => document.querySelector<HTMLDialogElement>('#lobby[open]')
  const open = () => panel.matches(':popover-open')
  const driving = () => machine.current === 'DRIVING' || machine.current === 'COUNTDOWN'
  const focus = (id: string) => document.getElementById(id)?.focus()
  const back = () => {
    if (dialog()) dialog()?.close()
    else if (open()) panel.hidePopover()
    else if (machine.current === 'PAUSED') machine.togglePause()
    else if (machine.current === 'GARAGE' || machine.current === 'RESULTS') machine.transition('MENU')
    else if (machine.current === 'MENU') focus('solo')
  }
  const controls = () => Array.from((dialog() ?? (open() ? panel : document))
    .querySelectorAll<HTMLElement>('button:enabled,select,input,summary,a[href]'))
    .filter(el => el.getClientRects().length && !el.closest('#touch,[inert]'))

  function move(step: number, adjust = false) {
    const active = document.activeElement
    if (adjust && active instanceof HTMLSelectElement) {
      const n = active.options.length
      active.selectedIndex = (active.selectedIndex + step + n) % n
      active.dispatchEvent(new Event('change'))
      active.focus()
      return
    }
    if (adjust && active instanceof HTMLInputElement && active.type === 'range') {
      active.stepUp(step * (active.id === 'brightness' ? 1 : 5))
      active.dispatchEvent(new Event('input'))
      return
    }
    const items = controls()
    const i = items.findIndex(el => el === active)
    items[i < 0 ? 0 : (i + step + items.length) % items.length]?.focus()
  }
  function accept() {
    const el = document.activeElement
    if (el instanceof HTMLSelectElement) move(1, true)
    else if (el instanceof HTMLElement && controls().includes(el)) el.click()
    else if (dialog()) move(1)
    else sync()
  }
  function sync() {
    document.body.dataset.state = machine.current
    if (open()) panel.hidePopover()
    if (driving()) {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      return
    }
    focus(machine.current === 'RESULTS' ? 'restart' : machine.current === 'PAUSED' ? 'pause'
      : machine.current === 'GARAGE' ? 'menu' : 'solo')
  }
  panel.addEventListener('toggle', () => focus(open() ? 'close' : 'options'), { signal })
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
    if (driving() && (e.code === 'Escape' || e.code === 'KeyP')) {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) machine.togglePause()
      return
    }
    if (dialog() && e.target instanceof HTMLInputElement && ['text','password'].includes(e.target.type)) return
    if (driving() && e.code === 'Tab') {
      e.preventDefault()
      move(e.shiftKey ? -1 : 1)
      return
    }
    if (driving()) return
    const code = e.code
    if (code === 'Tab' && !open()) return
    if (!['Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Escape','KeyP','Enter','Space'].includes(code)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    document.body.classList.remove('pad')
    if (code.startsWith('Arrow') || code === 'Tab') {
      move(code === 'ArrowUp' || code === 'ArrowLeft' || e.shiftKey ? -1 : 1,
        code === 'ArrowRight' || code === 'ArrowLeft')
    } else if (!e.repeat) {
      if (code === 'Escape' || code === 'KeyP') back()
      else accept()
    }
  }, { signal, capture: true })
  window.addEventListener('pointerdown', () => document.body.classList.remove('pad'), { signal })
  let previous = -1
  function poll() {
    let pad: Gamepad | null | undefined
    try { pad = navigator.getGamepads?.().find(p => p?.connected) } catch { return }
    if (!pad || document.hidden) { previous = -1; return }
    const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0
    const key = [9,1,0,12,13,14,15].find(i => pad?.buttons[i]?.pressed) ??
      (Math.abs(y) > .6 ? y < 0 ? 12 : 13 : Math.abs(x) > .6 ? x < 0 ? 14 : 15 : -1)
    if (key === previous) return
    previous = key
    if (key < 0) return
    if (driving() && key === 9) {
      machine.togglePause()
      return
    }
    if (driving() && !(key >= 12 && pad.buttons[key]?.pressed) &&
        !(key === 0 && document.activeElement?.closest('#session'))) return
    document.body.classList.add('pad')
    if (key === 1 || (key === 9 && machine.current === 'PAUSED')) back()
    else if (key === 9 || key === 0) accept()
    else move(key === 12 || key === 14 ? -1 : 1, key >= 14)
  }
  return { sync, poll }
}
