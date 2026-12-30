import { parse } from '@babel/parser'
import type { ClassDeclaration, Expression, File, ImportDeclaration, Statement } from '@babel/types'
import { existsSync, readFileSync } from 'node:fs'

import { COMPILER_RUNTIME_ID } from '../../virtual-modules.ts'
import { parseModule } from '../../parse/parser.ts'
import { generate, t } from '../../utils/babel-interop.ts'
import {
  sourceSpan,
  storeFieldsToIr,
  storeGettersToIr,
  storeIrId,
  storeMethodsToIr,
  type GeaIrConstant,
  type GeaIrStore,
} from '../ir.ts'
import { lowerListSearches, lowerRowAssignments } from './list-search.ts'
import { isScalarType, lowerListWrites, replaceLeanPlaceholders } from './list-store-codegen.ts'
import { classHasDecorators } from './transform-components.ts'

export interface StoreTransformResult {
  code: string
  changed: boolean
  // First store's IR (back-compat for single-store callers).
  ir?: GeaIrStore
  // IR for EVERY store class in the module. A module may declare several
  // `extends Store` classes (maps' index.device.tsx has MapInput + RailState);
  // all of them must reach the IR or the geatsc backend loses the typed
  // compiled-store lowering for every store in the module.
  irs?: GeaIrStore[]
  /**
   * The module was written out as a list store, one that keeps its fields,
   * its list and the handlers of its value itself: the field that has the list.
   */
  listStore?: string
}

export type ResolveImportPath = (importer: string, source: string) => string | null

function hasUnsafeStorePattern(ast: File, storeLocalName: string): boolean {
  let unsafe = false

  function walk(node: any) {
    if (!node || typeof node !== 'object' || unsafe) return

    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }

    if (t.isIdentifier(node) && (node.name === 'flushSync' || node.name === 'silent')) {
      unsafe = true
      return
    }
    if (
      (t.isMemberExpression(node, { computed: true }) || t.isOptionalMemberExpression(node, { computed: true })) &&
      t.isStringLiteral(node.property) &&
      (node.property.value === 'flushSync' || node.property.value === 'silent')
    ) {
      unsafe = true
      return
    }

    if (
      (t.isMemberExpression(node) || t.isOptionalMemberExpression(node)) &&
      t.isIdentifier(node.object, { name: storeLocalName })
    ) {
      unsafe = true
      return
    }

    if (
      t.isNewExpression(node) &&
      t.isIdentifier(node.callee, { name: storeLocalName })
    ) {
      unsafe = true
      return
    }

    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type' || key === 'comments' || key === 'leadingComments' || key === 'trailingComments') {
        continue
      }
      walk(node[key])
    }
  }

  walk(ast.program)
  return unsafe
}

export function transformCompiledStoreModule(
  source: string,
  moduleId = '<unknown>',
  resolveImportPath?: ResolveImportPath,
  embedded = false,
): StoreTransformResult | null {
  if (!source.includes('extends Store')) return null
  if (source.includes('CompiledStore')) return null

  let ast: File
  try {
    ast = parseModule(source)
  } catch {
    return null
  }

  const imported = findStoreImport(ast, moduleId, resolveImportPath)
  if (!imported) return null
  const classDecls = findStoreClasses(ast, imported.localName)
  if (classDecls.length === 0) return null
  const constants = collectImportedLiteralConstants(ast, moduleId, resolveImportPath)
  const fallbackIrs = classDecls.map((classDecl) => buildStoreIr(classDecl, moduleId, 'compiled', constants, ast))
  // The IR carries each store method's ORIGINAL body, which the gea-embedded
  // backend compiles verbatim — even when this module keeps the legacy
  // untransformed `extends Store` class. The treeshaker, working only from the
  // bundled class, can drop a module-local free function the method calls (e.g.
  // a profiling helper gated behind a disabled flag the bundler folds away),
  // leaving the IR-emitted method with a call to a now-undefined function. Keep
  // such free functions alive with a value reference the treeshaker can't remove.
  const fallbackKeepAlive = storeMethodFreeFunctionKeepAlive(ast, classDecls)
  const fallback: StoreTransformResult = {
    code: fallbackKeepAlive ? `${source}${fallbackKeepAlive}` : source,
    changed: !!fallbackKeepAlive,
    ir: fallbackIrs[0],
    irs: fallbackIrs,
  }
  if (hasUnsafeStorePattern(ast, imported.localName)) {
    return fallback
  }
  // All-or-nothing across the module's store classes: a partial transform
  // would have to keep the `Store` import alive for the untransformed class
  // while rebasing the others, and the IR consumers assume a module's stores
  // share one runtime mode. Single-class modules keep the legacy "untouched,
  // no IR" behavior for unsafe classes.
  if (!classDecls.every((classDecl) => isCompiledStoreSafeClass(classDecl))) {
    return classDecls.length === 1 ? null : fallback
  }
  if (!classDecls.every((classDecl) => hasDefaultNewStore(ast, classDecl.id!.name))) {
    return fallback
  }

  // Keep the original application methods in the IR. Only the executable
  // web module uses direct lookups, regardless of the selected store base.
  const storeBases = classDecls.map((classDecl) => (canUseLeanStore(classDecl) ? 'CompiledLeanStore' : 'CompiledStore'))
  const searches = embedded ? [] : lowerListSearches(ast, new Map(classDecls.map((decl, i) => [decl, storeBases[i]])))
  if (classDecls.length === 1) {
    const leanResult = transformLeanListStore(ast, classDecls[0], imported, fallbackIrs[0], searches, embedded)
    if (leanResult) return leanResult
  }

  if (!embedded && source.includes('forEach')) {
    const lean = classDecls.filter((_, i) => storeBases[i] === 'CompiledLeanStore')
    if (lean.length && lowerRowAssignments(ast, lean)) searches.push('assignLeanRows')
  }

  const storeIrs = fallbackIrs.map(
    (ir, index): GeaIrStore => ({
      ...ir,
      runtimeBase: storeBases[index] === 'CompiledLeanStore' ? 'lean' : 'compiled',
    }),
  )

  removeStoreSpecifier(imported.importDecl, imported.localName)
  ast.program.body = ast.program.body.filter((node) => {
    if (node !== imported.importDecl) return true
    return imported.importDecl.specifiers.length > 0
  })
  const helpers = new Set<string>([...storeBases, ...searches])
  for (const helper of helpers) {
    ast.program.body.unshift(
      t.importDeclaration(
        [t.importSpecifier(t.identifier(helper), t.identifier(helper))],
        t.stringLiteral(COMPILER_RUNTIME_ID),
      ),
    )
  }
  classDecls.forEach((classDecl, index) => {
    classDecl.superClass = t.identifier(storeBases[index])
  })

  return {
    code: generate(ast, {
      retainLines: false,
      compact: false,
      jsescOption: { minimal: true },
    }).code,
    changed: true,
    ir: storeIrs[0],
    irs: storeIrs,
  }
}

