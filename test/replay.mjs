// Test: il replay atterra sul valore deciso e rispetta il protocollo del buffer.
// Uso: node test/replay.mjs [seed-per-tipo]
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { fileURLToPath } from 'url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
globalThis.require = createRequire(import.meta.url)
globalThis.__dirname = path.join(root, 'src/ammo')
globalThis.__filename = path.join(root, 'src/ammo/ammo.wasm.es.js')

const { default: AmmoJS } = await import('../src/ammo/ammo.wasm.es.js')
const { createDiceSim } = await import('../src/components/sim/diceSim.js')
const { topValue, resolveTargetValue } = await import('../src/components/sim/faces.js')
const { splitPercentile, joinPercentile, unitsFaceValue } = await import('../src/components/sim/percentile.js')
const { buildTables, prepareReplay, writeReplayFrame } = await import('../src/components/sim/replay.js')

const Ammo = await new AmmoJS({ wasmBinary: fs.readFileSync(path.join(root, 'public/assets/d-rex/ammo/ammo.wasm.wasm')) })
const theme = JSON.parse(fs.readFileSync(path.join(root, 'public/assets/d-rex/themes/default/default.json'), 'utf8'))
const colliders = theme.meshes.filter((m) => m.name.includes('collider'))
const faceData = { colliderFaceMap: theme.colliderFaceMap, d4FaceDown: true }
const tables = buildTables(colliders, faceData)
const sim = createDiceSim({ Ammo, colliders })

const perType = Number(process.argv[2] || 40)
let failures = 0

// "gioca" il replay come farebbe il worker fisico e ritorna le pose finali mostrate
function play(replay) {
  const buf = new Float32Array(8000)
  const shown = {}
  const asleep = new Set()
  let frames = 0
  while (frames < 5000) {
    const done = writeReplayFrame(replay, 1000 / 60, buf)
    frames++
    const n = buf[0]
    for (let i = 0; i < n; i++) {
      const b = i * 8 + 1
      const id = buf[b]
      if (buf[b + 1] === -1) asleep.add(id)
      else shown[id] = [buf[b + 4], buf[b + 5], buf[b + 6], buf[b + 7]]
    }
    if (done) break
  }
  return { shown, asleep, frames }
}

console.log('Tipo   tiri  valori  riusciti  senza-simmetria  non-letti')
for (const type of ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']) {
  const table = tables[type]
  const values = [...table.byValue.keys()]
  let tries = 0, good = 0, noSym = 0, mismatch = 0
  for (let s = 0; s < perType; s++) {
    for (const v of values) {
      const wanted = type === 'd100' ? v : (v === 0 ? 10 : v)
      const replay = prepareReplay({ sim, tables, seed: 7000 + s, dice: [{ id: 1, sides: Number(type.slice(1)), value: wanted, index: 0 }] })
      tries++
      if (!replay.dice[0].ok) noSym++
      const { shown, asleep } = play(replay)
      const read = topValue(table, shown[1])
      if (read === v && asleep.has(1)) good++
      else mismatch++
    }
  }
  if (good !== tries) failures++
  console.log(`${type.padEnd(5)} ${String(tries).padStart(5)} ${String(values.length).padStart(7)} ${String(good).padStart(9)} ${String(noSym).padStart(16)} ${String(mismatch).padStart(10)}`)
}

// tiro misto, più dadi insieme
const mix = [
  { sides: 20, value: 17 }, { sides: 20, value: 1 }, { sides: 6, value: 4 }, { sides: 4, value: 3 },
  { sides: 10, value: 10 }, { sides: 12, value: 12 }, { sides: 8, value: 5 },
].map((d, i) => ({ ...d, id: i, index: i }))
let mixGood = 0, mixTotal = 0
for (let s = 0; s < 30; s++) {
  const replay = prepareReplay({ sim, tables, seed: 90000 + s, dice: mix })
  const { shown, asleep } = play(replay)
  for (const d of mix) {
    mixTotal++
    const table = tables[`d${d.sides}`]
    const read = topValue(table, shown[d.id])
    if (read === resolveTargetValue(table, d.value) && asleep.has(d.id)) mixGood++
  }
}
if (mixGood !== mixTotal) failures++
console.log(`\ntiro misto (7 dadi insieme, 30 seed): ${mixGood}/${mixTotal} corretti`)

// protocollo: ordine di lancio e durata
const r = prepareReplay({ sim, tables, seed: 1, dice: mix })
const { frames } = play(r)
console.log(`durata del tiro misto: ${r.steps} passi simulati, ${frames} frame di replay (${(frames / 60).toFixed(1)} s a 60 fps)`)

// d100 coppia: per ogni valore 1..100 decine (d100) + unità (d10) devono comporre il valore deciso
let pairGood = 0, pairTotal = 0
for (let value = 1; value <= 100; value++) {
  for (const seed of [11, 12, 13]) {
    const { tens, units } = splitPercentile(value)
    const dice = [{ id: 1, sides: 100, value: tens, index: 0 }, { id: 2, sides: 10, value: unitsFaceValue(units), index: 1 }]
    const replay = prepareReplay({ sim, tables, seed: 500 + seed * 101 + value, dice })
    const { shown, asleep } = play(replay)
    const readTens = topValue(tables.d100, shown[1])
    const readUnits = topValue(tables.d10, shown[2])
    pairTotal++
    if (joinPercentile(readTens, readUnits) === value && asleep.has(1) && asleep.has(2)) pairGood++
  }
}
if (pairGood !== pairTotal) failures++
console.log(`d100 coppia (valori 1-100 x 3 seed): ${pairGood}/${pairTotal} corretti`)

sim.dispose()
console.log(failures ? `\n${failures} gruppi falliti ❌` : '\nTutto ok ✅')
process.exit(failures ? 1 : 0)
