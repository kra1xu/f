import { CONFIG } from '@night-slide/shared'

export type Quality = 'auto' | 'high' | 'medium' | 'low'

export class QualityManager {
  private seconds = 0
  private frames = 0
  private auto = true
  private tier = 2

  constructor(private readonly mobile: boolean, private readonly pixelRatio: number) {
    this.select('auto')
  }

  get ratio() {
    const cap = this.tier === 2 ? CONFIG.MAX_PIXEL_RATIO : this.tier === 1 ? 1.25 : .85
    return Math.min(this.pixelRatio, cap)
  }

  get detail() { return this.tier === 2 ? 1 : this.tier === 1 ? .7 : .38 }

  select(mode: Quality) {
    this.auto = mode === 'auto'
    this.tier = this.auto ? (this.mobile ? 0 : 2) : mode === 'high' ? 2 : mode === 'medium' ? 1 : 0
    this.frames = this.seconds = 0
  }

  observe(dt: number) {
    if (!this.auto || dt <= 0) return false
    this.frames++
    this.seconds += dt
    if (this.seconds < 2) return false
    const fps = this.frames / this.seconds
    const old = this.tier
    if (fps < 52 && old > 0) this.tier--
    if (fps > 65 && old < 2 && !this.mobile) this.tier++
    this.frames = this.seconds = 0
    return old !== this.tier
  }
}
