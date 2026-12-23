import { Component } from '@geajs/core'

// `/mismatch` differs in its text, `/mismatch/value` in a bound input value and
// `/mismatch/style` in an inline style. `/mismatch/none` renders the same on
// both sides.
export default class MismatchPage extends Component {
  template({ kind }: { kind?: string }) {
    const env = import.meta.env.SSR ? 'server' : 'client'
    return (
      <div class="mismatch-page">
        <h1>Mismatch Demo</h1>
        <p class="mismatch-value">Rendered on {kind ? 'both sides' : env}</p>
        <input class="origin" value={kind === 'value' ? env : 'same'} />
        <p class="tint" style={{ color: kind === 'style' && env === 'client' ? 'blue' : 'red' }}>
          Tinted
        </p>
      </div>
    )
  }
}
