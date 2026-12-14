<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from "vue-router";
import { API_BASE, ApiError, api } from "../../api";
import Button from "../Button.vue";
import FileDocEditor from "./FileDocEditor.vue";
import FileSheetEditor from "./FileSheetEditor.vue";
import FileVersions from "./FileVersions.vue";
import PageLoading from "../PageLoading.vue";
import UiIcon from "../UiIcon.vue";
import { useAppToast } from "../../composables/useAppToast";
import { parseCsv, serializeCsv } from "../../utils/csv";
import { docHtmlToMarkdown, markdownTextOnlyReason, markdownToPreviewHtml } from "../../utils/markdownDoc";
import { docxToHtml, readXlsxSheets, type XlsxSheet } from "../../utils/officeDocuments";
import type { UiIconName } from "../../utils/icons";

type PreviewKind = "image" | "pdf" | "text" | "markdown" | "csv" | "spreadsheet" | "download";

export type PreviewFile = {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  etag: string | null;
  previewKind: PreviewKind;
  updatedAt: string;
};

type PreviewResponse = {
  ok: true;
  file: PreviewFile;
  previewKind: PreviewKind;
  text?: string;
  truncated: boolean;
};

type View =
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "text"
  | "markdown"
  | "csv"
  | "docx"
  | "xlsx"
  | "download";

const props = defineProps<{
  file: PreviewFile;
  icon: UiIconName;
  typeLabel: string;
  modified: string;
  sizeLabel: string;
  /** A file to open straight in its editor, as a newly made doc is. */
  editFileId?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  rename: [];
  delete: [];
  saved: [file: PreviewFile];
  /** A Word document's text as Markdown, to be saved beside it as a new doc. */
  convert: [doc: { filename: string; markdown: string }];
  editOpened: [];
}>();

// The most the editor saves; the server enforces the same limit.
const MAX_EDIT_BYTES = 5 * 1024 * 1024;
// Word and Excel files are read in the browser, so very large ones stay download-only.
const MAX_OFFICE_BYTES = 30 * 1024 * 1024;
// The most the sheet editor opens and saves; the server enforces the same limit.
const MAX_SHEET_BYTES = 20 * 1024 * 1024;
const PREVIEW_TABLE_ROWS = 500;
// Past this a grid of inputs gets slow, so the file is edited as plain text instead.
const GRID_MAX_ROWS = 2000;
const GRID_MAX_COLUMNS = 60;

const router = useRouter();
const { toastSuccess } = useAppToast();

const loading = ref(false);
const error = ref("");
const preview = ref<PreviewResponse | null>(null);
const pdfUrl = ref("");
const docHtml = ref("");
const sheets = ref<XlsxSheet[]>([]);
const sheetIndex = ref(0);
const fullScreen = ref(false);
const noteBusy = ref(false);

const editing = ref(false);
const editLoading = ref(false);
const saving = ref(false);
const editText = ref("");
const editGrid = ref<string[][] | null>(null);
const editEtag = ref<string | null>(null);
const dirty = ref(false);
const showRendered = ref(false);
// A Markdown file opens in the doc editor, which saves as you write, unless it holds
// something that editor would lose.
const docEditing = ref(false);
const docText = ref("");
const textOnlyReason = ref("");
const docEditor = ref<{ flush: () => Promise<void> } | null>(null);
// An .xlsx workbook opens in the sheet editor, which is saved with its Save button.
const sheetEditing = ref(false);
const sheetEditor = ref<{ hasUnsavedChanges: () => boolean } | null>(null);
let requestId = 0;