// The list store of a native build, as released: that build takes its
// stores from the IR, and what is written out for it does not change.
const EMBEDDED_LIST_STORE_SOURCE = `
let __rowProxy;
let __data = __DATA_INIT__;
let __dataProxy = null;
let __scalar = __VALUE_INIT__;
const __obs = Object.create(null);
const __direct = new Set();
let __pending, __view;
// A single compiled view accepts a deletion [index, row], or edits of one
// field [field, row, old, next, ...]. Retain both values until
// delivery so mixed actions and late observers see normal records.
const __expand = batch => {
  if (!__obs[__LIST_PROP__] && !__obs[""]) return;
  if (batch.length === 2) return __queue(__LIST_PROP__, { type: "remove", start: batch[0], count: 1 });
  // The patch reads the current field from each row. When every identity
  // matches, one pass paints the final values. Keep later batches intact
  // in case a public observer subscribes before the scheduled delivery.
  const first = __pending;
  if (first?.length === batch.length && first[0] === batch[0]) {
    let i = 1;
    while (i < batch.length && first[i] === batch[i]) i += 3;
    if (i === batch.length) return (first.more ??= []).push(batch);
  }
  for (let i = 1; i < batch.length; i += 3) {
    const row = batch[i];
    row[GEA_DIRTY] = true;
    __queue(__LIST_PROP__, { row, field: batch[0], previousValue: batch[i + 1], newValue: batch[i + 2] });
  }
};
const __promote = () => {
  const batch = __pending;
  if (!Array.isArray(batch)) return;
  __pending = Object.create(null);
  __expand(batch);
  batch.more?.forEach(__expand);
};
const __raw = (v) => v && v[GEA_PROXY_RAW] || v;
// Keep public observers asynchronous, even if subscribed during dispatch.
let __public = 0;
const __flush = (atEventEnd) => {
  if (atEventEnd && __public) return queueMicrotask(__flush);
  const pending = __pending;
  __pending = null;
  for (const prop in pending) {
    __obs[prop]?.forEach((view, h) => h(view ? __data : __store[prop], pending[prop]));
  }
  __obs[""]?.forEach((_, h) => h(__store, Object.values(pending).flat()));
};
const __queue = (prop, rec) => {
  if (!__obs[prop] && !__obs[""]) return;
  __promote();
  if (!__pending) {
    __pending = Object.create(null);
    (__public ? queueMicrotask : scheduleEventFlush)(__flush);
  }
  // Non-compact records can reach a public listener attached during
  // dispatch. Give them their final shape at the point of creation.
  rec.prop = prop;
  rec.pathParts = [prop];
  rec.target = __store;
  rec.type ??= "update";
  (__pending[prop] ??= []).push(rec);
};
const __push = (obj, ...items) => {
  const start = obj.length;
  const result = obj.push(...items.map(__raw));
  if (result > start) __queue(__LIST_PROP__, { type: "append", start, count: items.length });
  return result;
};
const __splice = (obj, ...args) => {
  const start = args[0];
  const result = args.length === 2 ? obj.splice(start, args[1]) : obj.splice(...args.map(__raw));
  if (args.length <= 2 && Number.isInteger(start) && start >= 0) {
    if (result.length === 1) __commitRows(obj, [start, result[0]]);
    else __queue(__LIST_PROP__, { type: "remove", start, count: result.length });
  } else __queue(__LIST_PROP__, { type: "reorder" });
  return result;
};
// Keep single-view delivery independent of the public record traversal.
// Registration, disposal or a second write may have promoted this batch.
const __flushRows = (atEventEnd) => {
  const batch = __pending;
  if (!Array.isArray(batch)) return __flush(atEventEnd);
  __pending = null;
  __view.patch(__data, batch);
};
const __commitRows = (list, batch) => {
  if (list === __data && __view?.patch && !__pending) {
    __pending = batch;
    scheduleEventFlush(__flushRows);
  } else __expand(batch);
};
const __update = (previousValue, newValue) => ({ previousValue, newValue });
const __rowHandler = {
  get(obj, prop) {
    if (prop === GEA_PROXY_RAW) return obj;
    return obj[prop];
  },
  set: __setItem
};
const __wrapRow = (row) => {
  let proxy = (__rowProxy ||= new WeakMap()).get(row);
  if (proxy) return proxy;
  proxy = new Proxy(row, __rowHandler);
  __rowProxy.set(row, proxy);
  return proxy;
};
// A proxy trap receives its handler as the receiver. Keep row edits
// distinct from array writes even if the array has since been replaced.
function __setItem(obj, prop, value) {
  value = __raw(value);
  const old = obj[prop];
  if (old === value) return true;
  obj[prop] = value;
  const rec = __update(old, value);
  if (this === __rowHandler) {
    obj[GEA_DIRTY] = true;
    rec.row = obj;
    rec.field = prop;
  } else {
    const idx = typeof prop === "symbol" ? NaN : +prop;
    if (idx === (idx | 0)) {
      rec.aipu = true;
      rec.arix = idx;
    }
  }
  __queue(__LIST_PROP__, rec);
  return true;
}
const __store = {
  get __LIST_KEY__() {
    return __dataProxy ||= new Proxy(__data, {
      get(obj, prop) {
        if (prop === GEA_PROXY_RAW) return obj;
        if (prop === "push") return __push.bind(null, obj);
        if (prop === "splice") return __splice.bind(null, obj);
        const value = obj[prop];
        return value && typeof value === "object" ? __wrapRow(value) : value;
      },
      set: __setItem
    });
  },
  set __LIST_KEY__(value) {
    value = __raw(value);
    const old = __data;
    if (old === value) return;
    // A public filter/slice can return a plain array of tracked rows. Strip
    // those wrappers once so later reads reuse the same row proxy. Keep
    // ordinary input arrays by reference.
    if (value.some(row => row?.[GEA_PROXY_RAW])) value = value.map(__raw);
    __data = value;
    __dataProxy = null;
    __queue(__LIST_PROP__, __update(old, value));
  },
  get __VALUE_KEY__() {
    return __scalar;
  },
  set __VALUE_KEY__(value) {
    const old = __scalar;
    if (old === value) return;
    __scalar = value;
    for (const h of __direct) h(value);
    __queue(__VALUE_PROP__, __update(old, value));
  },
  observe(prop, handler, internal, view) {
    if (Array.isArray(prop)) {
      const [key, ...path] = prop;
      return __store.observe(key, path.length ? (v, changes) => handler(path.reduce((x,k) => x?.[k],v), changes) : handler);
    }
    prop ||= "";
    let bucket = __obs[prop] ??= new Map();
    if (internal !== GEA_PROXY_RAW || prop !== __LIST_PROP__) view = null;
    if (view) {
      view.read = () => __data;
      view.index = row => __data.indexOf(row);
    }
    if (!bucket.has(handler)) {
      __promote();
      bucket.set(handler, view);
      if (!view) __public++;
      __view = !__public && bucket.size === 1 && view;
    }
    return () => {
      if (!bucket?.delete(handler)) return;
      // A compact batch can exist only with this one view.
      __promote();
      if (!bucket.size) delete __obs[prop];
      if (!view) __public--;
      // A remaining list can be the only consumer after a scalar listener,
      // root observer, or second view detaches.
      const list = __obs[__LIST_PROP__];
      __view = !__public && list?.size === 1 && list.values().next().value;
      bucket = null;
    };
  },
  [GEA_OBSERVE_DIRECT](prop, handler) {
    if (prop !== __VALUE_PROP__) return __store.observe(prop, handler);
    __direct.add(handler);
    return () => __direct.delete(handler);
  }
};
export default __store;
`

