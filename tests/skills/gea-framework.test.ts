import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe } from 'node:test'
import { unit } from 'skillunit/node-test'
import {
  Component,
  Link,
  Outlet,
  Router,
  RouterView,
  Store,
  createRouter,
  matchRoute,
  router,
} from '../../packages/gea/src/index'
import { handleRequest } from '../../packages/gea-ssr/src/index'
import { hydrate } from '../../packages/gea-ssr/src/client'
import { geaSSR } from '../../packages/gea-ssr/src/vite'
import { EVENT_NAMES, toGeaEventType } from '../../packages/vite-plugin-gea/src/utils/events'
import {
  REPO_ROOT,
  compileJsx,
  readInterfacePropertyNames,
  readInterfaceSnippet,
  readNumericConst,
  readValueExports,
} from './helpers'

const SKILL = '.cursor/skills/gea-framework/SKILL.md'
const REF = '.cursor/skills/gea-framework/reference.md'
const MIGRATION_SKILL = '.cursor/skills/react-to-gea-migration/SKILL.md'

interface PackageManifest {
  name: string
  version: string
  private?: boolean
  exports?: Record<string, unknown>
  peerDependencies?: Record<string, string>
}

function readWorkspacePkg(dirName: string): PackageManifest {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'packages', dirName, 'package.json'), 'utf8')) as PackageManifest
}

