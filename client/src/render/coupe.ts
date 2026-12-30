import { Group } from 'three'
import { CONFIG } from '@night-slide/shared'
import type { DisposalBag } from '../core/Lifecycle'
import { GeometryBatch } from './geometry'

export const models = Object.freeze(['Rift GT', 'Nival XR', 'Vesper 8'])
export const paints = Object.freeze([
  '#c6ceff', '#ff405e', '#ff8336', '#ffd950', '#45efc7', '#408cff', '#b670ff', '#373650',
])

function wheel(bag: DisposalBag) {
  const mesh = new GeometryBatch()
  const at = (x: number, r: number, i: number) => ({
    x, y: r * Math.cos(i * Math.PI / 10), z: r * Math.sin(i * Math.PI / 10),
  })
  for (let i = 0; i < 20; i++) {
    mesh.quad(at(-.13, .36, i), at(.13, .36, i), at(.13, .36, i + 1), at(-.13, .36, i + 1), 0x121121)
    for (const sign of [-1, 1]) {
      const face = (r: number, index: number, depth = .13) => at(sign * depth, r, index)
      mesh.triangle(face(.36, i), face(.36, i + 1), face(0, 0), 0x0d0c19)
      mesh.quad(face(.26, i, .132), face(.26, i + 1, .132), face(.24, i + 1, .132), face(.24, i, .132), 0x898aa9)
      if (i % 4 === 0) {
        mesh.quad(face(.25, i, .135), face(.25, i + 1, .135), face(.05, i + 2, .135),
          face(.05, i, .135), 0xbfc4df)
      }
      mesh.triangle(face(.06, i, .14), face(.06, i + 1, .14), face(0, 0, .14), 0xff5476)
    }
  }
  return mesh.mesh(bag)
}

