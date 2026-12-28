import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KINDS, openPage } from '../helpers/live-page'

// What a component may rely on about the page: its element is in the page
// when `onAfterRender` runs, and a `ref` names an element only while that
// element is there.

for (const kind of KINDS) {
  describe(`the element of a component and a ref, on a ${kind}`, () => {
    it('onAfterRender of a child runs once its element is in the page', async () => {
      const page = await openPage(
        kind,
        {
          pre: `
const note = (c: any, n: string) => store.log.push(n + ':' + (c.el.isConnected ? 'in the page' : 'detached'))
class Child extends Component { onAfterRender() { note(this, this.props.n) } template({ n }: any) { return <i>{n}</i> } }
class Mid extends Component { onAfterRender() { note(this, 'mid') } template() { return <u><Child n="deep" /></u> } }`,
          jsx: `<div><Child n="top" /><Mid />{store.show && <Child n="branch" />}<ul>{store.items.map((i) => <Child key={i} n={'row' + i} />)}</ul></div>`,
        },
        { store: { state: () => ({ show: false, items: [1], log: [] as string[] }) } },
      )
      try {
        const store = page.stores.store
        const heard = () => store.log.splice(0).join(' ')

        // A child inside another is told before the one around it.
        assert.equal(heard(), 'top:in the page deep:in the page mid:in the page row1:in the page')

        store.show = true
        await page.flush()
        assert.equal(heard(), 'branch:in the page')

        store.items.push(2)
        await page.flush()
        assert.equal(heard(), 'row2:in the page')

        store.items = [3, 4]
        await page.flush()
        assert.deepEqual(store.log.splice(0).sort(), ['row3:in the page', 'row4:in the page'])

        store.show = false
        store.items = []
        await page.flush()
        assert.equal(heard(), '')
      } finally {
        page.close()
      }
    })

    it('a ref names its element while it is there, and nothing after', async () => {
      const page = await openPage(
        kind,
        {
          jsx: `<div>{store.show && <input ref={this.field} />}{store.show ? <b ref={this.one}>yes</b> : <i ref={this.one}>no</i>}{store.items.map((i) => <em key={i} ref={this.last}>{i}</em>)}<span ref={this.fixed}>s</span></div>`,
        },
        { store: { state: () => ({ show: true, items: [1, 2] }) } },
      )
      try {
        const store = page.stores.store
        const view = page.view
        const say = (el: Element | null | undefined) =>
          el == null ? String(el) : `${el.localName}${el.isConnected ? '' : ' detached'} "${el.textContent}"`
        const refs = () => [view.field, view.one, view.last, view.fixed].map(say).join(', ')

        assert.equal(refs(), 'input "", b "yes", em "2", span "s"')

        // The branch is gone and so is its element; the other side of a
        // choice takes the ref over.
        store.show = false
        await page.flush()
        assert.equal(refs(), 'null, i "no", em "2", span "s"')

        // A ref on the rows of a list names the row made last, while that
        // row is there.
        store.items.pop()
        await page.flush()
        assert.equal(refs(), 'null, i "no", null, span "s"')

        store.show = true
        store.items = [7]
        await page.flush()
        assert.equal(refs(), 'input "", b "yes", em "7", span "s"')
        await page.sameAsFresh('shown again')
      } finally {
        page.close()
      }
    })
  })
}
