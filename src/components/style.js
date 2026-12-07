// Stile dei dadi per giocatore, descrivibile come JSON (un "tema").
// Lo stile cambia SOLO l'aspetto: la fisica resta identica per tutti,
// altrimenti i client divergerebbero. Viaggia nell'evento del tiro ma non tocca seed né valori.
//
// Formato (tutti i campi opzionali):
// {
//   "name": "Rubino",
//   "theme": "default",            // cartella in assets/d-rex/themes (deve stare in ALLOWED_THEMES)
//   "themeColor": "#c0262d",       // #rrggbb
//   "material": { "preset": "glass", "opacity": 0.4, "metallic": 0, "roughness": 0.1, "emissive": 0 },  // opzionale
//   "effects": {
//     "crit":   "#ffd54a",         // bagliore su d20 = 20 (null = nessuno)
//     "fumble": "#e5484d"          // bagliore su d20 = 1  (null = nessuno)
//   }
// }

// Materiale (opzionale): trasparenza, metallo, rugosità, luminosità. Va nello stile e viaggia in rete: sono solo 4 numeri,
// l'host li limita a intervalli sicuri. Senza materiale (o "opaque") i dadi usano il materiale classico con colore per istanza.
export const MATERIAL_PRESETS = {
  opaque: { opacity: 1, metallic: 0, roughness: 0.6, emissive: 0 },
  glass: { opacity: 0.25, metallic: 0, roughness: 0.02, emissive: 0 },
  metal: { opacity: 1, metallic: 1, roughness: 0.3, emissive: 0 },
  obsidian: { opacity: 1, metallic: 0.2, roughness: 0.05, emissive: 0 },
  resin: { opacity: 0.7, metallic: 0, roughness: 0.4, emissive: 0 },
  ghost: { opacity: 0.2, metallic: 0, roughness: 0.9, emissive: 0 },
  neon: { opacity: 1, metallic: 0, roughness: 0.5, emissive: 1 },
}
const MATERIAL_RANGES = { opacity: [0.2, 1], metallic: [0, 1], roughness: [0.05, 1], emissive: [0, 1] }
const quant = (v) => Math.round(v * 20) / 20 // passi di 0.05: pochi valori diversi = pochi temi da creare

/**
 * Pulisce un materiale arrivato dalla rete. Ritorna null se è il materiale classico (nessun materiale o preset "opaque" senza modifiche).
 * @returns {{ preset: string, opacity: number, metallic: number, roughness: number, emissive: number } | null}
 */
export function sanitizeMaterial(m) {
  if (!m || typeof m !== 'object') return null
  const base = MATERIAL_PRESETS[m.preset] ?? MATERIAL_PRESETS.opaque
  const out = { preset: MATERIAL_PRESETS[m.preset] ? m.preset : 'custom' }
  for (const [k, [lo, hi]] of Object.entries(MATERIAL_RANGES)) {
    const v = Number.isFinite(m[k]) ? m[k] : base[k]
    out[k] = quant(Math.min(hi, Math.max(lo, v)))
  }
  const same = Object.keys(MATERIAL_RANGES).every((k) => out[k] === quant(MATERIAL_PRESETS.opaque[k]))
  return same ? null : out
}

const DEFAULT_EFFECTS = { crit: '#ffd54a', fumble: '#e5484d' }

export const STYLE_PRESETS = {
  emerald: { name: 'Emerald', theme: 'default', themeColor: '#2e8555', effects: { ...DEFAULT_EFFECTS } },
  ruby: { name: 'Ruby', theme: 'default', themeColor: '#c0262d', effects: { ...DEFAULT_EFFECTS } },
  sapphire: { name: 'Sapphire', theme: 'default', themeColor: '#2a5db0', effects: { crit: '#6ec1ff', fumble: '#e5484d' } },
  gold: { name: 'Gold', theme: 'default', themeColor: '#d9a520', effects: { crit: '#fff2b0', fumble: '#e5484d' } },
  violet: { name: 'Violet', theme: 'default', themeColor: '#7b3fb0', effects: { crit: '#d9a6ff', fumble: '#e5484d' } },
  obsidian: { name: 'Obsidian', theme: 'default', themeColor: '#23252b', effects: { crit: '#ffffff', fumble: '#e5484d' } },
  ivory: { name: 'Ivory', theme: 'default', themeColor: '#ece3cf', effects: { ...DEFAULT_EFFECTS } },
}

// temi (cartelle in assets/d-rex/themes) che l'host accetta: "default" (atlas originale) e "flat" (UV a facce piatte). Si estende qui.
export const ALLOWED_THEMES = ['default', 'flat']

