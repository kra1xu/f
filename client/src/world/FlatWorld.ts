import type { Contact, OrientedBox, SurfaceSample, WorldQuery } from '@night-slide/shared'

/** Unbounded level asphalt. No walls or obstacles. */
export class FlatWorld implements WorldQuery {
  sample(_x: number, _z: number): SurfaceSample {
    return { height: 0, pitch: 0, bank: 0, surface: 'asphalt', onTrack: true }
  }

  collide(_box: OrientedBox): Contact[] {
    return []
  }
}
