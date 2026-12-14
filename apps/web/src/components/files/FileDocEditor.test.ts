import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import FileDocEditor from "./FileDocEditor.vue";

vi.mock("../../api", () => ({ API_BASE: "/api" }));
vi.mock("../TiptapEditor.vue", () => ({
  default: defineComponent({
    name: "TiptapEditor",
    props: { modelValue: { type: String, default: "" }, textOnly: Boolean, variant: String },
    emits: ["update:modelValue"],
    setup: (props) => () => h("div", { class: "editor-stub", "data-html": props.modelValue }),
  }),
}));

const file = { id: "f1", filename: "Trip plan.md", etag: "etag-1" };
const fetchMock = vi.fn();

function reply(status: number, body: unknown) {
  return Promise.resolve({ ok: status < 400, status, json: async () => body });
}

function mountEditor(text = "# Trip\n\nPack bags") {
  return mount(FileDocEditor, { props: { file, text } });
}

async function type(wrapper: ReturnType<typeof mountEditor>, html: string) {
  wrapper.findComponent({ name: "TiptapEditor" }).vm.$emit("update:modelValue", html);
  await flushPromises();
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => reply(200, { ok: true, file: { ...file, etag: "etag-2" } }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Files doc editor", () => {
  it("opens the Markdown in a text-only editor", async () => {
    const wrapper = mountEditor();
    await flushPromises();
    const editor = wrapper.findComponent({ name: "TiptapEditor" });
    expect(editor.props("modelValue")).toContain("<h1>Trip</h1>");
    expect(editor.props("textOnly")).toBe(true);
  });

  it("saves nothing until something is written", async () => {
    const wrapper = mountEditor();
    await flushPromises();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).not.toHaveBeenCalled();
    wrapper.unmount();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("autosaves what is written as Markdown, as one editing session", async () => {
    const wrapper = mountEditor();
    await flushPromises();
    await type(wrapper, "<h1>Trip</h1><p>Pack bags and <strong>passport</strong></p>");
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/files/f1/content");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe("# Trip\n\nPack bags and **passport**");
    expect(init.headers["If-Match"]).toBe("etag-1");
    const session = init.headers["X-ME3-Edit-Session"];
    expect(session).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(wrapper.emitted("saved")).toEqual([[{ ...file, etag: "etag-2" }]]);
    expect(wrapper.text()).toContain("Saved");

    await type(wrapper, "<h1>Trip</h1><p>Pack bags</p><p>Go</p>");
    await vi.advanceTimersByTimeAsync(2000);
    const second = fetchMock.mock.calls[1]![1];
    expect(second.headers["If-Match"]).toBe("etag-2");
    expect(second.headers["X-ME3-Edit-Session"]).toBe(session);
  });

  it("saves what is still waiting before it closes", async () => {
    const wrapper = mountEditor();
    await flushPromises();
    await type(wrapper, "<p>Changed</p>");
    await wrapper.get('[data-action="done"]').trigger("click");
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1].body).toBe("Changed");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("stops saving and says so when the file changed somewhere else", async () => {
    fetchMock.mockImplementation(() => reply(409, { error: "This file was changed somewhere else." }));
    const wrapper = mountEditor();
    await flushPromises();
    await type(wrapper, "<p>Mine</p>");
    await vi.advanceTimersByTimeAsync(2000);
    expect(wrapper.get('[role="alert"]').text()).toContain("changed somewhere else");

    await type(wrapper, "<p>Mine again</p>");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Closing still works, and does not pretend the doc was saved.
    await wrapper.get('[data-action="done"]').trigger("click");
    await flushPromises();
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(wrapper.emitted("saved")).toBeUndefined();
  });

  it("hands the Markdown over to be edited as text", async () => {
    const wrapper = mountEditor();
    await flushPromises();
    await type(wrapper, "<p>Changed</p>");
    await wrapper.get('[data-action="as-text"]').trigger("click");
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted("editAsText")).toEqual([["Changed", "etag-2"]]);
  });
});
