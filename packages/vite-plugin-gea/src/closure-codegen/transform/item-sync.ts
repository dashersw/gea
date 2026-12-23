import type { ClassDeclaration, File } from '@babel/types'
import { t } from '../../utils/babel-interop.ts'

interface SourceModule {
  file: string
  ast: File
}

export type ResolveClassModule = (importer: string, source: string) => SourceModule | undefined

/** Resolve once, at the first keyed list in this class. Ordinary components
 * never have to load another module to decide whether to emit the hook. */
export function itemSyncDetector(owner: ClassDeclaration, ast: File, file = '', resolve?: ResolveClassModule) {
  let result: boolean | undefined
  return () => (result ??= hasHook(owner, { file, ast }, resolve, new Set()))
}

function hasHook(
  owner: ClassDeclaration,
  module: SourceModule,
  resolve: ResolveClassModule | undefined,
  seen: Set<string>,
): boolean {
  for (const member of owner.body.body) {
    if ((!t.isClassMethod(member) && !t.isClassProperty(member)) || member.static) continue
    const key = member.key
    if (
      !t.isStringLiteral(key, { value: 'onItemSync' }) &&
      (member.computed || !t.isIdentifier(key, { name: 'onItemSync' }))
    )
      continue
    return t.isClassMethod(member) ? member.kind === 'method' : t.isFunction(member.value)
  }
  if (!t.isIdentifier(owner.superClass)) return false
  const name = owner.superClass.name
  if (name === 'Component' || name === 'ReactiveComponent') return false
  return lookup(module, name, false, resolve, seen)
}

// Follow the actual binding. A different export or a static method in the
// same module must not opt an unrelated component into list notifications.
function lookup(
  module: SourceModule,
  name: string,
  exported: boolean,
  resolve: ResolveClassModule | undefined,
  seen: Set<string>,
): boolean {
  const key = module.file + '#' + exported + ':' + name
  if (seen.has(key)) return false
  seen.add(key)

  function imported(source: string, target: string): boolean {
    if (!resolve || !module.file || !source.startsWith('.')) return false
    const base = resolve(module.file, source)
    return !!base && lookup(base, target, true, resolve, seen)
  }

  for (const node of module.ast.program.body) {
    if (t.isExportDefaultDeclaration(node) && exported && name === 'default') {
      if (t.isClassDeclaration(node.declaration)) return hasHook(node.declaration, module, resolve, seen)
      if (t.isIdentifier(node.declaration)) return lookup(module, node.declaration.name, false, resolve, seen)
    }
    if (t.isExportNamedDeclaration(node) && exported) {
      for (const spec of node.specifiers) {
        if (!t.isExportSpecifier(spec) || !t.isIdentifier(spec.exported, { name })) continue
        if (node.source) return imported(node.source.value, spec.local.name)
        return lookup(module, spec.local.name, false, resolve, seen)
      }
    }
    if (exported && !t.isExportNamedDeclaration(node)) continue
    const decl = t.isExportDeclaration(node) && 'declaration' in node ? node.declaration : node
    if (t.isClassDeclaration(decl) && decl.id?.name === name) return hasHook(decl, module, resolve, seen)
    if (!t.isImportDeclaration(node)) continue
    const spec = node.specifiers.find((s) => s.local.name === name)
    if (t.isImportDefaultSpecifier(spec)) return imported(node.source.value, 'default')
    if (t.isImportSpecifier(spec) && t.isIdentifier(spec.imported))
      return imported(node.source.value, spec.imported.name)
  }
  return false
}