// What a list store asks the build, as the runtime does: see `BUILD_FLAGS`
// in the plugin, which puts the answer in place of each name once every
// module of the build is rendered. `SLOTS`: the page has more of the store
// runtime than list stores. `TOLD`: it has that, or another list store, so
// someone hears what this store writes. `OBSERVE`: a handler an application
// passed to `observe` can wait to be called.
const asks = (name: string): string => `(typeof __GEA_${name}__ === "undefined" || !!__GEA_${name}__)`
const ASKS = { SLOTS: asks('SLOTS'), TOLD: asks('TOLD'), OBSERVE: asks('OBSERVE') }

// The list store of a browser build. It keeps its fields, the lists that
// show its array and the handlers of its one value itself: a page with
// nothing else to follow carries no other part of the store runtime. Where
// the page has more of it, the two tell each other of what they read and
// write: see `links` in the runtime.
const LEAN_LIST_STORE_SOURCE = `
let __rowProxy;
let __data = __DATA_INIT__;
let __dataProxy;
let __scalar = __VALUE_INIT__;
// The lists that show the array, each with the view it works through, and
// the handlers of the one value.
const __views = new Map();
const __direct = new Set();
let __batch, __recs, __view;
// While the store writes silently, nothing is shown. What was left behind
// then is shown with the next write that is told: 1 the lists, 2 the value.
let __quiet = 0, __behind = 0;
const __raw = (v) => v && v[GEA_PROXY_RAW] || v;
const __same = (a, b) => a === b || (a !== a && b !== b);
// What a list is told of a change is what a list uses. A record without a
// type is an update: of a field of a row, of a place, or of the whole array.
const __reorder = { type: "reorder" };
// A single compiled view accepts a deletion [index, row], or edits of one
// field [field, row, old, next, ...]. Any other change is told as records.
const __expand = batch => {
  if (batch.length === 2) return __queue({ type: "remove", start: batch[0], previousValue: batch[1] });
  // The patch reads the current field from each row. When every identity
  // matches, one pass paints the final values.
  const first = __batch;
  if (first?.length === batch.length && first[0] === batch[0]) {
    let i = 1;
    while (i < batch.length && first[i] === batch[i]) i += 3;
    if (i === batch.length) return (first.m ??= []).push(batch);
  }
  for (let i = 1; i < batch.length; i += 3) __queue({ row: batch[i], field: batch[0] });
};
const __promote = () => {
  const batch = __batch;
  if (batch) {
    __batch = null;
    __recs = [];
    __expand(batch);
    batch.m?.forEach(__expand);
  }
};
// Registration, disposal or a second write may have promoted the batch.
// Where a handler of the application waits to be called, it is called first.
const __flush = (atEventEnd) => {
  if (${ASKS.OBSERVE} && atEventEnd && __links.waits?.()) return queueMicrotask(__flush);
  const batch = __batch, recs = __recs;
  __batch = __recs = null;
  if (batch) __view.p(__data, batch);
  else if (recs) for (const h of __views.keys()) h(__data, recs);
};
const __catchUp = () => {
  const behind = __behind;
  __behind = 0;
  if (behind & 2) for (const h of __direct) h(__scalar);
  if (behind & 1) __queue(__reorder);
};
const __queue = rec => {
  if (!__views.size);
  else if (__quiet) __behind |= 1;
  else {
    if (__behind) __catchUp();
    __promote();
    if (!__recs) {
      __recs = [];
      scheduleEventFlush(__flush);
    }
    __recs.push(rec);
  }
};
// A write made elsewhere, to the array or to a row a list of this store
// shows: by another list store, or through the value the stores hand out.
const __mine = (w, silent) => {
  const obj = w.obj;
  let rec;
  // Any write that is told shows what the silent ones left behind.
  if (!silent) __catchUp();
  if (obj === __data) rec = (${ASKS.SLOTS} && __links.change?.(w)) || __reorder;
  else for (const view of __views.values()) if (view.h?.(w)) rec = { row: obj, field: w.key };
  if (rec) silent ? __behind |= 1 : __queue(rec);
};
// What this store writes is told to the other list stores of the page,
// and to whoever read the slot where the page has more of the runtime.
const __tell = w => {
  for (const told of __lists) told !== __mine && told(w, __quiet);
  if (${ASKS.SLOTS} && __links.wrote) {
    __links.wrote(w);
    // What was read through a value this store made itself read the field.
    if (__dataProxy && w.obj !== __store) __links.wrote(__write(__store, __LIST_PROP__, __data, __data));
  }
};
const __write = (obj, key, old, value, add) => ({ obj, key, old, value, add });
const __push = (obj, ...args) => {
  const before = obj.length;
  const result = obj.push(...(args = args.map(__raw)));
  if (result > before) {
    if (obj === __data) __queue({ type: "append", count: result - before });
    if (${ASKS.TOLD}) __tell({ obj, method: "push", before, after: result, args, result });
  }
  return result;
};
const __splice = (obj, ...args) => {
  const start = args[0];
  const before = obj.length;
  const result = args.length === 2 ? obj.splice(start, args[1]) : obj.splice(...(args = args.map(__raw)));
  if (obj.length !== before || result.length) {
    if (obj === __data) {
      if (args.length <= 2 && Number.isInteger(start) && start >= 0) {
        if (result.length === 1) __commitRows(obj, [start, result[0]]);
        else __queue({ type: "remove", start });
      } else __queue(__reorder);
    }
    if (${ASKS.TOLD}) __tell({ obj, method: "splice", before, after: obj.length, args, result });
  }
  return result;
};
const __commitRows = (list, batch) => {
  if (${ASKS.TOLD} && batch.length > 2 && ((${ASKS.SLOTS} && __links.wrote) || __lists.length > 1)) {
    for (let i = 1; i < batch.length; i += 3) __tell(__write(batch[i], batch[0], batch[i + 1], batch[i + 2]));
  }
  if (list === __data && __view?.p && !(__batch || __recs || __quiet || __behind)) {
    __batch = batch;
    scheduleEventFlush(__flush);
  } else __expand(batch);
};
// The values this store makes itself for the array and its rows, where the
// page has no other part of the runtime to make them.
const __rowHandler = {
  get: (obj, prop) => prop === GEA_PROXY_RAW ? obj : obj[prop],
  set: __setItem
};
const __wrapRow = (row) => {
  let proxy = (__rowProxy ||= new WeakMap()).get(row);
  if (!proxy) __rowProxy.set(row, proxy = new Proxy(row, __rowHandler));
  return proxy;
};
// A proxy trap receives its handler as the receiver. Keep row edits
// distinct from array writes even if the array has since been replaced.
function __setItem(obj, prop, value) {
  if (typeof prop === "symbol") obj[prop] = value;
  else {
    value = __raw(value);
    const old = obj[prop];
    const had = Object.hasOwn(obj, prop);
    // What is written over itself is no change. NaN is NaN.
    if (!had || !__same(old, value)) {
      obj[prop] = value;
      if (this === __rowHandler) __queue({ row: obj, field: prop });
      else if (obj === __data) {
        const idx = +prop;
        __queue(idx === (idx | 0) ? { aipu: true, arix: idx, previousValue: old } : {});
      }
      if (${ASKS.TOLD}) __tell(__write(obj, prop, old, value, !had));
    }
  }
  return true;
}
const __store = {
  get __LIST_KEY__() {
    if (${ASKS.SLOTS}) __links.read?.(__store, __LIST_PROP__);
    return ${ASKS.SLOTS} && __links.out ? __links.out(__data) : __dataProxy ||= new Proxy(__data, {
      get: (obj, prop) =>
        prop === GEA_PROXY_RAW ? obj
        : prop === "push" ? __push.bind(null, obj)
        : prop === "splice" ? __splice.bind(null, obj)
        : (prop = obj[prop]) && typeof prop === "object" ? __wrapRow(prop) : prop,
      set: __setItem
    });
  },
  set __LIST_KEY__(value) {
    value = __raw(value);
    const old = __data;
    if (old !== value) {
      // A filter or a slice of what was read gives an array of the values
      // handed out for the rows. The array keeps the rows themselves.
      if (Array.isArray(value) && value.some(row => row?.[GEA_PROXY_RAW])) value = value.map(__raw);
      __data = value;
      __dataProxy = null;
      __queue({});
      if (${ASKS.TOLD}) __tell(__write(__store, __LIST_PROP__, old, value));
    }
  },
  get __VALUE_KEY__() {
    if (${ASKS.SLOTS}) __links.read?.(__store, __VALUE_PROP__);
    // A plain value is handed out as it is.
    return ${ASKS.SLOTS} && __links.out ? __links.out(__scalar) : __scalar;
  },
  set __VALUE_KEY__(value) {
    value = __raw(value);
    const old = __scalar;
    if (!__same(old, value)) {
      __scalar = value;
      if (__quiet) __behind |= 2;
      else {
        __behind &= 1;
        __catchUp();
        for (const h of __direct) h(value);
      }
      if (${ASKS.TOLD}) __tell(__write(__store, __VALUE_PROP__, old, value));
    }
  },
  observe(prop, handler, internal, view) {
    if (!view || internal !== GEA_PROXY_RAW || prop !== __LIST_PROP__) return __observe(__store, prop, handler, internal);
    // A compiled list reads the array and finds a row in it here.
    view.r = () => __data;
    view.i = row => __data.indexOf(row);
    __views.set(handler, view);
    __only();
    return () => {
      if (__views.delete(handler)) __only();
    };
  },
  silent(fn) {
    __quiet++;
    try {
      // With nothing else of the runtime on the page, only this store is quiet.
      ${ASKS.SLOTS} && __links.silent ? __links.silent(__store, fn) : ${ASKS.SLOTS} && __links.wrote ? __missing("silent") : fn();
    } finally {
      __quiet--;
    }
  },
  flushSync() {
    __flush();
    if (${ASKS.SLOTS}) __links.flush?.(__store);
  },
  [GEA_OBSERVE_DIRECT](prop, handler) {
    if (prop !== __VALUE_PROP__) return __observe(__store, prop, handler, GEA_OBSERVE_DIRECT);
    __direct.add(handler);
    return () => __direct.delete(handler);
  }
};
// A list came or went. A batch is for the one list there is.
const __only = () => {
  const [view, other] = __views.values();
  __promote();
  __view = !other && view;
};
// Its fields are accessors: it is handed out as it is.
Object.defineProperty(__store, GEA_LOOSE, { value: true });
if (${ASKS.TOLD}) __lists.push(__mine);
export default __store;
`

