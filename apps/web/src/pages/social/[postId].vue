<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { definePage } from "unplugin-vue-router/runtime";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { API_BASE } from "../../api";
import Button from "../../components/Button.vue";
import ConfirmationDialog from "../../components/ConfirmationDialog.vue";
import PageLoading from "../../components/PageLoading.vue";
import UiIcon from "../../components/UiIcon.vue";
import AppPageBar from "../../components/AppPageBar.vue";
import FilesMediaPicker from "../../components/files/FilesMediaPicker.vue";
import SocialVideoEditor from "../../components/social/SocialVideoEditor.vue";
import SocialAltTextDialog from "../../components/social/SocialAltTextDialog.vue";
import SocialImageTiles from "../../components/social/SocialImageTiles.vue";
import SocialPostPreview from "../../components/social/SocialPostPreview.vue";
import SocialImageCropper from "../../components/social/SocialImageCropper.vue";
import SocialAccountsSheet from "../../components/social/SocialAccountsSheet.vue";
import SocialMarks from "../../components/social/SocialMarks.vue";
import SocialTextCarouselEditor from "../../components/social/SocialTextCarouselEditor.vue";
import SocialTikTokSettings from "../../components/social/SocialTikTokSettings.vue";
import { useSitesStore } from "../../stores/sites";
import { useAppToast } from "../../composables/useAppToast";
import { useAppLoadingWhile } from "../../composables/useAppLoading";
import { useSocialData } from "../../composables/useSocialData";
import type { DriveFile, PostVersion, SocialMediaAsset, SocialPlatform, SocialPostDetail, SocialPostOptions, TextCarousel, YouTubePrivacyStatus } from "../../stores/social";
import { uploadDriveFiles } from "../../utils/drive-upload";
import { convertVideo, planVideo, prepareImage, trimVideo } from "../../utils/media-prep";
import {
  accountName,
  activeAccount,
  formatShortWhen,
  foldFor,
  foldIndex,
  formatWhen,
  networkLabel,
  postTitle,
  SOCIAL_NETWORKS,
  socialNetwork,
  versionChecks,
  documentRule,
  statusLine,
  isImageAsset,
  markState,
  markStatus,
  mentionsIn,
  postedTimes,
  renderPostText,
  moveLinkOut,
  takesCoverFrame,
  takesFirstComment,
  isThread,
  splitIntoThread,
  THREAD_JOIN,
  threadParts,
  mixedMediaRule,
  takesImages,
  versionTextLimit,
  videoRule,
  visibleVersions,
  YOUTUBE_PRIVACY_OPTIONS,
  YOUTUBE_TITLE_LIMIT,
  youtubePrivacyOf,
  youtubeSettings,
  youtubeTitleFrom,
  type MarkState,
  type SocialNetwork,
  type VersionResult,
} from "../../utils/social-posts";
import { resolveLocalDateTimeToUtc } from "../../utils/timezone";
import {
  TIKTOK_BRANDED_POLICY_URL,
  TIKTOK_MUSIC_TERMS_URL,
  emptyTikTokChoices,
  tiktokBlocker,
  tiktokDeclaration,
  tiktokDeliveryOptions,
  type TikTokPostChoices,
} from "../../utils/tiktok-post";

definePage({
  meta: {
    requiresAuth: true,
    title: "Post | ME3",
    back: { to: "/social", label: "Social" },
    description: "Review a social post for each platform, then schedule or post it.",
    robots: "noindex,follow",
  },
});

const route = useRoute();
const router = useRouter();
const { toastError, toastSuccess, toastFromUnknown } = useAppToast();
const data = useSocialData();
const { social, accounts, capabilities, siteId, hostedPlatforms } = data;

const postId = computed(() => String((route.params as { postId?: string }).postId || ""));
const detail = ref<SocialPostDetail | null>(null);
const missing = ref(false);
const activeId = ref<string>("");
const texts = ref<Record<string, string>>({});
const savingIds = ref(new Set<string>());
const busy = ref<"schedule" | "post" | "move" | "cancel" | "delete" | "upload" | "add" | "remove" | "duplicate" | "shorten" | "dismiss" | null>(null);
const accountsOpen = ref(false);
const confirmDelete = ref(false);
const postMenu = ref<HTMLDetailsElement | null>(null);
function closePostMenu() {
  if (postMenu.value) postMenu.value.open = false;
}
const confirmCancel = ref(false);
const confirmRemove = ref<PostVersion | null>(null);
const editor = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const videoInput = ref<HTMLInputElement | null>(null);
const documentInput = ref<HTMLInputElement | null>(null);
const filesPickerOpen = ref(false);
const slidesOpen = ref(false);
const textCarousel = ref<TextCarousel | null>(null);
const sitesStore = useSitesStore();
const cropIndex = ref<number | null>(null);
const altIndex = ref<number | null>(null);
const editingVideo = ref<SocialMediaAsset | null>(null);
const trimProgress = ref<number | null>(null);
const altAsset = computed(() => (altIndex.value === null ? null : activeTiles.value[altIndex.value] || null));
const cropAsset = computed(() => (cropIndex.value === null ? null : activeTiles.value[cropIndex.value] || null));
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const when = ref(localParts(new Date()));
const saveChains = new Map<string, Promise<unknown>>();
const saveTimers = new Map<string, number>();
let postingPoll: number | undefined;

const IN_FLIGHT = new Set(["scheduled", "queued", "publishing"]);

/** TikTok's per-post choices live only on this screen: nothing preselected, nothing remembered. */
const tiktokChoices = ref<Record<string, TikTokPostChoices>>({});
/** Who can see each YouTube upload, chosen on this screen; Public until the owner picks or one was saved. */
const youtubePrivacy = ref<Record<string, YouTubePrivacyStatus>>({});
function youtubePrivacyFor(version: PostVersion): YouTubePrivacyStatus {
  return youtubePrivacy.value[version.id] ?? (version.publishingSettings?.youtube ? youtubePrivacyOf(version) : "public");
}
const tiktokReady = ref<Record<string, { durationSeconds: number | null; problem: string | null }>>({});
function tiktokChoicesFor(version: PostVersion): TikTokPostChoices {
  return tiktokChoices.value[version.id] || emptyTikTokChoices();
}
function tiktokProblem(version: PostVersion): string | null {
  if (version.platform !== "tiktok") return null;
  return tiktokBlocker(tiktokReady.value[version.id]);
}
/** What goes to TikTok when the owner presses Post; pressing it is their consent. */
function tiktokOptions(version: PostVersion) {
  return tiktokDeliveryOptions(tiktokChoicesFor(version), tiktokReady.value[version.id]?.durationSeconds || 0);
}

