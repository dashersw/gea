import { parse } from '@babel/parser'
import type { Expression, Statement } from '@babel/types'

import { t } from '../../utils/babel-interop.ts'

import type { EmitContext } from '../emit/emit-context.ts'
import type { RelationalClassMatch } from './relational-class.ts'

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
  fieldMask?: Expression | null
  compact?: { key: t.Identifier; patch: t.Identifier; create: t.Identifier; view: t.Identifier }
  directMount: boolean
  componentCompact?: boolean
  renderedIndex?: boolean
  onSync?: Expression
  ctx: EmitContext
}

function compactBlock(masked: boolean, directMount: boolean) {
  const key = `compact:${masked}:${directMount}`
  const cached = entryTemplates.get(key)
  if (cached) return cached
  const source = `{
  const __kl_container = __CONTAINER__;
  const __kl_root = __ROOT__;
  const __kl_patch = (node, item) => {
    node[GEA_DOM_ITEM] = item;
    __PATCH_ROW__(node, item);
  };
  const __kl_raw = (v) => (v && v[GEA_PROXY_RAW]) || v;
  const __kl_resolve = () => {
    const v = __kl_root[__PROP__];
    return Array.isArray(v) ? v : [];
  };
  // Initial values and the first subscription delivery enter through
  // the same path. An empty list needs no reconciliation state yet.
  let __kl_reconcile = arr => {
    if (Array.isArray(arr) && arr.length) __kl_init(arr);
  };
  const __kl_init = (firstArr) => {
    let __kl_prev = __kl_raw(firstArr);
    // The DOM already owns the row order. Keep a single key-to-element
    // index and allocate an ordered buffer only during a full reorder.
    let __kl_byKey;
    const __kl_reset = () => {
      __kl_byKey = new Map();
      __BYKEY_CREATED__;
    };
    __kl_reset();
    __MASK_LOOKUP__
    const __kl_clean = (item) => {
      if (typeof item !== "object") return;
      if (item[GEA_DIRTY]) item[GEA_DIRTY] = false;
      item[GEA_DIRTY_PROPS]?.clear();
    };
    const __kl_remove = (key) => {
      const entry = __kl_byKey.get(key);
      __kl_byKey.delete(key);
      entry.remove();
    };
    const __kl_make = (raw) => {
      ${directMount ? '' : 'const frag = document.createDocumentFragment();'}
      for (let i = __kl_byKey.size; i < raw.length; i++) {
        const item = raw[i];
        const entry = __CREATE_ROW__(item, i);
        __kl_byKey.set(item.__KEY_FIELD__, entry);
        ${directMount ? '__kl_container' : 'frag'}.appendChild(entry);
        __kl_clean(item);
      }
      ${directMount ? '' : '__kl_container.appendChild(frag);'}
    };
    const __kl_replaceAll = (raw) => {
      const newLen = raw.length;
      const retained = __kl_byKey;
      __kl_reset();
      const nodes = new Array(newLen);
      for (let i = 0; i < newLen; i++) {
        const item = raw[i];
        // The new object can have more differences than the fields edited
        // after it was assigned. Never mask a full replacement.
        __kl_clean(item);
        let entry = retained.get(item.__KEY_FIELD__);
        if (entry) __kl_patch(entry, item);
        else entry = __CREATE_ROW__(item, i);
        nodes[i] = entry;
        __kl_byKey.set(item.__KEY_FIELD__, entry);
      }
      __kl_container.replaceChildren(...nodes);
    };
    __APPLY_EDITS__
    __kl_reconcile = (arr, changes = []) => {
      if (!Array.isArray(arr)) arr = [];
      const raw = __kl_raw(arr);
      const same = raw === __kl_prev;
      if (same && changes.length === 1 && changes[0].type === "remove" && __kl_byKey.size - raw.length === 1) {
        const idx = changes[0].start;
        if (idx >= 0 && idx < __kl_byKey.size) {
          const children = __kl_container.children;
          const nodes = children.length === __kl_byKey.size
            ? children
            : Array.from(children).filter(node => node[GEA_DOM_ITEM] !== undefined);
          __kl_remove(nodes[idx][GEA_DOM_ITEM].__KEY_FIELD__);
          return;
        }
      }
      __kl_prev = raw;
      let structural = false;
      let sparse = changes.length > 0 && changes.length < raw.length;
      let appended = 0;
      let indexed = changes.length > 0;
      for (let i = 0; i < changes.length; i++) {
        const change = changes[i];
        if (same) appended = change.type === "append" ? appended + change.count : NaN;
        if (!change.aipu || !(change.arix >= 0 && change.arix < raw.length)) indexed = false;
        if (change.aipu || change.type !== "update" || change.field === __KEY_NAME__) structural = true;
        if (!change.row) sparse = false;
        __PREPARE_MASK__
      }
      if (same && __kl_byKey.size === raw.length) {
        if (sparse && !structural) {
          for (let i = 0; i < changes.length; i++) {
            const row = changes[i].row;
            if (!row[GEA_DIRTY]) continue;
            const entry = __kl_byKey.get(row.__KEY_FIELD__);
            if (__kl_raw(entry?.[GEA_DOM_ITEM]) === row) {
              __PATCH_ROW__(entry, row);
              __kl_clean(row);
            }
          }
          return;
        }
        if (indexed && changes.length === 2) {
          const a = changes[0].arix;
          const b = changes[1].arix;
          // A view subscribed after the writes already has the new order.
          // Compare against this view's nodes before exchanging them.
          const children = __kl_container.children;
          const entryA = children[a];
          const entryB = children[b];
          if (a < b && entryA?.[GEA_DOM_ITEM] === raw[b] && entryB?.[GEA_DOM_ITEM] === raw[a]) {
            const refB = entryB.nextSibling;
            __kl_container.insertBefore(entryB, entryA);
            __kl_container.insertBefore(entryA, refB);
            return;
          }
        }
        if (indexed) {
          for (const change of changes) {
            const item = raw[change.arix];
            if (change.previousValue?.__KEY_FIELD__ !== item.__KEY_FIELD__) return __kl_replaceAll(raw);
            __kl_clean(item);
            __kl_patch(__kl_byKey.get(item.__KEY_FIELD__), item);
          }
          return;
        }
        if (!structural) {
          for (let i = 0; i < raw.length; i++) {
            const item = raw[i];
            if (item[GEA_DIRTY]) {
              __STORE_FIELDS__
              __kl_patch(__kl_byKey.get(item.__KEY_FIELD__), item);
              __kl_clean(item);
            }
          }
          return;
        }
      }

      if (!__kl_byKey.size || (appended && appended === arr.length - __kl_byKey.size)) {
        __kl_make(raw);
        return;
      }

      if (!raw.length) {
        if (__kl_container.childNodes.length === __kl_byKey.size) {
          __kl_container.textContent = "";
        } else for (const node of __kl_byKey.values()) node.remove();
        __kl_byKey.clear();
        return;
      }

      __kl_replaceAll(raw);
    };

    // A first mount has no previous nodes to reconcile. The entire
    // current value is authoritative, even after several queued changes.
    __kl_make(__kl_prev);
  };

  if (__kl_root && typeof __kl_root.observe === "function") {
    const off = __kl_root.observe(__PROP__, (_value, changes) => {
      __kl_reconcile(_value, changes);
    }, GEA_PROXY_RAW, __VIEW__);
    __DISPOSER__.add(off);
  }
  // Derived lists can return fresh records on every read. In that case the
  // key is the stable identity. A store with direct access supplies its own
  // lookup using the current backing array.
  __VIEW__.index ||= row => __kl_raw(__kl_resolve()).findIndex(item => item.__KEY_FIELD__ === row.__KEY_FIELD__);
  __kl_reconcile(__VIEW__.read?.() ?? __kl_resolve());
}`
  const block = listBlock(source, masked)
  entryTemplates.set(key, block)
  return block
}

