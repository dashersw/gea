/**
 * An observer, a binding or a row threw while the page was being updated.
 * The rest of the update goes on, and the error is reported here the way an
 * error that nothing caught is: the browser logs it and gives it to the
 * `error` handlers of the window.
 */
export function reportError(error: unknown): void {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError
  if (typeof report === 'function') report(error)
  else console.error(error)
}
