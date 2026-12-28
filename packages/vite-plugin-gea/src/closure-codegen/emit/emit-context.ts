import type { Statement, Expression } from '@babel/types'
import { t } from '../../utils/babel-interop.ts'
import type { GeaIrRuntimeBase, GeaIrTemplate } from '../ir.ts'
import { nestedNames } from '../keyed-list/row-owner.ts'

export interface DirectFnComponentParams {
  props: string[]
  locals: string[]
}

export interface DirectFnEventTypes {
  eventTypes: Set<string>
  fastEventTypes: Set<string>
}

// Pick names before lowering. User expressions can move into nested factories,
// so even free references must be protected from generated parameters.
export function parameterNames(...sources: t.Node[]) {
  const used = new Set<string>()
  for (const source of sources) {
    t.traverseFast(source, (node) => {
      if (t.isIdentifier(node) || t.isJSXIdentifier(node)) used.add(node.name)
    })
  }
  function free(base: string): string {
    let name = base
    for (let i = 1; used.has(name); i++) name = base + (/\d$/.test(base) ? '_' : '') + i
    return name
  }
  return {
    disposer: free('d'),
    item: free('item'),
    index: free('idx'),
    free,
    used: used as ReadonlySet<string>,
    /** Names declared below the top level. Unknown without the sources. */
    nested: sources.length ? (nestedNames(sources) as ReadonlySet<string>) : undefined,
  }
}

export interface EmitContext {
  names: ReturnType<typeof parameterNames>
  /** Accumulated module-top template decls (hoisted `_tpl<N>` consts). */
  templateDecls: Statement[]
  /** Set of compiler-runtime helper names used (compiler adds imports for these). */
  importsNeeded: Set<string>
  /** Monotonic template counter. */
  tplCounter: number
  /** Monotonic list counter (for stable listId strings). */
  listCounter: number
  /** Resolved lazily, only for classes that actually render a list. */
  hasItemSync?: () => boolean
  /** Monotonic counter for relational-class optimizations (per-compilation
   *  unique `__rowEls_<id>` suffixes). */
  relClassCounter: number
  /** Scratch list used by the event-slot grouper (set during one template's
   *  compileJsxToBlock pass, cleared before the next). */
  _pendingEvents?: Array<{ eventType: string; slotIndex: number; needsCurrentTarget: boolean; handler?: Expression }>
  /** When true, the current compileJsxToBlock is building a keyed-list row's
   *  createItem body. Events are emitted as direct expando assignments
   *  (`el.__on_type = handler`) instead of a `delegateEvent(root, type, pairs,
   *  d)` call — saves one function call + 3 array allocations per row at
   *  1000-row list scale (01_run1k / 07_create10k hot path). The enclosing
   *  keyed-list emitter collects the event types used into
   *  `_rowEventTypes` and emits one install-only `delegateEvent` call at
   *  the LIST scope to guarantee the document listener is attached. */
  _inKeyedListRow?: boolean
  /** Set of event types accumulated from the current keyed-list row's
   *  createItem body (only populated while `_inKeyedListRow` is true). */
  _rowEventTypes?: Set<string>
  /** Keyed-list row event types whose handlers can use the fast dispatcher. */
  _rowFastEventTypes?: Set<string>
  /** input event slot index -> same-element value expression. Used to fold
   *  value reconciliation into the existing delegated input handler. */
  _inputValueExprByEventSlot?: Map<number, any>
  /** Whether the current JSX block already guarantees a document click
   *  delegate for fast `__gc` handlers. */
  _documentClickDelegateInstalled?: boolean
  /**
   * Expression used as the reactive root (`this` for class components,
   * `props` for function components, or an Identifier pointing to a loop var
   * inside a keyed-list item template).
   */
  reactiveRoot: Expression
  /**
   * Destructuring bindings in scope. Map from identifier name to the source
   * MemberExpression it aliases. E.g. `const { scores } = props` produces
   * `bindings.set('scores', props.scores)`; expressions like `scores.X` in JSX
   * get rewritten to `props.scores.X` so reactive tracking resolves to the
   * real store path.
   */
  bindings: Map<string, Expression>
  /**
   * Row parameters of the lists being compiled, innermost included, with how
   * many enclosing lists use each name. A list read from one of them has no
   * store to subscribe to and follows the row instead.
   */
  rowParams?: Map<string, number>
  /**
   * Binds the locals a guard branch declares (see `foldConditionalReturn`)
   * into `bindings` the way the component's own body binds them, and returns
   * the statements the branch must keep. Set for function components; class
   * templates drop a branch's declarations instead.
   */
  bindBranchLocals?: (stmts: Statement[], bindings: Map<string, Expression>) => Statement[]
  /**
   * Names of `get`-accessor methods on the current class. Used to force
   * getter-form for `this.X` reactive bindings when `X` is a derived value —
   * path form would only track `this.X` but derived getters frequently read
   * from foreign stores whose changes path-form can't observe.
   */
  classGetters: Set<string>
  /** Local function components that can be called as direct DOM factories. */
  directFnComponents?: Set<string>
  /** Positional prop order for direct local function component factories. */
  directFnComponentParams?: Map<string, DirectFnComponentParams>
  /** Compile `props.*` expressions as one-shot reads instead of reactive bindings. */
  oneShotProps?: boolean
  /** Positional direct-factory prop locals in the current function component. */
  oneShotPropLocals?: Set<string>
  /** Direct-factory prop locals whose callsites always pass string literals. */
  oneShotStringPropLocals?: Set<string>
  /** Static string prop facts for direct local function component factories. */
  directFnStringProps?: Map<string, Set<string>>
  /** Direct local function component factories whose generated bodies do not read disposer `d`. */
  directFnNoDisposer?: Set<string>
  /** Static direct local function components that can be called through a generated factory. */
  directFnFactoryAliases?: Map<string, string>
  /** Event types written directly by direct function factories. Call sites install delegation once. */
  directFnEventTypes?: Map<string, DirectFnEventTypes>
  /** Class components proven safe for compiler-emitted direct construction. */
  directClassComponents?: Set<string>
  /** Imported function components already compiled to DOM factory functions. */
  directFactoryComponents?: Set<string>
  /**
   * The default imports of this module that are list stores, each with the
   * field that has its list: see `transformCompiledStoreModule`.
   */
  listStoreImports?: Map<string, string>
  /** IR templates emitted while lowering JSX in the current module. */
  irTemplates?: GeaIrTemplateRecord[]
  /** Component currently being lowered for IR association. */
  currentIrComponent?: string
  /** Runtime base selected for the current component. */
  currentIrRuntimeBase?: GeaIrRuntimeBase
  /**
   * True when compiling for the embedded/native (geatsc) backend — the IR
   * build (`GEA_IR_OUT` / `options.ir.enabled`). Lets emit paths pick the form
   * the embedded runtime needs where it differs from web (e.g. the keyed-list
   * observer re-resolves the field because the C++ store hub's notify is
   * payload-less). Unset for web builds and direct `transformFile` test calls,
   * so web behavior is unchanged.
   */
  embedded?: boolean
  /**
   * True when the output is for a browser. Every context of a compile carries
   * it, the ones of function components too, which `embedded` does not reach.
   * What only a browser build gets is decided by this.
   */
  web?: boolean
  /** The `append` under way for each parent whose children are all direct components. */
  _appendGroups?: Map<object, t.CallExpression>
}

