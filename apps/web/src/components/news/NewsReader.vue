<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import Button from "../Button.vue";
import UiIcon from "../UiIcon.vue";
import NewsPhoto from "./NewsPhoto.vue";
import NewsStoryRow from "./NewsStoryRow.vue";
import type { NewsSetupStep } from "../../utils/news-setup";
import { NEWS_PAGE_TITLES, newsBillLines, newsDate, newsEventWhen, newsEmbedUrl, newsFeelingTag, newsLength, newsPageKinds, newsSharedLine, type NewsPaper, type NewsRating, type NewsStory } from "../../utils/news";

// The paper, opened (me3-6ptk.5): a handful of pages you flick through, with a page turn. Swipe,
// tap the edges or the dots, or use the arrow keys; with a mouse there are arrows too. The page's
// name sits in the top bar, so the page starts with its stories. A paper has an end, where you can
// say how it was. Anywhere on a story opens it at its source; a video plays here only after a tap,
// in a player over the whole screen so the rest of the page doesn't distract.
const props = defineProps<{ paper: NewsPaper; nextTime: string }>();
const emit = defineEmits<{ close: []; done: []; settings: []; rate: [rating: NewsRating]; ask: [prompt: string]; order: [step: NewsSetupStep] }>();

const kinds = computed(() => newsPageKinds(props.paper));
const index = ref(0);
const direction = ref<"next" | "prev" | "">("");
const kind = computed(() => kinds.value[index.value]);
const last = computed(() => kinds.value.length - 1);
/** The video playing over the paper, by story id. One at a time; it stops when the page turns. */
const playing = ref<string | null>(null);
/** The episode playing in place, by story id: ME3's pick or one from the Listen strip. */
const listening = ref<string | null>(null);
const pageEl = ref<HTMLElement | null>(null);
const closeEl = ref<HTMLButtonElement | null>(null);
const playerCloseEl = ref<HTMLButtonElement | null>(null);
function go(target: number) {
  if (target < 0 || target > last.value || target === index.value) return;
  direction.value = target > index.value ? "next" : "prev";
  index.value = target;
  playing.value = null; listening.value = null;
  void nextTick(() => { if (pageEl.value) pageEl.value.scrollTop = 0; });
}
watch(() => props.paper.id, () => { index.value = 0; direction.value = ""; playing.value = null; listening.value = null; });
function keys(event: KeyboardEvent) {
  // The settings sheet opens over the paper and takes the keyboard while it is up.
  if (document.querySelector("dialog[open]")) return;
  // The video player takes Escape to close it, and holds the page still while it is up.
  if (playing.value) { if (event.key === "Escape") { event.preventDefault(); stopVideo(); } return; }
  if (event.key === "Escape") { event.preventDefault(); emit("close"); }
  else if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); go(index.value + 1); }
  else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); go(index.value - 1); }
}
// A sideways swipe turns the page; an up-and-down one scrolls it.
let touch: { x: number; y: number } | null = null;
function touchStart(event: TouchEvent) { const point = event.touches[0]; touch = point ? { x: point.clientX, y: point.clientY } : null; }
function touchEnd(event: TouchEvent) {
  const point = event.changedTouches[0];
  if (!touch || !point || playing.value) return;
  const dx = point.clientX - touch.x, dy = point.clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) go(index.value + (dx < 0 ? 1 : -1));
}
let previousOverflow = "";
onMounted(() => {
  previousOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  window.addEventListener("keydown", keys);
  void nextTick(() => closeEl.value?.focus());
});
onBeforeUnmount(() => { document.documentElement.style.overflow = previousOverflow; window.removeEventListener("keydown", keys); });