function transformLeanListStore(
  ast: File,
  classDecl: ClassDeclaration,
  imported: { importDecl: ImportDeclaration; localName: string },
  original: GeaIrStore,
  searches: string[],
  embedded: boolean,
): StoreTransformResult | null {
  if (!classDecl.id) return null
  const classIndex = ast.program.body.indexOf(classDecl)
  if (classIndex < 0) return null

  const defaultExportIndex = findDefaultNewStoreExportIndex(ast, classDecl.id.name)
  if (defaultExportIndex < 0) return null

  const fields = collectLeanStoreFields(classDecl, ast)
  if (!fields) return null
  // The inlined helper shares module scope with user code.
  if (hasListStoreConflict(ast, classDecl, defaultExportIndex)) return null
  const storeIr: GeaIrStore = { ...original, runtimeBase: 'lean' }

  const methods = buildLeanStoreMethods(classDecl, fields.list.key.name)
  if (!methods) return null

  removeStoreSpecifier(imported.importDecl, imported.localName)

  const helperAst = t.cloneNode(embedded ? embeddedListStoreTemplate : listStoreTemplate, true)
  if (methods.editor) helperAst.program.body.unshift(methods.editor)
  replaceLeanPlaceholders(helperAst, {
    __DATA_INIT__: fields.list.value,
    __VALUE_INIT__: fields.scalar.value,
    __LIST_KEY__: fields.list.key,
    __VALUE_KEY__: fields.scalar.key,
    __LIST_PROP__: t.stringLiteral(fields.list.key.name),
    __VALUE_PROP__: t.stringLiteral(fields.scalar.key.name),
  })
  appendStoreMethods(helperAst, methods.props)

  ast.program.body = ast.program.body.filter((node, index) => {
    if (node === imported.importDecl && imported.importDecl.specifiers.length === 0) return false
    return index !== classIndex && index !== defaultExportIndex
  })
  ast.program.body.unshift(
    t.importDeclaration(
      [
        ...(embedded ? EMBEDDED_LIST_STORE_IMPORTS : LIST_STORE_IMPORTS).map(([local, imported]) =>
          t.importSpecifier(t.identifier(local), t.identifier(imported)),
        ),
        ...searches.map((name) => t.importSpecifier(t.identifier(name), t.identifier(name))),
      ],
      t.stringLiteral(COMPILER_RUNTIME_ID),
    ),
  )
  ast.program.body.splice(classIndex, 0, ...(helperAst.program.body as Statement[]))

  return {
    code: generate(ast, {
      retainLines: false,
      compact: false,
      jsescOption: { minimal: true },
    }).code,
    changed: true,
    ir: storeIr,
    irs: [storeIr],
    listStore: fields.list.key.name,
  }
}

