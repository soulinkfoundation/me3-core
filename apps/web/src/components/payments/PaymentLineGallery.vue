<script setup lang="ts">
import { computed, ref } from "vue";

/**
 * A product's photos on a pay card (me3-ftn5): swipe or scroll between them, or use the
 * dots and arrow keys. One photo shows on its own; none (older sellers) renders nothing.
 * The photos come from the seller's own https site.
 */
const props = defineProps<{ images: string[]; label: string }>();

const failed = ref<Set<string>>(new Set());
const photos = computed(() => props.images.filter(src => src.startsWith("https://") && !failed.value.has(src)).slice(0, 6));
const active = ref(0);
const track = ref<HTMLElement | null>(null);

function onScroll() {
  const el = track.value;
  if (!el || !el.clientWidth) return;
  active.value = Math.min(photos.value.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
}

function show(index: number) {
  const el = track.value;
  const next = Math.min(photos.value.length - 1, Math.max(0, index));
  active.value = next;
  el?.scrollTo?.({ left: next * el.clientWidth, behavior: "smooth" });
}

function onKey(event: KeyboardEvent) {
  const moves: Record<string, number> = { ArrowLeft: active.value - 1, ArrowRight: active.value + 1, Home: 0, End: photos.value.length - 1 };
  if (!(event.key in moves)) return;
  event.preventDefault();
  show(moves[event.key]);
}

function onError(src: string) {
  failed.value = new Set([...failed.value, src]);
  if (active.value >= photos.value.length) active.value = Math.max(0, photos.value.length - 1);
}
</script>

<template>
  <div v-if="photos.length" class="line-gallery" role="group" aria-roledescription="carousel" :aria-label="`Photos of ${label}`" data-testid="payment-line-gallery">
    <div
      ref="track"
      class="line-gallery__track"
      :tabindex="photos.length > 1 ? 0 : -1"
      :aria-label="photos.length > 1 ? `Photo ${active + 1} of ${photos.length}. Use the arrow keys for the others.` : undefined"
      @scroll.passive="onScroll"
      @keydown="onKey"
    >
      <img
        v-for="(src, index) in photos"
        :key="src"
        :src="src"
        :alt="photos.length > 1 ? `${label}, photo ${index + 1} of ${photos.length}` : label"
        :aria-hidden="photos.length > 1 && index !== active ? 'true' : undefined"
        class="line-gallery__photo"
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        draggable="false"
        @error="onError(src)"
      />
    </div>
    <div v-if="photos.length > 1" class="line-gallery__dots">
      <button
        v-for="(src, index) in photos"
        :key="src"
        type="button"
        class="line-gallery__dot"
        :aria-label="`Show photo ${index + 1} of ${photos.length}`"
        :aria-current="index === active ? 'true' : undefined"
        @click="show(index)"
      ></button>
    </div>
  </div>
</template>

<style scoped>
.line-gallery { position: relative; overflow: hidden; margin: 8px 0 4px; border-radius: var(--ui-radius-md); background: var(--ui-surface-muted); }
.line-gallery__track { display: flex; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: none; aspect-ratio: 4 / 3; max-height: 280px; width: 100%; }
.line-gallery__track::-webkit-scrollbar { display: none; }
.line-gallery__track:focus-visible { outline: 2px solid var(--ui-focus, var(--ui-accent)); outline-offset: -2px; }
.line-gallery__photo { flex: 0 0 100%; width: 100%; height: 100%; object-fit: cover; scroll-snap-align: center; scroll-snap-stop: always; user-select: none; }
.line-gallery__dots { position: absolute; left: 50%; bottom: 8px; display: flex; gap: 2px; padding: 2px 4px; border-radius: 999px; background: color-mix(in srgb, var(--ui-surface) 70%, transparent); transform: translateX(-50%); }
.line-gallery__dot { display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; background: none; cursor: pointer; }
.line-gallery__dot::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ui-text-muted); opacity: .55; transition: opacity .15s, transform .15s; }
.line-gallery__dot[aria-current="true"]::before { background: var(--ui-text); opacity: 1; transform: scale(1.15); }
.line-gallery__dot:focus-visible { outline: 2px solid var(--ui-focus, var(--ui-accent)); outline-offset: 0; border-radius: 50%; }
@media (prefers-reduced-motion: reduce) { .line-gallery__dot::before { transition: none; } }
</style>
