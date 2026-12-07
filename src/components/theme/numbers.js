// Disegna (su canvas, nel thread principale) i numeri e i template dei dadi a partire dal layout UV "a facce piatte".
// - renderNumbers(): texture dei soli numeri su sfondo trasparente (il corpo prende il colore del giocatore dallo shader)
// - renderTemplate(): foglio da scaricare e colorare, con guide delle facce e numeri sopra
// Coordinate del layout: u verso destra, v verso l'alto (0..1). Nel canvas la riga è (1 - v) * size.

const px = (v, size) => v * size
const py = (v, size) => (1 - v) * size

// il "10" del d10 si legge 0; sul d100 le decine sono 00, 10 … 90
export function faceLabel(type, value) {
  if (type === 'd100') return value === 0 ? '00' : String(value)
  if (type === 'd10') return value === 10 ? '0' : String(value)
  return String(value)
}

// 6 e 9 si sottolineano per non confonderli (non sui d100: 60/90 si leggono già)
const needsUnderline = (type, value) => type !== 'd100' && (value === 6 || value === 9)

function makeCanvas(size) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = c.height = size
    return c
  }
  return new OffscreenCanvas(size, size)
}

function drawLabel(ctx, text, x, y, rot, fontPx, { underline = false } = {}) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.font = `700 ${fontPx}px system-ui, "Helvetica Neue", Arial, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 0, 0)
  if (underline) {
    const w = ctx.measureText(text).width
    ctx.fillRect(-w / 2, fontPx * 0.46, w, Math.max(2, fontPx * 0.07))
  }
  ctx.restore()
}

// raggio (in UV) del più piccolo cerchio attorno al baricentro che contiene la faccia
function faceRadius(p) {
  return Math.max(...p.hull.map((h) => Math.hypot(h[0] - p.label[0], h[1] - p.label[1])))
}

export function drawNumbers(ctx, type, die, size, color) {
  ctx.fillStyle = color
  // dimensione di riferimento: raggio (in px) della faccia più piccola, così tutti i numeri hanno lo stesso corpo
  const R = Math.min(...die.plates.map((p) => faceRadius(p))) * size
  for (const p of die.plates) {
    if (p.corners) {
      // d4: il numero di ogni vertice, orientato verso il vertice
      for (const c of p.corners) drawLabel(ctx, String(c.value), px(c.pos[0], size), py(c.pos[1], size), c.rot, R * 0.3)
    } else {
      const text = faceLabel(type, p.value)
      const fontPx = R * (text.length > 1 ? 0.42 : 0.5)
      drawLabel(ctx, text, px(p.label[0], size), py(p.label[1], size), p.rot ?? 0, fontPx, { underline: needsUnderline(type, p.value) })
    }
  }
}

/** PNG (data URL) con i soli numeri su sfondo trasparente. */
export function renderNumbers(type, die, { size = 1024, color = '#ffffff' } = {}) {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  drawNumbers(ctx, type, die, size, color)
  return canvas.toDataURL('image/png')
}

/**
 * Foglio da colorare (sviluppo "papercraft"): contorno rosso delle facce, piegature grigie tratteggiate, numeri in grigio chiaro.
 * @returns {HTMLCanvasElement|OffscreenCanvas}
 */
export function renderTemplate(type, die, { size = 1024, numbers = true, background = '#ffffff' } = {}) {
  // background: null = sfondo trasparente → è il "livello guida" da mettere SOPRA la pittura e nascondere prima di esportare
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, size, size)
  }
  const joined = new Set((die.joins ?? []).map(([a, b]) => `${a}|${b}`))
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3
  const polyOf = (p) => [...p.hull].sort((a, b) => Math.atan2(a[1] - p.label[1], a[0] - p.label[0]) - Math.atan2(b[1] - p.label[1], b[0] - p.label[0]))
  const edgeIsJoin = (i, j) => joined.has(`${i}|${j}`) || joined.has(`${j}|${i}`)
  // 1) contorno pieno di ogni faccia (taglio); 2) piegature tratteggiate sopra i lati condivisi dallo sviluppo
  die.plates.forEach((p) => {
    const poly = polyOf(p)
    ctx.beginPath()
    poly.forEach((h, i) => (i ? ctx.lineTo(px(h[0], size), py(h[1], size)) : ctx.moveTo(px(h[0], size), py(h[1], size))))
    ctx.closePath()
    ctx.strokeStyle = '#e5484d'
    ctx.lineWidth = 2
    ctx.setLineDash([])
    ctx.stroke()
  })
  ctx.strokeStyle = '#8a8f98'
  ctx.lineWidth = 2
  ctx.setLineDash([10, 8])
  die.plates.forEach((p, i) => die.plates.forEach((q, j) => {
    if (j <= i || !edgeIsJoin(i, j)) return
    const A = polyOf(p), B = polyOf(q)
    const shared = A.filter((a) => B.some((b) => near(a, b)))
    if (shared.length >= 2) {
      ctx.beginPath()
      ctx.moveTo(px(shared[0][0], size), py(shared[0][1], size))
      ctx.lineTo(px(shared[1][0], size), py(shared[1][1], size))
      ctx.stroke()
    }
  }))
  ctx.setLineDash([])
  if (numbers) drawNumbers(ctx, type, die, size, 'rgba(0,0,0,0.25)')
  return canvas
}

/** carica un'immagine da data URL / URL / Blob */
export async function loadImage(src) {
  const url = src instanceof Blob ? URL.createObjectURL(src) : src
  const img = new Image()
  img.src = url
  try { await img.decode() } finally { if (src instanceof Blob) URL.revokeObjectURL(url) }
  return img
}

/**
 * Pittura del giocatore + numeri: disegna il corpo dipinto sul foglio e, se `numbersColor` non è null,
 * i numeri sopra (con le zone non dipinte trasparenti il colore del giocatore passa dallo shader).
 * @returns {string} data URL PNG
 */
export function composeBody(type, die, bodyImage, { size = 1024, numbersColor = '#ffffff' } = {}) {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  if (bodyImage) ctx.drawImage(bodyImage, 0, 0, size, size)
  if (numbersColor) drawNumbers(ctx, type, die, size, numbersColor)
  return canvas.toDataURL('image/png')
}

/** riduce/ricodifica un'immagine per spedirla in rete: WebP se possibile (con alpha), poi PNG a risoluzione più bassa */
export async function shrinkForShare(image, { maxBytes = 900_000, sizes = [2048, 1536, 1024, 768, 512] } = {}) {
  for (const size of sizes) {
    const canvas = makeCanvas(size)
    const c2 = canvas.getContext('2d')
    c2.imageSmoothingQuality = 'high'
    c2.drawImage(image, 0, 0, size, size)
    for (const [mime, q] of [['image/webp', 0.85], ['image/webp', 0.6], ['image/png']]) {
      const url = canvas.toDataURL(mime, q)
      if (url.startsWith(`data:${mime}`) && url.length <= maxBytes * 1.37) return url
    }
  }
  throw new Error('image too large even after downscaling')
}

/**
 * Texture "cotta" per i temi con materiale: il colore del giocatore è già dentro (con la sua opacità), poi l'eventuale pittura e
 * infine i numeri, sempre opachi. Così non serve alcuno shader a colore-per-istanza e la trasparenza lascia i numeri nitidi.
 * @returns {string} data URL PNG (con alpha)
 */
export function composeBaked(type, die, { size = 1024, color = '#2e8555', opacity = 1, bodyImage = null, numbersColor = '#ffffff' } = {}) {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  ctx.globalAlpha = opacity
  ctx.fillStyle = color
  ctx.fillRect(0, 0, size, size)
  ctx.globalAlpha = 1
  if (bodyImage) ctx.drawImage(bodyImage, 0, 0, size, size)
  if (numbersColor) drawNumbers(ctx, type, die, size, numbersColor)
  return canvas.toDataURL('image/png')
}

/** bianco o nero a seconda della luminosità del colore (come il vecchio "numeri chiari/scuri") */
export function numbersColorFor(hex) {
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255))
  return lum > 175 ? '#111111' : '#ffffff'
}

/** Texture di sola luce: sfondo nero e solo i numeri colorati (per il materiale neon: i numeri brillano, il corpo no) */
export function composeGlow(type, die, { size = 1024, color = '#ffffff' } = {}) {
  const canvas = makeCanvas(size)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, size, size)
  drawNumbers(ctx, type, die, size, color)
  return canvas.toDataURL('image/png')
}

/** mescola due colori #rrggbb (t=0 → a, t=1 → b) */
export function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16)
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t)
  return '#' + [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')
}
