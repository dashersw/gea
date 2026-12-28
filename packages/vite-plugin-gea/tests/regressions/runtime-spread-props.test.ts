import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// `<Child {...object} />` gives the child a prop for each key of the object.
// A prop is looked up in the object when it is read, so the child follows
// the object as it would follow a prop written out by name.

const state = () => ({
  badge: { name: 'n1', count: 1 } as Record<string, any>,
  n: 7,
  items: [
    { id: 1, name: 'a', count: 1 },
    { id: 2, name: 'b', count: 2 },
  ],
})

const Badge = `class Badge extends Component { template({ name, count, extra }: any) { return <b>{name}:{count}:{extra}</b> } }`
const Fn = `function Fn({ name, count, extra }: any) { return <b>{name}:{count}:{extra}</b> }`

const cases: [name: string, source: AppSource, first: string][] = [
  ['a class component', { pre: Badge, jsx: `<div><Badge {...store.badge} /></div>` }, 'n1:1:'],
  ['a function component', { pre: Fn, jsx: `<div><Fn {...store.badge} /></div>` }, 'n1:1:'],
  [
    'a prop by name before the object',
    { pre: Badge, jsx: `<div><Badge name="first" extra="e" {...store.badge} /></div>` },
    'n1:1:e',
  ],
  [
    'a prop by name after the object',
    { pre: Badge, jsx: `<div><Badge {...store.badge} count={store.n} /></div>` },
    'n1:7:',
  ],
  ['two objects', { pre: Badge, jsx: `<div><Badge {...store.badge} {...store.items[1]} /></div>` }, 'b:2:'],
  [
    'a component that hands its props on',
    {
      pre: `${Badge}
class Outer extends Component { template() { return <p><Badge {...this.props} /></p> } }`,
      jsx: `<div><Outer {...store.badge} /></div>`,
    },
    'n1:1:',
  ],
]

for (const kind of KINDS) {
  describe(`the props an object gives a component, with ${kind}`, () => {
    for (const [name, source, first] of cases) {
      it(name, async () => {
        const page = await openPage(kind, source, { store: { state } })
        try {
          const store = page.stores.store
          assert.equal(page.root.textContent, first)
          store.badge.name = 'x'
          store.n = 8
          await page.flush()
          await page.sameAsFresh('a key written to')
          store.badge.extra = 'more'
          await page.flush()
          await page.sameAsFresh('a key that comes later')
          store.badge = { name: 'other', count: 9 }
          await page.flush()
          await page.sameAsFresh('another object')
          delete store.badge.count
          await page.flush()
          await page.sameAsFresh('a key that goes')
          store.items[1].name = 'B'
          await page.flush()
          await page.sameAsFresh('a row written to')
        } finally {
          page.close()
        }
      })
    }

    it('rows that are components', async () => {
      const page = await openPage(
        kind,
        { pre: Badge, jsx: `<ul>{store.items.map((i) => <Badge key={i.id} {...i} />)}</ul>` },
        { store: { state } },
      )
      try {
        const store = page.stores.store
        assert.equal(page.root.textContent, 'a:1:b:2:')
        store.items[0].name = 'A'
        store.items[1].extra = 'e'
        await page.flush()
        assert.equal(page.root.textContent, 'A:1:b:2:e')
        await page.sameAsFresh('rows written to')
        store.items.push({ id: 3, name: 'c', count: 3 })
        store.items.reverse()
        await page.flush()
        await page.sameAsFresh('a row comes in, and the order is turned round')
      } finally {
        page.close()
      }
    })

    it('a component that writes to a prop the object gave it', async () => {
      const page = await openPage(
        kind,
        {
          pre: `class Own extends Component { template({ name }: any) { return <button click={() => { this.props.name = 'mine' }}>{name}</button> } }`,
          jsx: `<div><Own {...store.badge} /></div>`,
        },
        { store: { state } },
      )
      try {
        const store = page.stores.store
        const button = page.root.querySelector('button')!
        assert.equal(button.textContent, 'n1')
        button.click()
        await page.flush()
        assert.equal(button.textContent, 'mine')
        assert.equal(store.badge.name, 'n1', 'the object of the parent stays as it is')
        store.badge.name = 'theirs'
        await page.flush()
        assert.equal(button.textContent, 'theirs', 'what the parent writes after is shown again')
      } finally {
        page.close()
      }
    })

    it('what stands between the tags comes after the object', async () => {
      const page = await openPage(
        kind,
        {
          pre: `class Box extends Component { template({ name, children }: any) { return <p><i>{name}</i>{children}</p> } }`,
          jsx: `<div><Box {...store.badge}><u>in</u></Box></div>`,
        },
        { store: { state: () => ({ badge: { name: 'n1', children: 'not this' } }) } },
      )
      try {
        assert.equal(page.root.textContent, 'n1in')
        page.stores.store.badge.name = 'x'
        await page.flush()
        assert.equal(page.root.textContent, 'xin')
      } finally {
        page.close()
      }
    })
  })
}
