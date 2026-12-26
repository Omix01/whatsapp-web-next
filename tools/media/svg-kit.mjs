/**
 * Tiny zero-dependency SVG kit for documentation animations.
 *
 * The output is self-contained: CSS @keyframes plus system fonts only, so the
 * same file works inside a VitePress page and inside a GitHub README <img>.
 * Scripts, external fonts and external images are never used.
 */

export const SANS =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";
export const MONO =
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

export const THEMES = {
    light: {
        bg: '#fbfbfa',
        panel: '#ffffff',
        panel2: '#f3f2ee',
        border: '#e4e3dc',
        text: '#0b0b0b',
        text2: '#4a4945',
        muted: '#85847e',
        dots: '#e2e1da',
        accent: '#178a57',
        accentText: '#0f6b42',
        accentSoft: '#e2f3ea',
        accentBorder: '#b7e0c8',
        onAccent: '#ffffff',
        blue: '#2a78d6',
        blueSoft: '#e6f0fb',
        warn: '#a85a0c',
        warnSoft: '#fbefdc',
    },
    dark: {
        bg: '#0f1110',
        panel: '#171b18',
        panel2: '#1f2521',
        border: '#2a332d',
        text: '#f1f3ef',
        text2: '#b7c0b9',
        muted: '#7f8a82',
        dots: '#263029',
        accent: '#3ddc84',
        accentText: '#7de8ad',
        accentSoft: '#14291d',
        accentBorder: '#245238',
        onAccent: '#08130d',
        blue: '#6aa7f0',
        blueSoft: '#15253a',
        warn: '#f0b35e',
        warnSoft: '#2e2510',
    },
};

const MOTION = '(prefers-reduced-motion: no-preference)';

export function r(value) {
    return Math.round(value * 10) / 10;
}

