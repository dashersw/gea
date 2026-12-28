import { installDom } from '../../../tests/helpers/jsdom-setup'
import { linkAll } from '../src/runtime/watch-link'

if (typeof globalThis.document === 'undefined') {
  installDom()
}

// What a test reads from the runtime's own files, it reads as a build that
// carries every part of the runtime would have it.
linkAll()
