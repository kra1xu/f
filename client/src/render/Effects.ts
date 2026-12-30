import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial,
  Points, ShaderMaterial,
} from 'three'
import { CONFIG, createPrng } from '@night-slide/shared'
import type { Contact, VehicleState } from '@night-slide/shared'
import type { DisposalBag } from '../core/Lifecycle'
import { DEFAULT_TUNING } from '../sim/tuning'

/** One preallocated strip per rear tire. Every six vertices are independent. */
class Trail {
  private readonly data = new BufferAttribute(new Float32Array(CONFIG.skidSegments * 18), 3)
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>
  private cursor = 0
  private count = 0
  private x = 0
  private y = 0
  private z = 0
  private dx = 0
  private dz = 0
  linked = false

  constructor(bag: DisposalBag) {
    const geometry = bag.own(new BufferGeometry())
    geometry.setAttribute('position', this.data.setUsage(DynamicDrawUsage))
    const material = bag.own(new MeshBasicMaterial({
      color: 0x100d21, side: DoubleSide, transparent: true, opacity: .66, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }))
    material.forceSinglePass = true
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.clear()
  }

  clear() {
    this.cursor = this.count = 0
    this.linked = false
    this.mesh.visible = false
    this.mesh.geometry.setDrawRange(0, 0)
  }

  sample(x: number, y: number, z: number, dx: number, dz: number) {
    if (this.linked) {
      if ((x - this.x) ** 2 + (z - this.z) ** 2 < .0144) return
      const i = this.cursor * 6
      this.data.setXYZ(i, this.x - this.dx, this.y, this.z - this.dz)
      this.data.setXYZ(i + 1, this.x + this.dx, this.y, this.z + this.dz)
      this.data.setXYZ(i + 2, x - dx, y, z - dz)
      this.data.setXYZ(i + 3, x - dx, y, z - dz)
      this.data.setXYZ(i + 4, this.x + this.dx, this.y, this.z + this.dz)
      this.data.setXYZ(i + 5, x + dx, y, z + dz)
      this.cursor = (this.cursor + 1) % CONFIG.skidSegments
      this.count = Math.min(CONFIG.skidSegments, this.count + 1)
      this.mesh.geometry.setDrawRange(0, 6 * this.count)
      this.mesh.visible = true
      this.data.needsUpdate = true
    }
    this.x = x
    this.y = y
    this.z = z
    this.dx = dx
    this.dz = dz
    this.linked = true
  }
}

const vertex = `
  attribute vec4 flight;
  uniform float seconds, pixels;
  varying float opacity;
  varying vec3 tint;
  void main() {
    float age = seconds - flight.w;
    vec3 p = position;
    float size;
    #ifdef FLAKES
      p += vec3(sin(seconds + p.z), -seconds * 2.4, seconds * .43);
      p = mod(p - cameraPosition + 16., 32.) - 16.;
      opacity = .85 * (1. - smoothstep(9., 16., length(p)));
      p += cameraPosition;
      size = .045;
      tint = vec3(.91,.97,1.);
    #else
      p += flight.xyz * age;
      #ifdef EMBERS
        p.y -= 7. * age * age;
        opacity = max(0., 1. - age * 2.4);
        size = .105;
        tint = vec3(1.,.34 + .55 * opacity,.04);
      #else
        opacity = .27 * max(0., 1. - age * .74);
        size = .48 + age * 1.9;
        tint = vec3(.76,.73,.85);
      #endif
    #endif
    vec4 eye = modelViewMatrix * vec4(p,1.);
    gl_Position = opacity > 0. ? projectionMatrix * eye : vec4(3.,3.,3.,1.);
    gl_PointSize = clamp(size * pixels / max(1.,-eye.z),1.,200.);
  }
`
const fragment = `
  varying float opacity;
  varying vec3 tint;
  void main() {
    vec2 d = gl_PointCoord * 2. - 1.;
    float mask = 1. - smoothstep(.02,1.,dot(d,d));
    gl_FragColor = vec4(tint, opacity * mask);
    #include <colorspace_fragment>
  }
`

class Spray {
  private last = 0
  private readonly positions: BufferAttribute
  private readonly flight: BufferAttribute
  readonly points: Points<BufferGeometry, ShaderMaterial>
  private cursor = 0
  private count = 0

  constructor(bag: DisposalBag, private readonly size: number, mode: string, private readonly lifetime = Infinity) {
    const geometry = bag.own(new BufferGeometry())
    this.positions = new BufferAttribute(new Float32Array(size * 3), 3).setUsage(DynamicDrawUsage)
    this.flight = new BufferAttribute(new Float32Array(size * 4), 4).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', this.positions)
    geometry.setAttribute('flight', this.flight)
    const material = bag.own(new ShaderMaterial({
      defines: { [mode]: 1 }, transparent: true, depthWrite: false,
      uniforms: { seconds: { value: 0 }, pixels: { value: 500 } },
      vertexShader: vertex, fragmentShader: fragment,
    }))
    this.points = new Points(geometry, material)
    this.points.frustumCulled = false
    this.clear()
  }

