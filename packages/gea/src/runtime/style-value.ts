// React's unitless style properties, kebab-cased, with a vendor prefix
// (`-webkit-line-clamp`, `ms-flex`) or without one.
const UNITLESS =
  /^(-?(webkit|moz|ms|o)-)?(animation-iteration-count|aspect-ratio|border-image-(outset|slice|width)|box-(flex(-group)?|ordinal-group)|column(-count|s)|flex(-(grow|positive|shrink|negative|order))?|grid-(area|(row|column)(-(end|span|start))?)|font-weight|line-(clamp|height)|((fill|flood|stop|stroke)-)?opacity|order|orphans|scale|tab-size|widows|z-index|zoom|stroke-(dash(array|offset)|miterlimit|width))$/

/** CSS property name for a style object key: camelCase is hyphenated, but a
 * custom property (`--*`) is case-sensitive and keeps its exact spelling. */
export function styleProp(key: string): string {
  return key.startsWith('--') ? key : key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
}

/** Serialize a style value for the kebab-case property `prop`: finite non-zero
 * numbers get `px` unless the property is unitless or a custom property. */
export function styleValue(prop: string, v: unknown): string {
  if (typeof v !== 'number' || v === 0 || !isFinite(v) || prop.startsWith('--')) return String(v)
  return UNITLESS.test(prop) ? String(v) : v + 'px'
}