const extension = computed(() => {
  const dot = props.file.filename.lastIndexOf(".");
  return dot >= 0 ? props.file.filename.slice(dot + 1).toLowerCase() : "";
});
const view = computed<View>(() => {
  const { previewKind, mimeType } = props.file;
  if (previewKind === "image") return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (previewKind === "pdf") return "pdf";
  if (previewKind === "csv" || previewKind === "text" || previewKind === "markdown") return previewKind;
  if (extension.value === "docx") return "docx";
  if (extension.value === "xlsx") return "xlsx";
  return "download";
});
const delimiter = computed(() => (extension.value === "tsv" ? "\t" : ","));
const canEdit = computed(
  () =>
    ((view.value === "text" || view.value === "markdown" || view.value === "csv") &&
      props.file.size <= MAX_EDIT_BYTES) ||
    (view.value === "xlsx" && props.file.size <= MAX_SHEET_BYTES),
);
const previewText = computed(() => preview.value?.text ?? "");
const csvRows = computed(() =>
  view.value === "csv" ? parseCsv(previewText.value, delimiter.value) : [],
);
const tableRows = computed(() => {
  const rows = view.value === "xlsx" ? sheets.value[sheetIndex.value]?.rows || [] : csvRows.value;
  return rows.slice(0, PREVIEW_TABLE_ROWS);
});
const tableColumns = computed(() =>
  Math.min(GRID_MAX_COLUMNS, tableRows.value.reduce((most, row) => Math.max(most, row.length), 0)),
);
const tableNote = computed(() => {
  const all = view.value === "xlsx" ? sheets.value[sheetIndex.value]?.rows.length || 0 : csvRows.value.length;
  const cut =
    all > PREVIEW_TABLE_ROWS ||
    preview.value?.truncated ||
    (view.value === "xlsx" && sheets.value[sheetIndex.value]?.truncated);
  if (!cut) return "";
  return `Showing the first ${Math.min(all, PREVIEW_TABLE_ROWS)} rows. Download the file to see all of it.`;
});
const renderedMarkdown = computed(() =>
  markdownToPreviewHtml(editing.value ? editText.value : previewText.value),
);
// The document sits in a sandboxed frame with no scripts, so nothing in the file can run.
const docFrame = computed(
  () => `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
    body{font:16px/1.6 Georgia,"Times New Roman",serif;color:#1b1b1b;background:#fff;max-width:760px;margin:0 auto;padding:28px 24px 48px}
    h1,h2,h3,h4,h5,h6{font-family:system-ui,-apple-system,sans-serif;line-height:1.25;margin:1.4em 0 .5em}
    h1{font-size:1.7em}h2{font-size:1.35em}h3{font-size:1.15em}
    p{margin:0 0 .9em;white-space:pre-wrap}table{border-collapse:collapse;margin:0 0 1em;max-width:100%}
    td{border:1px solid #c9c9c9;padding:6px 8px;vertical-align:top}td p{margin:0}a{color:#0b5fff}
  </style></head><body>${docHtml.value}</body></html>`,
);
const gridColumns = computed(() =>
  (editGrid.value || []).reduce((most, row) => Math.max(most, row.length), 0),
);

watch(
  () => props.file.id,
  () => {
    editing.value = false;
    docEditing.value = false;
    sheetEditing.value = false;
    dirty.value = false;
    void load();
  },
  { immediate: true },
);

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("beforeunload", handleBeforeUnload);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("beforeunload", handleBeforeUnload);
  clearPdfUrl();
});

onBeforeRouteUpdate(() => confirmDiscard());
onBeforeRouteLeave(() => confirmDiscard());

function contentUrl(download = false): string {
  const base = `${API_BASE}/files/${encodeURIComponent(props.file.id)}/content`;
  if (download) return `${base}?download=1`;
  // The version in the address makes a saved edit show at once instead of a cached copy.
  return `${base}?v=${encodeURIComponent(props.file.etag || props.file.updatedAt)}`;
}

function clearPdfUrl() {
  if (pdfUrl.value) URL.revokeObjectURL(pdfUrl.value);
  pdfUrl.value = "";
}

async function fetchContent(): Promise<Response> {
  const response = await fetch(contentUrl(), { credentials: "include" });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    let message = body;
    try {
      message = (JSON.parse(body) as { error?: string }).error || body;
    } catch {
      // Keep the response text as the message.
    }
    throw new ApiError(message || "The file could not be loaded.", response.status);
  }
  return response;
}

