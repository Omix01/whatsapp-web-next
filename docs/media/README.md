# Documentation media

Animated SVG, HTML and GIF assets in this folder (and the copies in
`site/public/media/`) are generated from code, not edited by hand:

```sh
npm run media:generate   # regenerate the SVG sets
npm run media:tour       # regenerate tour.html from tools/media sources
npm run media:gifs       # regenerate tour.html + tour-{light,dark}.gif (needs local Chrome)
npm run media:check      # offline: fail if committed SVG, HTML or GIF assets are stale
```

`npm run docs:check` runs the tour and GIF checks, so CI catches stale assets
without needing Chrome or a network connection.

## Why self-contained animated SVGs

GitHub renders README images through its image proxy inside an `<img>` element.
That environment plays CSS `@keyframes` and SMIL animation, but blocks scripts,
external fonts and external images. VitePress can inline the same files in a
`<picture>` with light and dark variants.

The generator (`tools/media/generate-animations.mjs`) and kit
(`tools/media/svg-kit.mjs`) therefore follow these rules:

- System font stacks only (`-apple-system`, Segoe UI, Helvetica, Arial, and a
  monospace stack). No web fonts, `@import` or `<link>`.
- Animation is CSS `@keyframes` inside `<style>`, wrapped in
  `@media (prefers-reduced-motion: no-preference)` so reduced-motion users and
  static renderers see the final state.
- No `<script>`, `<foreignObject>`, external references or interactive handlers.
- Every set has light and dark variants; the hero also has a phone variant used
  by the README's `<picture>` and the VitePress hero banner.
- Zero runtime or build dependencies: generation is deterministic and offline.

## The green-thread motif

All three animation sets share one visual idea: a green thread — the message
being written, delivered and carried across projects — moves through every
scene. The hero reveals `!ping`, shows the typing dots, streams a dashed green
thread into the `pong` reply and draws both delivery checks before highlighting
the `msg.reply('pong')` event. The ecosystem board highlights the T1 chips
(whatsapp-web.js drop-in, opt-in wa-js facade), streams the three tier flows and
pulses the hub halo. The auto-heal pipeline sweeps a travelling card highlight
and a bottom scan line across the five stages. Each timeline is a CSS
`@keyframes` loop gated by `prefers-reduced-motion`.

## The 12-second tour (HTML + GIF)

The explainer tour is authored once in `tools/media/`:

- `tour.css` — light/dark tokens, stage, HUD, progress and chapter layouts.
- `tour-body.html` — HUD, six chapters and chapter/transport controls.
- `tour-client.js` — the deterministic timeline (`window.__tour.seek(ms)`),
  chapter reveals, matrix cells and `postMessage` bridge for the embed.
- `tour.mjs` — assembles the sources into the self-contained `tour.html`.
  Chapter 3 derives its matrix and 114 mapped / 90 gap counts from
  `compat/ecosystem-api.json`, so the tour cannot drift from the generated
  ecosystem docs.
- `generate-tour.mjs` — writes `tour.html` to both media folders;
  `--check` fails if the committed copies are stale.
- `gif-encoder.mjs` — zero-dependency GIF89a encoder: PNG decode with
  `node:zlib`, median-cut 255-colour palette, LZW, transparent delta frames and
  a fingerprint comment.
- `generate-gifs.mjs` — renders 120 frames at 640×360, 10 fps (2 s per chapter)
  for light and dark using local Chrome through Puppeteer, then encodes each
  loop and writes `tour-light.gif` and `tour-dark.gif` to both folders. Set
  `CHROME_PATH` if Chrome is not in a standard location.
- `check-gifs.mjs` — offline structural verifier: parses GIF89a blocks, checks
  dimensions, 120 frames, frame delays totalling 12 s, 256-entry global colour
  table, transparent delta frames, infinite loop extension, trailer, the
  embedded `wwn-tour:v1;fp=<tour fingerprint>;theme=<theme>` comment against
  the current tour sources, and byte equality between the two media folders.

The interactive VitePress section wraps `tour.html?embed=1` in an iframe
(`ExplainerTour.vue`) and drives it with `postMessage` for theme, chapter and
play/pause. The README embeds the looping GIFs in a `<picture>` so light and
dark readers get the right loop.

## Files

| Asset | Used by |
| --- | --- |
| `hero-{light,dark,phone}.svg` | README hero, VitePress home hero banner |
| `ecosystem-{light,dark}.svg` | VitePress home page migration section |
| `autoheal-{light,dark}.svg` | README compatibility section, VitePress home page |
| `tour.html` | VitePress home interactive tour iframe (`/media/tour.html?embed=1`) |
| `tour-{light,dark}.gif` | README 12-second tour, VitePress tour fallback links |

`ANIMATION_RESEARCH.md` in the parent workspace records the comparison of
animation tooling behind this choice.
