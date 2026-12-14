<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { definePage } from "unplugin-vue-router/runtime";
import { API_BASE, ApiError, api } from "../api";
import AppPageBar from "../components/AppPageBar.vue";
import Button from "../components/Button.vue";
import FilePreviewPane from "../components/files/FilePreviewPane.vue";
import PageLoading from "../components/PageLoading.vue";
import UiIcon from "../components/UiIcon.vue";
import { useAppToast } from "../composables/useAppToast";
import {
  uploadDriveFiles,
  uploadNameClashes,
  type DriveUploadProgress,
} from "../utils/drive-upload";
import type { UiIconName } from "../utils/icons";

definePage({
  meta: {
    requiresAuth: true,
    title: "Files | ME3",
    description: "Browse private ME3 files stored in R2.",
    robots: "noindex,follow",
  },
});

type PreviewKind =
  | "image"
  | "pdf"
  | "text"
  | "markdown"
  | "csv"
  | "spreadsheet"
  | "download";

type DriveFolder = {
  id: string;
  ownerId: string;
  parentId: string | null;
  name: string;
  path: string;
  status: "active" | "trashed";
  createdAt: string;
  updatedAt: string;
  trashedAt?: string;
};

type DriveFile = {
  id: string;
  ownerId: string;
  folderId: string | null;
  filename: string;
  mimeType: string;
  size: number;
  etag: string | null;
  sha256: string | null;
  status: "uploading" | "ready" | "trashed" | "failed";
  previewKind: PreviewKind;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  trashedAt?: string;
};

type TrashResponse = {
  ok: true;
  retentionDays: number;
  folders: DriveFolder[];
  files: DriveFile[];
};

type FilesStatusResponse = {
  ok: true;
  r2Available: boolean;
  binding: "SITE_ASSETS";
};

type FoldersResponse = {
  ok: true;
  folders: DriveFolder[];
};

type ItemsResponse = {
  ok: true;
  folderId: string | null;
  q: string;
  folders: DriveFolder[];
  files: DriveFile[];
};

type DriveItem =
  | { kind: "folder"; id: string; folder: DriveFolder }
  | { kind: "file"; id: string; file: DriveFile };

type DialogMode = "new-folder" | "rename" | "move" | "delete" | "purge" | "empty-trash";
type TreeRow = { folder: DriveFolder; depth: number; hasChildren: boolean; expanded: boolean };
type ViewMode = "list" | "grid";

const VIEW_MODE_STORAGE_KEY = "me3.files.viewMode";
const BULK_CONCURRENCY = 3;
const TREE_EXPANDED_KEY = "me3.files.expandedFolders";
const TREE_WIDTH_KEY = "me3.files.treeWidth";
const TREE_DEFAULT_WIDTH = 220;
const TREE_MIN_WIDTH = 160;
const TREE_MAX_WIDTH = 520;

const route = useRoute();
const router = useRouter();
const status = ref<FilesStatusResponse | null>(null);
const folders = ref<DriveFolder[]>([]);
const currentFolders = ref<DriveFolder[]>([]);
const currentFiles = ref<DriveFile[]>([]);
const currentFolderId = ref<string | null>(folderIdFromRoute());
const viewMode = ref<ViewMode>(readStoredViewMode());
const failedThumbnails = ref<Set<string>>(new Set());
// Ticked rows, by row key. Separate from `selected`, the one item shown in the preview.
const checkedKeys = ref<Set<string>>(new Set());
const draggingKeys = ref<string[]>([]);
const dropTargetKey = ref<string | null>(null);
let checkAnchorIndex: number | null = null;
const selected = ref<{ kind: DriveItem["kind"]; id: string } | null>(null);
// Folders start closed in the tree and stay as the owner leaves them.
const expandedIds = ref<Set<string>>(readStoredExpanded());
const treeWidth = ref(readStoredTreeWidth());
const treeResizing = ref(false);
const trashFolders = ref<DriveFolder[]>([]);
const trashFiles = ref<DriveFile[]>([]);
const trashRetentionDays = ref(30);
const trashLoading = ref(false);
const loading = ref(true);
const itemsLoading = ref(false);
const uploadBusy = ref(false);
const uploadProgress = ref<DriveUploadProgress | null>(null);
// Files waiting on the owner's choice because their names are already in the folder.
const uploadConflict = ref<{ files: File[]; names: string[] } | null>(null);
// A doc just made here, which the preview opens straight in its editor.
const editFileId = ref<string | null>(null);
const actionBusy = ref(false);
const dropActive = ref(false);
const error = ref("");
const searchQuery = ref("");
const sortKey = ref<"name" | "modified" | "size">("name");
const sortDirection = ref<"asc" | "desc">("asc");
const rowMenuId = ref<string | null>(null);
const uploadInput = ref<HTMLInputElement | null>(null);
const dialogMode = ref<DialogMode | null>(null);
const dialogItems = ref<DriveItem[]>([]);
const dialogName = ref("");
const dialogFolderId = ref<string | null>(null);
let searchTimer: number | null = null;
const { toastSuccess } = useAppToast();

const r2Available = computed(() => status.value?.r2Available === true);
const combinedItems = computed<DriveItem[]>(() => [
  ...currentFolders.value.map((folder) => ({
    kind: "folder" as const,
    id: folder.id,
    folder,
  })),
  ...currentFiles.value.map((file) => ({
    kind: "file" as const,
    id: file.id,
    file,
  })),
]);
const sortedItems = computed(() => {
  return [...combinedItems.value].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    const direction = sortDirection.value === "asc" ? 1 : -1;
    if (sortKey.value === "modified") {
      return (
        (new Date(itemUpdatedAt(a)).getTime() - new Date(itemUpdatedAt(b)).getTime()) *
        direction
      );
    }
    if (sortKey.value === "size") {
      return (itemSize(a) - itemSize(b)) * direction;
    }
    return itemName(a).localeCompare(itemName(b), undefined, { sensitivity: "base" }) * direction;
  });
});
const selectedItem = computed(() => {
  if (!selected.value) return null;
  return (
    combinedItems.value.find(
      (item) => item.kind === selected.value?.kind && item.id === selected.value?.id,
    ) || null
  );
});
const selectedFile = computed(() =>
  selectedItem.value?.kind === "file" ? selectedItem.value.file : null,
);
const selectedFolder = computed(() =>
  selectedItem.value?.kind === "folder" ? selectedItem.value.folder : null,
);
const currentFolder = computed(
  () => folders.value.find((folder) => folder.id === currentFolderId.value) || null,
);
const breadcrumbs = computed(() => {
  const byId = new Map(folders.value.map((folder) => [folder.id, folder]));
  const trail: DriveFolder[] = [];
  let cursor = currentFolder.value;
  while (cursor && trail.length < 32) {
    trail.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) || null : null;
  }
  return trail;
});
const trashOpen = computed(() => route.query.view === "trash");
const trashItems = computed<DriveItem[]>(() => [
  ...trashFolders.value.map((folder) => ({ kind: "folder" as const, id: folder.id, folder })),
  ...trashFiles.value.map((file) => ({ kind: "file" as const, id: file.id, file })),
]);
// Where each folder sits, as names: "Work / Drafts". Shown beside search results.
const folderNames = computed(() => {
  const byId = new Map(folders.value.map((folder) => [folder.id, folder]));
  const names = new Map<string, string>();
  for (const folder of folders.value) {
    const trail: string[] = [];
    for (let cursor: DriveFolder | undefined = folder, depth = 0; cursor && depth < 32; depth += 1) {
      trail.unshift(cursor.name);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    names.set(folder.id, trail.join(" / "));
  }
  return names;
});
// The tree shows a folder's children only while it is open.
const treeRows = computed<TreeRow[]>(() => {
  const children = new Map<string | null, DriveFolder[]>();
  const known = new Set(folders.value.map((folder) => folder.id));
  for (const folder of folders.value) {
    const parent = folder.parentId && known.has(folder.parentId) ? folder.parentId : null;
    children.set(parent, [...(children.get(parent) || []), folder]);
  }
  const rows: TreeRow[] = [];
  const walk = (parentId: string | null, depth: number) => {
    const list = [...(children.get(parentId) || [])].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
    );
    for (const folder of list) {
      const hasChildren = (children.get(folder.id) || []).length > 0;
      const expanded = hasChildren && expandedIds.value.has(folder.id);
      rows.push({ folder, depth, hasChildren, expanded });
      if (expanded && depth < 32) walk(folder.id, depth + 1);
    }
  };
  walk(null, 1);
  return rows;
});
const dialogItem = computed(() =>
  dialogItems.value.length === 1 ? dialogItems.value[0] || null : null,
);
const folderOptions = computed(() =>
  folders.value.filter((folder) =>
    dialogItems.value.every((item) => item.kind !== "folder" || !isInsideFolder(folder, item.folder)),
  ),
);
const checkedItems = computed(() =>
  sortedItems.value.filter((item) => checkedKeys.value.has(rowKey(item))),
);
const checkedCount = computed(() => checkedItems.value.length);
const allChecked = computed(
  () => sortedItems.value.length > 0 && checkedCount.value === sortedItems.value.length,
);
const dialogTitle = computed(() => {
  if (dialogMode.value === "new-folder") return "New folder";
  if (dialogMode.value === "rename") return `Rename ${dialogItemName.value}`;
  if (dialogMode.value === "move") return `Move ${dialogItemName.value}`;
  if (dialogMode.value === "delete") return `Delete ${dialogItemName.value}`;
  if (dialogMode.value === "purge") return `Delete ${dialogItemName.value} for good`;
  if (dialogMode.value === "empty-trash") return "Empty Trash";
  return "";
});
const dialogItemName = computed(() =>
  dialogItem.value ? itemName(dialogItem.value) : countLabel(dialogItems.value.length),
);
const dialogSubmitLabel = computed(() => {
  if (dialogMode.value === "delete") return "Move to Trash";
  if (dialogMode.value === "purge") return "Delete for good";
  if (dialogMode.value === "empty-trash") return "Empty Trash";
  if (dialogMode.value === "move") return "Move";
  if (dialogMode.value === "rename") return "Rename";
  return "Create";
});
const dialogSubmitDisabled = computed(() => {
  if (actionBusy.value) return true;
  if (dialogMode.value === "new-folder" || dialogMode.value === "rename") {
    return dialogName.value.trim().length === 0;
  }
  return false;
});
const hasItems = computed(() => currentFolders.value.length > 0 || currentFiles.value.length > 0);
const isSearching = computed(() => searchQuery.value.trim().length > 0);