function buildStoreIr(
  classDecl: ClassDeclaration,
  moduleId: string,
  runtimeBase: 'compiled' | 'lean',
  constants: GeaIrConstant[] = [],
  moduleAst?: File,
): GeaIrStore {
  const className = classDecl.id?.name ?? '<anonymous>'
  return {
    id: storeIrId(moduleId, className),
    module: moduleId,
    className,
    runtimeBase,
    fields: storeFieldsToIr(classDecl),
    methods: storeMethodsToIr(classDecl, moduleAst),
    ...(() => {
      const getters = storeGettersToIr(classDecl)
      return getters.length > 0 ? { getters } : {}
    })(),
    ...(constants.length > 0 ? { constants } : {}),
    ...(sourceSpan(classDecl) ? { sourceSpan: sourceSpan(classDecl) } : {}),
  }
}

function collectImportedLiteralConstants(
  ast: File,
  moduleId: string,
  resolveImportPath?: ResolveImportPath,
): GeaIrConstant[] {
  if (!resolveImportPath) return []
  const namesByFile = new Map<string, Set<string>>()
  for (const node of ast.program.body) {
    if (!t.isImportDeclaration(node) || typeof node.source.value !== 'string') continue
    const resolved = resolveImportPath(moduleId, node.source.value)
    if (!resolved) continue
    for (const specifier of node.specifiers) {
      if (!t.isImportSpecifier(specifier) || !t.isIdentifier(specifier.imported)) continue
      const names = namesByFile.get(resolved) ?? new Set<string>()
      names.add(specifier.imported.name)
      namesByFile.set(resolved, names)
    }
  }

  const constants: GeaIrConstant[] = []
  for (const [file, names] of namesByFile) constants.push(...literalConstantsFromFile(file, names))
  return constants
}

