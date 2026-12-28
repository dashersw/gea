// What the runtime asks the build: see `page` in the runtime. Each name
// stands where the runtime does something that only a part of it needs, and
// the answer is whether the build carries that part: whether what is left of
// the modules of the build, in any of its chunks, has what `carried` finds.
//
// The runtime's own files are minified when the package is published, and a
// build can lower their syntax, so a part is found by what both leave as it
// is: the name of a property that is assigned, a text, a regular expression.
// What an application wrote can match as well, and then the question stays
// in the build, which is what every build had before.
export const BUILD_FLAGS: [name: string, carried: RegExp][] = [
  // `watch`, the handlers an application passed to `observe`.
  ['__GEA_OBSERVE__', /\.waits\s*=[^=]/],
  // `held-objects`.
  ['__GEA_HELD__', /\.reports\s*=[^=]/],
  // `closed`.
  ['__GEA_CLOSED__', /\.given\s*=[^=]/],
  // `silent`.
  ['__GEA_SILENT__', /\.hushed\s*=[^=]/],
  // `array-methods`: what runs a method that changes an array.
  ['__GEA_METHODS__', /\(sort\|reverse\)\$/],
  // The `Store` class, and a store that tells of an array assigned to its own field.
  ['__GEA_STORE_CLASS__', /\bsuper\(2\)/],
  ['__GEA_ARRAY_STORES__', /\bsuper\(3\)/],
  // `field-rows`.
  ['__GEA_FIELD_ROWS__', /\.born\s*=[^=]/],
  // `rowClickHandler`, and the attribute the compiler writes for it.
  ['__GEA_ROW_CLICKS__', /data-gea-click/],
  // `after-render`: a component has an `onAfterRender` of its own. A method
  // or a function of that name that is not the empty hook of a base class,
  // an assignment to the name, a key of that name, or the name as a string.
  // A call (`x.onAfterRender()`) and a comparison of two hooks are neither.
  [
    '__GEA_AFTER_RENDER__',
    /(?<![.\w$])onAfterRender\s*\((?!\s*\)\s*\{\s*\})|\bonAfterRender\s*(?:=(?!=)|:)|['"]onAfterRender['"]/,
  ],
  // `ssr`: the traps of a server that renders pages.
  ['__GEA_SSR__', /\.rootTraps\s*=[^=]/],
  // `slots`: the page has more of the store runtime than list stores.
  ['__GEA_SLOTS__', /\.wrote\s*=[^=]/],
  // Someone hears what a list store writes: the rest of the store runtime,
  // or another list store. Answered below, by how many list stores there are.
  ['__GEA_TOLD__', /\.wrote\s*=[^=]/],
  // A reader that is called at the write itself, with what was written: a
  // method, a key or an assignment named `now`. `silent` asks what was
  // written as well, and so does a list store: answered below.
  ['__GEA_WRITES__', /(?<![.\w$])now\s*\(|\bnow\s*:|\.now\s*=(?!=)|['"]now['"]|\.hushed\s*=[^=]/],
  // A reader that runs once every other has: `listSync` calls the hook of a
  // component that has an `onItemSync`, and nothing else queues one so.
  ['__GEA_LATE__', /\bonItemSync\b/],
  // A method that changes an array is named somewhere. What is left of the
  // build cannot tell: the runtime calls such methods on its own arrays.
  // Answered by what the modules of the build named as they were read: see `runtime-parts`.
  ['__GEA_ARRAY_CHANGES__', /(?!)/],
]
// What each list store the compiler writes out has once: see `__reorder` in `transform-store`.
export const LIST_STORE = /type:\s*["'`]reorder["'`]/g
