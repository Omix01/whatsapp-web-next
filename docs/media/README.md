# Documentation media

Animated SVG assets in this folder (and the copies in `site/public/media/`) are
generated from code, not edited by hand:

```sh
npm run media:generate   # regenerate docs/media and site/public/media
npm run media:check      # fail if committed assets differ from the generator
```

`npm run docs:check` runs `media:check`, so CI catches stale assets.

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

## Files

| Asset | Used by |
| --- | --- |
| `hero-{light,dark,phone}.svg` | README hero, VitePress home hero banner |
| `ecosystem-{light,dark}.svg` | VitePress home page migration section |
| `autoheal-{light,dark}.svg` | README compatibility section, VitePress home page |

`ANIMATION_RESEARCH.md` in the parent workspace records the comparison of
animation tooling behind this choice.
