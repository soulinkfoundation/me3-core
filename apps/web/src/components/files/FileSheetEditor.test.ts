import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileSheetEditor from "./FileSheetEditor.vue";
import { emptySheetBook, sheetBookToXlsx, xlsxToSheetBook, type SheetBook } from "../../utils/sheetWorkbook";

const univer = vi.hoisted(() => ({
  created: [] as unknown[],
  snapshot: null as unknown,
  listeners: [] as Array<() => void>,
  dispose: vi.fn(),
  toggleDarkMode: vi.fn(),
}));

vi.mock("../../api", () => ({ API_BASE: "/api" }));
vi.mock("../../composables/useTheme", () => ({ useTheme: () => ({ isDark: { value: true } }) }));
vi.mock("../../utils/sheetEngine", () => ({
  openSheetEngine: async (_container: HTMLElement, book: unknown, options: { dark: boolean }) => {
    univer.created.push(book);
    univer.toggleDarkMode(options.dark);
    return {
      snapshot: () => univer.snapshot ?? book,
      onChange: (listener: () => void) => void univer.listeners.push(listener),
      dispose: univer.dispose,
    };
  },
}));

const file = { id: "f1", filename: "budget.xlsx", etag: "etag-1" };
const fetchMock = vi.fn();

function book(cost: number): SheetBook {
  const data = emptySheetBook("budget.xlsx");
  data.sheets[data.sheetOrder[0]!]!.cellData = { 0: { 0: { v: "Tea" }, 1: { v: cost } } };
  return data;
}

async function mountEditor() {
  const bytes = await sheetBookToXlsx(book(3));
  fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") {
      return Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => bytes, text: async () => "" });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, file: { ...file, etag: "etag-2" } }) });
  });
  const wrapper = mount(FileSheetEditor, { props: { file }, attachTo: document.body });
  await vi.waitFor(() => expect(univer.created).toHaveLength(1));
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  univer.created = [];
  univer.snapshot = null;
  univer.listeners = [];
  univer.dispose.mockReset();
  univer.toggleDarkMode.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("Files sheet editor", () => {
  it("opens the workbook from the file, in the app's theme", async () => {
    const wrapper = await mountEditor();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/files/f1/content");
    const opened = univer.created[0] as SheetBook;
    expect(opened.sheets[opened.sheetOrder[0]!]!.cellData[0]![1]!.v).toBe(3);
    expect(univer.toggleDarkMode).toHaveBeenCalledWith(true);
    expect(wrapper.get('[data-action="save"]').attributes("disabled")).toBeDefined();
  });

  it("saves the workbook as an .xlsx file once something changed", async () => {
    const wrapper = await mountEditor();
    univer.snapshot = book(9);
    univer.listeners[0]!();
    await flushPromises();
    await wrapper.get('[data-action="save"]').trigger("click");
    await vi.waitFor(() => expect(wrapper.emitted("saved")).toHaveLength(1));

    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/files/f1/sheet");
    expect(init.method).toBe("PUT");
    expect(init.headers["If-Match"]).toBe("etag-1");
    const saved = await xlsxToSheetBook(init.body as ArrayBuffer);
    expect(saved.sheets[saved.sheetOrder[0]!]!.cellData[0]![1]!.v).toBe(9);
    expect(wrapper.emitted("saved")![0]).toEqual([{ ...file, etag: "etag-2" }]);
    expect(wrapper.text()).toContain("Saved");
  });

  it("asks before closing with unsaved changes, and tidies up", async () => {
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const wrapper = await mountEditor();
    univer.listeners[0]!();
    await flushPromises();
    await wrapper.get('[data-action="done"]').trigger("click");
    expect(wrapper.emitted("close")).toBeUndefined();
    await wrapper.get('[data-action="done"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    wrapper.unmount();
    expect(univer.dispose).toHaveBeenCalled();
  });

  it("says so when the file cannot be opened", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    const wrapper = mount(FileSheetEditor, { props: { file } });
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true));
    expect(univer.created).toHaveLength(0);
  });
});
