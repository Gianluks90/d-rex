import assert from 'node:assert/strict'
import { splitPercentile, joinPercentile, unitsFaceValue } from '../src/components/sim/percentile.js'

for (let v = 1; v <= 100; v++) {
  const { tens, units } = splitPercentile(v)
  assert.ok(tens % 10 === 0 && tens >= 0 && tens <= 90, `decine valide per ${v}`)
  assert.ok(units >= 0 && units <= 9, `unità valide per ${v}`)
  assert.equal(joinPercentile(tens, units), v)
  // il d10 del tema registra lo "0" come faccia 10: leggere 10 o 0 deve dare lo stesso risultato
  assert.equal(joinPercentile(tens, unitsFaceValue(units)), v)
}
assert.deepEqual(splitPercentile(100), { tens: 0, units: 0 })
assert.deepEqual(splitPercentile(5), { tens: 0, units: 5 })
assert.deepEqual(splitPercentile(10), { tens: 10, units: 0 })
assert.deepEqual(splitPercentile(99), { tens: 90, units: 9 })
for (const bad of [0, 101, -1, 1.5, '7', NaN]) assert.throws(() => splitPercentile(bad), RangeError)
console.log('percentile: ok ✅')
