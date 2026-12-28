export const GEA_SET_PROPS = Symbol.for('gea.component.setProps')
export const GEA_DISPOSER = Symbol()
export const GEA_CREATED_CALLED = Symbol()
/**
 * Names the table of getter sources that a compiler before the slot model
 * wrote on a store class. Nothing reads it: a getter is followed by what it
 * reads. It stays for a module compiled by such a compiler, which imports it.
 */
export const GEA_GETTER_DEPS = Symbol()
export const GEA_OBSERVE_DIRECT = Symbol()
export const GEA_ROOT_PROXY_HANDLER_FACTORY = Symbol.for('gea.store.rootProxyHandlerFactory')
export const GEA_NO_STORE_PROXY = Symbol()
/** Names a list of the runtime to `observe`: it is told as any binding of the compiler is. */
export const GEA_ROW_LIST = Symbol()
/** On a prop thunk that gives the same nodes on every read until what it read changes. */
export const GEA_KEEPS_NODES = Symbol()
/** On an object whose properties are getters, as the props of a component: a store writes it down as holding nothing. */
export const GEA_LOOSE = Symbol()
/** Among the props a component is given: what `{...object}` gave it. See `component-props`. */
export const GEA_SPREAD = Symbol()
