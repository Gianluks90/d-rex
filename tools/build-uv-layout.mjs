// Genera il layout UV "papercraft" dei dadi: ogni dado viene SVOLTO come un modello di carta.
// Le facce restano collegate lungo alcuni spigoli (piegature), così il disegno può continuare da una faccia all'adiacente.
//
// Passi per ogni dado:
//  1. dal collider a bassa risoluzione si ricavano le "placche" (le facce piane) e i loro spigoli condivisi;
//  2. si cerca uno sviluppo (albero di piegature) senza sovrapposizioni e il più compatto possibile;
//  3. ogni triangolo della mesh visiva (bevel compresi) è assegnato alla placca con normale più simile
//     e proiettato con la trasformazione rigida di quella placca;
//  4. l'intero sviluppo è scalato per stare nell'atlas quadrato.
//
// Uso: node tools/build-uv-layout.mjs [tema]   (legge themes/<tema>/theme.config.json, scrive themes/<tema>/layout.json)
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const themeName = process.argv[2] || 'default'
const dir = path.join(root, 'public/assets/d-rex/themes', themeName)
const config = JSON.parse(fs.readFileSync(path.join(dir, 'theme.config.json'), 'utf8'))
const theme = JSON.parse(fs.readFileSync(path.join(dir, config.meshFile), 'utf8'))

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a) => Math.sqrt(dot(a, a))
const norm = (a) => mul(a, 1 / (len(a) || 1))
const pts = (arr, s = [1, 1, 1]) => {
  const out = []
  for (let i = 0; i < arr.length; i += 3) out.push([arr[i] * s[0], arr[i + 1] * s[1], arr[i + 2] * s[2]])
  return out
}
const mulberry32 = (a) => () => {
  a |= 0; a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']
const MARGIN = 0.03
const out = { version: 2, kind: 'papercraft', dice: {} }

// ---------- 1. placche e adiacenze ----------
function buildPlates(type) {
  const c = theme.meshes.find((m) => m.name === `${type}_collider`)
  const P = pts(c.positions, c.scaling || [1, 1, 1])
  const map = theme.colliderFaceMap[type]
  const tris = []
  for (let t = 0; t < c.indices.length / 3; t++) {
    const [a, b, d] = [0, 1, 2].map((k) => P[c.indices[t * 3 + k]])
    let n = norm(cross(sub(b, a), sub(d, a)))
    if (dot(n, a) < 0) n = mul(n, -1)
    tris.push({ n, v: [a, b, d], value: map[t] })
  }
  const list = []
  for (const t of tris) {
    const p = list.find((q) => q.value === t.value && dot(q.n, t.n) > 0.999)
    if (p) p.v.push(...t.v)
    else list.push({ value: t.value, n: t.n, v: [...t.v] })
  }
  for (const p of list) {
    const uniq = []
    for (const v of p.v) if (!uniq.some((u) => len(sub(u, v)) < 1e-4)) uniq.push(v)
    p.center = mul(uniq.reduce(add, [0, 0, 0]), 1 / uniq.length)
    p.origin = mul(p.n, dot(p.n, p.center)) // baricentro proiettato sul piano
    // ordina i vertici attorno al centro (antiorario visto da fuori)
    const ref = norm(sub(uniq[0], p.center))
    const side = norm(cross(p.n, ref))
    uniq.sort((x, y) => {
      const ax = Math.atan2(dot(sub(x, p.center), side), dot(sub(x, p.center), ref))
      const ay = Math.atan2(dot(sub(y, p.center), side), dot(sub(y, p.center), ref))
      return ax - ay
    })
    p.v = uniq
  }
  // spigoli condivisi: due vertici in comune e consecutivi
  const same = (a, b) => len(sub(a, b)) < 1e-4
  list.forEach((p, i) => {
    p.adj = []
    list.forEach((q, j) => {
      if (i === j) return
      for (let k = 0; k < p.v.length; k++) {
        const a = p.v[k], b = p.v[(k + 1) % p.v.length]
        for (let m = 0; m < q.v.length; m++) {
          const c2 = q.v[m], d2 = q.v[(m + 1) % q.v.length]
          if ((same(a, d2) && same(b, c2)) || (same(a, c2) && same(b, d2))) p.adj.push({ to: j, a, b })
        }
      }
    })
  })
  return list
}

// ---------- 2. sviluppo (net) ----------
// ogni placca ha un riferimento piano locale (ex, ey) e una trasformazione rigida 2D: x2 = a2 + e2*lx + m2*ly
function frameOfRoot(p) {
  const far = p.v.reduce((best, x) => (len(sub(x, p.center)) > len(sub(best, p.center)) + 1e-6 ? x : best), p.v[0])
  let up = sub(far, p.center)
  up = norm(sub(up, mul(p.n, dot(up, p.n))))
  return { o: p.origin, ex: norm(cross(up, p.n)), ey: up, a2: [0, 0], e2: [1, 0], m2: [0, 1] }
}
const to2D = (f, x) => {
  const d = sub(x, f.o)
  const lx = dot(d, f.ex), ly = dot(d, f.ey)
  return [f.a2[0] + f.e2[0] * lx + f.m2[0] * ly, f.a2[1] + f.e2[1] * lx + f.m2[1] * ly]
}

function childFrame(parent, parentFrame, child, edge) {
  const { a, b } = edge
  const a2 = to2D(parentFrame, a), b2 = to2D(parentFrame, b)
  const e2v = [b2[0] - a2[0], b2[1] - a2[1]]
  const l = Math.hypot(...e2v)
  const e2 = [e2v[0] / l, e2v[1] / l]
  let m2 = [-e2[1], e2[0]]
  const pc = to2D(parentFrame, parent.origin)
  if ((pc[0] - a2[0]) * m2[0] + (pc[1] - a2[1]) * m2[1] > 0) m2 = [-m2[0], -m2[1]] // lontano dal genitore
  const ex = norm(sub(b, a))
  let ey = sub(child.center, a)
  ey = norm(sub(ey, mul(ex, dot(ey, ex))))
  ey = norm(sub(ey, mul(child.n, dot(ey, child.n))))
  return { o: a, ex, ey, a2, e2, m2 }
}

function polygon2D(p, f) {
  return p.v.map((x) => to2D(f, x))
}

// due poligoni convessi si sovrappongono (oltre il semplice contatto)?
function overlaps(A, B) {
  const axes = (poly) => poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length]
    const e = [q[0] - p[0], q[1] - p[1]]
    const l = Math.hypot(...e) || 1
    return [-e[1] / l, e[0] / l]
  })
  for (const ax of [...axes(A), ...axes(B)]) {
    const pa = A.map((p) => p[0] * ax[0] + p[1] * ax[1]), pb = B.map((p) => p[0] * ax[0] + p[1] * ax[1])
    const gap = Math.max(Math.min(...pb) - Math.max(...pa), Math.min(...pa) - Math.max(...pb))
    if (gap >= -1e-4) return false // separati o solo a contatto
  }
  return true
}

