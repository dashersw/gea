import type { Disposer } from './disposer'
import { bind } from './bind'

type InputLike = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

export function reactiveValueRead(
  el: InputLike,
  d: Disposer,
  root: any,
  pathOrGetter: readonly string[] | (() => unknown),
): void {
  bind(d, root, pathOrGetter, valueWriter(el))
}

/**
 * The field shows `v`, and is left alone when there is no value. Compiled
 * handlers of a field with a `value` call it after they ran, so what was typed
 * and not taken is taken back. Browser builds only.
 */
export function syncValue(el: InputLike, v: unknown): void {
  if (v === undefined) return
  const s = String(v ?? '')
  if (el.value !== s) el.value = s
}

/** The write step of `reactiveValueRead`. Spread attributes reuse it per element. */
export function valueWriter(el: InputLike): (v: unknown) => void {
  // What a missing value shows as: the field is left alone, and once it has
  // had a value it is emptied.
  let missing: null | undefined
  return (v) => {
    if (v === undefined) v = missing
    else missing = null
    syncValue(el, v)
  }
}

/**
 * The value of an input in a list row, where the compiler writes the row's
 * field into the element without a binding. It follows `valueWriter`: a
 * field that has never had a value leaves the input alone, and after that
 * `null` and `undefined` empty it. Browser builds only.
 */
export function rowValue(el: InputLike & { __vc?: true }, v: unknown): void {
  if (v === undefined && !el.__vc) return
  el.__vc = true
  syncValue(el, v ?? null)
}

export function reactiveValue(
  el: InputLike,
  d: Disposer,
  root: any,
  pathOrGetter: readonly string[] | (() => unknown),
  writeBack?: (v: string) => void,
): void {
  reactiveValueRead(el, d, root, pathOrGetter)
  if (writeBack) {
    const onInput = (): void => {
      writeBack(el.value)
    }
    el.addEventListener('input', onInput)
    d.add(() => el.removeEventListener('input', onInput))
  }
}
