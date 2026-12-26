import { defineConfig } from 'vitepress';

export default defineConfig({
    title: 'whatsapp-web-next',
    description:
        'Maintained, drop-in whatsapp-web.js-compatible WhatsApp Web client for Node.js — honest migration guides and a 17-capability API map for 12 WhatsApp automation projects.',
    base: '/whatsapp-web-next/',
    cleanUrls: false,
    lastUpdated: false,
    themeConfig: {
        nav: [
            { text: 'Guide', link: '/guide/' },
            { text: 'Migrate', link: '/migrate/' },
            { text: 'Ecosystem API', link: '/ecosystem/' },
            { text: 'Compatibility', link: '/compat/' },
            { text: 'Troubleshooting', link: '/ops/troubleshooting' },
            { text: 'API Reference', link: '/api/' },
        ],
        sidebar: [
            {
                text: 'Guide',
                items: [
                    { text: 'Getting started', link: '/guide/' },
                    { text: 'Compatibility model', link: '/compat/' },
                    { text: 'Ecosystem API coverage', link: '/ecosystem/' },
                ],
            },
            {
                text: 'Migrate from',
                items: [
                    { text: 'All projects', link: '/migrate/' },
                    {
                        text: 'whatsapp-web.js',
                        link: '/migrate/whatsapp-web-js',
                    },
                    { text: 'wa-js', link: '/migrate/wa-js' },
                    { text: 'Baileys', link: '/migrate/baileys' },
                    { text: 'whatsmeow', link: '/migrate/whatsmeow' },
                    { text: 'open-wa', link: '/migrate/open-wa' },
                    { text: 'astra-engine', link: '/migrate/astra-engine' },
                    { text: 'aiowapy', link: '/migrate/aiowapy' },
                    { text: 'waSocket', link: '/migrate/wasocket' },
                    { text: 'WaSP', link: '/migrate/wasp' },
                    {
                        text: 'camouchat-whatsapp',
                        link: '/migrate/camouchat-whatsapp',
                    },
                    { text: 'OpenWA', link: '/migrate/openwa-gateway' },
                    {
                        text: 'whatsmeow_flutter_bridge',
                        link: '/migrate/whatsmeow-flutter-bridge',
                    },
                ],
            },
            {
                text: 'Compatibility',
                items: [
                    { text: 'Support matrix', link: '/compat/' },
                    { text: 'Events', link: '/compat/events' },
                    { text: 'Errors', link: '/compat/errors' },
                    {
                        text: 'Auto-heal & PR radar',
                        link: '/contribute/compatibility',
                    },
                ],
            },
            {
                text: 'Operations',
                items: [
                    { text: 'Troubleshooting', link: '/ops/troubleshooting' },
                ],
            },
        ],
        search: {
            provider: 'local',
        },
        socialLinks: [
            {
                icon: 'github',
                link: 'https://github.com/Omix01/whatsapp-web-next',
            },
        ],
        editLink: {
            pattern:
                'https://github.com/Omix01/whatsapp-web-next/edit/main/site/:path',
            text: 'Edit this page on GitHub',
        },
        footer: {
            message:
                'Released under the Apache-2.0 License. Not affiliated with WhatsApp or Meta.',
            copyright: 'whatsapp-web-next contributors',
        },
    },
});