async function load() {
  const id = ++requestId;
  loading.value = true;
  error.value = "";
  preview.value = null;
  docHtml.value = "";
  sheets.value = [];
  sheetIndex.value = 0;
  clearPdfUrl();
  try {
    const next = await api.get<PreviewResponse>(
      `/files/${encodeURIComponent(props.file.id)}/preview`,
    );
    if (id !== requestId) return;
    preview.value = next;

    if (view.value === "pdf") {
      const url = URL.createObjectURL(await (await fetchContent()).blob());
      if (id !== requestId) return URL.revokeObjectURL(url);
      pdfUrl.value = url;
    } else if ((view.value === "docx" || view.value === "xlsx") && props.file.size <= MAX_OFFICE_BYTES) {
      const buffer = await (await fetchContent()).arrayBuffer();
      if (view.value === "docx") {
        const html = await docxToHtml(buffer);
        if (id === requestId) docHtml.value = html || "<p>This document has no text.</p>";
      } else {
        const read = await readXlsxSheets(buffer);
        if (id === requestId) sheets.value = read;
      }
    }
  } catch (cause) {
    if (id === requestId) error.value = message(cause, "The preview could not be loaded.");
  } finally {
    if (id === requestId) loading.value = false;
  }
  if (id === requestId && props.editFileId === props.file.id && !editing.value) {
    emit("editOpened");
    void startEditing();
  }
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function confirmDiscard(): boolean {
  if (sheetEditing.value) {
    return !sheetEditor.value?.hasUnsavedChanges() || window.confirm("Close without saving your changes to this sheet?");
  }
  if (!editing.value || !dirty.value) return true;
  return window.confirm("Discard your unsaved changes to this file?");
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (editing.value && dirty.value) event.preventDefault();
}

function handleKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && editing.value) {
    event.preventDefault();
    void save();
  } else if (event.key === "Escape" && fullScreen.value && !editing.value) {
    fullScreen.value = false;
  }
}

async function close() {
  if (!confirmDiscard()) return;
  await docEditor.value?.flush();
  docEditing.value = false;
  sheetEditing.value = false;
  editing.value = false;
  dirty.value = false;
  fullScreen.value = false;
  emit("close");
}

async function startEditing() {
  if (!canEdit.value || editLoading.value) return;
  error.value = "";
  if (view.value === "xlsx") {
    sheetEditing.value = true;
    editing.value = true;
    fullScreen.value = true;
    return;
  }
  editLoading.value = true;
  try {
    // The preview may be cut short, so the editor always loads the whole file.
    const text = await (await fetchContent()).text();
    editText.value = text;
    editEtag.value = props.file.etag;
    editGrid.value = null;
    if (view.value === "csv") {
      const rows = parseCsv(text, delimiter.value);
      const columns = rows.reduce((most, row) => Math.max(most, row.length), 0);
      if (rows.length <= GRID_MAX_ROWS && columns <= GRID_MAX_COLUMNS) {
        // Every row gets the same number of cells so the grid lines up.
        editGrid.value = (rows.length ? rows : [[""]]).map((row) => [
          ...row,
          ...Array.from({ length: Math.max(1, columns) - row.length }, () => ""),
        ]);
      }
    }
    textOnlyReason.value = view.value === "markdown" ? markdownTextOnlyReason(text) || "" : "";
    docText.value = text;
    docEditing.value = view.value === "markdown" && !textOnlyReason.value;
    showRendered.value = false;
    dirty.value = false;
    editing.value = true;
    fullScreen.value = true;
  } catch (cause) {
    error.value = message(cause, "The file could not be opened for editing.");
  } finally {
    editLoading.value = false;
  }
}

function cancelEditing() {
  if (!confirmDiscard()) return;
  editing.value = false;
  dirty.value = false;
}

function setCell(rowIndex: number, columnIndex: number, value: string) {
  const row = editGrid.value?.[rowIndex];
  if (!row) return;
  row[columnIndex] = value;
  dirty.value = true;
}

function addRow() {
  if (!editGrid.value) return;
  editGrid.value.push(Array.from({ length: Math.max(1, gridColumns.value) }, () => ""));
  dirty.value = true;
}

function addColumn() {
  if (!editGrid.value || gridColumns.value >= GRID_MAX_COLUMNS) return;
  for (const row of editGrid.value) row.push("");
  dirty.value = true;
}

function removeRow(rowIndex: number) {
  if (!editGrid.value || editGrid.value.length <= 1) return;
  editGrid.value.splice(rowIndex, 1);
  dirty.value = true;
}

function removeColumn(columnIndex: number) {
  if (!editGrid.value || gridColumns.value <= 1) return;
  for (const row of editGrid.value) row.splice(columnIndex, 1);
  dirty.value = true;
}

function columnName(index: number): string {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  }
  return name;
}

