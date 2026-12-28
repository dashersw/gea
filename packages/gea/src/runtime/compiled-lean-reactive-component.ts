import { CompiledComponent } from './compiled-component'
import { createLeanProxy, leanGone, leanObserve } from './compiled-lean-store'
import type { Change } from '../store'

/** Same observer shape as the compiled stores; see `compiled-store.ts`. */
type Handler = (value: unknown, changes: Change[]) => void

export class CompiledLeanReactiveComponent<
  P extends Record<string, any> = Record<string, any>,
> extends CompiledComponent<P> {
  constructor() {
    super()
    return createLeanProxy(this)
  }

  observe(pathOrProp: string | readonly string[], handler: Handler, internal?: symbol): () => void {
    return leanObserve(this, pathOrProp, handler, internal)
  }

  dispose(): void {
    super.dispose()
    leanGone(this)
  }
}

export default CompiledLeanReactiveComponent