onMounted(() => {
  document.addEventListener("click", closeRowMenu);
  void loadInitial();
});

onBeforeUnmount(() => {
  document.removeEventListener("click", closeRowMenu);
  if (searchTimer !== null) window.clearTimeout(searchTimer);
});

watch(
  () => route.query.folder,
  () => {
    currentFolderId.value = folderIdFromRoute();
  },
);

watch(viewMode, (mode) => {
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // The choice just won't be remembered.
  }
});

watch(currentFolderId, () => {
  clearChecked();
  selected.value = null;
  void loadItems();
});

watch(
  trashOpen,
  (open) => {
    clearChecked();
    selected.value = null;
    if (open) void loadTrash();
  },
  { immediate: true },
);

// The folder you are in is always findable in the tree: its parents open.
watch(
  [currentFolderId, folders],
  () => {
    const byId = new Map(folders.value.map((folder) => [folder.id, folder]));
    const next = new Set(expandedIds.value);
    let cursor = currentFolderId.value ? byId.get(currentFolderId.value) : undefined;
    for (let depth = 0; cursor?.parentId && depth < 32; depth += 1) {
      next.add(cursor.parentId);
      cursor = byId.get(cursor.parentId);
    }
    if (next.size !== expandedIds.value.size) setExpanded(next);
  },
  { immediate: true },
);

watch(searchQuery, () => {
  if (searchTimer !== null) window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    void loadItems();
  }, 220);
});

async function loadInitial() {
  loading.value = true;
  error.value = "";
  try {
    status.value = await api.get<FilesStatusResponse>("/files/status");
    if (status.value.r2Available) {
      await refreshFoldersAndItems();
    }
  } catch (e) {
    error.value = apiErrorMessage(e, "Failed to load Files");
  } finally {
    loading.value = false;
  }
}

async function refreshFoldersAndItems() {
  await Promise.all([loadFolders(), loadItems()]);
}

async function loadFolders() {
  const response = await api.get<FoldersResponse>("/files/folders");
  folders.value = response.folders;
}

async function loadItems() {
  if (!r2Available.value) return;
  itemsLoading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    if (currentFolderId.value) params.set("folderId", currentFolderId.value);
    const query = searchQuery.value.trim();
    if (query) params.set("q", query);
    const response = await api.get<ItemsResponse>(
      `/files/items${params.toString() ? `?${params.toString()}` : ""}`,
    );
    currentFolders.value = response.folders;
    currentFiles.value = response.files;
    reconcileSelection();
  } catch (e) {
    error.value = apiErrorMessage(e, "Failed to load files");
  } finally {
    itemsLoading.value = false;
  }
}

async function loadTrash() {
  if (!r2Available.value && status.value) return;
  trashLoading.value = true;
  error.value = "";
  try {
    const response = await api.get<TrashResponse>("/files/trash");
    trashFolders.value = response.folders;
    trashFiles.value = response.files;
    trashRetentionDays.value = response.retentionDays;
  } catch (e) {
    error.value = apiErrorMessage(e, "Failed to load Trash");
  } finally {
    trashLoading.value = false;
  }
}

function readStoredExpanded(): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(TREE_EXPANDED_KEY) || "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function setExpanded(next: Set<string>) {
  expandedIds.value = next;
  try {
    localStorage.setItem(TREE_EXPANDED_KEY, JSON.stringify([...next]));
  } catch {
    // The tree just won't remember which folders were open.
  }
}

function toggleExpanded(folderId: string) {
  const next = new Set(expandedIds.value);
  if (!next.delete(folderId)) next.add(folderId);
  setExpanded(next);
}

function clampTreeWidth(value: number): number {
  return Math.round(Math.min(TREE_MAX_WIDTH, Math.max(TREE_MIN_WIDTH, value)));
}

function readStoredTreeWidth(): number {
  try {
    const value = Number(localStorage.getItem(TREE_WIDTH_KEY));
    return Number.isFinite(value) && value > 0 ? clampTreeWidth(value) : TREE_DEFAULT_WIDTH;
  } catch {
    return TREE_DEFAULT_WIDTH;
  }
}

function setTreeWidth(value: number) {
  treeWidth.value = clampTreeWidth(value);
  try {
    localStorage.setItem(TREE_WIDTH_KEY, String(treeWidth.value));
  } catch {
    // Per-browser convenience only.
  }
}

// Same handle as the Journal library: drag the edge, arrow keys nudge, double-click resets.
function startTreeResize(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget as HTMLElement;
  const startX = event.clientX;
  const startWidth = treeWidth.value;
  handle.setPointerCapture(event.pointerId);
  treeResizing.value = true;
  const move = (moveEvent: PointerEvent) => setTreeWidth(startWidth + moveEvent.clientX - startX);
  const stop = () => {
    treeResizing.value = false;
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", stop);
    handle.removeEventListener("pointercancel", stop);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", stop);
  handle.addEventListener("pointercancel", stop);
}

function resizeTreeByKey(event: KeyboardEvent) {
  const step = event.shiftKey ? 48 : 16;
  if (event.key === "ArrowLeft") setTreeWidth(treeWidth.value - step);
  else if (event.key === "ArrowRight") setTreeWidth(treeWidth.value + step);
  else if (event.key === "Home") setTreeWidth(TREE_MIN_WIDTH);
  else if (event.key === "End") setTreeWidth(TREE_MAX_WIDTH);
  else return;
  event.preventDefault();
}

function folderIdFromRoute(): string | null {
  const value = route.query.folder;
  return typeof value === "string" && value ? value : null;
}

function readStoredViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

// The open folder lives in the URL, so browser Back steps out of a folder.
function openFolder(folderId: string | null) {
  rowMenuId.value = null;
  if (folderId === currentFolderId.value && !trashOpen.value) return;
  void router.push({ query: { ...route.query, view: undefined, folder: folderId || undefined } });
}

function openTrash() {
  rowMenuId.value = null;
  if (trashOpen.value) return;
  void router.push({ query: { ...route.query, view: "trash" } });
}

function trashedLabel(item: DriveItem): string {
  const value = item.kind === "folder" ? item.folder.trashedAt : item.file.trashedAt;
  // The backfill for folders deleted before Trash existed stores "YYYY-MM-DD HH:MM:SS" in UTC.
  const time = value ? new Date(/[TZ]/.test(value) ? value : `${value.replace(" ", "T")}Z`).getTime() : NaN;
  if (Number.isNaN(time)) return "";
  const left = Math.ceil(trashRetentionDays.value - (Date.now() - time) / 86_400_000);
  if (left <= 0) return "Deleted for good shortly";
  return left === 1 ? "1 day left" : `${left} days left`;
}

async function restoreItem(item: DriveItem) {
  if (actionBusy.value) return;
  actionBusy.value = true;
  error.value = "";
  try {
    const path = item.kind === "folder" ? `/files/folders/${encodeURIComponent(item.id)}` : `/files/${encodeURIComponent(item.id)}`;
    await api.post(`${path}/restore`, {});
    toastSuccess(`${itemName(item)} restored.`);
    await Promise.all([loadTrash(), refreshFoldersAndItems()]);
  } catch (e) {
    error.value = apiErrorMessage(e, "Restore failed");
  } finally {
    actionBusy.value = false;
  }
}

function openPurgeDialog(item: DriveItem) {
  dialogMode.value = "purge";
  dialogItems.value = [item];
  dialogName.value = "";
  dialogFolderId.value = null;
}

function openEmptyTrashDialog() {
  dialogMode.value = "empty-trash";
  dialogItems.value = [];
  dialogName.value = "";
  dialogFolderId.value = null;
}

function replaceFile(file: { id: string }) {
  currentFiles.value = currentFiles.value.map((current) =>
    current.id === file.id ? { ...current, ...(file as Partial<DriveFile>) } : current,
  );
}

function goUp() {
  if (!currentFolderId.value) return;
  openFolder(currentFolder.value?.parentId ?? null);
}

function selectItem(item: DriveItem) {
  selected.value = { kind: item.kind, id: item.id };
}

function closePreview() {
  selected.value = null;
  rowMenuId.value = null;
}

function handleRowClick(event: MouseEvent, item: DriveItem, index: number) {
  if (event.shiftKey || event.metaKey || event.ctrlKey || checkedKeys.value.size > 0) {
    checkItem(item, index, event.shiftKey);
    return;
  }
  activateItem(item);
}

// Shift extends from the last ticked row; otherwise the row toggles.
function checkItem(item: DriveItem, index: number, extend = false) {
  const next = new Set(checkedKeys.value);
  if (extend && checkAnchorIndex !== null) {
    const [from, to] = [Math.min(checkAnchorIndex, index), Math.max(checkAnchorIndex, index)];
    for (const rangeItem of sortedItems.value.slice(from, to + 1)) next.add(rowKey(rangeItem));
  } else {
    const key = rowKey(item);
    if (!next.delete(key)) next.add(key);
    checkAnchorIndex = index;
  }
  checkedKeys.value = next;
}

function toggleAllChecked() {
  checkedKeys.value = allChecked.value ? new Set() : new Set(sortedItems.value.map(rowKey));
  checkAnchorIndex = null;
}

function clearChecked() {
  checkedKeys.value = new Set();
  checkAnchorIndex = null;
}

function handleListKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
    event.preventDefault();
    checkedKeys.value = new Set(sortedItems.value.map(rowKey));
  } else if (event.key === "Escape" && checkedKeys.value.size > 0) {
    event.preventDefault();
    clearChecked();
  }
}

