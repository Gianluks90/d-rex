// Pacchetto tema: un solo file JSON che contiene tutto quello che serve per condividere un aspetto dei dadi
// (immagini dipinte + materiale + colore). È quello che un giocatore esporta/importa e che un domani si potrà pubblicare.
// Funzioni pure, nessuna dipendenza dal browser: l'host le usa per validare ciò che arriva dalla rete.
import { sanitizeCustomTheme, sanitizeMaterial, CUSTOM_DIE_TYPES } from './style.js'

export const THEME_FORMAT = 'd-rex-theme'
export const THEME_PACKAGE_VERSION = 1
export const VISIBILITIES = ['private', 'room', 'public'] // solo io · chi è nella stanza · pubblicabile
export const MAX_PACKAGE_CHARS = 8_000_000

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : '')
const HEX = /^#[0-9a-f]{6}$/i

/**
 * Controlla e normalizza un pacchetto arrivato da fuori (file, rete). Non si fida di niente.
 * @returns {{ ok: true, pkg: object } | { ok: false, errors: string[] }}
 */
export function sanitizeThemePackage(input) {
  const errors = []
  if (!input || typeof input !== 'object') return { ok: false, errors: ['the package must be an object'] }
  if (input.format !== THEME_FORMAT) errors.push(`format must be "${THEME_FORMAT}"`)
  if (!Number.isInteger(input.version) || input.version < 1) errors.push('invalid version')
  else if (input.version > THEME_PACKAGE_VERSION) errors.push(`version ${input.version} is too new (this library supports up to ${THEME_PACKAGE_VERSION})`)

  const name = clean(input.name, 40)
  if (!name) errors.push('a name is required')
  const visibility = VISIBILITIES.includes(input.visibility) ? input.visibility : 'private'
  const color = HEX.test(input.color) ? input.color.toLowerCase() : null
  const material = sanitizeMaterial(input.material)

  let bodies = {}, numbers = { color: '#ffffff' }
  if (input.bodies && Object.keys(input.bodies).length) {
    const r = sanitizeCustomTheme({ bodies: input.bodies, numbers: input.numbers })
    if (!r.ok) errors.push(r.error)
    else ({ bodies, numbers } = r.theme)
  } else if (input.numbers && typeof input.numbers === 'object') {
    numbers = { color: input.numbers.color === null ? null : HEX.test(input.numbers.color) ? input.numbers.color.toLowerCase() : '#ffffff' }
  }
  if (!Object.keys(bodies).length && !material && !color) errors.push('the package is empty: it needs images, a material or a color')

  const pkg = {
    format: THEME_FORMAT,
    version: THEME_PACKAGE_VERSION,
    name,
    author: clean(input.author, 40),
    description: clean(input.description, 200),
    visibility,
    color,
    material,
    numbers,
    bodies,
  }
  if (JSON.stringify(pkg).length > MAX_PACKAGE_CHARS) errors.push('package too large')
  return errors.length ? { ok: false, errors } : { ok: true, pkg }
}

/** Builds a package from separate parts (throws a readable error if something is wrong). */
export function createThemePackage({ name, author = '', description = '', visibility = 'private', color = null, material = null, numbers, bodies = {} } = {}) {
  const r = sanitizeThemePackage({ format: THEME_FORMAT, version: THEME_PACKAGE_VERSION, name, author, description, visibility, color, material, numbers, bodies })
  if (!r.ok) throw new Error(r.errors.join(' · '))
  return r.pkg
}

/** Legge un pacchetto da testo JSON (file importato). */
export function parseThemePackage(text) {
  let raw
  try { raw = JSON.parse(text) } catch { return { ok: false, errors: ['not valid JSON'] } }
  return sanitizeThemePackage(raw)
}

export const stringifyThemePackage = (pkg) => JSON.stringify(pkg)

/** nome file sicuro per il download: "Smeraldo di Gian" → "smeraldo-di-gian.dicetheme.json" */
export function themePackageFileName(pkg) {
  const slug = pkg.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tema'
  return `${slug}.dicetheme.json`
}

/** la parte "stile" del pacchetto: da applicare con setStyle / inviare agli altri */
export const themePackageStyle = (pkg) => ({ ...(pkg.color ? { themeColor: pkg.color } : {}), material: pkg.material })

export { CUSTOM_DIE_TYPES }
