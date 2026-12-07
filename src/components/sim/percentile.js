// d100 "coppia": due dadi fisici, come al tavolo.
//   - dado delle decine (d100): facce 00, 10, 20 … 90
//   - dado delle unità (d10):  facce 0 … 9 (il "0" è la faccia "10" del tema)
// Convenzione: 00 + 0 = 100.

/** valore 1..100 -> { tens: 0..90 (multiplo di 10), units: 0..9 } */
export function splitPercentile(value) {
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new RangeError(`d100: the value must be an integer between 1 and 100, got ${value}`)
  }
  const v = value === 100 ? 0 : value
  return { tens: Math.floor(v / 10) * 10, units: v % 10 }
}

/** valori letti dai due dadi (decine 0..90, unità 0..9 oppure 10 per la faccia "0") -> 1..100 */
export function joinPercentile(tens, units) {
  const total = (tens % 100) + (units % 10)
  return total === 0 ? 100 : total
}

/** valore delle unità -> valore da far apparire sul d10 del tema (la faccia "0" è registrata come 10) */
export const unitsFaceValue = (units) => (units === 0 ? 10 : units)
