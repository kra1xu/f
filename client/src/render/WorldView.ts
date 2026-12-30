import { GhostCar } from './GhostCar'
import type { GhostPose } from '../game/Ghost'
import { RemoteCars } from './RemoteCars'
import { Color, FogExp2, Group, Scene, WebGLRenderer } from 'three'
import { CONFIG } from '@night-slide/shared'
import type { Contact, System, VehicleState, WorldQuery } from '@night-slide/shared'
import { DisposalBag } from '../core/Lifecycle'
import type { FeelHooks } from '../input/controls'
import { createVehicleState } from '../sim/vehicle'
import type { Wall } from '../world/TrackData'
import { TrackWorld } from '../world/TrackWorld'
import { createGround } from './ground'
import { createSky, type Daylight } from './sky'
import { createCourseMesh } from './courseMesh'
import { createCoupe } from './coupe'
import { CameraRig, type ViewMode } from './CameraRig'
import { BodyMotion, interpolate } from './motion'
import { Effects } from './Effects'
import { QualityManager, type Quality } from './QualityManager'

export class WorldView implements System, FeelHooks {
  private readonly bag = new DisposalBag()
  readonly ghost = this.bag.own(new GhostCar())
  readonly remote = this.bag.own(new RemoteCars())
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly rig = new CameraRig()
  private readonly motion = new BodyMotion()
  private readonly quality: QualityManager
  private readonly sky: ReturnType<typeof createSky>
  private readonly ground: ReturnType<typeof createGround>
  private readonly vehicle = new Group()
  private readonly effects = new Effects(this.bag)
  private readonly pose = createVehicleState()
  private course: ReturnType<typeof createCourseMesh> | undefined
  private track: TrackWorld | undefined
  private stage = new DisposalBag()
  private garage = new DisposalBag()
  private car = createCoupe(this.garage)
  private walls: readonly Wall[] = []
  private brightness = 1
  private lost = false
  private phase: Daylight = 'dusk'
  private pitch = 0
  private roll = 0
  private pixelScale = 1

