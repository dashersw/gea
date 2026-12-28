export { countStoreRows, filterStoreRows, findStoreRow } from './runtime/find-store-row'
export { parseTemplateRoot } from './runtime/template-root'
export { writeProp, writeProps, propWriter, localWriter, spreadProps } from './runtime/component-props'
export { untrack } from './runtime/with-tracking'
export { createDisposer, NOOP_DISPOSER } from './runtime/disposer'
export { scheduleAfterRenderAsync } from './runtime/after-render-async'
export { CompiledComponent } from './runtime/compiled-component'
export { CompiledLeanReactiveComponent } from './runtime/compiled-lean-reactive-component'
// The compiler-runtime facade is also the checker-visible authentication
// surface for the sealed tracked-proxy protocol. Keep protocol participants
// on the same per-runtime-module export line so the Vite module-graph adapter
// preserves their canonical symbol identities whenever this runtime module is
// live; no physical checkout path is part of that authority.
export {
  CompiledLeanStore,
  assignLeanRows,
  createLeanProxy,
  leanObserve,
  observeDirect,
  _plain,
} from './runtime/compiled-lean-store'
export { trackRead } from './runtime/with-tracking'
// Checker-visible authority for the disposer-contained apply callback
// protocol consumed by the native compiler backend. Runtime helpers already
// reach `bind` through their ordinary imports; this export gives that shared
// semantic boundary a stable logical coordinate without naming a checkout.
export { bind } from './runtime/bind'
export { CompiledReactiveComponent } from './runtime/compiled-reactive-component'
export { CompiledTinyReactiveComponent } from './runtime/compiled-tiny-reactive-component'
export { CompiledStaticElementComponent } from './runtime/compiled-static-element-component'
export { CompiledStaticComponent } from './runtime/compiled-static-component'
export { CompiledStore } from './runtime/compiled-store'
export { reactiveText, reactiveTextValue } from './runtime/reactive-text'
export { reactiveContent, contentNode, rowContent, rowLeaf, trackedValue } from './runtime/reactive-content'
export { reactiveAttr } from './runtime/reactive-attr'
export { reactiveHtml } from './runtime/reactive-html'
export { reactiveBool, reactiveBoolAttr } from './runtime/reactive-bool'
export { reactiveClass } from './runtime/reactive-class'
export { reactiveClassName } from './runtime/reactive-class-name'
export { relationalClass } from './runtime/relational-class'
export { relationalClassProp } from './runtime/relational-class-prop'
export { reactiveStyle, reactiveStyleProp } from './runtime/reactive-style'
export { reactiveValue, reactiveValueRead } from './runtime/reactive-value'
export { reactiveState, reactiveSelectValue } from './runtime/reactive-state'
export { reactiveHandler } from './runtime/reactive-handler'
export { rowValue, syncValue } from './runtime/reactive-value'
export { reactiveSpread, spreadAttrs } from './runtime/reactive-spread'
export { delegateEvent } from './runtime/delegate-event'
export { delegateEventFast } from './runtime/delegate-event-fast'
export { delegateClick, ensureClickDelegate } from './runtime/delegate-click'
export { mount } from './runtime/mount'
export { placeClass, placeFn, textAt } from './runtime/place'
export { conditional } from './runtime/conditional'
export { conditionalAt, conditionalTruthy } from './runtime/conditional-truthy'
export { keyedList } from './runtime/keyed-list'
export { GEA_DOM_ITEM, GEA_DOM_KEY, GEA_SAME_KEY } from './runtime/keyed-list-symbols'
export { keyedListSimple } from './runtime/keyed-list-simple'
export { listSync, withListSync } from './runtime/keyed-list/with-list-sync'
export { keyedListProp } from './runtime/keyed-list-prop'
export { createItemObservable, createItemProxy, readItem } from './runtime/keyed-list/item-obs'
export { _rescue } from './runtime/keyed-list/rescue'
export { GEA_CREATE_TEMPLATE } from './runtime/symbols'
export { GEA_PARENT_COMPONENT } from './runtime/symbols'
export { GEA_STATIC_TEMPLATE } from './runtime/compiled-static-symbols'
export { GEA_GETTER_DEPS, GEA_LOOSE, GEA_OBSERVE_DIRECT, GEA_SET_PROPS, GEA_SPREAD } from './runtime/internal-symbols'
export { classOfRows } from './runtime/keyed-list/one-key'
// The lists the compiler does not hand to `keyedList`: each kind is one
// function, which every such list of a page shares.
export { storeRows } from './runtime/keyed-list/store-rows'
export { fieldRows } from './runtime/keyed-list/field-rows'
export { itemRows } from './runtime/keyed-list/item-rows'
export { together as rowsTogether } from './runtime/keyed-list/rows'
export { rowIndexed, rowIndexes } from './runtime/keyed-list/row-index'
export { GEA_PROXY_RAW } from './runtime/symbols'
export { GEA_DIRTY, GEA_DIRTY_PROPS } from './runtime/dirty-symbols'
export { reportError } from './runtime/report-error'
// What the list store that the compiler writes out for a store module asks
// of the runtime: its fields, its array and its rows are slots like any
// other, read and written through these.
export { storeSet } from './runtime/values'
export { storeCall, linkMethods } from './runtime/array-methods'
export { linkKeys } from './runtime/key-traps'
export { rowWritten, rowsWritten } from './runtime/slots'
export { links, listStoreObserve, listStores, missing } from './runtime/links'
export { linkAll, linkObserve } from './runtime/watch-link'
export { linkHeld } from './runtime/held-objects'
export { linkClosed } from './runtime/closed'
export { linkSilent } from './runtime/silent'
export { subscribeRows } from './runtime/list-notes'
export {
  observeStore as storeObserve,
  silentStore as storeSilent,
  flushStore as storeFlush,
} from './runtime/compiled-lean-store'
export { scheduleEventFlush, ensureDelegate, delegateOn, eventRow, rowClickHandler } from './runtime/delegate-dispatch'
export { subscribe } from './runtime/subscribe'
