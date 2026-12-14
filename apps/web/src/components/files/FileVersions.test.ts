import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FileVersions from "./FileVersions.vue";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), toastSuccess: vi.fn(), toastFromUnknown: vi.fn() }));
vi.mock("../../api", () => ({ API_BASE: "/api", api: { get: mocks.get, post: mocks.post, delete: mocks.delete } }));
vi.mock("../../composables/useAppToast", () => ({
  useAppToast: () => ({ toastSuccess: mocks.toastSuccess, toastFromUnknown: mocks.toastFromUnknown }),
}));

const versions = [
  { id: "v2", fileId: "f1", size: 2048, mimeType: "text/plain", savedAt: "2026-12-14 10:00:00" },
  { id: "v1", fileId: "f1", size: 12, mimeType: "text/plain", savedAt: "2026-12-13 09:00:00" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ ok: true, versions });
});

const mountList = () => mount(FileVersions, { props: { fileId: "f1", revision: "etag-1" } });

describe("file version history", () => {
  it("lists earlier versions with their size and a download link", async () => {
    const wrapper = mountList();
    await flushPromises();
    expect(mocks.get).toHaveBeenCalledWith("/files/f1/versions");
    const rows = wrapper.findAll("li");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("2 KB");
    expect(rows[1]!.text()).toContain("12 B");
    expect(rows[0]!.get("a").attributes("href")).toBe("/api/files/f1/versions/v2/content?download=1");
  });

  it("shows nothing for a file with no earlier versions", async () => {
    mocks.get.mockResolvedValue({ ok: true, versions: [] });
    const wrapper = mountList();
    await flushPromises();
    expect(wrapper.find("li").exists()).toBe(false);
    expect(wrapper.text()).toBe("");
  });

  it("restores a version, hands back the file and reloads the list", async () => {
    const file = { id: "f1", etag: "etag-2" };
    mocks.post.mockResolvedValue({ ok: true, file });
    const wrapper = mountList();
    await flushPromises();
    await wrapper.findAll("li")[1]!.get('[data-action="restore"]').trigger("click");
    await flushPromises();
    expect(mocks.post).toHaveBeenCalledWith("/files/f1/versions/v1/restore");
    expect(wrapper.emitted("restored")).toEqual([[file]]);
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("deletes a version only after the owner confirms", async () => {
    mocks.delete.mockResolvedValue({ ok: true, versionId: "v2" });
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const wrapper = mountList();
    await flushPromises();
    const remove = wrapper.findAll("li")[0]!.get('[data-action="delete"]');
    await remove.trigger("click");
    expect(mocks.delete).not.toHaveBeenCalled();
    await remove.trigger("click");
    await flushPromises();
    expect(mocks.delete).toHaveBeenCalledWith("/files/f1/versions/v2");
    expect(wrapper.findAll("li")).toHaveLength(1);
    expect(confirm).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("reloads when the file is saved again, and ignores a stale answer after switching files", async () => {
    let resolveOld!: (value: unknown) => void;
    mocks.get.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const wrapper = mountList();
    mocks.get.mockResolvedValue({ ok: true, versions: [] });
    await wrapper.setProps({ fileId: "f2" });
    await flushPromises();
    resolveOld({ ok: true, versions });
    await flushPromises();
    expect(wrapper.find("li").exists()).toBe(false);

    mocks.get.mockResolvedValue({ ok: true, versions });
    await wrapper.setProps({ revision: "etag-9" });
    await flushPromises();
    expect(mocks.get).toHaveBeenLastCalledWith("/files/f2/versions");
    expect(wrapper.findAll("li")).toHaveLength(2);
  });

  it("reports a failed restore and keeps the list", async () => {
    mocks.post.mockRejectedValue(new Error("Offline"));
    const wrapper = mountList();
    await flushPromises();
    await wrapper.findAll("li")[0]!.get('[data-action="restore"]').trigger("click");
    await flushPromises();
    expect(mocks.toastFromUnknown).toHaveBeenCalled();
    expect(wrapper.emitted("restored")).toBeUndefined();
    expect(wrapper.findAll("li")).toHaveLength(2);
  });
});