  constructor(canvas: HTMLCanvasElement, private world: WorldQuery) {
    const mobile = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600)
    this.quality = new QualityManager(mobile, window.devicePixelRatio)
    const context = canvas.getContext('webgl2', { alpha: false, antialias: !mobile })
    if (!context) throw new Error('Enable WebGL2 to view Night Slide.')
    this.renderer = this.bag.own(new WebGLRenderer({ canvas, context }))
    const signal = this.bag.signal
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      this.lost = true
    }, { signal })
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false
      this.rig.snap()
      this.effects.reset()
      this.resize()
    }, { signal })
    this.ground = createGround(world.sample(0, 0).height, this.quality.ratio)
    this.bag.own(this.ground.geometry)
    this.bag.own(this.ground.material)
    this.sky = createSky(Math.min(mobile ? 4096 : 8192, this.renderer.capabilities.maxTextureSize))
    this.bag.own(this.sky.geometry)
    this.bag.own(this.sky.material)
    if (this.sky.material.map) this.bag.own(this.sky.material.map)
    this.sky.material.fog = false
    this.sky.renderOrder = 10
    this.vehicle.visible = false
    this.vehicle.add(this.car)
    this.scene.add(this.sky, this.ground, this.vehicle, this.effects.group, this.remote.group, this.ghost.group)
    const observer = new ResizeObserver(() => this.resize())
    this.bag.own(() => observer.disconnect())
    observer.observe(canvas)
    this.resize(false)
    if (world instanceof TrackWorld) this.setTrack(world)
    else this.reset()
  }

  get contextLost() { return this.lost }
  get memory() { return this.renderer.info.memory }
  get ratio() { return this.quality.ratio }
  get mode() { return this.rig.mode }
  get snow() { return this.effects.snow }

  private resize(redraw = true) {
    if (this.lost) return
    const canvas = this.renderer.domElement
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
    this.renderer.setDrawingBufferSize(w, h, this.ratio)
    this.pixelScale = h * this.ratio * .75
    this.rig.resize(w, h)
    if (redraw) this.draw(0)
  }

  setQuality(value: Quality) {
    this.quality.select(value)
    this.resize()
  }

  setReduced(value: boolean) {
    this.rig.reduced = value
    this.rig.snap()
    this.draw(0)
  }

  setSnow(value: boolean) {
    this.effects.snow = value
    this.draw(0)
  }

  setDaylight(value: Daylight) {
    if (value !== this.phase) this.sky.daylight(value)
    this.phase = value
    this.light()
    this.draw(0)
  }

  private light() {
    const snow = this.track?.data.lot?.surface === 'snow'
    const day = this.phase === 'day', night = this.phase === 'night', dawn = this.phase === 'dawn'
    const color = day ? 0x97bce6 : night ? 0x19183c : dawn ? 0xd3818b : snow ? 0x947faa : 0x843d70
    this.scene.fog = new FogExp2(color, this.track?.data.lot ? .006 : .003)
    this.scene.background = new Color(color)
    if (day) this.course?.light(2.7, 3.2, 3.1)
    else if (night) this.course?.light(.39, .46, .71)
    else if (dawn) this.course?.light(1.95, 1.32, 1.26)
    else this.course?.light(1, 1, 1)
    this.car.material.color.setHex(night ? 0xbfc6ff : dawn ? 0xffe6dc : 0xffffff)
  }

  setCar(model: number, paint: number) {
    this.vehicle.remove(this.car)
    this.garage.dispose()
    this.garage = new DisposalBag()
    this.car = createCoupe(this.garage, model, paint)
    this.vehicle.add(this.car)
    this.light()
    this.draw(0)
  }

  setTrack(track: TrackWorld): void {
    if (this.course) this.scene.remove(this.course.group)
    this.stage.dispose()
    this.stage = new DisposalBag()
    this.track = this.world = track
    this.walls = track.data.walls
    this.ground.visible = false
    this.vehicle.visible = true
    this.course = createCourseMesh(track, this.stage)
    this.course.brightness(this.brightness)
    this.scene.add(this.course.group)
    this.light()
    this.reset()
  }

  setMode(mode: ViewMode, redraw = true) {
    this.rig.setMode(mode)
    if (redraw) this.draw(0)
  }

  orbit(dx: number, dy: number): number {
    const angle = this.rig.orbit(dx, dy)
    this.draw(0)
    return angle
  }

  zoom(factor: number) { this.rig.zoom(factor); this.draw(0) }

  setGrid(brightness: number) {
    this.brightness = brightness
    this.course?.brightness(brightness)
    const strength = this.ground.material.uniforms.strength
    if (strength) strength.value = brightness
    this.draw(0)
  }

  cameraImpulse(strength: number) { this.rig.cameraImpulse(strength) }
  fovBoost(amount: number) { this.rig.fovBoost(amount) }

  impact(contact: Contact, speed: number) {
    this.cameraImpulse(speed / 15)
    this.effects.impact(contact, this.pose.y, speed)
  }

  snap(s: Readonly<VehicleState>, clear = false) {
    interpolate(this.pose, s, s, 0)
    this.motion.snap(s)
    this.effects.reset(clear)
    this.rig.snap()
  }

  reset() {
    const start = this.track?.data.spawn
    const s = createVehicleState()
    s.psi = Math.PI / 2
    if (start) Object.assign(s, start)
    else s.y = this.world.sample(0, 0).height
    this.snap(s, true)
    this.course?.setGate(0)
    this.setMode('menu')
  }

  follow(x: number, z: number, heading: number, high: boolean, gate = 0): void {
    this.pose.x = this.track ? x : x % CONFIG.GRID_METRES
    this.pose.z = this.track ? z : z % CONFIG.GRID_METRES
    this.pose.y = this.world.sample(x, z).height
    this.pose.psi = Math.PI / 2 - heading
    this.course?.setGate(gate)
    this.setMode(high ? 'high' : 'chase')
  }

  frame(a: Readonly<VehicleState>, b: Readonly<VehicleState>, alpha: number, dt: number, gate: number,
    ghost?: Readonly<GhostPose>) {
    this.ghost.update(ghost)
    interpolate(this.pose, a, b, alpha)
    this.course?.setGate(gate)
    this.motion.update(this.pose, dt, this.rig.reduced)
    this.draw(dt)
  }

  animate(dt: number) { this.draw(dt) }

  private draw(dt: number) {
    if (this.lost) return
    if (this.quality.observe(dt)) this.resize(false)
    const s = this.pose
    const sample = this.world.sample(s.x, s.z)
    const delta = s.psi - (sample.heading ?? s.psi)
    const a = Math.tan(sample.pitch), b = Math.tan(sample.bank)
    this.pitch = Math.atan(a * Math.cos(delta) + b * Math.sin(delta))
    this.roll = Math.atan(a * Math.sin(delta) - b * Math.cos(delta))
    this.vehicle.position.set(s.x, s.y + .012, s.z)
    this.vehicle.rotation.set(this.pitch, s.psi - Math.PI / 2, this.roll, 'YXZ')
    this.car.animate(this.motion.spin, s.steerAngle, this.motion.pitch.value, this.motion.roll.value)
    this.rig.update(s, this.walls, dt, this.pitch)
    this.course?.lamps(s.x, s.z, s.psi, this.phase === 'night' ? 1 : this.phase === 'day' ? 0 : .21)
    this.sky.position.copy(this.rig.camera.position)
    this.effects.update(s, dt, this.pitch, this.roll, this.quality.detail, this.pixelScale,
      this.mode !== 'results')
    this.renderer.render(this.scene, this.rig.camera)
  }

  dispose(): void {
    this.stage.dispose()
    this.garage.dispose()
    this.bag.dispose()
  }
}
