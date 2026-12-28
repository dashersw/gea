import type { Expression, Statement } from '@babel/types'
import { t } from '../../utils/babel-interop.ts'

const SVG_TEMPLATE_ROOT_TAGS = new Set([
  'svg',
  'animate',
  'animatemotion',
  'animatetransform',
  'circle',
  'clippath',
  'defs',
  'ellipse',
  'feblend',
  'fecolormatrix',
  'fecomponenttransfer',
  'fecomposite',
  'feconvolvematrix',
  'fediffuselighting',
  'fedisplacementmap',
  'fedistantlight',
  'fedropshadow',
  'feflood',
  'fefunca',
  'fefuncb',
  'fefuncg',
  'fefuncr',
  'fegaussianblur',
  'feimage',
  'femerge',
  'femergenode',
  'femorphology',
  'feoffset',
  'fepointlight',
  'fespecularlighting',
  'fespotlight',
  'fetile',
  'feturbulence',
  'filter',
  'foreignobject',
  'g',
  'image',
  'line',
  'lineargradient',
  'marker',
  'mask',
  'metadata',
  'mpath',
  'path',
  'pattern',
  'polygon',
  'polyline',
  'radialgradient',
  'rect',
  'set',
  'stop',
  'symbol',
  'text',
  'textpath',
  'tspan',
  'use',
])

// MathML elements that only exist inside a `<math>`. A template that begins
// with one, a branch or a list row inside a formula, is parsed inside a
// `<math>`: an HTML parser on its own makes unknown HTML elements of them.
const MATHML_TEMPLATE_ROOT_TAGS = new Set([
  'annotation',
  'annotation-xml',
  'maction',
  'menclose',
  'merror',
  'mfenced',
  'mfrac',
  'mi',
  'mmultiscripts',
  'mn',
  'mo',
  'mover',
  'mpadded',
  'mphantom',
  'mprescripts',
  'mroot',
  'mrow',
  'ms',
  'mspace',
  'msqrt',
  'mstyle',
  'msub',
  'msubsup',
  'msup',
  'mtable',
  'mtd',
  'mtext',
  'mtr',
  'munder',
  'munderover',
  'semantics',
])

