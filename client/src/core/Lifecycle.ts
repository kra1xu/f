type Resource = { dispose(): void } | (() => void)

export class DisposalBag {
  private readonly controller = new AbortController()
  private readonly resources = new Set<Resource>()

  get signal(): AbortSignal { return this.controller.signal }

  own<T extends Resource>(resource: T): T {
    if (this.signal.aborted) throw new Error('DisposalBag is closed')
    this.resources.add(resource)
    return resource
  }

  dispose(): void {
    if (this.signal.aborted) return
    this.controller.abort()
    const errors: unknown[] = []
    for (const resource of Array.from(this.resources).reverse()) {
      try {
        if (typeof resource === 'function') resource()
        else resource.dispose()
      } catch (error) {
        errors.push(error)
      }
    }
    this.resources.clear()
    if (errors.length) throw new AggregateError(errors, 'Resource cleanup failed')
  }
}