async function save() {
  if (!editing.value || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    const text = editGrid.value ? serializeCsv(editGrid.value, delimiter.value) : editText.value;
    const response = await fetch(`${API_BASE}/files/${encodeURIComponent(props.file.id)}/content`, {
      method: "PUT",
      credentials: "include",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        ...(editEtag.value ? { "If-Match": editEtag.value } : {}),
      },
      body: text,
    });
    const body = (await response.json().catch(() => null)) as
      | { ok?: boolean; file?: PreviewFile; error?: string }
      | null;
    if (!response.ok || !body?.file) {
      throw new ApiError(body?.error || "The file could not be saved.", response.status);
    }
    editEtag.value = body.file.etag;
    dirty.value = false;
    editing.value = false;
    emit("saved", body.file);
    toastSuccess("Saved.");
    // The file keeps its id, so the watcher does not fire; reload the preview by hand.
    preview.value = preview.value ? { ...preview.value, text, truncated: false } : preview.value;
  } catch (cause) {
    error.value = message(cause, "The file could not be saved.");
  } finally {
    saving.value = false;
  }
}

/** A restored version keeps the file's id, so the preview is reloaded by hand. */
function handleRestored(file: unknown) {
  emit("saved", file as PreviewFile);
  void load();
}

function finishDocEditing() {
  docEditing.value = false;
  sheetEditing.value = false;
  editing.value = false;
  void load();
}

/** The doc editor hands over its Markdown, already saved, to be edited as text. */
function editDocAsText(markdown: string, etag: string | null) {
  editText.value = markdown;
  editEtag.value = etag;
  editGrid.value = null;
  dirty.value = false;
  showRendered.value = false;
  docEditing.value = false;
}

/** A Word document's text becomes a doc beside it; the Word file is left as it is. */
function convertToDoc() {
  if (!docHtml.value) return;
  const sure = window.confirm(
    "Make a doc you can edit here from this Word file?\n\n" +
      "The text, headings, lists, links and tables are copied. Comments, page layout, fonts and colours, " +
      "pictures and merged table cells are left out.\n\nThe Word file stays as it is.",
  );
  if (!sure) return;
  emit("convert", {
    filename: `${props.file.filename.replace(/\.docx$/i, "")}.md`,
    markdown: docHtmlToMarkdown(docHtml.value),
  });
}

/** A Word document becomes a note, where it can be edited; the file itself is left as it is. */
async function openAsNote() {
  if (!docHtml.value || noteBusy.value) return;
  noteBusy.value = true;
  error.value = "";
  try {
    const title = props.file.filename.replace(/\.docx$/i, "");
    const response = await api.post<{ article: { id: string } }>("/journal/articles", {
      title,
      body: docHtml.value,
      bodyFormat: "html",
    });
    toastSuccess("Copied into a new note.");
    await router.push({ path: "/journal", query: { note: response.article.id } });
  } catch (cause) {
    error.value = message(cause, "The note could not be created.");
  } finally {
    noteBusy.value = false;
  }
}
</script>

