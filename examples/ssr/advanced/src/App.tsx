import { Component } from '@geajs/core'
import { RouterView, router } from '@geajs/core/router'
import DeferredPage from './pages/DeferredPage'
import ErrorRenderPage from './pages/ErrorRenderPage'
import FormPage from './pages/FormPage'
import HeadPage from './pages/HeadPage'
import HomePage from './pages/HomePage'
import MismatchPage from './pages/MismatchPage'
import TogglePage from './pages/TogglePage'
import store from './store'

export const routes = {
  '/': HomePage,
  '/head': HeadPage,
  '/deferred': DeferredPage,
  '/error-render': ErrorRenderPage,
  '/error-data': HomePage,
  '/mismatch': MismatchPage,
  '/mismatch/:kind': MismatchPage,
  '/form': FormPage,
  '/toggle': TogglePage,
}

export default class App extends Component {
  template() {
    if (store.renderError) {
      return (
        <div class="render-error">
          <h1>Render Error</h1>
          <p class="error-message">{store.renderError}</p>
        </div>
      )
    }
    return <RouterView router={router} routes={routes} />
  }
}
