import { DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector4 } from 'three'
import { createPrng } from '@night-slide/shared'
import type { DisposalBag } from '../core/Lifecycle'
import type { Gate, Point, Prop, Section, Wall } from '../world/TrackData'
import type { TrackWorld } from '../world/TrackWorld'
import { lateral } from '../world/spline'
import { between, GeometryBatch, raised } from './geometry'
import { highlands } from './highlands'

function pavement(bag: DisposalBag) {
  const size = 512
  const pixels = new Uint8Array(size * size * 4)
  const random = createPrng(3047)
  for (let i = 0; i < pixels.length; i += 4) {
    const x = (i / 4) % size, z = Math.floor(i / 4 / size)
    const seam = x < 2 || z < 2
    const n = Math.round((seam ? 100 : 185) + 60 * random())
    pixels[i] = pixels[i + 1] = pixels[i + 2] = n
    pixels[i + 3] = 255
  }
  const map = bag.own(new DataTexture(pixels, size, size))
  map.wrapS = map.wrapT = RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

function barrier(batch: GeometryBatch, wall: Wall) {
  const { a, b, height, color, kind } = wall
  const length = Math.hypot(a.x - b.x, a.z - b.z)
  const shade = .5 + .35 * Math.abs(b.x - a.x) / length
  batch.panel(a, b, height, color, shade)
  if (kind === 'trunk') return
  const band = (y: number, h: number, tint: number) => {
    batch.panel(raised(a, y), raised(b, y), h, tint)
  }
  if (kind === 'rail') {
    band(height, .065, 0xff81a1)
    return
  }
  // Ribbed steel sides and upper corner markings on the actual wall plane.
  const dx = (a.z - b.z) * .032 / length, dz = (b.x - a.x) * .032 / length
  const rib = (m: number) => {
    const p = between(a, b, m / length)
    return { x: p.x + dx, y: p.y + .1, z: p.z + dz }
  }
  for (let m = .12; m < length - .2; m += .42) {
    batch.panel(rib(m), rib(m + .13), height - .2, color, .25)
  }
  batch.panel(raised(rib(.12), height - .46), raised(rib(.65), height - .46), .09, 0xffdd97)
}

function propMesh(batch: GeometryBatch, p: Prop) {
  const { x, y, z, height: h } = p
  if (p.kind === 'container') {
    const a = { ...p, bank: 0 }
    const l = lateral(a, p.width / 2), r = lateral(a, -p.width / 2)
    const top = (side: Point, f: number) => ({
      x: side.x + f * Math.cos(p.psi), y: y + h, z: side.z - f * Math.sin(p.psi),
    })
    const d = p.length / 2
    batch.quad(top(l, d), top(r, d), top(r, -d), top(l, -d), p.color)
    return
  }
  const ring = (radius: number, level: number, i: number) => ({
    x: x + radius * Math.cos(i * Math.PI / 4), y: y + level * h, z: z + radius * Math.sin(i * Math.PI / 4),
  })
  function tier(base: number, peak: number, width: number, top: number, color: number) {
    for (let i = 0; i < 8; i++) {
      batch.quad(ring(width, base, i), ring(width, base, i + 1),
        ring(top, peak, i + 1), ring(top, peak, i), color, .72 + .28 * Math.sin(i))
    }
  }
  if (p.kind === 'cone') {
    batch.box(x, y + .02, z, p.width, .08, p.length, 0x141526)
    tier(.1, .48, .21, .14, p.color)
    tier(.48, .69, .14, .095, 0xffefcf)
    tier(.69, 1, .095, .03, p.color)
  } else {
    for (let i = 0; i < 3; i++) {
      const start = .16 + .21 * i
      const r = h * (.23 - .038 * i)
      tier(start, start + .42, r, 0, 0x124155)
      tier(start + .11, start + .43, .81 * r, 0, 0xc3d3ff)
    }
  }
}

function markings(batch: GeometryBatch, a: Section, b: Section, index: number, mountain: boolean) {
  const stripe = (from: number, to: number, color: number) => {
    const at = (p: Section, u: number) => raised(lateral(p, u * p.width / 2), .016)
    batch.quad(at(a, from), at(b, from), at(b, to), at(a, to), color)
  }
  const snow = a.surface === 'snow'
  for (const sign of [-1, 1]) {
    stripe(sign * .935, sign * .957, snow ? 0x544d77 : 0xe9d5bd)
    stripe(sign * .96, sign, index % 4 < 2 ? 0xff467d : 0x463863)
    if (mountain) {
      const cliff = (s: Section) => {
        const base = lateral(s, sign * s.width / 2)
        return { base, foot: raised(base, -150) }
      }
      const c = cliff(a), d = cliff(b)
      batch.quad(c.base, d.base, d.foot, c.foot, 0x382746)
    }
  }
  if (index % 4 < 2) stripe(-.012, .012, snow ? 0x76699a : 0xffbd66)
}

function gateMesh(batch: GeometryBatch, gate: Gate, active: boolean) {
  const color = active ? 0x55ffec : 0xff4587
  for (const sign of [-1, 1]) {
    const p = lateral(gate, sign * gate.width / 2)
    batch.box(p.x, p.y, p.z, .24, 3.8, .24, 0x312645)
    batch.box(p.x, p.y + .4, p.z, .26, 3.25, .26, color)
    batch.box(p.x, p.y + 3.8, p.z, .42, .22, .42, 0xffe6ec)
  }
  if (!active) return
  for (const sign of [-1, 1]) {
    const tip = lateral(gate, sign * 1.65)
    batch.quad(raised(tip, 4.7), raised(gate, 3.8), raised(gate, 3.25), raised(tip, 4.15), color)
  }
}

export function createCourseMesh(world: TrackWorld, bag: DisposalBag) {
  const group = new Group()
  const { lot, walls, props, sections, checkpoints } = world.data
  const snow = lot?.surface === 'snow'
  const terrain = new GeometryBatch(), road = new GeometryBatch()
  const solids = new GeometryBatch(), lines = new GeometryBatch()
  // Short ground triangles keep depth interpolation precise at low camera angles.
  function plane(x: number, y: number, z: number, width: number, depth: number, color: number) {
    const cols = Math.ceil(width / 48), rows = Math.ceil(depth / 48)
    const point = (i: number, j: number) => ({
      x: x + width * (i / cols - .5), y, z: z + depth * (j / rows - .5),
    })
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        terrain.quad(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1), color)
      }
    }
  }
  plane(0, lot ? -.05 : -61, 0, 1900, 1900, snow ? 0x635d86 : 0x201e38)
  if (lot) plane(lot.x, -.015, lot.z, lot.width, lot.depth, snow ? 0xa2aed4 : 0x453951)
  for (const { a, b, c, surface } of world.triangles) {
    road.triangle(a, b, c, surface === 'snow' ? 0xc2caf2 : 0x373047)
  }
  sections.forEach((s, i) => markings(lines, s, sections[(i + 1) % sections.length]!, i, !lot))
  if (!lot) highlands(solids, sections)
  for (const w of walls) barrier(solids, w)
  for (const p of props) propMesh(solids, p)
  for (const gate of checkpoints) gateMesh(solids, gate, false)
  const map = pavement(bag)
  const base = solids.mesh(bag)
  const surfaces = [base]
  const headlights = { value: new Vector4() }
  const intensity = { value: 0 }

  for (const batch of [road, terrain]) {
    const mesh = batch.mesh(bag, true)
    surfaces.push(mesh)
    mesh.material.map = map
    // Evaluate the beams on the road itself so they follow elevation and bank.
    mesh.material.onBeforeCompile = shader => {
      shader.uniforms.headlights = headlights
      shader.uniforms.intensity = intensity
      shader.vertexShader = 'varying vec2 roadXZ;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nroadXZ = position.xz;')
      shader.fragmentShader = `
        varying vec2 roadXZ;
        uniform vec4 headlights;
        uniform float intensity;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 delta = roadXZ - headlights.xy;
        float along = dot(delta, headlights.zw);
        float side = abs(dot(delta, vec2(-headlights.w, headlights.z)));
        float spread = max(0.1, along * .29 + .34);
        float beam = smoothstep(1.7, 3.4, along) * (1. - smoothstep(4., 25., along));
        beam *= 1. - smoothstep(.08, 1., abs(side - .68) / spread);
        float tail = max(0., 1. - length(vec2(along + 2.15, side - .55) * vec2(.65, 1.)));
        outgoingLight += intensity * (vec3(.112,.13,.17) * beam + vec3(.32,.008,.04) * tail * tail);
        #include <opaque_fragment>
      `)
    }
    group.add(mesh)
  }
  const stripes = lines.mesh(bag)
  group.add(stripes, base)
  // Active markers have the same topology. Upload them once and draw one range.
  const markers = new GeometryBatch()
  for (const gate of checkpoints) gateMesh(markers, gate, true)
  const marker = markers.mesh(bag)
  marker.material.polygonOffset = true
  marker.material.polygonOffsetFactor = -2
  marker.material.polygonOffsetUnits = -2
  const stride = marker.geometry.getAttribute('position').count / Math.max(1, checkpoints.length)
  marker.geometry.setDrawRange(0, stride)
  group.add(marker)
  return {
    group,
    lamps(x: number, z: number, psi: number, power: number) {
      headlights.value.set(x, z, Math.cos(psi), -Math.sin(psi))
      intensity.value = power
    },
    light(r: number, g: number, b: number) {
      for (const mesh of surfaces) mesh.material.color.setRGB(r, g, b)
    },
    setGate(index: number) {
      marker.geometry.setDrawRange(index * stride, index >= 0 && index < checkpoints.length ? stride : 0)
    },
    brightness(value: number) { stripes.material.color.setScalar(value) },
  }
}
