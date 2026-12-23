import { Store } from '@geajs/core'

class AdvancedStore extends Store {
  greeting = ''
  renderError = ''
}

export default new AdvancedStore()
