import { Component } from '@geajs/core'
import store from '../store'

export default class FormPage extends Component {
  template() {
    return (
      <form class="form-page">
        <h1>Form Bindings</h1>
        <input class="name" value={store.name} input={(e: any) => (store.name = e.target.value)} />
        <input class="nickname" value={store.nickname} />
        <textarea class="notes" value={store.notes}></textarea>
        <select class="plan" value={store.plan} change={(e: any) => (store.plan = e.target.value)}>
          <option value="free">Free</option>
          <option value="pro">Pro</option>
          <option value="team">Team</option>
        </select>
        <input class="terms" type="checkbox" checked={store.terms} />
        <p class="accent" style={{ color: store.accent, marginTop: '4px' }}>
          Accent
        </p>
        <p class="upsell" style={{ display: store.plan === 'free' ? '' : 'none' }}>
          Upgrade to Pro
        </p>
        <p class="thanks" style={{ display: store.plan === 'free' ? 'none' : '' }}>
          Thanks for subscribing
        </p>
        <output class="summary">
          {store.name} is on {store.plan}
        </output>
      </form>
    )
  }
}
