import { CONFIG } from '@night-slide/shared'

/** Static broad phase. Entries may span several cells and appear once per query. */
export class SpatialHash<T> {
  private readonly columns = new Map<number, Map<number, T[]>>()
  private readonly empty: readonly T[] = []

  constructor(private readonly size: number = CONFIG.cellSize) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('Invalid cell size')
  }

  private visit(x0: number, z0: number, x1: number, z1: number, fn: (x: number, z: number) => void) {
    const xmin = Math.floor(Math.min(x0, x1) / this.size)
    const xmax = Math.floor(Math.max(x0, x1) / this.size)
    const zmin = Math.floor(Math.min(z0, z1) / this.size)
    const zmax = Math.floor(Math.max(z0, z1) / this.size)
    if (!Number.isSafeInteger(xmin) || !Number.isSafeInteger(xmax) ||
        !Number.isSafeInteger(zmin) || !Number.isSafeInteger(zmax)) return
    for (let i = xmin; i <= xmax; i++) {
      for (let j = zmin; j <= zmax; j++) fn(i, j)
    }
  }

  insert(item: T, x0: number, z0: number, x1: number, z1: number): void {
    this.visit(x0, z0, x1, z1, (x, z) => {
      let column = this.columns.get(x)
      if (!column) this.columns.set(x, column = new Map())
      const list = column.get(z)
      if (list) list.push(item)
      else column.set(z, [item])
    })
  }

  /** Borrow the cell for a point lookup. A static triangle is inserted once per cell. */
  at(x: number, z: number): readonly T[] {
    return this.columns.get(Math.floor(x / this.size))?.get(Math.floor(z / this.size)) ?? this.empty
  }

  query(x0: number, z0: number, x1 = x0, z1 = z0): Set<T> {
    const items = new Set<T>()
    this.visit(x0, z0, x1, z1, (x, z) => {
      const cell = this.columns.get(x)?.get(z)
      if (cell) for (const item of cell) items.add(item)
    })
    return items
  }
}
