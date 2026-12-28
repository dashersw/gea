import type { Disposer } from './disposer'
import { observeDirect } from './compiled-lean-store'
import { classOfRows } from './keyed-list/one-key'
import { subscribe } from './subscribe'

export function relationalClassProp(
  d: Disposer,
  root: any,
  prop: string,
  map: Record<string, Element> | ((key: any) => unknown),
  cls: string,
  initial: unknown,
): void {
  const lookup: (k: any) => unknown =
    typeof map === 'function' ? (map as any) : (k) => (map as Record<string, Element>)[k]
  let prev: any = initial
  const flip = (val: unknown): void => {
    if (val === prev) return
    classOfRows(lookup(prev), '')
    classOfRows(lookup(val), cls)
    prev = val
  }
  if (root) d.add(observeDirect(root, prop, flip) || subscribe(root, [prop], (val: unknown) => flip(val)))
}
