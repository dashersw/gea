import type { Expression, Statement } from '@babel/types'

import type { EmitContext } from '../emit/emit-context.ts'
import { t } from '../../utils/babel-interop.ts'
import type { RelationalClassMatch } from './relational-class.ts'

// A list of one field of a store or a component, in a browser build. Three
// kinds are shown by a function of the runtime made for them, which every
// such list of a page shares. A list is then one call, and what it has of
// its own is what the call hands over: how a row is made, how a row is shown
// again, and its key.
//
//   storeRows  the rows are elements, and the store is a list store, which
//              hands its one list the changes itself
//   fieldRows  the rows are elements found by one field of their object
//   itemRows   each row follows the object it shows: a row that is a
//              component, or one no single function can show again

export interface RuntimeListOptions {
  /** The element the rows are children of. */
  container: Expression
  /** The comment the rows stand before. None: they are the last children. */
  anchor: Expression | null
  listRoot: Expression
  prop: string
  /** `(item, idx) => key`. */
  keyFn: Expression
  /** The function that makes the element of a row. */
  create: t.Identifier
  /** Rows that are elements, found by one field. */
  compact?: {
    key: t.Identifier
    patch: t.Identifier
    view: t.Identifier
    /** The index of a list shown from a module the compiler wrote out as a list store. */
    byKey?: t.Identifier
  }
  relMatches: RelationalClassMatch[]
  /** The bit of a field of a row, by the name `field`: every list by one field that is no list store's has it. */
  fieldMask?: Expression | null
  directMount: boolean
  /** The handlers the rows share read the object of a row from its element. */
  sharedItem: boolean
  /** A row shows its index. */
  renderedIndex: boolean
  /** The component has an `onItemSync`, which is told after each update. */
  hasItemSync: boolean
  /** Which list of the template this is. */
  listIndex: number
  ctx: EmitContext
}

const map = t.identifier('__m')

/** `__m => a = b = __m`: every name comes to have the index. */
function takes(names: t.Identifier[]): Expression {
  return t.arrowFunctionExpression(
    [t.cloneNode(map)],
    names.reduceRight<Expression>((value, name) => t.assignmentExpression('=', name, value), t.cloneNode(map)),
  )
}

/** The arguments a call ends with, each given only where one after it is. */
function trailing(args: (Expression | null | false | undefined)[]): Expression[] {
  let end = args.length
  while (end && !args[end - 1]) end--
  return args.slice(0, end).map((arg) => arg || t.numericLiteral(0))
}

export function buildRuntimeList(options: RuntimeListOptions): Statement {
  const { ctx, compact } = options
  const imports = ctx.importsNeeded
  const disposer = t.identifier(ctx.names.disposer)
  const prop = t.stringLiteral(options.prop)
  // In a browser the hook waits for the bindings the update told: a row that
  // shows its position has the new one by then.
  let after: Expression | null = null
  if (options.hasItemSync) {
    imports.add('listSync')
    after = t.callExpression(t.identifier('listSync'), [
      t.thisExpression(),
      t.numericLiteral(options.listIndex),
      t.cloneNode(disposer),
    ])
  }
  const direct = options.directMount && t.booleanLiteral(true)
  // Rows that are not made of native elements alone go in together: one of
  // them can hold an element that looks at the rows around it as it is
  // connected. See `together` in the runtime.
  const place = (): Expression | false => {
    if (options.directMount) return false
    imports.add('rowsTogether')
    return t.identifier('rowsTogether')
  }

  let callee: string
  let args: Expression[]
  if (compact) {
    const head = [
      options.container,
      options.listRoot,
      prop,
      t.stringLiteral(compact.key.name),
      options.create,
      compact.patch,
      compact.view,
      disposer,
    ]
    if (compact.byKey) {
      callee = 'storeRows'
      args = [...head, takes([compact.byKey]), ...trailing([direct, after])]
    } else {
      callee = 'fieldRows'
      // Only a list whose rows have a bit for each field they show is one of these.
      if (!options.fieldMask) throw new Error('[gea] a list by one field has no bits for the fields of its rows')
      const indexes = options.relMatches.filter((m) => m.useByKey).map((m) => t.identifier('__byKey_' + m.id))
      args = [
        ...head,
        t.arrowFunctionExpression([t.identifier('field')], options.fieldMask),
        ...trailing([indexes.length > 0 && takes(indexes), after, place()]),
      ]
    }
  } else {
    callee = 'itemRows'
    let create: Expression = options.create
    // A row that shows its index is told when it moves, before the hook.
    if (options.renderedIndex) {
      imports.add('rowIndexed')
      imports.add('rowIndexes')
      create = t.callExpression(t.identifier('rowIndexed'), [create])
      after = t.callExpression(t.identifier('rowIndexes'), after ? [after] : [])
    }
    args = [
      options.container,
      options.anchor ?? t.nullLiteral(),
      options.listRoot,
      prop,
      options.keyFn,
      create,
      disposer,
      ...trailing([options.sharedItem && t.booleanLiteral(true), after, place()]),
    ]
  }
  imports.add(callee)
  return t.expressionStatement(t.callExpression(t.identifier(callee), args))
}
