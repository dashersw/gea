import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Single source of truth for the E2E example projects. Imported by both
// playwright.config.ts (to build projects + webServers) and run-e2e.mjs (the
// batch runner). Keeping one list avoids the two drifting out of sync.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * @typedef {Object} ExampleDef
 * @property {string} name
 * @property {string} [dir]                       defaults to name
 * @property {string} [testDir]                   absolute path for suites that live with their example
 * @property {(port: number) => string} [command] defaults to vite dev with dynamic port
 * @property {string} [cwd]                        absolute; defaults to resolve(EXAMPLES_ROOT, dir ?? name)
 * @property {number} [timeout]                    webServer ready wait; defaults to 120_000 (Vite cold start)
 * @property {boolean} [served]                    its server does work a production build has no place for (a
 *                                                 middleware, a server render): with GEA_BUILT=1 it still runs
 *                                                 on the dev server
 */

/** @type {ExampleDef[]} */
export const examples = [
  { name: 'todo' },
  { name: 'kanban' },
  { name: 'router-simple' },
  { name: 'router-v2' },
  { name: 'jira-clone', dir: 'jira_clone' },
  { name: 'flight-checkin' },
  { name: 'mobile-showcase' },
  { name: 'saas-dashboard' },
  { name: 'ecommerce' },
  { name: 'chat' },
  { name: 'music-player' },
  { name: 'finance' },
  { name: 'email-client' },
  { name: 'dashboard' },
  { name: 'forms' },
  { name: 'showcase' },
  { name: 'docs' },
  { name: 'playground', cwd: resolve(REPO_ROOT, 'website'), served: true },
  { name: 'runtime-only', served: true },
  { name: 'runtime-only-jsx', served: true },
  { name: 'ssr-router-simple', dir: 'ssr/router-simple', served: true },
  { name: 'sheet-editor' },
  ...['advanced', 'flight-checkin', 'kanban', 'router-v2', 'todo'].map((name) => ({
    name: `ssr-${name}`,
    dir: `ssr/${name}`,
    testDir: resolve(REPO_ROOT, 'examples/ssr', name, 'tests'),
    served: true,
  })),
]

/** Ordered example names — what the batch runner chunks over. */
export const exampleNames = examples.map((e) => e.name)