function activateItem(item: DriveItem) {
  if (item.kind === "folder") {
    openFolder(item.id);
  } else {
    selectItem(item);
  }
}

function handleRowKeydown(event: KeyboardEvent, item: DriveItem) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    activateItem(item);
  } else if (event.key === "Backspace" && currentFolderId.value) {
    event.preventDefault();
    goUp();
  }
}

function openNewFolderDialog() {
  dialogMode.value = "new-folder";
  dialogItems.value = [];
  dialogName.value = "";
  dialogFolderId.value = currentFolderId.value;
}

function openRenameDialog(item: DriveItem | null = selectedItem.value) {
  if (!item) return;
  dialogMode.value = "rename";
  dialogItems.value = [item];
  dialogName.value = itemName(item);
  dialogFolderId.value = null;
  rowMenuId.value = null;
}

function openMoveDialog(target: DriveItem | DriveItem[] | null = selectedItem.value) {
  const items = dialogTargets(target);
  if (!items.length) return;
  dialogMode.value = "move";
  dialogItems.value = items;
  dialogName.value = "";
  dialogFolderId.value = itemFolderId(items[0]!);
  rowMenuId.value = null;
}

function openDeleteDialog(target: DriveItem | DriveItem[] | null = selectedItem.value) {
  const items = dialogTargets(target);
  if (!items.length) return;
  dialogMode.value = "delete";
  dialogItems.value = items;
  dialogName.value = "";
  dialogFolderId.value = null;
  rowMenuId.value = null;
}

function dialogTargets(target: DriveItem | DriveItem[] | null): DriveItem[] {
  if (!target) return [];
  return Array.isArray(target) ? target : [target];
}

function closeDialog() {
  if (actionBusy.value) return;
  dialogMode.value = null;
  dialogItems.value = [];
  dialogName.value = "";
  dialogFolderId.value = null;
}

async function submitDialog() {
  if (!dialogMode.value || dialogSubmitDisabled.value) return;
  actionBusy.value = true;
  error.value = "";
  try {
    if (dialogMode.value === "new-folder") {
      const response = await api.post<{ ok: true; folder: DriveFolder }>("/files/folders", {
        name: dialogName.value.trim(),
        parentId: currentFolderId.value,
      });
      toastSuccess("Folder created.");
      selected.value = { kind: "folder", id: response.folder.id };
    } else if (dialogMode.value === "rename" && dialogItem.value) {
      await renameItem(dialogItem.value, dialogName.value.trim());
      toastSuccess("Renamed.");
    } else if (dialogMode.value === "move" && dialogItems.value.length) {
      const destination = dialogFolderId.value;
      const items = dialogItems.value.filter((item) => canMoveInto(item, destination));
      reportBulk("moved", items.length, await runBulk(items, (item) => moveItem(item, destination)));
      clearChecked();
    } else if (dialogMode.value === "delete" && dialogItems.value.length) {
      const items = dialogItems.value;
      reportBulk("moved to Trash", items.length, await runBulk(items, deleteItem));
      clearChecked();
      selected.value = null;
    } else if (dialogMode.value === "purge" && dialogItem.value) {
      const item = dialogItem.value;
      await api.delete(`/files/trash/${item.kind === "folder" ? "folders" : "files"}/${encodeURIComponent(item.id)}`);
      toastSuccess("Deleted for good.");
    } else if (dialogMode.value === "empty-trash") {
      // A large Trash is emptied over several requests.
      for (let pass = 0; pass < 50; pass += 1) {
        const result = await api.delete<{ done: boolean }>("/files/trash");
        if (result.done) break;
      }
      toastSuccess("Trash emptied.");
    }
    if (trashOpen.value) await loadTrash();
    closeDialogAfterAction();
    await refreshFoldersAndItems();
  } catch (e) {
    error.value = apiErrorMessage(e, "Action failed");
  } finally {
    actionBusy.value = false;
  }
}

// Runs one request per item, a few at a time, and returns how many failed.
async function runBulk(
  items: DriveItem[],
  action: (item: DriveItem) => Promise<void>,
): Promise<number> {
  const queue = [...items];
  let failed = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        await action(item);
      } catch {
        failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(BULK_CONCURRENCY, queue.length) }, worker));
  return failed;
}

function reportBulk(verb: "moved" | "moved to Trash", total: number, failed: number) {
  const done = total - failed;
  if (done > 0) toastSuccess(`${done === 1 ? "1 item" : `${done} items`} ${verb}.`);
  if (failed > 0) {
    error.value = `${failed} of ${countLabel(total)} could not be ${verb}. Try again.`;
  }
}

function countLabel(count: number): string {
  return count === 1 ? "1 item" : `${count} items`;
}

function itemFolderId(item: DriveItem): string | null {
  return item.kind === "folder" ? item.folder.parentId : item.file.folderId;
}

function isInsideFolder(folder: DriveFolder, ancestor: DriveFolder): boolean {
  return folder.id === ancestor.id || folder.path.startsWith(`${ancestor.path}/`);
}

// False when the item is already there, or a folder would land inside itself.
function canMoveInto(item: DriveItem, folderId: string | null): boolean {
  if (itemFolderId(item) === folderId) return false;
  if (item.kind === "file" || folderId === null) return true;
  const target = folders.value.find((folder) => folder.id === folderId);
  return Boolean(target) && !isInsideFolder(target!, item.folder);
}

function isInternalDrag(): boolean {
  return draggingKeys.value.length > 0;
}

// Dragging a ticked row carries every ticked row; any other row travels alone.
function handleItemDragStart(event: DragEvent, item: DriveItem) {
  const key = rowKey(item);
  draggingKeys.value = checkedKeys.value.has(key) ? [...checkedKeys.value] : [key];
  rowMenuId.value = null;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", itemName(item));
  }
}

function handleItemDragEnd() {
  draggingKeys.value = [];
  dropTargetKey.value = null;
}

function droppableItems(folderId: string | null): DriveItem[] {
  if (!isInternalDrag()) return [];
  return combinedItems.value.filter(
    (item) => draggingKeys.value.includes(rowKey(item)) && canMoveInto(item, folderId),
  );
}

function handleFolderDragOver(event: DragEvent, folderId: string | null) {
  if (droppableItems(folderId).length === 0) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  dropTargetKey.value = folderId ?? "root";
}

function handleFolderDragLeave(folderId: string | null) {
  if (dropTargetKey.value === (folderId ?? "root")) dropTargetKey.value = null;
}

