import { parse } from '@babel/parser'
import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import type { EmitContext } from '../emit/emit-context.ts'
import type { RelationalClassMatch } from './relational-class.ts'

// The list of one field, written out in place for the embedded target: its
// store tells a list that the field changed and nothing more, and its
// runtime has no list function to call. A browser build calls a function of
// the runtime that every such list of the page shares: see `runtime-list`.

export interface InlinePropKeyedListOptions {
  anchorId: Expression
  containerId?: Expression
  anchorless?: boolean
  listRoot: Expression
  prop: string
  keyFn: Expression
  createEntryArrow: Expression
  patchEntryArrow: Expression
  relMatches: RelationalClassMatch[]
  directMount: boolean
  componentCompact?: boolean
  onSync?: Expression
  ctx: EmitContext
}

const PATCH_ENTRIES = `
    const same = raw === __kl_prev && __kl_entries.length === raw.length;
    __kl_prev = raw;`

// Removing a row without visiting its successors requires a stable key.
// Computed keys may depend on the position, so reconcile those normally.
const PATCH_BY_FIELD = `
    const newLen = arr.length;
    const oldLen = __kl_entries.length;
    const inPlace = raw === __kl_prev;
    __kl_prev = raw;
    const same = inPlace && oldLen === newLen;
    if (!oldLen || (inPlace && newLen > oldLen && changes.length && changes.every(c => c.type === "append"))) {
      if (newLen) __kl_append(arr);
      return;
    }
    if (inPlace && changes.length === 1 && changes[0].type === "remove" && oldLen - newLen === changes[0].count) {
      const removed = __kl_entries.splice(changes[0].start, changes[0].count);
      for (const entry of removed) __kl_remove(entry);
      return;
    }
    if (same && changes.length === 2 && changes[0].aipu && changes[1].aipu) {
      const a = changes[0].arix;
      const b = changes[1].arix;
      const left = __kl_entries[a];
      const right = __kl_entries[b];
      if (a < b && left && right && left.item === __kl_raw(raw[b]) && right.item === __kl_raw(raw[a])) {
        const ref = right.element.nextSibling;
        __kl_container.insertBefore(right.element, left.element);
        __kl_container.insertBefore(left.element, ref);
        __kl_entries[a] = right;
        __kl_entries[b] = left;
        return;
      }
    }`

// Only parse variants used by this compilation. The template is cloned
// before substituting the application's identifiers and expressions.
const entryTemplates = new Map<string, Statement>()

