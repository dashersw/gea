declare const __GEA_PAGE__: unknown

/**
 * True in `gea-runtime.js`, the file a page loads with no build, and false
 * everywhere else: the build of that file names `__GEA_PAGE__`, see
 * `tsdown.config.ts`.
 *
 * That file has every part of the runtime, and the `Store` class and the
 * components made from it are the only stores of such a page. So what only a
 * store that the compiler wrote out needs, and what a build does where it
 * left a part out, is not in it: a minifier drops what stands behind this.
 */
export const PAGE = typeof __GEA_PAGE__ !== 'undefined'

// `__GEA_LIST_STORES__` is a second name of that kind. A list store is a
// store module that the compiler writes out so that the store keeps its one
// array itself. What only the rest of the runtime does for such a store
// stands behind
//
//   !PAGE && (typeof __GEA_LIST_STORES__ === 'undefined' || !!__GEA_LIST_STORES__)
//
// The compiler puts 0 or 1 in place of the name when it has seen every
// module of a build, and a minifier drops what stands behind a 0. That is
// after the modules are bundled, so the test is written out in each place:
// a constant that holds it would not be followed. Where nothing puts an
// answer in, a page can have such a store.
//
// The parts of the runtime a build carries only where the page can need them
// (see `links`) have a name each as well. Where the runtime asks a part
// something, the question stands behind the name of the part, and a build
// without the part does not carry the question:
//
//   __GEA_OBSERVE__       `watch`: handlers an application passed to `observe`
//   __GEA_HELD__          `held-objects`: a Map, a Set or a Date in a store
//   __GEA_CLOSED__        `closed`: an object that is frozen or sealed
//   __GEA_SILENT__        `silent`: `store.silent(fn)`
//   __GEA_METHODS__       `array-methods`
//   __GEA_STORE_CLASS__   the `Store` class and what extends it
//   __GEA_ARRAY_STORES__  a store that tells of an array assigned to its own field
//   __GEA_FIELD_ROWS__    a list of elements over a field of a store: `field-rows`
//   __GEA_AFTER_RENDER__  a component with an `onAfterRender()` of its own: `after-render`
//   __GEA_SSR__           a server that renders pages: `ssr`
//   __GEA_SLOTS__         more of the store runtime than list stores: `slots`
//   __GEA_TOLD__          that, or more than one list store
//   __GEA_WRITES__        a reader that is called at the write itself, with what was written: see `slots`
//   __GEA_LATE__          a reader that runs once every other has: the hook of a list, `listSync`
//   __GEA_ARRAY_CHANGES__ a module names a method that changes an array: see `array-methods`
//
// The compiler answers by what is left of the runtime in the build: see
// `BUILD_FLAGS` in the plugin.
