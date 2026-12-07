import assert from 'node:assert/strict'
import { attachDiceRoom, parseRollNotation } from '../src/net.js'
import * as core from '../src/core.js'

// notazione
assert.deepEqual(parseRollNotation('2d20+1d6'), [20, 20, 6])
assert.deepEqual(parseRollNotation('d100'), [100])
assert.equal(parseRollNotation('3d7'), null)
assert.equal(parseRollNotation('13d6').length, 12) // una singola quantità viene limitata
assert.equal(parseRollNotation('7d6+7d6'), null) // il totale no
assert.equal(parseRollNotation('ciao'), null)

// core non deve toccare Babylon: se arriva qui senza errori, è importabile in Node
assert.ok(core.sanitizeStyle && core.createThemePackage && core.parseRollNotation && core.newRollSeed)

// stanza finta: l'host riceve gli intent, tutti ricevono gli eventi
class Fake {
  constructor(room, id) { this.room = room; this.state = { selfId: id }; this.h = {}; room.clients.push(this) }
  on(n, f) { (this.h[n] ??= []).push(f) }
  emit(n, ...a) { (this.h[n] ?? []).forEach((f) => f(...a)) }
  sendIntent(i) { this.room.host.emit('intent', i, this.state.selfId) }
  broadcast(e) { this.room.clients.forEach((c) => c.emit('event', e)) }
  setSnapshot(fn) { this.room.snap = fn }
}
const room = { clients: [] }
const host = (room.host = new Fake(room, 'HOSTAAAA'))
const guest = new Fake(room, 'GUESTBBBB')
const played = { host: [], guest: [] }, problems = [], themed = []
const mk = (c, k) => attachDiceRoom(c, {
  playRoll: async (ev) => { played[k].push(ev) },
  registerTheme: async (t) => { themed.push(`${k}:${t.id}`) },
  onProblem: (m) => problems.push(m),
  rng: () => 0,
})
const rh = mk(host, 'host'), rg = mk(guest, 'guest')

rg.roll('2d20+1d6', { themeColor: '#ff0000', material: { preset: 'glass' } })
await rh.idle(); await rg.idle()
assert.equal(played.host.length, 1); assert.equal(played.guest.length, 1)
assert.deepEqual(played.host[0], played.guest[0]) // stesso evento per tutti: stessi seed e valori
assert.deepEqual(played.host[0].dice, [{ sides: 20, value: 1 }, { sides: 20, value: 1 }, { sides: 6, value: 1 }])
assert.equal(played.host[0].by, 'GUESTBBBB')
assert.equal(played.host[0].style.material.preset, 'glass')

// richieste non valide: scartate
rg.roll('3d7', {}); rg.roll('7d6+7d6', {})
assert.equal(problems.length, 2)
assert.equal(played.host.length, 1)

// tema: ok e scartato
const png = 'data:image/png;base64,iVBORw0KGgo='
rg.uploadTheme({ bodies: { d20: png }, numbers: { color: '#ffffff' } })
await rh.idle(); await rg.idle()
assert.deepEqual(themed.sort(), ['guest:u1-GUES', 'host:u1-GUES'])
rg.uploadTheme({ bodies: { d20: 'https://evil.example/x.png' } })
assert.equal(problems.length, 3)

// uno stile può usare il tema appena creato, ma non uno inventato
rg.roll('d20', { theme: 'u1-GUES' }); rg.roll('d20', { theme: 'u9-ZZZZ' })
await rh.idle()
assert.equal(played.host.at(-2).style.theme, 'u1-GUES')
assert.notEqual(played.host.at(-1).style.theme, 'u9-ZZZZ')

// snapshot per chi entra dopo
rh.publishSnapshot()
assert.equal(room.snap().themes.length, 1)
console.log('net: ok ✅')
