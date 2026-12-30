import { Group } from 'three'
import type { CarPacket } from '@night-slide/shared'
import { DisposalBag } from '../core/Lifecycle'
import { createCoupe } from './coupe'

interface Remote {
  bag: DisposalBag
  root: Group
  mesh: ReturnType<typeof createCoupe>
  model: number
  paint: number
}

export class RemoteCars {
  readonly group = new Group()
  private readonly cars = new Map<string, Remote>()
  update(packets: readonly CarPacket[]) {
    for (const [id, car] of this.cars) {
      if (packets.some(p => p.id === id && p.model === car.model && p.paint === car.paint)) continue
      this.group.remove(car.root)
      car.bag.dispose()
      this.cars.delete(id)
    }
    for (const p of packets) {
      let car = this.cars.get(p.id)
      if (!car) {
        const bag = new DisposalBag()
        const root = new Group()
        const mesh = createCoupe(bag, p.model, p.paint)
        root.add(mesh)
        this.group.add(root)
        car = { root, mesh, bag, model: p.model, paint: p.paint }
        this.cars.set(p.id, car)
      }
      car.root.position.set(p.x, p.y + .012, p.z)
      car.root.rotation.y = p.psi - Math.PI / 2
      car.mesh.animate(p.tick * p.speed / 7.2, 0, 0, 0)
    }
  }
  dispose() { this.update([]) }
}
