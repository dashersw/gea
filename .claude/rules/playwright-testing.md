# Running Playwright Tests

**CRITICAL**: This is a monorepo. `npx playwright` resolves from the workspace root (`gea/node_modules/playwright`), NOT from the example directory you `cd` into. Running `cd examples/music-player && npx playwright test` will discover ALL spec files across the entire repo instead of just the example's tests.

**Always use the `--config` flag to the central config and `--project` to select a specific example:**

```bash
# Run a specific example's tests
npx playwright test --config=tests/e2e/playwright.config.ts --project=chat

# Run all e2e tests
npx playwright test --config=tests/e2e/playwright.config.ts

# WRONG - discovers all spec files in the repo
cd examples/chat && npx playwright test
```

## Fast startup locally: `E2E_PROJECT`

`--project` only selects which **tests** run; it does not limit how many dev servers start.

With `E2E_PROJECT` unset, the unified config starts **every** example’s Vite dev server so any `--project` works. That makes a single-project run slow to start (many processes + readiness waits).

For one example, set:

```bash
E2E_PROJECT=sheet-editor npx playwright test --config=tests/e2e/playwright.config.ts --project=sheet-editor
```

## What a release ships: `GEA_BUILT=1`

The default run serves each example from a Vite dev server with `@geajs/core` and `@geajs/ui` aliased to their sources. It never loads the built packages, and a dev server never drops what an application does not use of the runtime. Before a release, run the projects on production builds from the built packages as well:

```bash
npm run build
GEA_BUILT=1 E2E_PROJECT=todo npx playwright test --config=tests/e2e/playwright.config.ts --project=todo
npm run test:e2e:built   # every project
```

With `GEA_BUILT=1` the aliases in `examples/shared/vite-config-base.ts` are off, every HTML page of the example is built for production (`tests/e2e/build-example.mjs`) and the build is served with `vite preview`. Projects marked `served` in `tests/e2e/examples.mjs` (SSR, no-build pages, the playground) keep their dev server and take the built packages.

## Workers (`E2E_WORKERS`)

Default is **10** workers locally and **4** on GitHub Actions. Override: `E2E_WORKERS=16 npx playwright test --config=tests/e2e/playwright.config.ts`.

## Project structure

- Example apps live in `examples/` at the repo root
- E2E test specs live in `tests/e2e/*.spec.ts`
- Central config: `tests/e2e/playwright.config.ts`
- Dev server ports are **dynamic** (runtime allocation on `127.0.0.1`); see that config for details