/** Local front is -Z. The body springs about a pivot just above the axles. */
export function createCoupe(bag: DisposalBag, model = 0, paint = 0) {
  const shell = new GeometryBatch()
  const w = CONFIG.carWidth / 2, l = CONFIG.carLength / 2
  const color = parseInt(paints[paint]!.slice(1), 16)
  const trim = 0x17142c, glass = 0x282044, red = 0xff194b
  const hatch = model === 1, muscle = model === 2
  const front = hatch ? -1.32 : muscle ? -.69 : -1.06
  const back = hatch ? 2.08 : muscle ? 1.62 : 1.48
  const roof = hatch ? 1.54 : muscle ? 1.26 : 1.33
  const belt = hatch ? .91 : muscle ? .82 : .79
  const ring = (y: number, width: number, nose: number, tail: number) => {
    const p = (x: number, z: number) => ({ x: x * width, y, z })
    const cut = muscle ? .96 : .87
    return [p(-cut, nose), p(cut, nose), p(1, nose + .14), p(1, tail - .14),
      p(cut, tail), p(-cut, tail), p(-1, tail - .14), p(-1, nose + .14)]
  }
  let lower = ring(.12, w, -l, l)
  const layer = (upper: typeof lower, tint: number) => {
    lower.forEach((v, i) => {
      const j = (i + 1) % lower.length
      shell.quad(v, lower[j]!, upper[j]!, upper[i]!, tint, [1, .84, .55, .64, .75, .55, .42, .62][i]!)
    })
    lower = upper
  }
  const cap = (tint: number) => {
    for (let i = 1; i < lower.length - 1; i++) shell.triangle(lower[0]!, lower[i]!, lower[i + 1]!, tint)
  }
  layer(ring(.24, w, -l, l), trim)
  layer(ring(.56, w, -l, l), color)
  layer(ring(.74, w, -l + (muscle ? 0 : .11), l), trim)
  layer(ring(belt, .96 * w, -l + .22, l - .09), color)
  cap(color)
  lower = ring(belt, w * .94, front, back)
  const roofFront = front + (muscle ? .45 : .68)
  const roofBack = hatch ? 1.82 : .79
  layer(ring(roof - .055, .78 * w, roofFront, roofBack), glass)
  layer(ring(roof, .73 * w, roofFront + .03, roofBack - .04), color)
  cap(hatch ? trim : color)
  for (const sign of [-1, 1]) {
    const x = sign * w
    const stripe = hatch ? 0x79fff0 : 0xff426a
    shell.box(x * .96, .82, front + .42, .2, .075, .14, trim)
    shell.box(x, .26, 0, .016, .045, 1.86, stripe)
    shell.box(.61 * x, .13, l, .24, .10, .08, 0x080814)
    shell.box(.59 * x, .62, -l, .48, .075, .12, 0xddfaff)
    shell.box(x * .72, .68, -l, .2, .028, .16, 0xffffff)
    shell.box(.48 * x, .155, -l, .51, .035, .04, 0xffb866)
    shell.box(.22 * x, belt + .004, front - .37, .1, .012, .55, trim)
    const post = (t: number, z: number) => ({ x: x * (.945 - .16 * t), y: belt + t * (roof - belt - .055), z })
    const corner = back - .19
    shell.quad(post(.02, front + .17), post(.02, corner),
      post(.97, roofBack - .14), post(.97, roofFront + .13), 0x383353)
    const glassPoint = (t: number, z: number) => {
      const p = post(t, z)
      p.x += sign * .006
      return p
    }
    shell.quad(glassPoint(.55, front * .45 + roofFront * .55 + .17), glassPoint(.55, (back + roofBack) / 2 - .24),
      glassPoint(.95, roofBack - .16), glassPoint(.95, roofFront + .16), 0x5a527c)
    shell.quad(glassPoint(0, .24), glassPoint(0, .38), glassPoint(1, .42), glassPoint(1, .28), trim)
    shell.box(x * 1.005, .665, .26, .025, .04, .25, 0x696081)
    shell.box(x, .294, .48, .009, .44, .016, trim)
    for (const z of [-1.25, 1.35]) {
      const lip = (a: number, r: number) => ({
        x: x * 1.016, y: .36 + r * Math.sin(a), z: z + r * Math.cos(a),
      })
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 10, b = a + Math.PI / 10
        shell.quad(lip(a, .34), lip(a, .41), lip(b, .41), lip(b, .34), trim)
      }
    }
    if (muscle) {
      for (let i = 0; i < 3; i++) shell.box(x * (.42 + i * .17), .58, l, .09, .14, .04, red)
      shell.box(x * .18, roof + .002, .26, .21, .006, .93, trim)
      shell.box(x * .18, belt + .002, -1.33, .21, .006, 1.24, trim)
    } else if (hatch) {
      shell.box(.76 * x, .54, l, .14, .26, .03, red)
      shell.box(.58 * x, .58, l, .23, .075, .03, 0xff7191)
    } else {
      shell.box(.49 * x, .6, l, .61, .12, .027, red)
      shell.box(.49 * x, .65, l + .018, .58, .025, .02, 0xffbda8)
      shell.box(.65 * x, belt, l - .24, .055, .21, .14, trim)
      shell.box(.96 * x, .95, l - .24, .04, .13, .32, color)
    }
  }
  for (let i = -2; i <= 2; i++) {
    shell.box(i * .15, .108, l - .09, .034, .13, .22, 0x0d0a1a)
  }
  shell.box(0, .38, l, .44, .145, .025, trim)
  shell.box(0, .403, l + .016, .34, .087, .02, 0xffbea9)
  shell.box(0, .28, -l, 1.03, .17, .035, trim)
  if (hatch) shell.box(0, roof - .035, 1.87, 1.55, .055, .35, trim)
  else shell.box(0, muscle ? belt : 1, l - .18, w * 1.96, .06, .3, trim)
  const root = shell.mesh(bag)
  root.geometry.translate(0, -.45, 0)
  root.position.y = .45
  const chassis = new Group()
  const shadow = new GeometryBatch()
  shadow.box(0, .014, 0, w * 2.17, .006, l * 2.03, 0x100d22)
  chassis.add(shadow.mesh(bag))
  const tire = wheel(bag)
  const wheels = [tire, tire.clone(), tire.clone(), tire.clone()]
  wheels.forEach((mesh, i) => {
    mesh.position.set(i % 2 ? .82 : -.82, .36, i < 2 ? -1.25 : 1.35)
    mesh.rotation.order = 'YXZ'
    chassis.add(mesh)
  })
  root.add(chassis)
  const animate = (spin: number, steer: number, pitch: number, roll: number) => {
    root.rotation.set(pitch, 0, roll)
    chassis.quaternion.copy(root.quaternion).invert()
    chassis.position.set(0, -.45, 0).applyQuaternion(chassis.quaternion)
    for (let i = 0; i < wheels.length; i++) wheels[i]!.rotation.set(spin, i < 2 ? steer : 0, 0)
  }
  animate(0, 0, 0, 0)
  return Object.assign(root, { animate })
}
