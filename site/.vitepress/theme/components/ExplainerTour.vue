<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useData, withBase } from 'vitepress';

const CHAPTERS = [
    { label: 'Drop-in', title: 'Keep your whatsapp-web.js code' },
    { label: '12 projects', title: '12 projects. Three honest tiers.' },
    { label: 'API map', title: 'One generated ecosystem API map' },
    { label: 'Profiles', title: 'Named profiles. Clean lifecycle.' },
    { label: 'Auto-heal', title: 'Read-only auto-heal, automation off' },
    { label: 'Offline proof', title: 'Run npm run self-check offline' },
];

const { isDark } = useData();
const frame = ref<HTMLIFrameElement | null>(null);
const chapter = ref(0);
const playing = ref(true);

const initialTheme = isDark.value ? 'dark' : 'light';
const frameSrc = `${withBase('/media/tour.html')}?embed=1&theme=${initialTheme}`;

function post(message: Record<string, unknown>) {
    frame.value?.contentWindow?.postMessage(message, '*');
}

function syncTheme() {
    post({
        type: 'wwn-tour-theme',
        theme: isDark.value ? 'dark' : 'light',
    });
}

function requestState() {
    post({ type: 'wwn-tour-sync' });
}

function onFrameLoad() {
    syncTheme();
    requestState();
}

function onMessage(event: MessageEvent) {
    if (!frame.value || event.source !== frame.value.contentWindow) return;
    const message = event.data;
    if (
        !message ||
        typeof message !== 'object' ||
        message.type !== 'wwn-tour-state'
    ) {
        return;
    }
    if (Number.isInteger(message.chapter)) {
        chapter.value = Math.max(
            0,
            Math.min(CHAPTERS.length - 1, message.chapter),
        );
    }
    if (typeof message.playing === 'boolean') {
        playing.value = message.playing;
    }
    // Re-send the theme on every state sync so an early toggle (before the
    // iframe finished loading) can never be lost.
    syncTheme();
}

function go(index: number) {
    post({ type: 'wwn-tour-goto', index });
}

function toggle() {
    post({ type: 'wwn-tour-toggle' });
}

watch(isDark, syncTheme, { flush: 'post' });
onMounted(() => {
    window.addEventListener('message', onMessage);
    syncTheme();
    requestState();
});
onBeforeUnmount(() => window.removeEventListener('message', onMessage));
</script>

<template>
    <div class="wwn-tour">
        <div class="wwn-tour-frame">
            <iframe
                ref="frame"
                :src="frameSrc"
                :title="`whatsapp-web-next 12-second explainer tour — chapter ${chapter + 1}: ${CHAPTERS[chapter]?.title}`"
                sandbox="allow-scripts"
                loading="eager"
                @load="onFrameLoad"
            ></iframe>
        </div>
        <div class="wwn-tour-controls">
            <div
                class="wwn-tour-chapters"
                role="group"
                aria-label="Jump to a tour chapter"
            >
                <button
                    v-for="(item, index) in CHAPTERS"
                    :key="item.label"
                    type="button"
                    class="wwn-tour-chip"
                    :class="{ 'is-active': chapter === index }"
                    :aria-pressed="chapter === index"
                    @click="go(index)"
                >
                    <span aria-hidden="true">{{ index + 1 }}</span>
                    {{ item.label }}
                </button>
            </div>
            <div class="wwn-tour-transport">
                <span class="wwn-tour-status" aria-live="polite">
                    {{ chapter + 1 }}/{{ CHAPTERS.length }} ·
                    {{ playing ? 'playing 12s loop' : 'paused' }}
                </span>
                <button
                    type="button"
                    class="wwn-tour-toggle"
                    :aria-label="playing ? 'Pause tour' : 'Play tour'"
                    @click="toggle"
                >
                    {{ playing ? 'Pause' : 'Play' }}
                </button>
            </div>
        </div>
        <p class="wwn-tour-note">
            Motion follows your reduced-motion setting; with reduced motion the
            tour starts paused on a visible chapter. Prefer a GIF?
            <a :href="withBase('/media/tour-light.gif')">light</a> ·
            <a :href="withBase('/media/tour-dark.gif')">dark</a>.
        </p>
    </div>
</template>