function literalConstantsFromFile(file: string, names: Set<string>): GeaIrConstant[] {
  if (!existsSync(file)) return []
  let ast: File
  try {
    ast = parseModule(readFileSync(file, 'utf8'))
  } catch {
    return []
  }

  const constants: GeaIrConstant[] = []
  for (const node of ast.program.body) {
    if (!t.isExportNamedDeclaration(node) || !t.isVariableDeclaration(node.declaration)) continue
    for (const declaration of node.declaration.declarations) {
      if (!t.isIdentifier(declaration.id) || !names.has(declaration.id.name) || !declaration.init) continue
      const literal = literalConstant(declaration.id.name, declaration.init)
      if (literal) constants.push(literal)
    }
  }
  return constants
}

// Module-local free function names (top-level `function f()` and
// `export function f()`). These are the declarations the treeshaker may drop if
// nothing in the bundled module references them as a value.
function moduleFreeFunctionNames(ast: File): Set<string> {
  const names = new Set<string>()
  for (const node of ast.program.body) {
    if (t.isFunctionDeclaration(node) && node.id) names.add(node.id.name)
    else if (
      t.isExportNamedDeclaration(node) &&
      node.declaration &&
      t.isFunctionDeclaration(node.declaration) &&
      node.declaration.id
    ) {
      names.add(node.declaration.id.name)
    }
  }
  return names
}

function nodeReferencesIdentifier(node: unknown, name: string): boolean {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) {
    for (const child of node) if (nodeReferencesIdentifier(child, name)) return true
    return false
  }
  const record = node as Record<string, unknown>
  if (record.type === 'Identifier' && record.name === name) return true
  for (const key of Object.keys(record)) {
    if (
      key === 'type' ||
      key === 'loc' ||
      key === 'start' ||
      key === 'end' ||
      key === 'leadingComments' ||
      key === 'trailingComments'
    )
      continue
    if (nodeReferencesIdentifier(record[key], name)) return true
  }
  return false
}

// One `(globalThis.__GEA_IR_KEEP__ ||= []).push(fn, …)` statement referencing
// every module-local free function the store class methods call. A value
// reference no treeshaker may remove keeps the function definition in the
// bundle, so the IR-driven backend (which emits the method body verbatim) finds
// the function it calls. The gea-embedded pipeline strips the marker line before
// compiling; on JS runtimes it is one harmless array push at module init.
function storeMethodFreeFunctionKeepAlive(ast: File, classDecls: ClassDeclaration[]): string {
  const freeFns = moduleFreeFunctionNames(ast)
  if (freeFns.size === 0) return ''
  const kept: string[] = []
  for (const name of freeFns) {
    const referenced = classDecls.some((classDecl) =>
      classDecl.body.body.some((member) => t.isClassMethod(member) && nodeReferencesIdentifier(member.body, name)),
    )
    if (referenced) kept.push(name)
  }
  if (kept.length === 0) return ''
  return `\n;(globalThis.__GEA_IR_KEEP__ ||= []).push(${kept.join(', ')});\n`
}

function literalConstant(name: string, value: Expression): GeaIrConstant | null {
  if (t.isStringLiteral(value)) return { name, value: value.value, valueType: 'string' }
  if (t.isNumericLiteral(value)) return { name, value: String(value.value), valueType: 'number' }
  if (t.isBooleanLiteral(value))
    return {
      name,
      value: value.value ? 'true' : 'false',
      valueType: 'boolean',
    }
  if (t.isNullLiteral(value)) return { name, value: 'null', valueType: 'null' }
  return null
}

function findDefaultNewStoreExportIndex(ast: File, className: string): number {
  return ast.program.body.findIndex((node) => {
    if (!t.isExportDefaultDeclaration(node)) return false
    const decl = node.declaration
    return t.isNewExpression(decl) && t.isIdentifier(decl.callee, { name: className }) && decl.arguments.length === 0
  })
}

// The list proxy tracks one level of row fields. Keep nested or unknown
// shapes on the recursive store, even when their initial array is empty.
function isFlatRecordArray(type: t.TSType | undefined, ast: File): boolean {
  let row = t.isTSArrayType(type)
    ? type.elementType
    : t.isTSTypeReference(type) && t.isIdentifier(type.typeName, { name: 'Array' })
      ? type.typeParameters?.params[0]
      : null
  if (t.isTSTypeReference(row) && t.isIdentifier(row.typeName)) {
    const name = row.typeName.name
    const decl = ast.program.body
      .map((node) => (t.isExportNamedDeclaration(node) ? node.declaration : node))
      .find((node) => (t.isTSTypeAliasDeclaration(node) || t.isTSInterfaceDeclaration(node)) && node.id.name === name)
    if (t.isTSTypeAliasDeclaration(decl)) row = decl.typeAnnotation
    else if (t.isTSInterfaceDeclaration(decl) && !decl.extends?.length) row = t.tsTypeLiteral(decl.body.body)
    else return false
  }
  return (
    t.isTSTypeLiteral(row) &&
    row.members.length > 0 &&
    row.members.every(
      (m) => t.isTSPropertySignature(m) && m.typeAnnotation && isScalarType(m.typeAnnotation.typeAnnotation),
    )
  )
}

type ListStoreField = { key: t.Identifier; value: Expression }

function collectLeanStoreFields(classDecl: ClassDeclaration, ast: File) {
  let list: ListStoreField | undefined
  let scalar: ListStoreField | undefined
  for (const member of classDecl.body.body) {
    if (!t.isClassProperty(member)) continue
    const { key, value, typeAnnotation } = member
    if (member.static || member.computed || !t.isIdentifier(key) || !value || key.name === 'observe') return null
    const type = t.isTSTypeAnnotation(typeAnnotation) ? typeAnnotation.typeAnnotation : undefined
    if (t.isArrayExpression(value) && !list && !value.elements.length && isFlatRecordArray(type, ast)) {
      list = { key, value }
    } else if (
      !scalar &&
      (!type || isScalarType(type)) &&
      (t.isBooleanLiteral(value) ||
        t.isStringLiteral(value) ||
        t.isNumericLiteral(value) ||
        (type && t.isNullLiteral(value)))
    ) {
      scalar = { key, value }
    } else return null
  }
  return list && scalar ? { list, scalar } : null
}