const versions = computed(() => (detail.value ? visibleVersions(detail.value) : []));
const active = computed(() => versions.value.find((version) => version.id === activeId.value) || versions.value[0] || null);
const title = computed(() => (detail.value ? postTitle(detail.value) : "Post"));
/** Post again: one published platform goes out again through the normal footer, alone. */
const againId = ref<string | null>(null);
const againVersion = computed(() =>
  versions.value.find((version) => version.id === againId.value && version.publicationStatus === "published") || null,
);
const historyOpen = ref(false);
/** Every time the open platform went out, newest first. */
const activeHistory = computed(() => active.value?.publishedHistory || []);
const canPostAgain = computed(() => Boolean(active.value && !againVersion.value && active.value.publicationStatus === "published"));
const pending = computed(() =>
  // A failed platform is retried from its own status line, so the main button only sends what hasn't gone yet.
  againVersion.value
    ? [againVersion.value]
    : versions.value.filter(
        (version) => !IN_FLIGHT.has(version.publicationStatus || "") && version.publicationStatus !== "published" && version.publicationStatus !== "failed",
      ),
);
const scheduledVersions = computed(() => versions.value.filter((version) => version.publicationStatus === "scheduled"));
function firstBlocker(version: PostVersion): string | null {
  return versionChecks(withText(version), capabilities.value, accounts.value).find((check) => check.blocking)?.message || tiktokProblem(version);
}
/** Platforms with a problem are skipped; the rest still post or schedule. */
const blockers = computed(() =>
  pending.value.flatMap((version) => {
    const reason = firstBlocker(version);
    return reason ? [{ version, reason }] : [];
  }),
);
const ready = computed(() => pending.value.filter((version) => !blockers.value.some((item) => item.version.id === version.id)));
const schedulable = computed(() =>
  ready.value.filter((version) => capabilities.value.find((item) => item.platform === version.platform)?.schedule !== false),
);
const skippedLabel = computed(() =>
  blockers.value.map(({ version, reason }) => `${networkLabel(version.platform)} (${reason.replace(/\.$/, "")})`).join(", "),
);
/** TikTok's consent line sits beside the Post button whenever TikTok is about to be posted. */
const tiktokPosting = computed(() => ready.value.find((version) => version.platform === "tiktok") || null);
const tiktokBrandedPolicy = computed(() => (tiktokPosting.value ? tiktokDeclaration(tiktokChoicesFor(tiktokPosting.value)).brandedPolicy : false));
/** A platform can leave the post until it has gone out or is on its way; one that only failed can go too. */
const removable = computed(() =>
  Boolean(
    active.value &&
      versions.value.length > 1 &&
      !active.value.publishedCount &&
      (!active.value.publicationStatus || active.value.publicationStatus === "failed" || active.value.publicationStatus === "cancelled"),
  ),
);
const scheduledIso = computed(() => {
  const resolved = resolveLocalDateTimeToUtc(when.value.date, when.value.time, timezone);
  return resolved.ok ? resolved.value : null;
});
const scheduleInPast = computed(() => Boolean(scheduledIso.value && Date.parse(scheduledIso.value) < Date.now() + 60_000));
/** The time starts at now; moved more than a couple of minutes ahead, the one button schedules instead. */
const schedulingLater = computed(() =>
  Boolean(schedulable.value.length && scheduledIso.value && Date.parse(scheduledIso.value) > Date.now() + 2 * 60_000),
);
/** Day and time show only when something here can be scheduled (TikTok and YouTube can't). */
const showWhen = computed(() => Boolean(schedulable.value.length || (scheduledVersions.value.length && !pending.value.length)));
const timezoneLabel = computed(() => {
  try {
    const date = scheduledIso.value ? new Date(scheduledIso.value) : new Date();
    return new Intl.DateTimeFormat(undefined, { timeZone: timezone, timeZoneName: "short" })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value || timezone;
  } catch {
    return timezone;
  }
});
const scheduleLabel = computed(() => {
  const count = schedulable.value.length;
  return count > 1 ? `Schedule ${count}` : "Schedule";
});
/** The button names where it posts, so "Post to 2 platforms" never leaves the owner guessing which two. */
const postNowLabel = computed(() => {
  const names = ready.value.map((version) => networkLabel(version.platform));
  if (names.length === 1) return `Post to ${names[0]} now`;
  if (names.length === 2) return `Post to ${names[0]} and ${names[1]} now`;
  return names.length ? `Post to ${names.length} platforms now` : "Post now";
});
/** The thin bar at the top of the app runs while any platform is posting. */
const anyPosting = computed(() => versions.value.some((version) => markState(version) === "posting"));
useAppLoadingWhile(anyPosting);
const tabStates = computed(() =>
  Object.fromEntries(versions.value.flatMap((version) => {
    const state = markState(version);
    return state ? [[version.id, state]] : [];
  })) as Record<string, MarkState>,
);
/** Once anything has been scheduled or sent, each platform gets one status line with its one next step. */
const statusRows = computed(() =>
  versions.value.map((version) => ({ version, line: statusLine(version, activeAccount(version.platform, accounts.value)?.handle) })),
);
const showStatus = computed(() => !againVersion.value && versions.value.some((version) => version.publicationStatus));
const statusMenu = ref<string | null>(null);
function canRemove(version: PostVersion) {
  return versions.value.length > 1 && !version.publishedCount;
}
const showBar = computed(() =>
  Boolean(pending.value.length || scheduledVersions.value.length || canPostAgain.value),
);
const activeChecks = computed(() => (active.value ? versionChecks(withText(active.value), capabilities.value, accounts.value) : []));
const activeImages = computed(() => (active.value?.assetManifest || []).filter(isImageAsset));
const activeVideo = computed(() => (active.value?.assetManifest || []).find((asset) => asset.kind === "video") || null);
const activeDocument = computed(() => (active.value?.assetManifest || []).find((asset) => asset.kind === "document") || null);
/** Instagram mixes photos and videos in one carousel; elsewhere a video stands alone. */
const activeMixed = computed(() => Boolean(active.value && mixedMediaRule(active.value.platform, capabilities.value)));
const activeDocRule = computed(() => (active.value ? documentRule(active.value.platform, capabilities.value) : null));
/** The ordered tiles: photos, plus videos where they mix. */
const activeTiles = computed(() =>
  activeMixed.value ? (active.value?.assetManifest || []).filter((asset) => asset.kind !== "document") : activeImages.value,
);
/** Connected platforms this post doesn't go to yet, so the owner can add one. */
const addableNetworks = computed(() =>
  SOCIAL_NETWORKS.filter(
    (network) =>
      activeAccount(network.id, accounts.value) &&
      !versions.value.some((version) => socialNetwork(version.platform) === network.id),
  ),
);
const activeVideoRule = computed(() => (active.value ? videoRule(active.value.platform, capabilities.value) : null));
const activeTakesImages = computed(() => Boolean(active.value && takesImages(active.value.platform, capabilities.value)));
const activeVideoLabel = computed(() => {
  if (activeMixed.value) return "Add a video";
  if (activeVideo.value) return "Replace video";
  if (activeImages.value.length) return "Use a video instead";
  return activeTakesImages.value ? "Add a video" : "Add your video";
});
const pickerKinds = computed(() => {
  const kinds: Array<"image" | "video"> = [];
  if (activeTakesImages.value) kinds.push("image");
  if (activeVideoRule.value) kinds.push("video");
  return kinds.length ? kinds : (["image"] as Array<"image" | "video">);
});
const pickerTitle = computed(() =>
  pickerKinds.value.length === 2 ? "Choose photos or a video" : pickerKinds.value[0] === "video" ? "Choose a video" : "Choose photos",
);
const activeLimit = computed(() => (active.value ? versionTextLimit(active.value, capabilities.value) : null));
const activeText = computed(() => (active.value ? texts.value[active.value.id] ?? active.value.bodyText : ""));
const activeFold = computed(() => (active.value ? foldIndex(active.value.platform, activeText.value) : null));
const activeFoldRule = computed(() => (active.value ? foldFor(active.value.platform) : null));
const activeAccountRow = computed(() => (active.value ? activeAccount(active.value.platform, accounts.value) : null));
/** Text slides are 4:5 images made for Instagram carousels. */
const activeTakesSlides = computed(() =>
  Boolean(active.value && socialNetwork(active.value.platform) === "instagram" && activeTakesImages.value && !activeDocument.value && (!activeVideo.value || activeMixed.value)),
);
const siteUsername = computed(() => sitesStore.sites.find((site) => site.id === siteId.value)?.username || "");
const slidesHandle = computed(() => activeAccountRow.value?.handle || activeAccountRow.value?.displayName || siteUsername.value);
const mirror = ref<HTMLDivElement | null>(null);
function syncMirror(event: Event) {
  if (mirror.value) mirror.value.scrollTop = (event.target as HTMLTextAreaElement).scrollTop;
}
const activeThread = computed(() => (active.value && isThread(active.value) ? threadParts(activePosted.value) : null));
const shortenUndo = ref<{ id: string; text: string } | null>(null);
const commentOpen = ref(false);
const activeFirstComment = computed(() => active.value?.publishingSettings?.post?.firstComment || "");
const firstCommentLabel = computed(() => (active.value?.platform === "x" ? "First reply" : "First comment"));
const activeLinkMove = computed(() => (activeLocked.value ? null : moveLinkOut(activeText.value)));

/** Saved on the version; posted right after the post itself. */
function setFirstComment(value: string) {
  setPostOption({ firstComment: value.trim() });
}

/** Links can cut reach in the post itself, so the link moves to the first comment. */
function moveLinkToComment() {
  const version = active.value;
  const moved = activeLinkMove.value;
  if (!version || !moved) return;
  const comment = [activeFirstComment.value, moved.link].filter(Boolean).join("\n");
  void setTextNow(version, moved.text, { publishingSettings: postOptions(version, { firstComment: comment }) });
}

function postOptions(version: PostVersion, patch: SocialPostOptions) {
  const post: SocialPostOptions = { ...version.publishingSettings?.post, ...patch };
  if (!post.thread) delete post.thread;
  if (!post.firstComment?.trim()) delete post.firstComment;
  if (!post.hashtags?.trim()) delete post.hashtags;
  if (post.mentions) {
    post.mentions = Object.fromEntries(Object.entries(post.mentions).filter(([token, handle]) => handle.trim() && handle.trim() !== token));
    if (!Object.keys(post.mentions).length) delete post.mentions;
  }
  return Object.keys(post).length ? { post } : {};
}

const tagsOpen = ref(false);
const activeMentions = computed(() => mentionsIn(activeText.value));
const activeOptions = computed(() => active.value?.publishingSettings?.post || {});
/** What this platform will post: the text with its handles and hashtags. */
const activePosted = computed(() => renderPostText(activeText.value, activeOptions.value));
const tagsSummary = computed(() => {
  const swaps = Object.keys(activeOptions.value.mentions || {}).length;
  const parts = [swaps ? `${swaps} handle${swaps === 1 ? "" : "s"} swapped` : "", activeOptions.value.hashtags || ""].filter(Boolean);
  return parts.join(" · ");
});

function setPostOption(patch: SocialPostOptions) {
  const version = active.value;
  if (!version || activeLocked.value) return;
  const settings = postOptions(version, patch);
  replaceVersion({ ...version, publishingSettings: { ...version.publishingSettings, post: settings.post } });
  void saveVersion(version, { publishingSettings: settings });
}

function setMention(token: string, handle: string) {
  setPostOption({ mentions: { ...activeOptions.value.mentions, [token]: handle.trim() } });
}

/** Replaces the text now, cancelling any typing save still waiting. */
function setTextNow(version: PostVersion, text: string, extra: Parameters<typeof social.updatePostVersion>[1] = {}) {
  const timer = saveTimers.get(version.id);
  if (timer) window.clearTimeout(timer);
  saveTimers.delete(version.id);
  texts.value[version.id] = text;
  return saveVersion(version, { bodyText: text, ...extra });
}

function turnIntoThread() {
  const version = active.value;
  if (!version) return;
  const parts = splitIntoThread(activeText.value, activeLimit.value || 280);
  void setTextNow(version, parts.join(THREAD_JOIN), { publishingSettings: postOptions(version, { thread: true }) });
}

function makeOnePost() {
  const version = active.value;
  if (!version) return;
  void setTextNow(version, threadParts(activeText.value).join("\n\n"), { publishingSettings: postOptions(version, { thread: false }) });
}

async function shortenForPlatform() {
  const version = active.value;
  if (!version || busy.value) return;
  busy.value = "shorten";
  const before = activeText.value;
  try {
    const shorter = await social.shortenText(before, activeLimit.value || 280);
    await setTextNow(version, shorter);
    shortenUndo.value = { id: version.id, text: before };
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't shorten this.");
  } finally {
    busy.value = null;
  }
}

function undoShorten() {
  const version = active.value;
  if (!version || shortenUndo.value?.id !== version.id) return;
  void setTextNow(version, shortenUndo.value.text);
  shortenUndo.value = null;
}

const activeLength = computed(() => (active.value ? Array.from(activePosted.value).length : 0));
const activeAccountLabel = computed(() => {
  if (!active.value) return "";
  const account = activeAccount(active.value.platform, accounts.value);
  return account ? accountName(account) : "";
});
/** The line under the text: which account, how long, saving. Only what changes as you write. */
const footBits = computed(() => {
  if (!active.value) return [];
  const bits: string[] = [];
  if (activeAccountLabel.value) bits.push(activeAccountLabel.value);
  if (activeThread.value) bits.push(`${activeThread.value.length} posts`);
  else if (activeLimit.value && activeLimit.value < 10000) bits.push(`${activeLength.value}/${activeLimit.value}`);
  if (savingIds.value.has(active.value.id)) bits.push("Saving…");
  return bits;
});
const activeLocked = computed(() =>
  Boolean(
    active.value &&
      active.value.id !== againVersion.value?.id &&
      (active.value.publicationStatus === "published" || active.value.publicationStatus === "queued" || active.value.publicationStatus === "publishing"),
  ),
);

