<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { API_BASE } from "../../api";
import Button from "../Button.vue";
import TiptapEditor from "../TiptapEditor.vue";
import {
  docHtmlToDocx,
  docHtmlToMarkdown,
  markdownDocName,
  markdownToDocHtml,
  printDoc,
} from "../../utils/markdownDoc";

type DocFile = { id: string; filename: string; etag: string | null };

const props = defineProps<{
  file: DocFile;
  /** The whole Markdown file as it is stored. */
  text: string;
}>();

const emit = defineEmits<{
  saved: [file: DocFile];
  close: [];
  /** The owner wants the Markdown itself; it has been saved first. */
  editAsText: [markdown: string, etag: string | null];
}>();

const AUTOSAVE_DELAY_MS = 1500;

const html = ref(markdownToDocHtml(props.text));
// What the file holds as the editor would write it; a save happens only when this changes.
let savedMarkdown = docHtmlToMarkdown(html.value);
let etag = props.file.etag;
// One id for this sitting, so its autosaves are kept as one version instead of hundreds.
const session = crypto.randomUUID();

const status = ref<"" | "waiting" | "saving" | "saved">("");
const error = ref("");
const exporting = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<void> = Promise.resolve();
// A save the server refused (the file changed elsewhere) stops autosave rather than overwrite.
let stopped = false;

const currentMarkdown = () => docHtmlToMarkdown(html.value);

function handleUpdate(value: string) {
  html.value = value;
  if (stopped || currentMarkdown() === savedMarkdown) return;
  status.value = "waiting";
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
}

function request(markdown: string, keepalive = false) {
  return fetch(`${API_BASE}/files/${encodeURIComponent(props.file.id)}/content`, {
    method: "PUT",
    credentials: "include",
    keepalive,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-ME3-Edit-Session": session,
      ...(etag ? { "If-Match": etag } : {}),
    },
    body: markdown,
  });
}

/** Saves anything not yet saved, after any save already on its way. */
function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = queue.then(async () => {
    const markdown = currentMarkdown();
    if (stopped || markdown === savedMarkdown) return;
    status.value = "saving";
    try {
      const response = await request(markdown);
      const body = (await response.json().catch(() => null)) as
        | { file?: DocFile; error?: string }
        | null;
      if (!response.ok || !body?.file) {
        if (response.status === 409) stopped = true;
        throw new Error(body?.error || "The doc could not be saved.");
      }
      savedMarkdown = markdown;
      etag = body.file.etag;
      error.value = "";
      status.value = currentMarkdown() === savedMarkdown ? "saved" : "waiting";
      emit("saved", body.file);
    } catch (cause) {
      status.value = "";
      error.value = cause instanceof Error && cause.message ? cause.message : "The doc could not be saved.";
    }
  });
  return queue;
}

async function done() {
  await flush();
  emit("close");
}

async function editAsText() {
  await flush();
  emit("editAsText", currentMarkdown(), etag);
}

async function exportWord() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const blob = await docHtmlToDocx(html.value);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${markdownDocName(props.file.filename) || "Doc"}.docx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  } catch {
    error.value = "The Word document could not be made.";
  } finally {
    exporting.value = false;
  }
}

function print() {
  printDoc(html.value, markdownDocName(props.file.filename));
}

function handleKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void flush();
  }
}

/** Leaving the page or the editor with a save still waiting: send it on its way. */
function saveOnLeave() {
  if (timer) clearTimeout(timer);
  timer = null;
  const markdown = currentMarkdown();
  if (stopped || markdown === savedMarkdown) return;
  savedMarkdown = markdown;
  void request(markdown, true).catch(() => undefined);
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("pagehide", saveOnLeave);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("pagehide", saveOnLeave);
  saveOnLeave();
});

defineExpose({ flush });
</script>

<template>
  <div class="doc-editor">
    <div class="doc-editor__bar">
      <span class="doc-editor__status" aria-live="polite">
        {{ status === "saving" ? "Saving" : status === "saved" ? "Saved" : status === "waiting" ? "Unsaved changes" : "" }}
      </span>
      <Button color="ghost" shape="soft" size="compact" type="button" data-action="as-text" @click="editAsText">
        Edit as text
      </Button>
      <Button
        color="ghost"
        shape="soft"
        size="compact"
        type="button"
        data-action="word"
        :disabled="exporting"
        @click="exportWord"
      >
        Download as Word
      </Button>
      <Button color="ghost" shape="soft" size="compact" type="button" data-action="print" @click="print">
        Print or save as PDF
      </Button>
      <Button color="primary" shape="soft" size="compact" type="button" data-action="done" @click="done">
        Done
      </Button>
    </div>
    <p v-if="error" class="doc-editor__error" role="alert">{{ error }}</p>
    <div class="doc-editor__page">
      <TiptapEditor
        :model-value="html"
        variant="workspace"
        text-only
        :aria-label="`Contents of ${file.filename}`"
        placeholder="Start writing..."
        @update:model-value="handleUpdate"
      />
    </div>
  </div>
</template>

<style scoped>
.doc-editor {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.doc-editor__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.doc-editor__status {
  margin-right: auto;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 0.85rem;
}

.doc-editor__error {
  margin: 0;
  padding: 8px 16px;
  color: var(--me3-danger, #b42318);
  font-size: 0.9rem;
}

.doc-editor__page {
  flex: 1;
  min-height: 0;
  overflow: auto;
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 0 16px 16px;
  box-sizing: border-box;
}

/* The shared editor stretches its toolbar across the window; here it stays on the page. */
.doc-editor__page :deep(.tiptap-editor--workspace .editor-toolbar) {
  position: sticky;
  top: 0;
  z-index: 2;
  width: auto;
  margin-left: 0;
  margin-right: 0;
}
</style>
