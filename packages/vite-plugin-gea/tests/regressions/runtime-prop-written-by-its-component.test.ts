import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage, type AppSource } from '../helpers/live-page'

// A component can write to a prop: it has a value of its own until the
// parent has another. A parent expression that makes an object anew at each
// read has another when what it read changes, not at each read.

const state = () => ({
  label: 'parent',
  other: 0,
  rows: [
    { id: 1, on: true },
    { id: 2, on: false },
    { id: 3, on: true },
  ],
})

const sources: [name: string, source: AppSource][] = [
  [
    'a class component',
    {
      pre: `class K extends Component { template({ o }: any) { return <button click={() => { this.props.o = { t: 'mine' } }}>{o.t}</button> } }`,
      jsx: `<div><K o={{ t: store.label }} /></div>`,
    },
  ],
  [
    'a function component',
    {
      pre: `function K(props: any) { return <button click={() => { props.o = { t: 'mine' } }}>{props.o.t}</button> }`,
      jsx: `<div><K o={{ t: store.label }} /></div>`,
    },
  ],
]

for (const kind of KINDS) {
  describe(`a prop its component writes to, with ${kind}`, () => {
    for (const [name, source] of sources) {
      it(`keeps the value of ${name} over an object the parent makes at each read`, async () => {
        const page = await openPage(kind, source, { store: { state } })
        try {
          const store = page.stores.store
          const button = page.root.querySelector('button')!
          assert.equal(button.textContent, 'parent')
          button.click()
          await page.flush()
          assert.equal(button.textContent, 'mine')
          store.other = 1
          await page.flush()
          assert.equal(button.textContent, 'mine', 'a write the parent did not read changes nothing')
          store.label = 'theirs'
          await page.flush()
          assert.equal(button.textContent, 'theirs', 'the parent has another value')
          button.click()
          await page.flush()
          assert.equal(button.textContent, 'mine')
        } finally {
          page.close()
        }
      })
    }

    it('keeps its value over an object that is written out', async () => {
      const page = await openPage(
        kind,
        {
          pre: `class K extends Component { template({ o }: any) { return <button click={() => { this.props.o = { t: 'mine' } }}>{o.t}</button> } }`,
          jsx: `<div><K o={{ t: 'parent' }} /><i>{store.other}</i></div>`,
        },
        { store: { state } },
      )
      try {
        const button = page.root.querySelector('button')!
        button.click()
        await page.flush()
        assert.equal(button.textContent, 'mine')
        page.stores.store.other = 5
        await page.flush()
        assert.equal(button.textContent, 'mine')
        assert.equal(page.root.querySelector('i')!.textContent, '5')
      } finally {
        page.close()
      }
    })

    it('keeps its rows over an array the parent filters at each read', async () => {
      const page = await openPage(
        kind,
        {
          pre: `class K extends Component { template({ rows }: any) { return <button click={() => { this.props.rows = [] }}>{rows.map((row: any) => row.id).join()}</button> } }`,
          jsx: `<div><K rows={store.rows.filter((row) => row.on)} /></div>`,
        },
        { store: { state } },
      )
      try {
        const store = page.stores.store
        const button = page.root.querySelector('button')!
        assert.equal(button.textContent, '1,3')
        button.click()
        await page.flush()
        assert.equal(button.textContent, '')
        store.other = 1
        await page.flush()
        assert.equal(button.textContent, '')
        store.rows[1].on = true
        await page.flush()
        assert.equal(button.textContent, '1,2,3', 'the parent has other rows')
      } finally {
        page.close()
      }
    })
  })
}