function localParts(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

function withText(version: PostVersion): PostVersion {
  return { ...version, bodyText: texts.value[version.id] ?? version.bodyText };
}

function tabCount(version: PostVersion): string {
  const images = version.assetManifest.filter(isImageAsset).length;
  if (images > 1) return `${images} images`;
  if (isThread(version)) return `${threadParts(renderPostText(texts.value[version.id] ?? version.bodyText, version.publishingSettings?.post)).length} posts`;
  const limit = versionTextLimit(version, capabilities.value);
  const length = Array.from(renderPostText(texts.value[version.id] ?? version.bodyText, version.publishingSettings?.post)).length;
  return limit && limit < 10_000 ? `${length}/${limit}` : "";
}

function tabHasProblem(version: PostVersion): boolean {
  return versionChecks(withText(version), capabilities.value, accounts.value).some((check) => check.blocking);
}

function setDetail(next: SocialPostDetail) {
  detail.value = next;
  for (const version of visibleVersions(next)) {
    if (!saveTimers.has(version.id)) texts.value[version.id] = version.bodyText;
  }
  if (!versions.value.some((version) => version.id === activeId.value)) {
    const requested = typeof route.query.platform === "string" ? route.query.platform : "";
    activeId.value = versions.value.find((version) => version.platform === requested)?.id || versions.value[0]?.id || "";
  }
  const scheduled = versions.value.find((version) => version.publicationStatus === "scheduled" && version.scheduledFor);
  if (scheduled?.scheduledFor) when.value = localParts(new Date(scheduled.scheduledFor));
}

function replaceVersion(version: PostVersion) {
  if (!detail.value) return;
  detail.value = {
    ...detail.value,
    versions: detail.value.versions.map((item) => (item.id === version.id ? { ...item, ...version } : item)),
  };
}

async function reload() {
  const posting = new Set(versions.value.filter((version) => version.publicationStatus === "queued" || version.publicationStatus === "publishing").map((version) => version.id));
  setDetail(await social.fetchSocialPost(postId.value));
  // Say so when a platform finishes while the owner watches; its row links to the live post.
  const done = versions.value.filter((version) => posting.has(version.id) && version.publicationStatus === "published");
  if (done.length) toastSuccess(`Posted to ${done.map((version) => networkLabel(version.platform)).join(", ")}.`);
  watchPosting();
}

/** Publishing finishes in the background; check back until every platform has an outcome. */
function watchPosting() {
  window.clearTimeout(postingPoll);
  postingPoll = undefined;
  const posting = versions.value.some((version) => version.publicationStatus === "queued" || version.publicationStatus === "publishing");
  if (!posting) return;
  postingPoll = window.setTimeout(() => {
    if (!busy.value) void reload().catch(() => watchPosting());
    else watchPosting();
  }, 3000);
}

/** Saves run one after another per platform; any edit returns that platform to a draft on the server. */
function saveVersion(version: PostVersion, patch: Parameters<typeof social.updatePostVersion>[1]) {
  const previous = saveChains.get(version.id) || Promise.resolve();
  const wasScheduled = IN_FLIGHT.has(version.publicationStatus || "");
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      savingIds.value = new Set(savingIds.value).add(version.id);
      try {
        replaceVersion(await social.updatePostVersion(version.id, patch));
        if (wasScheduled) {
          await reload();
          toastSuccess(`${networkLabel(version.platform)} moved back to Drafts. Schedule it again when it's ready.`);
        }
      } catch (caught) {
        toastFromUnknown(caught, "Couldn't save that change.");
        await reload().catch(() => undefined);
      } finally {
        const ids = new Set(savingIds.value);
        ids.delete(version.id);
        savingIds.value = ids;
      }
    });
  saveChains.set(version.id, next);
  return next;
}

function onTextInput(version: PostVersion, value: string) {
  texts.value[version.id] = value;
  const timer = saveTimers.get(version.id);
  if (timer) window.clearTimeout(timer);
  saveTimers.set(
    version.id,
    window.setTimeout(() => {
      saveTimers.delete(version.id);
      void flushText(version.id);
    }, 900),
  );
}

async function flushText(versionId: string) {
  const timer = saveTimers.get(versionId);
  if (timer) {
    window.clearTimeout(timer);
    saveTimers.delete(versionId);
  }
  const version = versions.value.find((item) => item.id === versionId);
  const text = texts.value[versionId];
  if (!version || text === undefined || text === version.bodyText) return saveChains.get(versionId);
  return saveVersion(version, { bodyText: text });
}

async function flushAll() {
  await Promise.all(versions.value.map((version) => flushText(version.id)));
  await Promise.all([...saveChains.values()].map((chain) => chain.catch(() => undefined)));
}

async function useTextEverywhere() {
  const source = active.value;
  if (!source) return;
  const text = texts.value[source.id] ?? source.bodyText;
  for (const version of pending.value) {
    if (version.id === source.id || (texts.value[version.id] ?? version.bodyText) === text) continue;
    texts.value[version.id] = text;
    void saveVersion(version, { bodyText: text });
  }
}

async function useImagesEverywhere() {
  const source = active.value;
  if (!source) return;
  for (const version of pending.value) {
    if (version.id === source.id || version.platform === "youtube" || version.platform === "tiktok") continue;
    void saveVersion(version, { assetManifest: source.assetManifest.map((asset, index) => ({ ...asset, assetIndex: index })) });
  }
}

function setImages(images: SocialMediaAsset[]) {
  const version = active.value;
  if (!version) return;
  const videos = version.assetManifest.filter((asset) => asset.kind === "video");
  const next = [...images, ...videos].map((asset, index) => ({ ...asset, assetIndex: index }));
  replaceVersion({ ...version, assetManifest: next });
  void saveVersion(version, { assetManifest: next });
}

/** Saves the tiles in order: as the whole post where media mix, otherwise as its photos. */
function setTiles(tiles: SocialMediaAsset[]) {
  const version = active.value;
  if (!version) return;
  if (!activeMixed.value) return setImages(tiles);
  const next = tiles.map((asset, index) => ({ ...asset, assetIndex: index }));
  replaceVersion({ ...version, assetManifest: next });
  void saveVersion(version, { assetManifest: next });
}

function removeImage(index: number) {
  setTiles(activeTiles.value.filter((_, position) => position !== index));
}

async function addDocument(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = Array.from(input.files || []).find((item) => item.type === "application/pdf" || /\.pdf$/i.test(item.name));
  input.value = "";
  const version = active.value;
  if (!file || !version || busy.value) return;
  busy.value = "upload";
  try {
    const [uploaded] = await uploadDriveFiles<DriveFile>([file], { folderId: null, onConflict: "rename" });
    if (!uploaded) throw new Error("The PDF didn't upload.");
    // A document post is that one PDF.
    const document = { ...driveAsset(uploaded, "document"), mimeType: "application/pdf", assetIndex: 0 };
    replaceVersion({ ...version, assetManifest: [document] });
    await saveVersion(version, { assetManifest: [document] });
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't add that PDF.");
  } finally {
    busy.value = null;
  }
}

function removeDocument() {
  const version = active.value;
  if (!version) return;
  const next = version.assetManifest.filter((asset) => asset.kind !== "document");
  replaceVersion({ ...version, assetManifest: next });
  void saveVersion(version, { assetManifest: next });
}

function sameImage(a: SocialMediaAsset, b: SocialMediaAsset): boolean {
  return a.fileId ? a.fileId === b.fileId : a.url === b.url;
}

/** Alt text describes the image, so it follows that image onto every platform still in Drafts. */
function saveAltText(altText: string) {
  const target = altAsset.value;
  const current = active.value;
  altIndex.value = null;
  if (!target || !current) return;
  for (const version of [current, ...pending.value.filter((item) => item.id !== current.id)]) {
    if (!version.assetManifest.some((asset) => sameImage(asset, target))) continue;
    const next = version.assetManifest.map((asset) => (sameImage(asset, target) ? { ...asset, altText } : asset));
    replaceVersion({ ...version, assetManifest: next });
    void saveVersion(version, { assetManifest: next });
  }
}

function editVideoAt(video: SocialMediaAsset | null) {
  editingVideo.value = video;
}

/** A trim saves a new MP4 to Files and takes the old video's place; a cover is just saved on the video. */
async function saveVideoEdit(change: { file: File | null; range: { start: number; end: number } | null; coverTimeMs: number | null }) {
  const version = active.value;
  const original = editingVideo.value;
  if (!version || !original || busy.value) return;
  busy.value = "upload";
  try {
    let next: SocialMediaAsset = { ...original };
    if (change.file && change.range) {
      trimProgress.value = 0;
      const trimmed = await trimVideo(change.file, change.range, (fraction) => (trimProgress.value = fraction));
      const [uploaded] = await uploadDriveFiles<DriveFile>([trimmed], { folderId: null, onConflict: "rename" });
      if (!uploaded) throw new Error("The trimmed video didn't upload.");
      next = { ...driveAsset(uploaded, "video"), assetIndex: original.assetIndex };
    }
    if (change.coverTimeMs === null) delete next.coverTimeMs;
    else next.coverTimeMs = change.coverTimeMs;
    const manifest = version.assetManifest.map((asset) => (asset === original || sameImage(asset, original) && asset.kind === "video" ? next : asset));
    replaceVersion({ ...version, assetManifest: manifest });
    await saveVersion(version, { assetManifest: manifest });
    editingVideo.value = null;
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't save that video.");
  } finally {
    trimProgress.value = null;
    busy.value = null;
  }
}

/** The cropped copy is saved to Files and takes the original's place in the post. */
async function saveCrop(file: File) {
  const index = cropIndex.value;
  const original = cropAsset.value;
  if (index === null || !original || busy.value) return;
  busy.value = "upload";
  try {
    const [uploaded] = await uploadDriveFiles<DriveFile>([file], { folderId: null, onConflict: "rename" });
    if (!uploaded) throw new Error("The cropped image didn't save.");
    const tiles = [...activeTiles.value];
    tiles[index] = { ...driveAsset(uploaded, "image"), altText: original.altText || "" };
    setTiles(tiles);
    cropIndex.value = null;
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't save the crop.");
  } finally {
    busy.value = null;
  }
}