// The video ME3 picked, then up to two more. Each plays here after a tap when it has a player.
const videos = computed(() => {
  const media = props.paper.pages.media;
  return [media?.video, ...(media?.more || [])].filter((story): story is NonNullable<typeof story> => Boolean(story)).map(story => ({ story, embed: newsEmbedUrl(story), length: story.minutes ? `${story.minutes} min` : "" }));
});
/** Where focus goes back to when the player closes: the poster that opened it. */
let playedFrom: HTMLElement | null = null;
function play(id: string) {
  playedFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  listening.value = null; playing.value = id;
  void nextTick(() => playerCloseEl.value?.focus());
}
function stopVideo() {
  playing.value = null;
  void nextTick(() => { playedFrom?.focus(); playedFrom = null; });
}
const nowPlaying = computed(() => videos.value.find(item => item.story.id === playing.value && item.embed) ?? null);
function listen(id: string) { playing.value = null; listening.value = id; }
/** ME3's pick, then the Listen strip: new episodes from people the owner follows. */
const listens = computed<Array<{ story: NewsStory; strip: boolean }>>(() => {
  const media = props.paper.pages.media;
  return [...(media?.listen ? [{ story: media.listen, strip: false }] : []), ...(media?.listens || []).map(story => ({ story, strip: true }))];
});
// The top bar names the page, and the first page, whichever it is, carries the date like a masthead.
// The big stories are just "News" when they open the paper (me3-6ptk.25).
const title = computed(() => {
  if (kind.value === "end" || (kind.value === "front" && index.value === 0)) return "News";
  return kind.value === "near" ? props.paper.pages.near?.city || NEWS_PAGE_TITLES.near : NEWS_PAGE_TITLES[kind.value];
});
// "How did it taste?" The answers are the paper's existing rating, so it still steers tomorrow's.
const ratings: Array<{ id: NewsRating; emoji: string; label: string }> = [{ id: "fire", emoji: "😋", label: "Delicious" }, { id: "ok", emoji: "🙂", label: "Fine" }, { id: "sleepy", emoji: "😕", label: "Not for me" }];
// Today's bowl as the kitchen's bill, to match the order receipt from setup (me3-6ptk.25).
const bill = computed(() => props.paper.bowl ? newsBillLines(props.paper.bowl, props.paper.counts.minutes) : []);
const billHead = computed(() => `Table for one · ${newsDate(props.paper.dateKey, "short")} · ${props.paper.time}`);
const near = computed(() => props.paper.pages.near);
const whatsOn = computed(() => (near.value?.whatsOn || []).map(story => ({ story, when: story.event ? newsEventWhen(story.event.startsAt) : null })));
// "Change your order" (me3-6ptk.26): straight to the step of setup the owner wants to change.
const orderOpen = ref(false);
const orderSteps: Array<{ step: NewsSetupStep; label: string }> = [{ step: "base", label: "Feelings" }, { step: "sauce", label: "Sauce" }, { step: "follow", label: "Who you follow" }];
/** The episode whose summary is open on the Picture House, by story id. */
const about = ref<string | null>(null);
</script>

