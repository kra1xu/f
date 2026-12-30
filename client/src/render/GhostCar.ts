import { EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial } from 'three'
import { DisposalBag } from '../core/Lifecycle'
import type { GhostPose } from '../game/Ghost'
import { createCoupe } from './coupe'

/** A visual layer only. It never enters the track query or vehicle simulation. */
export class GhostCar {
  readonly group = new Group()
  private resources = new DisposalBag()
  private car: ReturnType<typeof createCoupe> | undefined
  private model: number | undefined

  constructor() {
    this.group.visible = false
  }

  load(model: number | undefined) {
    this.group.visible = false
    if (model === this.model) return
    this.dispose()
    if (model === undefined) return
    this.model = model
    const bag = this.resources = new DisposalBag()
    const car = this.car = createCoupe(bag, model, 4)
    const tint = bag.own(new MeshBasicMaterial({
      color: 0x36ede8, transparent: true, opacity: .21, depthWrite: false,
    }))
    car.traverse(part => {
      if (part instanceof Mesh) {
        part.material = tint
        part.renderOrder = 2
      }
    })
    const edges = bag.own(new EdgesGeometry(car.geometry, 28))
    const outline = bag.own(new LineBasicMaterial({
      color: 0x95fff8, transparent: true, opacity: .72, depthWrite: false,
    }))
    const rim = new LineSegments(edges, outline)
    rim.renderOrder = 3
    car.add(rim)
    this.group.add(car)
  }

  update(pose: Readonly<GhostPose> | undefined) {
    if (!pose || !this.car) {
      this.group.visible = false
      return
    }
    this.group.position.set(pose.x, pose.y + .012, pose.z)
    this.group.rotation.set(pose.pitch, pose.psi - Math.PI / 2, pose.roll, 'YXZ')
    this.car.animate(pose.spin, pose.steer, 0, 0)
    this.group.visible = true
  }

  dispose() {
    this.group.visible = false
    this.group.clear()
    this.resources.dispose()
    this.model = this.car = undefined
  }
}