function driveAsset(file: DriveFile, kind: "image" | "video" | "document"): SocialMediaAsset {
  return {
    url: `${API_BASE.replace(/\/$/, "")}/files/${encodeURIComponent(file.id)}/content`,
    fileId: file.id,
    filename: file.filename,
    mimeType: file.mimeType,
    kind,
    altText: "",
    contentHash: file.sha256 ? `sha256:${file.sha256.toLowerCase()}` : undefined,
    byteLength: file.size,
    ...(kind === "video" ? { assetIndex: 0 } : {}),
  };
}

/** The slide JPEGs replace the ones last added from the editor, in place; otherwise they go at the end. */
function addSlideImages(files: DriveFile[], replaced: string[]) {
  const tiles = activeTiles.value;
  const old = new Set(replaced);
  const at = tiles.findIndex((asset) => asset.fileId && old.has(asset.fileId));
  const kept = tiles.filter((asset) => !(asset.fileId && old.has(asset.fileId)));
  const added = files.map((file) => driveAsset(file, "image"));
  const next = at === -1 ? [...kept, ...added] : [...kept.slice(0, at), ...added, ...kept.slice(at)];
  setTiles(next);
  textCarousel.value = textCarousel.value ? { ...textCarousel.value, fileIds: files.map((file) => file.id) } : null;
  slidesOpen.value = false;
  void social.fetchTextCarousel(postId.value).then((carousel) => {
    textCarousel.value = carousel;
  }).catch(() => undefined);
  toastSuccess(`Added ${files.length} slide${files.length === 1 ? "" : "s"} to the post.`);
}

/** Photos or a video the owner picked from Files; nothing re-uploads. */
async function addFromFiles(files: DriveFile[]) {
  const version = active.value;
  if (!version || !files.length) return;
  if (activeMixed.value) {
    const have = new Set(activeTiles.value.map((asset) => asset.fileId));
    const added = files.filter((file) => !have.has(file.id)).map((file) => driveAsset(file, file.mimeType?.startsWith("video/") ? "video" : "image"));
    setTiles([...activeTiles.value, ...added]);
    return;
  }
  const video = activeVideoRule.value ? files.find((file) => file.mimeType?.startsWith("video/")) : undefined;
  if (video || !activeTakesImages.value) {
    await setVideo(version, driveAsset(video || files[0]!, "video"));
    return;
  }
  const have = new Set(activeImages.value.map((asset) => asset.fileId));
  setImages([...activeImages.value, ...files.filter((file) => !have.has(file.id)).map((file) => driveAsset(file, "image"))]);
}

async function addImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files || []).filter((file) => file.type.startsWith("image/"));
  input.value = "";
  await uploadImages(files);
}

async function uploadImages(files: File[]) {
  if (!files.length || !active.value || busy.value) return;
  busy.value = "upload";
  try {
    // HEIC and oversized photos become JPEGs every platform takes.
    const prepared = await Promise.all(files.map(prepareImage));
    const uploaded = await uploadDriveFiles<DriveFile>(prepared, { folderId: null, onConflict: "rename" });
    setTiles([...activeTiles.value, ...uploaded.map((file) => driveAsset(file, "image"))]);
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't add those images.");
  } finally {
    busy.value = null;
  }
}

async function addPlatform(network: SocialNetwork) {
  if (busy.value || !detail.value) return;
  const account = activeAccount(network, accounts.value);
  if (!account) return;
  busy.value = "add";
  try {
    await flushAll();
    const text = active.value ? texts.value[active.value.id] ?? active.value.bodyText : "";
    const next = await social.addPostVersion(detail.value.post.id, {
      platform: account.platform as SocialPlatform,
      targetAccountId: account.id,
      bodyText: text,
      ...(network === "youtube" ? { format: "short_video" as const, title: youtubeTitleFrom(text) } : {}),
      ...(network === "tiktok" ? { format: "short_video" as const } : {}),
    });
    setDetail(next);
    activeId.value = visibleVersions(next).find((version) => socialNetwork(version.platform) === network)?.id || activeId.value;
  } catch (caught) {
    toastFromUnknown(caught, `Couldn't add ${networkLabel(network)}.`);
  } finally {
    busy.value = null;
  }
}

async function removePlatform() {
  const version = confirmRemove.value;
  if (!version || busy.value) return;
  busy.value = "remove";
  try {
    await flushText(version.id);
    await saveChains.get(version.id)?.catch(() => undefined);
    // Only draft platforms can be removed; one approved by an earlier attempt goes back to draft first.
    if (version.approvalStatus !== "draft") await social.updatePostVersion(version.id, { approvalStatus: "draft" });
    const next = await social.deletePostVersion(version.id);
    confirmRemove.value = null;
    delete texts.value[version.id];
    setDetail(next);
  } catch (caught) {
    toastFromUnknown(caught, `Couldn't remove ${networkLabel(version.platform)}.`);
  } finally {
    busy.value = null;
  }
}

async function dismissFailure(version: PostVersion) {
  statusMenu.value = null;
  if (busy.value) return;
  busy.value = "dismiss";
  try {
    setDetail(await social.dismissPostVersionFailure(version.id));
  } catch (caught) {
    toastFromUnknown(caught, `Couldn't dismiss ${networkLabel(version.platform)}.`);
  } finally {
    busy.value = null;
  }
}

function closeStatusMenu(event: MouseEvent) {
  if (!(event.target as Element | null)?.closest?.(".post-status__more")) statusMenu.value = null;
}

function setTitle(version: PostVersion, title: string) {
  replaceVersion({ ...version, title });
  void saveVersion(version, { title });
}

async function setVideo(version: PostVersion, video: SocialMediaAsset) {
  // A video joins the carousel where media mix; elsewhere a video post is that one video.
  const mixed = mixedMediaRule(version.platform, capabilities.value) !== null;
  const next = mixed
    ? [...version.assetManifest.filter((asset) => asset.kind !== "document"), video].map((asset, index) => ({ ...asset, assetIndex: index }))
    : [video];
  replaceVersion({ ...version, assetManifest: next });
  await saveVersion(version, { assetManifest: next });
}

async function addVideo(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = Array.from(input.files || []).find((item) => item.type.startsWith("video/"));
  input.value = "";
  if (file) await uploadVideo(file);
}

const converting = ref<number | null>(null);

/** A MOV where only MP4 works, or a video over the size limit, converts in the browser first. */
async function videoFor(file: File, version: PostVersion): Promise<File> {
  const plan = planVideo(file, videoRule(version.platform, capabilities.value));
  if (!plan.convert) return file;
  converting.value = 0;
  try {
    return await convertVideo(file, { maxBytes: plan.maxBytes, onProgress: (fraction) => (converting.value = fraction) });
  } finally {
    converting.value = null;
  }
}

async function uploadVideo(file: File) {
  const version = active.value;
  if (!file || !version || busy.value) return;
  busy.value = "upload";
  try {
    const ready = await videoFor(file, version);
    const [uploaded] = await uploadDriveFiles<DriveFile>([ready], { folderId: null, onConflict: "rename" });
    if (!uploaded) throw new Error("The video didn't upload.");
    await setVideo(version, driveAsset(uploaded, "video"));
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't add that video.");
  } finally {
    busy.value = null;
  }
}

/** Converts the video already on this platform (say a MOV shared from Instagram) and swaps it in. */
async function convertAttachedVideo() {
  const version = active.value;
  const video = activeVideo.value;
  if (!version || !video || busy.value) return;
  busy.value = "upload";
  try {
    const response = await fetch(video.url, { credentials: "include" });
    if (!response.ok) throw new Error("Couldn't load the video to convert it.");
    const blob = await response.blob();
    const file = new File([blob], video.filename || "video.mov", { type: video.mimeType || blob.type });
    const ready = await videoFor(file, version);
    const [uploaded] = await uploadDriveFiles<DriveFile>([ready], { folderId: null, onConflict: "rename" });
    if (!uploaded) throw new Error("The converted video didn't upload.");
    await setVideo(version, driveAsset(uploaded, "video"));
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't convert that video.");
  } finally {
    busy.value = null;
  }
}

/** Dropped or pasted files: a video where the platform takes one, otherwise images. */
async function attachFiles(files: File[]) {
  if (!active.value || activeLocked.value || busy.value || !files.length) return;
  const video = files.find((file) => file.type.startsWith("video/"));
  const images = files.filter((file) => file.type.startsWith("image/"));
  if (activeMixed.value && (images.length || video)) {
    if (images.length) await uploadImages(images);
    if (video) await uploadVideo(video);
    return;
  }
  if (video && activeVideoRule.value) return uploadVideo(video);
  if (images.length && activeTakesImages.value) {
    if (activeVideo.value) removeVideo();
    return uploadImages(images);
  }
  const label = networkLabel(active.value.platform);
  toastError(video ? `${label} doesn't take video here.` : images.length ? `${label} doesn't take images.` : "Drop photos or a video.");
}

