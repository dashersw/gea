import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage } from '../helpers/live-page'

// `onItemSync(listId, index)` of the component that owns a list is called
// after the list updated. When it runs, everything the update told has run:
// the hook can measure the page. The hooks of several lists run in the order
// the lists updated, each once for an update, however many writes made it.
// A list made from an array that is worked out from another, as a filtered
// one is, updates after the lists that read the written array itself.

type Entry = { what: string; page: string }

const log = (): Entry[] => (globalThis as any).__itemSyncLog
const record = (page: () => string) => {
  const entries: Entry[] = []
  ;(globalThis as any).__itemSyncLog = entries
  ;(globalThis as any).__itemSync = (what: string) => entries.push({ what, page: page() })
}

const app = {
  pre: `
    const told = (what) => globalThis.__itemSync(what)
    class Tag extends Component {
      onAfterRender() { told('tag ' + this.props.item.name) }
      template({ item }) { return <b>{item.name}</b> }
    }
  `,
  own: `
    local = [{ id: 'x', name: 'x' }]
    onItemSync(id, index) {
      told('sync ' + id + ' ' + index)
      if (store.again) {
        store.again = false
        store.items.push({ id: 99, name: 'late' })
      }
    }
  `,
  jsx: `<div>
    <ul id="a">{store.items.map((i, n) => <li key={i.id} class={store.sel === i.id ? 'on' : ''}>{n}:{i.name}<Tag item={i} /></li>)}</ul>
    <p id="n">{store.items.length}</p>
    <ul id="b">{store.items.filter((i) => i.name !== 'hidden').map((i) => <li key={i.id}>{i.name}</li>)}</ul>
    <ul id="c">{store.other.map((i) => <li key={i.id}>{i.name}</li>)}</ul>
    <ul id="d">{this.local.map((i) => <li key={i.id}>{i.name}</li>)}</ul>
    {store.show && <ul id="e">{store.other.map((i) => <li key={i.id}>{i.name}!</li>)}</ul>}
  </div>`,
}

const state = () => ({
  sel: 1,
  again: false,
  show: true,
  items: [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
  ],
  other: [{ id: 4, name: 'o' }],
})

