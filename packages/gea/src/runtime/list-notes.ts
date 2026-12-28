import type { Change } from '../store'
import { listChange } from './array-change'
import { links } from './links'
import { followRows } from './list-rows'

// A list that the compiler writes out goes by what happened to its array:
// rows went in at the end, rows went out, two rows changed places. A page
// that has such a list carries this module, and every list of the page is
// told that from then on. A list store that keeps its lists itself takes its
// notes the same way: see `links`.
//
// The lists of the runtime compare the array with the rows they show, and
// need none of it: see `keyed-list`.
links.change = listChange

// Notes of one kind stay as they are. A mix becomes one note that the order
// changed, and the notes of the rows written to after it.
links.sorted = (noted, mixed, prop, pathParts) => {
  let kind: string | undefined
  noted?.forEach((c) => {
    const next = c.row ? 'row' : c.aipu ? 'place' : c.type!
    // More than one note of any other kind is a mix as well.
    if (kind && (kind !== next || (next !== 'row' && next !== 'append' && next !== 'remove' && next !== 'place')))
      mixed = true
    kind = next
  })
  return mixed ? [{ type: 'reorder', prop, pathParts } as Change, ...(noted ?? []).filter((c) => c.row)] : noted
}

/**
 * `fn` follows the array at `path` of `root`, a store or a component, and
 * the rows in it: it is called with the array and with what happened to it.
 */
export function subscribeRows<V>(
  root: object | null | undefined,
  path: readonly string[],
  fn: (v: V, changes?: Change[]) => void,
): () => void {
  return followRows(root, path, fn)
}
