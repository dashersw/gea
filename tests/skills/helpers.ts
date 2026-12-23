import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { geaPlugin } from '../../packages/vite-plugin-gea/src/index'

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

export function parseTs(relPath: string): ts.SourceFile {
  const full = join(REPO_ROOT, relPath)
  const text = readFileSync(full, 'utf8')
  const kind = relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  return ts.createSourceFile(full, text, ts.ScriptTarget.Latest, true, kind)
}

/** Syntax-only exported value names from a TS/TSX entry module (~1ms, no ts.createProgram). */
export function readValueExports(relPath: string): string[] {
  const sf = parseTs(relPath)
  const names: string[] = []
  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const spec of stmt.exportClause.elements) {
        if (!spec.isTypeOnly) names.push(spec.name.text)
      }
      continue
    }
    const exported =
      ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!exported) continue
    if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
      names.push(stmt.name.text)
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) names.push(decl.name.text)
      }
    }
  }
  return names
}

/** Extracts property names of an interface declaration from source. */
export function readInterfacePropertyNames(relPath: string, interfaceName: string): string[] {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === interfaceName) {
      return stmt.members
        .filter(
          (m): m is ts.PropertySignature =>
            ts.isPropertySignature(m) && (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name)),
        )
        .map((m) => (m.name as ts.Identifier | ts.StringLiteral).text)
    }
  }
  throw new Error(`interface ${interfaceName} not found in ${relPath}`)
}

/** Extracts an interface declaration from source (comments stripped, optional rename). */
export function readInterfaceSnippet(relPath: string, interfaceName: string, publicName = interfaceName): string {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === interfaceName) {
      const members = stmt.members.map((m) => `  ${m.getText(sf).replace(/;$/, '')}`)
      return `interface ${publicName} {\n${members.join('\n')}\n}`
    }
  }
  throw new Error(`interface ${interfaceName} not found in ${relPath}`)
}

/** Extracts the RHS text of a `type Foo = ...` alias declaration. */
export function readTypeAliasText(relPath: string, typeName: string): string {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt) && stmt.name.text === typeName) {
      return stmt.type.getText(sf)
    }
  }
  throw new Error(`type ${typeName} not found in ${relPath}`)
}

/** Extracts the string-literal members of a `type Foo = 'a' | 'b'` union alias. */
export function readStringUnion(relPath: string, typeName: string): string[] {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt) && stmt.name.text === typeName && ts.isUnionTypeNode(stmt.type)) {
      return stmt.type.types.map((t) => {
        if (ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal)) return t.literal.text
        throw new Error(`non-string member in union ${typeName} in ${relPath}`)
      })
    }
  }
  throw new Error(`type ${typeName} not found in ${relPath}`)
}

/** Extracts keys from a top-level `const <varName> = { ... }` object literal (unwrapping `as const`). */
export function readObjectKeys(relPath: string, varName: string): string[] {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== varName || !decl.initializer) continue
      const expr = ts.isAsExpression(decl.initializer) ? decl.initializer.expression : decl.initializer
      if (ts.isObjectLiteralExpression(expr)) {
        return expr.properties.map((p) => {
          if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
            return p.name.text
          }
          throw new Error(`unsupported property in ${varName} of ${relPath}`)
        })
      }
    }
  }
  throw new Error(`const ${varName} = { ... } not found in ${relPath}`)
}

/** Extracts a top-level numeric literal `const <varName> = <number>`. */
export function readNumericConst(relPath: string, varName: string): number {
  const sf = parseTs(relPath)
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        decl.name.text === varName &&
        decl.initializer &&
        ts.isNumericLiteral(decl.initializer)
      ) {
        return Number(decl.initializer.text)
      }
    }
  }
  throw new Error(`numeric const ${varName} not found in ${relPath}`)
}

/** Compiles a virtual TSX snippet through the real `@geajs/vite-plugin` transform hook. */
export async function compileJsx(source: string, filename = '/virtual/skill-check.tsx'): Promise<string> {
  const plugin = geaPlugin()
  const transform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform?.handler
  assert.ok(transform, 'geaPlugin() must expose a transform hook')
  const result = await transform.call({} as never, source, filename)
  if (!result) return source
  return typeof result === 'string' ? result : result.code
}