<template>
  <aside
    class="fp"
    :class="{ 'fp--full': fullScreen, 'fp--editing': editing }"
    aria-label="Selected file"
  >
    <header class="fp__header">
      <button
        type="button"
        class="fp-icon-button fp__close"
        aria-label="Close preview"
        title="Close preview"
        @click="close"
      >
        <UiIcon name="X" :size="16" aria-hidden="true" />
      </button>
      <div class="fp__title">
        <UiIcon :name="icon" :size="20" aria-hidden="true" />
        <h2>{{ file.filename }}</h2>
      </div>

      <div v-if="editing && (docEditing || sheetEditing)" class="fp__actions" />
      <div v-else-if="editing" class="fp__actions">
        <span v-if="dirty" class="fp__dirty" aria-live="polite">Unsaved changes</span>
        <Button
          v-if="view === 'markdown'"
          color="ghost"
          shape="soft"
          size="compact"
          type="button"
          @click="showRendered = !showRendered"
        >
          {{ showRendered ? "Write" : "Preview" }}
        </Button>
        <Button color="ghost" shape="soft" size="compact" type="button" :disabled="saving" @click="cancelEditing">
          Cancel
        </Button>
        <Button color="primary" shape="soft" size="compact" type="button" :disabled="saving || !dirty" @click="save">
          {{ saving ? "Saving" : "Save" }}
        </Button>
      </div>

      <div v-else class="fp__actions">
        <button
          v-if="canEdit"
          type="button"
          class="fp-icon-button"
          aria-label="Edit"
          title="Edit"
          :disabled="editLoading"
          @click="startEditing"
        >
          <UiIcon name="SquarePen" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="fp-icon-button fp__full-toggle"
          :aria-label="fullScreen ? 'Leave full screen' : 'Full screen'"
          :title="fullScreen ? 'Leave full screen' : 'Full screen'"
          :aria-pressed="fullScreen"
          @click="fullScreen = !fullScreen"
        >
          <UiIcon :name="fullScreen ? 'Minimize2' : 'Maximize2'" :size="16" aria-hidden="true" />
        </button>
        <a class="fp-icon-button" :href="contentUrl(true)" aria-label="Download" title="Download">
          <UiIcon name="Download" :size="16" aria-hidden="true" />
        </a>
        <button
          type="button"
          class="fp-icon-button"
          aria-label="Rename"
          title="Rename"
          @click="emit('rename')"
        >
          <UiIcon name="Pencil" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="fp-icon-button fp-icon-button--danger"
          aria-label="Delete"
          title="Delete"
          @click="emit('delete')"
        >
          <UiIcon name="Trash2" :size="16" aria-hidden="true" />
        </button>
      </div>
    </header>

    <p v-if="error" class="fp__error" role="alert">{{ error }}</p>

    <FileDocEditor
      v-if="editing && docEditing"
      ref="docEditor"
      :file="file"
      :text="docText"
      @saved="(saved) => emit('saved', saved as PreviewFile)"
      @close="finishDocEditing"
      @edit-as-text="editDocAsText"
    />
    <FileSheetEditor
      v-else-if="editing && sheetEditing"
      ref="sheetEditor"
      :file="file"
      @saved="(saved) => emit('saved', saved as PreviewFile)"
      @close="finishDocEditing"
    />
    <div v-else-if="editing" class="fp__body fp__body--edit">
      <div v-if="editGrid" class="fp-grid">
        <div class="fp-grid__tools">
          <Button color="outline" shape="soft" size="compact" type="button" @click="addRow">
            <template #icon><UiIcon name="Plus" :size="14" aria-hidden="true" /></template>
            Row
          </Button>
          <Button
            color="outline"
            shape="soft"
            size="compact"
            type="button"
            :disabled="gridColumns >= GRID_MAX_COLUMNS"
            @click="addColumn"
          >
            <template #icon><UiIcon name="Plus" :size="14" aria-hidden="true" /></template>
            Column
          </Button>
          <span>{{ editGrid.length }} rows · {{ gridColumns }} columns</span>
        </div>
        <div class="fp-grid__scroll">
          <table>
            <thead>
              <tr>
                <th class="fp-grid__corner" />
                <th v-for="column in gridColumns" :key="column" scope="col">
                  <span>{{ columnName(column - 1) }}</span>
                  <button
                    type="button"
                    class="fp-grid__remove"
                    :aria-label="`Delete column ${columnName(column - 1)}`"
                    :title="`Delete column ${columnName(column - 1)}`"
                    :disabled="gridColumns <= 1"
                    @click="removeColumn(column - 1)"
                  >
                    <UiIcon name="X" :size="12" aria-hidden="true" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rowIndex) in editGrid" :key="rowIndex">
                <th scope="row">
                  <span>{{ rowIndex + 1 }}</span>
                  <button
                    type="button"
                    class="fp-grid__remove"
                    :aria-label="`Delete row ${rowIndex + 1}`"
                    :title="`Delete row ${rowIndex + 1}`"
                    :disabled="editGrid.length <= 1"
                    @click="removeRow(rowIndex)"
                  >
                    <UiIcon name="X" :size="12" aria-hidden="true" />
                  </button>
                </th>
                <td v-for="(cell, columnIndex) in row" :key="columnIndex">
                  <input
                    type="text"
                    :value="cell"
                    :aria-label="`${columnName(columnIndex)}${rowIndex + 1}`"
                    @input="setCell(rowIndex, columnIndex, ($event.target as HTMLInputElement).value)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <!-- eslint-disable-next-line vue/no-v-html -- markdownToPreviewHtml shows HTML in the file as text -->
      <div v-else-if="showRendered" class="fp-markdown" v-html="renderedMarkdown" />
      <template v-else>
        <p v-if="view === 'csv'" class="fp__note">
          This file is too large for the grid, so it opens as plain text.
        </p>
        <p v-else-if="view === 'markdown' && textOnlyReason" class="fp__note">
          {{ textOnlyReason }}, which the doc editor would lose, so this file opens as text.
        </p>
        <textarea
          v-model="editText"
          class="fp-editor"
          spellcheck="false"
          :aria-label="`Contents of ${file.filename}`"
          @input="dirty = true"
        />
      </template>
    </div>

    <div v-else class="fp__body">
      <div v-if="loading" class="fp__empty">
        <PageLoading label="Loading preview..." />
      </div>

      <template v-else-if="preview">
        <img v-if="view === 'image'" class="fp-image" :src="contentUrl()" :alt="file.filename" />
        <video v-else-if="view === 'video'" class="fp-video" :src="contentUrl()" controls preload="metadata">
          Your browser cannot play this video.
        </video>
        <div v-else-if="view === 'audio'" class="fp__empty">
          <UiIcon name="Music" :size="36" aria-hidden="true" />
          <audio :src="contentUrl()" controls preload="metadata">
            Your browser cannot play this audio.
          </audio>
        </div>
        <!-- toolbar=0 hides the browser's own PDF toolbar; Download and Full screen are in the header. -->
        <iframe
          v-else-if="view === 'pdf' && pdfUrl"
          class="fp-frame"
          :src="`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`"
          :title="`Preview of ${file.filename}`"
        />
        <iframe
          v-else-if="view === 'docx' && docHtml"
          class="fp-frame fp-frame--doc"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          :srcdoc="docFrame"
          :title="`Preview of ${file.filename}`"
        />
        <div v-else-if="(view === 'csv' || view === 'xlsx') && tableRows.length" class="fp-table">
          <div v-if="sheets.length > 1" class="fp-table__sheets" role="tablist" aria-label="Sheets">
            <button
              v-for="(sheet, index) in sheets"
              :key="sheet.name"
              type="button"
              role="tab"
              :aria-selected="index === sheetIndex"
              :class="{ 'is-active': index === sheetIndex }"
              @click="sheetIndex = index"
            >
              {{ sheet.name }}
            </button>
          </div>
          <div class="fp-table__scroll">
            <table>
              <tbody>
                <tr v-for="(row, rowIndex) in tableRows" :key="rowIndex">
                  <td v-for="column in tableColumns" :key="column" :title="row[column - 1]">
                    {{ row[column - 1] }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="tableNote" class="fp__note">{{ tableNote }}</p>
        </div>
        <div v-else-if="view === 'csv' || (view === 'xlsx' && sheets.length)" class="fp__empty">
          <p>This {{ view === "csv" ? "file" : "sheet" }} is empty.</p>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -- markdownToPreviewHtml shows HTML in the file as text -->
        <div v-else-if="view === 'markdown'" class="fp-markdown" v-html="renderedMarkdown" />
        <template v-else-if="view === 'text'">
          <pre class="fp-text">{{ previewText }}</pre>
          <p v-if="preview.truncated" class="fp__note">
            Showing the start of the file. Download it to see all of it.
          </p>
        </template>
        <div v-else class="fp__empty">
          <UiIcon name="Download" :size="36" aria-hidden="true" />
          <p>
            {{
              (view === "docx" || view === "xlsx") && file.size > MAX_OFFICE_BYTES
                ? "This file is too large to preview here."
                : "There is no preview for this kind of file."
            }}
          </p>
          <Button color="outline" shape="soft" size="compact" :href="contentUrl(true)">
            Download
          </Button>
        </div>
      </template>
    </div>

    <div v-if="!editing && view === 'docx' && docHtml" class="fp__footer">
      <Button color="outline" shape="soft" size="compact" type="button" :disabled="noteBusy" @click="openAsNote">
        {{ noteBusy ? "Copying" : "Open as note" }}
      </Button>
      <Button color="outline" shape="soft" size="compact" type="button" data-action="convert" @click="convertToDoc">
        Convert to ME3 doc
      </Button>
      <span>Either makes a copy of the text you can edit. The Word file stays as it is.</span>
    </div>

    <dl v-if="!editing" class="fp__details">
      <div>
        <dt>Type</dt>
        <dd>{{ typeLabel }}</dd>
      </div>
      <div>
        <dt>Size</dt>
        <dd>{{ sizeLabel }}</dd>
      </div>
      <div>
        <dt>Modified</dt>
        <dd>{{ modified }}</dd>
      </div>
    </dl>
    <FileVersions
      v-if="!editing"
      class="fp__versions"
      :file-id="file.id"
      :revision="file.etag"
      @restored="handleRestored"
    />
  </aside>
</template>

<style scoped>
.fp {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--ui-border, var(--color-border));
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text, var(--color-text));
}

