// Verifica il layout UV "a facce piatte": copertura, limiti, orientamento e distorsione.
import fs from 'fs'
import path from 'path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'public/assets/d-rex/themes/flat')
const config = JSON.parse(fs.readFileSync(path.join(dir, 'theme.config.json'), 'utf8'))
const theme = JSON.parse(fs.readFileSync(path.join(dir, config.meshFile), 'utf8'))
const layout = JSON.parse(fs.readFileSync(path.join(dir, 'layout.json'), 'utf8'))
const expectedPlates = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 10 }

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a) => Math.sqrt(dot(a, a))

let failures = 0
const check = (cond, msg) => { if (!cond) { failures++; console.log('❌', msg) } }

console.log('Tipo   placche  tri  uv-fuori  facce-sovrapposte  tri-speculari  stiramento(max/min)')
for (const [type, L] of Object.entries(layout.dice)) {
  const vis = theme.meshes.find((m) => m.name === type)
  const P = (i) => [vis.positions[i * 3], vis.positions[i * 3 + 1], vis.positions[i * 3 + 2]]
  if (type === 'd4') for (const p of L.plates) check(p.corners?.length === 3 && p.corners.every((c) => c.value >= 1 && c.value <= 4), 'd4: servono 3 numeri agli angoli di ogni faccia')
  check(L.plates.length === expectedPlates[type], `${type}: ${L.plates.length} placche invece di ${expectedPlates[type]}`)
  // tutti i triangoli presenti
  check(L.indices.length === vis.indices.length, `${type}: triangoli persi`)
  // uv dentro [0,1]
  let outside = 0
  for (const x of L.uvs) if (x < 0 || x > 1) outside++
  check(outside === 0, `${type}: ${outside} coordinate UV fuori da [0,1]`)
  // sviluppo: collegato (N-1 piegature) e facce senza sovrapposizioni
  check(L.joins.length === L.plates.length - 1, `${type}: ${L.joins.length} piegature per ${L.plates.length} facce`)
  const seen = new Set([0]); let grew = true
  while (grew) { grew = false; for (const [a, b] of L.joins) { if (seen.has(a) !== seen.has(b)) { seen.add(a); seen.add(b); grew = true } } }
  check(seen.size === L.plates.length, `${type}: sviluppo non connesso`)
  const poly = (p) => { const [cx, cy] = p.label; return [...p.hull].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)) }
  const sep = (A, B) => { for (const P of [A, B]) for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length], e = [q[0] - P[i][0], q[1] - P[i][1]], l = Math.hypot(...e), ax = [-e[1] / l, e[0] / l]; const pa = A.map((v) => v[0] * ax[0] + v[1] * ax[1]), pb = B.map((v) => v[0] * ax[0] + v[1] * ax[1]); if (Math.max(Math.min(...pb) - Math.max(...pa), Math.min(...pa) - Math.max(...pb)) >= -5e-4) return true } return false }
  let overlap = 0
  for (let i = 0; i < L.plates.length; i++) for (let j = i + 1; j < L.plates.length; j++) if (!sep(poly(L.plates[i]), poly(L.plates[j]))) overlap++
  check(overlap === 0, `${type}: facce sovrapposte nello sviluppo`)
  // ogni uv dentro la propria cella: lo verifichiamo per i triangoli di ciascuna placca (stessa ordine di costruzione)
  let wrongWinding = 0, minRatio = Infinity, maxRatio = 0
  for (let t = 0; t < L.indices.length / 3; t++) {
    const ids = [0, 1, 2].map((k) => L.indices[t * 3 + k])
    const p = ids.map((i) => P(L.src[i]))
    const uv = ids.map((i) => [L.uvs[i * 2], L.uvs[i * 2 + 1]])
    const n = cross(sub(p[1], p[0]), sub(p[2], p[0]))
    const area3 = len(n) / 2
    const cen = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3)
    const outward = dot(n, cen) >= 0 ? 1 : -1
    // area UV con segno: positiva se antioraria nel piano (u,v)
    const area2 = ((uv[1][0] - uv[0][0]) * (uv[2][1] - uv[0][1]) - (uv[2][0] - uv[0][0]) * (uv[1][1] - uv[0][1])) / 2
    // la tripla (u,v,n) è destrorsa: guardando da fuori, l'ordine 3D "outward" deve essere antiorario anche in UV
    if (area2 * outward <= 0 && area3 > 1e-9 && Math.abs(area2) > 1e-9) wrongWinding++
    if (area3 > 1e-7 && Math.abs(area2) > 1e-9) {
      const r = Math.abs(area2) / area3
      minRatio = Math.min(minRatio, r); maxRatio = Math.max(maxRatio, r)
    }
  }
  check(wrongWinding === 0, `${type}: ${wrongWinding} triangoli speculari (numeri al contrario)`)
  const stretch = maxRatio / minRatio
  console.log(`${type.padEnd(5)} ${String(L.plates.length).padStart(7)} ${String(L.indices.length / 3).padStart(4)} ${String(outside).padStart(9)} ${String(overlap).padStart(18)} ${String(wrongWinding).padStart(14)} ${stretch.toFixed(2).padStart(14)}`)
  check(stretch < 4, `${type}: stiramento eccessivo (${stretch.toFixed(2)})`)
}
console.log(failures ? `\n${failures} controlli falliti ❌` : '\nLayout ok ✅')
process.exit(failures ? 1 : 0)
