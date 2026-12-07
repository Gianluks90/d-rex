# d-rex 🎲🦖

> npm package: `dice-osaurus-rex`

Multiplayer 3D dice for the browser. The host decides the values, every client replays the **same seeded physics simulation**, and the dice land exactly where the host said — with per-player styles, materials (glass, metal, neon…) and custom themes players can make from a template.

- **Reproducible rolls** – send `{ seed, dice }` and every client runs the same fixed-step simulation, then a symmetry rotation snaps the final face to the decided value. Nobody has to trust anybody else's client.
- **Per-player style** – color, theme, material and crit/fumble effects travel with the roll, so you see everyone's dice the way they set them up.
- **Custom themes** – download a *theme template* (the die unfolded flat, like a papercraft net), draw on it, upload it. One `.dicetheme.json` file holds the whole theme.
- **Transport-agnostic networking** – works with [`peerodactyl`](https://www.npmjs.com/package/peerodactyl) (host-authoritative P2P) or anything with the same small client interface.

Built on [BabylonJS](https://www.babylonjs.com/) and [AmmoJS](https://github.com/kripken/ammo.js/) (physics in a web worker, rendering on an `OffscreenCanvas` when available). MIT licensed — see [`LICENSE`](LICENSE).

## Install

```bash
npm install dice-osaurus-rex
npm install peerodactyl trystero   # optional: only for the networking example
```

Static assets (physics engine and built-in themes) must be served by your app. Copy `node_modules/dice-osaurus-rex/dist/assets` to `public/assets/d-rex` and pass `assetPath: '/assets/d-rex/'`.

## Entry points

| Import | Contents | Runs in |
| --- | --- | --- |
| `dice-osaurus-rex` | the 3D renderer (`DiceBox`) plus everything below | browser |
| `dice-osaurus-rex/core` | validation of styles, materials, themes and theme packages; roll notation; seeds. **No Babylon, no DOM** | browser, Node, server |
| `dice-osaurus-rex/net` | `attachDiceRoom`: host decides, everybody replays | anywhere (you inject the client) |

## Quick start (local)

```js
import DiceBox, { newRollSeed } from 'dice-osaurus-rex'

const box = new DiceBox('#d-rex', {
  assetPath: '/assets/d-rex/',
  theme: 'flat',
  pixelRatio: 'auto',   // render at the real screen resolution (max 2×)
  textureSize: 1024,    // theme texture quality: 512 | 1024 | 2048
})
await box.init()

// You decide the values; the animation is identical for anyone using the same seed.
const results = await box.replay({
  seed: newRollSeed(),
  dice: [{ sides: 20, value: 17 }, { sides: 100, value: 42 }],
  style: { theme: 'flat', themeColor: '#2e8555' },
})
```

`replay` resolves with one result per logical die. A d100 uses two physical dice (tens + units), but you still pass and receive a single value.

## Multiplayer

```js
import { PeerodactylClient, trysteroTransport } from 'peerodactyl'
import { joinRoom } from 'trystero'
import { attachDiceRoom } from 'dice-osaurus-rex/net'

const client = new PeerodactylClient({
  transport: trysteroTransport(joinRoom, { appId: 'my-app' }),
})

const room = attachDiceRoom(client, {
  playRoll: (roll) => box.replay(roll),          // every client, for every roll the host decides
  registerTheme: (theme) => box.registerTheme(theme), // custom themes accepted by the host
  onProblem: (message) => console.warn(message),
})

await client.hostRoom()      // or: await client.joinRoom(code)
room.publishSnapshot()       // host only: late joiners receive the custom themes already in the room

room.roll('2d20+1d6', myStyle)   // ask the host to roll; the host picks the values
```

The host validates everything that comes from the network: allowed notation (d4–d100, up to 12 dice per roll), sanitized style (`sanitizeStyle`), and custom themes (`data:` PNG/WebP/JPEG images only, known die types, size limits).

## Style

```js
{
  name: 'Emerald',
  theme: 'flat',
  themeColor: '#2e8555',
  material: { preset: 'glass', opacity: 0.25, metallic: 0, roughness: 0.02, emissive: 0 }, // optional
  effects: { crit: '#ffd54a', fumble: '#e5484d' },  // flash color on natural 20 / 1 (null = none)
}
```

`sanitizeStyle` and `parseStyleJson` clamp every field to a safe range, so a style received from a peer can be applied as is.

### Materials

Presets (`MATERIAL_PRESETS`): `opaque` (no material, classic per-instance color), `glass`, `metal`, `obsidian`, `resin`, `ghost`, `neon`.

| Field | Range | Meaning |
| --- | --- | --- |
| `opacity` | 0.2 – 1 | below 1 the die is transparent; numbers stay opaque on the surface |
| `metallic` | 0 – 1 | PBR metalness |
| `roughness` | 0.05 – 1 | PBR roughness (blur of the reflections) |
| `emissive` | 0 – 1 | glow; on the built-in theme only the numbers glow |

Values are quantized to 0.05 steps. For each theme + color + material combination the library bakes a derived theme on demand (at most 16 are kept in memory, the oldest are disposed).

## Custom themes

A custom theme is a set of square images, one per die type, drawn over the flat theme's UV layout. The flat layout unfolds every die like a papercraft net, so adjacent faces stay connected on the image.

```js
import { renderTemplate, createThemePackage } from 'dice-osaurus-rex'

// 1. Theme template for the player to draw on (returns a canvas).
//    background: null gives a transparent "guide" layer to keep above the drawing.
const canvas = renderTemplate('d20', layout.dice.d20, { size: 2048, background: null })

// 2. Register a custom theme locally (or send it through the room with room.uploadTheme)
await box.registerTheme({
  id: 'my-theme',
  bodies: { d20: dataUrlOrBlob },
  numbers: { color: '#ffffff' },   // null if the numbers are already part of the image
})
```

Transparent areas of the image take the style's `themeColor`. Die types without an image keep the base theme.

### Theme packages

A theme package is a single JSON file (`*.dicetheme.json`) that bundles images, material and color so a theme can be saved, imported and shared.

```js
import { createThemePackage, parseThemePackage, stringifyThemePackage } from 'dice-osaurus-rex'

const pkg = createThemePackage({
  name: 'My theme',
  author: 'Gian',
  visibility: 'private',           // 'private' | 'room' | 'public'
  color: '#2e8555',
  material: { preset: 'glass' },
  numbers: { color: '#ffffff' },
  bodies: { d20: 'data:image/png;base64,…' },
})
const json = stringifyThemePackage(pkg)

const result = parseThemePackage(json)   // { ok: true, pkg } | { ok: false, errors }
```

A package can also contain only a material or a color, with no images.

## Development

```bash
npm install
npm test             # determinism, replay (incl. d100), style, percentile, layout, theme packages, networking
npm run play         # playground: open two tabs, create a room in one, join with the code in the other
npm run build        # library → dist/
npm run play:build   # static demo → dist-playground/ (internet play needs HTTPS)
```

## Known limits

- Materials have not been verified on every browser/GPU, and cross-browser determinism of the seed is only proven on Chrome/Safari on macOS.
- Emissive materials on a custom theme make the whole image glow (planned: only the numbers).
- `visibility` in a theme package is only a label for now: there is no catalog and no enforcement in the room.
- A "low graphics" mode (no transparency/reflections) is not implemented yet.