export function esc(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function textWidth(value, size, mono = false) {
    return [...String(value)].length * size * (mono ? 0.6 : 0.56);
}

export function text(x, y, value, opts = {}) {
    const {
        size = 13,
        fill = '#000',
        weight = 400,
        anchor = 'start',
        mono = false,
        opacity,
        cls = '',
        ls,
    } = opts;
    const classes = [mono ? 'mono' : '', cls].filter(Boolean).join(' ');
    const attrs = [
        `x="${r(x)}"`,
        `y="${r(y)}"`,
        `font-size="${r(size)}"`,
        `fill="${fill}"`,
    ];
    if (weight !== 400) attrs.push(`font-weight="${weight}"`);
    if (anchor !== 'start') attrs.push(`text-anchor="${anchor}"`);
    if (classes) attrs.push(`class="${classes}"`);
    if (opacity !== undefined) attrs.push(`opacity="${opacity}"`);
    if (ls !== undefined) attrs.push(`letter-spacing="${ls}"`);
    return `<text ${attrs.join(' ')}>${esc(value)}</text>`;
}

export function rect(x, y, w, h, opts = {}) {
    const {
        rx = 0,
        fill = 'none',
        stroke,
        sw = 1,
        opacity,
        cls = '',
        extra = '',
    } = opts;
    const attrs = [
        `x="${r(x)}"`,
        `y="${r(y)}"`,
        `width="${r(w)}"`,
        `height="${r(h)}"`,
        `rx="${r(rx)}"`,
        `fill="${fill}"`,
    ];
    if (stroke) attrs.push(`stroke="${stroke}"`, `stroke-width="${sw}"`);
    if (opacity !== undefined) attrs.push(`opacity="${opacity}"`);
    if (cls) attrs.push(`class="${cls}"`);
    if (extra) attrs.push(extra);
    return `<rect ${attrs.join(' ')}/>`;
}

export function circle(cx, cy, radius, opts = {}) {
    const {
        fill = 'none',
        stroke,
        sw = 1,
        opacity,
        cls = '',
        extra = '',
    } = opts;
    const attrs = [
        `cx="${r(cx)}"`,
        `cy="${r(cy)}"`,
        `r="${r(radius)}"`,
        `fill="${fill}"`,
    ];
    if (stroke) attrs.push(`stroke="${stroke}"`, `stroke-width="${sw}"`);
    if (opacity !== undefined) attrs.push(`opacity="${opacity}"`);
    if (cls) attrs.push(`class="${cls}"`);
    if (extra) attrs.push(extra);
    return `<circle ${attrs.join(' ')}/>`;
}

export function pillWidth(label, size = 11.5, mono = false, padX = 12) {
    return Math.ceil(textWidth(label, size, mono) + padX * 2);
}

export function pill(x, y, label, opts = {}) {
    const {
        size = 11.5,
        mono = false,
        fill = 'none',
        stroke,
        color,
        weight = 500,
        height = 28,
        rx = 14,
        padX = 12,
        width,
        opacity,
        cls = '',
    } = opts;
    const w = width ?? pillWidth(label, size, mono, padX);
    const body = [
        rect(x, y, w, height, { rx, fill, stroke, opacity }),
        text(x + w / 2, y + height / 2 + size * 0.35, label, {
            size,
            fill: color ?? '#000',
            weight,
            anchor: 'middle',
            mono,
        }),
    ].join('');
    return cls ? `<g class="${cls}">${body}</g>` : body;
}

export function check(x, y, color, cls = '') {
    return `<path${cls ? ` class="${cls}"` : ''} d="M${r(x)} ${r(y)} l5 5 l10 -11" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function svgDoc({ w, h, title, desc, css = '', defs = '', body }) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="wwn-title wwn-desc">
<title id="wwn-title">${esc(title)}</title>
<desc id="wwn-desc">${esc(desc)}</desc>
<defs>${defs}</defs>
<style>*{box-sizing:border-box}text{font-family:${SANS}}.mono{font-family:${MONO}}${css}</style>
${body}
</svg>
`;
}

export function brandMark(t, x, y, size = 34) {
    const s = size;
    const glyph = [
        `<path d="M${r(x + s * 0.23)} ${r(y + s * 0.72)} L${r(x + s * 0.23)} ${r(y + s * 0.28)} Q${r(x + s * 0.23)} ${r(y + s * 0.22)} ${r(x + s * 0.3)} ${r(y + s * 0.22)} L${r(x + s * 0.72)} ${r(y + s * 0.22)} Q${r(x + s * 0.78)} ${r(y + s * 0.22)} ${r(x + s * 0.78)} ${r(y + s * 0.28)} L${r(x + s * 0.78)} ${r(y + s * 0.56)} Q${r(x + s * 0.78)} ${r(y + s * 0.62)} ${r(x + s * 0.72)} ${r(y + s * 0.62)} L${r(x + s * 0.4)} ${r(y + s * 0.62)} Z" fill="none" stroke="${t.onAccent}" stroke-width="${r(s * 0.075)}" stroke-linejoin="round"/>`,
        circle(x + s * 0.4, y + s * 0.42, s * 0.035, {
            fill: t.onAccent,
        }),
        circle(x + s * 0.51, y + s * 0.42, s * 0.035, {
            fill: t.onAccent,
        }),
        circle(x + s * 0.62, y + s * 0.42, s * 0.035, {
            fill: t.onAccent,
        }),
    ].join('');
    return [rect(x, y, s, s, { rx: s * 0.28, fill: t.accent }), glyph].join('');
}

function heroMotion(total = 8) {
    return `@media ${MOTION}{
@keyframes wwn-in{0%{opacity:0;transform:translate(-10px,8px)}5%,86%{opacity:1;transform:none}95%,100%{opacity:0;transform:translateY(-4px)}}
.in1{animation:wwn-in ${total}s ease infinite}
@keyframes wwn-pop{0%,30%{opacity:0;transform:translateY(10px)}38%,86%{opacity:1;transform:none}95%,100%{opacity:0;transform:translateY(-4px)}}
.b2{animation:wwn-pop ${total}s ease infinite}
@keyframes wwn-typing{0%,8%{opacity:0}12%,30%{opacity:1}35%,100%{opacity:0}}
.typing{animation:wwn-typing ${total}s ease infinite}
@keyframes wwn-blink{0%,100%{opacity:.35;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}
.typing circle{animation:wwn-blink 1.1s ease-in-out infinite}
.typing circle:nth-child(2){animation-delay:.16s}
.typing circle:nth-child(3){animation-delay:.32s}
@keyframes wwn-draw{0%,40%{stroke-dashoffset:24}47%,86%{stroke-dashoffset:0}94%,100%{stroke-dashoffset:24}}
.chk{stroke-dasharray:24;animation:wwn-draw ${total}s ease infinite}
.chk2{animation-delay:.18s}
@keyframes wwn-evt{0%,44%{opacity:.55}52%,86%{opacity:1}95%,100%{opacity:.55}}
.evt{animation:wwn-evt ${total}s ease infinite}
@keyframes wwn-pulse{0%,100%{opacity:.5}50%{opacity:1}}
.pulse{animation:wwn-pulse ${total}s ease infinite}
@keyframes wwn-thread{0%,30%{opacity:0}38%,84%{opacity:1}94%,100%{opacity:0}}
@keyframes wwn-dash{to{stroke-dashoffset:-26}}
.thread{stroke-dasharray:5 8;animation:wwn-thread ${total}s ease infinite,wwn-dash 1.1s linear infinite}
}`;
}

function drawChat(t, layout) {
    const { x, y, w, h, compact = false, mark = false } = layout;
    const parts = [];
    parts.push(
        rect(x, y, w, h, {
            rx: 24,
            fill: t.panel,
            stroke: t.border,
            sw: 1.2,
        }),
    );
    parts.push(rect(x + 22, y + 22, 32, 32, { rx: 10, fill: t.accentSoft }));
    parts.push(
        text(x + 38, y + 43, 'W', {
            size: 15,
            fill: t.accentText,
            weight: 700,
            anchor: 'middle',
        }),
    );
    parts.push(
        text(x + 66, y + 33, 'WhatsApp Web', {
            size: 14,
            fill: t.text,
            weight: 600,
        }),
    );
    parts.push(circle(x + 70, y + 46, 3.5, { fill: t.accent, cls: 'pulse' }));
    parts.push(
        text(x + 80, y + 50, 'connected', {
            size: 11,
            fill: t.muted,
        }),
    );
    parts.push(
        rect(x + 22, y + 68, w - 44, 1, {
            fill: t.border,
        }),
    );

    const inX = x + 24;
    const inY = y + (compact ? 82 : 88);
    const inW = compact ? 138 : 154;
    const inH = 40;
    parts.push(
        `<g class="in1">${[
            rect(inX, inY, inW, inH, {
                rx: 14,
                fill: t.panel2,
                stroke: t.border,
            }),
            text(inX + 18, inY + 26, '!ping', {
                size: 14,
                fill: t.text,
                mono: true,
                weight: 600,
            }),
        ].join('')}</g>`,
    );

    const outW = compact ? 168 : 196;
    const outH = 42;
    const outX = x + w - 24 - outW;
    const outY = y + (compact ? 134 : 146);
    const threadD = compact
        ? `M ${r(inX + inW - 16)} ${r(inY + inH)} C ${r(inX + inW - 16)} ${r(inY + inH + 14)} ${r(outX - 30)} ${r(outY + 18)} ${r(outX + 8)} ${r(outY + 18)}`
        : `M ${r(inX + inW - 20)} ${r(inY + inH)} C ${r(inX + inW - 20)} ${r(inY + inH + 22)} ${r(outX - 36)} ${r(outY + 18)} ${r(outX + 8)} ${r(outY + 18)}`;
    parts.push(
        `<path class="thread" d="${threadD}" fill="none" stroke="${t.accent}" stroke-width="2" stroke-linecap="round" opacity="0.9"/>`,
    );
    parts.push(
        `<g class="b2">${[
            rect(outX, outY, outW, outH, {
                rx: 14,
                fill: t.accentSoft,
                stroke: t.accentBorder,
            }),
            text(outX + 18, outY + 27, 'pong', {
                size: 14,
                fill: t.text,
                mono: true,
                weight: 600,
            }),
            check(outX + outW - 36, outY + 22, t.accent, 'chk'),
            check(outX + outW - 28, outY + 22, t.accent, 'chk chk2'),
        ].join('')}</g>`,
    );

    const typeY = y + (compact ? 190 : 210);
    parts.push(
        `<g class="typing">${[
            rect(inX, typeY, 70, 32, {
                rx: 14,
                fill: t.panel2,
                stroke: t.border,
            }),
            circle(inX + 19, typeY + 16, 3.2, { fill: t.muted }),
            circle(inX + 35, typeY + 16, 3.2, { fill: t.muted }),
            circle(inX + 51, typeY + 16, 3.2, { fill: t.muted }),
        ].join('')}</g>`,
    );

    const evtX = x + 24;
    const evtY = y + (compact ? 234 : 256);
    const evtW = w - 48;
    const evtH = compact ? 42 : 56;
    parts.push(
        `<g class="evt">${[
            rect(evtX, evtY, evtW, evtH, {
                rx: 14,
                fill: t.bg,
                stroke: t.border,
            }),
            text(evtX + 16, evtY + (compact ? 26 : 23), "msg.reply('pong')", {
                size: 11.5,
                fill: t.accentText,
                mono: true,
                weight: 600,
            }),
            compact
                ? ''
                : text(evtX + 16, evtY + 42, '→ queued, then sent once', {
                      size: 11.5,
                      fill: t.text2,
                  }),
        ].join('')}</g>`,
    );

    if (mark) {
        const pillW = 112;
        const px = x + w - pillW - 8;
        const py = y - 14;
        parts.push(
            `<g class="pulse">${[
                rect(px, py, pillW, 28, {
                    rx: 14,
                    fill: t.accent,
                    stroke: t.accentBorder,
                }),
                circle(px + 16, py + 14, 3.5, { fill: t.onAccent }),
                text(px + 26, py + 18, 'compat: green', {
                    size: 11,
                    fill: t.onAccent,
                    weight: 600,
                }),
            ].join('')}</g>`,
        );
    }

    return parts.join('');
}

export function buildHero(themeName, wide) {
    const t = THEMES[themeName];
    const W = wide ? 1000 : 420;
    const H = wide ? 500 : 600;
    const css = heroMotion();
    const defs = wide
        ? `<pattern id="wwn-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.2" fill="${t.dots}"/></pattern>`
        : '';
    const parts = [];
    parts.push(rect(0, 0, W, H, { rx: wide ? 28 : 24, fill: t.bg }));
    if (wide) {
        parts.push(
            rect(536, 28, 440, 444, {
                rx: 24,
                fill: 'url(#wwn-dots)',
                opacity: 0.55,
            }),
        );
    }

    if (wide) {
        parts.push(brandMark(t, 48, 44, 34));
        parts.push(
            text(92, 67, 'whatsapp-web-next', {
                size: 15,
                fill: t.text,
                weight: 700,
            }),
        );
        parts.push(
            text(48, 136, 'NODE.JS · WHATSAPP WEB CLIENT', {
                size: 11.5,
                fill: t.accentText,
                mono: true,
                weight: 600,
                ls: 1,
            }),
        );
        parts.push(
            text(48, 190, 'One client.', {
                size: 44,
                fill: t.text,
                weight: 700,
                ls: -1,
            }),
        );
        parts.push(
            text(48, 234, 'Every WhatsApp workflow.', {
                size: 34,
                fill: t.text,
                weight: 700,
                ls: -0.7,
            }),
        );
        parts.push(
            text(48, 272, 'Send messages, media, groups, polls and more', {
                size: 15.5,
                fill: t.text2,
            }),
        );
        parts.push(
            text(
                48,
                294,
                'through a maintained, whatsapp-web.js-compatible API.',
                {
                    size: 15.5,
                    fill: t.text2,
                },
            ),
        );

        const ctaLabel = 'npm i whatsapp-web-next';
        const ctaW = pillWidth(ctaLabel, 12.5, true, 16);
        parts.push(
            pill(48, 326, ctaLabel, {
                size: 12.5,
                mono: true,
                weight: 600,
                height: 34,
                rx: 17,
                fill: t.accent,
                stroke: t.accentBorder,
                color: t.onAccent,
                width: ctaW,
                padX: 16,
            }),
        );
        parts.push(
            pill(48 + ctaW + 10, 326, '12 ecosystem guides', {
                size: 12,
                mono: false,
                weight: 600,
                height: 34,
                rx: 17,
                fill: t.panel,
                stroke: t.border,
                color: t.text,
                padX: 14,
            }),
        );

        const chips = [
            'wwebjs-compatible',
            'migration mappings',
            'read-only auto-heal',
        ];
        let chipX = 48;
        for (const chip of chips) {
            const cw = pillWidth(chip, 11, false, 10);
            parts.push(
                pill(chipX, 382, chip, {
                    size: 11,
                    height: 26,
                    rx: 13,
                    fill: t.panel,
                    stroke: t.border,
                    color: t.text2,
                    weight: 500,
                    width: cw,
                    padX: 10,
                }),
            );
            chipX += cw + 8;
        }

        parts.push(
            drawChat(t, {
                x: 560,
                y: 86,
                w: 392,
                h: 352,
                compact: false,
                mark: true,
            }),
        );
        parts.push(
            text(48, 466, 'Apache-2.0 · community maintained', {
                size: 11,
                fill: t.muted,
            }),
        );
    } else {
        parts.push(brandMark(t, 24, 24, 30));
        parts.push(
            text(64, 44, 'whatsapp-web-next', {
                size: 14,
                fill: t.text,
                weight: 700,
            }),
        );
        parts.push(
            text(24, 92, 'NODE.JS · WHATSAPP WEB CLIENT', {
                size: 10,
                fill: t.accentText,
                mono: true,
                weight: 600,
                ls: 0.6,
            }),
        );
        parts.push(
            text(24, 136, 'One client.', {
                size: 36,
                fill: t.text,
                weight: 700,
                ls: -0.8,
            }),
        );
        parts.push(
            text(24, 172, 'Every WhatsApp workflow.', {
                size: 25,
                fill: t.text,
                weight: 700,
                ls: -0.5,
            }),
        );
        parts.push(
            text(24, 200, 'Messages, media, groups, polls and more', {
                size: 13,
                fill: t.text2,
            }),
        );
        parts.push(
            text(24, 219, 'through a maintained wwebjs-compatible API.', {
                size: 13,
                fill: t.text2,
            }),
        );
        parts.push(
            pill(24, 238, 'npm i whatsapp-web-next', {
                size: 12,
                mono: true,
                weight: 600,
                height: 32,
                rx: 16,
                fill: t.accent,
                stroke: t.accentBorder,
                color: t.onAccent,
                padX: 14,
            }),
        );
        parts.push(
            drawChat(t, {
                x: 24,
                y: 292,
                w: 372,
                h: 292,
                compact: true,
                mark: false,
            }),
        );
    }

    return svgDoc({
        w: W,
        h: H,
        title: 'whatsapp-web-next: one client for every WhatsApp workflow',
        desc: 'An animated chat shows an incoming ping, a typing indicator and a moving green thread into a pong reply with delivery checks, while an event pill shows msg.reply pong — alongside the package name, Node.js compatibility and 12 ecosystem migration guides.',
        css,
        defs,
        body: parts.join('\n'),
    });
}

export function buildEcosystem(themeName) {
    const t = THEMES[themeName];
    const W = 1000;
    const H = 470;
    const css = `@media ${MOTION}{
@keyframes wwn-flow{to{stroke-dashoffset:-28}}
.flow{stroke-dasharray:7 7;animation:wwn-flow 1.1s linear infinite}
@keyframes wwn-glow{0%,100%{opacity:.45}50%{opacity:1}}
.hub{animation:wwn-glow 4s ease infinite}
@keyframes wwn-halo{0%,100%{opacity:.1}50%{opacity:.55}}
.halo{animation:wwn-halo 4s ease infinite}
@keyframes wwn-step{0%,100%{opacity:.55}50%{opacity:1}}
.lane{animation:wwn-step 5s ease infinite}
.lane2{animation:wwn-step 5s ease 1.2s infinite}
.lane3{animation:wwn-step 5s ease 2.4s infinite}
}`;
    const parts = [];
    parts.push(rect(0, 0, W, H, { rx: 28, fill: t.bg }));
    parts.push(
        text(48, 58, '12 projects. One migration path.', {
            size: 26,
            fill: t.text,
            weight: 700,
            ls: -0.5,
        }),
    );
    parts.push(
        text(
            48,
            84,
            'Business-logic API mapping, honest support tiers, and one client at the centre.',
            {
                size: 13.5,
                fill: t.text2,
            },
        ),
    );

    const lanes = [
        {
            key: 'T1',
            label: 'T1 · Native / Facade',
            y: 112,
            h: 72,
            chips: ['whatsapp-web.js', 'wa-js'],
            cls: 'lane',
        },
        {
            key: 'T2',
            label: 'T2 · Migration guide + mapping',
            y: 196,
            h: 92,
            chips: ['Baileys', 'open-wa', 'WaSP', 'camouchat-whatsapp'],
            cls: 'lane lane2',
        },
        {
            key: 'T3',
            label: 'T3 · Guide + interop route',
            y: 300,
            h: 112,
            chips: [
                'whatsmeow',
                'astra-engine',
                'aiowapy',
                'waSocket',
                'OpenWA',
            ],
            extraChips: ['whatsmeow_flutter_bridge'],
            cls: 'lane lane3',
        },
    ];

    const laneRight = 632;
    for (const lane of lanes) {
        parts.push(
            `<g class="${lane.cls}">${[
                rect(48, lane.y, laneRight - 48, lane.h, {
                    rx: 18,
                    fill: t.panel,
                    stroke: t.border,
                }),
                text(68, lane.y + 25, lane.label, {
                    size: 11.5,
                    fill: t.accentText,
                    mono: true,
                    weight: 600,
                }),
            ].join('')}</g>`,
        );
        let cx = 68;
        let cy = lane.y + 38;
        const hot = lane.key === 'T1';
        for (const chip of lane.chips) {
            const cw = pillWidth(chip, 12, false, 11);
            parts.push(
                pill(cx, cy, chip, {
                    size: 12,
                    height: 26,
                    rx: 13,
                    fill: hot ? t.accentSoft : t.panel2,
                    stroke: hot ? t.accentBorder : t.border,
                    color: hot ? t.accentText : t.text,
                    weight: hot ? 600 : 500,
                    padX: 11,
                }),
            );
            cx += cw + 8;
        }
        if (lane.extraChips) {
            cx = 68;
            cy += 32;
            for (const chip of lane.extraChips) {
                parts.push(
                    pill(cx, cy, chip, {
                        size: 12,
                        height: 26,
                        rx: 13,
                        fill: t.panel2,
                        stroke: t.border,
                        color: t.text,
                        weight: 500,
                        padX: 11,
                    }),
                );
            }
        }
    }

    const hubX = 702;
    const hubY = 134;
    const hubW = 250;
    const hubH = 216;
    const hubCX = hubX + hubW / 2;
    const paths = [
        `M 632 148 C 664 148 668 200 702 212`,
        `M 632 242 C 664 242 668 236 702 236`,
        `M 632 356 C 664 356 668 278 702 258`,
    ];
    for (const d of paths) {
        parts.push(
            `<path class="flow" d="${d}" fill="none" stroke="${t.accent}" stroke-width="2" stroke-linecap="round" opacity="0.85"/>`,
        );
    }
    parts.push(
        `<rect class="halo" x="${hubX - 12}" y="${hubY - 12}" width="${hubW + 24}" height="${hubH + 24}" rx="34" fill="none" stroke="${t.accent}" stroke-width="1.5"/>`,
    );
    parts.push(
        `<g class="hub">${[
            rect(hubX, hubY, hubW, hubH, {
                rx: 24,
                fill: t.accentSoft,
                stroke: t.accent,
                sw: 1.8,
            }),
        ].join('')}</g>`,
    );
    parts.push(
        rect(hubX + 1.5, hubY + 1.5, hubW - 3, hubH - 3, {
            rx: 22,
            fill: t.accentSoft,
            opacity: 0.35,
        }),
    );
    parts.push(
        rect(hubX + 1, hubY + 1, hubW - 2, hubH - 2, {
            rx: 23,
            fill: 'none',
            stroke: t.accentBorder,
        }),
    );
    parts.push(brandMark(t, hubCX - 20, hubY + 30, 40));
    parts.push(
        text(hubCX, hubY + 104, 'whatsapp-web-next', {
            size: 20,
            fill: t.text,
            weight: 700,
            anchor: 'middle',
            ls: -0.4,
        }),
    );
    parts.push(
        text(hubCX, hubY + 126, 'one Client · one front door', {
            size: 12.5,
            fill: t.text2,
            anchor: 'middle',
        }),
    );
    parts.push(
        text(hubCX, hubY + 158, 'docs · events · errors', {
            size: 11.5,
            fill: t.accentText,
            mono: true,
            weight: 600,
            anchor: 'middle',
        }),
    );
    parts.push(
        text(hubCX, hubY + 180, 'migration · API gaps · auto-heal', {
            size: 11.5,
            fill: t.accentText,
            mono: true,
            weight: 600,
            anchor: 'middle',
        }),
    );

    parts.push(
        text(
            W / 2,
            444,
            'Honest tiers: no fake in-process compatibility across runtimes.',
            {
                size: 12,
                fill: t.muted,
                anchor: 'middle',
            },
        ),
    );

    return svgDoc({
        w: W,
        h: H,
        title: 'whatsapp-web-next ecosystem migration hub',
        desc: 'Twelve WhatsApp automation projects grouped into T1, T2 and T3 support tiers connect to the whatsapp-web-next hub.',
        css,
        body: parts.join('\n'),
    });
}

export function buildAutoheal(themeName) {
    const t = THEMES[themeName];
    const W = 1000;
    const H = 350;
    const css = `@media ${MOTION}{
@keyframes wwn-flow2{to{stroke-dashoffset:-26}}
.flow{stroke-dasharray:6 7;animation:wwn-flow2 1.2s linear infinite}
@keyframes wwn-ring{0%,7%{opacity:0}11%,21%{opacity:1}30%,100%{opacity:0}}
.ring{animation:wwn-ring 6s ease infinite}
.r1{animation-delay:0s}.r2{animation-delay:.9s}.r3{animation-delay:1.8s}.r4{animation-delay:2.7s}.r5{animation-delay:3.6s}
@keyframes wwn-scan{from{stroke-dashoffset:0}to{stroke-dashoffset:-904}}
.scan{stroke-dasharray:110 794;animation:wwn-scan 6s linear infinite}
}`;
    const parts = [];
    parts.push(rect(0, 0, W, H, { rx: 28, fill: t.bg }));
    parts.push(
        text(48, 54, 'Compatibility drift, handled in the open.', {
            size: 24,
            fill: t.text,
            weight: 700,
            ls: -0.4,
        }),
    );
    parts.push(
        text(
            48,
            80,
            'Read-only detection → validated plan → upstream fix or registered temporary override.',
            {
                size: 13,
                fill: t.text2,
            },
        ),
    );

    const nodes = [
        {
            badge: 'WW',
            title: 'WhatsApp Web',
            lines: ['ships an internal', 'change'],
        },
        {
            badge: 'RD',
            title: 'Read-only probe',
            lines: ['records names, ids', 'and presence only'],
        },
        {
            badge: 'R1–6',
            title: 'Classify R1–R6',
            lines: ['fingerprinted', 'diagnosis'],
        },
        {
            badge: 'OK',
            title: 'Plan + allowlist',
            lines: ['validate, then apply', 'known module ids'],
        },
        {
            badge: 'PR',
            title: 'Upstream first',
            lines: ['override only if', 'needed; auto-retire'],
        },
    ];
    const cardW = 160;
    const gap = 28;
    const startX = 48;
    const cardY = 114;
    const cardH = 152;

    for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        const x = startX + i * (cardW + gap);
        parts.push(
            rect(x, cardY, cardW, cardH, {
                rx: 18,
                fill: t.panel,
                stroke: t.border,
            }),
        );
        parts.push(
            rect(x + 1.5, cardY + 1.5, cardW - 3, cardH - 3, {
                rx: 16.5,
                fill: 'none',
                stroke: t.accent,
                sw: 2,
                cls: `ring r${i + 1}`,
                opacity: 0,
            }),
        );
        parts.push(
            rect(x + 16, cardY + 16, 38, 28, { rx: 9, fill: t.accentSoft }),
        );
        parts.push(
            text(x + 35, cardY + 34, node.badge, {
                size: 10.5,
                fill: t.accentText,
                mono: true,
                weight: 700,
                anchor: 'middle',
            }),
        );
        parts.push(
            text(x + 16, cardY + 72, node.title, {
                size: 14,
                fill: t.text,
                weight: 700,
            }),
        );
        parts.push(
            text(x + 16, cardY + 98, node.lines[0], {
                size: 11.5,
                fill: t.text2,
            }),
        );
        parts.push(
            text(x + 16, cardY + 115, node.lines[1], {
                size: 11.5,
                fill: t.text2,
            }),
        );
        parts.push(
            text(x + 16, cardY + 137, `0${i + 1}`, {
                size: 10.5,
                fill: t.muted,
                mono: true,
            }),
        );

        if (i < nodes.length - 1) {
            const x1 = x + cardW + 3;
            const x2 = x + cardW + gap - 3;
            const y = cardY + cardH / 2;
            parts.push(
                `<line class="flow" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${t.accent}" stroke-width="2" stroke-linecap="round"/>`,
            );
            parts.push(
                `<path d="M${x2 - 5} ${y - 4} L${x2} ${y} L${x2 - 5} ${y + 4}" fill="none" stroke="${t.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
            );
        }
    }

    parts.push(
        `<line x1="48" y1="286" x2="952" y2="286" stroke="${t.border}" stroke-width="2" stroke-linecap="round"/>`,
    );
    parts.push(
        `<line class="scan" x1="48" y1="286" x2="952" y2="286" stroke="${t.accent}" stroke-width="2" stroke-linecap="round"/>`,
    );

    parts.push(
        text(
            W / 2,
            306,
            'The probe never reads chats, phone numbers, tokens or session files. Nothing auto-merges.',
            {
                size: 12,
                fill: t.muted,
                anchor: 'middle',
            },
        ),
    );

    return svgDoc({
        w: W,
        h: H,
        title: 'whatsapp-web-next auto-heal pipeline',
        desc: 'Five animated steps with a travelling highlight and scan line: WhatsApp Web changes, read-only probe, classify R1 to R6, validate a fingerprinted plan and allowlist, then upstream PR or registered temporary override.',
        css,
        body: parts.join('\n'),
    });
}
