// Replay di un tiro: simula, decide la rotazione sul valore voluto, poi "suona" i keyframe
// nello stesso formato del buffer che il worker fisico passa al mondo 3D.
//
// Formato del buffer (come in physics.worker.js / world.onscreen.js):
//   buf[0]              = numero di dadi presenti in questo frame
//   per ogni dado i:    base = i*8 + 1
//     attivo:           buf[base] = id, buf[base+1..3] = posizione, buf[base+4..7] = quaternione (x y z w)
//     appena fermo:     buf[base] = id, buf[base+1] = -1

import { buildFaceTable, topValue, shiftForValue, resolveTargetValue } from './faces.js'
import { quatMul, nlerp } from './quat.js'

// colliders: [{ id:'d20_collider', positions, indices, scaling }]; faceData: { colliderFaceMap, d4FaceDown }
export function buildTables(colliders, faceData) {
  const tables = {}
  if (!faceData?.colliderFaceMap) return tables
  for (const c of colliders) {
    const type = (c.id || c.name).replace('_collider', '')
    const map = faceData.colliderFaceMap[type]
    if (!map || !c.indices) continue
    tables[type] = buildFaceTable(c, map, { faceDown: type === 'd4' && faceData.d4FaceDown !== false })
    // il collider del d100 del tema è modellato a mano e meno regolare del d10 (scarto massimo ~7% del raggio)
    if (type === 'd100') tables[type].tolerance = 0.1
  }
  return tables
}

// dice: [{ id, sides, value?, index }]
export function prepareReplay({ sim, tables, seed, dice }) {
  const sorted = [...dice].sort((a, b) => a.index - b.index)
  const result = sim.simulate({ seed, dice: sorted.map((d) => ({ id: d.id, sides: d.sides })) })

  const out = result.dice.map((r, i) => {
    const wanted = sorted[i].value
    const table = tables[r.type]
    let shift = [0, 0, 0, 1]
    let ok = true
    let note = ''
    if (wanted !== undefined && wanted !== null) {
      if (!table) {
        ok = false
        note = `nessuna tabella facce per ${r.type}`
      } else {
        const o = r.frames.length - 7
        const current = topValue(table, [r.frames[o + 3], r.frames[o + 4], r.frames[o + 5], r.frames[o + 6]])
        const target = resolveTargetValue(table, wanted)
        if (target === undefined) {
          ok = false
          note = `value ${wanted} does not exist on ${r.type}`
        } else if (target !== current) {
          const s = shiftForValue(table, current, target)
          shift = s.q
          ok = s.ok
          if (!ok) note = `nessuna simmetria trovata (errore ${s.error.toFixed(3)})`
        }
      }
    }
    return {
      id: r.id, type: r.type, frames: r.frames, startStep: r.startStep, restStep: r.restStep,
      forced: r.forced, shift, ok, note, finalSent: false, reported: false,
    }
  })

  return { dt: result.dt, steps: result.steps, seed, dice: out, clockMs: 0, started: false, finished: false }
}

// Scrive il frame corrente nel buffer. Ritorna true quando tutti i dadi sono stati segnalati fermi.
export function writeReplayFrame(replay, deltaMs, buf) {
  if (!replay.started) {
    replay.started = true
    deltaMs = 0
  }
  replay.clockMs += Math.min(deltaMs, 100) // se la tab era in background non saltiamo mezzo tiro
  const stepF = replay.clockMs / (replay.dt * 1000)

  let n = 0
  for (const d of replay.dice) {
    if (d.reported) continue
    const local = stepF - d.startStep
    if (local < 0) continue // non ancora lanciato
    const base = n * 8 + 1

    if (d.finalSent) {
      buf[base] = d.id
      buf[base + 1] = -1
      d.reported = true
      n++
      continue
    }

    const count = d.frames.length / 7
    let o0, o1, a
    if (local >= count - 1) {
      o0 = o1 = (count - 1) * 7
      a = 0
      d.finalSent = true
    } else {
      const i = Math.floor(local)
      o0 = i * 7
      o1 = o0 + 7
      a = local - i
    }
    const f = d.frames
    buf[base] = d.id
    buf[base + 1] = f[o0] + (f[o1] - f[o0]) * a
    buf[base + 2] = f[o0 + 1] + (f[o1 + 1] - f[o0 + 1]) * a
    buf[base + 3] = f[o0 + 2] + (f[o1 + 2] - f[o0 + 2]) * a
    const q = quatMul(
      nlerp([f[o0 + 3], f[o0 + 4], f[o0 + 5], f[o0 + 6]], [f[o1 + 3], f[o1 + 4], f[o1 + 5], f[o1 + 6]], a),
      d.shift
    )
    buf[base + 4] = q[0]
    buf[base + 5] = q[1]
    buf[base + 6] = q[2]
    buf[base + 7] = q[3]
    n++
  }
  buf[0] = n
  replay.finished = replay.dice.every((d) => d.reported)
  return replay.finished
}
