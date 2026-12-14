import { describe, expect, it } from "vitest";
import { freeApiAccess, freeToolAllowlist, sanitizeChatTurnBody } from "../src/policy";
import { toolAllowedByEnv } from "../../worker/src/agent-tool-allowlist";

// Failure modes: a paid or costly capability reaches a free user (route, agent tool, model choice, or through
// /api/batch), or a free feature is blocked.
describe("free tier policy", () => {
  it("allows the free feature APIs", () => {
    for (const path of ["/api/mobile/token", "/api/assistant/chat/turn/stream", "/api/mission-control/tasks", "/api/tasks/goals", "/api/journal/articles", "/api/calendar/events", "/api/account", "/api/push/devices", "/api/auth/me", "/api/free/allowance"]) {
      expect(freeApiAccess("GET", path, { news: false }), path).toBe("allow");
    }
  });

  it("allows subscribed calendars, including Google and Outlook connected through ME3 Cloud", () => {
    expect(freeApiAccess("POST", "/api/calendar/sources/ics-url", { news: false })).toBe("allow");
    expect(freeApiAccess("POST", "/api/calendar/sources/abc/refresh", { news: false })).toBe("allow");
    expect(freeApiAccess("DELETE", "/api/calendar/sources/abc", { news: false })).toBe("allow");
  });

  it("blocks paid features, setup and uploads", () => {
    for (const path of ["/api/mailbox/messages", "/api/sites/x", "/api/social/queue", "/api/accounts/summary", "/api/files/list", "/api/computer/jobs", "/api/ai-settings", "/api/admin/bootstrap", "/api/auth/login", "/api/coding-agent/tasks", "/api/payments/x", "/mcp", "/api/assistantx", "/"]) {
      expect(freeApiAccess("POST", path, { news: false }), path).toBe("upgrade");
    }
  });

  it("allows chat photos: upload and reading them back", () => {
    expect(freeApiAccess("POST", "/api/assistant/attachments", { news: false })).toBe("allow");
    expect(freeApiAccess("GET", "/api/assistant/attachments/abc/content", { news: false })).toBe("allow");
  });

  it("allows the apps' reminders, and nothing else under /api/agent but approvals", () => {
    for (const [method, path] of [["POST", "/api/agent/reminders"], ["PUT", "/api/agent/reminders/r1"], ["PUT", "/api/agent/reminders/r1/cancel"], ["GET", "/api/agent/approvals"]]) {
      expect(freeApiAccess(method, path, { news: false }), path).toBe("allow");
    }
    for (const path of ["/api/agent", "/api/agent/sandbox", "/api/agent/remindersx", "/api/agent/channels/soulink/dispatch", "/api/agent/channels/soulink/delivery", "/api/agent/channels/soulink/scheduling", "/api/agent/runs"]) {
      expect(freeApiAccess("POST", path, { news: false }), path).toBe("upgrade");
    }
  });

  it("allows Connect YouTube's return page only with News", () => {
    expect(freeApiAccess("GET", "/api/news-connect/youtube/callback/ios?state=x", { news: true })).toBe("allow");
    expect(freeApiAccess("POST", "/api/news/follow/youtube/start", { news: true })).toBe("allow");
    expect(freeApiAccess("POST", "/api/news/follow/youtube/collect", { news: true })).toBe("allow");
    expect(freeApiAccess("GET", "/api/news-connect/youtube/callback/ios", { news: false })).toBe("upgrade");
    expect(freeApiAccess("GET", "/api/news-connect/other", { news: true })).toBe("upgrade");
  });

  it("allows ME3 messaging over Soulink but not the paid Soulink features or the assistant dispatch", () => {
    for (const [method, path] of [["POST", "/api/messaging/session"], ["GET", "/api/messaging/session"], ["POST", "/api/soulink/setup"], ["GET", "/api/soulink/status"], ["POST", "/api/soulink/disconnect"], ["POST", "/api/soulink/provision/verify"], ["POST", "/api/soulink/contacts/sync"]]) {
      expect(freeApiAccess(method, path, { news: false }), path).toBe("allow");
    }
    for (const path of ["/api/soulink/invite-link", "/api/soulink/bookings/upcoming", "/api/agent/channels/soulink/dispatch", "/api/soulink/setupx"]) {
      expect(freeApiAccess("POST", path, { news: false }), path).toBe("upgrade");
    }
  });

  it("keeps News off unless it is switched on", () => {
    expect(freeApiAccess("GET", "/api/news/today", { news: false })).toBe("upgrade");
    expect(freeApiAccess("GET", "/api/news/today", { news: true })).toBe("allow");
  });

  it("allows the town search News setup asks for where you live, read only and only with News", () => {
    expect(freeApiAccess("GET", "/api/locations/search?q=Galway&limit=6", { news: true })).toBe("allow");
    expect(freeApiAccess("GET", "/api/locations/search", { news: false })).toBe("upgrade");
    expect(freeApiAccess("POST", "/api/locations/search", { news: true })).toBe("upgrade");
    expect(freeApiAccess("GET", "/api/locations/other", { news: true })).toBe("upgrade");
    expect(freeApiAccess("POST", "/api/batch", { news: true }, { requests: ["/api/locations/search?q=Galway"] })).toBe("allow");
  });

  it("limits the agent to free tools", () => {
    const env = { ME3_AGENT_TOOL_ALLOWLIST: freeToolAllowlist({ news: false }) };
    for (const name of ["core_mission_task_create", "core_journal_save", "core_calendar_event_create", "core_reminders_create", "core_memory_search", "core_tools_load", "core_contacts_search", "core_messages_draft", "core_cards_create", "core_cards_act", "core_images_generate", "core_feedback_gap_report", "core_web_search"]) expect(toolAllowedByEnv(env, name), name).toBe(true);
    for (const name of ["core_mailbox_send", "core_web_open", "core_images_edit", "core_sites_starter_draft", "core_payments_propose", "core_computer_start", "core_news_paper", "core_social_queue_read", "core_coding_send", "core_accounts_summary", "core_files_search", "core_files_read", "core_files_edit_cells", "core_contact_save"]) expect(toolAllowedByEnv(env, name), name).toBe(false);
    expect(toolAllowedByEnv({ ME3_AGENT_TOOL_ALLOWLIST: freeToolAllowlist({ news: true }) }, "core_news_paper")).toBe(true);
  });

  it("leaves installs without an allowlist untouched", () => {
    expect(toolAllowedByEnv({}, "core_mailbox_send")).toBe(true);
    expect(toolAllowedByEnv({ ME3_AGENT_TOOL_ALLOWLIST: "  " }, "core_mailbox_send")).toBe(true);
  });

  it("drops a client's model choice from a chat turn", () => {
    expect(sanitizeChatTurnBody({ messageText: "hi", model: { providerId: "anthropic", model: "claude-opus" }, mode: "deep" })).toEqual({ messageText: "hi" });
  });

  it("rejects a batch that reaches a blocked path", () => {
    expect(freeApiAccess("POST", "/api/batch", { news: false }, { requests: ["/api/account", "/api/mission-control/tasks?x=1"] })).toBe("allow");
    expect(freeApiAccess("POST", "/api/batch", { news: false }, { requests: ["/api/account", "/api/mailbox/messages"] })).toBe("upgrade");
    expect(freeApiAccess("POST", "/api/batch", { news: false }, { requests: "nope" })).toBe("upgrade");
  });
});