/** `component`: each row is a component, which is marked and shown whole. */
function entryBlock(component: boolean, byField: boolean, options: InlinePropKeyedListOptions) {
  const { directMount } = options
  const anchorless = !!options.anchorless
  const key = `${component}:${byField}:${anchorless}:${directMount}`
  const cached = entryTemplates.get(key)
  if (cached) return cached

  const direct = byField && !component
  const rowKey = (item: string, index: string) => (byField ? `${item}.__KEY_FIELD__` : `__kl_key(${item}, ${index})`)
  const insert = (node: string) =>
    anchorless ? `__kl_container.appendChild(${node});` : `__kl_container.insertBefore(${node}, __kl_anchor);`
  const list = direct ? 'arr' : '__kl_first'
  const render = `
    ${directMount ? '' : 'const frag = __kl_container.ownerDocument.createDocumentFragment();'}
    for (let i = ${direct ? '__kl_entries.length' : '0'}; i < ${list}.length; i++) {
      const entry = __kl_make(${list}[i], i);
      __kl_entries.push(entry);
      ${directMount ? insert('entry.element') : 'frag.appendChild(entry.element);'}
    }
    ${directMount ? '' : insert('frag')}`
  const mount = `
    ${direct ? `const __kl_append = arr => { ${render} };` : ''}
    const __kl_first = __kl_resolve();
    if (__kl_first.length > 0) { ${direct ? '__kl_append(__kl_first);' : render} }`
  // Each observer derives the fields written from the batch.
  const mark = component
    ? 'if (change.row) change.row[GEA_DIRTY] = true;'
    : 'if (change.row) { change.row[GEA_DIRTY] = true; (change.row[GEA_DIRTY_PROPS] ??= new Set()).add(change.field); }'

  const source = `{
  const __kl_container = __CONTAINER__;
  ${anchorless ? '' : 'const __kl_anchor = __ANCHOR__;'}
  const __kl_root = __ROOT__;
  ${byField ? '' : 'const __kl_key = __KEY__;'}
  const __kl_create = __CREATE__;
  const __kl_patch = __PATCH__;
  const __kl_raw = v => v?.[GEA_PROXY_RAW] || v;
  const __kl_resolve = () => {
    const v = __kl_root?.[__PROP__];
    return Array.isArray(v) ? v : [];
  };
  let __kl_entries = [];
  const __kl_byKey = new Map();
  __BYKEY_CREATED__;
  const __kl_remove = (entry) => {
    entry.disposer?.dispose();
    __kl_byKey.delete(entry.key);
    entry.element.remove();
  };
  const __kl_clean = item => {
    if (item?.[GEA_DIRTY]) item[GEA_DIRTY] = false;
    item?.[GEA_DIRTY_PROPS]?.clear();
  };
  const __kl_make = (item, idx) => {
    const entry = __kl_create(item, idx);
    __kl_byKey.set(entry.key, entry);
    __kl_clean(item);
    return entry;
  };
  ${mount}
  let __kl_prev = __kl_raw(__kl_first);
  const __kl_reconcile = (arr, changes = []) => {
    if (!Array.isArray(arr)) arr = [];
    const raw = __kl_raw(arr);
    ${direct ? PATCH_BY_FIELD : PATCH_ENTRIES}
    let indexed = same && changes.length > 0;
    let dirtyOnly = same;
    for (const change of changes) {
      // Derive dirty fields for each observer even on a structural update.
      // An earlier observer may already have cleared the row.
      ${mark}
      if (change.aipu || change.type !== "update") dirtyOnly = false;
      if (indexed) {
        const idx = change.arix;
        if (!change.aipu || idx < 0 || idx >= raw.length || __kl_entries[idx].key !== ${rowKey('raw[idx]', 'idx')}) indexed = false;
      }
    }
    if (indexed) {
      // Read the final value at each position even when it was written
      // several times. Updating the entry also marks that value as seen.
      for (const change of changes) {
        const idx = change.arix;
        const item = arr[idx];
        const entry = __kl_entries[idx];
        if (entry.item !== __kl_raw(item) || item?.[GEA_DIRTY] || change.itemDirty) {
          __kl_clean(item);
          __kl_patch(entry, item, idx);
        }
      }
      return;
    }
    if (dirtyOnly) {
      let i = 0;
      for (; i < raw.length; i++) {
        const item = raw[i];
        if (item?.[GEA_DIRTY]) {
          const entry = __kl_entries[i];
          if (entry.key !== ${rowKey('item', 'i')}) break;
          __kl_patch(entry, arr[i], i);
          __kl_clean(item);
        }
      }
      if (i === raw.length) return;
    }
    ${direct ? '' : 'const newLen = arr.length; const oldLen = __kl_entries.length;'}
    // A retained entry's new slot points back to it. The identity check
    // also handles a stale slot without a second array of visited flags.
    const nextEntries = new Array(newLen);
    for (let i = 0; i < newLen; i++) {
      const entry = __kl_byKey.get(${rowKey('raw[i]', 'i')});
      if (entry) {
        entry._i = i;
        nextEntries[i] = entry;
      }
    }
    for (let i = oldLen - 1; i >= 0; i--) {
      const entry = __kl_entries[i];
      if (nextEntries[entry._i] !== entry) __kl_remove(entry);
    }
    let nextRef = ${anchorless ? 'null' : '__kl_anchor'};
    for (let i = newLen - 1; i >= 0; i--) {
      let entry = nextEntries[i];
      if (!entry) {
        entry = __kl_make(arr[i], i);
      } else if (entry.item !== __kl_raw(raw[i]) || raw[i]?.[GEA_DIRTY]) {
        // A replacement may differ in fields outside the last edit.
        __kl_clean(raw[i]);
        __kl_patch(entry, arr[i], i);
      }
      if (entry.element.parentNode !== __kl_container || entry.element.nextSibling !== nextRef) __kl_container.insertBefore(entry.element, nextRef);
      nextEntries[i] = entry;
      nextRef = entry.element;
    }
    __kl_entries = nextEntries;
  };
  if (__kl_root && typeof __kl_root.observe === "function") {
    const off = __kl_root.observe(__PROP__, (_value, changes) => {
      __kl_reconcile(_value, changes);
    });
    __DISPOSER__.add(off);
  }
}`
  const block = parse(source, {
    sourceType: 'module',
    plugins: ['optionalChaining'],
  }).program.body[0] as Statement
  entryTemplates.set(key, block)
  return block
}

