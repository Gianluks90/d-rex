// Quale faccia è rivolta verso l'alto, e quale normale ha la faccia di un certo valore.
// Serve per due cose: leggere il risultato di una simulazione senza Babylon (test),
// e più avanti calcolare la rotazione "shiftRot" che porta il valore deciso in alto.
//
// Il valore si legge come in Dice.getRollResult: un raggio dal centro del dado verso l'alto
// (verso il basso per il d4) colpisce una faccia del collider; colliderFaceMap[tipo][indiceTriangolo]
// dà il valore.

import { quatMul, quatFromAxisAngle, quatFromTo } from './quat.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a) => {
  const l = Math.sqrt(dot(a, a)) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

// ruota il vettore v con il quaternione q = [x, y, z, w] (formula standard, come in Babylon)
export function rotate(q, v) {
  const [x, y, z, w] = q
  const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1
  const qx = x / l, qy = y / l, qz = z / l, qw = w / l
  // t = 2 * cross(q.xyz, v); v' = v + w*t + cross(q.xyz, t)
  const tx = 2 * (qy * v[2] - qz * v[1])
  const ty = 2 * (qz * v[0] - qx * v[2])
  const tz = 2 * (qx * v[1] - qy * v[0])
  return [
    v[0] + qw * tx + (qy * tz - qz * ty),
    v[1] + qw * ty + (qz * tx - qx * tz),
    v[2] + qw * tz + (qx * ty - qy * tx),
  ]
}

/**
 * @param {object} collider  { positions:number[], indices:number[], scaling:number[] }
 * @param {object|Array} faceMap  colliderFaceMap[tipo]: indiceTriangolo -> valore
 * @param {{ faceDown?: boolean }} [opts] il d4 si legge sulla faccia in basso
 */
export function buildFaceTable(collider, faceMap, { faceDown = false } = {}) {
  const s = collider.scaling || [1, 1, 1]
  const P = []
  for (let i = 0; i < collider.positions.length; i += 3) {
    P.push([collider.positions[i] * s[0], collider.positions[i + 1] * s[1], collider.positions[i + 2] * s[2]])
  }
  const faces = []
  for (let t = 0; t < collider.indices.length / 3; t++) {
    const a = P[collider.indices[t * 3]]
    const b = P[collider.indices[t * 3 + 1]]
    const c = P[collider.indices[t * 3 + 2]]
    let n = norm(cross(sub(b, a), sub(c, a)))
    let h = dot(n, a)
    if (h < 0) {
      n = [-n[0], -n[1], -n[2]]
      h = -h
    }
    faces.push({ n, h, v: [a, b, c], value: faceMap[t] ?? faceMap[String(t)] })
  }
  const byValue = new Map()
  faces.forEach((f, i) => {
    if (!byValue.has(f.value)) byValue.set(f.value, [])
    byValue.get(f.value).push(i)
  })
  // vertici unici (nel collider i vertici sono duplicati per faccia)
  const verts = []
  for (const p of P) if (!verts.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-4)) verts.push(p)
  const radius = Math.max(...verts.map((p) => Math.sqrt(dot(p, p))))
  return { faces, byValue, faceDown, verts, radius }
}

// indice del triangolo colpito dal raggio che parte dal centro verso l'alto (o il basso)
export function topFaceIndex(table, q) {
  const dir = table.faceDown ? [0, -1, 0] : [0, 1, 0]
  let best = -1
  let bestT = Infinity
  table.faces.forEach((f, i) => {
    const n = rotate(q, f.n)
    const dn = dot(n, dir)
    if (dn > 1e-9) {
      const t = f.h / dn
      if (t < bestT) {
        bestT = t
        best = i
      }
    }
  })
  return best
}

export const topValue = (table, q) => table.faces[topFaceIndex(table, q)]?.value

// normale (nello spazio del dado) di una faccia con quel valore
export const normalOfValue = (table, value) => {
  const idx = table.byValue.get(value)?.[0]
  return idx === undefined ? null : table.faces[idx].n
}

// --- rotazione sul valore deciso ---------------------------------------------------------
// Il dado si è fermato mostrando `currentValue` in alto, ma vogliamo mostrare `targetValue`.
// Cerchiamo una rotazione s (nello spazio del dado) tale che s * n_target = n_current e che sia
// una SIMMETRIA del dado: così, ruotando solo la mesh visiva di s, la fisica resta identica.
// La mesh mostrata ha orientamento q * s (q = orientamento del corpo fisico).

function maxDeviation(table, s) {
  let worst = 0
  for (const v of table.verts) {
    const p = rotate(s, v)
    let best = Infinity
    for (const w of table.verts) {
      const d = Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2])
      if (d < best) best = d
    }
    if (best > worst) worst = best
  }
  return worst
}

// componente di v nel piano perpendicolare a n (con n unitario)
const inPlane = (v, n) => {
  const k = dot(v, n)
  return [v[0] - n[0] * k, v[1] - n[1] * k, v[2] - n[2] * k]
}

/**
 * @returns {{ q:number[], ok:boolean, error:number }}  q = rotazione s; ok=false se non si è trovata una simmetria
 */
export function shiftForValue(table, currentValue, targetValue) {
  const identity = { q: [0, 0, 0, 1], ok: true, error: 0 }
  if (currentValue === targetValue) return identity
  const fi = table.byValue.get(targetValue)?.[0]
  const ti = table.byValue.get(currentValue)?.[0]
  if (fi === undefined || ti === undefined) return { q: [0, 0, 0, 1], ok: false, error: Infinity }

  const from = table.faces[fi] // faccia che vogliamo in alto
  const to = table.faces[ti] // faccia che oggi è in alto
  const r1 = quatFromTo(from.n, to.n)
  const tol = table.radius * (table.tolerance ?? 0.05)

  let best = { q: r1, ok: false, error: maxDeviation(table, r1) }
  if (best.error <= tol) best.ok = true

  // proviamo a far combaciare ogni vertice della faccia "from" con ogni vertice della faccia "to"
  const centerFrom = [from.n[0] * from.h, from.n[1] * from.h, from.n[2] * from.h]
  const centerTo = [to.n[0] * to.h, to.n[1] * to.h, to.n[2] * to.h]
  for (const vf of from.v) {
    const u0 = inPlane(rotate(r1, sub(vf, centerFrom)), to.n)
    const ul = Math.sqrt(dot(u0, u0))
    if (ul < 1e-6) continue
    for (const vt of to.v) {
      const w = inPlane(sub(vt, centerTo), to.n)
      const wl = Math.sqrt(dot(w, w))
      if (wl < 1e-6) continue
      const c = cross(u0, w)
      const phi = Math.atan2(dot(c, to.n), dot(u0, w))
      const s = quatMul(quatFromAxisAngle(to.n, phi), r1)
      const err = maxDeviation(table, s)
      if (err < best.error) best = { q: s, ok: err <= tol, error: err }
    }
  }
  return best
}

// il valore "10" di un d10 (o "100" di un d100) nel tema è registrato come 0
export function resolveTargetValue(table, value) {
  if (table.byValue.has(value)) return value
  if ((value === 10 || value === 100) && table.byValue.has(0)) return 0
  return undefined
}