describe('gea-framework skill & reference sync', () => {
  // --- Executable #region examples synced directly into reference.md ---

  unit('store-observe-example', { target: `${REF}#observepath-handler` }, (u) => {
    class CounterStore extends Store {
      todos: string[] = []
      user = { profile: { name: 'Ada' } }
    }
    const events: string[] = []
    const console = {
      log: (...args: unknown[]) => events.push(String(args[0])),
    }

    /* eslint-disable @typescript-eslint/no-unused-vars */
    // #region skill:store-observe-example
    const store = new CounterStore()

    // Observe all changes to state
    const removeObserver = store.observe([], (value, changes) => {
      console.log('State changed:', changes)
    })

    // Observe a specific path
    store.observe('todos', (value, changes) => {
      console.log('Todos array changed:', value)
    })

    // Observe a nested path
    store.observe('user.profile.name', (value, changes) => {
      console.log('User name changed to:', value)
    })

    // Remove the observer
    removeObserver()
    // #endregion
    /* eslint-enable @typescript-eslint/no-unused-vars */

    store.todos.push('ship')
    store.user.profile.name = 'Grace'
    store.flushSync()
    assert.deepEqual(events, ['Todos array changed:', 'User name changed to:'])
    u.syncRegion({ lang: 'ts' })
  })

  unit('store-silent-example', { target: `${REF}#silentfn` }, (u) => {
    class ListStore extends Store {
      items = ['a', 'b', 'c']
    }
    const store = new ListStore()
    const fromIndex = 0
    const toIndex = 2
    const draggedItem = 'a'
    let notified = 0
    store.observe('items', () => {
      notified++
    })

    // #region skill:store-silent-example
    store.silent(() => {
      store.items.splice(fromIndex, 1)
      store.items.splice(toIndex, 0, draggedItem)
    })
    // #endregion

    store.flushSync()
    assert.equal(notified, 0)
    assert.deepEqual([...store.items], ['b', 'c', 'a'])
    u.syncRegion({ lang: 'ts' })
  })

  unit('store-flush-sync-example', { target: `${REF}#flushsync` }, (u) => {
    class CounterStore extends Store {
      count = 0
    }
    const store = new CounterStore()
    let observed = 0
    store.observe('count', (val) => {
      observed = val
    })

    // #region skill:store-flush-sync-example
    store.count++
    store.flushSync()
    // #endregion

    assert.equal(observed, 1)
    u.syncRegion({ lang: 'ts' })
  })

  // --- StoreChange & intercepted array methods verified against live Store ---

  unit('store-change-fields', { target: `${REF}#storechange` }, (u) => {
    const actualFields = new Set(readInterfacePropertyNames('packages/gea/src/store.ts', 'Change'))
    const [block] = u.section.codeBlocks('ts')
    assert.ok(block, 'expected StoreChange TypeScript code block under #storechange')
    const documentedFields = [...block.code.matchAll(/^\s+([a-zA-Z_$][\w$]*)\??:/gm)].map((m) => m[1]!)
    assert.ok(documentedFields.length >= 8)
    for (const field of documentedFields) {
      assert.ok(actualFields.has(field), `documented StoreChange field \`${field}\` does not exist on Change`)
    }
  })

  unit('store-intercepted-array-methods', { target: `${REF}#intercepted-array-methods` }, (u) => {
    class ArrayStore extends Store {
      items = [1, 2, 3]
    }
    const observeType = (mutate: (s: ArrayStore) => void): string => {
      const s = new ArrayStore()
      let types: string[] = []
      s.observe('items', (_v, changes) => {
        types = changes.map((c) => c.type ?? 'update')
      })
      mutate(s)
      s.flushSync()
      assert.equal(types.length, 1)
      return types[0]!
    }

    const pushType = observeType((s) => s.items.push(4))
    const popType = observeType((s) => s.items.pop())
    const shiftType = observeType((s) => s.items.shift())
    const unshiftType = observeType((s) => s.items.unshift(0))
    const spliceDeleteType = observeType((s) => s.items.splice(1, 1))
    const spliceInsertType = observeType((s) => s.items.splice(1, 0, 9))
    const sortType = observeType((s) => s.items.sort((a, b) => b - a))
    const reverseType = observeType((s) => s.items.reverse())

    u.syncTable({
      keyColumn: 'Method',
      column: 'Change type',
      values: {
        'push(...items)': `\`${pushType}\``,
        'pop()': `\`${popType}\``,
        'shift()': `\`${shiftType}\``,
        'unshift(...items)': `\`${unshiftType}\``,
        'splice(start, deleteCount, ...items)': `\`${spliceDeleteType}\` when deleting, otherwise \`${spliceInsertType}\``,
        'sort(compareFn?)': `\`${sortType}\``,
        'reverse()': `\`${reverseType}\``,
      },
    })
  })

  // --- Router & matchRoute synced across both SKILL.md and reference.md ---

  unit('match-route-skill-example', { target: `${SKILL}#matchroute-utility` }, (u) => {
    const result = matchRoute('/users/:id', '/users/42')
    assert.ok(result, 'matchRoute should match /users/42')
    assert.equal(matchRoute('/users/:id', '/other'), null)

    const formatObj = (obj: Record<string, unknown>): string =>
      `{ ${Object.entries(obj)
        .map(
          ([k, v]) =>
            `${k}: ${typeof v === 'object' && v !== null ? formatObj(v as Record<string, unknown>) : `'${String(v)}'`}`,
        )
        .join(', ')} }`
    u.syncCodeBlock(
      'ts',
      `import { matchRoute } from '@geajs/core'\n\nconst result = matchRoute('/users/:id', '/users/42')\n// ${formatObj(result as unknown as Record<string, unknown>)}`,
    )
  })

  unit('match-route-reference-and-patterns', { target: `${REF}#matchroutepattern-path` }, (u) => {
    const matchInterface = readInterfaceSnippet('packages/gea/src/router/match.ts', 'MatchResult')
    u.syncCodeBlock('ts', matchInterface)

    const formatParams = (params: Record<string, string>) => {
      const pairs = Object.entries(params).map(([k, v]) => `${/^[a-zA-Z_$][\w$]*$/.test(k) ? k : `'${k}'`}: '${v}'`)
      return pairs.length ? `\`{ ${pairs.join(', ')} }\`` : '`{}`'
    }

    const cases: Array<[string, string]> = [
      ['/', '/'],
      ['/about', '/about'],
      ['/users/:id', '/users/42'],
      ['/users/:userId/posts/:postId', '/users/7/posts/99'],
      ['/files/*', '/files/docs/readme.md'],
      ['/repo/:owner/*', '/repo/dashersw/src/index.ts'],
    ]
    const values: Record<string, string> = {}
    for (const [pattern, path] of cases) {
      const matched = matchRoute(pattern, path)
      assert.ok(matched, `expected ${pattern} to match ${path}`)
      values[pattern] = formatParams(matched.params)
    }

    u.syncTable({ index: 1, keyColumn: 'Pattern', column: 'Params', values })
  })

  unit('router-exports-and-methods', { target: `${REF}#router-methods` }, (u) => {
    for (const [name, value] of Object.entries({ Component, Router, router, createRouter, Link, Outlet, RouterView })) {
      assert.ok(value, `@geajs/core should export ${name}`)
    }
    const protoMethods = new Set(Object.getOwnPropertyNames(Router.prototype))
    const documented = u.section.table('Method').map((sig) => sig.replace(/\(.*$/, ''))
    assert.ok(documented.length >= 9, 'expected Router methods table in reference.md')
    for (const method of documented) {
      assert.ok(protoMethods.has(method), `documented Router method \`${method}\` is missing from Router.prototype`)
    }
  })

  // --- Compiler events & unsupported JSX errors (synced across SKILL.md & reference.md) ---

  unit('jsx-event-names-and-camelcase-gestures', { target: `${SKILL}#jsx-rules` }, (u) => {
    assert.equal(toGeaEventType('onClick'), 'click')
    assert.ok(EVENT_NAMES.has('click'))
    assert.ok(EVENT_NAMES.has('change'))

    const camelCaseEvents = [...EVENT_NAMES].filter((name) => /[A-Z]/.test(name))
    assert.ok(camelCaseEvents.length > 0)
    const sectionCodes = new Set(u.section.codes())
    for (const name of camelCaseEvents) {
      const reactAlias = `on${name[0]!.toUpperCase()}${name.slice(1)}`
      assert.equal(EVENT_NAMES.has(toGeaEventType(reactAlias)), false)
      assert.ok(sectionCodes.has(name), `camelCase event \`${name}\` missing from #jsx-rules`)
    }

    // Verify every event listed in the supported-events and @geajs/mobile lines exists in EVENT_NAMES.
    const eventLines = u.section.text
      .split('\n')
      .filter((line) => line.startsWith('Supported event attributes') || line.startsWith('With `@geajs/mobile`'))
    assert.equal(eventLines.length, 2)
    const cited = [...eventLines.join('\n').matchAll(/`([a-z][a-zA-Z]+)`/g)].map((m) => m[1]!)
    assert.ok(cited.length >= 25)
    for (const ev of cited) {
      assert.ok(EVENT_NAMES.has(ev), `documented event \`${ev}\` is not in EVENT_NAMES`)
    }
  })

  const COMPILER_ERROR_CASES = [
    {
      pattern: '`@dec template() { ... }`',
      error: 'Decorators on `template()` are not supported',
      fix: 'Decorate another method instead',
      sources: [
        `import { Component } from '@geajs/core'\nexport default class A extends Component { @dec template() { return <div /> } }`,
      ],
      expectedError: /Decorators on `template\(\)` are not supported/,
    },
    {
      pattern: '`<ns:Tag />`',
      error: 'Namespaced JSX tags are not supported',
      fix: 'Use the tag without the namespace',
      sources: [
        `import { Component } from '@geajs/core'\nexport default class A extends Component { template() { return <ns:Tag /> } }`,
      ],
      expectedError: /Namespaced JSX tags.*are not supported/,
    },
    {
      pattern: '`<Obj.Comp />`',
      error: 'Member-expression JSX tags are not supported',
      fix: 'Import or bind the component to a plain identifier (`<Comp />`)',
      sources: [
        `import { Component } from '@geajs/core'\nexport default class A extends Component { template() { return <Obj.Comp /> } }`,
      ],
      expectedError: /Member-expression JSX tags.*are not supported/,
    },
    {
      pattern: '`let x = 0; x++` directly before `return` in `template()` or a function component',
      error: 'Reassigning top-level locals inside `template()` or a function component is not supported',
      fix: 'Store mutable state on a class field (`this.x`) or in a `Store`',
      sources: [
        `import { Component } from '@geajs/core'\nexport default class A extends Component { template() { let x = 0; x++; return <div>{x}</div> } }`,
        `export default function A() { let x = 0; x++; return <div>{x}</div> }`,
      ],
      expectedError: /reassigns `x`/,
    },
    {
      pattern: '`function Foo([a])`',
      error: 'Non-identifier/object props parameter in function component',
      fix: 'Name the parameter (`props`) or destructure an object (`{ label }`)',
      sources: [`export default function Foo([a]) { return <div>{a}</div> }`],
      expectedError: /unsupported props parameter/,
    },
  ]

  unit('compiler-errors-skill-table', { target: `${SKILL}#compiler-errors-unsupported-patterns` }, async (u) => {
    for (const item of COMPILER_ERROR_CASES) {
      for (const src of item.sources) {
        await assert.rejects(() => compileJsx(src), item.expectedError)
      }
    }
    u.syncTable({
      headers: ['Pattern', 'Error', 'Fix'],
      rows: COMPILER_ERROR_CASES.map((c) => [c.pattern, c.error, c.fix]),
    })

    // Guard #198: verify compiled output still drops `<Child {...props} />` (passes `{}` to mount).
    const spreadOut = await compileJsx(
      `import { Component } from '@geajs/core'\nimport Child from './Child'\nexport default class A extends Component { template(props) { return <Child {...props} /> } }`,
    )
    assert.match(spreadOut, /mount\(Child,\s*[^,]+,\s*\{\}/)
    assert.ok(u.section.text.includes('#198'))
  })

  unit('compiler-errors-reference-table', { target: `${REF}#compiler-errors-unsupported-jsx-patterns` }, (u) => {
    u.syncTable({
      headers: ['Pattern', 'Error', 'Fix'],
      rows: COMPILER_ERROR_CASES.map((c) => [c.pattern, c.error, c.fix]),
    })
    assert.ok(u.section.text.includes('#198'))
  })

  // --- Drag & Drop, Mobile, SSR, cross-skill paths, and Package metadata ---

  unit('drag-and-drop-result-interface', { target: `${REF}#dragresult` }, (u) => {
    u.syncCodeBlock('ts', readInterfaceSnippet('packages/gea-ui/src/components/dnd-manager.ts', 'DragResult'))
  })

  unit('drag-and-drop-threshold', { target: `${REF}#key-behaviors` }, (u) => {
    const thresholdPx = Math.sqrt(
      readNumericConst('packages/gea-ui/src/components/dnd-manager.ts', 'DRAG_THRESHOLD_SQ'),
    )
    assert.ok(Number.isInteger(thresholdPx))
    u.syncMatch(/\b\d+px drag threshold/, `${thresholdPx}px drag threshold`)
  })

  unit('gea-mobile-exports', { target: `${SKILL}#gea-mobile` }, (u) => {
    const mobileExports = new Set(readValueExports('packages/gea-mobile/src/index.ts'))
    // `locale` is an i18n helper rather than a UI primitive listed in #gea-mobile.
    const uiPrimitives = [...mobileExports].filter((name) => name !== 'locale')
    for (const symbol of uiPrimitives) {
      assert.match(
        u.section.text,
        new RegExp(`\\b${symbol}\\b`),
        `@geajs/mobile export ${symbol} missing from #gea-mobile`,
      )
    }
  })

  unit('ssr-entry-exports', { target: `${SKILL}#ssr` }, (u) => {
    assert.equal(typeof handleRequest, 'function')
    assert.equal(typeof hydrate, 'function')
    assert.equal(typeof geaSSR, 'function')
    for (const symbol of ['handleRequest', 'hydrate', 'geaSSR']) {
      assert.match(u.section.text, new RegExp(`\\b${symbol}\\b`), `missing ${symbol} under ${SKILL}#ssr`)
    }
  })

  unit('cross-skill-paths', { target: `${MIGRATION_SKILL}#prerequisites` }, (u) => {
    assert.ok(existsSync(join(REPO_ROOT, '.cursor/skills/gea-framework/SKILL.md')))
    assert.ok(existsSync(join(REPO_ROOT, '.cursor/skills/gea-ui-components/SKILL.md')))
    u.syncMatch(/`(?:\.cursor\/)?skills\/gea-framework\/SKILL\.md`/, '`.cursor/skills/gea-framework/SKILL.md`')
    u.syncMatch(/`(?:\.cursor\/)?skills\/gea-ui-components\/SKILL\.md`/, '`.cursor/skills/gea-ui-components/SKILL.md`')
  })

  unit('npm-packages-table', { target: `${SKILL}#npm-packages` }, (u) => {
    const pkgDirs = readdirSync(join(REPO_ROOT, 'packages'), { withFileTypes: true }).filter(
      (d) => d.isDirectory() && existsSync(join(REPO_ROOT, 'packages', d.name, 'package.json')),
    )
    const expectedLinks: Record<string, string> = {}
    for (const dir of pkgDirs) {
      const manifest = readWorkspacePkg(dir.name)
      expectedLinks[manifest.name] = manifest.private ? '—' : `[npm](https://www.npmjs.com/package/${manifest.name})`
    }

    assert.deepEqual([...u.section.table('Package')].sort(), Object.keys(expectedLinks).sort())
    u.syncTable({ keyColumn: 'Package', column: 'npm', values: expectedLinks })
  })

  unit('reference-package-dependencies-major', { target: `${REF}#package-dependencies` }, (u) => {
    // Check major-version compatibility (rather than exact patch) so Changesets patch releases don't break CI.
    const majorOf = (ver: string) => ver.replace(/^[^0-9]*/, '').split('.')[0]!
    const expectedMajors: Record<string, string> = {
      '@geajs/core': majorOf(readWorkspacePkg('gea').version),
      '@geajs/vite-plugin': majorOf(readWorkspacePkg('vite-plugin-gea').version),
      '@geajs/mobile': majorOf(readWorkspacePkg('gea-mobile').version),
      '@geajs/ssr': majorOf(readWorkspacePkg('gea-ssr').version),
      vite: majorOf(readWorkspacePkg('gea-ssr').peerDependencies?.vite ?? '^8.0.0'),
    }

    const blocks = u.section.codeBlocks('json')
    assert.equal(blocks.length, 3)
    for (const block of blocks) {
      const parsed = JSON.parse(block.code) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      for (const [pkg, range] of Object.entries({ ...parsed.dependencies, ...parsed.devDependencies })) {
        assert.equal(majorOf(range), expectedMajors[pkg], `major mismatch for ${pkg} in #package-dependencies`)
      }
    }
  })

  unit('reference-package-exports', { target: `${REF}#package-exports` }, (u) => {
    const corePkg = readWorkspacePkg('gea')
    const actualSubpaths = Object.keys(corePkg.exports ?? {}).map((sub) =>
      sub === '.' ? '@geajs/core' : `@geajs/core/${sub.slice(2)}`,
    )
    const documentedSubpaths = u.section.table('Import')
    assert.deepEqual([...documentedSubpaths].sort(), [...actualSubpaths].sort())
  })
})