/* Full screen covers the whole window, top bar included. */
.fp--full {
  position: fixed;
  inset: 0;
  z-index: 70;
  border-left: none;
}

.fp__header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.fp__title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.fp__title h2 {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 15px;
  line-height: 1.2;
  letter-spacing: 0;
}

.fp__actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
}

.fp__dirty {
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
}

/* In the side pane the list is right there, so Close only shows where the pane covers it. */
.fp .fp__close {
  display: none;
}

.fp.fp--full .fp__close {
  display: inline-flex;
}

.fp-icon-button {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text, var(--color-text));
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}

.fp-icon-button:hover,
.fp-icon-button:focus-visible {
  border-color: var(--ui-accent, var(--color-accent));
  color: var(--ui-accent, var(--color-accent));
}

.fp-icon-button--danger:hover,
.fp-icon-button--danger:focus-visible {
  border-color: #dc2626;
  color: #dc2626;
}

.fp-icon-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.fp__error {
  margin: 0;
  padding: 8px 12px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  color: #dc2626;
  font-size: 13px;
}

.fp__body {
  display: flex;
  flex-direction: column;
  min-height: 230px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  overflow: auto;
}

.fp--full .fp__body {
  flex: 1;
  min-height: 0;
  border-bottom: none;
}

.fp__body--edit {
  overflow: hidden;
}

