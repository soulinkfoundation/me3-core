<script setup lang="ts">
import { computed } from "vue";
import Button from "../Button.vue";
import NewsPhoto from "../news/NewsPhoto.vue";
import UiIcon from "../UiIcon.vue";
import { newsCardItems, type NewsToday } from "../../utils/news";

// The News card body on Home (me3-6ptk.5): the intro until News is set up, then "In today's paper"
// (me3-6ptk.26): one story from each of the first pages in the paper's order, each with its picture,
// a video with its play mark. Tapping it opens the paper. It looks the same once the paper is read.
const props = defineProps<{ today: NewsToday; building?: boolean }>();
const emit = defineEmits<{ setup: []; open: [] }>();
const items = computed(() => props.today.paper ? newsCardItems(props.today.paper) : []);
</script>

<template>
  <section v-if="!today.setUp" class="news-intro" aria-label="News">
    <span class="news-intro__big" aria-hidden="true">🗞️</span>
    <h3>Your news, ready when you wake up</h3>
    <p>ME3 picks the news that matters for your work and the topics you love, and has it ready every morning.</p>
    <Button color="neutral" shape="pill" @click="emit('setup')">Set it up with ME3</Button>
  </section>
  <button v-else-if="today.paper && items.length" type="button" class="news-card" aria-label="Open today’s news" @click="emit('open')">
    <span v-for="story in items" :key="story.id" class="news-item">
      <span class="news-item__text"><span class="news-item__ti">{{ story.headline }}</span><span class="news-item__src">{{ story.source }}</span></span>
      <NewsPhoto :id="story.id" :src="story.image" ratio="4 / 3">
        <span v-if="story.medium === 'watch'" class="news-item__play" aria-hidden="true"><UiIcon name="Play" :size="12" /></span>
        <span v-if="story.medium === 'watch' && story.minutes" class="news-item__len">{{ story.minutes }} min</span>
      </NewsPhoto>
    </span>
  </button>
  <p v-else-if="building" class="news-card__meta" role="status">Getting today’s news ready…</p>
</template>

<style scoped>
.news-intro { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 4px 0 6px; text-align: center; }
.news-intro__big { font-size: 64px; line-height: 1; margin: 4px 0; }
.news-intro h3 { margin: 0; font-size: 20px; font-weight: 650; }
.news-intro p { margin: 0; max-width: 290px; font-size: 14.5px; line-height: 1.45; color: var(--ui-text-muted); }
.news-intro :deep(.me3-btn) { align-self: stretch; margin-top: 6px; }
.news-card { display: flex; flex-direction: column; gap: 12px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.news-card:hover { background: none; }
.news-card:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 4px; border-radius: 8px; }
.news-item { display: grid; grid-template-columns: minmax(0, 1fr) 76px; gap: 12px; align-items: center; }
.news-item .news-photo { position: relative; display: grid; place-items: center; border-radius: 10px; overflow: hidden; }
.news-item__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.news-item__ti { font-family: ui-serif, 'New York', Georgia, serif; font-size: 16px; font-weight: 700; line-height: 1.22; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.news-item__src { font-size: 12.5px; color: var(--ui-text-muted); }
.news-item__play { position: absolute; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: rgba(0, 0, 0, .58); color: #fff; }
.news-item__len { position: absolute; right: 4px; bottom: 4px; padding: 0 5px; border-radius: 4px; background: rgba(0, 0, 0, .62); color: #fff; font-size: 10px; font-weight: 600; }
.news-card__meta { margin: 0; font-size: 13px; color: var(--ui-text-muted); }
</style>
