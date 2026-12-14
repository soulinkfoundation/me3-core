<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { API_BASE } from "../../api";
import Button from "../Button.vue";
import PageLoading from "../PageLoading.vue";
import { useTheme } from "../../composables/useTheme";
import { openSheetEngine, type SheetEngine } from "../../utils/sheetEngine";
import { XLSX_MIME_TYPE, sheetBookToXlsx, xlsxToSheetBook } from "../../utils/sheetWorkbook";

type SheetFile = { id: string; filename: string; etag: string | null };

const props = defineProps<{ file: SheetFile }>();

const emit = defineEmits<{
  saved: [file: SheetFile];
  close: [];
}>();

const { isDark } = useTheme();
const container = ref<HTMLElement | null>(null);
const loading = ref(true);
const saving = ref(false);
const dirty = ref(false);
const saved = ref(false);
const error = ref("");
let engine: SheetEngine | null = null;
let etag = props.file.etag;
let gone = false;

const contentUrl = () => `${API_BASE}/files/${encodeURIComponent(props.file.id)}`;

async function load() {
  try {
    const response = await fetch(`${contentUrl()}/content`, { credentials: "include" });
    if (!response.ok) throw new Error("The file could not be loaded.");
    const book = await xlsxToSheetBook(await response.arrayBuffer(), props.file.filename);
    if (gone || !container.value) return;
    engine = await openSheetEngine(container.value, book, { dark: isDark.value });
    if (gone) return engine.dispose();
    engine.onChange(() => {
      dirty.value = true;
      saved.value = false;
    });
  } catch (cause) {
    error.value = cause instanceof Error && cause.message ? cause.message : "The sheet could not be opened.";
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!engine || saving.value || !dirty.value) return;
  saving.value = true;
  error.value = "";
  try {
    const body = await sheetBookToXlsx(engine.snapshot());
    // Edits made while the file was being written still need saving afterwards.
    dirty.value = false;
    const response = await fetch(`${contentUrl()}/sheet`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": XLSX_MIME_TYPE, ...(etag ? { "If-Match": etag } : {}) },
      body,
    });
    const result = (await response.json().catch(() => null)) as { file?: SheetFile; error?: string } | null;
    if (!response.ok || !result?.file) throw new Error(result?.error || "The sheet could not be saved.");
    etag = result.file.etag;
    saved.value = !dirty.value;
    emit("saved", result.file);
  } catch (cause) {
    dirty.value = true;
    error.value = cause instanceof Error && cause.message ? cause.message : "The sheet could not be saved.";
  } finally {
    saving.value = false;
  }
}

function done() {
  if (dirty.value && !window.confirm("Close without saving your changes to this sheet?")) return;
  emit("close");
}

function handleKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void save();
  }
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) event.preventDefault();
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("beforeunload", handleBeforeUnload);
  void load();
});

onBeforeUnmount(() => {
  gone = true;
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  engine?.dispose();
  engine = null;
});

defineExpose({ hasUnsavedChanges: () => dirty.value });
</script>

<template>
  <div class="sheet-editor">
    <div class="sheet-editor__bar">
      <span class="sheet-editor__status" aria-live="polite">
        {{ saving ? "Saving" : saved ? "Saved" : dirty ? "Unsaved changes" : "" }}
      </span>
      <span class="sheet-editor__note">
        Charts, pictures and comments in a workbook are not kept when you save here. The file as it was stays
        in its earlier versions.
      </span>
      <Button
        color="primary"
        shape="soft"
        size="compact"
        type="button"
        data-action="save"
        :disabled="saving || !dirty"
        @click="save"
      >
        {{ saving ? "Saving" : "Save" }}
      </Button>
      <Button color="ghost" shape="soft" size="compact" type="button" data-action="done" @click="done">
        Done
      </Button>
    </div>
    <p v-if="error" class="sheet-editor__error" role="alert">{{ error }}</p>
    <div v-if="loading" class="sheet-editor__loading">
      <PageLoading label="Opening sheet..." />
    </div>
    <div ref="container" class="sheet-editor__grid" />
  </div>
</template>

<style scoped>
.sheet-editor {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.sheet-editor__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.sheet-editor__status {
  flex-shrink: 0;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 0.85rem;
}

.sheet-editor__note {
  flex: 1;
  min-width: 0;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
  line-height: 1.4;
}

.sheet-editor__error {
  margin: 0;
  padding: 8px 16px;
  color: #dc2626;
  font-size: 13px;
}

/* The grid keeps its size while the sheet loads, so the engine measures the real space. */
.sheet-editor__loading {
  position: absolute;
  inset: 48px 0 0;
  z-index: 1;
  display: grid;
  place-items: center;
  background: var(--ui-surface, var(--color-bg));
}

.sheet-editor__grid {
  flex: 1;
  min-height: 0;
}

@media (max-width: 720px) {
  .sheet-editor__note {
    display: none;
  }
}
</style>
