import type { Disposer } from './disposer'
import { bind } from './bind'
import { patchAttr } from './patch'

export function reactiveAttr(
  el: Element,
  d: Disposer,
  root: any,
  attrName: string,
  pathOrGetter: readonly string[] | (() => unknown),
): void {
  let prev: unknown = undefined
  bind(d, root, pathOrGetter, (v) => {
    prev = patchAttr(el, prev, v, attrName)
  })
}
