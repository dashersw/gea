import { Component } from '../runtime/component'
import { GEA_CREATE_TEMPLATE } from '../runtime/symbols'
import { GEA_ROUTER_DEPTH, GEA_ROUTER_REF } from '../symbols'
import { getDefaultRouter } from './context'
import {
  bindRouteHost,
  createRouteHostElement,
  defineRouteHostPrototype,
  disposeRouteHost,
  routeHostState,
  updateRootRouteHost,
} from './route-host'
import type { Router } from './router'
import type { RouteMap } from './types'

/**
 * The router of `view`, which was given the routes that the view has, once.
 * `eager`: a router that takes no routes is left alone.
 */
function applyRoutes(view: RouterView, eager?: boolean): Router | null {
  const router = view.props?.router ?? view[GEA_ROUTER_REF] ?? getDefaultRouter()
  const routes = router && view.props?.routes
  const state = routeHostState(view)
  if (routes && !state.routed && (!eager || typeof router.setRoutes === 'function')) {
    router.setRoutes(routes)
    state.routed = true
  }
  return router
}

export default class RouterView extends Component<{ router?: Router; routes?: RouteMap }> {
  [GEA_ROUTER_DEPTH]: number = 0;
  [GEA_ROUTER_REF]: Router | null = null

  _createRouteHostTemplate() {
    // Apply routes eagerly so nested route hosts can read the route tree before
    // onAfterRender runs.
    applyRoutes(this, true)
    return createRouteHostElement(this)
  }

  onAfterRender() {
    const router = applyRoutes(this)
    if (!router) return

    const state = routeHostState(this)
    const update = () => updateRootRouteHost(this, state)
    bindRouteHost(this, state, router, update)
    update()
  }

  dispose() {
    disposeRouteHost(this, routeHostState(this))
    super.dispose()
  }
}

defineRouteHostPrototype(RouterView.prototype, GEA_CREATE_TEMPLATE)