function bbox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const poly of polys) for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }
}

function findNet(list, attempts = 4000) {
  let best = null
  for (let seed = 1; seed <= attempts; seed++) {
    const rnd = mulberry32(seed)
    const rootIdx = Math.floor(rnd() * list.length)
    const frames = new Map([[rootIdx, frameOfRoot(list[rootIdx])]])
    const polys = new Map([[rootIdx, polygon2D(list[rootIdx], frames.get(rootIdx))]])
    const joins = []
    let ok = true
    while (frames.size < list.length) {
      const cands = []
      for (const i of frames.keys()) for (const e of list[i].adj) if (!frames.has(e.to)) cands.push({ from: i, e })
      if (!cands.length) { ok = false; break }
      // proviamo i candidati in ordine casuale finché uno non si sovrappone a nulla
      let placed = false
      while (cands.length && !placed) {
        const k = Math.floor(rnd() * cands.length)
        const { from, e } = cands.splice(k, 1)[0]
        if (frames.has(e.to)) continue
        const f = childFrame(list[from], frames.get(from), list[e.to], e)
        const poly = polygon2D(list[e.to], f)
        if ([...polys.values()].some((q) => overlaps(poly, q))) continue
        frames.set(e.to, f); polys.set(e.to, poly); joins.push([from, e.to]); placed = true
      }
      if (!placed) { ok = false; break }
    }
    if (!ok) continue
    const bb = bbox([...polys.values()])
    const score = Math.max(bb.w, bb.h) + 0.001 * Math.min(bb.w, bb.h) // l'atlas è quadrato: conta il lato maggiore
    if (!best || score < best.score) best = { score, frames, polys, joins, bb }
  }
  if (!best) throw new Error('nessuno sviluppo senza sovrapposizioni trovato')
  return best
}