const listStoreTemplate = parse(LEAN_LIST_STORE_SOURCE, {
  sourceType: 'module',
})
const embeddedListStoreTemplate = parse(EMBEDDED_LIST_STORE_SOURCE, {
  sourceType: 'module',
})
// What each list store takes from the runtime: the name it uses, and the
// name the runtime exports.
const LIST_STORE_IMPORTS: [local: string, imported: string][] = [
  ['GEA_PROXY_RAW', 'GEA_PROXY_RAW'],
  ['GEA_OBSERVE_DIRECT', 'GEA_OBSERVE_DIRECT'],
  ['GEA_LOOSE', 'GEA_LOOSE'],
  ['scheduleEventFlush', 'scheduleEventFlush'],
  ['__links', 'links'],
  ['__lists', 'listStores'],
  ['__observe', 'listStoreObserve'],
  ['__missing', 'missing'],
]
const EMBEDDED_LIST_STORE_IMPORTS: [local: string, imported: string][] = [
  ['GEA_PROXY_RAW', 'GEA_PROXY_RAW'],
  ['scheduleEventFlush', 'scheduleEventFlush'],
  ['GEA_DIRTY', 'GEA_DIRTY'],
  ['GEA_OBSERVE_DIRECT', 'GEA_OBSERVE_DIRECT'],
]
// The inlined helper shares module scope with user code: no name of either
// list store may be one the module uses.
const listHelperNames = new Set([
  '__editRows',
  ...[listStoreTemplate, embeddedListStoreTemplate].flatMap((template) =>
    template.program.body.flatMap((node) => Object.keys(t.getOuterBindingIdentifiers(node))),
  ),
  ...[...LIST_STORE_IMPORTS, ...EMBEDDED_LIST_STORE_IMPORTS].map(([local]) => local),
])

function hasListStoreConflict(ast: File, classDecl: ClassDeclaration, defaultExportIndex: number): boolean {
  const exp = ast.program.body[defaultExportIndex]
  if (!t.isExportDefaultDeclaration(exp) || !t.isNewExpression(exp.declaration)) return true
  const callee = exp.declaration.callee
  let conflict = false
  t.traverseFast(ast, (node) => {
    if (!t.isIdentifier(node)) return
    // Inlining removes the class. References other than its declaration
    // and the default singleton construction still need a real class.
    if (node.name === classDecl.id!.name && node !== classDecl.id && node !== callee) conflict = true
    if (listHelperNames.has(node.name)) conflict = true
  })
  return conflict
}

function buildLeanStoreMethods(classDecl: ClassDeclaration, list: string) {
  const props: t.ObjectProperty[] = []
  for (const member of classDecl.body.body) {
    if (!t.isClassMethod(member)) continue
    if (member.static || member.computed || member.kind !== 'method' || !t.isIdentifier(member.key)) return null
    if (member.params.some((param) => t.isTSParameterProperty(param))) return null
    if (member.generator || member.key.name === 'observe' || member.key.name === '__proto__') return null
    let unsafe = false
    t.traverseFast(member, (node) => {
      if (
        // Methods become bound arrows. Dynamic this, deleted properties and
        // unsupported structural changes need the standard class/proxy.
        (t.isCallExpression(node) &&
          t.isMemberExpression(node.callee) &&
          t.isIdentifier(node.callee.property) &&
          node.callee.property.name !== 'splice' &&
          UNSUPPORTED_LEAN_ARRAY_MUTATIONS.has(node.callee.property.name)) ||
        (t.isAssignmentExpression(node) &&
          t.isMemberExpression(node.left) &&
          t.isIdentifier(node.left.property, { name: 'length' })) ||
        t.isSuper(node) ||
        t.isFunctionExpression(node) ||
        t.isFunctionDeclaration(node) ||
        t.isObjectMethod(node) ||
        t.isClass(node) ||
        t.isIdentifier(node, { name: 'arguments' }) ||
        t.isUnaryExpression(node, { operator: 'delete' })
      )
        unsafe = true
    })
    if (unsafe) return null
    const method = t.cloneNode(member, true)
    const fn = t.arrowFunctionExpression(method.params as t.FunctionParameter[], method.body, method.async)
    props.push(t.objectProperty(t.identifier(member.key.name), fn))
  }
  const editor = lowerListWrites(props, list)
  replaceThisExpressions(props, t.identifier('__store'))
  return { props, editor }
}

function appendStoreMethods(helperAst: File, methods: t.ObjectProperty[]): void {
  for (const node of helperAst.program.body) {
    if (!t.isVariableDeclaration(node)) continue
    for (const decl of node.declarations) {
      if (!t.isIdentifier(decl.id, { name: '__store' }) || !t.isObjectExpression(decl.init)) continue
      decl.init.properties.push(...methods)
      return
    }
  }
}

function replaceThisExpressions(node: any, replacement: Expression): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (t.isThisExpression(node[i])) node[i] = t.cloneNode(replacement, true)
      else replaceThisExpressions(node[i], replacement)
    }
    return
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    const value = node[key]
    if (t.isThisExpression(value)) node[key] = t.cloneNode(replacement, true)
    else replaceThisExpressions(value, replacement)
  }
}

function findStoreImport(
  ast: File,
  moduleId: string,
  resolveImportPath?: ResolveImportPath,
): { importDecl: ImportDeclaration; localName: string } | null {
  for (const node of ast.program.body) {
    if (!t.isImportDeclaration(node)) continue
    if (!storeImportSourceProvidesStore(moduleId, node.source.value, resolveImportPath)) continue
    for (const spec of node.specifiers) {
      if (!t.isImportSpecifier(spec)) continue
      const importedName = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value
      if (importedName === 'Store') return { importDecl: node, localName: spec.local.name }
    }
  }
  return null
}

