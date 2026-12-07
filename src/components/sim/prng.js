// PRNG con seed: serve perché ogni client deve poter ricostruire lo stesso lancio.
// Niente Math.random e niente funzioni trigonometriche qui dentro.

// mulberry32: piccolo, veloce, riproducibile ovunque (usa solo operazioni intere a 32 bit).
export function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Ricava un seed indipendente per l'i-esimo elemento (es. il dado i) dal seed del tiro.
export function deriveSeed(seed, index) {
  let h = ((seed >>> 0) ^ Math.imul(index + 0x9e3779b9, 0x85ebca6b)) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

// Un seed casuale "vero" per chi avvia il tiro (host o giocatore). Gli altri lo ricevono via rete.
export function newRollSeed() {
  const c = globalThis.crypto
  if (c?.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0]
  return (Math.random() * 4294967296) >>> 0
}

export const lerp = (a, b, alpha) => a * (1 - alpha) + b * alpha
