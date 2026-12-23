export interface DeferredChunk {
  id: string
  promise: Promise<string>
}

export interface SSRStreamOptions {
  shellBefore: string
  shellAfter: string
  headHtml?: string
  headEnd?: number
  render: () => Promise<{ appHtml: string; stateJson: string }>
  deferreds?: DeferredChunk[]
  streamTimeout?: number
  nonce?: string
}

const encoder = new TextEncoder()

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Keep HTML parser control sequences inside the JS string, even in a nonce-bearing script.
function inlineString(value: string): string {
  return JSON.stringify(value).replace(/<(?=\/?script|!--)/gi, '\\u003c')
}

function buildChunkScript(id: string, html: string, nonceAttr: string): string {
  // The chunk becomes the placeholder's content. The placeholder itself stays
  // where the template put it, so whatever owns it (a conditional, a list row,
  // a component root) still owns what is streamed into it.
  // Only an unhydrated stream root holds a queue. Retain the actual nodes so
  // edits made before the client mounts survive, including multi-node chunks.
  return (
    `<script${nonceAttr}>(function(){` +
    `var e=document.getElementById(${inlineString(id)});` +
    `if(e){var t=document.createElement("template"),r=e.parentNode;` +
    `t.innerHTML=${inlineString(html)};` +
    `while(r&&!r.__geaDeferred)r=r.parentNode;` +
    `if(r)r.__geaDeferred.push([e.id,Array.from(t.content.childNodes)]);` +
    `e.textContent="";e.appendChild(t.content)}` +
    `})()</script>`
  )
}

export function createSSRStream(options: SSRStreamOptions): ReadableStream<Uint8Array> {
  const { shellBefore, shellAfter, headHtml, headEnd, render, deferreds } = options
  const timeout = options.streamTimeout ?? 10_000
  const nonceAttr = options.nonce ? ` nonce="${escapeAttr(options.nonce)}"` : ''

  return new ReadableStream({
    async start(controller) {
      // Chunk 1: shell with optional head injection — flushed immediately
      if (headHtml && headEnd !== undefined && headEnd >= 0) {
        const beforeHead = shellBefore.substring(0, headEnd)
        const afterHead = shellBefore.substring(headEnd)
        controller.enqueue(encoder.encode(beforeHead + headHtml + afterHead))
      } else {
        controller.enqueue(encoder.encode(shellBefore))
      }

      try {
        const { appHtml, stateJson } = await render()
        controller.enqueue(encoder.encode(appHtml))

        // Chunk 3: serialized state, the queue for deferred chunks, closing tags.
        // Both scripts still sit inside the mount point here, before shellAfter,
        // so no root ID assumptions or document-wide registry are needed. The
        // queue comes last: once it exists, the markup and the state before it
        // are complete, which is what an early `hydrate()` waits for.
        const state = stateJson !== '{}' ? `<script${nonceAttr}>window.__GEA_STATE__=${stateJson}</script>` : ''
        const queue = deferreds?.length
          ? `<script${nonceAttr}>document.currentScript.parentNode.__geaDeferred=[];document.currentScript.remove()</script>`
          : ''
        controller.enqueue(encoder.encode(state + queue + shellAfter))

        // Stream deferred content resolutions individually
        if (deferreds && deferreds.length > 0) {
          await Promise.all(
            deferreds.map(async (d) => {
              let timer: ReturnType<typeof setTimeout> | undefined
              try {
                const html = await Promise.race([
                  d.promise,
                  new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new Error('Deferred timed out')), timeout)
                  }),
                ])
                clearTimeout(timer)
                controller.enqueue(encoder.encode(buildChunkScript(d.id, html, nonceAttr)))
              } catch {
                clearTimeout(timer)
                // Timeout or error: fallback HTML remains in place
              }
            }),
          )
        }
      } catch (error) {
        controller.error(error)
        return
      }

      controller.close()
    },
  })
}