<template>
  <Teleport to="body">
    <div class="news-reader" role="dialog" aria-modal="true" aria-label="News" @touchstart.passive="touchStart" @touchend.passive="touchEnd">
      <div class="news-reader__sheet">
        <div class="news-reader__top">
          <button type="button" aria-label="News settings" @click="emit('settings')"><UiIcon name="Ellipsis" :size="20" /></button>
          <h2 class="news-reader__title">{{ title }}</h2>
          <button ref="closeEl" type="button" aria-label="Close" @click="emit('close')"><UiIcon name="X" :size="20" /></button>
        </div>
        <div :key="index" ref="pageEl" class="news-pg" :class="direction ? `news-pg--${direction}` : ''" :aria-label="NEWS_PAGE_TITLES[kind]">
          <template v-if="kind === 'front'">
            <div class="news-lead">
              <a class="news-open" :href="paper.pages.front.lead.url" target="_blank" rel="noopener noreferrer">
                <NewsPhoto :id="paper.pages.front.lead.id" :src="paper.pages.front.lead.image" :height="200" />
                <span class="news-lead__ti">{{ paper.pages.front.lead.headline }}</span>
                <span v-if="paper.pages.front.lead.summary" class="news-dek news-lead__dek">{{ paper.pages.front.lead.summary }}</span>
                <span class="news-meta"><span class="news-src news-by">{{ paper.pages.front.lead.source }}</span><span v-if="paper.pages.front.lead.feeling" class="news-feel">{{ newsFeelingTag(paper.pages.front.lead) }}</span></span>
                <span v-if="newsSharedLine(paper.pages.front.lead)" class="news-src news-shared">{{ newsSharedLine(paper.pages.front.lead) }}</span>
              </a>
              <span v-if="paper.pages.front.lead.note" class="news-note">{{ paper.pages.front.lead.note }}</span>
            </div>
            <div v-if="paper.pages.front.briefs.length" class="news-cols"><NewsStoryRow v-for="story in paper.pages.front.briefs" :key="story.id" :story="story" small /></div>
          </template>

          <template v-else-if="kind === 'work' && paper.pages.work">
            <NewsStoryRow v-for="(story, i) in paper.pages.work.stories" :key="story.id" :story="story" :picture="i === 0 && Boolean(story.image)" @ask="emit('ask', $event)" />
          </template>

          <template v-else-if="kind === 'media' && paper.pages.media">
            <div v-for="(item, n) in videos" :key="item.story.id" class="news-watch" :class="{ 'news-watch--more': n > 0 }">
              <component :is="item.embed ? 'button' : 'a'" class="news-video__poster" v-bind="item.embed ? { type: 'button' } : { href: item.story.url, target: '_blank', rel: 'noopener noreferrer' }" :aria-label="`Play ${item.story.headline}`" @click="item.embed && play(item.story.id)">
                <NewsPhoto :id="item.story.id" :src="item.story.image" :height="n === 0 ? 210 : 170" ratio="16 / 9"><span class="news-video__play"><UiIcon name="Play" :size="22" /></span><span v-if="item.length" class="news-video__len">{{ item.length }}</span></NewsPhoto>
              </component>
              <div class="news-video__text"><a class="news-video__ti" :class="{ 'news-video__ti--more': n > 0 }" :href="item.story.url" target="_blank" rel="noopener noreferrer">{{ item.story.headline }}</a><span class="news-src news-by">{{ item.story.source }}</span><span v-if="item.story.note" class="news-note">{{ item.story.note }}</span></div>
            </div>
            <p v-if="listens.some(item => item.strip)" class="news-src news-strip__h">Listen · new from people you follow</p>
            <template v-for="item in listens" :key="item.story.id">
              <!-- With its own audio file an episode plays here; otherwise it opens at its source. -->
              <div v-if="item.story.audioUrl" class="news-box news-listen-box" :class="{ 'news-listen-box--strip': item.strip }">
                <!-- The card opens what the episode is about and its page; ▶ plays it here (me3-6ptk.26). -->
                <div class="news-listen">
                  <UiIcon name="Headphones" :size="item.strip ? 20 : 24" />
                  <button type="button" class="news-listen__text" :aria-expanded="about === item.story.id" @click="about = about === item.story.id ? null : item.story.id"><span class="news-serif news-listen__ti">{{ item.story.headline }}</span><span class="news-src">{{ [item.story.source, newsLength(item.story)].filter(Boolean).join(' · ') }}</span></button>
                  <button v-if="listening !== item.story.id" type="button" class="news-listen__go" :aria-label="`Listen to ${item.story.headline}`" @click="listen(item.story.id)"><UiIcon name="Play" :size="16" /></button>
                </div>
                <div v-if="about === item.story.id" class="news-listen__about"><span v-if="item.story.summary">{{ item.story.summary }}</span><a :href="item.story.url" target="_blank" rel="noopener noreferrer">Episode page ↗</a></div>
                <audio v-if="listening === item.story.id" class="news-listen__audio" :src="item.story.audioUrl" controls autoplay preload="none" />
              </div>
              <a v-else class="news-box news-listen" :class="{ 'news-listen-box--strip': item.strip }" :href="item.story.url" target="_blank" rel="noopener noreferrer" :aria-label="`Listen to ${item.story.headline}`">
                <UiIcon name="Headphones" :size="item.strip ? 20 : 24" />
                <span class="news-listen__text"><span class="news-serif news-listen__ti">{{ item.story.headline }}</span><span class="news-src">{{ [item.story.source, newsLength(item.story)].filter(Boolean).join(' · ') }}</span></span>
                <span class="news-listen__go" aria-hidden="true"><UiIcon name="Play" :size="16" /></span>
              </a>
            </template>
          </template>

          <template v-else-if="kind === 'topics' && paper.pages.topics">
            <a v-for="story in paper.pages.topics.stories" :key="story.id" class="news-topic news-open" :href="story.url" target="_blank" rel="noopener noreferrer">
              <NewsPhoto :id="story.id" :src="story.image" :height="170" />
              <span v-if="story.tag" class="news-tag">{{ story.tag }}</span>
              <span class="news-topic__ti">{{ story.headline }}</span>
              <span class="news-meta"><span class="news-src news-by">{{ story.source }}</span><span v-if="story.feeling" class="news-feel">{{ newsFeelingTag(story) }}</span></span>
              <span v-if="newsSharedLine(story)" class="news-src news-shared">{{ newsSharedLine(story) }}</span>
            </a>
          </template>

          <template v-else-if="kind === 'near' && near">
            <!-- The day's weather, then the town's stories, what's on and one good thing (me3-6ptk.25). -->
            <div v-if="near.weather" class="news-wx">
              <span class="news-serif news-wx__temp">{{ near.weather.temp }}</span>
              <span class="news-dek news-wx__say">{{ near.weather.summary || `${near.weather.emoji} ${near.weather.text}` }}</span>
              <div v-if="near.weather.periods?.length" class="news-wx__slots">
                <span v-for="period in near.weather.periods" :key="period.label">{{ period.label }}<i aria-hidden="true">{{ period.emoji }}</i><b>{{ period.temp }}</b></span>
                <span v-if="near.weather.sunset">Sunset<i aria-hidden="true">🌇</i><b>{{ near.weather.sunset }}</b></span>
              </div>
            </div>
            <template v-if="near.local">
              <p class="news-kick">Today in {{ near.city || "your town" }}</p>
              <NewsStoryRow :story="near.local" :picture="Boolean(near.local.image)" />
              <NewsStoryRow v-for="story in near.more || []" :key="story.id" :story="story" small />
            </template>
            <template v-if="whatsOn.length">
              <p class="news-kick">What’s on</p>
              <a v-for="item in whatsOn" :key="item.story.id" class="news-ev" :href="item.story.url" target="_blank" rel="noopener noreferrer">
                <span v-if="item.when" class="news-ev__when"><small>{{ item.when.day }}</small><b>{{ item.when.big }}</b></span>
                <span class="news-ev__text"><span class="news-serif news-ev__ti">{{ item.story.headline }}</span><span v-if="item.story.event?.venue || item.story.event?.price" class="news-dek news-ev__where">{{ [item.story.event?.venue, item.story.event?.price].filter(Boolean).join(" · ") }}</span><span class="news-src">{{ item.story.source }}</span></span>
              </a>
            </template>
            <a v-if="near.good" class="news-good" :href="near.good.url" target="_blank" rel="noopener noreferrer"><span class="news-src">One good thing</span><span class="news-serif news-good__ti">{{ near.good.headline }}</span><span class="news-src">{{ near.good.source }}</span></a>
          </template>

          <div v-else class="news-end">
            <span class="news-end__big" aria-hidden="true">🗞️</span>
            <span class="news-serif news-end__ti">That’s your news.</span>
            <div v-if="bill.length" class="news-bill" role="group" aria-label="What’s in today’s bowl">
              <h3 class="news-bill__h">ME3 Kitchen<small>{{ billHead }}</small></h3>
              <hr>
              <template v-for="(line, i) in bill" :key="line.label">
                <hr v-if="line.quiet && !bill[i - 1]?.quiet">
                <div class="news-bill__ln" :class="{ 'is-quiet': line.quiet }"><span>{{ line.label }}</span><span>{{ line.value }}</span></div>
              </template>
              <hr>
              <p class="news-bill__thanks">Thank you, come again</p>
            </div>
            <!-- One line to change what comes tomorrow; after "Not for me" it asks. -->
            <button type="button" class="news-order" :aria-expanded="orderOpen" @click="orderOpen = !orderOpen">🧾 {{ paper.rating === 'sleepy' ? 'Change your order?' : 'Change your order' }}</button>
            <div v-if="orderOpen" class="news-order__steps"><button v-for="choice in orderSteps" :key="choice.step" type="button" @click="emit('order', choice.step)">{{ choice.label }}</button></div>
            <span class="news-src news-end__ask">How did it taste?</span>
            <div class="news-rate">
              <button v-for="rating in ratings" :key="rating.id" type="button" :class="{ 'is-on': paper.rating === rating.id }" :aria-pressed="paper.rating === rating.id" @click="emit('rate', rating.id)"><span aria-hidden="true">{{ rating.emoji }}</span>{{ rating.label }}</button>
            </div>
            <Button color="neutral" shape="pill" class="news-end__done" @click="emit('done')">Done</Button>
            <span class="news-src">Ask ME3 “more about …” any time.</span>
            <span class="news-src news-soupfoot">Cooked by ME3 from <a href="https://thehumansoup.ai" target="_blank" rel="noopener noreferrer">The Human Soup</a>, made by real people.</span>
          </div>
        </div>
        <button v-if="index > 0" type="button" class="news-edge news-edge--l" aria-label="Previous page" tabindex="-1" @click="go(index - 1)" />
        <button v-if="index < last" type="button" class="news-edge news-edge--r" aria-label="Next page" tabindex="-1" @click="go(index + 1)" />
        <div class="news-turn">
          <button type="button" class="news-turn__btn" aria-label="Previous page" :disabled="index === 0" @click="go(index - 1)"><UiIcon name="ChevronLeft" :size="20" /></button>
          <div class="news-dots"><button v-for="(page, i) in kinds" :key="page" type="button" :class="{ 'is-on': i === index }" :aria-label="NEWS_PAGE_TITLES[page]" :aria-current="i === index ? 'page' : undefined" @click="go(i)" /></div>
          <button type="button" class="news-turn__btn" aria-label="Next page" :disabled="index === last" @click="go(index + 1)"><UiIcon name="ChevronRight" :size="20" /></button>
        </div>
      </div>
      <!-- A video plays over the whole screen, outside the page, so nothing else on it competes. -->
      <div v-if="nowPlaying" class="news-player" role="dialog" aria-modal="true" :aria-label="nowPlaying.story.headline">
        <button ref="playerCloseEl" type="button" class="news-player__close" aria-label="Close video" @click="stopVideo"><UiIcon name="X" :size="22" /></button>
        <div class="news-player__frame"><iframe :src="nowPlaying.embed!" :title="nowPlaying.story.headline" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" /></div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.news-reader { position: fixed; inset: 0; z-index: 1200; display: flex; justify-content: center; background: var(--ui-bg); color: var(--ui-text); }