  clear() {
    this.count = this.cursor = 0
    this.points.visible = false
    this.points.geometry.setDrawRange(0, 0)
  }

  emit(x: number, y: number, z: number, t: number, vx: number, vy: number, vz: number) {
    this.last = t
    this.points.visible = true
    this.positions.setXYZ(this.cursor, x, y, z)
    this.flight.setXYZW(this.cursor, vx, vy, vz, t)
    this.positions.needsUpdate = this.flight.needsUpdate = true
    this.cursor = (this.cursor + 1) % this.size
    this.count = Math.min(this.count + 1, this.size)
    this.points.geometry.setDrawRange(0, this.count)
  }

  tick(seconds: number, pixels: number) {
    if (this.count && seconds - this.last > this.lifetime) this.clear()
    this.points.material.uniforms.seconds!.value = seconds
    this.points.material.uniforms.pixels!.value = pixels
  }
}

export function sliding(s: Readonly<VehicleState>) {
  const slip = Math.atan2(s.vy - DEFAULT_TUNING.b * s.yawRate, Math.abs(s.vx))
  return Math.hypot(s.vx, s.vy) > CONFIG.smokeSpeed && Math.abs(slip) > CONFIG.smokeSlip
}

export class Effects {
  readonly group = new Group()
  private readonly trails: readonly Trail[]
  private readonly smoke: Spray
  private readonly sparks: Spray
  private readonly flakes: Spray
  private readonly rand = createPrng(3771)
  private time = 0
  private emission = 0
  snow = false

  constructor(bag: DisposalBag) {
    this.trails = [new Trail(bag), new Trail(bag)]
    this.smoke = new Spray(bag, CONFIG.smokePool, 'PLUME', 1 / .74)
    this.sparks = new Spray(bag, 180, 'EMBERS', 1 / 2.4)
    this.flakes = new Spray(bag, 1400, 'FLAKES')
    for (let i = 0; i < 1400; i++) this.flakes.emit(this.rand()*32, this.rand()*32, this.rand()*32, 0, 0, 0, 0)
    this.flakes.points.visible = false
    this.group.add(this.trails[0]!.mesh, this.trails[1]!.mesh, this.smoke.points,
      this.sparks.points, this.flakes.points)
  }

  reset(clear = false) {
    this.emission = 0
    this.smoke.clear()
    this.sparks.clear()
    for (let i = 0; i < 2; i++) {
      if (clear) this.trails[i]!.clear()
      this.trails[i]!.linked = false
    }
  }

  impact(hit: Contact, y: number, speed: number) {
    if (speed < 2) return
    const n = Math.min(42, Math.ceil(speed * 2))
    for (let i = 0; i < n; i++) {
      this.sparks.emit(hit.px, y + .33, hit.pz, this.time,
        hit.nx * 3 + this.rand() * 7 - 3.5, this.rand() * 5, hit.nz * 3 + this.rand() * 7 - 3.5)
    }
  }

  update(s: Readonly<VehicleState>, dt: number, pitch: number, roll: number, detail: number, pixels: number, moving = true) {
    this.time += dt
    this.smoke.tick(this.time, pixels)
    this.sparks.tick(this.time, pixels)
    this.flakes.tick(this.time, pixels)
    this.flakes.points.visible = this.snow
    this.flakes.points.geometry.setDrawRange(0, Math.round(1400 * detail))
    if (!moving || !sliding(s)) {
      this.emission = 0
      this.trails[0]!.linked = this.trails[1]!.linked = false
      return
    }
    const cos = Math.cos(s.psi), sin = Math.sin(s.psi)
    this.emission += dt * detail * 85
    const count = Math.floor(this.emission)
    this.emission -= count
    for (let i = 0; i < 2; i++) {
      const offset = i === 0 ? -.82 : .82
      const x = s.x - DEFAULT_TUNING.b * cos + offset * sin
      const z = s.z + DEFAULT_TUNING.b * sin + offset * cos
      const y = s.y - DEFAULT_TUNING.b * Math.tan(pitch) + offset * Math.tan(roll) + .038
      this.trails[i]!.sample(x, y, z, .112 * sin, .112 * cos)
      for (let j = 0; j < count; j++) {
        this.smoke.emit(x, y + .16, z, this.time, this.rand() - .5, .55 + this.rand(), this.rand() - .5)
      }
    }
  }
}
