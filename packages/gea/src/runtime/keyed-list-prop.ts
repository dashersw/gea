import { GEA_PROXY_RAW } from './symbols'
import type { Change } from '../store'
import { prepareDirtyFields, rowChanged, rowShown } from './dirty-symbols'
import type { Disposer } from './disposer'
import { followRows } from './list-rows'

// A top-level FUNCTION DECLARATION, not a `const` holding an arrow: an
// unannotated module-scope callable const has no sealed binding subject
// under geatsc (`representation-plan coverage gap for
// VariableDeclaration`) because its `any -> any` signature admits no exact
// ABI. A function declaration is its own emitted callable and needs no
// value carrier. Body is unchanged.
function unwrap(v: any): any {
  return (v && typeof v === 'object' && v[GEA_PROXY_RAW]) || v
}

interface PropEntry {
  key: any
  item: any
  element: Element
}

export interface PropKeyedListConfig {
  container: Element
  anchor: Comment
  disposer: Disposer
  root: any
  prop: string
  key: (item: any, idx: number) => any
  createEntry: (item: any, idx: number) => PropEntry
  patchEntry: (entry: PropEntry, item: any, idx: number) => void
  onByKeyCreated?: (byKey: Map<any, PropEntry>) => void
}

export function keyedListProp(cfg: PropKeyedListConfig): void {
  const container = cfg.container
  const anchor = cfg.anchor
  const disposer = cfg.disposer
  const root = cfg.root
  const prop = cfg.prop
  const keyFn = cfg.key
  const createEntry = cfg.createEntry
  const patchEntry = cfg.patchEntry
  let entries: PropEntry[] = []
  const byKey = new Map<any, PropEntry>()
  if (cfg.onByKeyCreated) cfg.onByKeyCreated(byKey)

  const resolveArr = (): any[] => {
    const v = root?.[prop]
    return Array.isArray(v) ? v : []
  }

  const removeEntry = (entry: PropEntry): void => {
    byKey.delete(entry.key)
    if (entry.element.parentNode) entry.element.parentNode.removeChild(entry.element)
  }

  const firstArr = resolveArr()
  if (firstArr.length > 0) {
    const frag = container.ownerDocument!.createDocumentFragment()
    for (let i = 0; i < firstArr.length; i++) {
      const item = firstArr[i]
      const entry = createEntry(item, i)
      entries.push(entry)
      byKey.set(entry.key, entry)
      frag.appendChild(entry.element)
      if (item && typeof item === 'object') rowShown(item, true)
    }
    container.insertBefore(frag, anchor)
  }

  // Each row of `arr` stands where its entry does. The rows that were
  // replaced or written to are patched.
  const patchStale = (arr: any[]): void => {
    const raw = (arr as any)[GEA_PROXY_RAW] || arr
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i]
      const marked = item && typeof item === 'object'
      if (entries[i].item !== item || (marked && rowChanged(item))) {
        // The row as the list was given it: its bindings keep reading the store.
        patchEntry(entries[i], arr[i], i)
        entries[i].item = item
      }
      if (marked) rowShown(item)
    }
  }

  // The list goes by the keys: it compares the array with the rows it shows.
  // What it is told with only names the rows that were written to.
  const reconcile = (arr: any[], changes?: Change[]): void => {
    prepareDirtyFields(changes)
    const newLen = arr.length
    const oldLen = entries.length

    if (oldLen === 0) {
      if (newLen === 0) return
      // Every row is new.
      const nextEntries = new Array<PropEntry>(newLen)
      const frag = container.ownerDocument!.createDocumentFragment()
      for (let i = 0; i < newLen; i++) {
        const entry = createEntry(arr[i], i)
        nextEntries[i] = entry
        byKey.set(entry.key, entry)
        frag.appendChild(entry.element)
      }
      container.insertBefore(frag, anchor)
      entries = nextEntries
      return
    }

    if (newLen === 0) {
      if (container.childNodes.length === oldLen + 1) {
        container.textContent = ''
        container.appendChild(anchor)
      } else {
        for (let i = oldLen - 1; i >= 0; i--) removeEntry(entries[i])
      }
      entries = []
      byKey.clear()
      return
    }

    const newKeys = new Array<any>(newLen)
    let same = newLen === oldLen
    for (let i = 0; i < newLen; i++) if ((newKeys[i] = keyFn(arr[i], i)) !== entries[i]?.key) same = false
    // The same keys in the same places: only the rows that are out of date are shown again.
    if (same) return patchStale(arr)

    if (container.childNodes.length === oldLen + 1) {
      let disjoint = true
      for (let i = 0; i < newLen; i++) {
        if (byKey.has(newKeys[i])) {
          disjoint = false
          break
        }
      }
      if (disjoint) {
        byKey.clear()
        const nextEntries = new Array<PropEntry>(newLen)
        const nextNodes = new Array<Node>(newLen + 1)
        for (let i = 0; i < newLen; i++) {
          const entry = createEntry(arr[i], i)
          nextEntries[i] = entry
          nextNodes[i] = entry.element
          byKey.set(entry.key, entry)
        }
        nextNodes[newLen] = anchor
        ;(container as any).replaceChildren(...nextNodes)
        entries = nextEntries
        return
      }
    }

    for (let i = 0; i < oldLen; i++) (entries[i] as any)._i = i
    // A 0/1 number vector, not `boolean[]`. geatsc settles an element carrier
    // for this vector that disagrees with the exact primitive-Boolean fact it
    // derives for `!seenOld[i]`, and aborts the whole compile. Numbers carry
    // the same one-bit state with a representation it can settle.
    const seenOld: number[] = []
    for (let i = 0; i < oldLen; i++) seenOld.push(0)
    const nextEntries = new Array<PropEntry>(newLen)
    for (let i = 0; i < newLen; i++) {
      const entry = byKey.get(newKeys[i])
      if (entry) {
        const oldIdx = (entry as any)._i as number
        seenOld[oldIdx] = 1
        nextEntries[i] = entry
      }
    }

    for (let i = oldLen - 1; i >= 0; i--) {
      if (seenOld[i] === 0) removeEntry(entries[i])
    }

    let nextRef: Node = anchor
    for (let i = newLen - 1; i >= 0; i--) {
      let entry = nextEntries[i]
      if (!entry) {
        entry = createEntry(arr[i], i)
        byKey.set(entry.key, entry)
      } else {
        // A row that stays is patched when it was replaced or written to.
        const item = unwrap(arr[i])
        const marked = item && typeof item === 'object' && rowChanged(item)
        if (entry.item !== item || marked) patchEntry(entry, arr[i], i)
        if (marked) rowShown(item)
      }
      if (entry.element.parentNode !== container || entry.element.nextSibling !== nextRef) {
        container.insertBefore(entry.element, nextRef)
      }
      nextEntries[i] = entry
      nextRef = entry.element
    }

    entries = nextEntries
  }

  if (root) {
    const off = followRows(root, [prop], (arr: any[], changes?: Change[]) =>
      reconcile(Array.isArray(arr) ? arr : [], changes),
    )
    disposer.add(off)
  }
}