.news-reader__sheet { position: relative; display: flex; flex-direction: column; width: min(620px, 100%); height: 100%; perspective: 1400px; overflow: hidden; }
.news-reader__top { flex: none; display: flex; align-items: center; gap: 4px; margin: 0 20px; padding: calc(8px + env(safe-area-inset-top, 0px)) 0 8px; box-shadow: inset 0 -2px 0 var(--ui-text); }
.news-reader__top button:first-child { margin-left: -10px; }
.news-reader__top button:last-child { margin-right: -10px; }
.news-reader__title { flex: 1; min-width: 0; margin: 0; text-align: center; font-family: ui-serif, 'New York', Georgia, serif; font-size: 22px; font-weight: 800; letter-spacing: -.015em; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.news-reader__top button { flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: 0; border-radius: 50%; background: transparent; color: var(--ui-text); cursor: pointer; }
.news-reader__top button:hover { background: var(--ui-surface-muted); }
.news-pg { flex: 1; overflow-y: auto; padding: 14px 20px 84px; transform-origin: left center; backface-visibility: hidden; background: var(--ui-bg); }
.news-pg--next { animation: news-flip-next .55s cubic-bezier(.3, .7, .2, 1) both; }
.news-pg--prev { animation: news-flip-prev .55s cubic-bezier(.3, .7, .2, 1) both; }
@keyframes news-flip-next { 0% { transform: rotateY(-75deg); opacity: .2; box-shadow: 30px 0 40px rgba(0, 0, 0, .2); } 100% { transform: none; opacity: 1; box-shadow: none; } }
@keyframes news-flip-prev { 0% { transform-origin: right center; transform: rotateY(75deg); opacity: .2; } 100% { transform-origin: right center; transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .news-pg--next, .news-pg--prev { animation: none; } }
.news-edge { position: absolute; top: 110px; bottom: 110px; width: 34px; z-index: 3; padding: 0; border: 0; background: none; cursor: pointer; }
.news-edge:hover { background: none; }
.news-edge--l { left: 0; }
.news-edge--r { right: 0; }
/* Just the page dots, floating over the page. Arrows join them only where there is a mouse to click them. */
.news-turn { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; display: flex; align-items: center; justify-content: center; gap: 10px; padding: 0 18px calc(12px + env(safe-area-inset-bottom, 0px)); pointer-events: none; }
.news-turn > * { pointer-events: auto; }
.news-turn__btn { display: none; }
@media (hover: hover) and (pointer: fine) { .news-turn__btn { display: flex; } }
.news-turn__btn { align-items: center; justify-content: center; width: 40px; height: 40px; border: 0; border-radius: 50%; background: var(--ui-surface-muted); color: var(--ui-text); cursor: pointer; }
.news-turn__btn:disabled { opacity: .3; cursor: default; }
.news-dots { display: flex; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 14px; border-radius: 999px; background: color-mix(in srgb, var(--ui-surface-muted) 78%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
.news-dots button { width: 7px; height: 7px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: color-mix(in srgb, var(--ui-text) 28%, transparent); cursor: pointer; }
.news-dots button.is-on { width: 20px; border-radius: 999px; background: var(--ui-text); }

/* A whole story is one link: picture, headline and summary all open it. */
.news-open { display: flex; flex-direction: column; gap: 3px; padding: 0; color: var(--ui-text); text-decoration: none; }
.news-open:hover { background: transparent; }
.news-open:hover .news-lead__ti, .news-open:hover .news-topic__ti { text-decoration: underline; text-underline-offset: 3px; }
.news-open:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 4px; border-radius: 6px; }
.news-lead { display: flex; flex-direction: column; gap: 3px; }
.news-lead .news-photo { margin-bottom: 8px; }
.news-lead__ti { font-family: ui-serif, 'New York', Georgia, serif; font-size: 25px; font-weight: 800; line-height: 1.12; letter-spacing: -.015em; color: var(--ui-text); text-decoration: none; padding: 0; }
.news-video__ti:hover { background: transparent; text-decoration: underline; text-underline-offset: 3px; }
.news-lead__dek { margin: 5px 0 3px; display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.news-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; margin-top: 12px; padding-top: 10px; box-shadow: inset 0 1px 0 var(--ui-text); }
.news-cols :deep(.news-st) { box-shadow: none; }
.news-cols :deep(.news-st:nth-child(even)) { padding-left: 14px; box-shadow: inset 1px 0 0 var(--ui-border); }
.news-cols :deep(.news-st:nth-child(n + 3)) { border-top: 1px solid var(--ui-border); }
.news-box { padding: 12px 14px; border-radius: 14px; background: var(--ui-surface-muted); margin-top: 12px; }
.news-player { position: fixed; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: calc(56px + env(safe-area-inset-top, 0px)) 0 calc(16px + env(safe-area-inset-bottom, 0px)); background: #000; }
.news-player__frame { width: min(100vw, calc((100dvh - 72px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) * 16 / 9)); aspect-ratio: 16 / 9; }
.news-player__frame iframe { display: block; width: 100%; height: 100%; border: 0; }
.news-player__close { position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: 12px; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, .14); color: #fff; cursor: pointer; }
.news-player__close:hover { background: rgba(255, 255, 255, .24); }
.news-player__close:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.news-video__poster { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: pointer; text-decoration: none; }
.news-video__poster:hover { background: none; }
.news-video__play { position: relative; display: flex; align-items: center; justify-content: center; width: 56px; height: 56px; border-radius: 50%; background: rgba(0, 0, 0, .62); color: #fff; }
.news-video__len { position: absolute; right: 8px; bottom: 8px; padding: 3px 8px; border-radius: 999px; background: rgba(0, 0, 0, .66); color: #fff; font-size: 12px; font-weight: 600; }
.news-video__text { display: flex; flex-direction: column; gap: 3px; padding: 10px 0 12px; }
.news-video__ti { font-family: ui-serif, 'New York', Georgia, serif; font-size: 20px; font-weight: 700; line-height: 1.24; color: var(--ui-text); text-decoration: none; padding: 0; }
.news-watch--more { padding-top: 12px; box-shadow: inset 0 1px 0 var(--ui-border); }
.news-video__ti--more { font-size: 17.5px; }
.news-listen { display: flex; align-items: center; gap: 12px; color: var(--ui-text); text-decoration: none; }
.news-listen-box { display: flex; flex-direction: column; gap: 10px; }
button.news-listen { width: 100%; padding: 0; border: 0; background: none; font: inherit; text-align: left; cursor: pointer; }
.news-listen__audio { width: 100%; height: 40px; }
a.news-listen:hover { background: var(--ui-surface-muted); }
.news-listen__text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.news-listen__ti { font-size: 16px; font-weight: 700; }
.news-listen__go { display: flex; align-items: center; justify-content: center; flex: none; width: 40px; height: 40px; padding: 0; border-radius: 50%; background: var(--ui-surface); color: var(--ui-text); }
.news-topic { padding: 12px 0; box-shadow: inset 0 -1px 0 var(--ui-border); }
.news-topic:last-child { box-shadow: none; }
.news-tag { align-self: flex-start; margin-top: 8px; padding: 2px 8px; border-radius: 999px; background: var(--ui-surface-muted); color: var(--ui-text-muted); font-size: 12px; }
.news-topic__ti { font-family: ui-serif, 'New York', Georgia, serif; font-size: 17.5px; font-weight: 700; line-height: 1.24; color: var(--ui-text); text-decoration: none; padding: 0; }
.news-weather { display: flex; align-items: center; gap: 12px; }
.news-weather__big { font-size: 40px; line-height: 1; }
.news-weather__text { display: flex; flex-direction: column; gap: 2px; }
.news-weather__temp { font-size: 28px; font-weight: 800; }
.news-good { display: flex; flex-direction: column; align-items: center; gap: 4px; margin-top: 18px; padding: 14px 10px; text-align: center; box-shadow: inset 0 2px 0 var(--ui-text), inset 0 -2px 0 var(--ui-text); color: var(--ui-text); text-decoration: none; }
.news-good:hover { background: transparent; }
.news-good__ti { font-size: 18px; font-weight: 700; line-height: 1.3; }
.news-end { display: flex; flex-direction: column; align-items: center; gap: 10px; padding-top: 30px; text-align: center; }
.news-end__big { font-size: 48px; line-height: 1; }
.news-end__ti { font-size: 30px; font-weight: 800; line-height: 1.1; }
.news-end__ask { margin-top: 10px; }
.news-rate { display: flex; gap: 8px; align-self: stretch; }
.news-rate button { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 4px; border: 0; border-radius: 14px; background: var(--ui-surface-muted); color: var(--ui-text); font: inherit; font-size: 13px; cursor: pointer; }
.news-rate button span { font-size: 24px; line-height: 1.1; }
.news-rate button.is-on { font-weight: 650; }
/* Today's bowl as the kitchen's bill: a till receipt with a torn edge, like the order receipt in setup. */
.news-bill { align-self: stretch; margin-top: 14px; padding: 14px 16px 20px; background: var(--ui-surface); color: var(--ui-text); box-shadow: var(--ui-shadow-sm, 0 2px 6px rgba(0, 0, 0, .12)); font-family: "Courier New", Courier, ui-monospace, monospace; font-size: 13px; line-height: 1.5; text-align: left;
  -webkit-mask: radial-gradient(circle 5px at 50% 100%, #0000 97%, #000) 0 0 / 12px 100% repeat-x; mask: radial-gradient(circle 5px at 50% 100%, #0000 97%, #000) 0 0 / 12px 100% repeat-x; }
.news-bill__h { margin: 0; text-align: center; font: inherit; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
.news-bill__h small { display: block; font-weight: 400; text-transform: none; letter-spacing: 0; }
.news-bill hr { margin: 6px 0; border: 0; border-top: 1.5px dashed currentColor; }
.news-bill__ln { display: flex; justify-content: space-between; gap: 12px; }
.news-bill__ln.is-quiet { color: var(--ui-text-muted); }
.news-bill__thanks { margin: 0; text-align: center; }
/* Near you: the day's weather, the town's stories and what's on. */
.news-wx { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; align-items: center; padding: 4px 0 14px; box-shadow: inset 0 -1px 0 var(--ui-border); }
.news-wx__temp { font-size: 44px; font-weight: 800; line-height: 1; }
.news-wx__say { margin: 0; }
.news-wx__slots { grid-column: 1 / -1; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; margin-top: 10px; text-align: center; }
.news-wx__slots span { display: flex; flex-direction: column; gap: 3px; font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: var(--ui-text-muted); }
.news-wx__slots span + span { box-shadow: inset 1px 0 0 var(--ui-border); }
.news-wx__slots i { font-style: normal; font-size: 18px; }
.news-wx__slots b { font-size: 15px; color: var(--ui-text); letter-spacing: 0; text-transform: none; }
.news-kick { display: flex; align-items: center; gap: 10px; margin: 18px 0 2px; font-size: 11px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--ui-text-muted); }
.news-kick::after { content: ""; flex: 1; height: 1px; background: var(--ui-border-strong, var(--ui-border)); }
.news-ev { display: grid; grid-template-columns: auto 1fr; gap: 12px; align-items: start; padding: 10px 0; box-shadow: inset 0 -1px 0 var(--ui-border); color: var(--ui-text); text-decoration: none; }
.news-ev:hover { background: transparent; }
.news-ev:hover .news-ev__ti { text-decoration: underline; text-underline-offset: 3px; }
.news-ev__when { width: 54px; padding: 4px 0 5px; text-align: center; box-shadow: inset 0 0 0 1px var(--ui-border-strong, var(--ui-border)); border-radius: 4px; }
.news-ev__when small { display: block; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--ui-text-muted); }
.news-ev__when b { display: block; font-size: 17px; line-height: 1.15; }
.news-ev__text { display: flex; flex-direction: column; gap: 2px; grid-column: auto / -1; }
.news-ev__ti { font-size: 16px; font-weight: 700; line-height: 1.25; }
.news-ev__where { margin: 0; font-size: 14px; }
.news-strip__h { margin: 18px 0 0; font-weight: 650; }
.news-listen-box--strip { margin-top: 8px; }
.news-listen-box--strip .news-listen__ti { font-size: 14.5px; }
.news-soupfoot { margin-top: 14px; }
.news-soupfoot a { color: inherit; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.news-order { align-self: stretch; margin-top: 12px; padding: 11px; border: 1.5px solid var(--ui-text); border-radius: 12px; background: none; color: var(--ui-text); font: inherit; font-weight: 650; cursor: pointer; }
.news-order:hover { background: var(--ui-surface-muted); }
.news-order__steps { display: flex; gap: 8px; align-self: stretch; }
.news-order__steps button { flex: 1; padding: 9px 6px; border: 0; border-radius: 999px; background: var(--ui-surface-muted); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.news-listen__about { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; box-shadow: inset 0 1px 0 var(--ui-border); font-size: 14px; line-height: 1.4; color: var(--ui-text-muted); }
.news-listen__about span { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.news-listen__about a { color: var(--ui-text); font-weight: 650; }
button.news-listen__text { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
button.news-listen__go { border: 0; cursor: pointer; }
.news-rate button.is-on { box-shadow: inset 0 0 0 2px var(--ui-text); }
.news-end__done { align-self: stretch; margin-top: 18px; }
</style>
