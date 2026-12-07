import DiceBox, { attachDiceRoom, parseRollNotation, VALID_SIDES, MAX_DICE, STYLE_PRESETS, sanitizeStyle, parseStyleJson, sanitizeMaterial, MATERIAL_PRESETS, renderTemplate, sanitizeCustomTheme, loadImage, shrinkForShare, createThemePackage, parseThemePackage, stringifyThemePackage, themePackageFileName, themePackageStyle } from 'd-rex'
import { PeerodactylClient, broadcastChannelTransport, trysteroTransport } from 'peerodactyl'
import { joinRoom } from 'trystero'

const $ = (sel) => document.querySelector(sel)

const ICONS = { local: 'casino', remote: 'group', info: 'info', warn: 'warning' }
let logHasRows = false
const log = (text, cls = 'info', { toast: showToast = false } = {}) => {
  if (!logHasRows) { $('#log').textContent = ''; logHasRows = true }
  const row = document.createElement('div')
  row.className = `row ${cls}`
  const icon = document.createElement('span')
  icon.className = `ms${cls === 'local' || cls === 'remote' ? ' fill' : ''}`
  icon.textContent = ICONS[cls] ?? 'info'
  const body = document.createElement('div')
  const time = document.createElement('time')
  time.textContent = new Date().toLocaleTimeString()
  const msg = document.createElement('span')
  msg.textContent = text
  body.append(time, msg)
  row.append(icon, body)
  $('#log').prepend(row)
  if (showToast) toast(text, cls === 'warn' ? 'warn' : 'info')
}
const emptyLog = () => {
  $('#log').innerHTML = '<div class="empty"><span class="ms">casino</span><div>No rolls yet.<br/>Create a room and roll some dice.</div></div>'
  logHasRows = false
}
emptyLog()
$('#clearLog').addEventListener('click', emptyLog)

function toast(text, kind = 'info') {
  const el = document.createElement('div')
  el.className = `toast ${kind === 'info' ? '' : kind}`
  const ic = document.createElement('span')
  ic.className = 'ms'
  ic.textContent = kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'check_circle'
  const t = document.createElement('span')
  t.textContent = text
  el.append(ic, t)
  $('#toasts').append(el)
  setTimeout(() => el.remove(), 4200)
}
const problem = (text) => log(text, 'warn', { toast: true })

// dialog: apri/chiudi (anche con clic sullo sfondo)
for (const dlg of document.querySelectorAll('dialog')) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close() })
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()))
}
$('#openRoom').addEventListener('click', () => $('#dlgRoom').showModal())
$('#openDice').addEventListener('click', () => $('#dlgDice').showModal())

// controllo segmentato: contenitore .seg con bottoni data-v
function segmented(root, initial, onChange) {
  const set = (v, silent) => {
    root.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))))
    if (!silent) onChange?.(String(v))
  }
  root.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) set(b.dataset.v) })
  set(initial, true)
  return { set }
}

// schede
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]')
  if (!b) return
  document.querySelectorAll('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)))
  document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== `panel-${b.dataset.tab}`))
})

// --- dadi ---
const box = new DiceBox({
  container: '#d-rex',
  assetPath: `${import.meta.env.BASE_URL}assets/d-rex/`,
  theme: 'default',
  themeColor: '#2e8555',
  preloadThemes: ['flat'],
  textureSize: Number(localStorage.getItem('drex-quality')) || 1024,
  pixelRatio: 'auto',
  scale: 6,
  throwForce: 6,
})
await box.init()
window.box = box
log('d-rex ready')

