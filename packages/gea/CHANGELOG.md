# @geajs/core

## 1.5.6

### Patch Changes

- **No page asks for a build option.** A build never throws `This page needs geaPlugin({ runtime: [...] })` any more. The Vite plugin finds the parts of the store runtime a build uses by reading the modules that go into it: the application's own and those of the dependencies bundled with it. A `Map`, a `Set`, a `Date` or a frozen object that reaches a store from outside the build, in a build without the part for it, is kept as it is, like any object that is not a plain one.
- **A class field declared after its component or store was read** updates what read it. A class that extends one whose constructor renders used to throw in a build without the part for frozen objects.
- **Size**: a build leaves out more of the store runtime its page does not use: the record of what a write was, the second update queue, and the code that tells of an array method as one change where no module names such a method. The examples without dependencies build up to 4% smaller than with 1.5.5 (todo: 21.5 kB minified and 7.3 kB brotli with its CSS, 1.5.5: 21.8 kB and 7.5 kB). An application whose dependencies name `observe`, `freeze` or `defineProperty` now carries those parts: the examples built on `@geajs/ui` are 1% to 6% larger than with 1.5.5. `gea-runtime.js` is unchanged at 23.2 kB.
- Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.6.

## 1.5.5

### Patch Changes

- **Stores follow the object and key that were read**: a binding depends on what it read, and a write tells the bindings that read that object and key, whichever field the object was reached through. An object has one value in a store, so `store.selected === store.items[0]` and `store.items.indexOf(item)` work, and a write through one reference updates what read the object through another. `Store`, compiled stores and list stores share this model. It fixes updates that were missed for an object held by two fields, an object moved between fields, a row written through a reference taken earlier and a getter that reads through other objects.
- **`Map`, `Set` and `Date` in a store are followed**, with the objects inside a `Map` or `Set`. Frozen and sealed objects are followed too.
- **A write that changes nothing updates nothing.** A binding that writes state it reads runs again until the state is at rest, at most 100 times in one update; then it is stopped and one error is reported.
- **`silent()`**: a list goes on following its array after a silent change, and a binding that read an object or an array changed silently is brought up to date by the next ordinary write. `silent()` and `flushSync()` exist on every store kind.
- **`observe()` handlers** receive the value the store hands out (`value === store.field`), hear only the writes made after they were registered, and receive `undefined` when their path ends early. A handler on a getter path runs for every change of the store. Several writes of one field of a plain `Store` in one turn give one record, with the first old value and the last new one.
- **Six parts of the store runtime are in a build only when they are used**: `observe()` on a compiled store, `Map`/`Set`/`Date` in a store, frozen or sealed objects, `silent()`, the methods that change or search an array in a store, and `delete` and the questions about one key of an object in a store. `@geajs/vite-plugin` 1.5.5 adds each for every compiled module that names what it is for. A build whose only users are outside the compiled code needs the plugin's `runtime` option; without it the page throws an error that names the part and the option. A store that extends `Store` in a file the plugin does not compile has every part.
- **Lists**: rows that share a key (the same object twice, or two objects with one id) are all shown and updated. Several list writes in one turn (two removals, a row removed, edited and put back, a swap with an edit) leave the page equal to a fresh render. `onItemSync` runs at the end of the update.
- **Spread props**: `<Comp {...object} />` gives the component a prop for each key of the object and follows the object (#198).
- **Components**: a value a component assigned to its own prop survives a parent expression that builds a new object each time it is read. Prop writes are applied with the other updates of the turn, not at once. Getters run with the store as `this`. `onAfterRender()` of a child runs once the child is in the page. A ref inside a condition is `null` while its element is not in the page. `Link` follows every one of its props.
- **Expressions that throw during an update** show nothing; the rest of the page updates and the error is reported like an uncaught error. The first render still throws.
- **Attributes**: `false`, `null` and `undefined` remove an attribute, except where `false` is a value of its own (`aria-*`, `data-*`, `contenteditable`, `draggable`, `spellcheck`). `checked`, `selected`, `indeterminate`, `muted` and `value` set the state of the control, in spreads too. MathML elements made in a branch or in rows are in their namespace.
- **Styles**: a shorthand beside one of its longhands applies in the order written, and an element with no declaration left has no `style` attribute.
- **Events**: every DOM event can be listened to, any `on*` attribute is a listener, and an event that does not bubble reaches the handler on its target. A handler expression follows the store (`click={store.editing ? save : edit}`).
- **Text**: `true`, `false`, `null` and `undefined` as children show nothing.
- **Array methods**: a mutating method taken off a store array (`const { push } = store.items`) still changes that array, and a `sort` comparator receives the store's values.
- **Size**: the store runtime is larger and the router smaller. The todo example builds to 19.0 kB minified and 6.8 kB brotli (1.5.4: 17.9 kB and 6.1 kB), a counter with one store to 6.4 kB and 2.6 kB (6.4 kB and 2.5 kB), the router example to 19.1 kB and 6.7 kB (25.1 kB and 7.4 kB). The no-build `gea-runtime.js` carries every part of the store runtime: 23.3 kB, 9.5 kB gzipped (13.5 kB and 5.1 kB); `gea-router.js` is 12.6 kB, 5.0 kB gzipped (14.2 kB and 4.8 kB). A static component still compiles to DOM calls with no runtime.
- **No-build router**: `gea-router.js` uses the runtime that `gea-runtime.js` loaded and brings none of its own. A handler passed to `router.observe()` is called, and `Link` and `RouterView` follow the stores of the page.
- **Package files**: `dist` has one file for each module, so a production build takes only the modules an application uses.
- Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.5.

## 1.5.4

### Patch Changes

- Batch internal list updates at the end of delegated user events. Keep programmatic clicks and public observers asynchronous. Reuse the event path for row handlers. Skip redundant checks when reading nested store values and avoid wrapping unrelated rows during compiled list operations. Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.4.
- Update a binding to a store getter only when a field the getter reads has changed, and run a binding that reads a field and getters of it once per batch. Handlers registered with `observe()` still run on every change.
- Dispose a child that throws while mounting together with its parent: `mount()` and route hosts register the child before rendering it, so what its `created()` acquired is released.

## 1.5.3

### Patch Changes

- Restore local assignment of primitive props. A child can update its own value without changing its parent or siblings. The next change from the parent replaces the local value. Reduce allocations when batching reactive updates. Upgrade both `@geajs/core` and `@geajs/vite-plugin` to 1.5.3 for this fix (#223).

## 1.5.2

### Patch Changes

- Reduce the work needed to update keyed rows by tracking which fields changed. Keep row updates targeted correctly when conditional children appear or disappear.

## 1.5.1

### Patch Changes

- Restore automatic `px` units for finite, non-zero numeric values in style objects. Unitless properties, custom properties, zero, and explicit strings retain their existing serialization. This applies to compiled style bindings, spread attributes, and `h()` HTML serialization.

## 1.5.0

### Minor Changes

- [#219](https://github.com/dashersw/gea/pull/219) [`638ee01`](https://github.com/dashersw/gea/commit/638ee01339036f163f250af7e4b2e8f183d45592) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (minor)
  - **Spread attributes on HTML elements**: `<button {...rest}>` was dropped from the template, so none of the object's attributes or handlers reached the element. A spread now merges with the element's attributes in source order: it overrides the attributes before it, and the attributes after it override it. It stays live in class components, function components and keyed-list rows, in dev and in `vite build` (including an inlined static root). A keyed-list row with a spread keeps its `class={selected === item.id ? 'on' : ''}` as a normal binding instead of the list-scope toggle, so the spread's own `class` can't be overwritten. A `srcdoc` written before a spread, or an animation attribute written before a spread on an SVG animation element, stays a normal attribute, since the spread doesn't write it. Spreading onto a component tag is still unsupported.

  ### @geajs/core (minor)
  - **`reactiveSpread` and `spreadAttrs` compiler-runtime helpers**: apply spread sources to an element and diff them per key on every run, without relying on the object's identity. Only a source's own keys are read, as `Object.assign` copies them. Keys that go away are removed, or fall back to the attribute written before the spread. `on*` keys in any letter case and bare event names install delegated handlers with the element as `currentTarget`; a non-function value for one is dropped. `class`/`className`, `style`, `value`, `visible` and boolean attributes are written the same way as when written directly. `htmlFor` becomes `for`. `children`, `key`, `ref`, `dangerouslySetInnerHTML`, keys that are not valid attribute names, and function values are never written as attributes. No key is assigned as an element property, so `innerHTML` is an ordinary attribute. Spread values for URL attributes go through `sanitizeAttr`, including a URL attribute written before the spread, which the spread applies. `srcdoc` is skipped in any letter case, and so are `attributeName`, `to`, `from`, `by` and `values` on SVG animation elements (`animate`, `set`, `animateMotion`, `animateTransform`); on other elements they are ordinary attributes. SSR escapes spread values the same way as other dynamic attributes.

### Patch Changes

- [#117](https://github.com/dashersw/gea/pull/117) [`b7c2afc`](https://github.com/dashersw/gea/commit/b7c2afc2ddcbf3533bcc38ac07fc03d283cbc998) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Proxied class components mount in dev**: the HMR component proxy now keeps the Proxy invariants for its target's non-configurable `prototype`, so `mount()` no longer throws `'getOwnPropertyDescriptor' on proxy` for a class component used inside a function component or held in a variable ([#112](https://github.com/dashersw/gea/issues/112)).
  - **Class components inside function components are constructed directly**: `<Button />` in a function component compiles to `new Button()`, as it already did in class templates, instead of going through `mount()`.

  ### @geajs/core (patch)
  - **Store reads keep proxied classes unbound**: `isClassConstructorValue` checks the class behind a dev HMR proxy, so a component class returned from a store getter such as `router.page` keeps its identity instead of being bound.

- [#116](https://github.com/dashersw/gea/pull/116) [`6680b18`](https://github.com/dashersw/gea/commit/6680b1864fa82bb75250683d24043a129b0ff88f) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/core (patch)
  - **Nested event handlers bubble like the DOM** (behaviour change, [#111](https://github.com/dashersw/gea/issues/111)): delegated handlers now run from the target outwards, and every handler on the path runs until one calls `stopPropagation()`. Before, only the innermost handler ran, so a row's `onClick` never fired when you clicked a button inside the row.
  - **`stopPropagation()` works across components**: `delegateClick`, `delegateEvent` and `delegateEventFast` now share one `document` listener per event type. Before, inline arrows and method references could end up on two separate click listeners, so `stopPropagation()` didn't stop the other listener and an outer handler could run before the inner one.
  - **Two handlers for one event on one element both run**: with `click={a}` and `onClick={b}` on the same element, both now run, like two listeners on that element. Before, only one of them ran. `stopImmediatePropagation()` in the first skips the second, and `stopPropagation()` doesn't.
  - **Non-bubbling events only reach their target**: `focus`, `blur`, `mouseenter`, `mouseleave` and `scroll` run only the target element's handler. Before, an ancestor's handler could run for an event whose target was a descendant, e.g. `mouseleave` when the pointer left a child.

- [#149](https://github.com/dashersw/gea/pull/149) [`50c8cb0`](https://github.com/dashersw/gea/commit/50c8cb0d8454079c60bed6b21369e7a9b2ea7bd1) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/core (patch)
  - **Compiled stores return classes unbound**: `CompiledLeanStore` and `CompiledStore` no longer bind a class read from a field or getter, matching the runtime `Store`. `store.view === Home` now holds, and static members and `name` survive, whether or not the compiler rewrote the store ([#133](https://github.com/dashersw/gea/issues/133)).

- [#156](https://github.com/dashersw/gea/pull/156) [`5c1c41f`](https://github.com/dashersw/gea/commit/5c1c41f4163aea578d232cc31e4ec14c2e8cbb19) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/core (patch)
  - **String styles keep other inline styles**: a string `style` in braces is now diffed per declaration, like a style object, instead of replacing `cssText`. `visible={false}` on the same element stays hidden when the style string changes, and inline styles set by other code (`el.style.transform = …`) survive. `;` inside quotes and `url(…)`, `!important`, `var()` in shorthands and shorthand/longhand pairs such as `padding: ${p}px; padding-left: 0` keep working. A shorthand such as `border` comes back in full when a longhand override next to it is removed, and `!important` wins over a later normal declaration, as with `cssText`. In SSR, where linkedom's style object drops `!important` and turns `--myColor` into `--my-color`, the style text is rewritten instead, so server output keeps both.

- [#157](https://github.com/dashersw/gea/pull/157) [`c39431a`](https://github.com/dashersw/gea/commit/c39431a744078ec77ece352900cd4ba08bc05b1f) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Custom properties keep their spelling**: a static-key style object like `style={{ '--myColor': 'red' }}` now sets `--myColor` instead of `--my-color`. Custom property names are case-sensitive, so `var(--myColor)` found nothing before.

  ### @geajs/core (patch)
  - **Custom properties keep their spelling**: dynamic style objects and `h()` no longer kebab-case keys that start with `--`, so `'--myColor'` sets `--myColor`.
  - **`h()` skips empty style values**: `null`, `undefined` and `false` entries in a `style` object are left out, like in compiled components, so `var(--gap, 8px)` falls back to `8px` when `--gap` is unset. A style object with nothing left renders no `style` attribute.

- [#113](https://github.com/dashersw/gea/pull/113) [`e8aef8b`](https://github.com/dashersw/gea/commit/e8aef8b3ace65f5b7489a3e55e02425ee92f2b26) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/core (patch)
  - Numeric style values are serialized as supplied, without automatic units. Supply explicit CSS units such as `"120px"` for lengths.
  - **String styles in braces apply**: ``style={`width:${size}px`}`` is applied as `cssText`, like a static `style="…"`, and cleared when the value becomes `null` or `false`.

## 1.4.3

### Patch Changes

- [#101](https://github.com/dashersw/gea/pull/101) [`b825c4b`](https://github.com/dashersw/gea/commit/b825c4b294ceefbb336b047464aa2942059685cd) Thanks [@puskuruk](https://github.com/puskuruk)! - ### @geajs/vite-plugin (patch)
  - **HMR keeps patched components in place**: a hot-patched component is re-inserted before its old next sibling instead of being appended to the end of its parent.
  - **Static components hot-patch**: props- and state-free components now register with the HMR instance registry, so editing them patches the DOM in place instead of invalidating the module and reloading the page.
  - **Runtime-base changes invalidate safely**: edits that switch a component between compiled runtime bases hand the update back to Vite without mutating incompatible instances, including modules with multiple component exports.

  ### @geajs/core (patch)
  - **Static component bases call `created()`**: `CompiledStaticComponent` and `CompiledStaticElementComponent` run a no-op `created()` on first render, matching `CompiledComponent`.

## 1.4.2

### Patch Changes

- [`c4643e1`](https://github.com/dashersw/gea/commit/c4643e1ee28e0f1f521e9a106b64daff5d54aa33) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (patch)
  - **`delegateClick` handlers are now disposer-contained**: the previously-unused `disposer` parameter registers a single teardown per call that clears every stashed handler when the owning component disposes. Additive and backward-compatible — the signature is unchanged, callers passing no disposer keep the historical persist-until-GC behavior, and a noop disposer skips the registration entirely. Bounding handler lifetime to the owner matters under refcounted ownership (the native build), where an uncleared stash would keep the component alive through its own DOM (component → element → handler → component), and it makes the storage's lifetime containment explicit for the geatsc compiler.

- [`394273d`](https://github.com/dashersw/gea/commit/394273d6e706ebc65552473b3109b9302e7a0092) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (patch)
  - **Fix event `currentTarget` shadowing regression**: `delegateEvent` decided between the `currentTarget`-shadowing slot and the fast no-shadow slot with `!pairs[i][2]`, which treated a plain 2-element `[el, handler]` pair (shadowing default) the same as the compiler's 3-element fast marker `[el, handler, false]`. As a result `event.currentTarget` was left as the document instead of the matched element. The runtime now distinguishes the two by pair length (a native numeric compare), restoring shadowing while keeping the check geatsc-native.

- [`068e52d`](https://github.com/dashersw/gea/commit/068e52d8596d585014b60560427144eee1f29892) Thanks [@dashersw](https://github.com/dashersw)! - Preserve native runtime contracts and per-module tree shaking while fixing scoped prop writes, keyed-list updates, stable renderer identities, and mounted Zag initialization. Ship the core TypeScript source so native consumers can compile typed runtime modules from the published package.

## 1.4.0

### Patch Changes

- [`2cb7686`](https://github.com/dashersw/gea/commit/2cb76864373a00f4866d7c14a68c1ff7615edfac) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (patch)
  - **`untrack`**: Return explicitly after the tracking scope so TypeScript control flow and callers see a consistent `T` result.

  ### @geajs/vite-plugin (patch)
  - **Closure-codegen IR**: Thread emit-time bindings through `templateSpecToIr` and substitute them in slot expressions, keyed-list payload serialization, and embedded JSX so lowered IR matches renamed closure identifiers.
  - **Store IR**: Add `object` shape for object-literal expressions in `GeaIrStoreExpr`.

- [`c260b89`](https://github.com/dashersw/gea/commit/c260b89ec5dc021826bd5f5d1bcb421dcc09c330) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Typed per-property style bindings**: a `style={{ ... }}` binding whose object literal has only static keys (e.g. a moving sprite's `{ left, top, backgroundColor }`) now compiles to one `reactiveStyleProp` call per property instead of the generic `reactiveStyle`. This removes the per-update boxed `prev`/`next` record allocation and runtime kebab-casing, keys are kebab-cased at compile time, and tracking becomes per-property (only the property that actually changed re-applies). Dynamic/spread style objects keep using `reactiveStyle`.

  ### @geajs/core (patch)
  - **`reactiveStyleProp`**: new typed single-property style binding helper used by the above compiler path. Binds one CSS property to a reactive source with a string-equality guard, no record diffing.

## 1.3.0

### Minor Changes

- [`8112b6b`](https://github.com/dashersw/gea/commit/8112b6b9f9538d1b28c896c977b9986561776df2) Thanks [@dashersw](https://github.com/dashersw)! - Rewrite Gea internals for a compiler-first, tree-shakable runtime with much smaller production bundles and faster targeted updates.

  ### @geajs/core
  - Replaces the legacy `src/lib` runtime with focused runtime modules for components, stores, keyed lists, conditionals, bindings, event delegation, router, and SSR exports
  - Adds compiler runtime exports so generated code can import only the DOM patching and reactivity helpers it needs
  - Moves JSX runtime output under `dist`, adds the `./compiler-runtime` and `./ssr` package exports, and keeps router APIs available from the main package
  - Reworks store batching, path observation, array derivation, keyed list patching, and nullish/reactive value handling with expanded runtime coverage
  - Updates package docs around the new bundle profile: 121 B brotli hello world and 4.9 kB brotli interactive todo JavaScript

  ### @geajs/vite-plugin
  - Adds the `closure-codegen` pipeline with focused emitters, generators, transforms, static root mounting, observe-path rewriting, and direct import generation
  - Adds keyed-list codegen for simple lists, prop-driven lists, relational classes, shared handlers, patch scans, and list rescue paths
  - Replaces the older analyzer/codegen stack with compiler output that can compile static components toward near-zero runtime and import only the helpers each component needs
  - Updates browser, playground, and CodeMirror bundles so the website playground uses the same compiler/runtime path as the published plugin
  - Expands compiler and runtime regression coverage for events, conditionals, mapped lists, third-party DOM subtrees, HMR, input bindings, and generated static roots

  ### create-gea
  - Fixes the starter template TypeScript setup by removing the monorepo-only `gea-env.d.ts` include path

## 1.2.3

### Patch Changes

- [`9ff1122`](https://github.com/dashersw/gea/commit/9ff112258dd81f8eba93569b85f4a6f47c7da995) Thanks [@dashersw](https://github.com/dashersw)! - Fix stable handler references and compiled component lifecycle injection
  - Store proxy now only binds prototype methods, preserving identity for instance field functions (fixes `removeEventListener` with handler references stored in `created()`)
  - Compiler injects `created()`/`createdHooks()`/`setupLocalStateObservers()` into compiled component constructors after `super()`, so they run after class field initializers; non-compiled components retain lifecycle calls from the base constructor via `GEA_COMPILED` symbol guard
  - `GEA_LIFECYCLE_CALLED` symbol prevents double lifecycle execution in compiled class hierarchies (e.g. `GestureView extends View extends Component`)
  - Internal `__evts` property replaced with `GEA_EVENTS_CACHE` symbol

## 1.2.1

### Patch Changes

- [`8935a33`](https://github.com/dashersw/gea/commit/8935a33ad8ace7527e39d19e80bfaed9ace0aae5) Thanks [@dashersw](https://github.com/dashersw)! - Support passing components as named props (e.g. `<Layout header={<Title />} />`)

  Components passed as JSX prop values are now properly rendered and mounted in the child's template. Previously, they were stringified and HTML-escaped, producing escaped markup instead of live components.

  Three changes make this work:
  - **Compiler**: `collectComponentTags` now walks JSX attribute values, so component tags in props are registered as tracked child instances with proper lifecycle and event delegation.
  - **Compiler**: Single-expression template literals in prop values and arrow function bodies are unwrapped, passing component instances directly instead of stringifying them.
  - **Runtime**: `__escapeHtml` detects component instances (objects with a `template` method) and returns their HTML unescaped, while still escaping regular strings for XSS safety.

  This also enables the render-prop pattern: `renderHeader={() => <Header />}` with `{props.renderHeader()}` in the child template.

## 1.2.0

### Minor Changes

- [`0de2a3c`](https://github.com/dashersw/gea/commit/0de2a3ce5314d2480ed475a202e1089b09c49f8f) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (minor)

  **Convert runtime internals to module-level functions with tree-shaking and performance optimizations.**

  #### Architecture
  - Replace ~25 symbol-keyed store instance methods with plain module-level functions, eliminating symbol dispatch overhead
  - Convert component, router, and list subsystem methods to symbol-keyed functions with `/*#__PURE__*/` annotations for tree-shaking
  - Thread `StoreInstancePrivate` through the entire reactivity pipeline to eliminate redundant `WeakMap.get()` lookups

  #### Store performance optimizations
  - **Targeted array index cache invalidation**: Per-index `arrayIndexProxyCache` eviction instead of full-array clear on single-element set/delete
  - **Pipeline threading**: Pass private state (`p`) through `_deliverArrayBatch`, `_getObserverNode`, `_collectMatchingNodes`, `_notify`, `_normalizeBatch`, `_commitObjSet`, `_createProxy`, and `_rootPathPartsCache`
  - **Pre-computed `shouldSkipReactiveWrapForPath`**: Evaluate once per proxy creation instead of on every get-trap invocation
  - **Single global microtask scheduler**: Replace per-store `queueMicrotask` calls with a shared `_flushAllPending` function
  - **Fast-path single-change batches**: Skip `Map` allocation in `_deliverTopLevelBatch` for the common single-property-update case

  ### @geajs/vite-plugin (minor)

  Update compiler codegen to emit the new module-level function calls and symbol-keyed method references from the core refactor.

### Patch Changes

- [`4fed17a`](https://github.com/dashersw/gea/commit/4fed17a2469b887261b8266b4aeb07b26e8ba81b) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **EVENT_NAMES**: Added missing `'drag'` event to the `EVENT_NAMES` Set in `event-helpers.ts`
  - **getElementById in GEA_ON_PROP_CHANGE**: Extended `isCompilerGenerated` check to include computed `GEA_ON_PROP_CHANGE` methods so that `this.id` is cached as `const __id = this.id` before `getElementById` calls
  - **Style map sentinel uses double quotes**: Replaced `jsExpr` template (which preserves single-quote style) with `t.binaryExpression` + `t.stringLiteral` for the `<!---->` sentinel appended to unresolved map `.join()` calls
  - **Null guard for single-part observer keys**: When an observer key is a guard key and the method body contains `GEA_UPDATE_PROPS` calls, inject a null guard `if (store.prop == null) return` before those calls
  - **Early-return guard observer**: Replaced hand-rolled rerender observer (missing `prev !== undefined` and `GEA_RENDERED` guard) with `generateRerenderObserver` for correct deduplication
  - **Nested ternary conditional slot**: Fixed `extractHtmlTemplatesFromConditional` to preserve the full `C ? D : E` expression as the falsy branch when the alternate is itself a conditional
  - **Children diff-patch**: Changed `emitInnerHTML` to use `Component[GEA_PATCH_NODE]` for in-place DOM diff-patching when the children prop updates, preserving existing DOM node references and runtime-added attributes instead of replacing via `innerHTML`

  ### @geajs/core (patch)
  - **dnd-manager symbol APIs**: Updated `DndManager._getComponentFromElement`, `_findCompiledArray`, and `_performTransfer` in `gea-ui` to use the correct GEA symbol APIs (`GEA_DOM_COMPONENT`, `geaListItemsSymbol`, `GEA_PARENT_COMPONENT`, `GEA_PROXY_GET_RAW_TARGET`) instead of string property names

- [`d04312e`](https://github.com/dashersw/gea/commit/d04312e2fcfd65dbd9ec9ac9f1cade624ec04898) Thanks [@dashersw](https://github.com/dashersw)! - Fix cascading flush failures: when an observer handler throws during `Store.flushAll()` or the global microtask flush, remaining stores in the batch are no longer skipped. Each store's flush is now isolated with try/catch so one error does not block other stores (e.g. dialog close) from updating.

## 1.1.3

### Patch Changes

- [`ad460bb`](https://github.com/dashersw/gea/commit/ad460bbb29c2c72b9a134ce5d4b9a9dac6a986d6) Thanks [@dashersw](https://github.com/dashersw)! - Fix reactivity bugs preventing drag-and-drop across kanban columns
  - **Compiler**: prevent `GEA_SYNC_MAP` and `GEA_PATCH_COND` calls from being swallowed by subprop change guards in `__onPropChange`, so map lists re-sync even when only a nested array (e.g. `taskIds`) changes
  - **Runtime**: stop `GEA_SYNC_MAP` from bailing on empty map containers that share a parent with conditional slots
  - **Runtime**: restrict `__observeList` append fast-path to fire only when the change targets the observed array itself, not nested arrays

## 1.1.2

### Patch Changes

- [`d75459b`](https://github.com/dashersw/gea/commit/d75459b8bf2f94518b8a73bedeb1ccb4cb68489d) Thanks [@dashersw](https://github.com/dashersw)! - Fix event delegation for elements inside conditional branches: the compiler no longer generates duplicate handler selectors that overwrite root-element event handlers. Also fix nested conditional expressions (e.g. `store.x && <Component/>` inside a ternary branch) not being tracked reactively — they are now registered as separate conditional slots with independent observers.

## 1.1.1

Re-publish of 1.1.0 (version number was already claimed on npm).

## 1.1.0

### Minor Changes

- [`20fe43c`](https://github.com/dashersw/gea/commit/20fe43c8cf86af3b47b5fd0bea36b0fb22cc85c5) Thanks [@dashersw](https://github.com/dashersw)! - Migrate Component and UI internals from string keys to Symbol keys for cleaner separation of engine state and user data. Update docs, README package tables, and examples list. Remove unused imports in vite-plugin.

### Patch Changes

- [`13fe40f`](https://github.com/dashersw/gea/commit/13fe40f1b21542535db837e6f81126b9674eb155) Thanks [@dashersw](https://github.com/dashersw)! - Fix DOM ordering when `.map()` and conditional slots are siblings in JSX

  Previously, list items rendered by `.map()` were always inserted before the first conditional comment marker in the container. This broke JSX source order when a conditional preceded the map (e.g. `{cond && <Header />}` followed by `{items.map(...)}`), causing list items to appear above the header.

  The compiler now records `afterCondSlotIndex` — the index of the first conditional slot that follows the map in JSX source order — and passes it to the runtime. The runtime uses this to find the exact marker to insert before, preserving the intended order regardless of how many conditionals appear before or after the map.

- [`482eb6b`](https://github.com/dashersw/gea/commit/482eb6b87483d44977e56a03cd5f0e8240355f4a) Thanks [@dashersw](https://github.com/dashersw)! - Fix list reconciliation when stripping duplicate map output: walk to a keyed list ancestor so Card roots under keyed ProductCard rows strip correctly, while static compiled siblings (for example CommentCreate) remain. Improve DOM recovery of keyed rows from element hosts. Align store getter analysis, events, and SSR proxy serialization with the store naming refactor.

## 1.0.29

### Patch Changes

- [`8c7b5f0`](https://github.com/dashersw/gea/commit/8c7b5f02f878ec123bd8521db8c88112f4a8339c) Thanks [@dashersw](https://github.com/dashersw)! - Call compiler-generated `__setupRefs()` when mounting **compiled child** components (`mountCompiledChildComponents_`). Previously only the full `render()` path assigned `ref={this.x}` targets; nested components (e.g. `<ItemInput />` under a fragment) never ran `__setupRefs`, so `this.itemTextarea` stayed `null` after mount.

## 1.0.27

### Patch Changes

- [`068cbaa`](https://github.com/dashersw/gea/commit/068cbaa508bdf093c80b0684e818771d20fe8658) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Fix key expression with index parameter causing ReferenceError**: When a map key uses the index parameter (e.g. `key={`${tag}-${i}`}`), the generated key function and create/patch methods now correctly rewrite the index variable (`i` → `__ki`/`__idx`). Previously the original variable name was left as-is, causing `ReferenceError: i is not defined` at runtime.

  ### @geajs/core (patch)
  - **Pass index to key functions in `__geaSyncItems`**: `itemKey()` calls now receive the array index so index-based key functions can compute the correct key value.

## 1.0.26

### Patch Changes

- [`2bd3560`](https://github.com/dashersw/gea/commit/2bd35602fe5b37cac79add22a16cf6ad3d64a1f2) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Fix render prop calls rendering as HTML text**: Calls to JSX-returning functions (e.g. `{activeTab.content()}` where `content: () => <SummaryContent />`) were wrapped with `__escapeHtml` in the template and updated via `textContent` in observers. Both now correctly treat the result as HTML — no escaping in the template, and `innerHTML` in the observer.
  - **Fix destructured `{children}` double-escape**: Bare `children` identifier from `template({ children })` was not recognized by `isChildrenPropAccess`, causing `__escapeHtml(String(children))` to escape parent-provided HTML.
  - **Support expression-based map keys**: Template literals and other non-simple key expressions (e.g. `key={`${tab.title}-button`}`) now correctly produce `data-gea-item-id`, `__geaKey`, and key functions for `__geaRegisterMap`. Previously fell back to `String(item)` producing `[object Object]`.

  ### @geajs/core (patch)
  - **Accept key functions in `__geaSyncItems`**: The `keyProp` parameter now accepts `(item) => string` functions in addition to property name strings, enabling expression-based map key extraction at runtime.

## 1.0.25

### Patch Changes

- [`fc6532c`](https://github.com/dashersw/gea/commit/fc6532cf3af6b59e36ef20beb08d92d1c2a261d6) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Support expression-based map keys**: Template literals (`key={`${tab.title}-button`}`), string concatenation, and other non-simple expressions are now correctly preserved in `data-gea-item-id`, `__geaKey`, and `__geaRegisterMap`. Previously, only simple `item.prop` keys were recognized; complex keys fell back to `String(item)` producing `[object Object]`.

  ### @geajs/core (patch)
  - **Accept key functions in `__geaSyncItems`**: The `keyProp` parameter now accepts a function `(item) => string` in addition to a property name string, enabling runtime key extraction for expression-based map keys.

## 1.0.22

### Patch Changes

- [`570180a`](https://github.com/dashersw/gea/commit/570180a8e6a41ec148ca95437282081b9f201879) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Fix `.map((item, index) => ...)` prop reactivity**: Props used inside map item templates (e.g. `activeTabIndex` in a class binding like `index === activeTabIndex`) are now correctly tracked as dependencies. Previously, only props referenced in the array source expression were tracked, so `__onPropChange` never called `__geaSyncMap` when those item-template props changed.

  ### @geajs/core (patch)
  - **Fix event handlers on initial template-rendered map items**: In `__geaSyncItems`, the "same keys" fast-path now copies `__geaItem` and `__geaKey` from the freshly-created element onto the existing DOM element. This ensures delegated event handlers can resolve the item (and its index) even for buttons that were rendered as HTML strings on first render and never went through `create__*Item`.

## 1.0.16

### Patch Changes

- [`dd2c34c`](https://github.com/dashersw/gea/commit/dd2c34c0508b9a4218cf512a5f40b1bd377eef5f) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (minor)
  - **XSS prevention: escape dynamic text expressions**: The compiler now wraps dynamic text expressions in templates with `__escapeHtml(String(...))` to prevent script injection via `innerHTML` during initial render. Static strings continue to be escaped at compile time. Expressions that produce HTML (JSX children, `.map()` callbacks, conditional slots, `props.children`) are correctly excluded from escaping.
  - **XSS prevention: sanitize dangerous URL protocols**: Dynamic attribute bindings for URL-bearing attributes (`href`, `src`, `action`, `formaction`, `data`, `cite`, `poster`, `background`) are now wrapped with `__sanitizeAttr()` to block `javascript:`, `vbscript:`, and non-image `data:` protocols.
  - **XSS prevention: `dangerouslySetInnerHTML` prop**: Added support for `<div dangerouslySetInnerHTML={expr} />` to allow intentional raw HTML rendering without escaping. The prop is not rendered as a DOM attribute and supports reactive updates via `innerHTML`.

  ### @geajs/core (minor)
  - **XSS helper functions**: Added `__escapeHtml()` and `__sanitizeAttr()` standalone functions and static methods on `Component`. These are used by the compiler-generated code to prevent XSS at runtime.

## 1.0.15

### Patch Changes

- [`1949c5b`](https://github.com/dashersw/gea/commit/1949c5be17dfbbb5df4b7d6e9bae406355bb2c3c) Thanks [@dashersw](https://github.com/dashersw)! - Add `@geajs/core/router` subpath export so router APIs can be imported without resolving the main package barrel. Build `router` as a separate ESM entry. Examples use `geaCoreAliases()` in Vite for dev resolution.

- [`37edd37`](https://github.com/dashersw/gea/commit/37edd373e810daeb2e24d922b87f7fe79df5b420) Thanks [@dashersw](https://github.com/dashersw)! - Fix form element value binding: sync `.value` DOM property for `<textarea>`, `<select>`, and `<input>` across all creation paths (initial render, full re-render, list item sync, clone items).

- [`4a84c14`](https://github.com/dashersw/gea/commit/4a84c146a45018814790957c8092592da572959b) Thanks [@dashersw](https://github.com/dashersw)! - Fix JSX typings for Gea lowercase DOM event props (`input`, `click`, `keydown`, etc.): model them as native browser events (not React synthetic types) using `globalThis.*` inside the `react` module augmentation, plus a bivariant handler so wide `(e: Event)` and narrower DOM handlers both type-check.

- [`b553afe`](https://github.com/dashersw/gea/commit/b553afec76dbd32304a4775fe11d9dd272df70d0) Thanks [@dashersw](https://github.com/dashersw)! - Replace `data-gea-item-id` attribute with `__geaKey` property for faster keyed list reconciliation. Add `Store.flushAll()` for deterministic store flush ordering after DOM events. Use `_geaEvt` property lookup and `textContent` clearing for faster event delegation and list rebuilds.

- [`bff1ae4`](https://github.com/dashersw/gea/commit/bff1ae46f9f7b832745ee61981ea9ae12f64d2b0) Thanks [@dashersw](https://github.com/dashersw)! - `Link`: when `router.path` changes, keep the anchor `class` attribute in sync with `router.isActive` / `router.isExact`, not only `data-active`. The template’s `class={...}` ran only on first render, so `.nav a.active` could still match the previous route until the parent re-rendered.

- [`64e67f4`](https://github.com/dashersw/gea/commit/64e67f4d3c1cc93acd790d4ecd8df77dc271194b) Thanks [@dashersw](https://github.com/dashersw)! - Fix `isActive()` and `isExact()` to strip query strings and hash fragments before comparing paths.

- [`30c609b`](https://github.com/dashersw/gea/commit/30c609b1f101082fb297d4bac9b75297024f2214) Thanks [@dashersw](https://github.com/dashersw)! - Move the SSR root Store proxy handler from `@geajs/core` into `@geajs/ssr`, wired via `Store._rootProxyHandlerFactory`. Export `rootGetValue`, `rootSetValue`, and `rootDeleteProperty` for composition. Replace `Store._ssrOverlayResolver` and `Store._ssrDeleted` with the factory and `SSR_DELETED` from `@geajs/ssr`. Smaller browser bundles; SSR tests live under `@geajs/ssr`.

## 1.0.14

### Patch Changes

- [`fa5766b`](https://github.com/dashersw/gea/commit/fa5766bcc54c8ab4a0cfd029dd7d13c3ce033114) Thanks [@dashersw](https://github.com/dashersw)! - Improve Vite plugin codegen and component runtime: lazy element caching with reset on rerender, className fast paths, clone generation, and tighter reactivity and event handling. Updates playground compiler bundle.

## 1.0.12

### Patch Changes

- [`5ad330a`](https://github.com/dashersw/gea/commit/5ad330a25eae09e1c7c84ba39f6730b51d4ad554) Thanks [@dashersw](https://github.com/dashersw)! - Add jsxImportSource support for editor-native JSX type-checking without dedicated plugins

## 1.0.11

### Patch Changes

- [`17a9b97`](https://github.com/dashersw/gea/commit/17a9b976b9d79935affdb4d987d6cebaa443ce07) Thanks [@dashersw](https://github.com/dashersw)! - Reduce compiled output weight and runtime overhead for map-rendered lists:
  eliminate redundant class attribute wrapping for string ternaries, skip
  index computation in event handlers that don't reference it, and remove
  per-row id attributes in favour of data-gea-item-id lookups.

## 1.0.10

### Patch Changes

- [`bbd3204`](https://github.com/dashersw/gea/commit/bbd3204b72ef8c3bf18c55ded8af825239a10641) Thanks [@dashersw](https://github.com/dashersw)! - **Store:** Fast-path delivery for top-level-only observer batches (`_deliverTopLevelBatch`), so simple `__observe(store, ['data'], …)` handlers get a single batched notification with the correct observed value and fewer redundant normalizations.

  **Lists:** Bulk HTML list rebuild uses a pre-sized string array and `join`; root replacement patch compares keys before touching the DOM; assign `__geaItem` on rows after `innerHTML` so delegated map handlers match the create-item path.

  **Compiler:** Safer map item key expressions via optional member chains (`??`) for keyed lists and template item ids.

## 1.0.9

### Patch Changes

- [`d855ef0`](https://github.com/dashersw/gea/commit/d855ef0f719814f9839ee8501d354f9edebe0b82) Thanks [@dashersw](https://github.com/dashersw)! - Use a lean root `Proxy` handler in the browser (fewer traps, no SSR branches) and reserve the full SSR overlay handler for server builds. `Store._ssrOverlayResolver` must be set before `new Store()` for SSR overlay behavior.

## 1.0.8

### Patch Changes

- [`1ba2172`](https://github.com/dashersw/gea/commit/1ba217230ca243a76fea596544507b7a91128798) Thanks [@dashersw](https://github.com/dashersw)! - Replace the catch-all `JSX.IntrinsicElements` index signature with React DOM typings plus Gea-specific augmentations (`class`, short event names, `for` on labels). Make `Component` generic for typed props. Add `ButtonProps` / `DialogProps` and tighten a few UI components for TypeScript compatibility.

## 1.0.7

### Patch Changes

- [`d9400f9`](https://github.com/dashersw/gea/commit/d9400f9ae31ce24ca767fc5ab671aabab59a925a) Thanks [@dashersw](https://github.com/dashersw)! - Improve keyed list update performance by patching same-key replacements in place and reducing store overhead for repeated array item property writes.

## 1.0.6

### Patch Changes

- [`e523db8`](https://github.com/dashersw/gea/commit/e523db8dd8d08890213cbb5313012a3642684a71) Thanks [@dashersw](https://github.com/dashersw)! - Fix conditional-slot list rendering so compiler-managed empty states and runtime list patches stay in sync. This prevents duplicate rows, preserves empty placeholders, and restores initial list mounts for mapped views like the mobile gesture log and ecommerce cart drawer.

- [`7a34baa`](https://github.com/dashersw/gea/commit/7a34baa67f08ab0b2bc7332d4f1d8fa4ff551ec7) Thanks [@dashersw](https://github.com/dashersw)! - Fix duplicate list rows when `.map()` output lives under conditional slots (e.g. email-client folder switching): rewrite maps inside conditional-slot HTML, emit an empty string instead of `_items.join('')` in those branches so `__geaPatchCond` does not stack on `__observeList`, register map-sync observers for every resolved getter dependency path, and tighten `__reorderChildren` so empty→non-empty transitions and zero-count placeholders resync the live DOM correctly. Adds a JSDOM regression that mounts the real `examples/email-client` app.

- [`4edb00f`](https://github.com/dashersw/gea/commit/4edb00fdd197986becfba1bad021b56ce8cc56ff) Thanks [@dashersw](https://github.com/dashersw)! - Fix multiple runtime TypeErrors across examples: unify `__rerender` into `__geaRequestRender` for a single full-DOM-replacement code path, generate nested dummy objects in the compiler's array template initializer so sub-property access like `product.name[0]` no longer crashes, guard `Input`'s `onInput` prop with optional chaining, and add a truthiness-only check to early-return observers to preserve DOM stability.

- [`e84edb4`](https://github.com/dashersw/gea/commit/e84edb4cd7ad962d0c9cb4cbd54c168e0f451aea) Thanks [@dashersw](https://github.com/dashersw)! - Fix compiler merging of `createdHooks` — generated store setup is now prepended into user-defined `createdHooks` instead of emitting a duplicate method that silently overwrote user code. Generate null-safe `__onPropChange` handlers by substituting `this.props.<name>` with the incoming `value` parameter, adding optional chaining from early-return binding roots, and tracking `earlyReturnBarrierIndex` so setup statements after a guard don't execute before it. Remove the runtime try-catch around `__onPropChange` dispatch since the compiler now produces safe code paths.

- [`2235805`](https://github.com/dashersw/gea/commit/223580563f2137d140f86ef94ecf05f1fdec91b6) Thanks [@dashersw](https://github.com/dashersw)! - Add regression tests for `__reorderChildren` with static siblings before keyed list items, for `expressionAccessesValueProperties` / conditional `__onPropChange` nullish guards, and for clearing child text when a primitive prop becomes null (`value || ''`).

## 1.0.5

### Patch Changes

- [`d83acbc`](https://github.com/dashersw/gea/commit/d83acbc88f677ed6f15793e5ca4b595b11231816) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (patch)
  - **Runtime helpers**: Added `__child()`, `__el()`, `__updateText()`, `__observe()`, `__observeList()`, `__reconcileList()`, `__reorderChildren()` methods to Component base class, reducing compiled output size and complexity
  - **`__refreshList` runtime helper**: Force-reconcile a list config by re-reading getter values through the store proxy, used by compiler-generated delegates for getter-backed array maps
  - **Capture phase for non-bubbling events**: Event delegation now uses capture phase for events like `focus`, `blur`, `mouseenter`, `mouseleave` that don't bubble
  - **Lazy component mount sync**: Pre-created list items are synced after lazy component mount to avoid stale DOM

  ### @geajs/vite-plugin (patch)
  - **Cleaner compiler output**: Compiler now generates calls to runtime helpers instead of inlining boilerplate. Child components created eagerly in constructor via `__child()`. Array rendering uses `__observeList()` with change-type-aware updates. Duplicate observers merged. `__via` indirection eliminated.
  - **Getter-backed component array maps**: Generate delegate observers for computed getter dependencies so that component array maps (e.g. `store.filteredTracks.map(...)`) update when underlying store properties change
  - **Map registration setup statements**: Always include `computationSetupStatements` in `getItems` lambda for `__geaRegisterMap`, regardless of whether template prop replacement is needed
  - **Computed array setup**: Include `arrSetupStatements` before `constructorInit` for computed arrays
  - **Three compiler bugs blocking e2e tests**: Fixed multi-part getter paths, TemplateLiteral expansion in `collectTextChildren`, and `rewriteStateRefs` for destructured store/local refs
  - **Enhanced map registration and class handling**: Fix class toggle bindings and improve map registration for components with multiple reactive dependencies
  - **Style expression deduplication**: Inline style objects no longer triplicate `Object.entries().map().join()` in template output — the unnecessary null/false guard is eliminated since object literals are always truthy
  - **Dead code elimination in conditional callbacks**: Fix `pruneDeadParamDestructuring` to skip binding targets (LHS) of variable declarators. Functional components with multiple conditionals no longer emit unused prop destructuring in truthy render callbacks.
  - **Deduplicate store observer methods**: When a text template references multiple store properties (e.g. `${store.a} / ${store.b}`), each property previously got its own observer method with an identical body. The compiler now keeps one canonical method and redirects all subscriptions to it, reducing compiled output size.

## 1.0.4

### Patch Changes

- [`4c39de5`](https://github.com/dashersw/gea/commit/4c39de5c7ba0395ef37f24e588cac9a33d233ef0) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Browser-compatible compiler entry point**: Added `browser.ts` and Rollup build config to produce a standalone browser bundle (`gea-compiler-browser.js`) for use in the interactive playground
  - **CodeMirror editor bundle**: Added Rollup config and entry point to bundle CodeMirror with JavaScript/TypeScript support for the playground editor
  - **Leaner generated observer setup**: Observer callbacks now use `.bind(this)` instead of arrow wrappers, and all observers are registered in a single `.push()` call instead of one per observer
  - **Remove redundant try/catch from generated code**: Observer callbacks and `__onPropChange` inline patches no longer wrap in try/catch — the runtime already handles errors in `_notifyHandlers` and the props proxy setter respectively
  - **Add `loggingCatchClause` utility**: Shared helper for the remaining compiler-generated catch blocks that need error logging (constructor init, array template init, props builder)
  - **Expose `clearCaches` from analysis modules**: `store-getter-analysis` and `component-event-helpers` now export cache-clearing functions needed by the browser compiler

  ### @geajs/core (patch)
  - **Error handling for property change callbacks**: The `__reactivePropsProxy` setter now wraps `__onPropChange` calls in try/catch with `console.error`, preventing a single prop-change error from breaking the proxy

## 1.0.3

### Patch Changes

- [`ef44c8c`](https://github.com/dashersw/gea/commit/ef44c8c5df58c1797de6026ceea5c72fedbaa31f) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)

  #### Compiler performance optimizations
  - **DOM ref caching**: `createDataItem` now stores element references (`el.__ref_X`) during creation so propPatchers can access child elements in O(1) instead of repeated DOM traversal (`el.firstElementChild.nextElementSibling.firstElementChild`).
  - **Remove `.trim()` from class expressions**: Ternary class expressions with string literals (e.g., `condition ? 'active' : ''`) can never produce leading/trailing whitespace, so the `.trim()` call was always a no-op. Removed from template rendering, prop patchers, and reactive bindings.
  - **Remove `typeof` guard on `__ensureArrayConfigs`**: The compiler generates both the method and the call site, so the `typeof === "function"` check is unnecessary. Replaced with a truthy check in `createdHooks` (where the method may not exist) and a direct call in observer methods (where it always exists).
  - **Replace wrapper arrows with `.bind(this)`**: Config objects for `render` and `create` now use `.bind(this)` instead of wrapping arrow functions, avoiding closure allocation.
  - **Remove redundant target variable aliases**: Identity-based class observers (`:scope` selector) no longer generate a `var __target = row; if (__target)` wrapper when targeting the root element directly.
  - **Hoist `__v` unwrap helper to module level**: The `__v` value-unwrap helper for identity comparisons is now emitted once at module scope instead of being re-created as a closure inside every `renderItem` call.
  - **Remove optional chaining on imported stores**: `__getMapItemFromEvent` helpers no longer use `?.` on module-level store references that are guaranteed to be non-null.

  ### @geajs/core (patch)

  #### Runtime performance optimizations
  - **Proxy cache fast path**: Array index proxy cache is now checked before `Object.getPrototypeOf` in the proxy get trap, skipping the expensive prototype lookup on cache hits.

  #### Router bug fix
  - **Propagate guards on route group fallthrough**: When a route group's children don't match the current path, accumulated guards and layouts are now propagated to sibling routes (e.g., wildcard catch-all). Previously, guards were discarded, allowing unauthenticated access to fallback routes like 404 pages.

- [`7ae3d6e`](https://github.com/dashersw/gea/commit/7ae3d6eb22ba777d7fe152957ca20d132ee0879d) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (minor)

  #### Compiler restructure and new capabilities
  - **Source directory reorganization**: All compiler source files moved from `packages/vite-plugin-gea/*.ts` to `packages/vite-plugin-gea/src/*.ts`.
  - **Observer safety**: Observer callbacks are now wrapped in `try/catch` to prevent runtime crashes from propagating through the reactive system.
  - **Store getter dependency resolution**: When an observe key targets a computed getter (single-part path), the compiler resolves the getter's underlying state dependencies and observes those instead, so mutations to underlying data correctly trigger the observer.
  - **Early-return guard observers**: Templates with early-return guards (e.g., `if (!store.activeEmail) return <empty/>`) now generate `__rerender()` observers that re-render the full DOM when the guard condition changes.
  - **Component-array pipeline**: Array maps with component children are routed through a dedicated component-array pipeline (`__buildComponentArray` / `__mountComponentArray` / `__refreshComponentArray`) instead of the HTML-based `__applyListChanges` pipeline, avoiding HTML-parser foster-parenting of custom elements inside `<table>` contexts.
  - **Resolved array map delegate handling**: `.map().join("")` calls are stripped from children templates when using resolved array maps; containers are populated via DOM APIs in `onAfterRender`. `__refreshChildProps` calls are skipped for observe keys handled by resolved array map delegates to prevent innerHTML replacement from clobbering in-place map items.
  - **`__geaPrev_` initialization**: Previous-value properties for store observers are initialized in `created()` hooks with try/catch, preventing spurious observer triggers on first flush.
  - **Destructured store variable support**: `replaceMapWithComponentArrayItems` now handles the destructured pattern (`const { columns } = store; columns.map(...)`) in addition to direct member access.
  - **Truthiness-only rerender observers**: `generateRerenderObserver` gained a `truthinessOnly` parameter for guard-based observers that only need to track truthiness changes.
  - **Store getter static analysis**: New `store-getter-analysis.ts` module reads store source files, parses getter definitions, and extracts the state properties each getter depends on.

  #### Test suite reorganization
  - Split `plugin-regressions.test.ts` (3,208 lines) into 8 focused test files: compiler-errors, conditional-slots, events-templates, jsx-codegen, mapped-lists, misc, store-observers, and shared helpers.
  - Split `runtime-regressions.test.ts` (9,473 lines) into 8 focused test files: bindings, child-components, conditional-slots, dnd-misc, events-forms, mapped-lists, store-props, and shared helpers.
  - Removed debug artifacts: `debug-compile.mjs`, `output.txt`, `_debug_compile.ts`, `debug-create-rows.mjs`, `jira-bundle-debug.js`, `jira-integration-entry.ts`.

  ### @geajs/core (minor)

  #### Runtime improvements
  - **Proxy cache for stable object identity**: `Store.createDeepProxy` now caches proxies for non-array objects, ensuring stable identity when the same raw object is proxied multiple times (e.g., via `.find()` in computed getters).
  - **`__rerender()` method**: New method on `Component` for full DOM replacement when templates have multiple return paths (early return pattern). Removes old element before calling `template()` to prevent `getElementById` from finding stale DOM nodes.
  - **`__resetChildTree()`**: Recursively resets `rendered_` and `element_` state on child component trees when parent innerHTML replacement destroys them.
  - **`data-gea-compiled-child-root` → `__geaCompiledChildRoot`**: Replaced DOM attribute with a JS property to keep compiler internals out of the visible DOM.
  - **In-place keyed list content updates**: When key order is unchanged but item content has changed, existing DOM elements are updated in-place to preserve node identity (avoids spurious removals visible to MutationObserver).

  ### @geajs/ui (patch)
  - **Preserve compiler binding IDs**: `zag-component.ts` now saves and restores the original `el.id` after Zag's `spreadProps` applies element attributes, preventing Zag from clobbering compiler-generated binding IDs that observers rely on.

  ### Monorepo and testing infrastructure
  - Relocated all example apps from `packages/gea-ui/examples/` to `examples/` at repo root.
  - Added 6 new demo apps: chat, ecommerce, email-client, finance, music-player, saas-dashboard.
  - Centralized e2e testing: added `tests/e2e/playwright.config.ts` with per-example projects and port assignments (5291–5307), plus 17 Playwright spec files covering all example apps.
  - Added `.claude/rules/` and `.cursor/rules/` for framework-fixes, playwright-testing, and unit-testing conventions.
  - Added `example:*` npm scripts to root `package.json` for all demo apps.

## 1.0.2

### Patch Changes

- [`82c94f4`](https://github.com/dashersw/gea/commit/82c94f41e5ddce4ad5e9919204577eb48b754ec4) Thanks [@dashersw](https://github.com/dashersw)! - Fix compiler and runtime handling of complex component patterns discovered while building the Jira clone example.

  **@geajs/vite-plugin**
  - Expand `collectDependentPropNames` through class getter bodies so template expressions like `this.someGetter` that transitively read `this.props.*` stay reactive without manually listing props in JSX.
  - Preserve `.map()` callback body statements (variable declarations, early-return guards) through compilation into `renderItem` and `createItem` methods.
  - Register unresolved `.map()` observers on the full member path (e.g. `project.users`) instead of only the first segment, preventing unrelated maps from re-running.
  - Apply `replacePropRefs` rewrite to `createItem` patch expressions so destructured `template()` props work inside `.map()` rows during incremental sync.
  - Walk JSX children in source order during template analysis so conditional slots match the transform pass; merge slot HTML by `slotId` instead of cursor index.
  - Separate conditional slot HTML setup statements from condition setup so truthy/falsy branch rendering has access to all needed variables.
  - Resolve `store-alias` references (`const project = projectStore.project`) and imported-destructured state paths for proper observe key generation.
  - Track text node indices in mixed-content elements to patch individual text nodes instead of overwriting parent `textContent`.
  - Enforce `key` prop on `.map()` root elements at compile time with a clear error message.
  - Prefix component tag names that collide with reserved HTML elements (e.g. `Link` → `gea-link`).
  - Always use the lazy `__ensureChild_` instantiation pattern for compiled child components instead of eager constructor instantiation.
  - Wrap conditional patch initialization in try-catch for resilience against early evaluation errors.
  - Handle multiple `.map()` calls sharing the same item variable via queue-based template injection lookup.

  **@geajs/core**
  - Re-resolve map containers on every `__geaSyncMap` call so DOM replacements after a full template re-render target the live subtree instead of a detached node.
  - Compare list item keys using `item.id` when present instead of `String(object)` (which collapsed to `[object Object]`), so keyed object rows reconcile correctly.
  - Resolve nested map containers inside conditional slots by walking descendants for `data-gea-item-id` markers.
  - Dispose compiled child components when a conditional slot hides its content; re-mount, re-instantiate, and rebind events when it shows.
  - Sync the `value` DOM property alongside the `value` attribute in `__patchNode` and add `__syncValueProps` / `__syncAutofocus` helpers for conditional slot reveals.
  - Trigger `instantiateChildComponents_()` after `__applyListChanges` when child count changes.
  - Deduplicate `__childComponents` entries and skip re-mounting children already rendered at their target element.
  - Propagate array metadata (`arrayPathParts`, `arrayIndex`, `leafPathParts`) on store splice change events.
  - Call `_resolve()` when creating a `Router` even without a route map so `router.path` reflects the initial URL and deep links are not clobbered by redirects.
  - Pass `route` and `page` props to layout components for nested routing.
  - Link: accept `children`, `target`, `rel`, `exact`, and `onNavigate` props; restrict SPA interception to left-click only.

  **@geajs/ui**
  - Remove `SpreadMap` return-type annotations on `getSpreadMap()` to prevent `ReferenceError: SpreadMap is not defined` when compiled through the plugin.
  - Add missing `key` props to `.map()` items across all Zag-based components (Accordion, Combobox, FileUpload, Menu, PinInput, RadioGroup, RatingGroup, Select, TagsInput, ToggleGroup).
  - Dialog: conditionally render the trigger button only when `triggerLabel` is provided.

- [`68c4029`](https://github.com/dashersw/gea/commit/68c4029ce3a80d197f149105aee15b56f76a517d) Thanks [@dashersw](https://github.com/dashersw)! - Pass the item key property from the compiler to the runtime per map registration instead of relying on a global heuristic.

  `__geaRegisterMap` now accepts an optional `keyProp` argument that `__geaSyncItems` uses to extract the reconciliation key from each item. This replaces the module-level `__geaSyncItemKey` function that always assumed `item.id`. Maps whose items use a different key property (e.g. `item.value`) now reconcile correctly without falling back to `[object Object]`.

- [`3de8f86`](https://github.com/dashersw/gea/commit/3de8f86a00a3b824b46f0edcb92ed3ca4a846a5d) Thanks [@dashersw](https://github.com/dashersw)! - Add style objects, ref attribute, and DnD manager overhaul; improve compiler robustness.

  **@geajs/vite-plugin**
  - Support inline style objects with camelCase property names (`style={{ backgroundColor: 'red' }}`). Static objects compile to CSS strings at build time; dynamic objects convert to `cssText` at runtime. Applied consistently across observe patchers, array item patchers, and conditional slot patchers.
  - Support `ref={this.myProp}` attribute: compiles to a `data-gea-ref` marker and generates a `__setupRefs()` method that assigns the DOM element to the component property after render.
  - Handle `key={item}` for primitive-value `.map()` lists where the item itself serves as the key, propagated through all code generators.
  - Move item marker injection (`data-gea-item-id`, container id) into `processElement` in transform-jsx, removing the standalone `insertItemMarker` function.
  - Collect props referenced in full conditional slot expressions (not just the condition) so `__buildProps` methods include all needed props for branch HTML rendering.
  - Detect IIFE expressions as potential JSX producers so immediately-invoked arrow functions are treated as conditional slots.
  - Consolidate child component injection into a single `ClassDeclaration` visitor pass instead of three separate traversals.
  - Skip `data-*`, `class`, `style`, and `id` attributes when detecting hoistable root events to prevent false positives.
  - Throw a clear compile error for Fragment (`<>...</>`) as `.map()` item root.
  - Keyed component array refresh now uses `Map`-based reconciliation: reuses existing instances by key, disposes removed ones, and reorders DOM to match the new array order.
  - HMR: skip getter/setter properties when snapshotting component state to avoid triggering side effects during hot reload.
  - Log warnings instead of silently swallowing errors in `getHoistableRootEvents` and HMR code generation.

  **@geajs/core**
  - Add `Store.silent(fn)` method that executes mutations without triggering observers — useful for drag-and-drop and other bulk operations that handle their own DOM updates.
  - Set `__geaComponent` back-reference on rendered elements so the DnD manager can walk from DOM to component instances. Cleared on dispose.
  - Call `__setupRefs()` after render and re-render cycles when the method exists, enabling the `ref` attribute feature.

  **@geajs/ui**
  - Overhaul `DndManager` to move the actual source element instead of cloning: removes the clone-based approach, moves the element to `document.body` with fixed positioning during drag, and restores it on drop or cancel.
  - Auto-discover droppables via `[data-droppable-id]` and draggables via `[data-draggable-id]` attributes — no manual registration required.
  - Add animated placeholder with height transitions when moving between containers, and a shrinking ghost element at the vacated position.
  - Direction-aware drop index calculation (threshold adjusts based on pointer movement direction).
  - Perform DOM transfer on drop: physically move the element and update the Gea component tree (`__childComponents`, `parentComponent`) to match.
  - Skip `onDragEnd` callback when dropping back at the original position.
  - Export `dndManager` singleton, `DragResult` type, `Draggable`, `Droppable`, and `DragDropContext` from the package index.

## 1.0.1

### Patch Changes

- [`977a065`](https://github.com/dashersw/gea/commit/977a0657ec905cc23548ffb12e9cd320c8c06ded) Thanks [@dashersw](https://github.com/dashersw)! - Fix compiler handling of hyphenated component names, template-scoped variables, early-return guards, && guards with .map(), class getter reactivity, and render props. Improve component discovery with import-based global registry. Fix Router to read initial URL on construction and add navigate() alias.
