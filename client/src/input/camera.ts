import { editing } from './controls'

interface CameraActions {
  orbit(dx: number, dy: number): void
  zoom(factor: number): void
  reset(): void
}

export function bindCamera(canvas: HTMLCanvasElement, actions: CameraActions, signal: AbortSignal, enabled = () => true) {
  const pointers = new Map<number, PointerEvent>()
  const clear = () => pointers.clear()
  window.addEventListener('blur', clear, { signal })
  document.addEventListener('visibilitychange', clear, { signal })
  window.addEventListener('pointercancel', clear, { signal })
  const separation = () => {
    const [a, b] = Array.from(pointers.values())
    return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0
  }
  canvas.addEventListener('pointerdown', event => {
    if (!enabled() || event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
  }, { signal })
  canvas.addEventListener('lostpointercapture', event => {
    pointers.delete(event.pointerId)
  }, { signal })
  canvas.addEventListener('pointermove', event => {
    const last = pointers.get(event.pointerId)
    if (!enabled() || !last) return
    const before = separation()
    pointers.set(event.pointerId, event)
    if (pointers.size === 1) {
      actions.orbit(event.clientX - last.clientX, event.clientY - last.clientY)
    } else {
      const after = separation()
      if (before && after) actions.zoom(before / after)
    }
  }, { signal })
  canvas.addEventListener('wheel', event => {
    if (!enabled()) return
    event.preventDefault()
    const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16)
    actions.zoom(Math.exp(delta * 0.0015))
  }, { signal, passive: false })
  window.addEventListener('keydown', event => {
    if (!enabled() || event.ctrlKey || event.metaKey || event.altKey || editing(event.target)) return
    switch (event.code) {
      case 'ArrowLeft': actions.orbit(20, 0); break
      case 'ArrowRight': actions.orbit(-20, 0); break
      case 'ArrowUp': actions.orbit(0, 10); break
      case 'ArrowDown': actions.orbit(0, -10); break
      case 'NumpadAdd': case 'Equal': actions.zoom(0.9); break
      case 'Minus': actions.zoom(1.1); break
      case 'KeyR': actions.reset(); break
      default: return
    }
    event.preventDefault()
  }, { signal })
}