const knownStoreImportSources = new Set(['gea', '@geajs/core', 'gea-embedded'])
const storeExportCache = new Map<string, boolean>()

function storeImportSourceProvidesStore(
  moduleId: string,
  source: unknown,
  resolveImportPath?: ResolveImportPath,
): boolean {
  if (typeof source !== 'string') return false
  if (knownStoreImportSources.has(source)) return true
  if (!resolveImportPath) return false
  const resolved = resolveImportPath(moduleId, source)
  return !!resolved && moduleExportsStore(resolved, resolveImportPath, new Set())
}

function moduleExportsStore(file: string, resolveImportPath: ResolveImportPath, seen: Set<string>): boolean {
  if (seen.has(file)) return false
  const cached = storeExportCache.get(file)
  if (cached !== undefined) return cached
  seen.add(file)
  if (!existsSync(file)) {
    storeExportCache.set(file, false)
    return false
  }

  let ast: File
  try {
    ast = parseModule(readFileSync(file, 'utf8'))
  } catch {
    storeExportCache.set(file, false)
    return false
  }

  for (const node of ast.program.body) {
    if (t.isExportNamedDeclaration(node)) {
      if (node.declaration) {
        if (t.isVariableDeclaration(node.declaration)) {
          for (const declaration of node.declaration.declarations) {
            if (t.isIdentifier(declaration.id, { name: 'Store' })) {
              storeExportCache.set(file, true)
              return true
            }
          }
        }
        if (t.isClassDeclaration(node.declaration) && t.isIdentifier(node.declaration.id, { name: 'Store' })) {
          storeExportCache.set(file, true)
          return true
        }
      }
      for (const specifier of node.specifiers) {
        const exportedName = t.isIdentifier(specifier.exported) ? specifier.exported.name : specifier.exported.value
        if (exportedName !== 'Store') continue
        if (!node.source || typeof node.source.value !== 'string') {
          storeExportCache.set(file, true)
          return true
        }
        const resolved = resolveImportPath(file, node.source.value)
        if (resolved && moduleExportsStore(resolved, resolveImportPath, seen)) {
          storeExportCache.set(file, true)
          return true
        }
      }
    }
    if (t.isExportAllDeclaration(node) && typeof node.source.value === 'string') {
      const resolved = resolveImportPath(file, node.source.value)
      if (resolved && moduleExportsStore(resolved, resolveImportPath, seen)) {
        storeExportCache.set(file, true)
        return true
      }
    }
  }

  storeExportCache.set(file, false)
  return false
}

// Every top-level `class X extends Store` in the module, declaration order.
// Classes without an id are skipped (the transform must name them to rebase
// the superclass and build IR).
function findStoreClasses(ast: File, storeName: string): ClassDeclaration[] {
  const found: ClassDeclaration[] = []
  for (const node of ast.program.body) {
    const decl = t.isClassDeclaration(node)
      ? node
      : t.isExportNamedDeclaration(node) && t.isClassDeclaration(node.declaration)
        ? node.declaration
        : null
    if (!decl || !decl.id || !t.isIdentifier(decl.superClass, { name: storeName })) continue
    found.push(decl)
  }
  return found
}

function isCompiledStoreSafeClass(classDecl: ClassDeclaration): boolean {
  // Decorators can rewrite the class at runtime; the runtime Store handles that.
  if (classHasDecorators(classDecl)) return false
  for (const member of classDecl.body.body as any[]) {
    if (member.static) return false
    if (t.isClassPrivateMethod(member) || t.isClassPrivateProperty(member)) return false
    if (t.isClassMethod(member)) {
      if (member.kind === 'constructor' || member.kind === 'set') return false
      continue
    }
    if (t.isClassProperty(member)) continue
    return false
  }
  return true
}

function canUseLeanStore(classDecl: ClassDeclaration): boolean {
  return !nodeUsesUnsupportedArrayMutation(classDecl.body)
}

const UNSUPPORTED_LEAN_ARRAY_MUTATIONS = new Set([
  'splice',
  'pop',
  'shift',
  'unshift',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
])

function nodeUsesUnsupportedArrayMutation(node: any): boolean {
  if (!node || typeof node !== 'object') return false
  if (
    t.isCallExpression(node) &&
    t.isMemberExpression(node.callee) &&
    !node.callee.computed &&
    t.isIdentifier(node.callee.property) &&
    UNSUPPORTED_LEAN_ARRAY_MUTATIONS.has(node.callee.property.name)
  ) {
    return true
  }
  const assigned = t.isAssignmentExpression(node) ? node.left : t.isUpdateExpression(node) ? node.argument : null
  if (
    assigned &&
    t.isMemberExpression(assigned) &&
    !assigned.computed &&
    t.isIdentifier(assigned.property, { name: 'length' })
  ) {
    return true
  }
  if (Array.isArray(node)) {
    for (const child of node) if (nodeUsesUnsupportedArrayMutation(child)) return true
    return false
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    if (nodeUsesUnsupportedArrayMutation(node[key])) return true
  }
  return false
}

function hasDefaultNewStore(ast: File, className: string): boolean {
  for (const node of ast.program.body) {
    if (!t.isExportDefaultDeclaration(node)) continue
    const decl = node.declaration
    if (t.isNewExpression(decl) && t.isIdentifier(decl.callee, { name: className })) return true
    if (t.isIdentifier(decl)) {
      for (const stmt of ast.program.body) {
        if (!t.isVariableDeclaration(stmt)) continue
        for (const d of stmt.declarations) {
          if (
            t.isIdentifier(d.id, { name: decl.name }) &&
            t.isNewExpression(d.init) &&
            t.isIdentifier(d.init.callee, { name: className })
          ) {
            return true
          }
        }
      }
    }
  }
  return false
}

function removeStoreSpecifier(importDecl: ImportDeclaration, localName: string): void {
  importDecl.specifiers = importDecl.specifiers.filter(
    (spec) => !(t.isImportSpecifier(spec) && spec.local.name === localName),
  )
}
