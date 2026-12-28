import type {
  RouteMap,
  RouteEntry,
  RouteGroupConfig,
  RouteComponent,
  ResolvedRoute,
  LazyComponent,
  RedirectConfig,
} from './types'
import { matchParts, matchRoute, split } from './match'
import { resolveRedirect } from './redirect'

/** True for an entry that is written as an object and has `key`. */
function has(entry: RouteEntry, key: string): boolean {
  return typeof entry === 'object' && entry !== null && key in entry
}

function matchPrefix(pattern: string, path: string): { params: Record<string, string>; rest: string } | null {
  if (pattern === '/') return { params: {}, rest: path }

  const patternParts = split(pattern)
  const pathParts = split(path)
  const params = matchParts(patternParts, pathParts)
  return params && { params, rest: '/' + pathParts.slice(patternParts.length).join('/') }
}

export function resolveRoute(routes: RouteMap, path: string, search?: string): ResolvedRoute {
  const result: ResolvedRoute = {
    component: null,
    guardComponent: null,
    layouts: [],
    guards: [],
    pattern: '',
    params: {},
    matches: [],
    queryModes: new Map(),
  }
  resolveRecursive(routes, path, search || '', result)
  return result
}

function resolveRecursive(routes: RouteMap, path: string, search: string, result: ResolvedRoute): boolean {
  let wildcard: RouteEntry | undefined
  for (const key of Object.keys(routes)) {
    if (key === '*') wildcard = routes[key]
    else if (tryResolveEntry(key, routes[key], path, search, result)) return true
  }
  return wildcard !== undefined && tryResolveEntry('*', wildcard, path, search, result)
}

function tryResolveEntry(
  pattern: string,
  entry: RouteEntry,
  path: string,
  search: string,
  result: ResolvedRoute,
): boolean {
  const { params, matches, layouts, queryModes } = result
  const isRedirect = typeof entry === 'string' || has(entry, 'redirect')

  if (!isRedirect && has(entry, 'children')) {
    const { children, layout, guard, mode } = entry as RouteGroupConfig
    const prefixMatch = matchPrefix(pattern, path)
    if (!prefixMatch) return false

    const { rest } = prefixMatch
    const paramsBefore = Object.keys(params)
    const matchesBefore = matches.length
    const layoutsBefore = layouts.length

    addMatch(result, pattern, prefixMatch.params)
    if (layout) layouts.push(layout)
    if (guard) result.guards.push(guard)

    if (mode?.type === 'query') {
      const { param } = mode
      const keys = Object.keys(children)
      let activeKey = new URLSearchParams(search).get(param)
      if (!activeKey || !keys.includes(activeKey)) activeKey = keys[0]

      if (layout) queryModes.set(layouts.length - 1, { activeKey, keys, param })

      const childEntry = children[activeKey]
      if (childEntry !== undefined) tryResolveEntry(rest, childEntry, rest, search, result)
      return true
    }

    if (resolveRecursive(children, rest, search, result)) return true

    // Preserve accumulated layouts/guards for sibling fallbacks, matching the
    // previous resolver behavior, but roll back path-specific data.
    for (const key of Object.keys(params)) if (!paramsBefore.includes(key)) delete params[key]
    matches.length = matchesBefore
    for (const key of queryModes.keys()) if (key >= layoutsBefore) queryModes.delete(key)
    return false
  }

  const match = matchRoute(pattern, path)
  if (!match) return false

  addMatch(result, pattern, match.params)
  if (isRedirect) {
    const { target, method } = resolveRedirect(entry as string | RedirectConfig, match.params, path)
    result.redirect = target
    result.redirectMethod = method
    if (typeof entry === 'object') result.redirectStatus = (entry as RedirectConfig).status
  } else if (typeof entry === 'function' && !entry.prototype) {
    result.component = null
    result.isLazy = true
    result.lazyLoader = entry as LazyComponent
  } else {
    result.component = entry as RouteComponent
  }
  return true
}

function addMatch(result: ResolvedRoute, pattern: string, params: Record<string, string>): void {
  result.pattern = pattern
  result.matches.push(pattern)
  Object.assign(result.params, params)
}
