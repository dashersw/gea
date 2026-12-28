/**
 * How many things are putting components in place: a component rendering,
 * or the page being updated. The hooks of the components rendered meanwhile
 * run when the outermost of them is done: see `after-render`, which a build
 * carries only where a component has such a hook.
 */
export const mounts: {
  n: number
  /** Tell the components that wait. `failed`: nothing was put in place, none is told. */
  run?: (report?: boolean, failed?: boolean) => void
} = { n: 0 }

/** Something begins to put components in place: a component rendering, or a store notifying. */
export function beginMount(): void {
  mounts.n++
}

/**
 * It is done. With nothing else under way, the components rendered meanwhile
 * are told. `report` is for a caller that must not throw: the error of a hook
 * is reported and the others still run. Otherwise the first error is thrown
 * once every hook ran.
 */
export function endMount(report?: boolean): void {
  if (!--mounts.n) mounts.run?.(report)
}

/** A render threw. Nothing it built was put in place, so with nothing else under way no hook runs. */
export function failMount(): void {
  if (!--mounts.n) mounts.run?.(false, true)
}
