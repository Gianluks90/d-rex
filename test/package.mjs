import assert from 'node:assert/strict'
import { createThemePackage, parseThemePackage, sanitizeThemePackage, stringifyThemePackage, themePackageFileName, themePackageStyle, MAX_PACKAGE_CHARS } from '../src/components/themePackage.js'

const png = 'data:image/png;base64,iVBORw0KGgo='
const pkg = createThemePackage({ name: '  Emerald <b>Dice</b> ', author: 'Gian', color: '#2E8555', material: { preset: 'glass' }, bodies: { d20: png }, numbers: { color: '#FFFFFF' } })
assert.ok(!/[<>]/.test(pkg.name) && pkg.name.startsWith('Emerald')) // niente tag nel nome
assert.equal(pkg.color, '#2e8555'); assert.equal(pkg.material.preset, 'glass'); assert.equal(pkg.visibility, 'private')
assert.equal(themePackageFileName(pkg), 'emerald-bdice-b.dicetheme.json')
assert.deepEqual(themePackageStyle(pkg).material.opacity, 0.25)

// round trip
const back = parseThemePackage(stringifyThemePackage(pkg))
assert.ok(back.ok); assert.deepEqual(back.pkg, pkg)

// solo materiale: valido
assert.ok(createThemePackage({ name: 'Vetro', material: { preset: 'neon' } }))
// errori
assert.equal(parseThemePackage('{rotto').ok, false)
assert.equal(sanitizeThemePackage({ format: 'altro', version: 1, name: 'x', color: '#fff000' }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 99, name: 'x', color: '#ffffff' }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: '', color: '#ffffff' }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: 'vuoto' }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: 'x', bodies: { d99: png } }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: 'x', bodies: { d20: 'https://evil.example/x.png' } }).ok, false)
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: 'x', bodies: { d20: 'data:image/svg+xml;base64,AAAA' } }).ok, false)
// visibilità sconosciuta → private; materiale fuori scala → limitato
const odd = sanitizeThemePackage({ format: pkg.format, version: 1, name: 'x', visibility: 'boh', material: { metallic: 9 } })
assert.ok(odd.ok); assert.equal(odd.pkg.visibility, 'private'); assert.equal(odd.pkg.material.metallic, 1)
// troppo grande
const big = 'data:image/png;base64,' + 'A'.repeat(1_200_000)
const bodies = Object.fromEntries(['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'].map((t) => [t, big]))
assert.equal(sanitizeThemePackage({ format: pkg.format, version: 1, name: 'x', bodies }).ok, false)
assert.ok(MAX_PACKAGE_CHARS > 0)
console.log('package: ok ✅')
