import { Store } from '@geajs/core'

class AdvancedStore extends Store {
  greeting = ''
  renderError = ''

  // Form bindings demo
  name = ''
  nickname = ''
  notes = ''
  plan = 'free'
  terms = false
  accent = 'black'
}

export default new AdvancedStore()
