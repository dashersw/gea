import { CompiledLeanStore } from './compiled-lean-store'

/**
 * A store the compiler wrote out that tells of an array assigned to the
 * field that has it: `this.rows = this.rows` after the rows were written to
 * behind the store.
 */
export class CompiledStore<S extends Record<string, any> = Record<string, any>> extends CompiledLeanStore<S> {
  constructor() {
    super(3)
  }
}

export default CompiledStore
