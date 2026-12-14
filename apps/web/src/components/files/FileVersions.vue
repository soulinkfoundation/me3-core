<script setup lang="ts">
import { ref, watch } from "vue";
import { API_BASE, api } from "../../api";
import UiIcon from "../UiIcon.vue";
import { useAppToast } from "../../composables/useAppToast";

type Version = { id: string; fileId: string; size: number; mimeType: string; savedAt: string };

const props = defineProps<{
  fileId: string;
  /** Changes whenever the file's contents change (its etag), so the list reloads. */
  revision: string | null;
}>();

const emit = defineEmits<{ restored: [file: unknown] }>();

const { toastSuccess, toastFromUnknown } = useAppToast();
const versions = ref<Version[]>([]);
const busyId = ref<string | null>(null);

watch(
  () => [props.fileId, props.revision],
  () => void load(),
  { immediate: true },
);

async function load() {
  const fileId = props.fileId;
  try {
    const response = await api.get<{ versions: Version[] }>(`/files/${encodeURIComponent(fileId)}/versions`);
    if (fileId === props.fileId) versions.value = response.versions || [];
  } catch {
    // History is extra: a file still opens without it.
    if (fileId === props.fileId) versions.value = [];
  }
}

function versionPath(version: Version): string {
  return `/files/${encodeURIComponent(props.fileId)}/versions/${encodeURIComponent(version.id)}`;
}

async function restore(version: Version) {
  if (busyId.value) return;
  busyId.value = version.id;
  try {
    const response = await api.post<{ file: unknown }>(`${versionPath(version)}/restore`);
    emit("restored", response.file);
    toastSuccess("Version restored. The one it replaced is kept in the list.");
    await load();
  } catch (cause) {
    toastFromUnknown(cause, "That version could not be restored.");
  } finally {
    busyId.value = null;
  }
}

async function remove(version: Version) {
  if (busyId.value) return;
  if (!window.confirm(`Delete the version from ${savedLabel(version)} for good? This cannot be undone.`)) return;
  busyId.value = version.id;
  try {
    await api.delete(versionPath(version));
    versions.value = versions.value.filter((item) => item.id !== version.id);
  } catch (cause) {
    toastFromUnknown(cause, "That version could not be deleted.");
  } finally {
    busyId.value = null;
  }
}

function savedLabel(version: Version): string {
  // The server stores UTC as "YYYY-MM-DD HH:MM:SS".
  const value = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(version.savedAt)
    ? `${version.savedAt.replace(" ", "T")}Z`
    : version.savedAt;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "an earlier save";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 104857.6) / 10} MB`;
  return `${Math.round(bytes / 107374182.4) / 10} GB`;
}
</script>

<template>
  <section v-if="versions.length > 0" class="fv" aria-label="Earlier versions">
    <h3 class="fv__title">
      Earlier versions
      <span>They count toward your storage.</span>
    </h3>
    <ul class="fv__list">
      <li v-for="version in versions" :key="version.id" class="fv__row">
        <div class="fv__when">
          <strong>{{ savedLabel(version) }}</strong>
          <span>{{ sizeLabel(version.size) }}</span>
        </div>
        <button
          type="button"
          class="fv__restore"
          data-action="restore"
          :disabled="busyId !== null"
          @click="restore(version)"
        >
          {{ busyId === version.id ? "Working" : "Restore" }}
        </button>
        <a
          class="fv__icon"
          :href="`${API_BASE}${versionPath(version)}/content?download=1`"
          aria-label="Download this version"
          title="Download this version"
        >
          <UiIcon name="Download" :size="15" aria-hidden="true" />
        </a>
        <button
          type="button"
          class="fv__icon fv__icon--danger"
          data-action="delete"
          aria-label="Delete this version"
          title="Delete this version"
          :disabled="busyId !== null"
          @click="remove(version)"
        >
          <UiIcon name="Trash2" :size="15" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.fv {
  padding: 2px 12px 14px;
}

.fv__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 4px;
  color: var(--ui-text, var(--color-text));
  font-size: 12px;
  font-weight: 600;
}

.fv__title span {
  color: var(--ui-text-muted, var(--color-text-muted));
  font-weight: 400;
}

.fv__list {
  max-height: 260px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.fv__row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 0;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.fv__when {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
  font-size: 13px;
}

.fv__when strong {
  font-weight: 500;
}

.fv__when span {
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
}

.fv__restore,
.fv__icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  height: 30px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text, var(--color-text));
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.fv__restore {
  padding: 0 10px;
}

.fv__icon {
  width: 30px;
}

.fv__restore:hover,
.fv__restore:focus-visible,
.fv__icon:hover,
.fv__icon:focus-visible {
  border-color: var(--ui-accent, var(--color-accent));
  color: var(--ui-accent, var(--color-accent));
}

.fv__icon--danger:hover,
.fv__icon--danger:focus-visible {
  border-color: #dc2626;
  color: #dc2626;
}

.fv__restore:disabled,
.fv__icon:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