.fp__empty {
  display: grid;
  flex: 1;
  place-items: center;
  align-content: center;
  gap: 12px;
  min-height: 230px;
  padding: 18px;
  color: var(--ui-text-muted, var(--color-text-muted));
  text-align: center;
}

.fp__empty p {
  max-width: 48ch;
  margin: 0;
  line-height: 1.5;
}

.fp__empty audio {
  width: min(100%, 420px);
}

.fp__note {
  margin: 10px 12px;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
}

.fp-image {
  display: block;
  width: 100%;
  max-height: 420px;
  object-fit: contain;
  background: var(--ui-surface-muted, var(--color-bg-subtle));
}

.fp-video {
  display: block;
  width: 100%;
  max-height: 520px;
  background: #000;
}

.fp--full .fp-image,
.fp--full .fp-video {
  flex: 1;
  min-height: 0;
  max-height: none;
  height: 100%;
}

.fp-frame {
  display: block;
  flex: 1;
  width: 100%;
  min-height: 420px;
  border: none;
  background: var(--ui-surface-muted, var(--color-bg-subtle));
}

.fp-frame--doc {
  background: #fff;
}

.fp--full .fp-frame {
  min-height: 0;
}

.fp-text {
  margin: 0;
  padding: 14px;
  font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  white-space: pre-wrap;
  word-break: break-word;
}

.fp-markdown {
  padding: 16px 18px;
  overflow: auto;
  font-size: 15px;
  line-height: 1.6;
}

.fp--full .fp-markdown,
.fp--full .fp-text {
  width: min(100%, 860px);
  margin: 0 auto;
  padding: 28px 24px 48px;
}

.fp-markdown :deep(h1),
.fp-markdown :deep(h2),
.fp-markdown :deep(h3) {
  margin: 1.2em 0 0.5em;
  line-height: 1.25;
}

.fp-markdown :deep(h1) {
  font-size: 1.5em;
}

.fp-markdown :deep(h2) {
  font-size: 1.25em;
}

.fp-markdown :deep(h3) {
  font-size: 1.1em;
}

.fp-markdown :deep(p),
.fp-markdown :deep(ul),
.fp-markdown :deep(ol),
.fp-markdown :deep(blockquote),
.fp-markdown :deep(pre) {
  margin: 0 0 0.9em;
}

.fp-markdown :deep(pre) {
  padding: 10px 12px;
  overflow: auto;
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface-muted, var(--color-bg-subtle));
  font-size: 13px;
}

.fp-markdown :deep(blockquote) {
  padding-left: 12px;
  border-left: 3px solid var(--ui-border, var(--color-border));
  color: var(--ui-text-muted, var(--color-text-muted));
}

.fp-markdown :deep(ul),
.fp-markdown :deep(ol) {
  padding-left: 22px;
}

