import { Component } from '@geajs/core'

export default class TogglePage extends Component {
  open = true

  template() {
    return (
      <div class="toggle-page">
        <h1>Streaming Into a Conditional</h1>
        <button class="toggle" click={() => (this.open = !this.open)}>
          Toggle panel
        </button>
        {this.open && (
          <div id="deferred-panel" class="deferred-slot">
            Loading panel...
          </div>
        )}
        <ul id="deferred-list" class="deferred-slot">
          <li>Loading items...</li>
        </ul>
      </div>
    )
  }
}
