import { CONFIG, createPrng } from '@night-slide/shared'
import { BackSide, CanvasTexture, CylinderGeometry, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three'

const width = 8192
const horizon = 1240
const middle = width / 2
type Brush = CanvasRenderingContext2D
type Dice = () => number

function halo(ctx: Brush, x: number, y: number, w: number, h: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(w, h)
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  glow.addColorStop(0, color)
  glow.addColorStop(1, color.slice(0, 7) + '00')
  ctx.fillStyle = glow
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

function heavens(ctx: Brush, roll: Dice) {
  const gradient = ctx.createLinearGradient(0, horizon - 820, 0, horizon)
  gradient.addColorStop(0, '#060617')
  gradient.addColorStop(0.35, '#100c2b')
  gradient.addColorStop(0.67, '#2b1553')
  gradient.addColorStop(0.84, '#753480')
  gradient.addColorStop(0.95, '#e34b90')
  gradient.addColorStop(1, '#ff7982')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, horizon + 16)
  halo(ctx, middle, horizon - 24, 960, 525, '#ff437f99')
  halo(ctx, middle, horizon - 60, 540, 360, '#ff904dbe')
  for (let i = 0; i < 6900; i++) {
    const x = roll() * width
    const y = horizon - 150 - roll() * 900
    const size = 0.6 + roll() ** 7 * 2.3
    ctx.globalAlpha = 0.2 + roll() * 0.75
    if (size > 2.5) {
      halo(ctx, x, y, 10, 10, '#c1abff81')
      ctx.fillStyle = '#dbcbffa0'
      ctx.fillRect(x - 5, y, 10, 1)
      ctx.fillRect(x, y - 5, 1, 10)
    }
    ctx.fillStyle = '#fff0ff'
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
  }
  ctx.globalAlpha = 1
}

function sunset(ctx: Brush, roll: Dice) {
  const y = horizon - 167
  const radius = 158
  halo(ctx, middle, y, 385, 385, '#ff6455be')
  halo(ctx, middle, y, 198, 198, '#ffbd79be')
  ctx.save()
  ctx.beginPath()
  ctx.arc(middle, y, radius, 0, 2 * Math.PI)
  ctx.clip()
  const disc = ctx.createLinearGradient(0, y - radius, 0, y + radius)
  disc.addColorStop(0, '#ffefa3')
  disc.addColorStop(0.35, '#ffad66')
  disc.addColorStop(0.73, '#ff496f')
  disc.addColorStop(1, '#ff1575')
  ctx.fillStyle = disc
  ctx.fillRect(middle - radius, y - radius, radius * 2, 119)
  for (let i = 0; i < 10; i++) {
    ctx.fillRect(middle - radius, y - 37 + i * 19, radius * 2, 17 - i * 1.5)
  }
  ctx.restore()
  for (let i = 0; i < 150; i++) {
    const x = roll() * width
    const yCloud = horizon - 85 - roll() ** 2 * 285
    halo(ctx, x, yCloud, 40 + roll() * 195, 1 + roll() * 7, '#ff81b21a')
  }
}

// Periodic value noise keeps the panorama continuous across the back seam.
function ridge(ctx: Brush, roll: Dice, base: number, color: string) {
  const heights = new Float32Array(width)
  for (let step = 512; step >= 2; step /= 2) {
    const first = roll()
    let last = first
    for (let start = 0; start < width; start += step) {
      const next = start + step === width ? first : roll()
      for (let i = 0; i < step; i++) {
        const x = start + i
        heights[x] = (heights[x] ?? 0) + (last + (next - last) * i / step) * step ** 0.74
      }
      last = next
    }
  }
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, horizon)
  heights.forEach((value, x) => {
    const valley = Math.min(1, Math.abs(x - middle) / 760)
    ctx.lineTo(x, horizon - (base + value) * (0.25 + 0.92 * valley))
  })
  ctx.lineTo(width, horizon)
  ctx.fill()
}