// --- stile dei miei dadi: un tema JSON (viaggia nell'intent, l'host lo valida e lo rimanda a tutti) ---
// temi dipinti dai giocatori: id -> { id, by, bodies, numbers }. Sull'host sono l'elenco ufficiale, sui guest ciò che hanno già registrato
const registered = new Set(['default', 'flat'])
const extraThemeIds = () => [...registered].filter((t) => t !== 'default' && t !== 'flat')
async function ensureTheme(t, selfId) {
  if (!registered.has(t.id)) {
    await box.registerTheme({ id: t.id, bodies: t.bodies, numbers: t.numbers })
    registered.add(t.id)
    $('#themeSel').append(new Option(`Custom by ${String(t.by).slice(0, 4)} (${t.id})`, t.id))
    log(`theme ${t.id} ready`)
  }
  if (t.by === selfId) setStyle({ ...currentStyle, theme: t.id }, { keepPreset: true })
}
let currentStyle = sanitizeStyle(STYLE_PRESETS.emerald)
const showJson = () => { $('#themeJson').value = JSON.stringify(currentStyle, null, 2) }
function setStyle(style, { keepPreset = false } = {}) {
  currentStyle = sanitizeStyle(style, undefined, extraThemeIds())
  $('#color').value = currentStyle.themeColor
  $('#themeSel').value = currentStyle.theme
  markPreset()
  syncMaterialUi()
  showJson()
}
// campioni di colore
function markPreset() {
  document.querySelectorAll('#presets .swatch').forEach((b) => b.setAttribute('aria-pressed', String(STYLE_PRESETS[b.dataset.key].themeColor === currentStyle.themeColor)))
}
for (const [key, p] of Object.entries(STYLE_PRESETS)) {
  const b = document.createElement('button')
  b.type = 'button'; b.className = 'swatch'; b.dataset.key = key
  b.innerHTML = `<i style="background:${p.themeColor}"></i>${p.name}`
  b.addEventListener('click', () => setStyle({ ...currentStyle, themeColor: p.themeColor, effects: p.effects }))
  $('#presets').append(b)
}
// materiale: preset + cursori (il preset "opaque" = nessun materiale, dadi classici con colore per istanza)
const MAT_ICONS = { opaque: 'circle', glass: 'water_drop', metal: 'workspace_premium', obsidian: 'diamond', resin: 'opacity', ghost: 'blur_on', neon: 'bolt' }
const SLIDERS = { opacity: '#matOpacity', metallic: '#matMetallic', roughness: '#matRoughness', emissive: '#matEmissive' }
function syncMaterialUi() {
  const m = currentStyle.material ?? { preset: 'opaque', ...MATERIAL_PRESETS.opaque }
  document.querySelectorAll('#matPresets .swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === m.preset)))
  for (const [k, sel] of Object.entries(SLIDERS)) {
    $(sel).value = m[k]
    $(sel).nextElementSibling.textContent = Number(m[k]).toFixed(2)
  }
}
for (const [key, mp] of Object.entries(MATERIAL_PRESETS)) {
  const b = document.createElement('button')
  b.type = 'button'; b.className = 'swatch'; b.dataset.key = key
  b.innerHTML = `<span class="ms">${MAT_ICONS[key]}</span>${key[0].toUpperCase() + key.slice(1)}`
  b.addEventListener('click', () => setStyle({ ...currentStyle, material: { preset: key, ...mp } }, { keepPreset: true }))
  $('#matPresets').append(b)
}
for (const [k, sel] of Object.entries(SLIDERS)) {
  $(sel).addEventListener('input', () => {
    const cur = currentStyle.material ?? { preset: 'opaque', ...MATERIAL_PRESETS.opaque }
    setStyle({ ...currentStyle, material: { ...cur, preset: 'custom', [k]: Number($(sel).value) } }, { keepPreset: true })
  })
}
$('#themeSel').addEventListener('change', () => setStyle({ ...currentStyle, theme: $('#themeSel').value }, { keepPreset: true }))
$('#color').addEventListener('input', () => setStyle({ ...currentStyle, themeColor: $('#color').value }))
$('#themeJson').addEventListener('input', () => {
  const r = parseStyleJson($('#themeJson').value, extraThemeIds())
  $('#themeMsg').textContent = r.ok ? 'Valid style: applied from the next roll.' : `Problem: ${r.errors.join(' · ')}`
  if (r.ok) { currentStyle = r.style; $('#color').value = r.style.themeColor; $('#themeSel').value = r.style.theme; markPreset(); syncMaterialUi() }
})
setStyle(STYLE_PRESETS.emerald)
const myStyle = () => currentStyle

// effetto sul valore finale: colori presi dallo stile di chi ha tirato
function flashIfSpecial(dice, style) {
  const el = $('#d-rex')
  const d20s = dice.filter((d) => d.sides === 20)
  const kind = d20s.some((d) => d.value === 20) ? 'crit' : d20s.some((d) => d.value === 1) ? 'fumble' : null
  const color = kind && style?.effects?.[kind]
  if (!color) return
  el.style.setProperty('--fx', color)
  el.classList.remove('crit', 'fumble'); void el.offsetWidth; el.classList.add(kind)
}

// graphics: texture resolution delle texture dei temi (512 / 1024 / 2048); il render 3D segue già lo schermo (pixelRatio 'auto')
const currentQuality = String(Number(localStorage.getItem('drex-quality')) || 1024)
let pendingQuality = currentQuality
segmented($('#qualitySeg'), currentQuality, (v) => {
  pendingQuality = v
  $('#qualityApply').classList.toggle('hidden', v === currentQuality)
})
$('#qualityApply').addEventListener('click', () => { localStorage.setItem('drex-quality', pendingQuality); location.reload() })


async function playRoll(ev, selfId) {
  const { seed, dice, by, notation, style } = ev
  const mine = by === selfId
  const who = mine ? 'your' : `player ${String(by).slice(0, 4)}`
  const wanted = dice.map((d) => d.value)
  const t0 = performance.now()
  const usable = style && registered.has(style.theme) ? style : { ...style, theme: 'flat' }
  const results = await box.replay({ seed, dice, style: usable })
  const byIndex = []
  for (const r of results) byIndex[r.replay.index] = r.value
  const read = dice.map((_, i) => byIndex[i])
  const ok = read.every((v, i) => v === wanted[i])
  const sec = ((performance.now() - t0) / 1000).toFixed(1)
  if (ok) flashIfSpecial(dice, style)
  log(
    ok
      ? `${who} ${notation}: [${wanted.join(', ')}] ✓ ${sec} s`
      : `${who} ${notation}: ⚠️ wanted [${wanted.join(', ')}] read [${read.join(', ')}]`,
    ok ? (mine ? 'local' : 'remote') : 'warn'
  )
}

// --- rete (peerodactyl) ---
let transportKind = localStorage.getItem('drex-transport') || 'tabs'
const hints = {
  tabs: 'To try it from two tabs of the same browser: no network, no server.',
  internet: 'Direct connection (WebRTC) between different devices, even from home. Requires HTTPS (localhost is fine).',
}
const applyTransportUi = () => {
  $('#turnField').classList.toggle('hidden', transportKind !== 'internet')
  $('#transportHint').textContent = hints[transportKind]
}
segmented($('#transportSeg'), transportKind, (v) => { transportKind = v; localStorage.setItem('drex-transport', v); applyTransportUi() })
applyTransportUi()

const setNetUi = (s) => {
  const connected = s && s.status !== 'idle'
  $('#dlgRoom').dataset.state = connected ? 'connected' : 'idle'
  $('#status').textContent = { idle: 'offline', connecting: 'connecting…', hosting: 'host', connected: 'connected', reconnecting: 'reconnecting…' }[s?.status ?? 'idle']
  $('#statusDot').className = `dot ${s?.status === 'hosting' || s?.status === 'connected' ? 'on' : s?.status === 'connecting' || s?.status === 'reconnecting' ? 'wait' : ''}`
  $('#chipCode').classList.toggle('hidden', !s?.code)
  $('#code').textContent = s?.code ?? '—'
  $('#codeBig').textContent = s?.code ?? '—'
  $('#players').textContent = String(s?.players?.length ?? 0)
  $('#playersTxt').textContent = String(s?.players?.length ?? 0)
  const lat = s?.latency == null ? '—' : `${Math.round(s.latency)} ms`
  $('#latency').textContent = lat
  $('#latencyTxt').textContent = lat
  $('#roleTxt').textContent = s?.role === 'host' ? 'Host' : s?.role === 'guest' ? 'Guest' : '—'
}
setNetUi(null)
const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Code copied') } catch { problem("Couldn't copy: select it by hand") } }
$('#copyCode').addEventListener('click', () => copy($('#code').textContent))
$('#copyCode2').addEventListener('click', () => copy($('#codeBig').textContent))

let pd = null
let pdRoom = null
let unsubState = null

function makeTransport() {
  if (transportKind === 'tabs') return broadcastChannelTransport({ prefix: 'd-rex' })
  const turnUrl = $('#turn').value.trim()
  return trysteroTransport(joinRoom, { appId: 'd-rex-playground' }, turnUrl ? { turnUrl } : undefined)
}

function makeClient() {
  const client = new PeerodactylClient({ transport: makeTransport(), debug: false })

  // host: valida e decide; tutti: replay locale (vedi src/net.js)
  pdRoom = attachDiceRoom(client, { playRoll, registerTheme: ensureTheme, onProblem: problem })
  client.on('guestJoin', (id) => log(`${id.slice(0, 4)} joined`))
  client.on('guestLeave', (id, why) => log(`${id.slice(0, 4)} left (${why})`))
  client.on('guestAway', (id) => log(`${id.slice(0, 4)} went offline…`))
  client.on('guestBack', (id) => log(`${id.slice(0, 4)} is back`))
  client.on('reconnecting', () => log('reconnecting…'))
  client.on('ended', (r) => log(`room closed (${r})`))

  unsubState = client.subscribe(setNetUi)
  return client
}

function dropClient() {
  try { pd?.leave() } catch {}
  unsubState?.()
  pd = null
}

$('#host').addEventListener('click', async () => {
  dropClient()
  pd = makeClient()
  try {
    const code = await pd.hostRoom()
    pdRoom.publishSnapshot()
    log(`room created: ${code}`, 'info')
    toast(`Room ${code} created`)
  } catch (e) { problem(`Couldn't create the room: ${e.message}`) }
})

$('#join').addEventListener('click', async () => {
  const code = $('#joincode').value.trim().toUpperCase()
  if (!code) return problem('Enter the room code')
  dropClient()
  pd = makeClient()
  try {
    await pd.joinRoom(code)
    log(`joined room ${pd.state.code}`)
    toast("You're in!")
  } catch (e) { problem(`Couldn't join: ${e.message}`) }
})

$('#leave').addEventListener('click', () => { dropClient(); setNetUi(null); log('left the room') })

// chip rapidi: ogni clic aggiunge un dado alla notazione
const quick = $('#quick')
for (const sides of VALID_SIDES) {
  const b = document.createElement('button')
  b.type = 'button'; b.className = 'die'; b.dataset.sides = sides
  b.innerHTML = `d${sides}<span class="count"></span>`
  b.addEventListener('click', () => {
    const counts = countsFromNotation($('#notation').value)
    counts[sides] = Math.min(MAX_DICE, (counts[sides] || 0) + 1)
    $('#notation').value = notationFromCounts(counts)
    syncQuick()
  })
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    const counts = countsFromNotation($('#notation').value)
    if (counts[sides]) counts[sides]--
    $('#notation').value = notationFromCounts(counts)
    syncQuick()
  })
  quick.append(b)
}
function countsFromNotation(text) {
  const counts = {}
  for (const m of String(text).matchAll(/(\d*)\s*d\s*(\d+)/gi)) counts[+m[2]] = (counts[+m[2]] || 0) + (m[1] ? +m[1] : 1)
  return counts
}
const notationFromCounts = (counts) => VALID_SIDES.filter((s) => counts[s] > 0).map((s) => `${counts[s]}d${s}`).join('+')
function syncQuick() {
  const counts = countsFromNotation($('#notation').value)
  quick.querySelectorAll('.die').forEach((b) => {
    const n = counts[b.dataset.sides] || 0
    b.classList.toggle('has', n > 0)
    b.querySelector('.count').textContent = n
  })
}
$('#notation').addEventListener('input', syncQuick)
$('#clearNotation').addEventListener('click', () => { $('#notation').value = ''; syncQuick(); $('#notation').focus() })
syncQuick()

