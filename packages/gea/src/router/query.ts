/**
 * Parse a URL search string into a key-value record.
 *
 * - Accepts strings with or without a leading `?`
 * - Single values stay as strings; repeated keys become arrays
 * - Missing values (`?key` or `?key=`) produce empty strings
 * - Values are URI-decoded
 */
export function parseQuery(search: string): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {}

  for (const pair of search.replace(/^\?/, '').split('&')) {
    if (!pair) continue
    // Without a `=` the whole pair is the key.
    const [, name, rest] = /([^=]*)=?([^]*)/.exec(pair)!
    const key = decodeURIComponent(name)
    const value = decodeURIComponent(rest)
    const existing = result[key]
    result[key] = existing === undefined ? value : [existing, value].flat()
  }

  return result
}
