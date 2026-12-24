---
"@geajs/core": patch
"@geajs/vite-plugin": patch
---

### @geajs/core (patch)

- **Booleans in text render nothing**: `{cond && 'text'}`, `{flag}`, and boolean entries in an array child no longer print `false` or `true`; `0` and attribute values are unchanged (#190)

### @geajs/vite-plugin (patch)

- **Booleans in compiled text writes render nothing**: keyed rows, static function components, and bare values in conditional branches now follow the same rule as the runtime (#190)
