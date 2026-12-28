---
"@geajs/ssr": patch
---

### @geajs/ssr (patch)

- **Store objects rendered in a list**: Pages that render a list of registered store objects through a prop or an expression such as `store.todos.slice().map()` no longer return 500 with `Cannot stringify POJOs with symbolic keys`
