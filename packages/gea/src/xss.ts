/**
 * XSS safety helpers — escape HTML entities and sanitize URL attributes.
 * Under the closure-compiled runtime, component instances are no longer mixed
 * into template-literal string concatenation, so the `GEA_COMPILED` escape is
 * unnecessary. Arrays of strings are still joined without escaping to preserve
 * the runtime-only HTML string contract.
 */

import { isArray } from './runtime/store-helpers'

const _ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** `text` with each character that `chars` finds, one of those in `_ESC`, written as its entity. */
export function escapeChars(text: string, chars: RegExp): string {
  return text.replace(chars, (c) => _ESC[c])
}

export function escapeHtml(val: unknown): string {
  if (isArray(val)) {
    let out = ''
    for (const x of val) out += typeof x === 'string' ? x : escapeHtml(x)
    return out
  }
  return escapeChars(String(val ?? ''), /[&<>"']/g)
}

export function sanitizeAttr(name: string, val: unknown): string {
  const str = String(val ?? '')
  if (!/^(href|src|action|formaction|data|cite|poster|background)$/i.test(name)) return str
  // A browser reads a scheme past the control characters in it.
  // eslint-disable-next-line no-control-regex
  const stripped = str.replace(/[\0-\x1f\x7f]/g, '').trim()
  return /^(javascript:|vbscript:|data:(?!image\/))/i.test(stripped) ? '' : str
}