function skyline(ctx: Brush, roll: Dice, layer: number) {
  const color = ['#522057', '#281439', '#100d22'][layer] ?? '#100d22'
  const lamps = ['#ff688a', '#f7ac8e', '#bc77ff', '#7aa3ff']
  for (let x = 0; x < width;) {
    const distance = Math.abs(x - middle)
    const cluster = Math.exp(-(((distance - 550) / 230) ** 2))
    const w = Math.floor(7 + roll() * (21 + layer * 9))
    const height = 14 + (1 - 0.24 * layer) * (35 + roll() ** 3 * (45 + 155 * cluster))
      * Math.min(1, 0.16 + distance / 430)
    const y = Math.floor(horizon - height)
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, horizon - y)
    ctx.fillRect(x + 3, y - 5, w * 0.65, 6)
    if (height > 98 || roll() < 0.06) {
      const top = y - 10 - Math.round(roll() * height * 0.27)
      ctx.fillRect(x + 6, top, 2, y - top)
      ctx.fillStyle = '#ff647f'
      ctx.fillRect(x + 5, top - 1, 4, 3)
      halo(ctx, x + 7, top, 12, 12, '#ff247ec4')
    }
    const lamp = lamps[Math.floor(roll() * lamps.length)] ?? '#ff688a'
    if (height > 85 && roll() < 0.65) {
      ctx.fillStyle = lamp
      ctx.fillRect(x + 1, y + 1, 2, height * 0.6)
      ctx.fillRect(x + 1, y + 1, w - 3, 2)
    }
    for (let row = y + 6; row < horizon; row += 6) {
      if (roll() < 0.32) continue
      ctx.fillStyle = lamp
      for (let col = x + 3; col < x + w - 3; col += 5) {
        if (roll() < 0.44) {
          ctx.globalAlpha = 0.21 + roll() * 0.67
          ctx.fillRect(col, row, 2 + roll() * 2, 2)
        }
      }
    }
    ctx.globalAlpha = 1
    x += w + Math.floor(roll() * 5)
  }
}

export type Daylight = 'day' | 'dawn' | 'dusk' | 'night'

function panorama(ctx: Brush, phase: Daylight) {
  const roll = createPrng(CONFIG.SKY_SEED)
  heavens(ctx, roll)
  if (phase === 'dusk') sunset(ctx, roll)
  else {
    const night = phase === 'night'
    const dawn = phase === 'dawn'
    const gradient = ctx.createLinearGradient(0, 250, 0, horizon)
    gradient.addColorStop(0, night ? '#030518a0' : dawn ? '#293766' : '#275baf')
    gradient.addColorStop(.72, night ? '#0e1440ba' : dawn ? '#c28bb1' : '#78c8fb')
    gradient.addColorStop(1, night ? '#29306d' : dawn ? '#ffc37c' : '#f6f7ff')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, horizon + 16)
    const y = horizon - (dawn ? 125 : 358)
    const x = middle + (night ? 172 : -143)
    halo(ctx, x, y, 390, 390, dawn ? '#ff8145bb' : '#deefff78')
    ctx.beginPath()
    ctx.arc(x, y, dawn ? 115 : 67, 0, 2 * Math.PI)
    ctx.fillStyle = dawn ? '#ffedbf' : '#eeffff'
    ctx.fill()
    for (let i = 0; i < 180; i++) {
      halo(ctx, roll() * width, horizon - 80 - roll() * 340, 250, 4 + roll() * 15,
        night ? '#a595ff0b' : '#fff8ed55')
    }
  }
  ridge(ctx, roll, 87, phase === 'day' ? '#87a8ce' : phase === 'night' ? '#25234e' : '#642661')
  ridge(ctx, roll, 38, phase === 'day' ? '#576996' : '#311e4a')
  if (phase === 'dusk') halo(ctx, middle, horizon, 650, 114, '#ff7793ad')
  for (let i = 0; i < 3; i++) skyline(ctx, roll, i)
  if (phase === 'dusk') halo(ctx, middle, horizon, 530, 66, '#ff46859c')
  ctx.fillStyle = '#100d22'
  ctx.fillRect(0, horizon - 2, width, 18)
  if (phase === 'day' || phase === 'dawn') {
    const mist = ctx.createLinearGradient(0, horizon - 560, 0, horizon)
    mist.addColorStop(0, '#85bcf400')
    mist.addColorStop(1, phase === 'day' ? '#85bcf48c' : '#e1979f40')
    ctx.fillStyle = mist
    ctx.fillRect(0, horizon - 560, width, 576)
  }
}

export function createSky(maxTextureSize: number) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, maxTextureSize / width)
  canvas.width = width * scale
  canvas.height = (horizon + 16) * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Panorama drawing unavailable')
  ctx.scale(scale, scale)
  panorama(ctx, 'dusk')
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const radius = width / (2 * Math.PI)
  const geometry = new CylinderGeometry(radius, radius, horizon + 16, 512, 1, true)
  geometry.translate(0, (horizon - 16) / 2, 0)
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ map, side: BackSide, depthWrite: false }))
  return Object.assign(mesh, {
    daylight(phase: Daylight) {
      panorama(ctx, phase)
      map.needsUpdate = true
    },
  })
}
