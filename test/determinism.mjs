// Test della simulazione in Node: stesso seed = stesso tiro?
// Uso: node test/determinism.mjs [numero-tiri-statistica]
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { fileURLToPath } from 'url'
import { createHash } from 'crypto'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// ammo.wasm.es.js è pensato per browser/worker: in Node gli servono questi globali
globalThis.require = createRequire(import.meta.url)
globalThis.__dirname = path.join(root, 'src/ammo')
globalThis.__filename = path.join(root, 'src/ammo/ammo.wasm.es.js')

const { default: AmmoJS } = await import('../src/ammo/ammo.wasm.es.js')
const { createDiceSim } = await import('../src/components/sim/diceSim.js')
const { buildFaceTable, topValue } = await import('../src/components/sim/faces.js')

const wasmBinary = fs.readFileSync(path.join(root, 'public/assets/d-rex/ammo/ammo.wasm.wasm'))
const loadAmmo = () => new AmmoJS({ wasmBinary })

const theme = JSON.parse(fs.readFileSync(path.join(root, 'public/assets/d-rex/themes/default/default.json'), 'utf8'))
const colliders = theme.meshes.filter((m) => m.name.includes('collider'))
const tables = {}
for (const type of Object.keys(theme.colliderFaceMap)) {
  const col = colliders.find((c) => c.name === `${type}_collider`)
  if (col) tables[type] = buildFaceTable(col, theme.colliderFaceMap[type], { faceDown: type === 'd4' })
}

const sameBytes = (a, b) => Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0
const sameRoll = (r1, r2) =>
  r1.steps === r2.steps &&
  r1.dice.length === r2.dice.length &&
  r1.dice.every((d, i) => d.restStep === r2.dice[i].restStep && sameBytes(d.frames, r2.dice[i].frames))

const resultOf = (roll) =>
  roll.dice.map((d) => {
    const f = d.frames
    const o = f.length - 7
    return topValue(tables[d.type], [f[o + 3], f[o + 4], f[o + 5], f[o + 6]])
  })

let failures = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? '  ' + extra : ''}`)
  if (!ok) failures++
}

// 0. i collider sono centrati sull'origine? (serve alla lettura della faccia)
for (const c of colliders) {
  const n = c.positions.length / 3
  const cx = [0, 1, 2].map((k) => c.positions.filter((_, i) => i % 3 === k).reduce((s, v) => s + v, 0) / n)
  console.log(`   ${c.name}: centroide dei vertici = ${cx.map((v) => v.toFixed(3)).join(', ')}`)
}

const Ammo1 = await loadAmmo()
const sim1 = createDiceSim({ Ammo: Ammo1, colliders })
const dice = [{ sides: 20 }, { sides: 20 }, { sides: 6 }, { sides: 4 }, { sides: 10 }, { sides: 12 }, { sides: 8 }]

// 1. stesso seed, stessa istanza
const seed = 123456789
const a = sim1.simulate({ seed, dice })
const b = sim1.simulate({ seed, dice })
check('stesso seed, stessa istanza di Ammo → frame identici bit per bit', sameRoll(a, b), `(${a.steps} passi)`)

// 2. stesso seed, istanza di Ammo nuova (memoria wasm diversa)
const Ammo2 = await loadAmmo()
const sim2 = createDiceSim({ Ammo: Ammo2, colliders })
const c = sim2.simulate({ seed, dice })
check('stesso seed, nuova istanza di Ammo → frame identici bit per bit', sameRoll(a, c))

// 3. seed diverso → tiro diverso
const d = sim1.simulate({ seed: seed + 1, dice })
check('seed diverso → tiro diverso', !sameRoll(a, d))

// 4. dopo altri tiri nella stessa istanza il risultato non cambia (nessuno stato nascosto)
for (let i = 0; i < 5; i++) sim1.simulate({ seed: 1000 + i, dice })
const e = sim1.simulate({ seed, dice })
check('dopo altri tiri, stesso seed → ancora identico', sameRoll(a, e))

const fingerprint = createHash('sha1')
  .update(Buffer.concat(a.dice.map((x) => Buffer.from(x.frames.buffer))))
  .digest('hex')
  .slice(0, 12)
console.log(`   impronta del tiro di prova (seed ${seed}): ${fingerprint}  ← confrontala tra macchine/browser diversi`)
console.log('   facce in alto per il tiro di prova:', dice.map((x, i) => `d${x.sides}=${resultOf(a)[i]}`).join('  '))

// 5. statistiche su molti tiri di un d20
const N = Number(process.argv[2] || 300)
const counts = {}
const stepsList = []
let forced = 0
let undefinedFace = 0
const t0 = performance.now()
for (let i = 0; i < N; i++) {
  const r = sim1.simulate({ seed: 50000 + i, dice: [{ sides: 20 }] })
  stepsList.push(r.dice[0].restStep)
  if (r.dice[0].forced) forced++
  const v = resultOf(r)[0]
  if (v === undefined) undefinedFace++
  counts[v] = (counts[v] || 0) + 1
}
const ms = (performance.now() - t0) / N
stepsList.sort((x, y) => x - y)
const vals = Array.from({ length: 20 }, (_, i) => counts[i + 1] || 0)
console.log(`\n📊 ${N} tiri di un d20 (seed diversi)`)
console.log(`   passi per fermarsi: mediana ${stepsList[N >> 1]}, p95 ${stepsList[Math.floor(N * 0.95)]}, max ${stepsList.at(-1)}  (60 passi = 1 s)`)
console.log(`   fermati per timeout invece che per quiete: ${forced}`)
console.log(`   facce non riconosciute: ${undefinedFace}`)
console.log(`   conteggio per faccia 1..20: ${vals.join(' ')}  (attesa ${(N / 20).toFixed(1)} a faccia)`)
console.log(`   tempo di simulazione: ${ms.toFixed(1)} ms a tiro`)

sim1.dispose()
sim2.dispose()
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok ✅')
process.exit(failures ? 1 : 0)