for (const kind of KINDS) {
  describe(`onItemSync on ${kind}`, () => {
    it('runs after the whole update, in the order the lists updated, once for an update', async () => {
      let root: Element
      const rows = (id: string): string => {
        const list = root?.querySelector('#' + id)
        if (!list) return '-'
        return Array.from(list.children)
          .map((li) => li.textContent + (li.className ? '*' : ''))
          .join()
      }
      const shown = () => [root?.querySelector('#n')?.textContent ?? '-', ...'abcde'.split('').map(rows)].join('|')
      record(shown)
      const page = await openPage(kind, app, { store: { state } })
      root = page.root
      const { store } = page.stores
      try {
        assert.equal(shown(), '2|0:aa*,1:bb|a,b|o|x|o!')
        assert.deepEqual(
          log().map((e) => e.what),
          ['tag a', 'tag b'],
          'nothing is synced when the page is mounted',
        )
        // What is expected of one change: the hooks, in order, and the page each saw.
        const step = async (label: string, act: () => void, hooks: (string | [string, string])[], after: string) => {
          log().length = 0
          act()
          await page.flush()
          assert.equal(shown(), after, label)
          assert.deepEqual(
            log().filter((e) => e.what.startsWith('sync')),
            hooks.map((hook) =>
              typeof hook === 'string'
                ? { what: `sync L${hook} ${hook}`, page: after }
                : { what: `sync L${hook[0]} ${hook[0]}`, page: hook[1] },
            ),
            label,
          )
          for (const entry of log()) {
            if (!entry.what.startsWith('tag ')) continue
            const name = entry.what.slice(4)
            assert.ok(
              entry.page.split('|')[1].includes(`:${name}${name}`),
              `${label}: ${entry.what} with its row in the page`,
            )
          }
        }

        await step(
          'a row is added',
          () => store.items.push({ id: 3, name: 'c' }),
          ['0', '1'],
          '3|0:aa*,1:bb,2:cc|a,b,c|o|x|o!',
        )
        await page.sameAsFresh('a row is added')
        await step(
          'a row is written to',
          () => (store.items[0].name = 'A'),
          ['0', '1'],
          '3|0:AA*,1:bb,2:cc|A,b,c|o|x|o!',
        )
        await step('what the rows compare with changes', () => (store.sel = 2), [], '3|0:AA,1:bb*,2:cc|A,b,c|o|x|o!')
        await step('the order changes', () => store.items.reverse(), ['0', '1'], '3|0:cc,1:bb*,2:AA|c,b,A|o|x|o!')
        await step(
          'the array is replaced',
          () =>
            (store.items = [
              { id: 7, name: 'g' },
              { id: 8, name: 'h' },
            ]),
          ['0', '1'],
          '2|0:gg,1:hh|g,h|o|x|o!',
        )
        await page.sameAsFresh('the array is replaced')
        await step(
          'two arrays change: the lists of the first are synced first',
          () => {
            store.other.push({ id: 5, name: 'p' })
            store.items.pop()
          },
          ['2', '4', '0', '1'],
          '1|0:gg|g|o,p|x|o!,p!',
        )
        await step(
          'two writes to one array are one update',
          () => {
            store.items.push({ id: 10, name: 'q' })
            store.items.push({ id: 11, name: 'r' })
          },
          ['0', '1'],
          '3|0:gg,1:qq,2:rr|g,q,r|o,p|x|o!,p!',
        )
        await step(
          'a hook that writes is followed by a second update',
          () => {
            store.again = true
            store.items.push({ id: 12, name: 's' })
          },
          [
            ['0', '4|0:gg,1:qq,2:rr,3:ss|g,q,r,s|o,p|x|o!,p!'],
            ['1', '4|0:gg,1:qq,2:rr,3:ss|g,q,r,s|o,p|x|o!,p!'],
            '0',
            '1',
          ],
          '5|0:gg,1:qq,2:rr,3:ss,4:latelate|g,q,r,s,late|o,p|x|o!,p!',
        )
        await page.sameAsFresh('a hook that writes')
        await step(
          'a list goes with its condition',
          () => {
            store.show = false
            store.other.push({ id: 6, name: 'u' })
          },
          ['2'],
          '5|0:gg,1:qq,2:rr,3:ss,4:latelate|g,q,r,s,late|o,p,u|x|-',
        )
        await step(
          'a list comes with its condition: it is mounted, not synced',
          () => (store.show = true),
          [],
          '5|0:gg,1:qq,2:rr,3:ss,4:latelate|g,q,r,s,late|o,p,u|x|o!,p!,u!',
        )
        await step(
          'the list that came is synced from then on',
          () => store.other.shift(),
          ['2', '4'],
          '5|0:gg,1:qq,2:rr,3:ss,4:latelate|g,q,r,s,late|p,u|x|p!,u!',
        )
        await page.sameAsFresh('a list came with its condition')
        await step('all rows go', () => (store.items.length = 0), ['0', '1'], '0|||p,u|x|p!,u!')
        await step('an array is replaced by an empty one', () => (store.other = []), ['2', '4'], '0||||x|')
        await step(
          'a list of the component itself',
          () => page.view.local.push({ id: 'y', name: 'y' }),
          ['3'],
          '0||||x,y|',
        )
        await step(
          'a row of the component and a row of the store',
          () => {
            store.items.push({ id: 30, name: 'k' })
            page.view.local[0].name = 'X'
          },
          // The list made from a filtered array updates when the array was filtered again: a round later.
          ['0', '3', '1'],
          '1|0:kk|k||X,y|',
        )

        // Nothing is synced for a component that is gone.
        log().length = 0
        store.items.push({ id: 31, name: 'm' })
        page.view.dispose()
        await page.flush()
        assert.deepEqual(log(), [])
      } finally {
        page.close()
      }
    })
  })
}
