<script setup lang="ts">
import { withBase } from 'vitepress';

const props = withDefaults(
    defineProps<{
        name: string;
        alt: string;
        phone?: string;
        eager?: boolean;
    }>(),
    {
        phone: '',
        eager: false,
    },
);

function asset(variant: string) {
    return withBase(`/media/${props.name}-${variant}.svg`);
}
</script>

<template>
    <picture class="wwn-picture">
        <source
            v-if="phone"
            media="(max-width: 700px)"
            :srcset="asset('phone')"
        />
        <source media="(prefers-color-scheme: dark)" :srcset="asset('dark')" />
        <img
            :src="asset('light')"
            :alt="alt"
            :loading="eager ? 'eager' : 'lazy'"
            decoding="async"
        />
    </picture>
</template>
