// Parte "pura" della lib: niente Babylon, niente DOM, funziona anche in Node (server, test, host headless).
// Tutto quello che serve per validare stili/temi, decidere i tiri e ragionare sui dadi senza disegnarli.
export { newRollSeed } from './components/sim/prng.js'
export { splitPercentile, joinPercentile, unitsFaceValue } from './components/sim/percentile.js'
export {
  STYLE_PRESETS, ALLOWED_THEMES, sanitizeStyle, parseStyleJson,
  sanitizeMaterial, MATERIAL_PRESETS, sanitizeCustomTheme, CUSTOM_DIE_TYPES,
} from './components/style.js'
export {
  THEME_FORMAT, THEME_PACKAGE_VERSION, VISIBILITIES,
  sanitizeThemePackage, createThemePackage, parseThemePackage, stringifyThemePackage, themePackageFileName, themePackageStyle,
} from './components/themePackage.js'
export { VALID_SIDES, MAX_DICE, MAX_THEMES, parseRollNotation, randomInt } from './net.js'