async function handleFolderDrop(event: DragEvent, folderId: string | null) {
  const items = droppableItems(folderId);
  handleItemDragEnd();
  if (items.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  actionBusy.value = true;
  error.value = "";
  try {
    reportBulk("moved", items.length, await runBulk(items, (item) => moveItem(item, folderId)));
    clearChecked();
    await refreshFoldersAndItems();
  } catch (e) {
    error.value = apiErrorMessage(e, "Move failed");
  } finally {
    actionBusy.value = false;
  }
}

function handleWorkspaceDragOver(event: DragEvent) {
  if (isInternalDrag() || !event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  dropActive.value = true;
}

async function renameItem(item: DriveItem, name: string) {
  if (item.kind === "folder") {
    await api.put(`/files/folders/${encodeURIComponent(item.id)}`, { name });
  } else {
    await api.put(`/files/${encodeURIComponent(item.id)}`, { filename: name });
  }
}

async function moveItem(item: DriveItem, folderId: string | null) {
  if (item.kind === "folder") {
    await api.put(`/files/folders/${encodeURIComponent(item.id)}`, { parentId: folderId });
  } else {
    await api.put(`/files/${encodeURIComponent(item.id)}`, { folderId });
  }
}

async function deleteItem(item: DriveItem) {
  if (item.kind === "folder") {
    await api.delete(`/files/folders/${encodeURIComponent(item.id)}`);
  } else {
    await api.delete(`/files/${encodeURIComponent(item.id)}`);
  }
}

function closeDialogAfterAction() {
  dialogMode.value = null;
  dialogItems.value = [];
  dialogName.value = "";
  dialogFolderId.value = null;
}

function triggerUpload() {
  uploadInput.value?.click();
}

async function handleUploadInput(event: Event) {
  const input = event.target as HTMLInputElement;
  await uploadFileList(input.files);
  input.value = "";
}

/** Names in the open folder, asked fresh: the list on screen may be a search or out of date. */
async function namesInCurrentFolder(): Promise<string[]> {
  const query = currentFolderId.value ? `?folderId=${encodeURIComponent(currentFolderId.value)}` : "";
  const response = await api.get<{ files: DriveFile[] }>(`/files/items${query}`);
  return (response.files || []).map((file) => file.filename);
}

async function uploadFileList(
  list: FileList | File[] | null | undefined,
  onConflict?: "rename" | "replace",
) {
  const filesToUpload = Array.from(list || []);
  if (filesToUpload.length === 0 || uploadBusy.value) return;
  if (!onConflict) {
    // A name that is already here is the owner's call: replace it or keep both.
    const clashes = uploadNameClashes(filesToUpload, await namesInCurrentFolder().catch(() => []));
    if (clashes.length > 0) {
      uploadConflict.value = { files: filesToUpload, names: clashes };
      return;
    }
  }
  uploadBusy.value = true;
  error.value = "";
  try {
    const uploadedFiles = await uploadDriveFiles<DriveFile>(filesToUpload, {
      folderId: currentFolderId.value,
      onConflict,
      onProgress: (progress) => {
        uploadProgress.value = progress;
      },
    });
    const uploadMessage =
      uploadedFiles.length === 1
        ? `${uploadedFiles[0]?.filename || "File"} uploaded.`
        : `${uploadedFiles.length} files uploaded.`;
    toastSuccess(uploadMessage);
    if (uploadedFiles[0]) selected.value = { kind: "file", id: uploadedFiles[0].id };
    await refreshFoldersAndItems();
  } catch (e) {
    error.value = `${apiErrorMessage(e, "Upload failed")} Choose the same file again to resume.`;
  } finally {
    uploadBusy.value = false;
    uploadProgress.value = null;
  }
}

/** A new doc is an empty Markdown file in the open folder, opened straight in the editor. */
function createDoc(filename = "Untitled doc.md", markdown = "") {
  return createFile(async () => new File([markdown], filename, { type: "text/markdown" }), "The doc could not be made.");
}

/** A new sheet is an empty Excel workbook in the open folder, opened straight in the editor. */
function createSheet() {
  return createFile(async () => {
    const { XLSX_MIME_TYPE, emptySheetBook, sheetBookToXlsx } = await import("../utils/sheetWorkbook");
    const bytes = await sheetBookToXlsx(emptySheetBook("Untitled sheet"));
    return new File([bytes], "Untitled sheet.xlsx", { type: XLSX_MIME_TYPE });
  }, "The sheet could not be made.");
}

async function createFile(make: () => Promise<File>, failure: string) {
  if (uploadBusy.value) return;
  uploadBusy.value = true;
  error.value = "";
  try {
    const [created] = await uploadDriveFiles<DriveFile>([await make()], {
      folderId: currentFolderId.value,
      onConflict: "rename",
    });
    if (created) {
      editFileId.value = created.id;
      selected.value = { kind: "file", id: created.id };
    }
    await refreshFoldersAndItems();
  } catch (e) {
    error.value = apiErrorMessage(e, failure);
  } finally {
    uploadBusy.value = false;
  }
}

function resolveUploadConflict(choice: "rename" | "replace" | null) {
  const pending = uploadConflict.value;
  uploadConflict.value = null;
  if (pending && choice) void uploadFileList(pending.files, choice);
}

function handleDrop(event: DragEvent) {
  dropActive.value = false;
  if (isInternalDrag()) return;
  event.preventDefault();
  void uploadFileList(event.dataTransfer?.files);
}

function toggleSortDirection() {
  sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc";
}

function toggleRowMenu(item: DriveItem, event: MouseEvent) {
  event.stopPropagation();
  const id = rowKey(item);
  rowMenuId.value = rowMenuId.value === id ? null : id;
}

function closeRowMenu() {
  rowMenuId.value = null;
}

function reconcileSelection() {
  if (checkedKeys.value.size > 0) {
    const visible = new Set(combinedItems.value.map(rowKey));
    checkedKeys.value = new Set([...checkedKeys.value].filter((key) => visible.has(key)));
  }
  if (!selected.value) return;
  const stillVisible = combinedItems.value.some(
    (item) => item.kind === selected.value?.kind && item.id === selected.value.id,
  );
  if (!stillVisible) selected.value = null;
}

function rowKey(item: DriveItem): string {
  return `${item.kind}:${item.id}`;
}

function itemName(item: DriveItem): string {
  return item.kind === "folder" ? item.folder.name : item.file.filename;
}

function itemUpdatedAt(item: DriveItem): string {
  return item.kind === "folder" ? item.folder.updatedAt : item.file.updatedAt;
}

function itemSize(item: DriveItem): number {
  return item.kind === "folder" ? 0 : item.file.size;
}

function itemTypeLabel(item: DriveItem): string {
  if (item.kind === "folder") return "Folder";
  if (/\.docx?$/i.test(item.file.filename)) return "Word document";
  if (item.file.mimeType.startsWith("video/")) return "Video";
  if (item.file.mimeType.startsWith("audio/")) return "Audio";
  return formatPreviewKind(item.file.previewKind);
}

function thumbnailUrl(item: DriveItem): string | null {
  if (item.kind !== "file" || item.file.previewKind !== "image") return null;
  if (failedThumbnails.value.has(item.id)) return null;
  // The etag changes with the contents, so a replaced picture is not shown from the browser's cache.
  return `${API_BASE}/files/${encodeURIComponent(item.id)}/thumbnail?v=${encodeURIComponent(item.file.etag || "")}`;
}

function markThumbnailFailed(fileId: string) {
  failedThumbnails.value = new Set(failedThumbnails.value).add(fileId);
}

function itemIcon(item: DriveItem): UiIconName {
  if (item.kind === "folder") return "Folder";
  if (item.file.previewKind === "image") return "Image";
  if (item.file.mimeType.startsWith("video/")) return "Video";
  if (item.file.mimeType.startsWith("audio/")) return "Music";
  if (item.file.previewKind === "pdf") return "FileText";
  if (item.file.previewKind === "spreadsheet" || item.file.previewKind === "csv") return "LayoutGrid";
  return "FileText";
}

function formatPreviewKind(kind: PreviewKind): string {
  if (kind === "download") return "File";
  if (kind === "pdf") return "PDF";
  if (kind === "csv") return "CSV";
  if (kind === "spreadsheet") return "Spreadsheet";
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 104857.6) / 10} MB`;
  return `${Math.round(bytes / 107374182.4) / 10} GB`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function contentUrl(file: DriveFile, download = false): string {
  return `${API_BASE}/files/${encodeURIComponent(file.id)}/content${download ? "?download=1" : ""}`;
}

function apiErrorMessage(errorValue: unknown, fallback: string): string {
  if (errorValue instanceof ApiError) return errorValue.message;
  if (errorValue instanceof Error) return errorValue.message;
  return fallback;
}
</script>

<template>
  <main class="files-page">
    <AppPageBar title="Files">
      <template v-if="r2Available" #leading>
        <Button
          color="ghost"
          shape="soft"
          size="large"
          icon-only
          type="button"
          :aria-label="uploadBusy ? 'Uploading' : 'Upload files'"
          :title="uploadBusy ? 'Uploading' : 'Upload files'"
          :disabled="uploadBusy"
          @click="triggerUpload"
        >
          <UiIcon name="Upload" :size="20" aria-hidden="true" />
        </Button>
      </template>
    </AppPageBar>

    <input
      ref="uploadInput"
      class="files-hidden-input"
      type="file"
      multiple
      @change="handleUploadInput"
    />

    <PageLoading v-if="loading" label="Loading files..." />

    <section v-else-if="!r2Available" class="files-empty-setup">
      <div class="files-empty-setup__icon" aria-hidden="true">📂</div>
      <h1>Files need storage</h1>
      <Button color="primary" shape="soft" size="medium" to="/account?section=storage">
        Configure storage
      </Button>
    </section>

    <section
      v-else
      class="files-workspace"
      :class="{ 'is-drop-active': dropActive }"
      @dragenter="handleWorkspaceDragOver"
      @dragover="handleWorkspaceDragOver"
      @dragleave="dropActive = false"
      @drop="handleDrop"
    >
      <div v-if="error || uploadProgress" class="files-status-line" aria-live="polite">
        <p v-if="error" class="files-status-line__error" role="alert">{{ error }}</p>
        <div v-else-if="uploadProgress" class="files-upload-progress" role="status">
          <span>
            Uploading {{ uploadProgress.filename }} · {{ uploadProgress.percent }}%
          </span>
          <progress :value="uploadProgress.percent" max="100">
            {{ uploadProgress.percent }}%
          </progress>
        </div>
      </div>

      <div
        class="files-body"
        :class="{ 'files-body--preview-open': selectedFile, 'is-resizing': treeResizing }"
        :style="{ '--files-tree-width': `${treeWidth}px` }"
      >
        <aside class="files-tree" aria-label="Folders">
          <div class="files-tree__scroll">
          <button
            type="button"
            class="files-tree__row"
            :class="{
              'is-active': currentFolderId === null && !trashOpen,
              'is-drop-target': dropTargetKey === 'root',
            }"
            @click="openFolder(null)"
            @dragover="handleFolderDragOver($event, null)"
            @dragleave="handleFolderDragLeave(null)"
            @drop="handleFolderDrop($event, null)"
          >
            <UiIcon name="Folder" :size="16" aria-hidden="true" />
            <span>Files</span>
          </button>
          <div
            v-for="row in treeRows"
            :key="row.folder.id"
            class="files-tree__item"
            :style="{ '--folder-depth': String(row.depth) }"
          >
            <button
              v-if="row.hasChildren"
              type="button"
              class="files-tree__toggle"
              :class="{ 'is-open': row.expanded }"
              :aria-label="`${row.expanded ? 'Close' : 'Open'} ${row.folder.name}`"
              :aria-expanded="row.expanded"
              @click="toggleExpanded(row.folder.id)"
            >
              <UiIcon name="ChevronRight" :size="14" aria-hidden="true" />
            </button>
            <span v-else class="files-tree__toggle" aria-hidden="true" />
            <button
              type="button"
              class="files-tree__row"
              :class="{
                'is-active': currentFolderId === row.folder.id && !trashOpen,
                'is-drop-target': dropTargetKey === row.folder.id,
              }"
              :title="row.folder.name"
              @click="openFolder(row.folder.id)"
              @dblclick="row.hasChildren && toggleExpanded(row.folder.id)"
              @dragover="handleFolderDragOver($event, row.folder.id)"
              @dragleave="handleFolderDragLeave(row.folder.id)"
              @drop="handleFolderDrop($event, row.folder.id)"
            >
              <UiIcon :name="row.expanded ? 'FolderOpen' : 'Folder'" :size="16" aria-hidden="true" />
              <span>{{ row.folder.name }}</span>
            </button>
          </div>
          </div>
          <button
            type="button"
            class="files-tree__row files-tree__trash"
            :class="{ 'is-active': trashOpen }"
            @click="openTrash"
          >
            <UiIcon name="Trash2" :size="16" aria-hidden="true" />
            <span>Trash</span>
          </button>
          <button
            type="button"
            class="files-tree__resize"
            :class="{ 'is-active': treeResizing }"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize folders"
            :aria-valuenow="treeWidth"
            :aria-valuemin="TREE_MIN_WIDTH"
            :aria-valuemax="TREE_MAX_WIDTH"
            title="Drag to resize · double-click to reset"
            @pointerdown="startTreeResize"
            @dblclick="setTreeWidth(TREE_DEFAULT_WIDTH)"
            @keydown="resizeTreeByKey"
          />
        </aside>

        <section v-if="trashOpen" class="files-list-panel files-list-panel--wide" aria-label="Trash">
          <div class="files-list-controls">
            <div class="files-path">
              <button
                type="button"
                class="files-icon-button files-trash__back"
                aria-label="Back to Files"
                title="Back to Files"
                @click="openFolder(currentFolderId)"
              >
                <UiIcon name="ArrowLeft" :size="16" aria-hidden="true" />
              </button>
              <strong>Trash</strong>
              <div class="files-list-controls__meta">
                <span>Deleted for good after {{ trashRetentionDays }} days</span>
                <PageLoading v-if="trashLoading" label="Loading Trash" />
              </div>
            </div>
            <Button
              v-if="trashItems.length"
              color="danger"
              shape="soft"
              size="compact"
              type="button"
              :disabled="actionBusy"
              @click="openEmptyTrashDialog"
            >
              Empty Trash
            </Button>
          </div>
          <div v-if="!trashItems.length && !trashLoading" class="files-folder-empty">
            <UiIcon name="Trash2" :size="28" aria-hidden="true" />
            <h2>Trash is empty</h2>
            <p>
              Deleted files and folders wait here for {{ trashRetentionDays }} days, so you can
              bring them back.
            </p>
          </div>
          <ul v-else class="files-trash">
            <li v-for="item in trashItems" :key="rowKey(item)" class="files-trash__row">
              <UiIcon :name="itemIcon(item)" :size="18" aria-hidden="true" />
              <div class="files-trash__name">
                <strong :title="itemName(item)">{{ itemName(item) }}</strong>
                <span>
                  {{ itemTypeLabel(item) }}
                  <template v-if="item.kind === 'file'"> · {{ formatBytes(item.file.size) }}</template>
                  · {{ trashedLabel(item) }}
                </span>
              </div>
              <Button
                color="outline"
                shape="soft"
                size="compact"
                type="button"
                :disabled="actionBusy"
                @click="restoreItem(item)"
              >
                Restore
              </Button>
              <button
                type="button"
                class="files-icon-button files-icon-button--danger"
                :aria-label="`Delete ${itemName(item)} for good`"
                title="Delete for good"
                :disabled="actionBusy"
                @click="openPurgeDialog(item)"
              >
                <UiIcon name="Trash2" :size="16" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </section>

        <section v-else class="files-list-panel" aria-label="Current folder">
          <div class="files-tools">
            <form class="files-search" role="search" @submit.prevent="loadItems">
              <UiIcon name="Search" :size="16" aria-hidden="true" />
              <label class="sr-only" for="files-search-input">Search files</label>
              <input
                id="files-search-input"
                v-model="searchQuery"
                type="search"
                placeholder="Search"
              />
            </form>
            <Button
              color="outline"
              shape="soft"
              size="compact"
              type="button"
              aria-label="New folder"
              @click="openNewFolderDialog"
            >
              <template #icon>
                <UiIcon name="FolderPlus" :size="15" aria-hidden="true" />
              </template>
              <span class="files-control-label">New folder</span>
            </Button>
            <Button
              color="outline"
              shape="soft"
              size="compact"
              type="button"
              aria-label="New doc"
              :disabled="uploadBusy"
              @click="() => createDoc()"
            >
              <template #icon>
                <UiIcon name="FileText" :size="15" aria-hidden="true" />
              </template>
              <span class="files-control-label">New doc</span>
            </Button>
            <Button
              color="outline"
              shape="soft"
              size="compact"
              type="button"
              aria-label="New sheet"
              :disabled="uploadBusy"
              @click="() => createSheet()"
            >
              <template #icon>
                <UiIcon name="LayoutGrid" :size="15" aria-hidden="true" />
              </template>
              <span class="files-control-label">New sheet</span>
            </Button>
            <button
              type="button"
              class="files-icon-button files-tools__trash"
              aria-label="Trash"
              title="Trash"
              @click="openTrash"
            >
              <UiIcon name="Trash2" :size="16" aria-hidden="true" />
            </button>
          </div>
          <div v-if="checkedCount > 0" class="files-list-controls files-selection-bar">
            <div class="files-path">
              <button
                type="button"
                class="files-icon-button"
                aria-label="Clear selection"
                title="Clear selection"
                @click="clearChecked"
              >
                <UiIcon name="X" :size="16" aria-hidden="true" />
              </button>
              <strong aria-live="polite">{{ checkedCount }} selected</strong>
              <button
                v-if="!allChecked"
                type="button"
                class="files-text-button"
                @click="toggleAllChecked"
              >
                Select all
              </button>
            </div>
            <div class="files-list-controls__sort">
              <Button
                color="outline"
                shape="soft"
                size="compact"
                type="button"
                :disabled="actionBusy"
                @click="openMoveDialog(checkedItems)"
              >
                <template #icon>
                  <UiIcon name="Folder" :size="15" aria-hidden="true" />
                </template>
                Move
              </Button>
              <Button
                color="danger"
                shape="soft"
                size="compact"
                type="button"
                :disabled="actionBusy"
                @click="openDeleteDialog(checkedItems)"
              >
                <template #icon>
                  <UiIcon name="Trash2" :size="15" aria-hidden="true" />
                </template>
                Delete
              </Button>
            </div>
          </div>

          <div v-else class="files-list-controls">
            <div class="files-path">
              <nav class="files-breadcrumbs" aria-label="Folder path">
                <ol>
                  <li>
                    <button
                      v-if="currentFolderId"
                      type="button"
                      :class="{ 'is-drop-target': dropTargetKey === 'root' }"
                      @click="openFolder(null)"
                      @dragover="handleFolderDragOver($event, null)"
                      @dragleave="handleFolderDragLeave(null)"
                      @drop="handleFolderDrop($event, null)"
                    >
                      Files
                    </button>
                    <span v-else aria-current="page">Files</span>
                  </li>
                  <li v-for="(crumb, index) in breadcrumbs" :key="crumb.id">
                    <UiIcon name="ChevronRight" :size="14" aria-hidden="true" />
                    <span v-if="index === breadcrumbs.length - 1" aria-current="page">
                      {{ crumb.name }}
                    </span>
                    <button
                      v-else
                      type="button"
                      :class="{ 'is-drop-target': dropTargetKey === crumb.id }"
                      @click="openFolder(crumb.id)"
                      @dragover="handleFolderDragOver($event, crumb.id)"
                      @dragleave="handleFolderDragLeave(crumb.id)"
                      @drop="handleFolderDrop($event, crumb.id)"
                    >
                      {{ crumb.name }}
                    </button>
                  </li>
                </ol>
              </nav>
              <div class="files-list-controls__meta">
                <span>{{ sortedItems.length }} {{ sortedItems.length === 1 ? "item" : "items" }}</span>
                <span v-if="isSearching">Search: {{ searchQuery.trim() }}</span>
                <PageLoading v-if="itemsLoading" label="Refreshing files" />
              </div>
            </div>
            <div class="files-list-controls__sort">
              <label for="files-sort-select">Sort</label>
              <select id="files-sort-select" v-model="sortKey">
                <option value="name">Name</option>
                <option value="modified">Modified</option>
                <option value="size">Size</option>
              </select>
              <button
                type="button"
                class="files-icon-button"
                :aria-label="sortDirection === 'asc' ? 'Sort ascending' : 'Sort descending'"
                :title="sortDirection === 'asc' ? 'Sort ascending' : 'Sort descending'"
                @click="toggleSortDirection"
              >
                <UiIcon
                  :name="sortDirection === 'asc' ? 'ArrowUp' : 'ArrowDown'"
                  :size="16"
                  aria-hidden="true"
                />
              </button>
              <div class="files-view-toggle" role="group" aria-label="View">
                <button
                  type="button"
                  class="files-icon-button"
                  :class="{ 'is-active': viewMode === 'list' }"
                  aria-label="List view"
                  title="List view"
                  :aria-pressed="viewMode === 'list'"
                  @click="viewMode = 'list'"
                >
                  <UiIcon name="List" :size="16" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="files-icon-button"
                  :class="{ 'is-active': viewMode === 'grid' }"
                  aria-label="Grid view"
                  title="Grid view"
                  :aria-pressed="viewMode === 'grid'"
                  @click="viewMode = 'grid'"
                >
                  <UiIcon name="LayoutGrid" :size="16" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div v-if="!hasItems && !itemsLoading" class="files-folder-empty">
            <UiIcon name="Folder" :size="28" aria-hidden="true" />
            <h2>{{ isSearching ? "No matching files" : "This folder is empty" }}</h2>
            <p>
              {{
                isSearching
                  ? "Try a different search or clear the field."
                  : "Drop files here, upload from your computer, or create a folder."
              }}
            </p>
          </div>

          <div
            v-else
            class="files-list"
            :class="{ 'files-list--grid': viewMode === 'grid', 'is-selecting': checkedCount > 0 }"
            role="listbox"
            aria-label="Files and folders"
            aria-multiselectable="true"
            @keydown="handleListKeydown"
          >
            <div class="files-list__header">
              <label class="files-row__check">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  :checked="allChecked"
                  :indeterminate.prop="checkedCount > 0 && !allChecked"
                  @change="toggleAllChecked"
                />
              </label>
              <span>Name</span>
              <span>Type</span>
              <span>Size</span>
              <span>Modified</span>
              <span />
            </div>
            <div
              v-for="(item, index) in sortedItems"
              :key="rowKey(item)"
              class="files-row"
              :class="{
                'is-selected': selected?.kind === item.kind && selected?.id === item.id,
                'is-checked': checkedKeys.has(rowKey(item)),
                'is-dragging': draggingKeys.includes(rowKey(item)),
                'is-drop-target': item.kind === 'folder' && dropTargetKey === item.id,
                'files-row--folder': item.kind === 'folder',
              }"
              role="option"
              tabindex="0"
              draggable="true"
              :aria-selected="
                checkedKeys.has(rowKey(item)) ||
                (selected?.kind === item.kind && selected?.id === item.id)
              "
              @click="handleRowClick($event, item, index)"
              @keydown="handleRowKeydown($event, item)"
              @dragstart="handleItemDragStart($event, item)"
              @dragend="handleItemDragEnd"
              @dragover="item.kind === 'folder' && handleFolderDragOver($event, item.id)"
              @dragleave="item.kind === 'folder' && handleFolderDragLeave(item.id)"
              @drop="item.kind === 'folder' && handleFolderDrop($event, item.id)"
            >
              <label class="files-row__check" @click.stop>
                <input
                  type="checkbox"
                  :aria-label="`Select ${itemName(item)}`"
                  :checked="checkedKeys.has(rowKey(item))"
                  @click="checkItem(item, index, $event.shiftKey)"
                />
              </label>
              <div class="files-row__name">
                <span class="files-thumb" aria-hidden="true">
                  <img
                    v-if="thumbnailUrl(item)"
                    :src="thumbnailUrl(item) || undefined"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    @error="markThumbnailFailed(item.id)"
                  />
                  <UiIcon v-else :name="itemIcon(item)" :size="viewMode === 'grid' ? 30 : 18" />
                </span>
                <span class="files-row__label" :title="itemName(item)">
                  {{ itemName(item) }}
                  <small v-if="isSearching && folderNames.get(itemFolderId(item) || '')" class="files-row__where">
                    in {{ folderNames.get(itemFolderId(item) || "") }}
                  </small>
                </span>
              </div>
              <span class="files-row__type">{{ itemTypeLabel(item) }}</span>
              <span class="files-row__size">
                {{ item.kind === "folder" ? "-" : formatBytes(item.file.size) }}
              </span>
              <span class="files-row__modified">{{ formatDate(itemUpdatedAt(item)) }}</span>
              <div class="files-row__actions">
                <button
                  type="button"
                  class="files-icon-button"
                  aria-label="Open item actions"
                  title="Actions"
                  aria-haspopup="menu"
                  :aria-expanded="rowMenuId === rowKey(item)"
                  @click="toggleRowMenu(item, $event)"
                >
                  <UiIcon name="Ellipsis" :size="16" aria-hidden="true" />
                </button>
                <div
                  v-if="rowMenuId === rowKey(item)"
                  class="files-menu"
                  role="menu"
                  @click.stop
                >
                  <button
                    v-if="item.kind === 'file'"
                    type="button"
                    role="menuitem"
                    @click="selectItem(item)"
                  >
                    <UiIcon name="Eye" :size="14" aria-hidden="true" />
                    Preview
                  </button>
                  <a
                    v-if="item.kind === 'file'"
                    role="menuitem"
                    :href="contentUrl(item.file, true)"
                  >
                    <UiIcon name="Download" :size="14" aria-hidden="true" />
                    Download
                  </a>
                  <button type="button" role="menuitem" @click="openRenameDialog(item)">
                    <UiIcon name="Pencil" :size="14" aria-hidden="true" />
                    Rename
                  </button>
                  <button type="button" role="menuitem" @click="openMoveDialog(item)">
                    <UiIcon name="Folder" :size="14" aria-hidden="true" />
                    Move
                  </button>
                  <button
                    type="button"
                    class="is-danger"
                    role="menuitem"
                    @click="openDeleteDialog(item)"
                  >
                    <UiIcon name="Trash2" :size="14" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <FilePreviewPane
          v-if="selectedFile && selectedItem && !trashOpen"
          class="files-preview"
          :file="selectedFile"
          :icon="itemIcon(selectedItem)"
          :type-label="itemTypeLabel(selectedItem)"
          :modified="formatDate(selectedFile.updatedAt)"
          :size-label="formatBytes(selectedFile.size)"
          @close="closePreview"
          @rename="() => openRenameDialog()"
          @delete="() => openDeleteDialog()"
          :edit-file-id="editFileId"
          @saved="replaceFile"
          @convert="(doc) => createDoc(doc.filename, doc.markdown)"
          @edit-opened="editFileId = null"
        />
        <aside v-else-if="!trashOpen" class="files-preview" aria-label="Selected file details">
          <div v-if="selectedFolder" class="files-preview__empty">
            <UiIcon name="Folder" :size="44" aria-hidden="true" />
            <p>{{ selectedFolder.name }}</p>
            <Button
              color="outline"
              shape="soft"
              size="compact"
              type="button"
              @click="openFolder(selectedFolder.id)"
            >
              Open folder
            </Button>
          </div>
          <div v-else class="files-preview__empty">
            <UiIcon name="Eye" :size="42" aria-hidden="true" />
            <p>Select a file to preview it.</p>
          </div>
        </aside>
      </div>

      <div class="files-drop-overlay" aria-hidden="true">
        <UiIcon name="Upload" :size="32" />
        <span>Drop files to upload</span>
      </div>
    </section>

    <div
      v-if="dialogMode"
      class="files-dialog-backdrop"
      role="presentation"
      @click.self="closeDialog"
    >
      <form
        class="files-dialog"
        role="dialog"
        aria-modal="true"
        @submit.prevent="submitDialog"
        @keydown.esc.prevent="closeDialog"
      >
        <header class="files-dialog__header">
          <h2>{{ dialogTitle }}</h2>
          <button
            type="button"
            class="files-icon-button"
            aria-label="Close dialog"
            @click="closeDialog"
          >
            <UiIcon name="X" :size="16" aria-hidden="true" />
          </button>
        </header>

        <label v-if="dialogMode === 'new-folder' || dialogMode === 'rename'" class="files-field">
          <span>{{ dialogMode === "new-folder" ? "Folder name" : "Name" }}</span>
          <input v-model="dialogName" type="text" autocomplete="off" />
        </label>

        <label v-if="dialogMode === 'move'" class="files-field">
          <span>Destination</span>
          <select v-model="dialogFolderId">
            <option :value="null">Files</option>
            <option v-for="folder in folderOptions" :key="folder.id" :value="folder.id">
              {{ folder.path }}
            </option>
          </select>
        </label>

        <p v-if="dialogMode === 'delete'" class="files-dialog__copy">
          This moves {{ dialogItems.length === 1 ? "it" : "them" }} to Trash. You can restore
          {{ dialogItems.length === 1 ? "it" : "them" }} from there for {{ trashRetentionDays }} days.
        </p>
        <p v-if="dialogMode === 'purge'" class="files-dialog__copy">
          This deletes it for good{{ dialogItem?.kind === "folder" ? ", with everything in it" : "" }}.
          It cannot be undone.
        </p>
        <p v-if="dialogMode === 'empty-trash'" class="files-dialog__copy">
          Everything in Trash will be deleted for good. This cannot be undone.
        </p>

        <footer class="files-dialog__actions">
          <Button color="ghost" shape="soft" size="compact" type="button" @click="closeDialog">
            Cancel
          </Button>
          <Button
            :color="
              dialogMode === 'delete' || dialogMode === 'purge' || dialogMode === 'empty-trash'
                ? 'danger'
                : 'primary'
            "
            shape="soft"
            size="compact"
            type="submit"
            :disabled="dialogSubmitDisabled"
          >
            {{ actionBusy ? "Working" : dialogSubmitLabel }}
          </Button>
        </footer>
      </form>
    </div>

    <div
      v-if="uploadConflict"
      class="files-dialog-backdrop"
      role="presentation"
      @click.self="resolveUploadConflict(null)"
    >
      <div
        class="files-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="A file with this name is already here"
        @keydown.esc.prevent="resolveUploadConflict(null)"
      >
        <header class="files-dialog__header">
          <h2>
            {{
              uploadConflict.names.length === 1
                ? `${uploadConflict.names[0]} is already here`
                : `${uploadConflict.names.length} of these files are already here`
            }}
          </h2>
          <button
            type="button"
            class="files-icon-button"
            aria-label="Close dialog"
            @click="resolveUploadConflict(null)"
          >
            <UiIcon name="X" :size="16" aria-hidden="true" />
          </button>
        </header>
        <p class="files-dialog__copy">
          Replace keeps the old {{ uploadConflict.names.length === 1 ? "file" : "files" }} as an earlier
          version you can restore. Keep both adds the upload under a new name.
        </p>
        <footer class="files-dialog__actions">
          <Button color="ghost" shape="soft" size="compact" type="button" @click="resolveUploadConflict(null)">
            Cancel
          </Button>
          <Button color="outline" shape="soft" size="compact" type="button" @click="resolveUploadConflict('rename')">
            Keep both
          </Button>
          <Button color="primary" shape="soft" size="compact" type="button" @click="resolveUploadConflict('replace')">
            Replace
          </Button>
        </footer>
      </div>
    </div>
  </main>
</template>

<style scoped>
.files-page {
  min-height: 100%;
  background: var(--ui-bg, var(--color-bg));
  color: var(--ui-text, var(--color-text));
}

.files-hidden-input {
  display: none;
}

.files-empty-setup {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  align-content: center;
  gap: 14px;
  padding: 32px;
  text-align: center;
}

.files-empty-setup {
  max-width: 520px;
  margin: 0 auto;
}

.files-empty-setup__icon {
  font-size: 42px;
  line-height: 1;
}

.files-empty-setup h1,
.files-folder-empty h2,
.files-preview h2,
.files-dialog h2 {
  margin: 0;
  font-size: 20px;
  line-height: 1.2;
  letter-spacing: 0;
}

.files-folder-empty p,
.files-preview__empty p,
.files-dialog__copy {
  max-width: 58ch;
  margin: 0;
  color: var(--ui-text-muted, var(--color-text-muted));
  line-height: 1.5;
}

.files-workspace {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: calc(100dvh - var(--app-topbar-height));
  overflow: hidden;
}

/* Search and New folder sit at the top of the list, not in the header. */
.files-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 0;
}

.files-tools :deep(.me3-btn) {
  min-height: 44px;
}

.files-search {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 10px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text-muted, var(--color-text-muted));
}

.files-search input {
  min-width: 0;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--ui-text, var(--color-text));
  font: inherit;
  font-size: 14px;
  outline: none;
}

.files-status-line {
  padding: 8px 16px 0;
}

.files-status-line p {
  margin: 0;
  font-size: 13px;
}

.files-status-line__error {
  color: #dc2626;
}

.files-upload-progress {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(120px, 280px);
  align-items: center;
  gap: 12px;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 13px;
}

.files-upload-progress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--ui-accent, var(--color-accent));
}

.files-body {
  display: grid;
  grid-template-columns: var(--files-tree-width, 220px) minmax(0, 1fr) minmax(260px, 330px);
  flex: 1;
  min-height: 0;
}

.files-body.is-resizing {
  cursor: col-resize;
  user-select: none;
}

.files-tree {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--ui-border, var(--color-border));
  background: var(--ui-surface, var(--color-bg));
}

.files-tree__scroll {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
  padding: 14px 10px;
  overflow: auto;
}

.files-tree__item {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  min-width: 0;
  padding-left: calc(max(0, var(--folder-depth, 1) - 1) * 14px);
}

.files-tree__toggle {
  display: grid;
  flex: 0 0 22px;
  place-items: center;
  width: 22px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: var(--ui-text-muted, var(--color-text-muted));
}

button.files-tree__toggle {
  cursor: pointer;
}

button.files-tree__toggle:hover,
button.files-tree__toggle:focus-visible {
  color: var(--ui-accent, var(--color-accent));
}

.files-tree__toggle :deep(svg) {
  transition: transform 0.12s ease;
}

.files-tree__toggle.is-open :deep(svg) {
  transform: rotate(90deg);
}

.files-tree__row {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 8px;
  min-width: 0;
  min-height: 34px;
  padding: 0 10px;
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: var(--ui-text, var(--color-text));
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}

.files-tree__item .files-tree__row {
  flex: 1;
  padding-left: 6px;
}

.files-tree__trash {
  margin: 0 10px 10px;
  border-top: 1px solid var(--ui-border, var(--color-border));
  border-radius: 0 0 var(--ui-radius-sm, 6px) var(--ui-radius-sm, 6px);
  padding-top: 4px;
  min-height: 42px;
}

/* Drag the tree's right edge to resize it; double-click puts it back. */
.files-tree__resize {
  position: absolute;
  top: 0;
  right: -5px;
  z-index: 5;
  width: 9px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: col-resize;
  touch-action: none;
}

.files-tree__resize::after {
  content: "";
  position: absolute;
  inset: 0 3px;
  background: transparent;
  transition: background 0.12s ease;
}

.files-tree__resize:hover::after,
.files-tree__resize:focus-visible::after,
.files-tree__resize.is-active::after {
  background: var(--ui-accent, var(--color-accent));
}

.files-tree__resize:focus-visible {
  outline: none;
}

.files-tools .files-tools__trash {
  display: none;
  width: 44px;
  height: 44px;
}

.files-trash {
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.files-trash__row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  color: var(--ui-text-muted, var(--color-text-muted));
}

.files-trash__name {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
  font-size: 12px;
}

.files-trash__name strong {
  overflow: hidden;
  color: var(--ui-text, var(--color-text));
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.files-path .files-trash__back {
  display: none;
}

.files-row__where {
  margin-left: 6px;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
  font-weight: 400;
}

.files-tree__row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.files-tree__row.is-drop-target,
.files-breadcrumbs button.is-drop-target,
.files-row.is-drop-target {
  outline: 2px solid var(--ui-accent, var(--color-accent));
  outline-offset: -2px;
  background: var(--ui-accent-soft, var(--color-bg-subtle));
}

.files-tree__row:hover,
.files-tree__row:focus-visible,
.files-tree__row.is-active {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
  color: var(--ui-accent, var(--color-accent));
}

.files-list-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--ui-bg, var(--color-bg));
}

/* Trash has no preview pane, so its list takes that space too. */
.files-list-panel--wide {
  grid-column: 2 / -1;
}

.files-list-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
}

.files-path {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.files-breadcrumbs {
  min-width: 0;
}

.files-breadcrumbs ol {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}

.files-breadcrumbs li {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  color: var(--ui-text-muted, var(--color-text-muted));
}

.files-breadcrumbs li:last-child {
  flex-shrink: 1;
}

.files-breadcrumbs button,
.files-breadcrumbs span {
  max-width: 22ch;
  padding: 4px 6px;
  overflow: hidden;
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.files-breadcrumbs button {
  cursor: pointer;
}

.files-breadcrumbs button:hover,
.files-breadcrumbs button:focus-visible {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
  color: var(--ui-accent, var(--color-accent));
}

.files-breadcrumbs [aria-current="page"] {
  color: var(--ui-text, var(--color-text));
  font-weight: 650;
}

.files-selection-bar {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
}

.files-selection-bar strong {
  font-size: 14px;
}

.files-text-button {
  padding: 4px 6px;
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: var(--ui-accent, var(--color-accent));
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.files-text-button:hover,
.files-text-button:focus-visible {
  text-decoration: underline;
}

.files-list-controls__meta {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  gap: 10px;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 13px;
}

.files-list-controls__sort {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ui-text-muted, var(--color-text-muted));
}

.files-list-controls__sort select,
.files-field input,
.files-field select {
  height: 34px;
  min-width: 0;
  padding: 0 10px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text, var(--color-text));
  font: inherit;
}

.files-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  color: var(--ui-text, var(--color-text));
  text-decoration: none;
}

button.files-icon-button {
  font: inherit;
  cursor: pointer;
}

.files-icon-button:hover,
.files-icon-button:focus-visible {
  border-color: var(--ui-accent, var(--color-accent));
  color: var(--ui-accent, var(--color-accent));
}

.files-icon-button--danger:hover,
.files-icon-button--danger:focus-visible {
  border-color: #dc2626;
  color: #dc2626;
}

.files-icon-button {
  flex-shrink: 0;
}

.files-view-toggle {
  display: flex;
  gap: 4px;
}

.files-view-toggle .is-active {
  border-color: transparent;
  background: var(--ui-accent-soft, var(--color-bg-subtle));
  color: var(--ui-accent, var(--color-accent));
}

.files-list {
  min-height: 0;
  overflow: auto;
}

.files-list__header,
.files-row {
  display: grid;
  grid-template-columns:
    20px minmax(220px, 1fr) minmax(90px, 120px) 88px minmax(120px, 150px)
    42px;
  gap: 10px;
  align-items: center;
  min-height: 46px;
  padding: 0 12px;
}

.files-list__header {
  position: sticky;
  top: 0;
  z-index: 2;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  background: var(--ui-bg, var(--color-bg));
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 12px;
  font-weight: 700;
}

.files-row {
  position: relative;
  border-bottom: 1px solid var(--ui-border, var(--color-border));
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 13px;
  cursor: pointer;
}

.files-row:hover,
.files-row:focus-visible,
.files-row.is-selected {
  background: var(--ui-surface-muted, var(--color-bg-subtle));
}

.files-row.is-checked {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
}

.files-row.is-dragging {
  opacity: 0.45;
}

.files-row__check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  cursor: pointer;
}

.files-row__check input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--ui-accent, var(--color-accent));
  cursor: pointer;
}

.files-row:focus-visible {
  outline: 2px solid var(--ui-accent, var(--color-accent));
  outline-offset: -2px;
}

.files-row__name {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
  color: var(--ui-text, var(--color-text));
  font-weight: 650;
}

.files-row__label,
.files-row > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.files-thumb {
  display: grid;
  flex: 0 0 32px;
  place-items: center;
  width: 32px;
  height: 32px;
  overflow: hidden;
  border-radius: var(--ui-radius-sm, 6px);
}

.files-thumb img {
  width: 100%;
  height: 100%;
  background: var(--ui-surface-muted, var(--color-bg-subtle));
  object-fit: cover;
}

.files-list--grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  align-content: start;
  gap: 10px;
  padding: 10px;
}

.files-list--grid .files-list__header,
.files-list--grid .files-row__type,
.files-list--grid .files-row__modified {
  display: none;
}

/* A card is the picture with one caption line; its controls float over the picture. */
.files-list--grid .files-row {
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 8px;
  align-items: baseline;
  min-height: 0;
  padding: 6px 6px 8px;
  border: none;
  border-radius: var(--ui-radius-md, 8px);
}

.files-list--grid .files-row.is-checked {
  background: var(--ui-accent-soft, var(--color-bg-subtle));
}

.files-list--grid .files-row.is-selected .files-thumb,
.files-list--grid .files-row.is-checked .files-thumb {
  outline: 2px solid var(--ui-accent, var(--color-accent));
  outline-offset: -2px;
}

.files-list--grid .files-row__name {
  display: contents;
}

.files-list--grid .files-thumb {
  grid-column: 1 / -1;
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
  background: var(--ui-surface-muted, var(--color-bg-subtle));
  color: var(--ui-text-muted, var(--color-text-muted));
}

.files-list--grid .files-row__label {
  padding-left: 2px;
  color: var(--ui-text, var(--color-text));
  font-weight: 650;
}

.files-list--grid .files-row__size {
  padding-right: 2px;
  font-size: 11px;
}

.files-list--grid .files-row--folder .files-row__size {
  display: none;
}

.files-list--grid .files-row__check,
.files-list--grid .files-row__actions {
  position: absolute;
  top: 12px;
  z-index: 1;
  opacity: 0;
}

.files-list--grid .files-row__check {
  left: 12px;
  width: 26px;
  height: 26px;
}

.files-list--grid .files-row__actions {
  right: 12px;
}

.files-list--grid .files-row__check,
.files-list--grid .files-row__actions .files-icon-button {
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: color-mix(in oklab, var(--ui-surface, var(--color-bg)), transparent 12%);
}

.files-list--grid .files-row__actions .files-icon-button {
  width: 26px;
  height: 26px;
}

.files-list--grid.is-selecting .files-row__check,
.files-list--grid .files-row:hover .files-row__check,
.files-list--grid .files-row:focus-within .files-row__check,
.files-list--grid .files-row:hover .files-row__actions,
.files-list--grid .files-row:focus-within .files-row__actions,
.files-list--grid .files-row__actions:has([aria-expanded="true"]) {
  opacity: 1;
}

@media (hover: none) {
  .files-list--grid .files-row__check,
  .files-list--grid .files-row__actions {
    opacity: 1;
  }
}

.files-row__actions {
  position: relative;
  display: flex;
  justify-content: flex-end;
}

.files-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 6;
  display: grid;
  min-width: 150px;
  padding: 5px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-sm, 6px);
  background: var(--ui-surface, var(--color-bg));
  box-shadow: var(--ui-shadow-md, var(--shadow-soft));
}

.files-menu button,
.files-menu a {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 9px;
  border: none;
  border-radius: var(--ui-radius-sm, 6px);
  background: transparent;
  color: var(--ui-text, var(--color-text));
  font: inherit;
  font-size: 13px;
  text-decoration: none;
  cursor: pointer;
}

.files-menu button:hover,
.files-menu button:focus-visible,
.files-menu a:hover,
.files-menu a:focus-visible {
  background: var(--ui-surface-muted, var(--color-bg-subtle));
}

.files-menu .is-danger {
  color: #dc2626;
}

.files-folder-empty {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 10px;
  min-height: 320px;
  padding: 28px;
  text-align: center;
}

.files-preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--ui-border, var(--color-border));
  background: var(--ui-surface, var(--color-bg));
}

.files-preview__empty {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 12px;
  min-height: 230px;
  padding: 18px;
  text-align: center;
}

.files-drop-overlay {
  position: absolute;
  inset: 66px 16px 16px;
  z-index: 20;
  display: none;
  place-items: center;
  align-content: center;
  gap: 12px;
  border: 2px dashed var(--ui-accent, var(--color-accent));
  border-radius: var(--ui-radius-md, 8px);
  background: color-mix(in oklab, var(--ui-bg, var(--color-bg)), transparent 8%);
  color: var(--ui-accent, var(--color-accent));
  font-weight: 750;
  pointer-events: none;
}

.files-workspace.is-drop-active .files-drop-overlay {
  display: grid;
}

.files-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 20px;
  background: color-mix(in oklab, var(--ui-text, var(--color-text)), transparent 72%);
}

.files-dialog {
  display: grid;
  gap: 16px;
  width: min(420px, 100%);
  padding: 16px;
  border: 1px solid var(--ui-border, var(--color-border));
  border-radius: var(--ui-radius-md, 8px);
  background: var(--ui-surface, var(--color-bg));
  box-shadow: var(--ui-shadow-md, var(--shadow-soft));
}

.files-dialog__header,
.files-dialog__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.files-dialog__actions {
  justify-content: flex-end;
}

.files-field {
  display: grid;
  gap: 7px;
  color: var(--ui-text-muted, var(--color-text-muted));
  font-size: 13px;
}

.files-field input,
.files-field select {
  width: 100%;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 980px) {
  .files-body {
    grid-template-columns: 1fr;
    overflow: auto;
  }

  /* The breadcrumb and folder rows cover navigation on narrow screens. */
  .files-tree {
    display: none;
  }

  .files-list-panel--wide {
    grid-column: auto;
  }

  .files-tools .files-tools__trash,
  .files-path .files-trash__back {
    display: inline-flex;
  }

  .files-body:not(.files-body--preview-open) .files-preview {
    display: none;
  }

  .files-body--preview-open {
    overflow: hidden;
  }

  .files-body--preview-open .files-list-panel {
    display: none;
  }

  .files-preview {
    min-height: 320px;
    border-left: none;
    border-top: 1px solid var(--ui-border, var(--color-border));
  }

  .files-body--preview-open .files-preview {
    border-top: none;
  }
}

@media (max-width: 700px) {
  .files-upload-progress {
    grid-template-columns: 1fr;
    gap: 6px;
  }

  .files-list-controls {
    flex-wrap: wrap;
  }

  .files-list-controls__sort {
    margin-left: auto;
  }

  .files-list__header {
    display: none;
  }

  .files-list:not(.files-list--grid) .files-row {
    grid-template-columns: 24px minmax(0, 1fr) 42px;
    gap: 8px;
    min-height: 58px;
  }

  .files-list:not(.files-list--grid) .files-row > span {
    display: none;
  }

  .files-list:not(.files-list--grid) .files-row__actions {
    grid-column: 3;
    grid-row: 1;
  }

  .files-list:not(.files-list--grid) .files-thumb {
    flex-basis: 40px;
    width: 40px;
    height: 40px;
  }

  .files-list--grid {
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 10px;
    padding: 10px;
  }
}

@media (max-width: 560px) {
  .files-control-label {
    display: none;
  }
}
</style>
