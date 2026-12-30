import { CONFIG, createPrng } from '@night-slide/shared'
import type { SurfaceId, VehicleState } from '@night-slide/shared'
import { collisionLevel, engineHz, tyreSound, unit } from './sound'
import type { AudioSettings, Bus } from './settings'

function gain(context: AudioContext, output: AudioNode, value = 0) {
  const node = context.createGain()
  node.gain.value = value
  if (output) node.connect(output)
  return node
}

function oscillator(context: AudioContext, type: OscillatorType, output: AudioNode) {
  const osc = context.createOscillator()
  osc.type = type
  osc.connect(output)
  osc.start()
  return osc.frequency
}

function filter(context: AudioContext, type: BiquadFilterType, output: AudioNode | null, hz: number, q: number) {
  const node = context.createBiquadFilter()
  node.type = type
  node.frequency.value = hz
  node.Q.value = q
  if (output) node.connect(output)
  return node
}

function noise(context: AudioContext) {
  const random = createPrng(0x398ef)
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1
  const source = context.createBufferSource()
  source.buffer = buffer
  source.loop = true
  source.start()
  return source
}

function hold(param: AudioParam, time: number) {
  if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(time)
  else {
    const value = param.value
    param.cancelScheduledValues(time)
    param.setValueAtTime(value, time)
  }
}

function fade(param: AudioParam, time: number, value = 0) {
  hold(param, time)
  param.linearRampToValueAtTime(value, time + .018)
}

function smooth(param: AudioParam, time: number, value: number) {
  param.setTargetAtTime(value, time, CONFIG.audioSmoothing)
}

/** A continuously running source is silent between short, scheduled envelopes. */
class Pulse {
  readonly level: GainNode
  private readonly hz: AudioParam

  constructor(context: AudioContext, output: AudioNode, type: OscillatorType, grit?: AudioNode) {
    this.level = gain(context, output)
    this.hz = oscillator(context, type, this.level)
    grit?.connect(this.level)
  }

  play(t: number, start: number, end: number, volume: number, duration: number) {
    const level = this.level.gain
    hold(level, t)
    level.linearRampToValueAtTime(0, t + .003)
    level.linearRampToValueAtTime(volume, t + .008)
    level.exponentialRampToValueAtTime(.0001, t + duration)
    level.linearRampToValueAtTime(0, t + duration + .005)
    this.hz.cancelScheduledValues(t)
    this.hz.setValueAtTime(start, t + .003)
    this.hz.exponentialRampToValueAtTime(end, t + duration)
  }
}

export class Mixer {
  private readonly buses: Record<Bus, GainNode>
  private readonly engine: GainNode
  private readonly rumble: AudioParam
  private readonly overtone: AudioParam
  private readonly intake: AudioParam
  private readonly tyre: GainNode
  private readonly squeal: AudioParam
  private readonly muffler: AudioParam
  private readonly click: Pulse
  private readonly tick: Pulse
  private readonly hits: Pulse[]
  private quietUntil = 0
  private nextHit = 0
  private lastHit = -Infinity

  constructor(private readonly context: AudioContext) {
    const master = gain(context, context.destination)
    const engine = gain(context, master), tyre = gain(context, master), ui = gain(context, master)
    this.buses = { master, engine, tyre, ui }
    const hiss = noise(context)
    this.engine = gain(context, engine)
    const exhaust = filter(context, 'lowpass', this.engine, 620, .7)
    this.intake = exhaust.frequency
    this.rumble = oscillator(context, 'sawtooth', exhaust)
    this.overtone = oscillator(context, 'triangle', gain(context, exhaust, .56))
    this.rumble.value = CONFIG.engineMinHz
    this.overtone.value = CONFIG.engineMinHz * 2.013
    hiss.connect(filter(context, 'bandpass', gain(context, exhaust, .68), 470, 1.4))
    this.tyre = gain(context, tyre)
    const low = filter(context, 'lowpass', this.tyre, 5700, .7)
    const band = filter(context, 'bandpass', low, 1200, 5)
    this.squeal = band.frequency
    this.muffler = low.frequency
    hiss.connect(band)
    this.click = new Pulse(context, ui, 'sine')
    this.tick = new Pulse(context, ui, 'triangle')
    const grit = filter(context, 'lowpass', null, 720, .55)
    hiss.connect(grit)
    this.hits = Array.from({ length: CONFIG.collisionVoices }, () => new Pulse(context, engine, 'sine', grit))
  }

  mix(settings: Readonly<AudioSettings>, hidden: boolean) {
    const t = this.context.currentTime
    fade(this.buses.master.gain, t, settings.muted || hidden ? 0 : settings.master)
    fade(this.buses.engine.gain, t, settings.engine)
    fade(this.buses.tyre.gain, t, settings.tyre)
    fade(this.buses.ui.gain, t, settings.ui)
  }

  drive(s: Readonly<VehicleState>, throttle: number, surface: SurfaceId) {
    const t = this.context.currentTime
    if (t < this.quietUntil) return
    const load = unit(throttle)
    const hz = engineHz(s, load)
    const skid = tyreSound(s, surface)
    smooth(this.rumble, t, hz)
    smooth(this.overtone, t, hz * 2.013)
    smooth(this.intake, t, 190 + hz * 2 + load * 1300)
    smooth(this.engine.gain, t, .088 + .135 * load + .03 * hz / CONFIG.engineMaxHz)
    smooth(this.squeal, t, skid.frequency)
    smooth(this.muffler, t, surface === 'snow' ? 820 : 5700)
    smooth(this.tyre.gain, t, skid.gain)
  }

  collision(speed: number) {
    const t = this.context.currentTime
    if (t - this.lastHit < CONFIG.collisionCooldown || speed < .6) return
    const amount = collisionLevel(speed)
    this.hits[this.nextHit]!.play(t, 94 + amount * 70, 37, amount * .72, .32)
    this.nextHit = (this.nextHit + 1) % this.hits.length
    this.lastHit = t
  }

  countdown(seconds: number) {
    const hz = seconds === 0 ? 1050 : 650
    this.tick.play(this.context.currentTime, hz, hz, .32, seconds === 0 ? .42 : .18)
  }

  uiClick() { this.click.play(this.context.currentTime, 920, 420, .19, .085) }

  silence() {
    const t = this.context.currentTime
    this.quietUntil = t + .018
    fade(this.engine.gain, t)
    fade(this.tyre.gain, t)
    fade(this.tick.level.gain, t)
    fade(this.click.level.gain, t)
    for (const hit of this.hits) fade(hit.level.gain, t)
    this.lastHit = -Infinity
  }
}
