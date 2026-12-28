/**
 * The state of a form control.
 *
 * An attribute such as `checked` or `selected` only gives a control the state
 * it starts with. Once the user has touched the control, or a script has set
 * its state, the attribute no longer decides anything: the property does. So
 * a binding to one of these writes the property, and keeps the attribute too,
 * for markup rendered on a server and for selectors that read it.
 *
 * Browser builds only. Nothing here is compiled for a native target.
 */
import { bind } from './bind'
import type { Disposer } from './disposer'
import { syncValue } from './reactive-value'

type Source = readonly string[] | (() => unknown)

/**
 * `checked`, `selected`, `indeterminate`, `muted`: the attribute and the
 * property of that name. A `<video>` reads its `muted` attribute only when
 * the parser creates it, and never afterwards.
 */
export function reactiveState(el: Element, d: Disposer, root: object, name: string, source: Source): void {
  const state = el as unknown as Record<string, boolean>
  bind(d, root, source, (value) => {
    const on = !!value
    // `indeterminate` has no attribute.
    if (name !== 'indeterminate') el.toggleAttribute(name, on)
    if (state[name] !== on) state[name] = on
  })
}

/**
 * The value of a `<select>`: the option with that value is the selected one.
 * Which option that is depends on the options there are, and those can arrive
 * after the value and change under it, so the value is applied again whenever
 * the options change.
 *
 * A `<select multiple>` takes an array: every option whose value is in it is
 * selected.
 */
export function reactiveSelectValue(el: HTMLSelectElement, d: Disposer, root: object, source: Source): void {
  let wanted: unknown
  let controlled = false
  const apply = (): void => {
    if (!controlled) return
    let one = wanted
    if (Array.isArray(wanted)) {
      if (el.multiple) {
        const options = el.options
        for (let i = 0; i < options.length; i++) {
          const on = wanted.includes(options[i].value)
          if (options[i].selected !== on) options[i].selected = on
        }
        return
      }
      // One option at most: the first value there is.
      one = wanted[0]
    }
    syncValue(el, one ?? null)
  }
  bind(d, root, source, (value) => {
    controlled ||= value !== undefined
    // The texts of an array are read here, so that a change inside it
    // applies the value again.
    wanted = Array.isArray(value) ? value.map(String) : value
    apply()
  })
  if (typeof MutationObserver !== 'function') return
  const options = new MutationObserver(apply)
  options.observe(el, { childList: true, subtree: true })
  d.add(() => options.disconnect())
}
