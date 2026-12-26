import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import { h } from 'vue';
import AnimatedPicture from './components/AnimatedPicture.vue';
import ThreadRule from './components/ThreadRule.vue';
import ExplainerTour from './components/ExplainerTour.vue';
import './custom.css';

export default {
    extends: DefaultTheme,
    Layout() {
        return h(DefaultTheme.Layout, null, {
            'home-hero-after': () =>
                h('div', { class: 'wwn-hero-banner' }, [
                    h(AnimatedPicture, {
                        name: 'hero',
                        phone: 'hero',
                        eager: true,
                        alt: 'Animated WhatsApp chat: an incoming ping is answered with pong by whatsapp-web-next.',
                    }),
                ]),
        });
    },
    enhanceApp({ app }) {
        app.component('AnimatedPicture', AnimatedPicture);
        app.component('ThreadRule', ThreadRule);
        app.component('ExplainerTour', ExplainerTour);
    },
} satisfies Theme;