const dropping = ref(false);
let dragDepth = 0;
function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}
function onDragEnter(event: DragEvent) {
  if (!hasFiles(event) || activeLocked.value) return;
  dragDepth += 1;
  dropping.value = true;
}
function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropping.value = false;
}
function onDrop(event: DragEvent) {
  dragDepth = 0;
  dropping.value = false;
  if (!hasFiles(event)) return;
  event.preventDefault();
  void attachFiles(Array.from(event.dataTransfer?.files || []));
}
function onPaste(event: ClipboardEvent) {
  const files = Array.from(event.clipboardData?.files || []).filter((file) => /^(image|video)\//.test(file.type));
  if (!files.length) return;
  // A screenshot on the clipboard attaches; plain text pastes as usual.
  event.preventDefault();
  void attachFiles(files);
}

function removeVideo() {
  const version = active.value;
  if (!version) return;
  replaceVersion({ ...version, assetManifest: [] });
  void saveVersion(version, { assetManifest: [] });
}

async function approve(version: PostVersion): Promise<PostVersion> {
  const account = activeAccount(version.platform, accounts.value);
  return social.updatePostVersion(version.id, {
    targetAccountId: account?.id || version.targetAccountId,
    ...(version.platform === "youtube" ? { publishingSettings: { youtube: youtubeSettings(youtubePrivacyFor(version)) } } : {}),
    ...(version.platform === "tiktok" ? { publishingSettings: { tiktok: tiktokOptions(version) } } : {}),
    approvalStatus: "approved",
  });
}

async function schedule() {
  if (busy.value || !scheduledIso.value || scheduleInPast.value || !schedulable.value.length) return;
  busy.value = "schedule";
  try {
    await flushAll();
    const targets = schedulable.value;
    const outcome = await Promise.allSettled(targets.map(async (version) => {
      await approve(version);
      await social.createPostVersionPublication(version.id, {
        scheduledFor: scheduledIso.value,
        timezone,
        requestContext: { surface: "social-review" },
      });
    }));
    await reload();
    reportFailures(outcome, targets, "couldn't be scheduled. It's still in Drafts.");
    if (outcome.every((item) => item.status === "fulfilled")) {
      againId.value = null;
      toastSuccess(`Scheduled for ${formatWhen(scheduledIso.value)}.`);
    }
  } finally {
    busy.value = null;
  }
}

async function postNow(only?: PostVersion) {
  if (busy.value) return;
  const targets = only ? [only] : ready.value;
  if (!targets.length) return;
  busy.value = "post";
  try {
    await flushAll();
    const outcome = await Promise.allSettled(targets.map(async (version) => {
      await approve(version);
      await social.publishPostVersion(
        version.id,
        version.platform === "youtube"
          ? { requestContext: { surface: "social-review", youtube: youtubeSettings(youtubePrivacyFor(version)) } }
          : version.platform === "tiktok"
            ? { requestContext: { surface: "social-review", tiktok: tiktokOptions(version) } }
            : { requestContext: { surface: "social-review" } },
      );
    }));
    await reload();
    reportFailures(outcome, targets, "wasn't sent.");
    if (outcome.every((item) => item.status === "fulfilled")) againId.value = null;
  } finally {
    busy.value = null;
  }
}

function reportFailures(outcome: PromiseSettledResult<unknown>[], targets: PostVersion[], fallback: string) {
  outcome.forEach((item, index) => {
    if (item.status !== "rejected" || !targets[index]) return;
    const reason = item.reason instanceof Error && item.reason.message ? item.reason.message : "";
    toastError(`${networkLabel(targets[index]!.platform)}: ${reason || fallback}`);
  });
}

function startPostAgain() {
  if (!active.value || busy.value) return;
  againId.value = active.value.id;
  historyOpen.value = false;
  when.value = localParts(new Date());
}

async function scheduledPublication(version: PostVersion) {
  const list = await social.listPostVersionPublications(version.id);
  return list.find((publication) => publication.status === "scheduled") || null;
}

async function moveSchedule() {
  if (busy.value || !scheduledIso.value || scheduleInPast.value) return;
  busy.value = "move";
  try {
    await Promise.all(scheduledVersions.value.map(async (version) => {
      const publication = await scheduledPublication(version);
      if (publication) {
        await social.reschedulePublication(publication.id, {
          scheduledFor: scheduledIso.value!,
          timezone,
          expectedUpdatedAt: publication.updatedAt,
        });
      }
    }));
    await reload();
    toastSuccess(`Moved to ${formatWhen(scheduledIso.value)}.`);
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't move the post.");
    await reload().catch(() => undefined);
  } finally {
    busy.value = null;
  }
}

async function cancelSchedule() {
  if (busy.value) return;
  busy.value = "cancel";
  try {
    await Promise.all(scheduledVersions.value.map(async (version) => {
      const publication = await scheduledPublication(version);
      if (publication) await social.cancelPublication(publication.id);
    }));
    confirmCancel.value = false;
    await reload();
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't cancel the schedule.");
  } finally {
    busy.value = null;
  }
}

/** A fresh draft with the same text and media for every platform. */
async function duplicatePost() {
  if (!detail.value || busy.value) return;
  busy.value = "duplicate";
  try {
    await flushAll();
    const source = detail.value;
    const copy = await social.createSocialPost({
      siteId: source.post.siteId,
      sourceType: "pasted",
      sourceTitle: source.post.sourceTitle || undefined,
      sourceSnapshot: source.post.sourceSnapshot || "",
      sourceText: source.post.sourceText || "",
      ideaText: source.post.ideaText || "",
      versions: visibleVersions(source).map((version) => ({
        platform: version.platform,
        targetAccountId: version.targetAccountId,
        format: version.format,
        title: version.title ?? null,
        bodyText: texts.value[version.id] ?? version.bodyText,
        assetManifest: version.assetManifest,
      })),
    });
    toastSuccess("Copy made. It's in Drafts.");
    await router.push(`/social/${encodeURIComponent(copy.post.id)}`);
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't copy the post.");
  } finally {
    busy.value = null;
  }
}

async function deletePost() {
  if (!detail.value || busy.value) return;
  busy.value = "delete";
  try {
    await social.deleteSocialPost(detail.value.post.id, detail.value.post.updatedAt);
    confirmDelete.value = false;
    await router.push("/social?tab=drafts");
  } catch (caught) {
    toastFromUnknown(caught, "Couldn't delete the post.");
  } finally {
    busy.value = null;
  }
}

async function runResult(version: PostVersion, result: VersionResult) {
  if (result.action === "reconnect") {
    accountsOpen.value = true;
    return;
  }
  if (result.action === "edit") {
    activeId.value = version.id;
    await nextTick();
    editor.value?.focus();
    return;
  }
  if (result.action === "retry") {
    await postNow(version);
    return;
  }
  if (result.action === "mark_posted") {
    try {
      const list = await social.listPostVersionPublications(version.id);
      const latest = list.find((publication) => publication.status === "failed");
      if (latest) await social.resolvePublicationOutcome(latest.id, "published");
      await reload();
    } catch (caught) {
      toastFromUnknown(caught, "Couldn't update that post.");
    }
  }
}

// The URL names the platform, never an internal id.
watch(activeId, (next) => {
  if (againId.value !== next) againId.value = null;
  historyOpen.value = false;
  commentOpen.value = false;
  editingVideo.value = null;
  cropIndex.value = null;
  altIndex.value = null;
  const platform = versions.value.find((version) => version.id === next)?.platform;
  if (platform && route.query.platform !== platform) void router.replace({ query: { ...route.query, platform } });
});

onBeforeUnmount(() => {
  window.clearTimeout(postingPoll);
  window.removeEventListener("click", closeStatusMenu);
});

onMounted(async () => {
  window.addEventListener("click", closeStatusMenu);
  await data.load();
  if (data.locked.value || data.loadFailed.value) return;
  try {
    await reload();
  } catch {
    missing.value = true;
    return;
  }
  textCarousel.value = await social.fetchTextCarousel(postId.value).catch(() => null);
});
</script>

<template>
  <main class="post-page">
    <div class="post-column">
      <PageLoading v-if="data.loading.value" label="Loading post…" />

      <section v-else-if="data.locked.value || data.loadFailed.value || missing || !detail" class="post-state">
        <h1>{{ data.locked.value ? "Social isn't included in your plan" : "This post isn't available" }}</h1>
        <RouterLink to="/social">Back to Social</RouterLink>
      </section>

      <template v-else>
        <AppPageBar>
          <template #title>
            <span class="post-header__title">{{ title }}</span>
          </template>
          <template #actions>
            <details ref="postMenu" class="post-menu">
              <summary aria-label="Post actions" title="Post actions"><UiIcon name="Ellipsis" :size="20" /></summary>
              <div class="post-menu__popover">
                <button type="button" :disabled="busy !== null" @click="closePostMenu(); duplicatePost()"><UiIcon name="Copy" :size="15" aria-hidden="true" />{{ busy === "duplicate" ? "Copying…" : "Duplicate" }}</button>
                <button type="button" class="is-danger" @click="closePostMenu(); confirmDelete = true"><UiIcon name="Trash2" :size="15" aria-hidden="true" />Delete</button>
              </div>
            </details>
          </template>
        </AppPageBar>


        <div class="post-tabs" role="tablist" aria-label="Platforms">
          <button
            v-for="version in versions"
            :key="version.id"
            type="button"
            role="tab"
            :aria-selected="active?.id === version.id"
            :class="{ 'has-problem': tabHasProblem(version) }"
            :title="markStatus(version) || undefined"
            :aria-label="markStatus(version) || undefined"
            @click="flushText(active?.id || ''); activeId = version.id"
          >
            <SocialMarks
              :platforms="[version.platform]"
              :states="tabStates[version.id] ? { [version.platform]: tabStates[version.id]! } : undefined"
              :counts="{ [version.platform]: postedTimes(version) }"
            />
            <span>{{ networkLabel(version.platform) }}</span>
            <span v-if="tabCount(version)" class="post-tabs__count">{{ tabCount(version) }}</span>
          </button>
          <button
            v-for="network in addableNetworks"
            :key="`add-${network.id}`"
            type="button"
            class="post-tabs__add"
            :disabled="busy !== null"
            @click="addPlatform(network.id)"
          >
            <UiIcon name="Plus" :size="14" /> {{ networkLabel(network.id) }}
          </button>
        </div>

        <section v-if="active" class="post-editor" role="tabpanel">
          <div
            class="post-editor__main"
            :class="{ 'is-dropping': dropping }"
            @dragenter="onDragEnter"
            @dragleave="onDragLeave"
            @dragover.prevent
            @drop="onDrop"
          >
            <p v-if="dropping" class="post-drop" aria-hidden="true">Drop to add to {{ networkLabel(active.platform) }}</p>
            <label class="visually-hidden" :for="`post-text-${active.id}`">{{ networkLabel(active.platform) }} text</label>
            <div class="post-field-wrap" :title="activeFold !== null && activeFoldRule ? `Shaded text sits behind “${activeFoldRule.label.replace(/^…\s?/, '')}”` : undefined">
            <div ref="mirror" class="post-field post-field__mirror" aria-hidden="true"><template v-if="activeFold !== null">{{ activeText.slice(0, activeFold) }}<span class="post-fold" /><span class="post-fold__rest">{{ activeText.slice(activeFold) }}</span></template><template v-else>{{ activeText }}</template>{{ "\n" }}</div>
            <textarea
              :id="`post-text-${active.id}`"
              ref="editor"
              class="post-field"
              :class="{ 'post-field--problem': activeChecks.some((check) => check.field === 'text') }"
              rows="7"
              :readonly="activeLocked"
              :value="texts[active.id] ?? active.bodyText"
              @input="onTextInput(active, ($event.target as HTMLTextAreaElement).value)"
              @blur="flushText(active.id)"
              @scroll="syncMirror"
              @paste="onPaste"
            />
            </div>
            <div class="post-field-foot">
              <span>
                {{ footBits.join(" · ") }}
              </span>
              <span v-if="!activeLocked && (pending.length > 1 || removable)" class="post-field-foot__links">
                <template v-if="pending.length > 1">
                  <button type="button" @click="useTextEverywhere">Use the same text everywhere</button>
                  <button v-if="activeImages.length" type="button" @click="useImagesEverywhere">Same images everywhere</button>
                </template>
                <button v-if="removable" type="button" class="post-remove" :disabled="busy !== null" @click="confirmRemove = active">
                  Remove {{ networkLabel(active.platform) }}
                </button>
              </span>
            </div>

            <p v-if="activeThread && !activeLocked" class="post-thread-note" title="Put a line with --- between posts.">
              Thread
              <button type="button" @click="makeOnePost">Make it one post</button>
            </p>
            <p v-if="shortenUndo && shortenUndo.id === active.id && !activeLocked" class="post-thread-note">
              Shortened by ME3.
              <button type="button" @click="undoShorten">Undo</button>
            </p>
            <ul v-if="activeChecks.some((check) => check.field === 'text' || check.field === 'account')" class="post-checks">
              <li v-for="check in activeChecks.filter((item) => item.field !== 'images')" :key="check.message">
                <span class="post-checks__icon" aria-hidden="true">!</span>
                <span>{{ check.message }}</span>
                <button v-if="check.field === 'account'" type="button" @click="accountsOpen = true">Connect</button>
                <template v-if="check.fix === 'thread_or_shorten' && !activeLocked">
                  <button type="button" :disabled="busy !== null" @click="turnIntoThread">Turn into a thread</button>
                  <button type="button" :disabled="busy !== null" @click="shortenForPlatform">{{ busy === "shorten" ? "Shortening…" : `Shorten for ${networkLabel(active.platform)}` }}</button>
                </template>
              </li>
            </ul>

            <div v-if="takesFirstComment(active.platform) && !(activeLocked && !tagsSummary)" class="post-tags">
              <button type="button" class="post-comment__link" :aria-expanded="tagsOpen" @click="tagsOpen = !tagsOpen">
                {{ tagsOpen ? "Hide" : "Mentions and hashtags" }} on {{ networkLabel(active.platform) }}<template v-if="!tagsOpen && tagsSummary"> · {{ tagsSummary }}</template>
              </button>
              <div v-if="tagsOpen" class="post-tags__panel">
                <p class="post-tags__hint">Handles differ by platform. Write @names once; set what each becomes here.</p>
                <label v-for="token in activeMentions" :key="token" class="post-tags__row">
                  <span>{{ token }}</span>
                  <input
                    class="post-field"
                    :value="activeOptions.mentions?.[token] || ''"
                    :placeholder="token"
                    :readonly="activeLocked"
                    :aria-label="`${token} on ${networkLabel(active.platform)}`"
                    @change="setMention(token, ($event.target as HTMLInputElement).value)"
                  >
                </label>
                <p v-if="!activeMentions.length" class="post-tags__hint">No @mentions in this text.</p>
                <label class="post-tags__row">
                  <span>Hashtags</span>
                  <input
                    class="post-field"
                    :value="activeOptions.hashtags || ''"
                    placeholder="#launch #buildinpublic"
                    :readonly="activeLocked"
                    :aria-label="`Hashtags on ${networkLabel(active.platform)}`"
                    @change="setPostOption({ hashtags: ($event.target as HTMLInputElement).value })"
                  >
                </label>
              </div>
            </div>

            <div v-if="takesFirstComment(active.platform) && !(activeLocked && !activeFirstComment)" class="post-comment">
              <template v-if="commentOpen || activeFirstComment">
                <label class="post-video__label" :for="`post-comment-${active.id}`">{{ firstCommentLabel }}</label>
                <textarea
                  :id="`post-comment-${active.id}`"
                  class="post-field post-comment__field"
                  rows="2"
                  :readonly="activeLocked"
                  :value="activeFirstComment"
                  :placeholder="active.platform === 'x' ? 'Posted as a reply, right after the post. Good for the link.' : 'Posted as a comment, right after the post. Good for the link.'"
                  @change="setFirstComment(($event.target as HTMLTextAreaElement).value)"
                />
                <button v-if="!activeLocked" type="button" class="post-comment__link" @click="setFirstComment(''); commentOpen = false">Remove</button>
              </template>
              <span v-else class="post-comment__adds">
                <button v-if="activeLinkMove" type="button" class="post-comment__link" @click="moveLinkToComment">
                  Move the link to the first {{ active.platform === "x" ? "reply" : "comment" }}
                </button>
                <button type="button" class="post-comment__link" @click="commentOpen = true">
                  Add a first {{ active.platform === "x" ? "reply" : "comment" }}
                </button>
              </span>
            </div>

            <div class="post-images">
              <template v-if="active.platform === 'youtube'">
                <label class="post-video__label" :for="`post-title-${active.id}`">Title</label>
                <input
                  :id="`post-title-${active.id}`"
                  class="post-field post-video__title"
                  :class="{ 'post-field--problem': activeChecks.some((check) => check.message.includes('title')) }"
                  :value="active.title || ''"
                  :maxlength="YOUTUBE_TITLE_LIMIT + 20"
                  :readonly="activeLocked"
                  placeholder="What's this video called?"
                  @change="setTitle(active, ($event.target as HTMLInputElement).value)"
                >
              </template>
              <SocialImageTiles
                v-if="activeTiles.length"
                :images="activeTiles"
                :locked="activeLocked"
                @reorder="setTiles"
                @remove="removeImage"
                @crop="cropIndex = $event"
                @alt="altIndex = $event"
                @edit="editVideoAt(activeTiles[$event] || null)"
              />
              <div v-if="activeDocument" class="post-video__file">
                <UiIcon name="FileText" :size="16" />
                <span>{{ activeDocument.filename || "Document" }}</span>
                <Button v-if="!activeLocked" color="ghost" shape="soft" size="small" icon-only aria-label="Remove PDF" @click="removeDocument">
                  <UiIcon name="X" :size="15" />
                </Button>
              </div>
              <div v-if="activeVideo && !activeMixed" class="post-video__file">
                <UiIcon name="Video" :size="16" />
                <span>{{ activeVideo.filename || "Video" }}</span>
                <Button v-if="!activeLocked" color="ghost" shape="soft" size="small" icon-only aria-label="Edit video" @click="editVideoAt(activeVideo)">
                  <UiIcon name="Pencil" :size="15" />
                </Button>
                <Button v-if="!activeLocked" color="ghost" shape="soft" size="small" icon-only aria-label="Remove video" @click="removeVideo">
                  <UiIcon name="X" :size="15" />
                </Button>
              </div>
              <input ref="fileInput" class="visually-hidden" type="file" accept="image/*" multiple @change="addImages">
              <input ref="videoInput" class="visually-hidden" type="file" accept="video/*" @change="addVideo">
              <input ref="documentInput" class="visually-hidden" type="file" accept="application/pdf,.pdf" @change="addDocument">
              <div v-if="!activeLocked && (activeTakesImages || activeVideoRule)" class="post-images__adds">
                <button v-if="activeTakesImages && (!activeVideo || activeMixed) && !activeDocument" type="button" class="post-images__add" :disabled="busy === 'upload'" @click="fileInput?.click()">
                  <UiIcon name="Plus" :size="15" /> {{ busy === "upload" ? "Adding…" : activeImages.length ? "Add image" : "Add your own images" }}
                </button>
                <button v-if="activeTakesSlides" type="button" class="post-images__add" :disabled="busy === 'upload'" @click="slidesOpen = true">
                  <UiIcon name="Images" :size="15" /> {{ textCarousel?.slides.length ? "Edit slides" : "Make text slides" }}
                </button>
                <button v-if="activeVideoRule" type="button" class="post-images__add" :title="(activeMixed && activeVideo ? mixedMediaRule(active.platform, capabilities)?.guidance : activeVideoRule.guidance) ?? undefined" :disabled="busy === 'upload'" @click="videoInput?.click()">
                  <UiIcon name="Plus" :size="15" /> {{ converting !== null ? `Converting… ${Math.round(converting * 100)}%` : busy === "upload" ? "Adding…" : activeVideoLabel }}
                </button>
                <button v-if="activeDocRule" type="button" class="post-images__add" :title="activeDocRule.guidance ?? undefined" :disabled="busy === 'upload'" @click="documentInput?.click()">
                  <UiIcon name="FileText" :size="15" /> {{ activeDocument ? "Replace PDF" : "Add a PDF" }}
                </button>
                <button type="button" class="post-images__add" title="You can also drop files here, or paste a screenshot." :disabled="busy === 'upload'" @click="filesPickerOpen = true">
                  <UiIcon name="Folder" :size="15" /> From Files
                </button>
              </div>
              <ul v-if="activeChecks.some((check) => check.field === 'images')" class="post-checks">
                <li v-for="check in activeChecks.filter((item) => item.field === 'images')" :key="check.message">
                  <span class="post-checks__icon" aria-hidden="true">!</span>
                  <span>{{ check.message }}</span>
                  <button v-if="check.fix === 'convert_video' && !activeLocked" type="button" :disabled="busy !== null" @click="convertAttachedVideo">
                    {{ converting !== null ? `Converting… ${Math.round(converting * 100)}%` : "Convert to MP4" }}
                  </button>
                </li>
              </ul>
              <div v-if="active.platform === 'youtube' && !activeLocked && (active.publicationStatus !== 'published' || againVersion?.id === active.id)" class="post-visibility">
                <span class="post-visibility__label">Who can see it</span>
                <div class="post-visibility__options" role="radiogroup" aria-label="YouTube visibility">
                  <button
                    v-for="option in YOUTUBE_PRIVACY_OPTIONS"
                    :key="option.id"
                    type="button"
                    role="radio"
                    :aria-checked="youtubePrivacyFor(active) === option.id"
                    :class="{ 'is-on': youtubePrivacyFor(active) === option.id }"
                    :disabled="busy !== null"
                    @click="youtubePrivacy = { ...youtubePrivacy, [active.id]: option.id }"
                  >{{ option.label }}</button>
                </div>
              </div>
              <SocialTikTokSettings
                v-if="active.platform === 'tiktok' && activeVideo && !activeLocked && (active.publicationStatus !== 'published' || againVersion?.id === active.id)"
                :key="active.id"
                :account-id="activeAccountRow?.id || null"
                :video="activeVideo"
                :choices="tiktokChoicesFor(active)"
                @update:choices="tiktokChoices = { ...tiktokChoices, [active.id]: $event }"
                @state="tiktokReady = { ...tiktokReady, [active.id]: { durationSeconds: $event.durationSeconds, problem: $event.problem } }"
              />
            </div>
          </div>

          <aside class="post-preview">
            <SocialPostPreview
              :platform="active.platform"
              :text="activePosted"
              :media="active.assetManifest"
              :name="activeAccountRow?.displayName || activeAccountLabel || networkLabel(active.platform)"
              :handle="activeAccountRow?.handle"
              :avatar-url="activeAccountRow?.avatarUrl"
              :title="active.title"
              :thread="activeThread"
              :first-comment="activeFirstComment"
            />
          </aside>
        </section>

        <div v-if="activeHistory.length > 1 && !againVersion" class="post-history">
          <button type="button" class="post-history__toggle" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen">
            <strong>Posted {{ activeHistory.length }} times</strong>
            <template v-if="activeHistory[0]?.publishedAt"> · last {{ formatWhen(activeHistory[0].publishedAt) }}</template>
          </button>
          <ul v-if="historyOpen" class="post-history__list">
            <li v-for="entry in activeHistory" :key="entry.publicationId">
              <span>{{ formatWhen(entry.publishedAt) || "Posted" }}</span>
              <a v-if="entry.platformPostUrl" :href="entry.platformPostUrl" target="_blank" rel="noopener">View</a>
            </li>
          </ul>
        </div>

        <ul v-if="showStatus" class="post-status" aria-label="Where it went">
          <li v-for="{ version, line } in statusRows" :key="version.id" :class="{ 'is-active': active?.id === version.id }">
            <button type="button" class="post-status__who" @click="flushText(active?.id || ''); activeId = version.id">
              <SocialMarks
                :platforms="[version.platform]"
                :states="tabStates[version.id] ? { [version.platform]: tabStates[version.id]! } : undefined"
              />
              <span class="post-status__name">{{ networkLabel(version.platform) }}</span>
            </button>
            <span class="post-status__text" :class="`post-status__text--${line.tone}`" :role="line.tone === 'bad' ? 'alert' : undefined">{{ line.text }}</span>
            <Button
              v-if="line.link"
              :href="line.link.href"
              target="_blank"
              rel="noopener"
              color="outline"
              shape="pill"
              size="compact"
            >{{ line.link.label }}</Button>
            <Button
              v-else-if="line.result"
              :color="line.result.action === 'mark_posted' ? 'outline' : 'primary'"
              shape="pill"
              size="compact"
              :disabled="busy !== null"
              @click="runResult(version, line.result)"
            >{{ line.result.actionLabel }}</Button>
            <span v-if="line.failed" class="post-status__more">
              <button
                type="button"
                class="post-status__more-btn"
                :aria-label="`More for ${networkLabel(version.platform)}`"
                :aria-expanded="statusMenu === version.id"
                @click="statusMenu = statusMenu === version.id ? null : version.id"
              ><UiIcon name="Ellipsis" :size="16" /></button>
              <span v-if="statusMenu === version.id" class="post-status__menu" role="menu">
                <button type="button" role="menuitem" :disabled="busy !== null" @click="dismissFailure(version)">Dismiss</button>
                <button
                  v-if="canRemove(version)"
                  type="button"
                  role="menuitem"
                  class="is-danger"
                  :disabled="busy !== null"
                  @click="statusMenu = null; confirmRemove = version"
                >Remove {{ networkLabel(version.platform) }} from this post</button>
              </span>
            </span>
          </li>
        </ul>

        <footer v-if="showBar" class="post-bar" :class="{ 'post-bar--again': againVersion }">
          <Button v-if="againVersion" color="ghost" shape="soft" size="compact" :disabled="busy !== null" @click="againId = null">Cancel</Button>
          <div v-if="showWhen" class="post-bar__when">
            <label class="visually-hidden" for="post-date">Day</label>
            <input id="post-date" v-model="when.date" type="date">
            <label class="visually-hidden" for="post-time">Time</label>
            <input id="post-time" v-model="when.time" type="time">
            <span class="post-bar__zone" :title="timezone">{{ timezoneLabel }}</span>
          </div>
          <div class="post-bar__actions">
            <span v-if="scheduledVersions.length && !pending.length && scheduleInPast" class="post-bar__hint post-bar__hint--skip">That time has passed.</span>
            <span v-else-if="blockers.length && ready.length" class="post-bar__hint post-bar__hint--skip">Skipping {{ skippedLabel }}.</span>
            <Button
              v-if="canPostAgain"
              color="outline"
              shape="pill"
              size="compact"
              :disabled="busy !== null"
              @click="startPostAgain"
            >Post again</Button>
            <template v-if="scheduledVersions.length && !pending.length">
              <Button class="post-header__quiet" color="ghost" shape="soft" size="compact" :disabled="busy !== null" @click="confirmCancel = true">Cancel schedule</Button>
              <Button color="primary" shape="pill" size="compact" :disabled="busy !== null || !scheduledIso || scheduleInPast" @click="moveSchedule">
                {{ busy === "move" ? "Moving…" : scheduledIso ? `Move to ${formatShortWhen(scheduledIso)}` : "Move" }}
              </Button>
            </template>
            <Button
              v-else-if="pending.length && schedulingLater"
              color="primary"
              shape="pill"
              size="compact"
              :disabled="busy !== null"
              @click="schedule"
            >{{ busy === "schedule" ? "Scheduling…" : scheduleLabel }}</Button>
            <Button v-else-if="pending.length" color="primary" shape="pill" size="compact" :disabled="busy !== null || !ready.length" @click="postNow()">
              {{ busy === "post" ? "Posting…" : postNowLabel }}
            </Button>
          </div>
          <p v-if="againVersion?.platform === 'x'" class="post-bar__note">X may refuse text it's already seen. Change a word if it does.</p>
          <p v-if="tiktokPosting && !(scheduledVersions.length && !pending.length)" class="post-bar__consent">
            By posting, you agree to TikTok's
            <template v-if="tiktokBrandedPolicy"><a :href="TIKTOK_BRANDED_POLICY_URL" target="_blank" rel="noopener">Branded Content Policy</a> and </template>
            <a :href="TIKTOK_MUSIC_TERMS_URL" target="_blank" rel="noopener">Music Usage Confirmation</a>.
          </p>
        </footer>
        <p v-if="scheduledVersions.length" class="post-note">Editing a scheduled post moves it back to Drafts.</p>
      </template>
    </div>

    <SocialAccountsSheet
      :open="accountsOpen"
      :accounts="accounts"
      :posts="detail ? [detail] : []"
      :site-id="siteId"
      :hosted-platforms="hostedPlatforms"
      :x-allowance="data.status.value?.managedXAllowance"
      :return-path="route.fullPath"
      @close="accountsOpen = false"
      @changed="data.loadAccounts"
    />
    <ConfirmationDialog
      :open="confirmDelete"
      title="Delete this post?"
      message="It's removed from ME3. Anything already posted stays on each platform."
      confirm-label="Delete"
      :busy="busy === 'delete'"
      danger
      @cancel="confirmDelete = false"
      @confirm="deletePost"
    />
    <ConfirmationDialog
      :open="confirmCancel"
      title="Cancel the schedule?"
      message="Nothing is posted. The post stays here so you can schedule it again."
      confirm-label="Cancel schedule"
      cancel-label="Keep it"
      :busy="busy === 'cancel'"
      @cancel="confirmCancel = false"
      @confirm="cancelSchedule"
    />
    <ConfirmationDialog
      :open="confirmRemove !== null"
      :title="`Remove ${confirmRemove ? networkLabel(confirmRemove.platform) : ''} from this post?`"
      message="Its text and media for that platform are removed. The other platforms stay."
      confirm-label="Remove"
      :busy="busy === 'remove'"
      danger
      @cancel="confirmRemove = null"
      @confirm="removePlatform"
    />
    <SocialVideoEditor
      :open="editingVideo !== null"
      :video="editingVideo"
      :cover-frame="active ? takesCoverFrame(active.platform) : false"
      :busy="busy === 'upload'"
      :progress="trimProgress"
      @close="editingVideo = null"
      @save="saveVideoEdit"
    />
    <SocialAltTextDialog
      :open="altAsset !== null"
      :image="altAsset"
      :draft="(image: string) => social.draftAltText(image, activeText)"
      @close="altIndex = null"
      @save="saveAltText"
    />
    <SocialImageCropper
      :open="cropAsset !== null"
      :src="cropAsset?.url || null"
      :filename="cropAsset?.filename"
      :mime-type="cropAsset?.mimeType"
      :platform="active?.platform || ''"
      :busy="busy === 'upload'"
      @close="cropIndex = null"
      @save="saveCrop"
    />
    <SocialTextCarouselEditor
      v-if="active && siteId"
      :open="slidesOpen"
      :site-id="siteId"
      :site-username="siteUsername"
      :post-id="postId"
      :handle="slidesHandle"
      :caption="activeText"
      @close="slidesOpen = false"
      @added="addSlideImages"
    />
    <FilesMediaPicker
      :open="filesPickerOpen"
      :kinds="pickerKinds"
      :title="pickerTitle"
      @close="filesPickerOpen = false"
      @select="addFromFiles"
    />
  </main>
</template>

<style scoped>
.post-page { min-height: calc(100dvh - var(--app-topbar-height)); background: var(--ui-bg); color: var(--ui-text); }
.post-column { box-sizing: border-box; width: min(100%, 880px); margin: 0 auto; padding: 16px 16px 96px; }
.post-tabs__add { display: inline-flex; align-items: center; gap: 4px; padding: 8px 10px; border: 0; background: none; color: var(--ui-text-muted); font: inherit; font-size: 13px; cursor: pointer; }
.post-tabs__add:hover { color: var(--ui-text); }
.post-video { display: grid; gap: 10px; }
.post-video__label { font-size: 13px; font-weight: 600; color: var(--ui-text-muted); }
.post-video__title { padding: 10px 12px; }
.post-video__file { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; color: var(--ui-text); }
.post-video__file span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.post-menu { position: relative; }
.post-menu summary { display: inline-grid; width: 44px; height: 44px; place-items: center; border-radius: 999px; color: var(--ui-text-muted); cursor: pointer; list-style: none; }
.post-menu summary::-webkit-details-marker { display: none; }
.post-menu summary:hover { background: var(--ui-surface-muted, var(--ui-surface)); color: var(--ui-text); }
.post-menu summary:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
.post-menu__popover { position: absolute; top: calc(100% + 4px); right: 0; z-index: 80; display: grid; min-width: 168px; gap: 2px; padding: 6px; border: 1px solid var(--ui-border); border-radius: var(--ui-radius-md, 12px); background: var(--ui-surface); box-shadow: var(--ui-shadow-md); }
.post-menu__popover button { display: flex; min-height: 44px; align-items: center; gap: 8px; padding: 0 10px; border: 0; border-radius: var(--ui-radius-sm, 8px); background: transparent; color: var(--ui-text); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.post-menu__popover button:hover:not(:disabled) { background: var(--ui-surface-muted, var(--ui-bg)); }
.post-menu__popover button:disabled { opacity: 0.5; cursor: not-allowed; }
.post-menu__popover button.is-danger { color: var(--ui-danger); }
.post-header__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
:deep(.post-header__quiet) { color: var(--ui-text-muted); font-weight: 500; }


.post-tabs { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 18px; border-bottom: 1px solid var(--ui-border); }
.post-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: -1px;
  padding: 8px 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ui-text-muted);
  min-height: 44px;
  font: 13.5px var(--font-sans);
  cursor: pointer;
}
.post-tabs button[aria-selected="true"] { border-color: var(--ui-text); color: var(--ui-text); font-weight: 600; }
.post-tabs button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.post-tabs button.has-problem span:nth-child(2)::after { content: " •"; color: var(--ui-danger); }
.post-tabs__count { color: var(--ui-text-faint, var(--ui-text-muted)); font-size: 12px; font-variant-numeric: tabular-nums; }