// ---------- 3-4. UV ----------
for (const type of TYPES) {
  const list = buildPlates(type)
  const net = findNet(list)
  const vis = theme.meshes.find((m) => m.name === type)
  const VP = pts(vis.positions, vis.scaling || [1, 1, 1])
  const idx = vis.indices

  // bevel compresi: assegna ogni triangolo visivo a una placca
  list.forEach((p) => (p.tris = []))
  const nTri = idx.length / 3
  for (let t = 0; t < nTri; t++) {
    const a = VP[idx[t * 3]], b = VP[idx[t * 3 + 1]], c = VP[idx[t * 3 + 2]]
    let n = norm(cross(sub(b, a), sub(c, a)))
    const cen = mul(add(add(a, b), c), 1 / 3)
    if (dot(n, cen) < 0) n = mul(n, -1)
    let best = null, bestScore = -Infinity
    for (const p of list) {
      const score = dot(n, p.n) - 0.05 * Math.abs(dot(sub(cen, p.origin), p.n))
      if (score > bestScore) { bestScore = score; best = p }
    }
    best.tris.push(t)
  }

  // ingombro reale (con i bevel) per scalare lo sviluppo nell'atlas
  const raw = [] // [plateIdx, vertex, [x,y]]
  list.forEach((p, i) => {
    const f = net.frames.get(i)
    for (const t of p.tris) for (let k = 0; k < 3; k++) raw.push(to2D(f, VP[idx[t * 3 + k]]))
  })
  const allBB = bbox([raw, ...net.polys.values()])
  const scale = (1 - 2 * MARGIN) / Math.max(allBB.w, allBB.h)
  const ox = 0.5 - ((allBB.x0 + allBB.x1) / 2) * scale
  const oy = 0.5 - ((allBB.y0 + allBB.y1) / 2) * scale
  const toUV = (f, x) => {
    const q = to2D(f, x)
    return [q[0] * scale + ox, q[1] * scale + oy]
  }

  const src = [], uvs = [], newIdx = []
  const key = new Map()
  list.forEach((p, i) => {
    const f = net.frames.get(i)
    for (const t of p.tris) for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k]
      const kk = `${vi}|${i}`
      if (!key.has(kk)) {
        key.set(kk, src.length)
        src.push(vi)
        uvs.push(...toUV(f, VP[vi]))
      }
      newIdx.push(key.get(kk))
    }
  })

  const r5 = (x) => +x.toFixed(5)
  const plates = list.map((p, i) => {
    const f = net.frames.get(i)
    const hull = p.v.map((v) => toUV(f, v))
    const label = [hull.reduce((a, h) => a + h[0], 0) / hull.length, hull.reduce((a, h) => a + h[1], 0) / hull.length]
    // il numero guarda verso il vertice più lontano dal centro (come "punta in alto" sul dado)
    const far = hull.reduce((b, h) => (Math.hypot(h[0] - label[0], h[1] - label[1]) > Math.hypot(b[0] - label[0], b[1] - label[1]) + 1e-6 ? h : b), hull[0])
    const rot = Math.atan2(far[0] - label[0], far[1] - label[1])
    const plate = { value: p.value, label: label.map(r5), rot: r5(rot), hull: hull.map((h) => h.map(r5)), triangles: p.tris.length }
    if (type === 'd4') {
      // tre numeri agli angoli: valore del vertice = valore della faccia opposta, orientati verso il vertice
      plate.corners = p.v.map((v, k) => {
        const opp = list.find((q) => q !== p && !q.v.some((w) => len(sub(w, v)) < 1e-4))
        const du = hull[k][0] - label[0], dv = hull[k][1] - label[1]
        return { value: opp.value, pos: [label[0] + du * 0.58, label[1] + dv * 0.58].map(r5), rot: r5(Math.atan2(du, dv)) }
      })
    }
    return plate
  })

  out.dice[type] = { src, uvs: uvs.map(r5), indices: newIdx, plates, joins: net.joins }
  const aspect = (allBB.w / allBB.h).toFixed(2)
  console.log(`${type.padEnd(5)} placche ${String(list.length).padStart(2)}  piegature ${net.joins.length}  triangoli ${nTri}  ingombro ${aspect}:1`)
}

fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(out))
console.log(`scritto ${path.join(dir, 'layout.json')} (${(fs.statSync(path.join(dir, 'layout.json')).size / 1024).toFixed(0)} KB)`)