const NAMESPACES = { svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML' }

/** The element a template is parsed inside, when its root is not an HTML element. */
export type TemplateWrapper = 'svg' | 'math'

function rootTag(html: string): string | null {
  const match = /^<([A-Za-z][\w:-]*)[\s/>]/.exec(html.trimStart())
  return match ? match[1].toLowerCase() : null
}

export function templateWrapper(html: string): TemplateWrapper | undefined {
  const tag = rootTag(html)
  if (!tag) return undefined
  if (SVG_TEMPLATE_ROOT_TAGS.has(tag)) return 'svg'
  if (MATHML_TEMPLATE_ROOT_TAGS.has(tag)) return 'math'
  return undefined
}

function tagWrapper(tag: string): TemplateWrapper | undefined {
  const lower = tag.toLowerCase()
  if (SVG_TEMPLATE_ROOT_TAGS.has(lower)) return 'svg'
  if (MATHML_TEMPLATE_ROOT_TAGS.has(lower)) return 'math'
  return undefined
}

export function isSvgTemplateHtml(html: string): boolean {
  return templateWrapper(html) === 'svg'
}

function parseTinyTextElementHtml(html: string): { tag: string; text: string } | null {
  const match = /^<([a-z][\w:-]*)>([^<&]*)$/.exec(html)
  if (!match) return null
  return { tag: match[1], text: match[2] }
}

// Keep tiny elements on createElement and SVG roots in their own namespace.
// Other DOM templates can share one parser across all compiled modules.
export function canShareTemplateParser(html: string): boolean {
  return !parseTinyTextElementHtml(html) && !templateWrapper(html)
}

/**
 * Web HTML templates need only the cache variable. Inline a local parser
 * for targets that require it, including SVG roots and embedded output:
 *   let _tpl<N>_root = null
 *   function _tpl<N>_create() {
 *     const t = document.createElement('template')
 *     t.innerHTML = '<...>'
 *     return t.content.firstChild
 *   }
 */
export function emitTemplateDecl(html: string, tplName: string, shared = false): Statement[] {
  const tiny = parseTinyTextElementHtml(html)
  if (tiny) {
    const el = t.identifier('e')
    // An SVG element with only dynamic attributes (e.g. `<circle cx={..} r={..} />`
    // in a list) reaches here as a bare `<circle>`; createElement would make an
    // HTMLUnknownElement that never paints, so SVG tags take the SVG namespace.
    const foreign = tagWrapper(tiny.tag)
    const create = foreign
      ? t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createElementNS')), [
          t.stringLiteral(NAMESPACES[foreign]),
          t.stringLiteral(tiny.tag),
        ])
      : t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createElement')), [
          t.stringLiteral(tiny.tag),
        ])
    const body: Statement[] = [t.variableDeclaration('const', [t.variableDeclarator(el, create)])]
    if (tiny.text) {
      body.push(
        t.expressionStatement(
          t.assignmentExpression('=', t.memberExpression(el, t.identifier('textContent')), t.stringLiteral(tiny.text)),
        ),
      )
    }
    body.push(t.returnStatement(el))
    return [t.functionDeclaration(t.identifier(tplName + '_create'), [], t.blockStatement(body))]
  }

  const rootName = tplName + '_root'
  const createName = tplName + '_create'
  const cache = t.variableDeclaration('let', [
    t.variableDeclarator(t.identifier(rootName), shared ? null : t.nullLiteral()),
  ])
  if (shared) return [cache]
  const tl = t.identifier('t')
  const statements: Statement[] = [
    t.variableDeclaration('const', [
      t.variableDeclarator(
        tl,
        t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createElement')), [
          t.stringLiteral('template'),
        ]),
      ),
    ]),
  ]
  const wrapper = templateWrapper(html)
  if (wrapper) {
    const svg = t.identifier('s')
    statements.push(
      t.variableDeclaration('const', [
        t.variableDeclarator(
          svg,
          t.callExpression(t.memberExpression(t.identifier('document'), t.identifier('createElementNS')), [
            t.stringLiteral(NAMESPACES[wrapper]),
            t.stringLiteral(wrapper),
          ]),
        ),
      ]),
      t.expressionStatement(
        t.assignmentExpression('=', t.memberExpression(svg, t.identifier('innerHTML')), t.stringLiteral(html)),
      ),
      t.whileStatement(
        t.memberExpression(svg, t.identifier('firstChild')),
        t.blockStatement([
          t.expressionStatement(
            t.callExpression(
              t.memberExpression(t.memberExpression(tl, t.identifier('content')), t.identifier('appendChild')),
              [t.memberExpression(svg, t.identifier('firstChild'))],
            ),
          ),
        ]),
      ),
    )
  } else {
    statements.push(
      t.expressionStatement(
        t.assignmentExpression('=', t.memberExpression(tl, t.identifier('innerHTML')), t.stringLiteral(html)),
      ),
    )
  }
  statements.push(
    t.returnStatement(t.memberExpression(t.memberExpression(tl, t.identifier('content')), t.identifier('firstChild'))),
  )
  return [cache, t.functionDeclaration(t.identifier(createName), [], t.blockStatement(statements))]
}

export interface CachedTemplate {
  cache: t.Identifier
  parse: t.CallExpression
  target: t.MemberExpression
}

export function emitTemplateCloneExpression(tplName: string, html?: string, shared = false): Expression {
  return buildTemplateClone(tplName, html, shared).expression
}

// Keep the template and its clone target available to keyed rows. This also
// identifies HTML parsed by the shared web parser without inspecting output AST.
export function buildTemplateClone(
  tplName: string,
  html?: string,
  shared = false,
): { expression: Expression; template?: CachedTemplate } {
  if (html && parseTinyTextElementHtml(html))
    return { expression: t.callExpression(t.identifier(tplName + '_create'), []) }

  const parse =
    shared && html
      ? t.callExpression(t.identifier('parseTemplateRoot'), [t.stringLiteral(html)])
      : t.callExpression(t.identifier(tplName + '_create'), [])
  const cache = t.identifier(tplName + '_root')
  const lazyRoot = t.logicalExpression('||', cache, t.assignmentExpression('=', t.cloneNode(cache), parse))
  const target = t.memberExpression(lazyRoot, t.identifier('cloneNode'))
  return {
    expression: t.callExpression(target, [t.booleanLiteral(true)]),
    template: shared && html ? { cache, parse, target } : undefined,
  }
}
