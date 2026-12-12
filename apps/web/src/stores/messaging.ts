import { defineStore } from "pinia";
import { computed, ref, shallowRef } from "vue";
import type { Channel, Event, StreamChat } from "stream-chat";
import { api } from "../api";
import {
  cardsFromChannels,
  draftKey,
  waitingCount,
  type MessagingChannelSnapshot,
  type MessagingPerson,
  type PersonMessageCard,
} from "../utils/messagingCards";

/**
 * ME3 messaging on the web: a client of Soulink's one-to-one chat, as on the phones. Core trades the owner's Soulink
 * connection for a short-lived Soulink session and Stream token (`POST /api/messaging/session`); after that this
 * browser talks to Stream directly. Soulink's own chat calls (requests, block, report, people, start a chat, the
 * "let contacts find me" setting) go through Core's `/api/messaging/soulink/*` pass-through, because Soulink's API only answers its own site. No message
 * text is ever stored by Core.
 */

type MessagingSession = {
  soulinkApiOrigin: string;
  soulinkSessionToken: string;
  expiresAt: string;
  ownerNodeId: string;
  stream: { apiKey: string; userId: string; token: string };
};

export type SoulinkNode = { id: string; displayName: string; handle: string; avatarUrl: string | null; linked?: boolean | null };

/** "People who already have my email can find me on ME3": separate from the public profile, on by default. */
export type ContactDiscovery = { enabled: boolean; noticeSeen: boolean };

/** The owner's verified phone number, as Soulink shows it back: only the country code and the last two digits. */
export type MemberPhone = { callingCode: string; lastDigits: string };

/** Where the switch lives in Settings: App Connections, under Soulink. */
export const CONTACT_DISCOVERY_ANCHOR = "contact-discovery";
export const CONTACT_DISCOVERY_SETTING_ROUTE = { path: "/account", query: { section: "soulink" }, hash: `#${CONTACT_DISCOVERY_ANCHOR}` };

export type ReportReason = "spam" | "harassment" | "hate_speech" | "sexual_content" | "violence" | "other";

export const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate_speech", label: "Hate speech" },
  { value: "sexual_content", label: "Sexual content" },
  { value: "violence", label: "Violence or threats" },
  { value: "other", label: "Something else" },
];

const SENT_DRAFTS_KEY = "me3:messaging:sent-drafts";
const REFRESH_MARGIN_MS = 60_000;
let streamModule: Promise<typeof import("stream-chat")> | null = null;