const HEX = /^#[0-9a-f]{6}$/i
const isHex = (v) => typeof v === 'string' && HEX.test(v)

/**
 * Pulisce uno stile arrivato dalla rete (da usare sull'host prima del broadcast):
 * accetta solo un tema noto, colori #rrggbb e un nome corto; il resto viene scartato.
 * @returns {{ name: string, theme: string, themeColor: string, effects: { crit: string|null, fumble: string|null }, material: object|null }}
 */
export function sanitizeStyle(style, fallback = STYLE_PRESETS.emerald, extraThemes = []) {
  const effect = (key) => {
    const v = style?.effects?.[key]
    if (v === null) return null
    return isHex(v) ? v.toLowerCase() : (fallback.effects?.[key] ?? DEFAULT_EFFECTS[key])
  }
  return {
    name: typeof style?.name === 'string' ? style.name.slice(0, 24) : (fallback.name ?? ''),
    theme: ALLOWED_THEMES.includes(style?.theme) || extraThemes.includes(style?.theme) ? style.theme : fallback.theme,
    themeColor: isHex(style?.themeColor) ? style.themeColor.toLowerCase() : fallback.themeColor,
    effects: { crit: effect('crit'), fumble: effect('fumble') },
    material: sanitizeMaterial(style?.material),
  }
}

/**
 * Legge un tema scritto a mano (JSON) e dice cosa non va, così l'editor può mostrarlo.
 * @returns {{ ok: boolean, style?: ReturnType<typeof sanitizeStyle>, errors: string[] }}
 */
export function parseStyleJson(text, extraThemes = []) {
  let raw
  try { raw = JSON.parse(text) } catch (e) { return { ok: false, errors: [`Invalid JSON: ${e.message}`] } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['il tema deve essere un oggetto { … }'] }
  const errors = []
  if (raw.theme !== undefined && !ALLOWED_THEMES.includes(raw.theme) && !extraThemes.includes(raw.theme)) errors.push(`theme "${raw.theme}" is not allowed (valid: ${ALLOWED_THEMES.join(', ')})`)
  if (raw.themeColor !== undefined && !isHex(raw.themeColor)) errors.push('themeColor must be #rrggbb')
  for (const k of ['crit', 'fumble']) {
    const v = raw.effects?.[k]
    if (v !== undefined && v !== null && !isHex(v)) errors.push(`effects.${k} must be #rrggbb or null`)
  }
  if (raw.material !== undefined && raw.material !== null) {
    if (typeof raw.material !== 'object') errors.push('material must be an object')
    else for (const [k, [lo, hi]] of Object.entries(MATERIAL_RANGES)) {
      const v = raw.material[k]
      if (v !== undefined && (!Number.isFinite(v) || v < lo || v > hi)) errors.push(`material.${k} must be a number between ${lo} e ${hi}`)
    }
  }
  return { ok: errors.length === 0, style: sanitizeStyle(raw, undefined, extraThemes), errors }
}

// ---- temi caricati dai giocatori (pittura sul template) -------------------------------------------------
export const CUSTOM_DIE_TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']
const IMAGE_URL = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/
export const MAX_CUSTOM_IMAGE_CHARS = 1_250_000 // ~900 KB di immagine per tipo di dado

/**
 * Valida un tema inviato da un giocatore (da usare sull'host): solo immagini data-URL note, dimensioni limitate,
 * solo tipi di dado esistenti, colore dei numeri #rrggbb oppure null (numeri già dipinti dal giocatore).
 * @returns {{ ok: true, theme: { bodies: Record<string,string>, numbers: { color: string|null } } } | { ok: false, error: string }}
 */
export function sanitizeCustomTheme(input) {
  const bodies = {}
  const src = input?.bodies
  if (!src || typeof src !== 'object') return { ok: false, error: 'images are required (bodies)' }
  for (const [type, url] of Object.entries(src)) {
    if (!CUSTOM_DIE_TYPES.includes(type)) return { ok: false, error: `unknown die type: ${type}` }
    if (typeof url !== 'string' || url.length > MAX_CUSTOM_IMAGE_CHARS || !IMAGE_URL.test(url)) return { ok: false, error: `invalid image for ${type}` }
    bodies[type] = url
  }
  if (!Object.keys(bodies).length) return { ok: false, error: 'no images' }
  const c = input?.numbers?.color
  const color = c === null ? null : isHex(c) ? c.toLowerCase() : '#ffffff'
  return { ok: true, theme: { bodies, numbers: { color } } }
}
