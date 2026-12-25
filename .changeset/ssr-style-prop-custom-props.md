---
"@geajs/core": patch
---

### @geajs/core (patch)

- **SSR style prop bindings keep custom property names**: static-key `style` bindings (`reactiveStyleProp`) now fall back to rewriting the style text when the document's style object hyphenates custom properties, as linkedom does during SSR. `--myColor` stays `--myColor` in server-rendered HTML instead of becoming `--my-color`, and sibling declarations are preserved.