.fp-markdown :deep(table) {
  margin: 0 0 12px;
  border-collapse: collapse;
  font-size: 13px;
}

.fp-markdown :deep(th),
.fp-markdown :deep(td) {
  padding: 5px 9px;
  border: 1px solid var(--ui-border, var(--color-border));
  text-align: left;
  vertical-align: top;
}

.fp-markdown :deep(img) {
  max-width: 100%;
  height: auto;
}

.fp-markdown :deep(li:has(> input[type="checkbox"])) {
  list-style: none;
  margin-left: -18px;
}

.fp-markdown :deep(a) {
  color: var(--ui-accent, var(--color-accent));
}

.fp-table {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.fp-table__scroll {
  max-height: 420px;
  overflow: auto;
}

.fp--full .fp-table__scroll {
  flex: 1;
  max-height: none;
}

.fp-table table,
.fp-grid table {
  border-collapse: collapse;
  font-size: 12px;
}

.fp-table td {
  max-width: 260px;
  padding: 7px 8px;
  border: 1px solid var(--ui-border, var(--color-border));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fp-table tr:first-child td {
  background: var(--ui-surface-muted, var(--color-bg-subtle));
  font-weight: 650;
}

.fp-table__sheets {
  display: flex;
  gap: 4px;
  padding: 8px 10px;
  overflow-x: auto;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.fp-table__sheets button {
  flex-shrink: 0;
  padding: 5px 10px;
  border: 1px solid transparent;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: var(--ui-text-muted, var(--color-text-muted));
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.fp-table__sheets button.is-active {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
  color: var(--ui-accent, var(--color-accent));
}

.fp-editor {
  flex: 1;
  width: 100%;
  min-height: 0;
  padding: 18px 20px;
  border: none;
  outline: none;
  resize: none;
  background: var(--ui-bg, var(--color-bg));
  color: var(--ui-text, var(--color-text));
  font: 14px/1.55 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.fp-grid {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.fp-grid__tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
}

.fp-grid__scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.fp-grid th {
  position: sticky;
  z-index: 1;
  min-width: 44px;
  padding: 0 4px;
  border: 1px solid var(--ui-border, var(--color-border));
  background: var(--ui-surface-muted, var(--color-bg-subtle));
  color: var(--ui-text-muted, var(--color-text-muted));
  font-weight: 600;
  white-space: nowrap;
}

.fp-grid thead th {
  top: 0;
  height: 28px;
}

.fp-grid tbody th {
  left: 0;
}

.fp-grid th.fp-grid__corner {
  left: 0;
  z-index: 2;
}

.fp-grid th span {
  display: inline-block;
  min-width: 18px;
}

.fp-grid__remove {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  opacity: 0;
  cursor: pointer;
}

.fp-grid th:hover .fp-grid__remove,
.fp-grid__remove:focus-visible {
  opacity: 1;
}

.fp-grid__remove:hover:not(:disabled) {
  color: #dc2626;
}

.fp-grid__remove:disabled {
  visibility: hidden;
}

@media (hover: none) {
  .fp-grid__remove {
    opacity: 1;
  }
}

.fp-grid td {
  padding: 0;
  border: 1px solid var(--ui-border, var(--color-border));
}

.fp-grid td input {
  display: block;
  width: 100%;
  min-width: 130px;
  height: 32px;
  padding: 0 8px;
  border: none;
  background: transparent;
  color: var(--ui-text, var(--color-text));
  font: inherit;
  font-size: 13px;
}

.fp-grid td input:focus {
  outline: 2px solid var(--ui-accent, var(--color-accent));
  outline-offset: -2px;
}

.fp-grid tbody tr:first-child td input {
  font-weight: 650;
}

.fp__footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
  line-height: 1.4;
}

.fp__footer :deep(.me3-btn) {
  flex-shrink: 0;
}

.fp__details {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 4px 12px 14px;
}

.fp--full .fp__details,
.fp--full .fp__versions {
  display: none;
}

.fp__details div {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.fp__details dt {
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
}

.fp__details dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
}

/* On narrow screens the pane already covers the list, so it always has a Close button. */
@media (max-width: 980px) {
  .fp {
    border-left: none;
  }

  .fp .fp__close {
    display: inline-flex;
  }

  .fp .fp__full-toggle {
    display: none;
  }
}
</style>
