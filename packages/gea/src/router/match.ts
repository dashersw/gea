export interface MatchResult {
  pattern: string
  params: Record<string, string>
}

/** The parts of a path between its slashes. */
export function split(path: string): string[] {
  return path.split('/').filter(Boolean)
}

/** The params of a path that begins with `pattern`, or null for one that does not. */
export function matchParts(pattern: string[], path: string[]): Record<string, string> | null {
  if (path.length < pattern.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < pattern.length; i++) {
    const part = pattern[i]
    if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(path[i])
    else if (part !== path[i]) return null
  }
  return params
}

export function matchRoute(pattern: string, path: string): MatchResult | null {
  const patternParts = split(pattern)
  const pathParts = split(path)

  const hasWildcard = patternParts[patternParts.length - 1] === '*'
  if (hasWildcard) patternParts.pop()
  else if (patternParts.length !== pathParts.length) return null

  const params = matchParts(patternParts, pathParts)
  if (!params) return null
  if (hasWildcard) params['*'] = pathParts.slice(patternParts.length).map(decodeURIComponent).join('/')
  return { pattern, params }
}
