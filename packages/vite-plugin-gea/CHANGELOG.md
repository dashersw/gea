# @geajs/vite-plugin

## 1.5.6

### Patch Changes

- **The plugin finds the parts of the store runtime a build uses by itself.** It reads every module that goes into the build for what each part is for: the application's own modules and those of the dependencies bundled with it. A CommonJS dependency is read from the module that imports it. A dependency that hands the application a `Map`, freezes an object, or calls `observe` on a store has the build carry the part, with no option.
- **The `runtime` option is deprecated.** No build needs it. It is still accepted, and a part named there is carried.
- A module that imports a package no longer has the build carry the array-method and key parts for that alone: the modules of the package are read.
- On the dev server the application's modules are read the same way. Dependencies are pre-bundled there, so a module that imports a package has the page carry every part.
- Answer the build questions of `@geajs/core` 1.5.6, so that a build leaves out the code of the store runtime its page does not use.
- Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.6.

## 1.5.5

### Patch Changes

- **`runtime` option**: six parts of the store runtime are added to a build only for a compiled module that names what they are for: `observe` (`store.observe()` on a compiled store), `collections` (a `Map`, `Set` or `Date` in a store), `frozen` (frozen or sealed objects, and keys defined with `Object.defineProperty`), `silent` (`store.silent()`), `methods` (a method that changes or searches an array in a store, such as `push`, `splice`, `sort` or `indexOf`) and `keys` (`delete` of a key of an object in a store, and `Object.hasOwn`, `hasOwnProperty` or `Object.getOwnPropertyDescriptor` asked of one). Pass `geaPlugin({ runtime: ['observe'] })`, or `runtime: 'all'`, when only code the plugin does not compile needs a part, such as a script loaded apart from the bundle or a dependency that hands the application a `Map`. A page that needs a part its build left out throws an error that names the part and the option.
- **A library build imports the runtime by name**: a build that leaves `@geajs/core` external imports the helpers its templates call from `@geajs/core/compiler-runtime` and no longer carries a copy of the runtime. A copy did not follow the application's stores and components: a text that read a component field written later stayed as first drawn. Rebuild component libraries with this version; they then need `@geajs/core` 1.5.5 or later.
- Compile stores, lists and templates for the store model of `@geajs/core` 1.5.5. A binding registers what it reads, so no table of getter dependencies is emitted, and the list code handles rows that share a key.
- Compile `<Comp {...object} />` (#198).
- Every DOM event name and any `on*` attribute is a listener, and a handler expression follows the store. A call that makes the handler, as in `input={debounce(search)}`, runs once.
- Read a template the way an HTML parser builds it, so that bindings find their nodes in a table without `<tbody>` and in other markup a parser rearranges. Markup a parser drops, such as a link inside a link, fails the build with a message. Adds the `parse5` dependency.
- Write `checked`, `selected`, `indeterminate`, `muted` and `value` as properties, and attribute and style values as the JSX guide describes.
- Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.5.

## 1.5.4

### Patch Changes

- Compile eligible list actions into direct row edits. Patch affected keyed elements and keep full change records available to observers. Track displayed positions after reordering, refresh same-key replacements, and keep row references reactive in handlers. Optimize scalar searches, counts and simple writes in class stores. Share HTML template parsing across modules. Upgrade `@geajs/core` and `@geajs/vite-plugin` together to 1.5.4.
- Record which store fields each getter reads, so a binding to the getter updates only when one of them changes. Getters with dynamic reads, calls into other code or global inputs keep updating on every write.
- Route the click handlers inside a list row through one handler on the row when each sits on its own element below the row and none contains another. Handlers on ancestors keep native bubbling and `stopPropagation`.
- Register a directly mounted `<Child />` with its parent before rendering it, so a child that throws while mounting is still disposed.

## 1.5.3

### Patch Changes

- Detect writes to primitive props in class and function components, including destructured props. Skip local write support for read-only components. Upgrade both `@geajs/core` and `@geajs/vite-plugin` to 1.5.3 for this fix (#223).

## 1.5.2

### Patch Changes

- Generate smaller update code for keyed lists with known fields. Avoid name collisions between generated bindings and user parameters, and fix compiler TypeScript errors.

## 1.5.0

### Minor Changes

- [#219](https://github.com/dashersw/gea/pull/219) [`638ee01`](https://github.com/dashersw/gea/commit/638ee01339036f163f250af7e4b2e8f183d45592) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (minor)
  - **Spread attributes on HTML elements**: `<button {...rest}>` was dropped from the template, so none of the object's attributes or handlers reached the element. A spread now merges with the element's attributes in source order: it overrides the attributes before it, and the attributes after it override it. It stays live in class components, function components and keyed-list rows, in dev and in `vite build` (including an inlined static root). A keyed-list row with a spread keeps its `class={selected === item.id ? 'on' : ''}` as a normal binding instead of the list-scope toggle, so the spread's own `class` can't be overwritten. A `srcdoc` written before a spread, or an animation attribute written before a spread on an SVG animation element, stays a normal attribute, since the spread doesn't write it. Spreading onto a component tag is still unsupported.

  ### @geajs/core (minor)
  - **`reactiveSpread` and `spreadAttrs` compiler-runtime helpers**: apply spread sources to an element and diff them per key on every run, without relying on the object's identity. Only a source's own keys are read, as `Object.assign` copies them. Keys that go away are removed, or fall back to the attribute written before the spread. `on*` keys in any letter case and bare event names install delegated handlers with the element as `currentTarget`; a non-function value for one is dropped. `class`/`className`, `style`, `value`, `visible` and boolean attributes are written the same way as when written directly. `htmlFor` becomes `for`. `children`, `key`, `ref`, `dangerouslySetInnerHTML`, keys that are not valid attribute names, and function values are never written as attributes. No key is assigned as an element property, so `innerHTML` is an ordinary attribute. Spread values for URL attributes go through `sanitizeAttr`, including a URL attribute written before the spread, which the spread applies. `srcdoc` is skipped in any letter case, and so are `attributeName`, `to`, `from`, `by` and `values` on SVG animation elements (`animate`, `set`, `animateMotion`, `animateTransform`); on other elements they are ordinary attributes. SSR escapes spread values the same way as other dynamic attributes.

### Patch Changes

- [#115](https://github.com/dashersw/gea/pull/115) [`65e2d89`](https://github.com/dashersw/gea/commit/65e2d89a4c616578b5968bf3c61681a928536e43) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Arrow function components render**: components written as arrow functions (`export const Foo = () => <p />`, `export default (props) => <p />`, block-bodied arrows, and same-file `const Foo = () => …`) rendered nothing in dev and production builds, because the compiler only recognized `function` declarations as components. They are now rewritten into function declarations before compilation and render like `function` components, in the Vite plugin and in the playground compiler.

- [#167](https://github.com/dashersw/gea/pull/167) [`8f80d10`](https://github.com/dashersw/gea/commit/8f80d101e5dd1ecf7bd57e1f193aedb2504ace5a) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **`this.props` destructuring in class `template()` bodies**: only plain keys were bound. A rest element, a default or a nested pattern was dropped without binding its names, so rendering threw `ReferenceError` and took the parent tree down with it. The body now goes through the same path as function component props, with `this.props` as the source: named and renamed keys read `this.props.<key>` live, defaults apply whenever the prop is `undefined`, and a rest element is an object whose getters read through to `this.props`. A nested pattern renders again.

- [#163](https://github.com/dashersw/gea/pull/163) [`9536d6b`](https://github.com/dashersw/gea/commit/9536d6b4bf09af5cd365b2afa267461a2ed64958) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Class `template()` locals stay in their own class**: a local declared in one class component's `template()` stayed bound for every later class in the same file, so a later class's identifier with the same name (a module constant, an import) compiled to the earlier class's initializer. With `const title = this.props.heading` in `Heading`, a later `Footer` rendering the module-level `title` read `this.props.heading` instead and threw `Cannot read properties of undefined`, which left the whole app empty. Each class now starts with its own bindings, in dev and in production builds.

- [#168](https://github.com/dashersw/gea/pull/168) [`773d32e`](https://github.com/dashersw/gea/commit/773d32ecb101934d4ca53b5c0c4680c1346dd5ae) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Class `template()` locals keep their identity**: a local whose initializer constructs something or writes state (`const store = new CounterStore()`) now stays a real variable, created once per component instance, instead of being copied into every read and handler. The button in `<button onClick={() => store.count++}>{store.count}</button>` counts up again. Build-time root inlining keeps such locals too.
  - **Reassigned `let` in a class `template()` is a compile error**: `let count = 0` with `count++` used to compile to `0++`, so the file was served uncompiled and the component rendered nothing. It now fails with an error that names the component and variable and points to a class field or a Store, like function components since [#118](https://github.com/dashersw/gea/issues/118).

- [#218](https://github.com/dashersw/gea/pull/218) [`45b1eb0`](https://github.com/dashersw/gea/commit/45b1eb0f10f17fe2ba082ab90cbfc5510c8e6270) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Class `template()` parameter patterns bind like props destructuring**: the parameter pattern only bound plain and renamed keys. `template({ class: cls, ...props })` dropped the rest element, so `console.log(props)` threw `ReferenceError: props is not defined`. `template({ user: { first } })` left `first` unbound. A default was dropped, and a renamed key with a default (`{ class: cls = '' }`) threw. The pattern now goes through the same path as a `const { … } = this.props` in the body: a rest element is an object whose getters read through to `this.props`, nested keys read `this.props.user.first` live, and defaults apply whenever the prop is `undefined`.
  - **A function component's own `props` no longer collides with the compiled parameter**: the compiled component takes `props` as its first parameter, so `function Badge({ class: cls, ...props })` and `function Badge(p) { const { label, ...props } = p }` failed with "Identifier 'props' has already been declared". A callback parameter called `props` also hid the reads the compiler inlines as `props.<key>`. The component's own bindings called `props` are now renamed.

- [#119](https://github.com/dashersw/gea/pull/119) [`90106fc`](https://github.com/dashersw/gea/commit/90106fce49d610594f8aacf77dc703bf4fb69805) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Compile errors fail the build and show the dev overlay**: when transforming a file threw, the plugin printed a `[gea-plugin] Failed to transform` warning and served the file uncompiled, so its components rendered nothing and `vite build` exited 0. Transform errors are now rethrown with the file, line and column, so Vite shows its error overlay in dev and `vite build` fails. The one failure that stays soft is Babel being unable to parse the file's own source (valid TypeScript such as `<T>value` in a `.ts` file); Vite's own parser still reports real syntax errors.
  - **Errors in compiled output point at your source**: if the compiler emits code that doesn't parse, the error is mapped back to the position in the original file instead of the generated code.
  - **`compilerError()` is back** for deliberate errors with a readable message and a hint. Member-expression (`<ui.Button />`) and namespaced (`<svg:rect />`) JSX tags now use it instead of throwing a raw AST dump.
  - **Root-mount inlining reports errors against the component**: in production builds, a compile error in the root component was raised while transforming the mount file. The inlining now backs off, and the component's own compile reports the error against its file.

- [#153](https://github.com/dashersw/gea/pull/153) [`39b3f0a`](https://github.com/dashersw/gea/commit/39b3f0ab686db522483d6495f6023387c6ace6c3) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **`onAfterRenderAsync` works with `@geajs/core` from npm**: with a published `@geajs/core`, `virtual:gea-compiler-runtime` re-exported a hand-written list of names that had fallen behind the runtime. Any component with `onAfterRenderAsync()` failed `vite build` with `"scheduleAfterRenderAsync" is not exported` and threw a `SyntaxError` in dev. The virtual module now re-exports the runtime with `export *`, so it can't drift from `@geajs/core` again.
  - **Dev server works with pre-bundled `@geajs/core` under pnpm**: the plugin looked for `compiler-runtime.mjs` next to Vite's pre-bundled `@geajs/core` file or next to the plugin itself. Under pnpm neither exists, so dev failed with `Could not resolve @geajs/core compiler runtime` unless `@geajs/core` was added to `optimizeDeps.exclude`. The plugin now resolves `@geajs/core/compiler-runtime` through the package's `exports` the same way the app's `@geajs/core` import resolves, so in dev it is pre-bundled together with `@geajs/core` and both share one runtime instance. The `optimizeDeps.exclude` workaround is no longer needed and still works.

- [#114](https://github.com/dashersw/gea/pull/114) [`481fadf`](https://github.com/dashersw/gea/commit/481fadf09b4f0ca77d35f9cd906f896ed333cab3) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Components passed in named props render**: `<Layout header={<Title />} />` with `{header}` in `Layout` mounts `<Title />` instead of printing `[object HTMLSpanElement]`. Text slots that read a prop (`{header}`, `{props.header}`, `{this.props.header}`, `{header || 'none'}`) now compile to the node-aware `reactiveText` helper, as `children` already did. Class fields, literals, template literals and arithmetic keep the string-only `reactiveTextValue`.

- [#173](https://github.com/dashersw/gea/pull/173) [`556406d`](https://github.com/dashersw/gea/commit/556406df4636c5241ca745051c072aa0284523ef) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Component source maps point at the right lines**: for compiled components, the source map's positions were lines of the compiler's intermediate output, so breakpoints missed and stack traces (browser devtools, SSR, the dev overlay) pointed at the wrong line, sometimes past the end of the file. Each internal print → re-parse step now chains its source map into the next, so the map returned to Vite points at the user's file, in dev and in `vite build` with `build.sourcemap`. Keyed-list helper code no longer maps into unrelated lines of the file.

- [#162](https://github.com/dashersw/gea/pull/162) [`9ec64b6`](https://github.com/dashersw/gea/commit/9ec64b69d17d5ed8fd8f4c1a7e7fb4f941ee0cbe) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Decorated components compile**: a class component with any decorator (`@logged rename() {}`, `@register class App`, a decorated field or getter) was left uncompiled without any warning, so it rendered nothing in dev and production and `vite build` exited 0. Every compiler pass now parses user source with the same Babel plugins, including `decorators-legacy`, so decorated components compile and render, and Vite still applies their decorators.
  - **The component compiler no longer hides parse failures**: if it can't parse a file that the rest of the pipeline accepted, that is now a compile error that fails the build and shows the dev overlay, instead of serving the file uncompiled.
  - **Decorators on `template()` are a compile error**: the compiler replaces `template()`, so a decorator on it would never run. The error points at the decorator.
  - **Decorators are never dropped**: root-mount inlining skips components whose class or members are decorated, so their decorators still run. Decorated stores keep the runtime `Store`, as before.

- [#160](https://github.com/dashersw/gea/pull/160) [`25e7f3c`](https://github.com/dashersw/gea/commit/25e7f3cab0f77e30190336eefe4692a8e111a922) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Function components with a conditional return render**: a function or arrow component that picks its root with `return cond ? <A /> : <B />`, `return cond && <A />`, or `if (cond) return <A />` guards before the final return rendered nothing for some or all of its props, in dev and production builds. The compiler now folds these into one reactive conditional root, like the class `template()` guard, so the matching branch renders and swaps when the prop changes. The root is wrapped in `<span style="display:contents">`, as it is for class components.
  - **Locals after a guard keep working**: statements after a guard, including `const { a, ...rest } = props`, nested and default-value destructures, and `const store = new Store()`, move into the branch that renders after the guard and bind there as they do in a component without a guard. Guards may be separated by statements, and a guard's block may declare `const` locals before its `return`. A store created after a guard is created each time that branch renders. An early return the compiler can't fold still compiles as before.

- [#118](https://github.com/dashersw/gea/pull/118) [`e87d756`](https://github.com/dashersw/gea/commit/e87d756a2245f6cd1887bf1ef557817191afe003) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Function component locals keep their identity**: a local whose initializer constructs something or writes state (`const store = new CounterStore()`) now stays a real variable, created once per component instance, instead of being copied into every read and handler. Reads through it stay reactive, including for components declared in the same file as their parent.
  - **Reassigned `let` in a function component is a compile error**: `let count = 0` with `count++` used to compile to `0++`, which left the file untransformed in dev and failed `vite build` in another file. It now fails with an error that names the component and variable and points to a Store or a class component.

- [#135](https://github.com/dashersw/gea/pull/135) [`7dcced6`](https://github.com/dashersw/gea/commit/7dcced6d05184540b96fb28520794bee83bd1f0b) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Props destructuring in function components**: `const { … } = props` in the body and `...rest` in the body or the parameters used to leave their names unbound, so rendering threw `ReferenceError` and took the parent tree down with it. Body and parameter destructuring now share one path: named and renamed keys read `props.<key>` live, and a rest element is an object whose getters read through to `props`.
  - **Destructuring defaults apply**: `{ size = 'md' }` in a function component's parameters was silently dropped, so a missing prop rendered as `undefined`. Defaults now apply whenever the prop is `undefined`, as in plain JavaScript.

- [#147](https://github.com/dashersw/gea/pull/147) [`1ddfb14`](https://github.com/dashersw/gea/commit/1ddfb143b2d5459c510d619f0b99951d130dfbad) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **JSX comments inside fragments no longer break rendering**: a `{/* comment */}` child of a `<>…</>` fragment emits no DOM node, but the compiler still counted it when working out where the fragment's other children sit. Bindings after the comment pointed at the wrong node, and mounting threw `Cannot read properties of undefined (reading 'firstChild')`. Fragments now skip empty expression children, as elements already did.

- [#151](https://github.com/dashersw/gea/pull/151) [`28bbc72`](https://github.com/dashersw/gea/commit/28bbc722e212ee5a32409ba5619235a1c4ea9c84) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Function-expression components render**: components written as function expressions (`export const Foo = function () { … }`, same-file `const Foo = function …`, and `const Foo = function …; export default Foo`) rendered nothing in dev and production builds. They are now rewritten into function declarations before compilation, like arrow components. A named expression such as `const Foo = function Inner() { … }` has its references to `Inner` renamed to `Foo`.
  - **Anonymous default function components render**: `export default function (props) { … }` rendered nothing in dev and production builds. The function is now named after its file (`AnonDefault.tsx` → `AnonDefault`) before compilation, so it compiles like a named default export. Its `.name` changes from `"default"` to the file-derived name.

- [#117](https://github.com/dashersw/gea/pull/117) [`b7c2afc`](https://github.com/dashersw/gea/commit/b7c2afc2ddcbf3533bcc38ac07fc03d283cbc998) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Proxied class components mount in dev**: the HMR component proxy now keeps the Proxy invariants for its target's non-configurable `prototype`, so `mount()` no longer throws `'getOwnPropertyDescriptor' on proxy` for a class component used inside a function component or held in a variable ([#112](https://github.com/dashersw/gea/issues/112)).
  - **Class components inside function components are constructed directly**: `<Button />` in a function component compiles to `new Button()`, as it already did in class templates, instead of going through `mount()`.

  ### @geajs/core (patch)
  - **Store reads keep proxied classes unbound**: `isClassConstructorValue` checks the class behind a dev HMR proxy, so a component class returned from a store getter such as `router.page` keeps its identity instead of being bound.

- [`8a49e5e`](https://github.com/dashersw/gea/commit/8a49e5edf23098b791054c1a766701f5720114f9) - Preserve constructor initialization when native ReactiveComponent compilation removes the marker superclass by removing its obsolete super() call. Keep block-bodied list callbacks reactive when returned JSX reads local bindings, including row replacement and mutation.

- [#169](https://github.com/dashersw/gea/pull/169) [`1f9e5ea`](https://github.com/dashersw/gea/commit/1f9e5ea9f4a08be0cc10a459ce93ec318b35d588) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Nested props destructuring is bound and live**: `function Avatar({ user: { first } })`, `const { user: { first } } = props` and `const { user: { first } } = this.props` threw `ReferenceError: first is not defined`, or read a `window` global of the same name such as `name`. Nested patterns now read through their path, so `first` is `props.user.first` and updates when the parent passes a new `user`. Renamed keys, nested defaults (applied at each level while it is `undefined`) and a nested `...rest` work the same way as at the top level. A nested default that constructs something or calls a function, such as `= new Guest()` or `= getGuest()`, still runs once.

- [#164](https://github.com/dashersw/gea/pull/164) [`99e0247`](https://github.com/dashersw/gea/commit/99e024757cccc8ee866b006e30bcbbdeebed8c71) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Props parameters with another name or a default render**: the compiler replaced a function component's props parameter with `props` without binding what it was called, so `function Greeting(p)` threw `p is not defined` and `function Tag({ label } = {})` threw `label is not defined`, and the whole tree above them rendered nothing. The parameter's name now reads through `props` (`p.name` stays live), and a whole-parameter default is unwrapped and dropped, since components are always mounted with a props object. Class components get the same unwrap: `template({ label } = {})` and `template(p = {})` read `this.props`. The base template of `@geajs/mobile`'s `View`, `template(props: ViewProps = {})`, now reads `this.props.children` instead of an undefined `props`.
  - **Unsupported props parameters fail the build**: an array pattern or rest parameter as a function component's props parameter is now a compile error naming the component, instead of being silently replaced with `props`.

- [#150](https://github.com/dashersw/gea/pull/150) [`d01f70f`](https://github.com/dashersw/gea/commit/d01f70f9baf4dcfa98a155483981c2f247b512c4) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Production builds work when the entry imports what the root component imports**: `vite build` inlines the root component into the entry file and copies the component's imports there. If `main.ts` also imported one of them, such as a store it seeds before the first render, the binding was declared twice and the build failed with `Identifier 'store' has already been declared`. Copied imports the entry already has from the same module are now dropped. If the entry uses one of those names for something else, the root component is mounted normally instead of inlined.

- [#161](https://github.com/dashersw/gea/pull/161) [`b4646c3`](https://github.com/dashersw/gea/commit/b4646c31cab5db49bd9d90d4d7c119b0dedd2b92) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Same-file function components that read a store update**: a function component declared next to its parent and used with only static props was compiled as a one-shot factory, so `{counter.count}` or `title={counter.label}` rendered once and never changed. A component whose body reads an import or any other top-level binding of its module now mounts like an imported one and keeps reactive bindings, in dev and after `vite build`.
  - **Build no longer drops bindings from inlined same-file functions**: when `vite build` inlines a static root into `main.ts`, it now keeps `new App().render(…)` if a copied same-file function reads a module constant or renders a same-file component it doesn't copy, instead of failing at runtime with `LABEL is not defined` or `Card is not defined`.

- [#148](https://github.com/dashersw/gea/pull/148) [`dbcaa9b`](https://github.com/dashersw/gea/commit/dbcaa9b307270a2a29cb315f72b20db332bbb1ab) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Same-file components in a stateless root render after `vite build`**: when the root component had no state, the build inlined it into `main.ts` but left behind the same-file components it can't copy: a function component used with children (`<Card><p>Hello</p></Card>`) or a class component (`<Badge />`). The page was blank with `ReferenceError: Card is not defined`, and the build still passed. The inliner's check for module bindings it doesn't copy now sees JSX tag names, so these roots keep the normal `new App().render(…)` and render the same as in dev.

- [#157](https://github.com/dashersw/gea/pull/157) [`c39431a`](https://github.com/dashersw/gea/commit/c39431a744078ec77ece352900cd4ba08bc05b1f) Thanks [@ilkaydnc](https://github.com/ilkaydnc)! - ### @geajs/vite-plugin (patch)
  - **Custom properties keep their spelling**: a static-key style object like `style={{ '--myColor': 'red' }}` now sets `--myColor` instead of `--my-color`. Custom property names are case-sensitive, so `var(--myColor)` found nothing before.

  ### @geajs/core (patch)
  - **Custom properties keep their spelling**: dynamic style objects and `h()` no longer kebab-case keys that start with `--`, so `'--myColor'` sets `--myColor`.
  - **`h()` skips empty style values**: `null`, `undefined` and `false` entries in a `style` object are left out, like in compiled components, so `var(--gap, 8px)` falls back to `8px` when `--gap` is unset. A style object with nothing left renders no `style` attribute.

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

- [#99](https://github.com/dashersw/gea/pull/99) [`16d818c`](https://github.com/dashersw/gea/commit/16d818ca1ab1e408f812888dcbe286f83d830e23) Thanks [@puskuruk](https://github.com/puskuruk)! - ### @geajs/vite-plugin (patch)
  - **Component edits no longer vanish when nothing can be hot-patched**: the injected `import.meta.hot.accept` callback discarded `handleComponentUpdate`'s return value, which is `false` when a class has no live registered instances (a static component, or one not currently mounted). Vite counted the module as handled, so the edit produced neither a patch nor a reload. The callback now invalidates when no class was patched, handing the update to the module's importers and degrading to a full reload.

- [`068e52d`](https://github.com/dashersw/gea/commit/068e52d8596d585014b60560427144eee1f29892) Thanks [@dashersw](https://github.com/dashersw)! - Preserve native runtime contracts and per-module tree shaking while fixing scoped prop writes, keyed-list updates, stable renderer identities, and mounted Zag initialization. Ship the core TypeScript source so native consumers can compile typed runtime modules from the published package.

## 1.4.1

### Patch Changes

- [`4f08be8`](https://github.com/dashersw/gea/commit/4f08be8e763f34ca173f49fed13c81e22b46e3c3) Thanks [@dashersw](https://github.com/dashersw)! - Fix embedded/IR codegen: keyed-list observers re-resolve payload-less store notifies on the native backend while web keeps the existing `_value` path, and store IR keeps module-local helper functions alive through treeshaking.

## 1.4.0

### Minor Changes

- [`e449bf2`](https://github.com/dashersw/gea/commit/e449bf295b1fd6f0bddc00ac7ed1e7065159fa00) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (minor)
  - **ReactiveComponent (component-as-store) producer support**: a class extending `ReactiveComponent` is routed to a lean base-less compiled class (its `template()` lives only in the IR), and the module IR now carries `GeaIrComponent.reactiveState` (fields/methods/getters/constants extracted via the store IR builders) so embedded backends can compile the component as its own fully-typed reactive store.

### Patch Changes

- [`1a2a958`](https://github.com/dashersw/gea/commit/1a2a9582d87967a8262440131bba3cbb78ff43e8) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Closure-codegen nested-conditional alternates**: A chain of `if (cond) return <JSX>` guards lowered by `foldEarlyReturnGuards` into nested ternaries previously dropped every inner alternate at the IR and JS-emit layers — the IR walker only recognized JSX shapes, and `buildBranchFn` fell through to an empty-comment placeholder for any non-JSX branch. Component templates that branched on multiple states then rendered only the outermost arm.
    - `closure-codegen/ir.ts`: extend `jsxNodeToTemplateIr` to recognize `ConditionalExpression` / `&&` `LogicalExpression` arms with JSX-or-nullish operands, wrap them in a JSXFragment, and walk into a real sub-template instead of returning `null`.
    - `closure-codegen/emit/emit-conditional.ts`: extend `buildBranchFn` with the same recognition — when a branch expression is a nestable conditional, lift it into a JSXFragment and route through `compileJsxToBlock` so the inner ternary becomes its own template + clone block (and recurses into `buildBranchFn` again for further nesting).

- [`2cb7686`](https://github.com/dashersw/gea/commit/2cb76864373a00f4866d7c14a68c1ff7615edfac) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/core (patch)
  - **`untrack`**: Return explicitly after the tracking scope so TypeScript control flow and callers see a consistent `T` result.

  ### @geajs/vite-plugin (patch)
  - **Closure-codegen IR**: Thread emit-time bindings through `templateSpecToIr` and substitute them in slot expressions, keyed-list payload serialization, and embedded JSX so lowered IR matches renamed closure identifiers.
  - **Store IR**: Add `object` shape for object-literal expressions in `GeaIrStoreExpr`.

- [`a687d50`](https://github.com/dashersw/gea/commit/a687d50fe02b950885be4837dec1576803cdfa99) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Multi-store modules**: `transformCompiledStoreModule` now handles every `extends Store` class in a module (`findStoreClasses` + `irs[]` result) instead of bailing when more than one is declared; the plugin records IR for each store and lets mixed modules (stores + components + `mount()` in one file) continue through the root-mount and component transforms.
  - **Literal-union param value types**: store-method params annotated with an inline literal union (`mode: 'hours' | 'days'`) or a same-module literal-union alias now carry their primitive `valueType` in the IR, so typed backends keep direct calls instead of falling back to dynamic dispatch.

- [`c260b89`](https://github.com/dashersw/gea/commit/c260b89ec5dc021826bd5f5d1bcb421dcc09c330) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Typed per-property style bindings**: a `style={{ ... }}` binding whose object literal has only static keys (e.g. a moving sprite's `{ left, top, backgroundColor }`) now compiles to one `reactiveStyleProp` call per property instead of the generic `reactiveStyle`. This removes the per-update boxed `prev`/`next` record allocation and runtime kebab-casing, keys are kebab-cased at compile time, and tracking becomes per-property (only the property that actually changed re-applies). Dynamic/spread style objects keep using `reactiveStyle`.

  ### @geajs/core (patch)
  - **`reactiveStyleProp`**: new typed single-property style binding helper used by the above compiler path. Binds one CSS property to a reactive source with a string-equality guard, no record diffing.

- [`1cdf998`](https://github.com/dashersw/gea/commit/1cdf998de3364971d95078acd2a69d190c7fbf87) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Closure-codegen IR: keyed lists and object-expression slots**: keyed-list map callbacks now lower to IR that includes `itemParam`, `indexParam`, and a `rowTemplate` for the returned JSX. Slots whose expressions are object literals also emit `exprObjectFields` (per-field `name`, generated `expr`, and optional `exprPath`) so downstream consumers can read prop bindings without re-parsing source.

- [`7414e8f`](https://github.com/dashersw/gea/commit/7414e8f001b793e0160019621852329c89d31f33) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Store getters in the IR**: `storeGettersToIr` now emits `get`-accessors that return arrays into `GeaIrStore.getters[]`. Previously every getter was dropped — `storeFieldsToIr` only captured `ClassProperty` members and `storeMethodsToIr` skipped `kind: 'get'` — so a derived `get visible(): T[] { ... }` never reached downstream consumers. Each emitted getter carries `returnsArray`, `elementTypeName` (from the `T[]` / `Array<T>` return annotation), its `this.<field>` reactive dependencies, and a best-effort element shape (inferred from an object-literal `.map` callback or borrowed from a referenced array-of-objects field). Consumed by the geatsc embedded backend to back reactive `{this.getter.map(...)}` lists; inert for the web closure-codegen path.
    - `closure-codegen/ir.ts`: add the `GeaIrStoreGetter` type, `storeGettersToIr`, and element-shape inference helpers (`getterElementShape`, `getterBodyReturnsArray`, `collectThisFieldReads`, `arrayElementTypeNameFromTSType`).
    - `closure-codegen/transform/transform-store.ts`: thread `getters` into `buildStoreIr`.

## 1.3.1

### Patch Changes

- Run Vite dev through the same semantic compiler transforms as production builds, including Store class compilation, dotted observe-path rewriting, and static root mount inlining. Static root inlining now also registers watched source files so dev invalidation tracks the files it embeds.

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

## 1.2.2

### Patch Changes

- [`2cc74b4`](https://github.com/dashersw/gea/commit/2cc74b467a668e2f103aa79cc94f108658af2880) Thanks [@dashersw](https://github.com/dashersw)! - Fix HMR circular dependency TDZ errors and support multi-component files

  Non-component files that import from component modules now get `import.meta.hot.accept()` injected to prevent HMR updates from propagating into circular dependency chains and triggering TDZ errors. The HMR postprocess also now handles files exporting multiple component classes, patching `created()`/`dispose()` for each one.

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

- [`0f6a207`](https://github.com/dashersw/gea/commit/0f6a20702dc4281103f2195c1329bf718bdb0b72) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (minor)

  **Modular compiler architecture rewrite — 20,467 → 17,197 lines (16% reduction), all 410 tests pass.**

  #### New architecture
  - **Emitter registry** (`src/emit/`): Pluggable `PatchEmitter` interface for binding-type dispatch. Adding new binding types: create emitter + 1-line registration. No orchestrator changes needed.
  - **Reactivity split**: Monolithic `gen-reactivity.ts` (2,285 lines) → 5 focused modules: `reactivity.ts` (orchestrator), `reactivity-arrays.ts`, `reactivity-bindings.ts`, `reactivity-wiring.ts`, `reactivity-types.ts`.
  - **Shared JSX walker** (`analyze/jsx-walker.ts`): `walkJSX()`, `classifyAttribute()`, `isEventAttribute()` shared between analysis and codegen walkers.
  - **Shared template params** (`codegen/template-params.ts`): Deduplicated prop name/param analysis.

  #### Eliminated dead code and indirection
  - Deleted `ast-helpers.ts` barrel (62 lines of pure re-exports) — all 20 consumers updated to import directly
  - Merged `gen-observe.ts` (78-line wrapper) into `gen-observe-helpers.ts`
  - Deleted dead `postprocess/map-join.ts` and `postprocess/xss-imports.ts` (117 lines)
  - Merged `map-analyzer.ts` into `template-walker.ts`

  #### Code quality
  - Generic `deepMap`/`walk` helpers replace 7+ hand-rolled 150-300 line recursive visitors
  - All codegen converted to eszter tagged templates
  - Unified array create/patch loop via `buildRefCacheAndApply`
  - Compressed all codegen + analyze files (event helpers -30%, map helpers -28%, array subsystem -19%, analyze files -23%)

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

- [`20cf8a8`](https://github.com/dashersw/gea/commit/20cf8a870725327c5ca1d21a06657e86467c3fac) Thanks [@dashersw](https://github.com/dashersw)! - Fix three compiler bugs:
  - **Conditional observer early-return preventing list reconciliation**: `generateConditionalSlotObserveMethod` emitted `return` statements inside conditional patching blocks. When other observer actions (like `GEA_REFRESH_LIST`) were merged into the same method, the `return` would exit the entire method prematurely, preventing getter-backed lists from reconciling when a sibling conditional also changed. Replaced `return`-based guards with `if (!condPatched)` wrapping pattern.
  - **GEA_CLONE_TEMPLATE missing from auto-import list**: Added `GEA_CLONE_TEMPLATE` to `GEA_COMPILER_SYMBOL_IMPORTS` so compiled files that use clone templates get the symbol imported automatically.
  - **Browser compiler missing symbol imports**: The `compileForBrowser` entry point used by the website playground was not calling `ensureGeaCompilerSymbolImports`, causing `ReferenceError` for symbols like `GEA_ELEMENT` in the playground iframe.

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

- [`a23721b`](https://github.com/dashersw/gea/commit/a23721bd2dd943fa3b1418c781f094575d875ca1) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Unified array compiler**: Merged `gen-array.ts`, `gen-array-patch.ts`, `gen-array-render.ts`, and `gen-array-slot-sync.ts` into a single `array-compiler.ts` (1,833 lines). Eliminates 4 files and deduplicates shared helpers (`thisPrivate`, naming helpers). All 410 tests pass with identical generated output.

## 1.1.3

### Patch Changes

- [`ad460bb`](https://github.com/dashersw/gea/commit/ad460bbb29c2c72b9a134ce5d4b9a9dac6a986d6) Thanks [@dashersw](https://github.com/dashersw)! - Fix reactivity bugs preventing drag-and-drop across kanban columns
  - **Compiler**: prevent `GEA_SYNC_MAP` and `GEA_PATCH_COND` calls from being swallowed by subprop change guards in `__onPropChange`, so map lists re-sync even when only a nested array (e.g. `taskIds`) changes
  - **Runtime**: stop `GEA_SYNC_MAP` from bailing on empty map containers that share a parent with conditional slots
  - **Runtime**: restrict `__observeList` append fast-path to fire only when the change targets the observed array itself, not nested arrays

## 1.1.2

### Patch Changes

- [`d75459b`](https://github.com/dashersw/gea/commit/d75459b8bf2f94518b8a73bedeb1ccb4cb68489d) Thanks [@dashersw](https://github.com/dashersw)! - Fix event delegation for elements inside conditional branches: the compiler no longer generates duplicate handler selectors that overwrite root-element event handlers. Also fix nested conditional expressions (e.g. `store.x && <Component/>` inside a ternary branch) not being tracked reactively — they are now registered as separate conditional slots with independent observers.

## 1.1.0

### Minor Changes

- [`20fe43c`](https://github.com/dashersw/gea/commit/20fe43c8cf86af3b47b5fd0bea36b0fb22cc85c5) Thanks [@dashersw](https://github.com/dashersw)! - Migrate Component and UI internals from string keys to Symbol keys for cleaner separation of engine state and user data. Update docs, README package tables, and examples list. Remove unused imports in vite-plugin.

### Patch Changes

- [`9e4bf06`](https://github.com/dashersw/gea/commit/9e4bf060185a0e2b73b347da95139a4a961e9b19) Thanks [@dashersw](https://github.com/dashersw)! - Add event delegation support for CSS animation and transition events: `animationstart`, `animationend`, `animationiteration`, `transitionstart`, `transitionend`, `transitionrun`, and `transitioncancel`. These can now be used declaratively in JSX (e.g. `onAnimationEnd={() => ...}`) instead of requiring imperative `addEventListener` in lifecycle hooks.

- [`0e478e5`](https://github.com/dashersw/gea/commit/0e478e5f897fb52008e02d8cd09565d7c83dc3fe) Thanks [@dashersw](https://github.com/dashersw)! - Fix event delegation for mouseover, mouseout, mouseenter, mouseleave, contextmenu, pointer events, touch events, scroll, resize, keypress, and reset. These were missing from EVENT_TYPES so the compiler rendered them as plain HTML attributes instead of wiring event delegation. Also fix `toGeaEventType` to fully lowercase the `on`-prefix form (e.g. `onMouseOver` → `mouseover`) so it matches native DOM event names.

- [`13fe40f`](https://github.com/dashersw/gea/commit/13fe40f1b21542535db837e6f81126b9674eb155) Thanks [@dashersw](https://github.com/dashersw)! - Fix DOM ordering when `.map()` and conditional slots are siblings in JSX

  Previously, list items rendered by `.map()` were always inserted before the first conditional comment marker in the container. This broke JSX source order when a conditional preceded the map (e.g. `{cond && <Header />}` followed by `{items.map(...)}`), causing list items to appear above the header.

  The compiler now records `afterCondSlotIndex` — the index of the first conditional slot that follows the map in JSX source order — and passes it to the runtime. The runtime uses this to find the exact marker to insert before, preserving the intended order regardless of how many conditionals appear before or after the map.

- [`482eb6b`](https://github.com/dashersw/gea/commit/482eb6b87483d44977e56a03cd5f0e8240355f4a) Thanks [@dashersw](https://github.com/dashersw)! - Fix list reconciliation when stripping duplicate map output: walk to a keyed list ancestor so Card roots under keyed ProductCard rows strip correctly, while static compiled siblings (for example CommentCreate) remain. Improve DOM recovery of keyed rows from element hosts. Align store getter analysis, events, and SSR proxy serialization with the store naming refactor.

- [`227f7f9`](https://github.com/dashersw/gea/commit/227f7f925a6b275edd63901582aad0554079d828) Thanks [@dashersw](https://github.com/dashersw)! - Fix nested JSX ternaries in conditional slots (`a ? b : c ? d : e`): the outer falsy branch no longer collapses to only the inner consequent, so the DOM can show the correct branch when the outer test is false. Extract HTML templates from the raw conditional AST before the full-expression JSX transform (`extractHtmlTemplatesFromRawConditional`). Fix early-return template guard observers so the first store delivery is not skipped when the previous guard value was still `undefined`. Add regression tests (nested ternary codegen + auth-style repro with `pause()` after sign-in/out).

## 1.0.28

### Patch Changes

- [`564150d`](https://github.com/dashersw/gea/commit/564150d21e556b1cbe10f6059d9526722564d7e8) Thanks [@dashersw](https://github.com/dashersw)! - Fix duplicate `.map()` blocks in one component sharing a single `#__dc` template-cache field, which bound the second map to the wrong container and could clear sibling DOM (e.g. tab titles vs tab contents) on prop updates.

  Fix delegated map click handlers: `__getMapItemFromEvent` now resolves items using the same expression as the JSX `key` (e.g. template literals like `` `${tab.title}-button` ``) instead of defaulting to `.id`, so `onTabChange` receives the real item and `tab.index` is correct.

  Map row template init: use object dummies with `content: () => ''` (and non-primitive dummies when the row reads object fields or uses a composite key) so `render*Item("__dummy__")` never calls `tab.content` on a string.

  When a row’s text slot uses an **item method call** like `item.content()`, skip surgical `nodeValue` patches and rerender the row — patching would stringify component output as escaped HTML.

- [`564150d`](https://github.com/dashersw/gea/commit/564150d21e556b1cbe10f6059d9526722564d7e8) Thanks [@dashersw](https://github.com/dashersw)! - Treat Gea **functional** component modules (JSX + default-exported function) as component modules for HMR so relative imports are wrapped in `createHotComponentProxy`. Fixes stale tab content after child HMR when switching tabs (parent module does not re-run).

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

## 1.0.24

### Patch Changes

- [`fe1a433`](https://github.com/dashersw/gea/commit/fe1a4336462a4d99faee1bd6a561f96fb06c3c1f) Thanks [@dashersw](https://github.com/dashersw)! - Fix destructured `{children}` prop being double-escaped in template output. `isChildrenPropAccess` only recognized `props.children` and `this.props.children` but not the bare `children` identifier from `template({ children })`. The children HTML from the parent was wrapped with `__escapeHtml(String(children))`, rendering it as visible HTML text instead of parsed DOM.

## 1.0.23

### Patch Changes

- [`dc4ce46`](https://github.com/dashersw/gea/commit/dc4ce46ccb9ff5570fc7d676ed9174623ff7efa2) Thanks [@dashersw](https://github.com/dashersw)! - Fix store-only component array maps not observing store changes. When a component's only store access was a `.map()` rendering child components (e.g. `store.recordings.map(r => <SidebarItem .../>)`), the compiler failed to generate `createdHooks` with `__observeList`, so store updates never triggered re-renders. The guard that gates `createdHooks` generation now includes `observeListConfigs`, and `ensureStoreGroup` runs before `storeConfigs` is built.

## 1.0.22

### Patch Changes

- [`570180a`](https://github.com/dashersw/gea/commit/570180a8e6a41ec148ca95437282081b9f201879) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Fix `.map((item, index) => ...)` prop reactivity**: Props used inside map item templates (e.g. `activeTabIndex` in a class binding like `index === activeTabIndex`) are now correctly tracked as dependencies. Previously, only props referenced in the array source expression were tracked, so `__onPropChange` never called `__geaSyncMap` when those item-template props changed.

  ### @geajs/core (patch)
  - **Fix event handlers on initial template-rendered map items**: In `__geaSyncItems`, the "same keys" fast-path now copies `__geaItem` and `__geaKey` from the freshly-created element onto the existing DOM element. This ensures delegated event handlers can resolve the item (and its index) even for buttons that were rendered as HTML strings on first render and never went through `create__*Item`.

## 1.0.21

### Patch Changes

- [`12b7f3a`](https://github.com/dashersw/gea/commit/12b7f3af4c35867a08f5d971d94191ae8174e638) Thanks [@dashersw](https://github.com/dashersw)! - Add setAttribute equality guards to map-item patch methods (patch\_\_\*Item) in generate-array-patch.ts and generate-array.ts, matching the observer method guards added in v1.0.20

## 1.0.20

### Patch Changes

- [`b344816`](https://github.com/dashersw/gea/commit/b34481655167be8a14f55e977045f323606d666d) Thanks [@dashersw](https://github.com/dashersw)! - Rebuild dist with setAttribute/style.cssText/innerHTML equality guards that were missing from 1.0.19 due to stale build output; add prepublishOnly script to prevent future stale publishes

## 1.0.19

### Patch Changes

- [`471c0c0`](https://github.com/dashersw/gea/commit/471c0c0f92a211af633a6038170c522cba6c23a2) Thanks [@dashersw](https://github.com/dashersw)! - Add equality guards for setAttribute, style.cssText, and innerHTML in compiled observer methods to skip redundant DOM writes when the value has not changed

## 1.0.18

### Patch Changes

- [`e26895e`](https://github.com/dashersw/gea/commit/e26895ed528481dc3184296b5802fa24be5af1ac) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Fix ref binding causing infinite re-render loop**: The compiler incorrectly treated `ref={this.myTextarea}` as a reactive template binding, generating both a clone patch entry (setting `ref` as an HTML attribute) and a reactive observer on the ref target property. When `__setupRefs()` assigned the DOM element to `this.myTextarea`, the observer fired `__geaRequestRender()`, which cloned new DOM, called `__setupRefs()` again with a different element, triggering another change — creating an infinite re-render loop. Fixed by: (1) skipping `ref` in `collectClonePatchEntries` so it's not patched as an HTML attribute, (2) skipping `ref` in `analyzeAttributes` so it doesn't create a `propBinding`, and (3) skipping expressions inside `ref={...}` attributes in `collectAllStateAccesses` so the ref target property doesn't get a reactive observer.
  - **Fix on-prefixed event names in clone patches**: Event attributes using the `on*` prefix (e.g. `onclick`, `oninput`) were not recognized as events in `collectClonePatchEntries`, causing them to be incorrectly set as HTML attributes in the clone template. Fixed by also checking the normalized form against `EVENT_NAMES`.

## 1.0.17

### Patch Changes

- [`cd79b17`](https://github.com/dashersw/gea/commit/cd79b17277b9baf674d36c53542f7229e54bdf6e) Thanks [@dashersw](https://github.com/dashersw)! - Fix map event handler index resolution to use data identity instead of DOM sibling position
  - Resolve the map index variable via `rawArray.indexOf(__el.__geaItem)` instead of `Array.prototype.indexOf.call(__el.parentNode.children, __el)`, which is fragile when non-item siblings or text nodes are present.
  - Add a fast path that skips the `__getMapItemFromEvent` helper when only the index (not the item) is referenced in the handler body.
  - Extract shared `buildArrayItemsExpr` and `buildGeaItemDomWalk` helpers to eliminate near-duplicate code across `ensureMapItemHelper` and `buildMapEventBody`.
  - Apply consistent optional member access for local-state array paths, matching the existing safety pattern in the item-lookup helper.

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

- [`32405ba`](https://github.com/dashersw/gea/commit/32405ba8f77e8c376555ed4b32857230041655d0) Thanks [@dashersw](https://github.com/dashersw)! - Fix bare text expressions with empty initial values not updating when the browser omits the text node. Create and insert the text node on demand in both \_\_onPropChange and store observer codegen.

- [`6db0c58`](https://github.com/dashersw/gea/commit/6db0c58aba0732e50ace4a7d65e980280d98cf4b) Thanks [@dashersw](https://github.com/dashersw)! - Support multiple component classes in the same file. Same-file components are now recognized as valid JSX tags without requiring a separate import. Fixes [#25](https://github.com/dashersw/gea/issues/25).

- [`53d04f6`](https://github.com/dashersw/gea/commit/53d04f601fb2f4e1de0b2d5462d32cf7c2521aaf) Thanks [@dashersw](https://github.com/dashersw)! - Generate `__geaKey`-based keyed list reconciliation. Support user-provided `id` on list containers. Improve observer codegen for derived maps, dynamic keys, and conditional slots. Skip redundant className writes and use `firstChild.nodeValue` for faster text patching.

## 1.0.14

### Patch Changes

- [`fa5766b`](https://github.com/dashersw/gea/commit/fa5766bcc54c8ab4a0cfd029dd7d13c3ce033114) Thanks [@dashersw](https://github.com/dashersw)! - Improve Vite plugin codegen and component runtime: lazy element caching with reset on rerender, className fast paths, clone generation, and tighter reactivity and event handling. Updates playground compiler bundle.

## 1.0.13

### Patch Changes

- [`dd2e8f3`](https://github.com/dashersw/gea/commit/dd2e8f355811e75aa019e9b8e841094310050162) Thanks [@dashersw](https://github.com/dashersw)! - Fix gea-env.d.ts injection to only target the active project's tsconfig, preventing unrelated workspace tsconfigs from being modified during builds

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

## 1.0.7

### Patch Changes

- [`d9400f9`](https://github.com/dashersw/gea/commit/d9400f9ae31ce24ca767fc5ab671aabab59a925a) Thanks [@dashersw](https://github.com/dashersw)! - Improve keyed list update performance by patching same-key replacements in place and reducing store overhead for repeated array item property writes.

## 1.0.6

### Patch Changes

- [`e523db8`](https://github.com/dashersw/gea/commit/e523db8dd8d08890213cbb5313012a3642684a71) Thanks [@dashersw](https://github.com/dashersw)! - Fix conditional-slot list rendering so compiler-managed empty states and runtime list patches stay in sync. This prevents duplicate rows, preserves empty placeholders, and restores initial list mounts for mapped views like the mobile gesture log and ecommerce cart drawer.

- [`7a34baa`](https://github.com/dashersw/gea/commit/7a34baa67f08ab0b2bc7332d4f1d8fa4ff551ec7) Thanks [@dashersw](https://github.com/dashersw)! - Fix duplicate list rows when `.map()` output lives under conditional slots (e.g. email-client folder switching): rewrite maps inside conditional-slot HTML, emit an empty string instead of `_items.join('')` in those branches so `__geaPatchCond` does not stack on `__observeList`, register map-sync observers for every resolved getter dependency path, and tighten `__reorderChildren` so empty→non-empty transitions and zero-count placeholders resync the live DOM correctly. Adds a JSDOM regression that mounts the real `examples/email-client` app.

- [`d90f6fb`](https://github.com/dashersw/gea/commit/d90f6fb86023c77ee3068584e5104c1549d01c5e) Thanks [@dashersw](https://github.com/dashersw)! - Stop merging sibling text expressions into a single `textTemplate` prop binding when any sibling can render JSX (for example `cond && (<>…<span>…</>)`). That path assigned `textContent` on the whole element and escaped markup or broke conditional-slot DOM after updates. Skip merged-template and related array-text paths in that situation, and treat the heading like a mixed text run so non-JSX segments patch the correct text node. Adds a jsdom regression test for multipart list titles.

- [`4edb00f`](https://github.com/dashersw/gea/commit/4edb00fdd197986becfba1bad021b56ce8cc56ff) Thanks [@dashersw](https://github.com/dashersw)! - Fix multiple runtime TypeErrors across examples: unify `__rerender` into `__geaRequestRender` for a single full-DOM-replacement code path, generate nested dummy objects in the compiler's array template initializer so sub-property access like `product.name[0]` no longer crashes, guard `Input`'s `onInput` prop with optional chaining, and add a truthiness-only check to early-return observers to preserve DOM stability.

- [`e84edb4`](https://github.com/dashersw/gea/commit/e84edb4cd7ad962d0c9cb4cbd54c168e0f451aea) Thanks [@dashersw](https://github.com/dashersw)! - Fix compiler merging of `createdHooks` — generated store setup is now prepended into user-defined `createdHooks` instead of emitting a duplicate method that silently overwrote user code. Generate null-safe `__onPropChange` handlers by substituting `this.props.<name>` with the incoming `value` parameter, adding optional chaining from early-return binding roots, and tracking `earlyReturnBarrierIndex` so setup statements after a guard don't execute before it. Remove the runtime try-catch around `__onPropChange` dispatch since the compiler now produces safe code paths.

- [`2235805`](https://github.com/dashersw/gea/commit/223580563f2137d140f86ef94ecf05f1fdec91b6) Thanks [@dashersw](https://github.com/dashersw)! - Add regression tests for `__reorderChildren` with static siblings before keyed list items, for `expressionAccessesValueProperties` / conditional `__onPropChange` nullish guards, and for clearing child text when a primitive prop becomes null (`value || ''`).

## 1.0.5

### Patch Changes

- [`d83acbc`](https://github.com/dashersw/gea/commit/d83acbc88f677ed6f15793e5ca4b595b11231816) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Style expression deduplication**: Inline style objects (`style={{ backgroundColor: color }}`) no longer triplicate the `Object.entries().map().join()` expression in the template output. Since object literals are always truthy, the `== null || === false` guard is eliminated entirely, reducing compiled code size.
  - **Dead code elimination in conditional callbacks**: Fix `pruneDeadParamDestructuring` to skip binding targets (LHS) of variable declarators when collecting referenced identifiers. Previously, destructuring patterns in sibling statements (e.g. `const { selected } = this.props`) were counted as "references", preventing dead code removal. Functional components with multiple conditionals no longer emit unused prop destructuring in truthy render callbacks.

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

- [`2235fcf`](https://github.com/dashersw/gea/commit/2235fcf82c5b34137aae07930c809bda4b9c5b06) Thanks [@dashersw](https://github.com/dashersw)! - ### @geajs/vite-plugin (patch)
  - **Add missing VariableDeclarator visitor to browser compiler**: The browser compiler now correctly recognizes `const store = new CounterStore()` patterns and registers them in `storeImports`, matching the behavior of the Vite plugin compiler
  - **Remove dead componentImportSet code**: Removed unused `componentImportSet` variable and its population that was never consumed in the browser compiler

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
