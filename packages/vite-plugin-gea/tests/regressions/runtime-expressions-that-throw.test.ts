import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { KINDS, openPage } from '../helpers/live-page'

// An expression that throws while the page is being updated has no value:
// what it was for shows nothing, the rest of the page is updated, and the
// error is reported the way an error that nothing caught is. Once the
// expression has a value again the page shows it.

const rowsOf = (...rows: string[]) =>
  `<ul>${rows.map((row) => (row ? `<li title="${row}">${row}</li>` : '<li></li>')).join('')}</ul>`

const state = () => ({
  user: { name: 'a' } as any,
  n: 0,
  items: [
    { id: 1, owner: { name: 'o1' } as any },
    { id: 2, owner: { name: 'o2' } as any },
  ],
})

const jsx = `<div><p>{store.user.name}</p><b title={store.user.name}>{store.n}</b>{store.user.name ? <i>yes</i> : <u>no</u>}{store.user.name && <em>and</em>}<ul>{store.items.map((i) => <li key={i.id} title={i.owner.name}>{i.owner.name}</li>)}</ul></div>`

for (const kind of KINDS) {
  describe(`expressions that throw in a page, on a ${kind}`, () => {
    let reported: unknown[]
    let before: unknown

    beforeEach(() => {
      reported = []
      before = (globalThis as any).reportError
      ;(globalThis as any).reportError = (error: unknown) => reported.push(error)
    })

    afterEach(() => {
      ;(globalThis as any).reportError = before
    })

    /** The errors reported since the last look: there are some, and each is the one the expression threw. */
    const taken = (label: string) => {
      assert.ok(reported.length > 0, `${label}: reported`)
      for (const error of reported) {
        assert.ok(error instanceof TypeError, `${label}: ${error}`)
        assert.match((error as Error).message, /reading 'name'/, label)
      }
      reported = []
    }

    it('shows nothing where the expression was, updates the rest, and shows the value when there is one again', async () => {
      const page = await openPage(kind, { jsx }, { store: { state } })
      try {
        const store = page.stores.store
        assert.equal(page.shape(), `<div><p>a</p><b title="a">0</b><i>yes</i><em>and</em>${rowsOf('o1', 'o2')}</div>`)

        // A text, an attribute and two conditions lose their value at once.
        // The number beside them is still updated.
        store.user = null
        store.n = 1
        await page.flush()
        assert.equal(page.shape(), `<div><p></p><b>1</b>${rowsOf('o1', 'o2')}</div>`)
        taken('a field that is gone')

        // One row cannot be read. The others are shown, and the list goes on
        // taking rows and moving them.
        store.items[0].owner = null
        await page.flush()
        assert.equal(page.shape(), `<div><p></p><b>1</b>${rowsOf('', 'o2')}</div>`)
        taken('a row that cannot be read')

        store.items.push({ id: 3, owner: { name: 'o3' } })
        await page.flush()
        assert.equal(page.shape(), `<div><p></p><b>1</b>${rowsOf('', 'o2', 'o3')}</div>`)

        store.items.reverse()
        await page.flush()
        assert.equal(page.shape(), `<div><p></p><b>1</b>${rowsOf('o3', 'o2', '')}</div>`)
        reported = []

        // A value again, an empty one first: the conditions choose a branch.
        store.user = { name: '' }
        await page.flush()
        assert.equal(page.shape(), `<div><p></p><b title="">1</b><u>no</u>${rowsOf('o3', 'o2', '')}</div>`)

        store.user = { name: 'b' }
        await page.flush()
        assert.equal(
          page.shape(),
          `<div><p>b</p><b title="b">1</b><i>yes</i><em>and</em>${rowsOf('o3', 'o2', '')}</div>`,
        )

        store.items[2].owner = { name: 'back' }
        await page.flush()
        assert.equal(
          page.shape(),
          `<div><p>b</p><b title="b">1</b><i>yes</i><em>and</em>${rowsOf('o3', 'o2', 'back')}</div>`,
        )
        assert.equal(reported.length, 0)
        await page.sameAsFresh('everything has a value again')
      } finally {
        page.close()
      }
    })

    it('reports nothing for what is taken away in the same update', async () => {
      // A binding in a branch or a row hears of the change before the
      // condition around it does. What it could not read is no error of the
      // page: the branch is gone when the update is over.
      const guarded: [string, string, () => any, (store: any) => void, string][] = [
        [
          'a branch that reads what its condition checks',
          `<div>{store.user && <p title={store.user.name}>{store.user.name}</p>}{store.user ? <b>{store.user.name.length}</b> : <i>none</i>}</div>`,
          () => ({ user: { name: 'ab' } }),
          (store) => (store.user = null),
          '<div><i>none</i></div>',
        ],
        [
          'a row that is there only while its entry is',
          `<ul>{store.ids.map((id) => store.byId[id] ? <li key={id}>{store.byId[id].name}</li> : null)}</ul>`,
          () => ({ ids: ['p', 'q'], byId: { p: { name: 'P' }, q: { name: 'Q' } } }),
          (store) => delete store.byId.q,
          '<ul><li>P</li></ul>',
        ],
        [
          'a row removed with what it reads',
          `<ul>{store.items.map((i) => <li key={i.id}>{i.on && <b>{store.byId[i.id].name}</b>}</li>)}</ul>`,
          () => ({
            items: [
              { id: 'p', on: true },
              { id: 'q', on: true },
            ],
            byId: { p: { name: 'P' }, q: { name: 'Q' } },
          }),
          (store) => {
            delete store.byId.q
            store.items.splice(1, 1)
          },
          '<ul><li><b>P</b></li></ul>',
        ],
        [
          'a row of a filtered list removed with what it reads',
          `<ul>{store.items.filter((i) => i.on).map((i) => <li key={i.id}>{store.byId[i.id].name}</li>)}</ul>`,
          () => ({
            items: [
              { id: 'p', on: true },
              { id: 'q', on: true },
              { id: 'r', on: true },
            ],
            byId: { p: { name: 'P' }, q: { name: 'Q' }, r: { name: 'R' } },
          }),
          (store) => {
            delete store.byId.q
            store.items.splice(1, 1)
            delete store.byId.r
            store.items[1].on = false
          },
          '<ul><li>P</li></ul>',
        ],
        [
          'a row emptied and removed at once',
          `<ul>{store.items.map((i) => <li key={i.id}>{i.owner.name}</li>)}</ul>`,
          () => ({
            items: [
              { id: 1, owner: { name: 'o1' } },
              { id: 2, owner: { name: 'o2' } },
            ],
          }),
          (store) => {
            store.items[0].owner = null
            store.items.splice(0, 1)
          },
          '<ul><li>o2</li></ul>',
        ],
        [
          'a list emptied and hidden at once',
          `<div>{store.show && <ul>{store.items.map((i) => <li key={i.id}>{i.owner.name}</li>)}</ul>}</div>`,
          () => ({ show: true, items: [{ id: 1, owner: { name: 'o1' } }] }),
          (store) => {
            store.items[0].owner = null
            store.items.push({ id: 2, owner: null })
            store.show = false
          },
          '<div></div>',
        ],
      ]
      for (const [label, template, fields, change, shape] of guarded) {
        const page = await openPage(kind, { jsx: template }, { store: { state: fields } })
        try {
          change(page.stores.store)
          await page.flush()
          assert.equal(page.shape(), shape, label)
          assert.deepEqual(reported, [], label)
          await page.sameAsFresh(label)
        } finally {
          page.close()
        }
      }

      // What stays in the page and cannot be read is still reported, once
      // for each place, beside a branch that went away.
      const page = await openPage(
        kind,
        {
          jsx: `<div>{store.user && <p>{store.user.name}</p>}<em>{store.user.name}</em>{store.show && <ul>{store.items.map((i) => <li key={i.id}>{i.owner.name}</li>)}</ul>}</div>`,
        },
        {
          store: {
            state: () => ({ user: { name: 'a' } as any, show: true, items: [{ id: 1, owner: { name: 'o1' } as any }] }),
          },
        },
      )
      try {
        const store = page.stores.store
        store.user = null
        store.items[0].owner = null
        await page.flush()
        assert.equal(page.shape(), '<div><em></em><ul><li></li></ul></div>')
        assert.equal(reported.length, 2)
        taken('what stays in the page')

        // The list was hidden with a row that cannot be read. It is shown
        // again, and that row is still an error of the page.
        store.show = false
        await page.flush()
        assert.deepEqual(reported, [])
        store.user = { name: 'b' }
        store.show = true
        await page.flush()
        assert.equal(page.shape(), '<div><p>b</p><em>b</em><ul><li></li></ul></div>')
        taken('a list shown again')
      } finally {
        page.close()
      }
    })

    it('throws to whoever renders a page whose expression throws the first time', async () => {
      for (const [template, fields] of [
        [`<p>{store.user.name}</p>`, { user: null }],
        [`<p title={store.user.name}>p</p>`, { user: null }],
        [`<div>{store.user.name ? <i>yes</i> : <u>no</u>}</div>`, { user: null }],
        [`<ul>{store.items.map((i) => <li key={i.id}>{i.owner.name}</li>)}</ul>`, { items: [{ id: 1, owner: null }] }],
      ] as const) {
        await assert.rejects(
          openPage(kind, { jsx: template }, { store: { state: () => structuredClone(fields) } }),
          /reading 'name'/,
          template,
        )
      }
    })
  })
}