function readSentDrafts(): Set<string> {
  try {
    const raw = localStorage.getItem(SENT_DRAFTS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

export function snapshotChannel(channel: Channel, me: string): MessagingChannelSnapshot {
  const data = (channel.data ?? {}) as Record<string, unknown>;
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string") extra[key] = value;
    else if (typeof value === "boolean") extra[key] = value ? "true" : "false";
    else if (typeof value === "number") extra[key] = String(value);
  }
  const members = Object.values(channel.state.members);
  const otherMember = members.find((member) => (member.user?.id ?? member.user_id) !== me);
  const otherUser = otherMember?.user;
  const otherId = otherUser?.id ?? otherMember?.user_id;
  // Soulink puts the handle in the Stream user's custom data.
  const rawHandle = (otherUser as Record<string, unknown> | undefined)?.handle;
  const handle = typeof rawHandle === "string" ? rawHandle : null;
  const other: MessagingPerson | null = otherId
    ? { nodeId: otherId, name: otherUser?.name?.trim() || handle || "Someone", imageUrl: otherUser?.image ? String(otherUser.image) : null, handle }
    : null;
  const latest = [...channel.state.latestMessages]
    .reverse()
    .filter((message) => message.type !== "system" && message.type !== "deleted" && (message.text?.trim() || message.attachments?.length))
    .map((message) => ({
      id: message.id,
      text: message.text?.trim() ? message.text : "Sent an attachment",
      createdAt: new Date(message.created_at ?? Date.now()).getTime(),
      fromMe: message.user?.id === me,
    }));
  const otherRead = otherId ? channel.state.read[otherId]?.last_read : undefined;
  return {
    cid: channel.cid,
    channelId: channel.id ?? "",
    type: channel.type,
    memberCount: typeof data.member_count === "number" ? data.member_count : members.length,
    extra,
    archived: Boolean(channel.state.membership?.archived_at),
    other,
    latestMessages: latest,
    unreadCount: channel.countUnread(),
    otherReadAt: otherRead ? new Date(otherRead).getTime() : null,
  };
}

export const useMessagingStore = defineStore("messaging", () => {
  const status = ref<"idle" | "connecting" | "ready" | "unavailable">("idle");
  const cards = ref<PersonMessageCard[]>([]);
  const me = ref<string | null>(null);
  const client = shallowRef<StreamChat | null>(null);
  const sentDrafts = ref<Set<string>>(readSentDrafts());
  /** People blocked here, hidden at once while Soulink and Stream catch up. */
  const hiddenPeople = ref<Set<string>>(new Set());
  /** Bumped whenever a channel changes, so an open conversation re-reads its messages. */
  const revision = ref(0);
  /** Null until Soulink answers, and when it can't (an older Soulink, or not connected): the setting is then hidden. */
  const contactDiscovery = ref<ContactDiscovery | null>(null);
  const phone = ref<MemberPhone | null>(null);
  const phoneAvailable = ref(false);
  let session: MessagingSession | null = null;
  let channels: Channel[] = [];
  let unsubscribe: (() => void) | null = null;
  let startPromise: Promise<void> | null = null;
  let requeryTimer: ReturnType<typeof setTimeout> | null = null;

  const ready = computed(() => status.value === "ready");
  const waiting = computed(() => waitingCount(cards.value));
  /** The one-time notice for owners who joined before contacts could find them. */
  const contactDiscoveryNotice = computed(() => contactDiscovery.value !== null && !contactDiscovery.value.noticeSeen);

  async function fetchSession(): Promise<MessagingSession> {
    const next = await api.post<MessagingSession>("/messaging/session", { client: "web" });
    session = next;
    return next;
  }

  /** The Soulink session for pass-through calls, fetched again shortly before it expires. */
  async function soulinkSession(): Promise<string> {
    if (!session || Date.parse(session.expiresAt) - Date.now() < REFRESH_MARGIN_MS) await fetchSession();
    return session!.soulinkSessionToken;
  }

  async function soulink<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
    const headers = { "X-Soulink-Session": await soulinkSession() };
    const endpoint = `/messaging/soulink${path}`;
    if (method === "GET") return api.get<T>(endpoint, { headers });
    if (method === "DELETE") return api.delete<T>(endpoint, { headers });
    if (method === "PUT") return api.put<T>(endpoint, body, { headers });
    return api.post<T>(endpoint, body, { headers });
  }

  /** Starts messaging for the signed-in owner. Fails quietly: Chat simply shows no cards. */
  function start(): Promise<void> {
    if (status.value === "ready") return Promise.resolve();
    if (startPromise) return startPromise;
    startPromise = connect().finally(() => { startPromise = null; });
    return startPromise;
  }

  async function connect() {
    status.value = "connecting";
    try {
      const [first, module] = await Promise.all([fetchSession(), (streamModule ??= import("stream-chat"))]);
      const chat = new module.StreamChat(first.stream.apiKey);
      let firstHandedOut = false;
      // Stream asks again when the token expires: fetch a new session from ME3 so the owner never notices.
      await chat.connectUser({ id: first.stream.userId }, async () => {
        if (!firstHandedOut) { firstHandedOut = true; return first.stream.token; }
        return (await fetchSession()).stream.token;
      });
      client.value = chat;
      me.value = first.stream.userId;
      unsubscribe = chat.on(handleEvent).unsubscribe;
      await queryChannels();
      status.value = "ready";
    } catch (error) {
      console.warn("ME3 messaging is unavailable", error instanceof Error ? error.message : error);
      await stop();
      status.value = "unavailable";
    }
  }

  async function queryChannels() {
    const chat = client.value;
    if (!chat || !me.value) return;
    channels = await chat.queryChannels(
      { type: "messaging", members: { $in: [me.value] } },
      [{ last_message_at: -1 }],
      { watch: true, state: true, presence: false, limit: 30, message_limit: 25 },
    );
    rebuild();
  }

  function rebuild() {
    if (!me.value) return;
    const owner = me.value;
    const next = cardsFromChannels(channels.map((channel) => snapshotChannel(channel, owner)), owner)
      .filter((card) => !hiddenPeople.value.has(card.person.nodeId));
    cards.value = next;
    revision.value += 1;
  }

  function scheduleRequery() {
    if (requeryTimer) clearTimeout(requeryTimer);
    requeryTimer = setTimeout(() => { requeryTimer = null; void queryChannels().catch(() => rebuild()); }, 150);
  }

  function handleEvent(event: Event) {
    const type = event.type;
    if (!type) return;
    // A conversation this browser isn't watching yet (a new chat, a request, one unarchived): list again.
    const known = event.cid ? channels.some((channel) => channel.cid === event.cid) : true;
    if (type.startsWith("notification.") || type === "channel.updated" || type === "channel.deleted" || type === "connection.recovered" || !known) {
      scheduleRequery();
      return;
    }
    if (type.startsWith("message.") || type.startsWith("member.") || type === "channel.truncated") rebuild();
  }

  async function stop() {
    unsubscribe?.();
    unsubscribe = null;
    const chat = client.value;
    client.value = null;
    channels = [];
    cards.value = [];
    me.value = null;
    session = null;
    contactDiscovery.value = null;
    phone.value = null;
    phoneAvailable.value = false;
    status.value = "idle";
    if (chat) await chat.disconnectUser().catch(() => undefined);
  }

  function channel(cid: string): Channel | null {
    const chat = client.value;
    if (!chat) return null;
    const [type, id] = cid.split(":");
    return channels.find((candidate) => candidate.cid === cid) ?? (type && id ? chat.channel(type, id) : null);
  }

  async function watched(cid: string): Promise<Channel> {
    const found = channel(cid);
    if (!found) throw new Error("Messaging isn't connected. Please try again.");
    if (!found.initialized) await found.watch();
    return found;
  }

  async function send(cid: string, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const target = await watched(cid);
    await target.sendMessage({ text: trimmed });
    await target.markRead().catch(() => undefined);
    rebuild();
  }

  async function markRead(cid: string) {
    const target = channel(cid);
    if (!target) return;
    await target.markRead().catch(() => undefined);
    rebuild();
  }

  /** Opens (or finds) the one-to-one conversation with someone; Soulink decides whether it's a message or a request. */
  async function startConversation(nodeId: string): Promise<string> {
    const started = await soulink<{ streamChannelType: string; streamChannelId: string }>("POST", "/api/stream/chats", { memberIds: [nodeId] });
    const cid = `${started.streamChannelType}:${started.streamChannelId}`;
    const target = await watched(cid);
    if (target.state.membership?.archived_at) await target.unarchive().catch(() => undefined);
    if (!channels.some((candidate) => candidate.cid === cid)) channels = [target, ...channels];
    rebuild();
    return cid;
  }

  function markDraftSent(nodeId: string, text: string) {
    const next = new Set(sentDrafts.value);
    next.add(draftKey(nodeId, text));
    sentDrafts.value = next;
    // Only recent drafts matter; the list stays small.
    try { localStorage.setItem(SENT_DRAFTS_KEY, JSON.stringify([...next].slice(-200))); } catch { /* private mode */ }
  }

  async function accept(card: PersonMessageCard) {
    await soulink("POST", `/api/chat-requests/${encodeURIComponent(card.channelId)}/accept`, {});
    await channel(card.cid)?.watch().catch(() => undefined);
    rebuild();
  }

  async function decline(card: PersonMessageCard) {
    await soulink("POST", `/api/chat-requests/${encodeURIComponent(card.channelId)}/decline`, {});
    hide(card.person.nodeId);
  }

  async function block(person: MessagingPerson) {
    if (!person.handle) throw new Error("This person can't be blocked from here yet.");
    await soulink("POST", `/api/nodes/${encodeURIComponent(person.handle)}/block`);
    hide(person.nodeId);
  }

  async function unblock(person: MessagingPerson) {
    if (!person.handle) return;
    await soulink("DELETE", `/api/nodes/${encodeURIComponent(person.handle)}/block`);
    const next = new Set(hiddenPeople.value);
    next.delete(person.nodeId);
    hiddenPeople.value = next;
    await queryChannels().catch(() => undefined);
  }

  async function isBlocked(person: MessagingPerson): Promise<boolean> {
    if (!person.handle) return false;
    const result = await soulink<{ isBlocked: boolean }>("GET", `/api/nodes/${encodeURIComponent(person.handle)}/block/status`);
    return result.isBlocked;
  }

  /** A report about a person: their latest message when there is one, otherwise their profile. */
  async function report(card: PersonMessageCard, reason: ReportReason, details: string) {
    const theirs = !card.latest.fromMe ? card.latest : null;
    const trimmed = details.trim();
    await soulink("POST", "/api/content-reports", {
      data: {
        contentType: theirs ? "message" : "profile",
        contentId: (theirs?.id ?? card.person.nodeId).slice(0, 500),
        reason,
        details: trimmed ? trimmed.slice(0, 2000) : null,
        targetSnapshot: {
          title: `Message from ${card.person.name}`.slice(0, 300),
          body: (theirs?.text ?? "").slice(0, 2000),
          authorName: card.person.name.slice(0, 150),
          authorHandle: (card.person.handle ?? "").slice(0, 100),
        },
      },
    });
  }

  /**
   * People you're linked with, or (with a search) anyone whose name or handle matches and who has a public profile, is
   * linked with you, or was already matched from your contacts.
   */
  async function people(search = ""): Promise<SoulinkNode[]> {
    const query = search.trim();
    const result = await soulink<{ nodes: SoulinkNode[] }>("GET", query ? `/api/people?q=${encodeURIComponent(query)}` : "/api/people");
    return result.nodes.filter((node) => node.id !== me.value && !hiddenPeople.value.has(node.id));
  }

  /**
   * ME3 contacts already on Soulink, matched by hashed email or phone number. The emails and numbers themselves never
   * leave this browser. A match needs the other person's "let contacts find me" setting to be on; their public profile
   * setting doesn't matter. Numbers are only looked up once the owner has verified their own.
   */
  async function contactMatches(emails: string[], phones: string[] = []): Promise<SoulinkNode[]> {
    const hashes = [...new Set((await Promise.all(emails.map(emailHash))).filter((hash): hash is string => Boolean(hash)))];
    const callingCode = phone.value?.callingCode;
    const phoneHashes = callingCode
      ? [...new Set((await Promise.all(phones.map((number) => phoneHash(number, callingCode)))).filter((hash): hash is string => Boolean(hash)))]
      : [];
    const found = new Map<string, SoulinkNode>();
    for (let index = 0; index < Math.max(hashes.length, phoneHashes.length); index += 500) {
      const result = await soulink<{ matches: Array<{ hash: string; node: SoulinkNode }> }>("POST", "/api/contacts/matches", {
        hashes: hashes.slice(index, index + 500),
        phoneHashes: phoneHashes.slice(index, index + 500),
      });
      for (const match of result.matches) found.set(match.node.id, match.node);
    }
    return [...found.values()].filter((node) => node.id !== me.value);
  }

  /** Fails quietly: an older Soulink, or one without text messages set up, simply shows no phone number row. */
  async function loadPhone() {
    try {
      const result = await soulink<{ available?: boolean; phone?: MemberPhone | null }>("GET", "/api/me/phone");
      phoneAvailable.value = result.available === true;
      phone.value = memberPhoneFrom(result.phone);
    } catch {
      phoneAvailable.value = false;
      phone.value = null;
    }
  }

  /** Texts a code to the number as typed. Returns it in international form, to show back and to confirm with. */
  async function startPhone(number: string): Promise<string> {
    const region = navigator.language.split("-")[1]?.toUpperCase();
    const result = await soulink<{ number: string }>("POST", "/api/me/phone/start", { number, ...(region?.length === 2 ? { region } : {}) });
    return result.number;
  }

  async function confirmPhone(number: string, code: string) {
    const result = await soulink<{ phone: MemberPhone }>("POST", "/api/me/phone/verify", { number, code });
    phone.value = memberPhoneFrom(result.phone);
  }

  async function removePhone() {
    await soulink("DELETE", "/api/me/phone");
    phone.value = null;
  }

  /** Fails quietly: an older Soulink has no such setting, so the switch and notice simply don't show. */
  async function loadContactDiscovery() {
    try {
      contactDiscovery.value = contactDiscoveryFrom(await soulink<ContactDiscovery>("GET", "/api/me/contact-discovery"));
    } catch {
      contactDiscovery.value = null;
    }
  }

  /** Shows the new value at once and puts the old one back if Soulink doesn't take it. Any save marks the notice seen. */
  async function setContactDiscovery(enabled: boolean) {
    const before = contactDiscovery.value;
    if (!before) throw new Error("That setting isn't available right now.");
    contactDiscovery.value = { enabled, noticeSeen: true };
    try {
      contactDiscovery.value = contactDiscoveryFrom(await soulink<ContactDiscovery>("PUT", "/api/me/contact-discovery", { enabled })) ?? { enabled, noticeSeen: true };
    } catch (error) {
      contactDiscovery.value = before;
      throw error;
    }
  }

  /** Hides the notice at once. If the save fails it stays hidden here and shows again next time. */
  async function dismissContactDiscoveryNotice() {
    const before = contactDiscovery.value;
    if (!before || before.noticeSeen) return;
    contactDiscovery.value = { ...before, noticeSeen: true };
    await soulink("PUT", "/api/me/contact-discovery", { noticeSeen: true }).catch(() => undefined);
  }

  function hide(nodeId: string) {
    const next = new Set(hiddenPeople.value);
    next.add(nodeId);
    hiddenPeople.value = next;
    cards.value = cards.value.filter((card) => card.person.nodeId !== nodeId);
  }

  return {
    status, ready, cards, me, client, sentDrafts, revision, waiting,
    start, stop, channel, watched, send, markRead, startConversation, markDraftSent,
    accept, decline, block, unblock, isBlocked, report, people, contactMatches,
    phone, phoneAvailable, loadPhone, startPhone, confirmPhone, removePhone,
    contactDiscovery, contactDiscoveryNotice, loadContactDiscovery, setContactDiscovery, dismissContactDiscoveryNotice,
  };
});

function memberPhoneFrom(value: unknown): MemberPhone | null {
  const data = value as Partial<MemberPhone> | null;
  if (!data || typeof data.callingCode !== "string" || typeof data.lastDigits !== "string") return null;
  return { callingCode: data.callingCode, lastDigits: data.lastDigits };
}

/**
 * A contact's number in international form ("+447700900001"), read with the owner's own country code when it was
 * saved without one. The phone apps follow the same rules, so everyone's hashes agree.
 */
export function internationalNumber(raw: string, callingCode: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  let full: string;
  if (trimmed.startsWith("+")) full = digits;
  else if (digits.startsWith("00")) full = digits.slice(2);
  else if (digits.startsWith("0")) full = callingCode + digits.slice(1);
  else if (callingCode === "1" && digits.length === 11 && digits.startsWith("1")) full = digits;
  else full = callingCode + digits;
  return full.length >= 8 && full.length <= 15 ? `+${full}` : null;
}

/** Soulink's phone hash: SHA-256 of the international number, base64url, 43 characters. */
export async function phoneHash(raw: string, callingCode: string): Promise<string | null> {
  const number = internationalNumber(raw, callingCode);
  return number ? sha256Base64Url(number) : null;
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 43);
}

function contactDiscoveryFrom(value: unknown): ContactDiscovery | null {
  const data = value as Partial<ContactDiscovery> | null;
  if (!data || typeof data.enabled !== "boolean") return null;
  return { enabled: data.enabled, noticeSeen: data.noticeSeen === true };
}

/** Soulink's contact starter hash: SHA-256 of the trimmed, lowercased email, base64url, 43 characters. */
export async function emailHash(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) return null;
  return sha256Base64Url(normalized);
}