.post-editor { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 18px; margin-top: 14px; }
.post-editor__main { position: relative; display: grid; align-content: start; gap: 10px; min-width: 0; }
.post-editor__main.is-dropping { outline: 2px dashed var(--ui-accent, var(--ui-primary)); outline-offset: 6px; border-radius: var(--ui-radius-md); }
.post-drop {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: grid;
  place-items: center;
  margin: 0;
  border-radius: var(--ui-radius-md);
  background: color-mix(in oklab, var(--ui-surface), transparent 12%);
  color: var(--ui-text);
  font-weight: 600;
  pointer-events: none;
}
.post-field, .post-bar__when input {
  box-sizing: border-box;
  border: 1px solid var(--ui-border-strong);
  border-radius: var(--ui-radius-md);
  background: var(--ui-surface);
  color: var(--ui-text);
  font: 14px/1.5 var(--font-sans);
}
.post-field { width: 100%; padding: 10px 12px; resize: vertical; }
.post-field-wrap { position: relative; display: grid; }
.post-field-wrap textarea { position: relative; background: transparent; }
.post-field__mirror {
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: transparent;
  overflow-wrap: break-word;
  white-space: pre-wrap;
  pointer-events: none;
}
.post-fold { position: relative; }
.post-fold::before { position: absolute; top: -1px; bottom: -3px; left: -1px; width: 2px; border-radius: 1px; background: var(--ui-accent, var(--ui-primary)); content: ""; }
.post-fold__rest { border-radius: 2px; background: var(--ui-surface-muted); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.post-field--problem { border-color: var(--ui-danger); }
.post-field-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; color: var(--ui-text-muted); font-size: 12px; }
.post-field-foot__links { display: inline-flex; gap: 12px; }
.post-field-foot__links button, .post-checks button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ui-text-muted);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.post-comment { display: grid; gap: 6px; }
.post-tags { display: grid; gap: 8px; }
.post-tags > .post-comment__link { justify-self: start; text-align: left; }
.post-tags__panel { display: grid; gap: 8px; padding: 10px 12px; border-radius: var(--ui-radius-md); background: var(--ui-surface-muted); }
.post-tags__hint { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
.post-tags__row { display: grid; grid-template-columns: minmax(80px, 140px) minmax(0, 1fr); align-items: center; gap: 8px; font-size: 13px; }
.post-tags__row span { overflow: hidden; color: var(--ui-text-muted); text-overflow: ellipsis; white-space: nowrap; }
.post-tags__row input { padding: 6px 10px; font-size: 13.5px; }
.post-comment__field { font-size: 13.5px; }
.post-comment__adds { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.post-comment__link { justify-self: start; padding: 0; border: 0; background: none; color: var(--ui-text-muted); font: 500 12.5px var(--font-sans); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.post-comment__link:hover { color: var(--ui-text); }
.post-thread-note { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; }
.post-thread-note code { padding: 0 3px; border-radius: 3px; background: var(--ui-surface-muted); font-size: 12px; }
.post-thread-note button { margin-left: 6px; padding: 0; border: 0; background: none; color: var(--ui-text-muted); font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.post-checks { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 12.5px; }
.post-checks li { display: flex; align-items: center; gap: 8px; }
.post-checks__icon { display: inline-grid; flex: none; place-items: center; width: 15px; height: 15px; border-radius: 50%; background: var(--ui-danger); color: #fff; font-size: 10px; font-weight: 700; }

.post-images { display: grid; gap: 8px; }
.post-images__adds { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; }
.post-images__hint { color: var(--ui-text-muted); font-size: 12px; }
.post-images__add {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 5px;
  padding: 6px 10px;
  border: 1.5px dashed var(--ui-border-strong);
  border-radius: var(--ui-radius-md);
  background: transparent;
  color: var(--ui-text-muted);
  font: 500 13px var(--font-sans);
  cursor: pointer;
}

.post-preview { position: sticky; top: calc(var(--app-topbar-height, 0px) + 12px); align-self: start; min-width: 0; }

.post-status { list-style: none; margin: 18px 0 0; padding: 0; border: 1px solid var(--ui-border); border-radius: 12px; }
.post-status li { display: flex; align-items: center; gap: 10px; padding: 8px 10px; }
.post-status li + li { border-top: 1px solid var(--ui-border); }
.post-status li.is-active { background: var(--ui-surface-muted, rgba(255, 255, 255, 0.04)); }
.post-status li:first-child { border-radius: 11px 11px 0 0; }
.post-status li:last-child { border-radius: 0 0 11px 11px; }
.post-status__who { display: flex; align-items: center; gap: 8px; flex: none; width: 118px; padding: 0; border: 0; background: none; color: var(--ui-text); font: inherit; font-size: 13px; font-weight: 600; text-align: left; cursor: pointer; }
.post-status__text { flex: 1 1 auto; min-width: 0; color: var(--ui-text-muted); font-size: 12.5px; line-height: 1.4; }
.post-status__text--bad { color: var(--ui-danger); }
.post-status__more { position: relative; flex: none; }
.post-status__more-btn { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ui-text-muted); cursor: pointer; }
.post-status__more-btn:hover { background: var(--ui-surface-muted, rgba(255, 255, 255, 0.06)); color: var(--ui-text); }
.post-status__menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 5; display: grid; min-width: 220px; padding: 4px; border: 1px solid var(--ui-border); border-radius: 10px; background: var(--ui-surface, #16191d); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35); }
.post-status__menu button { white-space: nowrap; padding: 8px 10px; border: 0; border-radius: 6px; background: none; color: var(--ui-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.post-status__menu button:hover { background: var(--ui-surface-muted, rgba(255, 255, 255, 0.06)); }
.post-status__menu .is-danger { color: var(--ui-danger); }
@media (max-width: 640px) {
  .post-status li { flex-wrap: wrap; }
  .post-status__text { flex-basis: calc(100% - 128px); }
}
.post-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 10px; margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--ui-border); }
.post-bar__when { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.post-bar__when input { padding: 6px 10px; font-size: 13px; }
.post-bar__hint { color: var(--ui-danger); font-size: 12.5px; }
.post-bar__zone { color: var(--ui-text-muted); font-size: 12.5px; }
.post-bar__hint--skip { color: var(--ui-text-muted); }
.post-field-foot__links .post-remove { color: var(--ui-danger); }
.post-bar__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-left: auto; }
.post-bar__status { color: var(--ui-text-muted); font-size: 12.5px; }
.post-bar__status--failed { color: var(--ui-danger); }
.post-note { margin: 8px 0 0; color: var(--ui-text-muted); font-size: 12.5px; }
.post-visibility { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 12px; }
.post-visibility__label { font-size: 13px; font-weight: 600; }
.post-visibility__options { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--ui-surface-muted); }
.post-visibility__options button {
  padding: 4px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  font: 500 13px var(--font-sans);
  cursor: pointer;
}
.post-visibility__options button.is-on { background: var(--ui-primary); color: var(--ui-primary-contrast); }
.post-visibility__options button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 1px; }
.post-visibility__options button:disabled { cursor: default; opacity: 0.6; }
.post-state { display: grid; justify-items: start; gap: 8px; margin-top: 40px; }
.post-state h1 { margin: 0; font-size: 20px; font-weight: 650; }
.post-state a { color: var(--ui-text-muted); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 720px) {
  .post-editor { grid-template-columns: minmax(0, 1fr); }
  .post-preview { display: none; }
  .post-bar__actions { width: 100%; justify-content: flex-end; }
}
/* Post again: Cancel left, day and time in the middle, the button right. */
.post-bar--again .post-bar__actions { margin-left: 0; }
.post-bar__note { flex-basis: 100%; margin: 0; color: var(--ui-text-muted); font-size: 12px; }
.post-history { margin-top: 14px; font-size: 13px; color: var(--ui-text-muted); }
.post-history__toggle { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.post-history__toggle strong { color: var(--ui-text); font-weight: 600; }
.post-history__toggle:hover strong { text-decoration: underline; }
.post-history__list { display: grid; margin: 8px 0 0; padding: 0; list-style: none; }
.post-history__list li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-variant-numeric: tabular-nums; }
.post-history__list a { color: var(--ui-accent); font-weight: 600; text-decoration: none; }
.post-bar__consent { flex-basis: 100%; margin: 0; color: var(--ui-text-muted); font-size: 12px; text-align: right; }
.post-bar__consent a { color: inherit; text-decoration: underline; }
</style>
