<script setup lang="ts">
import { computed, ref } from "vue";
import AppDialog from "../AppDialog.vue";
import Button from "../Button.vue";
import {
  planFolderImport,
  runFolderImport,
  type FolderImportPlan,
  type FolderImportProgress,
  type FolderImportResult,
  type ImportFile,
} from "../../utils/notesFolderImport";

const emit = defineEmits<{ imported: [] }>();

const input = ref<HTMLInputElement | null>(null);
const open = ref(false);
const plan = ref<FolderImportPlan<ImportFile & File> | null>(null);
const progress = ref<FolderImportProgress | null>(null);
const result = ref<FolderImportResult | null>(null);
const error = ref("");
let controller: AbortController | null = null;

const running = computed(() => Boolean(progress.value) && !result.value && !error.value);
const fileCount = computed(() => plan.value?.files.length ?? 0);
const noteCount = computed(() => plan.value?.notes.length ?? 0);

function pick() {
  if (!input.value) return;
  input.value.value = "";
  input.value.click();
}

function picked(event: Event) {
  const files = Array.from((event.target as HTMLInputElement).files || []) as Array<ImportFile & File>;
  if (!files.length) return;
  plan.value = planFolderImport(files);
  progress.value = null;
  result.value = null;
  error.value = "";
  open.value = true;
}

async function start() {
  if (!plan.value || running.value) return;
  controller = new AbortController();
  progress.value = { done: 0, total: noteCount.value + fileCount.value, current: "" };
  try {
    result.value = await runFolderImport(plan.value, (next) => { progress.value = next; }, controller.signal);
    emit("imported");
  } catch (cause) {
    error.value = controller.signal.aborted
      ? "Import stopped. Run it again with the same folder to pick up where it left off."
      : cause instanceof Error ? cause.message : "Import failed.";
    emit("imported");
  } finally {
    controller = null;
  }
}

function close() {
  if (running.value) controller?.abort();
  else open.value = false;
}

defineExpose({ pick });
</script>

<template>
  <input
    ref="input"
    class="folder-import__input"
    type="file"
    webkitdirectory
    multiple
    tabindex="-1"
    aria-hidden="true"
    @change="picked"
  />
  <AppDialog :open="open" labelled-by="folder-import-title" @close="close">
    <div class="folder-import">
      <header class="folder-import__header">
        <Button color="ghost" shape="soft" size="compact" type="button" @click="close">
          {{ running ? "Stop" : result || error ? "Done" : "Cancel" }}
        </Button>
        <h2 id="folder-import-title">Import folder</h2>
        <Button
          color="primary"
          shape="soft"
          size="compact"
          type="button"
          :disabled="running || Boolean(result) || noteCount + fileCount === 0"
          @click="start"
        >
          {{ running ? "Importing…" : "Import" }}
        </Button>
      </header>
      <div v-if="plan" class="folder-import__content">
        <p>
          <strong>{{ plan.rootName }}</strong>:
          {{ noteCount }} {{ noteCount === 1 ? "note" : "notes" }} and {{ fileCount }} {{ fileCount === 1 ? "file" : "files" }}.
        </p>
        <p v-if="plan.projects.length" class="folder-import__muted">
          Notes go into {{ plan.projects.length === 1 ? "the project" : "the projects" }} {{ plan.projects.join(", ") }}.
          Missing projects and folders are added. Other files go to Files, in the same folders.
        </p>
        <p v-else class="folder-import__muted">Other files go to Files, in the same folders.</p>
        <p class="folder-import__muted">Notes and files already here are skipped, so you can run this again safely.</p>
        <template v-if="progress && !result">
          <progress :value="progress.done" :max="progress.total || 1" />
          <p class="folder-import__muted folder-import__current">{{ progress.done }} of {{ progress.total }} · {{ progress.current }}</p>
        </template>
        <template v-if="result">
          <p role="status">
            Added {{ result.notesCreated }} {{ result.notesCreated === 1 ? "note" : "notes" }} and
            {{ result.filesUploaded }} {{ result.filesUploaded === 1 ? "file" : "files" }}.
            <template v-if="result.skipped"> Skipped {{ result.skipped }} already here.</template>
            <template v-if="result.projectsCreated.length"> New projects: {{ result.projectsCreated.join(", ") }}.</template>
          </p>
          <details v-if="result.failures.length" class="folder-import__failures" open>
            <summary>{{ result.failures.length }} could not be imported</summary>
            <ul>
              <li v-for="failure in result.failures" :key="failure.path"><strong>{{ failure.path }}</strong>: {{ failure.message }}</li>
            </ul>
          </details>
        </template>
        <p v-if="error" class="folder-import__error" role="alert">{{ error }}</p>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.folder-import__input {
  display: none;
}

.folder-import {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  width: min(520px, calc(100vw - 32px));
  max-height: min(720px, calc(100vh - 48px));
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: var(--ui-radius-lg);
  background: var(--ui-surface);
  box-shadow: var(--ui-shadow-md);
}

.folder-import__header {
  display: grid;
  grid-template-columns: minmax(72px, 1fr) auto minmax(72px, 1fr);
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 0 14px;
  border-bottom: 1px solid var(--ui-border);
}

.folder-import__header > :first-child {
  justify-self: start;
}

.folder-import__header > :last-child {
  justify-self: end;
}

.folder-import__header h2 {
  margin: 0;
  font-size: 15px;
  line-height: 1.2;
}

.folder-import__content {
  display: grid;
  gap: 12px;
  overflow-y: auto;
  padding: 20px;
}

.folder-import__content p {
  margin: 0;
}

.folder-import__muted {
  color: var(--ui-text-muted);
  font-size: 13px;
}

.folder-import__current {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.folder-import progress {
  width: 100%;
  accent-color: var(--ui-accent);
}

.folder-import__failures ul {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
}

.folder-import__error {
  color: var(--ui-danger);
}
</style>