export function buildInlinePropKeyedListBlock(options: InlinePropKeyedListOptions): Statement {
  options.ctx.importsNeeded.add('GEA_DIRTY')
  options.ctx.importsNeeded.add('GEA_DIRTY_PROPS')

  const keyField = directKeyField(options.keyFn)
  // Without the template's locations: they are positions in the template
  // string, and the source map would point them at the user's file.
  const block = t.cloneNode(entryBlock(!!options.componentCompact, !!keyField, options), true, true)
  if (options.onSync) appendUpdateWork(block, options.onSync)
  const anchorExpr = options.anchorless ? t.nullLiteral() : options.anchorId
  replacePlaceholders(block, {
    __ANCHOR__: anchorExpr,
    __CONTAINER__: options.containerId ?? t.memberExpression(options.anchorId, t.identifier('parentNode')),
    __ROOT__: options.listRoot,
    __DISPOSER__: t.identifier(options.ctx.names.disposer),
    __PROP__: t.stringLiteral(options.prop),
    __KEY__: options.keyFn,
    ...(keyField ? { __KEY_FIELD__: keyField } : {}),
    __CREATE__: options.createEntryArrow,
    __PATCH__: options.patchEntryArrow,
  })
  replaceByKeyMarker(block, options.relMatches)
  // The C++ store hub's `observe` notify is payload-less (it signals "the
  // field changed", not the new value), so the observer callback's `_value`
  // arg is empty. Re-read the field via `__kl_resolve()` instead.
  rewriteObserveReconcile(block)
  return block
}

/** The hook of the component is called after each update the list was told of. */
function appendUpdateWork(block: Statement, onSync: Expression) {
  t.traverseFast(block, (node) => {
    if (!t.isArrowFunctionExpression(node) || !t.isBlockStatement(node.body)) return
    const [stmt] = node.body.body
    if (
      t.isExpressionStatement(stmt) &&
      t.isCallExpression(stmt.expression) &&
      t.isIdentifier(stmt.expression.callee, { name: '__kl_reconcile' })
    ) {
      node.body.body.push(t.expressionStatement(t.cloneNode(onSync, true)))
    }
  })
}

// Rewrite the keyed-list observer's `__kl_reconcile(_value, changes)` call
// (the ONLY call whose first arg is the observe-callback's `_value` param)
// to re-resolve the field with `__kl_resolve()`. Other `__kl_reconcile`
// calls use different args and are left untouched.
function rewriteObserveReconcile(node: any): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const value of node) rewriteObserveReconcile(value)
    return
  }
  if (
    node.type === 'CallExpression' &&
    t.isIdentifier(node.callee, { name: '__kl_reconcile' }) &&
    node.arguments.length >= 1 &&
    t.isIdentifier(node.arguments[0], { name: '_value' })
  ) {
    node.arguments[0] = t.callExpression(t.identifier('__kl_resolve'), [])
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    rewriteObserveReconcile(node[key])
  }
}

function directKeyField(expr: Expression): t.Identifier | undefined {
  if (!t.isArrowFunctionExpression(expr)) return
  const [item] = expr.params
  const key = expr.body
  if (
    t.isIdentifier(item) &&
    t.isMemberExpression(key) &&
    !key.computed &&
    t.isIdentifier(key.object, { name: item.name }) &&
    t.isIdentifier(key.property)
  )
    return key.property
}

function replaceByKeyMarker(node: any, relMatches: RelationalClassMatch[]): void {
  const createByKeyAssignments = () =>
    relMatches
      .filter((m) => m.useByKey)
      .map((m) =>
        t.expressionStatement(t.assignmentExpression('=', t.identifier('__byKey_' + m.id), t.identifier('__kl_byKey'))),
      )

  const replaceInBody = (body: Statement[]) => {
    for (let i = 0; i < body.length; i++) {
      const stmt = body[i]
      if (t.isExpressionStatement(stmt) && t.isIdentifier(stmt.expression, { name: '__BYKEY_CREATED__' })) {
        body.splice(i, 1, ...createByKeyAssignments())
        return true
      }
      if (visit(stmt)) return true
    }
    return false
  }

  const visit = (value: any): boolean => {
    if (!value || typeof value !== 'object') return false
    if (Array.isArray(value)) {
      for (const item of value) {
        if (visit(item)) return true
      }
      return false
    }
    if (t.isBlockStatement(value) || t.isProgram(value)) return replaceInBody(value.body as Statement[])
    for (const key of Object.keys(value)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
      if (visit(value[key])) return true
    }
    return false
  }

  visit(node)
}

function replacePlaceholders(node: any, replacements: Record<string, Expression>): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const value = node[i]
      if (isReplacementIdentifier(value, replacements)) node[i] = t.cloneNode(replacements[value.name], true)
      else replacePlaceholders(value, replacements)
    }
    return
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    const value = node[key]
    if (isReplacementIdentifier(value, replacements)) node[key] = t.cloneNode(replacements[value.name], true)
    else replacePlaceholders(value, replacements)
  }
}

function isReplacementIdentifier(node: any, replacements: Record<string, Expression>): node is { name: string } {
  return t.isIdentifier(node) && Object.prototype.hasOwnProperty.call(replacements, node.name)
}
