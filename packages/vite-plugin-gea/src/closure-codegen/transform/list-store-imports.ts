import { readFileSync } from 'node:fs'

import { transformDottedObserveCalls } from './transform-observe-paths.ts'
import { transformCompiledStoreModule, type ResolveImportPath } from './transform-store.ts'

// What each file holds and what was found for it.
const files = new Map<string, { source: string; field: string | undefined }>()

/**
 * The field that has the list of the store in `file`, when the compiler
 * writes that module out as a list store: one that hands its list the changes
 * itself. A list shown from any other store follows the array and its rows.
 *
 * The file is read as the plugin reads a store module of a browser build.
 */
export function listStoreFieldOf(
  file: string,
  resolveImportPath: ResolveImportPath,
  embedded = false,
): string | undefined {
  try {
    const source = readFileSync(file, 'utf8')
    const cached = files.get(file)
    if (cached?.source === source) return cached.field
    const field = /\bclass\s+Component\s+extends\s+Store\b/.test(source)
      ? undefined
      : transformCompiledStoreModule(
          transformDottedObserveCalls(source)?.code ?? source,
          file,
          resolveImportPath,
          embedded,
        )?.listStore
    files.set(file, { source, field })
    return field
  } catch {
    // A module that is no file: what it holds is not known here.
    return
  }
}