function listBlock(template: string, masked: boolean) {
  // Each observer derives its own mask from the batch. Dynamic consumers
  // retain the field Set, and older stores can still supply an existing Set.
  const prepare = masked
    ? 'if (change.row) change.row[GEA_DIRTY] |= __kl_bit(change.field);'
    : 'if (change.row) { change.row[GEA_DIRTY] = true; (change.row[GEA_DIRTY_PROPS] ??= new Set()).add(change.field); }'
  const source = template
    .replace(
      '__APPLY_EDITS__',
      masked
        ? `
      __VIEW__.patch = (arr, edits) => {
        if (edits.length === 2) __kl_remove(edits[1].__KEY_FIELD__);
        else if (edits[0] === __KEY_NAME__) __kl_replaceAll(arr);
        else {
          const mask = __kl_bit(edits[0]) >>> 1;
          for (let i = 1; i < edits.length; i += 3) {
            const row = edits[i];
            __PATCH_ROW__(__kl_byKey.get(row.__KEY_FIELD__), row, mask);
          }
        }
      };`
        : '',
    )
    .replace('__MASK_LOOKUP__', masked ? 'const __kl_bit = field => __BIT__;' : '')
    .replace('__PREPARE_MASK__', prepare)
    .replace(
      '__STORE_FIELDS__',
      masked
        ? 'if (item[GEA_DIRTY_PROPS]) for (const field of item[GEA_DIRTY_PROPS]) item[GEA_DIRTY] |= __kl_bit(field);'
        : '',
    )
    .replace('__DISPOSE_ENTRY__', masked ? '' : 'entry.disposer?.dispose();')
  return parse(source, {
    sourceType: 'module',
    plugins: ['optionalChaining'],
  }).program.body[0] as Statement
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

type EntryKind = 'component' | 'masked' | 'plain'

// Only parse variants used by this compilation. The template is cloned
// before substituting the application's identifiers and expressions.
const entryTemplates = new Map<string, Statement>()

function entryBlock(kind: EntryKind, byField: boolean, options: InlinePropKeyedListOptions) {
  const { directMount } = options
  const anchorless = !!options.anchorless
  const web = !options.ctx.embedded
  const wrapUpdate = !!(options.renderedIndex || options.onSync)
  const key = `${web}:${kind}:${byField}:${anchorless}:${wrapUpdate}:${directMount}`
  const cached = entryTemplates.get(key)
  if (cached) return cached

  const direct = byField && kind !== 'component'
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

  const source = `{
  const __kl_container = __CONTAINER__;
  ${anchorless ? '' : 'const __kl_anchor = __ANCHOR__;'}
  const __kl_root = __ROOT__;
  ${byField ? '' : 'const __kl_key = __KEY__;'}
  const __kl_create = __CREATE__;
  const __kl_patch = __PATCH__;
  __MASK_LOOKUP__
  const __kl_raw = v => v?.[GEA_PROXY_RAW] || v;
  const __kl_resolve = () => {
    const v = __kl_root?.[__PROP__];
    return Array.isArray(v) ? v : [];
  };
  let __kl_entries = [];
  const __kl_byKey = new Map();
  __BYKEY_CREATED__;
  const __kl_remove = (entry) => {
    __DISPOSE_ENTRY__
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
      ${kind === 'component' ? 'if (change.row) change.row[GEA_DIRTY] = true;' : '__PREPARE_MASK__'}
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
          __STORE_FIELDS__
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
  ${
    web
      ? `const off = subscribe(__kl_root, [__PROP__], ${wrapUpdate ? `(_value, changes) => {__kl_reconcile(_value, changes);}` : '__kl_reconcile'});
  __DISPOSER__.add(off);`
      : `  if (__kl_root && typeof __kl_root.observe === "function") {
    const off = __kl_root.observe(__PROP__, (_value, changes) => {
      __kl_reconcile(_value, changes);
    });
    __DISPOSER__.add(off);
  }
`
  }
}`
  const block = listBlock(source, kind === 'masked')
  entryTemplates.set(key, block)
  return block
}

export function buildInlinePropKeyedListBlock(options: InlinePropKeyedListOptions): Statement {
  options.ctx.importsNeeded.add('GEA_DIRTY')
  options.ctx.importsNeeded.add('GEA_DIRTY_PROPS')

  const keyField = directKeyField(options.keyFn)
  let sourceBlock: Statement
  if (options.compact && options.anchorless) {
    sourceBlock = compactBlock(!!options.fieldMask, options.directMount)
  } else {
    const kind = options.componentCompact ? 'component' : options.fieldMask ? 'masked' : 'plain'
    if (!options.ctx.embedded) options.ctx.importsNeeded.add('subscribe')
    sourceBlock = entryBlock(kind, !!keyField, options)
  }
  // Without the template's locations: they are positions in the template
  // string, and the source map would point them at the user's file.
  const block = t.cloneNode(sourceBlock, true, true)
  if (options.renderedIndex || options.onSync) appendUpdateWork(block, options)
  const anchorExpr = options.anchorless ? t.nullLiteral() : options.anchorId
  replacePlaceholders(block, {
    __ANCHOR__: anchorExpr,
    __CONTAINER__: options.containerId ?? t.memberExpression(options.anchorId, t.identifier('parentNode')),
    __ROOT__: options.listRoot,
    __DISPOSER__: t.identifier(options.ctx.names.disposer),
    __PROP__: t.stringLiteral(options.prop),
    __KEY__: options.keyFn,
    ...(keyField ? { __KEY_FIELD__: keyField } : {}),
    ...(options.compact
      ? {
          __PATCH_ROW__: options.compact.patch,
          __CREATE_ROW__: options.compact.create,
          __VIEW__: options.compact.view,
          __KEY_FIELD__: options.compact.key,
          __KEY_NAME__: t.stringLiteral(options.compact.key.name),
        }
      : {}),
    __CREATE__: options.createEntryArrow,
    __PATCH__: options.patchEntryArrow,
    ...(options.fieldMask ? { __BIT__: options.fieldMask } : {}),
  })
  replaceByKeyMarker(block, options.relMatches)
  // Embedded/native target only: the C++ store hub's `observe` notify is
  // payload-less (it signals "the field changed", not the new value), so the
  // observer callback's `_value` arg is empty. Re-read the field via
  // `__kl_resolve()` instead. The web reactive store DOES pass the array as
  // `_value`, so on web we keep `_value` — re-resolving + copying it on every
  // notify is redundant. Gated on `ctx.embedded` (set only for the geatsc/IR build)
  // so the two targets emit the form each one needs.
  if (options.ctx.embedded) rewriteObserveReconcileForEmbedded(block)
  return block
}

// A retained keyed element may have moved even if its item is identical.
// Only emit the loop for lists whose render expressions read the index.
const REFRESH_POSITIONS = parse(`
  for (let i = 0; i < __kl_entries.length; i++) {
    const position = __kl_entries[i].position;
    if (position.current !== i) {
      position.current = i;
      position._fire();
    }
  }`).program.body[0]

function appendUpdateWork(block: Statement, options: InlinePropKeyedListOptions) {
  t.traverseFast(block, (node) => {
    if (!t.isArrowFunctionExpression(node) || !t.isBlockStatement(node.body)) return
    const [stmt] = node.body.body
    if (
      t.isExpressionStatement(stmt) &&
      t.isCallExpression(stmt.expression) &&
      t.isIdentifier(stmt.expression.callee, { name: '__kl_reconcile' })
    ) {
      if (options.renderedIndex) node.body.body.push(t.cloneNode(REFRESH_POSITIONS, true, true))
      if (options.onSync) node.body.body.push(t.expressionStatement(options.onSync))
    }
  })
}

// See the `ctx.embedded` branch in buildInlinePropKeyedListBlock: rewrite the
// keyed-list observer's `__kl_reconcile(_value, changes)` call (the ONLY call
// whose first arg is the observe-callback's `_value` param) to re-resolve the
// field with `__kl_resolve()`. Other `__kl_reconcile`/`__kl_init` calls use
// different args and are left untouched.
function rewriteObserveReconcileForEmbedded(node: any): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const value of node) rewriteObserveReconcileForEmbedded(value)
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
    rewriteObserveReconcileForEmbedded(node[key])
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
