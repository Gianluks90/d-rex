import assert from 'node:assert/strict'
import { sanitizeStyle, parseStyleJson, STYLE_PRESETS, sanitizeCustomTheme, sanitizeMaterial, MATERIAL_PRESETS } from '../src/components/style.js'

const base = sanitizeStyle(STYLE_PRESETS.ruby)
assert.equal(base.themeColor, '#c0262d')
// roba malevola o rotta torna ai valori di fallback
const bad = sanitizeStyle({ theme: '../../x', themeColor: 'red; drop', name: 'x'.repeat(100), effects: { crit: 'javascript:1', fumble: null } })
assert.equal(bad.theme, 'default'); assert.equal(bad.themeColor, '#2e8555')
assert.equal(bad.name.length, 24); assert.equal(bad.effects.fumble, null); assert.equal(bad.effects.crit, '#ffd54a')
assert.equal(sanitizeStyle(undefined).themeColor, '#2e8555')
assert.equal(sanitizeStyle({ themeColor: '#ABCDEF' }).themeColor, '#abcdef')
// parser dell'editor
assert.equal(parseStyleJson('{').ok, false)
assert.equal(parseStyleJson('[]').ok, false)
assert.equal(parseStyleJson('{"themeColor":"blu"}').ok, false)
assert.equal(parseStyleJson('{"theme":"altro"}').ok, false)
const good = parseStyleJson('{"name":"Test","themeColor":"#112233","effects":{"crit":null}}')
assert.ok(good.ok); assert.equal(good.style.effects.crit, null)
// temi dipinti dai giocatori
assert.equal(sanitizeStyle({ theme: 'u1-abcd' }, undefined, ['u1-abcd']).theme, 'u1-abcd')
assert.equal(sanitizeStyle({ theme: 'u1-abcd' }).theme, 'default')
assert.ok(parseStyleJson('{"theme":"u1-abcd"}', ['u1-abcd']).ok)
assert.equal(parseStyleJson('{"theme":"u1-abcd"}').ok, false)
const img = 'data:image/webp;base64,AAAA'
assert.ok(sanitizeCustomTheme({ bodies: { d20: img }, numbers: { color: '#FFFFFF' } }).ok)
assert.equal(sanitizeCustomTheme({ bodies: { d20: img }, numbers: { color: null } }).theme.numbers.color, null)
for (const bad of [null, {}, { bodies: {} }, { bodies: { d7: img } }, { bodies: { d20: 'http://evil/x.png' } }, { bodies: { d20: 'data:text/html;base64,AAAA' } }, { bodies: { d20: 'data:image/png;base64,' + 'A'.repeat(1300000) } }, { bodies: { d20: 'data:image/svg+xml;base64,AAAA' } }]) {
  assert.equal(sanitizeCustomTheme(bad).ok, false)
}
// materiali
assert.equal(sanitizeMaterial(undefined), null)
assert.equal(sanitizeMaterial({ preset: 'opaque' }), null)
const glass = sanitizeMaterial({ preset: 'glass' })
assert.equal(glass.opacity, 0.25); assert.equal(glass.preset, 'glass')
const wild = sanitizeMaterial({ opacity: -5, metallic: 99, roughness: 'x', emissive: NaN })
assert.ok(wild.opacity >= 0.2 && wild.metallic <= 1 && wild.roughness >= 0.05 && wild.emissive >= 0 && wild.preset === 'custom')
assert.equal(sanitizeMaterial({ metallic: 0.33 }).metallic, 0.35) // passi da 0.05
assert.deepEqual(sanitizeStyle({ material: { preset: 'metal' } }).material.metallic, 1)
assert.equal(sanitizeStyle({}).material, null)
assert.equal(parseStyleJson('{"material":{"opacity":3}}').ok, false)
assert.ok(parseStyleJson('{"material":{"preset":"neon"}}').ok)
for (const k of Object.keys(MATERIAL_PRESETS)) assert.ok(k === 'opaque' ? sanitizeMaterial({ preset: k }) === null : sanitizeMaterial({ preset: k }).preset === k)
console.log('style: ok ✅')
