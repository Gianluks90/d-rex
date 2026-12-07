// Colla con peerodactyl (o qualunque client con la stessa forma: on / broadcast / sendIntent / setSnapshot).
// Regola del gioco: l'host è l'unico che decide i valori dei dadi e controlla ciò che arriva dagli altri;
// ogni client (host compreso) riceve l'evento e rifà la stessa simulazione col seed. Nessuna dipendenza da Babylon né dal browser.
import { newRollSeed } from './components/sim/prng.js'
import { sanitizeStyle, sanitizeCustomTheme } from './components/style.js'

export const VALID_SIDES = [4, 6, 8, 10, 12, 20, 100]
export const MAX_DICE = 12
export const MAX_THEMES = 32

/** "2d20+1d6" → [20, 20, 6]; null se la notazione non è accettata (dado sconosciuto, nessun dado, troppi dadi) */
export function parseRollNotation(notation, { maxDice = MAX_DICE, validSides = VALID_SIDES } = {}) {
  const sides = []
  for (const m of String(notation).matchAll(/(\d*)\s*d\s*(\d+)/gi)) {
    const qty = m[1] ? parseInt(m[1], 10) : 1
    const s = parseInt(m[2], 10)
    if (!validSides.includes(s)) return null
    for (let i = 0; i < Math.min(qty, maxDice); i++) sides.push(s)
  }
  return sides.length && sides.length <= maxDice ? sides : null
}

/** intero casuale in [0, max) senza bias (rejection sampling) */
export function randomInt(max) {
  const lim = Math.floor(0x100000000 / max) * max
  const a = new Uint32Array(1)
  do globalThis.crypto.getRandomValues(a); while (a[0] >= lim)
  return a[0] % max
}

/**
 * Collega una stanza ai dadi.
 * @param {object} client  PeerodactylClient (o compatibile)
 * @param {object} hooks
 * @param {(ev:{seed:number,dice:{sides:number,value:number}[],by:string,notation:string,style:object}, selfId:string)=>Promise<any>} hooks.playRoll
 *        chiamata su OGNI client per ogni tiro deciso dall'host: di solito `box.replay({ seed, dice, style })`
 * @param {(theme:{id:string,by:string,bodies:object,numbers:object}, selfId:string)=>Promise<any>} [hooks.registerTheme]
 *        chiamata quando un tema dipinto è accettato dall'host (o arriva nello snapshot a chi entra dopo)
 * @param {(message:string)=>void} [hooks.onProblem]  richieste scartate, errori nella coda
 * @param {number} [hooks.maxThemes]
 */
export function attachDiceRoom(client, { playRoll, registerTheme, onProblem = () => {}, maxThemes = MAX_THEMES, rng = randomInt } = {}) {
  if (!client || typeof client.on !== 'function') throw new Error('attachDiceRoom: a peerodactyl client is required')
  if (typeof playRoll !== 'function') throw new Error('attachDiceRoom: hooks.playRoll is required')
  const themes = new Map() // solo sull'host è la fonte di verità; sugli ospiti si riempie dagli eventi
  const short = (id) => String(id).slice(0, 4)
  const selfId = () => client.state?.selfId

  // una cosa alla volta, nell'ordine deciso dall'host (i tiri si accodano finché i dadi non si fermano)
  let queue = Promise.resolve()
  const enqueue = (fn) => (queue = queue.then(fn).catch((e) => onProblem(`Error: ${e?.message ?? e}`)))

  // ── host: valida e decide ────────────────────────────────────────────
  client.on('intent', (intent, from) => {
    if (intent?.uploadTheme) {
      const r = sanitizeCustomTheme(intent.uploadTheme)
      if (!r.ok) return onProblem(`Theme rejected from ${short(from)}: ${r.error}`)
      if (themes.size >= maxThemes) return onProblem('Too many themes in this room')
      const id = `u${themes.size + 1}-${short(from)}`
      const t = { id, by: from, ...r.theme }
      themes.set(id, t)
      return client.broadcast({ theme: t })
    }
    const sides = intent?.roll?.notation ? parseRollNotation(intent.roll.notation) : null
    if (!sides) return onProblem(`Invalid request from ${short(from)}`)
    const dice = sides.map((s) => ({ sides: s, value: 1 + rng(s) }))
    client.broadcast({
      rolled: {
        by: from,
        notation: intent.roll.notation,
        seed: newRollSeed(),
        dice,
        style: sanitizeStyle(intent.roll.style, undefined, [...themes.keys()]),
      },
    })
  })

  // ── tutti: ogni evento diventa un replay locale ───────────────────────
  client.on('event', (e) => {
    if (e?.theme && registerTheme) enqueue(() => registerTheme(e.theme, selfId()))
    if (e?.rolled) enqueue(() => playRoll(e.rolled, selfId()))
  })
  // chi entra dopo riceve i temi già presenti nella stanza
  client.on('snapshot', (snap) => {
    if (registerTheme) snap?.themes?.forEach((t) => enqueue(() => registerTheme(t, selfId())))
  })

  return {
    /** vale solo sull'host: da chiamare dopo hostRoom() così chi entra riceve i temi già caricati */
    publishSnapshot: () => client.setSnapshot(() => ({ themes: [...themes.values()] })),
    /** chiede all'host di tirare; l'host decide i valori */
    roll: (notation, style) => client.sendIntent({ roll: { notation, style } }),
    /** propone all'host un tema dipinto ({ bodies, numbers }) */
    uploadTheme: (theme) => client.sendIntent({ uploadTheme: theme }),
    /** si risolve quando la coda dei tiri/temi è vuota */
    idle: () => queue,
    /** temi noti all'host (utile per validare gli stili) */
    themes,
  }
}