$('#roller').addEventListener('submit', (e) => {
  e.preventDefault()
  const notation = $('#notation').value.trim()
  if (!notation) return problem('Pick at least one die')
  if (!parseRollNotation(notation)) return problem(`Invalid notation (d4, d6, d8, d10, d12, d20, d100; max ${MAX_DICE} dice)`)
  if (!pd || pd.state.status === 'idle') {
    problem('Create or join a room before rolling')
    return $('#dlgRoom').showModal()
  }
  pd.sendIntent({ roll: { notation, style: myStyle() } })
})

// --- template scaricabile (tema "facce piatte") ---
let flatLayout = null
async function downloadTemplate(withBackground) {
  try {
    flatLayout ??= await fetch(`${import.meta.env.BASE_URL}assets/d-rex/themes/flat/layout.json`).then((r) => r.json())
    const type = $('#tplDie').value
    const size = Number(currentQuality) >= 2048 ? 2048 : 1024
    const canvas = renderTemplate(type, flatLayout.dice[type], { size, background: withBackground ? '#ffffff' : null })
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `template-${type}${withBackground ? '-background' : '-guide'}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    toast(`Theme template ${type} downloaded (${size}×${size})`)
    log(`Theme template ${type} downloaded. Export your artwork without the guide layer and with a transparent background: the guide lines and a white background would end up on the die.`, 'info')
  } catch (e) { problem(`Template error: ${e.message}`) }
}
$('#tplDownload').addEventListener('click', () => downloadTemplate(false))
$('#tplDownloadBg').addEventListener('click', () => downloadTemplate(true))

// --- pittura sul template ---
const paint = {}
function renderPaintTags() {
  const box = $('#paintTags')
  box.textContent = ''
  const types = Object.keys(paint)
  if (!types.length) { box.innerHTML = '<span class="hint">no theme images loaded</span>'; return }
  for (const t of types) {
    const kb = Math.round((paint[t].length * 0.73) / 1024)
    const tag = document.createElement('span')
    tag.className = 'tag'
    tag.innerHTML = `<span class="ms fill" style="font-size:15px">check_circle</span>${t} · ${kb} KB`
    const x = document.createElement('button')
    x.title = 'Remove'; x.innerHTML = '<span class="ms">close</span>'
    x.addEventListener('click', () => { delete paint[t]; renderPaintTags() })
    tag.append(x)
    box.append(tag)
  }
}
$('#paintPick').addEventListener('click', () => $('#paintFile').click())
$('#paintFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0]
  if (!file) return
  const type = $('#paintDie').value
  try {
    const img = await loadImage(file)
    if (Math.abs(img.naturalWidth - img.naturalHeight) > 2) log(`The image is not square (${img.naturalWidth}×${img.naturalHeight}): it will be fitted`, 'warn', { toast: true })
    paint[type] = await shrinkForShare(img)
    renderPaintTags()
    toast(`${type} image loaded`)
  } catch (err) { problem(`Unusable image: ${err.message}`) }
  e.target.value = ''
})
$('#paintApply').addEventListener('click', () => {
  if (!Object.keys(paint).length) return problem('Load at least one image first')
  if (!pd || pd.state.status === 'idle') {
    problem('Create or join a room before applying a custom theme')
    $('#dlgDice').close(); return $('#dlgRoom').showModal()
  }
  pd.sendIntent({ uploadTheme: { bodies: paint, numbers: { color: $('#paintNumbers').checked ? $('#paintNumColor').value : null } } })
  log('Theme sent, waiting for the host to confirm…')
  toast('Theme sent to the host')
})


// ── pacchetto tema: esporta / importa ───────────────────────────────────────────
function numbersState() { return { color: $('#paintNumbers').checked ? $('#paintNumColor').value : null } }
$('#pkgExport').addEventListener('click', () => {
  try {
    const pkg = createThemePackage({
      name: $('#pkgName').value || 'My theme',
      author: $('#pkgAuthor').value,
      visibility: $('#pkgVis').value,
      color: currentStyle.themeColor,
      material: currentStyle.material,
      numbers: numbersState(),
      bodies: paint,
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([stringifyThemePackage(pkg)], { type: 'application/json' }))
    a.download = themePackageFileName(pkg)
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    toast(`Theme “${pkg.name}” exported`)
  } catch (err) { problem(`Export failed: ${err.message}`) }
})
$('#pkgImport').addEventListener('click', () => $('#pkgFile').click())
$('#pkgFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  const r = parseThemePackage(await file.text())
  if (!r.ok) return problem(`Invalid theme: ${r.errors.join(' · ')}`)
  const { pkg } = r
  for (const k of Object.keys(paint)) delete paint[k]
  Object.assign(paint, pkg.bodies)
  renderPaintTags()
  $('#paintNumbers').checked = pkg.numbers.color !== null
  if (pkg.numbers.color) $('#paintNumColor').value = pkg.numbers.color
  $('#pkgName').value = pkg.name; $('#pkgAuthor').value = pkg.author; $('#pkgVis').value = pkg.visibility
  setStyle({ ...currentStyle, ...themePackageStyle(pkg) }, { keepPreset: true })
  toast(`Theme “${pkg.name}” imported${Object.keys(pkg.bodies).length ? ': press “Apply to my dice”' : ''}`)
})


// ── welcome dialog: first visit, and reopenable from the header ─────────────────────
const welcome = $('#dlgWelcome')
const WELCOME_KEY = 'drex-welcome-seen'
$('#openWelcome').addEventListener('click', () => welcome.showModal())
$('#welcomeStart').addEventListener('click', () => { welcome.close(); if (!pd || pd.state.status === 'idle') $('#host').click() })
welcome.addEventListener('close', () => { try { localStorage.setItem(WELCOME_KEY, '1') } catch {} })
let seen = false
try { seen = localStorage.getItem(WELCOME_KEY) === '1' } catch {}
if (!seen) welcome.showModal()
