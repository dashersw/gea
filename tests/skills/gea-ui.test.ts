import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { unit } from 'skillunit/node-test'
import { cn } from '../../packages/gea-ui/src/utils/cn'
import { readInterfaceSnippet, readObjectKeys, readStringUnion, readTypeAliasText, readValueExports } from './helpers'

const UI_SKILL = '.cursor/skills/gea-ui-components/SKILL.md'
const UI_REF = '.cursor/skills/gea-ui-components/reference.md'

const NON_COMPONENT_UI_EXPORTS = new Set(['ZagComponent', 'cn'])

describe('gea-ui-components skill & reference sync', () => {
  unit('ui-component-categories-parity', { target: `${UI_SKILL}#component-categories` }, (u) => {
    const exportedComponents = readValueExports('packages/gea-ui/src/index.ts').filter(
      (name) => !NON_COMPONENT_UI_EXPORTS.has(name),
    )
    const exportedSet = new Set(exportedComponents)
    assert.ok(exportedComponents.length >= 40)
    for (const name of exportedComponents) {
      assert.match(
        u.section.text,
        new RegExp(`\\b${name}\\b`),
        `@geajs/ui export \`${name}\` is missing from ${UI_SKILL}#component-categories`,
      )
    }

    // Reverse check: every component listed in the category lists under #component-categories must still be exported.
    const categoryListLines = u.section.text
      .split(/^### .+$/m)
      .slice(1)
      .map((sub) => sub.trim().split(/\n\s*\n/)[0] ?? '')
    assert.equal(categoryListLines.length, 3)
    const documented = [
      ...new Set(
        categoryListLines
          .map((line) => line.replace(/\b[A-Za-z]+\s*\((?!\+)/g, '('))
          .flatMap((line) => line.match(/\b[A-Za-z][A-Za-z0-9]*\b/g) ?? []),
      ),
    ]
    for (const name of documented) {
      assert.ok(
        exportedSet.has(name),
        `documented component \`${name}\` in ${UI_SKILL}#component-categories is not exported by @geajs/ui`,
      )
    }
    assert.deepEqual([...documented].sort(), [...exportedComponents].sort())
  })

  unit('ui-button-props', { target: `${UI_REF}#button` }, (u) => {
    const variants = readStringUnion('packages/gea-ui/src/components/button.tsx', 'ButtonVariant')
    const sizes = readStringUnion('packages/gea-ui/src/components/button.tsx', 'ButtonSize')
    const fmtUnion = (items: string[]) => `\`${items.map((v) => `'${v}'`).join(' | ')}\``

    u.syncTable({
      keyColumn: 'Prop',
      column: 'Type',
      values: {
        variant: fmtUnion(variants),
        size: fmtUnion(sizes),
      },
    })
  })

  unit('ui-badge-props', { target: `${UI_REF}#badge` }, (u) => {
    const variants = readObjectKeys('packages/gea-ui/src/components/badge.tsx', 'variants')
    u.syncTable({
      keyColumn: 'Prop',
      column: 'Type',
      values: {
        variant: `\`${variants.map((v) => `'${v}'`).join(' | ')}\``,
      },
    })
  })

  unit('ui-alert-props', { target: `${UI_REF}#alert` }, (u) => {
    const variants = readObjectKeys('packages/gea-ui/src/components/alert.tsx', 'variants')
    u.syncTable({
      keyColumn: 'Prop',
      column: 'Type',
      values: {
        variant: `\`${variants.map((v) => `'${v}'`).join(' | ')}\``,
      },
    })
  })

  unit('ui-spread-map-interface', { target: `${UI_REF}#spreadmap` }, (u) => {
    const raw = readInterfaceSnippet('packages/gea-ui/src/primitives/zag-component.ts', 'SpreadMap')
    const propsGetterType = readTypeAliasText('packages/gea-ui/src/primitives/zag-component.ts', 'PropsGetter')
    assert.ok(raw.includes('[selector: string]'))
    u.syncCodeBlock('ts', raw.replace('PropsGetter', propsGetterType))
  })

  unit('ui-cn-utility-example', { target: `${UI_REF}#cninputs` }, (u) => {
    const active = true
    const props = { class: 'px-6' }
    assert.equal(cn('px-4 py-2', active && 'bg-primary', props.class), 'py-2 bg-primary px-6')
    const [block] = u.section.codeBlocks('ts')
    assert.ok(block, 'expected ts code block under #cninputs')
    assert.ok(block.code.includes("import { cn } from '@geajs/ui'"))
    assert.ok(block.code.includes("cn('px-4 py-2', active && 'bg-primary', props.class)"))
  })
})
