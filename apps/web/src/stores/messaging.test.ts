import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Channel } from "stream-chat";
import { api } from "../api";
import { emailHash, snapshotChannel, useMessagingStore } from "./messaging";

vi.mock("../api", () => ({
  API_BASE: "/api",
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  ApiError: class extends Error {},
}));

// Failure modes: a contact hash that doesn't match Soulink's (so nobody is found, or a raw email is sent instead); a
// channel snapshot that takes the owner for the other person, loses "Seen", counts system messages or keeps oldest first.
describe("messaging store helpers", () => {
  it("hashes an email the way Soulink's contact starter does", async () => {
    const expected = createHash("sha256").update("erum@example.com").digest("base64url").slice(0, 43);
    expect(await emailHash("  Erum@Example.com ")).toBe(expected);
    expect(await emailHash("not-an-email")).toBeNull();
  });

  it("snapshots a Stream channel from the owner's side", () => {
    const channel = {
      cid: "messaging:dm-1",
      id: "dm-1",
      type: "messaging",
      data: { member_count: 2, soulinkRequest: "pending", soulinkRequestRecipient: "node_me", frozen: false, image: { nested: true } },
      countUnread: () => 2,
      state: {
        members: {
          node_me: { user_id: "node_me", user: { id: "node_me", name: "Kieran" } },
          node_erum: { user_id: "node_erum", user: { id: "node_erum", name: "Erum Khan", handle: "erum", image: "https://img/erum.png" } },
        },
        membership: {},
        read: { node_erum: { last_read: "2027-01-15T08:05:00Z" } },
        latestMessages: [
          { id: "m1", type: "regular", text: "Hello", created_at: "2027-01-15T08:00:00Z", user: { id: "node_erum" } },
          { id: "m2", type: "system", text: "Erum joined", created_at: "2027-01-15T08:01:00Z", user: { id: "node_erum" } },
          { id: "m3", type: "regular", text: "", attachments: [{ type: "image" }], created_at: "2027-01-15T08:02:00Z", user: { id: "node_me" } },
        ],
      },
    } as unknown as Channel;
    const snapshot = snapshotChannel(channel, "node_me");
    expect(snapshot.other).toEqual({ nodeId: "node_erum", name: "Erum Khan", imageUrl: "https://img/erum.png", handle: "erum" });
    expect(snapshot.latestMessages.map((message) => [message.id, message.text, message.fromMe])).toEqual([
      ["m3", "Sent an attachment", true],
      ["m1", "Hello", false],
    ]);
    expect(snapshot.extra).toEqual({ soulinkRequest: "pending", soulinkRequestRecipient: "node_me", frozen: "false", member_count: "2" });
    expect(snapshot.memberCount).toBe(2);
    expect(snapshot.unreadCount).toBe(2);
    expect(snapshot.otherReadAt).toBe(Date.parse("2027-01-15T08:05:00Z"));
  });
});

// Failure modes: a failed save that leaves the switch showing what Soulink didn't store; the one-time notice coming
// back after OK, or never showing; an older Soulink (404) surfacing an error or a switch that can't work; calls that
// skip Core's pass-through or the Soulink session.
describe("messaging store: let contacts find me", () => {
  const endpoint = "/messaging/soulink/api/me/contact-discovery";
  const headers = { headers: { "X-Soulink-Session": "session-token" } };

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.mocked(api.post).mockResolvedValue({ soulinkSessionToken: "session-token", expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  });

  it("loads the setting through the pass-through and shows the notice until it has been seen", async () => {
    vi.mocked(api.get).mockResolvedValue({ enabled: true, noticeSeen: false });
    const store = useMessagingStore();
    expect(store.contactDiscovery).toBeNull();
    expect(store.contactDiscoveryNotice).toBe(false);
    await store.loadContactDiscovery();
    expect(api.get).toHaveBeenCalledWith(endpoint, headers);
    expect(store.contactDiscovery).toEqual({ enabled: true, noticeSeen: false });
    expect(store.contactDiscoveryNotice).toBe(true);
  });

  it("shows no setting, notice or error when the GET fails", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("Not found"));
    const store = useMessagingStore();
    await expect(store.loadContactDiscovery()).resolves.toBeUndefined();
    expect(store.contactDiscovery).toBeNull();
    expect(store.contactDiscoveryNotice).toBe(false);
  });

  it("saves at once, keeps Soulink's answer and marks the notice seen", async () => {
    vi.mocked(api.get).mockResolvedValue({ enabled: true, noticeSeen: false });
    let finish: (value: unknown) => void = () => undefined;
    vi.mocked(api.put).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const store = useMessagingStore();
    await store.loadContactDiscovery();
    const saving = store.setContactDiscovery(false);
    expect(store.contactDiscovery).toEqual({ enabled: false, noticeSeen: true });
    finish({ enabled: false, noticeSeen: true });
    await saving;
    expect(api.put).toHaveBeenCalledWith(endpoint, { enabled: false }, headers);
    expect(store.contactDiscovery).toEqual({ enabled: false, noticeSeen: true });
  });

  it("rolls a failed save back and reports it", async () => {
    vi.mocked(api.get).mockResolvedValue({ enabled: true, noticeSeen: false });
    vi.mocked(api.put).mockRejectedValue(new Error("Soulink is unavailable"));
    const store = useMessagingStore();
    await store.loadContactDiscovery();
    await expect(store.setContactDiscovery(false)).rejects.toThrow();
    expect(store.contactDiscovery).toEqual({ enabled: true, noticeSeen: false });
  });

  it("does not save a setting that never loaded", async () => {
    const store = useMessagingStore();
    await expect(store.setContactDiscovery(false)).rejects.toThrow();
    expect(api.put).not.toHaveBeenCalled();
    expect(store.contactDiscovery).toBeNull();
  });

  it("dismisses the notice once, and keeps it hidden here even if that save fails", async () => {
    vi.mocked(api.get).mockResolvedValue({ enabled: true, noticeSeen: false });
    vi.mocked(api.put).mockRejectedValue(new Error("Soulink is unavailable"));
    const store = useMessagingStore();
    await store.loadContactDiscovery();
    await store.dismissContactDiscoveryNotice();
    expect(api.put).toHaveBeenCalledWith(endpoint, { noticeSeen: true }, headers);
    expect(store.contactDiscoveryNotice).toBe(false);
    expect(store.contactDiscovery).toEqual({ enabled: true, noticeSeen: true });
    await store.dismissContactDiscoveryNotice();
    expect(api.put).toHaveBeenCalledTimes(1);
  });
});