export interface GeaIrTemplateRecord {
  component: string
  runtimeBase: GeaIrRuntimeBase
  template: GeaIrTemplate
}

export function createEmitContext(reactiveRoot?: Expression, names = parameterNames()): EmitContext {
  return {
    names,
    templateDecls: [],
    importsNeeded: new Set(),
    tplCounter: 0,
    listCounter: 0,
    relClassCounter: 0,
    reactiveRoot: reactiveRoot ?? t.thisExpression(),
    bindings: new Map(),
    classGetters: new Set(),
  }
}

/**
 * Scan preceding statements for destructuring declarations and populate the
 * EmitContext's bindings map. Called by the file-level transformer before JSX
 * emission so member-chain substitution knows about them.
 *
 * Handles:
 *   - `const { a, b } = expr`                  → a → expr.a, b → expr.b
 *   - `const { a: x, b: y } = expr`            → x → expr.a, y → expr.b
 *   - `const { a, ...rest } = expr`            → a → expr.a (rest ignored)
 *   - `const a = expr.path`                    → a → expr.path
 * Non-reactive sources (literals, numeric exprs) are still recorded; the
 * substitution just passes them through, which is harmless.
 *
 * `keepLocal` opts declarations out: their names stay real locals (and shadow
 * any outer binding), so callers must keep those declarations in the output.
 */
export function collectBindings(
  stmts: Statement[],
  bindings: Map<string, Expression>,
  keepLocal?: (init: Expression) => boolean,
): void {
  for (const stmt of stmts) {
    if (!t.isVariableDeclaration(stmt)) continue
    for (const decl of stmt.declarations) {
      if (!decl.init) continue
      if (keepLocal?.(decl.init)) {
        for (const name of Object.keys(t.getBindingIdentifiers(decl.id))) bindings.delete(name)
        continue
      }
      if (t.isObjectPattern(decl.id)) {
        for (const prop of decl.id.properties) {
          if (!t.isObjectProperty(prop)) continue
          if (!t.isIdentifier(prop.key)) continue
          const sourceKey = prop.key.name
          let localName: string
          if (t.isIdentifier(prop.value)) localName = prop.value.name
          else continue
          // Build MemberExpression: <init>.sourceKey
          const mem = t.memberExpression(cloneExpr(decl.init), t.identifier(sourceKey))
          bindings.set(localName, mem)
        }
      } else if (t.isIdentifier(decl.id)) {
        bindings.set(decl.id.name, cloneExpr(decl.init as Expression))
      }
    }
  }
}

/**
 * True when evaluating `init` again at every read would change behavior: it
 * constructs something whose identity must survive (`new`, `class`), or it
 * writes state. Such a local has to stay a real variable. Nested function
 * bodies are skipped because they don't run when the local is read.
 */
export function initializerNeedsLocal(node: any): boolean {
  if (!node || typeof node !== 'object') return false
  if (t.isNewExpression(node) || t.isClassExpression(node)) return true
  if (t.isAssignmentExpression(node) || t.isUpdateExpression(node)) return true
  if (t.isUnaryExpression(node, { operator: 'delete' })) return true
  if (t.isFunction(node)) return false
  if (Array.isArray(node)) return node.some(initializerNeedsLocal)
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    if (initializerNeedsLocal(node[key])) return true
  }
  return false
}

/** Shallow clone to avoid AST aliasing hazards when substituting. */
function cloneExpr(expr: Expression): Expression {
  return t.cloneNode(expr) as Expression
}
