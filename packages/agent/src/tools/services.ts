import type { WebContentFetcher, WebResearchService } from "@me3-core/web-research";
import type { AgentLandingPageEnv } from "../../../agent-chat/src/landing-pages";

export type MailboxDeliveryIdentity = { providerId: string; fromAddress: string; fromName: string; replyToAddress: string; routeRevision: string };
export type MailboxRecord = { id: string; status?: string; to?: string | null; toAddress?: string | null; subject?: string | null; bodyText?: string | null; fromAddress?: string | null; storedFromAddress?: string | null; deliveryIdentity?: MailboxDeliveryIdentity | null; [key: string]: unknown };
export interface AgentMailboxServices {
  search(options: Record<string, unknown>): Promise<{ messages: MailboxRecord[]; total: number }>;
  read(messageId: string): Promise<{ message: MailboxRecord } | { error: string; status?: number }>;
  createDraft(input: { to: string; subject: string; body: string; replyToMessageId?: string }, idempotencyKey: string): Promise<{ draft: MailboxRecord } | { error: string; status?: number }>;
  sendDraft?(draftId: string, idempotencyKey: string, expected: MailboxRecord): Promise<unknown>;
}
export type SchedulingContact = { id: string; name: string; relationship: string; me3AssistantAvailable: boolean; [key: string]: unknown };
export type SchedulingRequest = { id: string; contactId?: string; contactName?: string; options?: Array<{ option: number; startsAt: string; endsAt: string; label?: string }>; [key: string]: unknown };
export interface AgentSchedulingServices {
  availability?(input: { dateFrom: string; dateTo: string; timeTypeId?: string; durationMinutes?: number; limit?: number }): Promise<unknown>;
  searchContacts(input: { query?: string; limit?: number }): Promise<{ contacts: SchedulingContact[]; total: number }>;
  request?(input: { contactId: string; expectedContact: SchedulingContact; durationMinutes?: number; dateFrom?: string; dateTo?: string; reason?: string }, idempotencyKey: string): Promise<SchedulingRequest>;
  requestNetwork?(input: { target: { kind: "public_profile"; profileId: string }; request: { kind: "meeting"; participantMode: "one_to_one"; paymentMode: "free" }; durationMinutes?: number; dateFrom?: string; dateTo?: string; reason?: string }, idempotencyKey: string): Promise<SchedulingRequest>;
  getRequest?(requestId: string): Promise<SchedulingRequest | null>;
  approve?(input: { requestId: string; option?: number; confirmed: true; expected: SchedulingRequest }, idempotencyKey: string): Promise<SchedulingRequest>;
  decline?(input: { requestId: string; reason?: string; expected: SchedulingRequest }, idempotencyKey: string): Promise<SchedulingRequest>;
  /** A free call on another ME3 site, booked as a visitor would. See apps/worker/src/agent-free-call.ts. */
  planFreeCall?(input: { profile: PeopleRecord; offeringId?: string; date?: string; time?: string; notes?: string }): Promise<FreeCallPlan>;
  bookFreeCall?(plan: FreeCallPlan, idempotencyKey: string): Promise<FreeCallBooking>;
}
/** The exact time ME3 will book once the owner approves; the site, offer and slot are all pinned. */
export type FreeCallPlan = {
  with: string; handle: string; publicUrl: string; bookingUrl: string;
  offering: { id: string; offerId: string; title: string; durationMinutes: number };
  slot: { start: string; end: string; timezone: string; label: string };
  notes: string | null;
};
export type FreeCallBooking = FreeCallPlan & { status: "booked"; bookingId: string | null; calendarEventId: string | null };
export type PeopleRecord = { profileId: string | null; name: string; [key: string]: unknown };
export interface AgentPeopleServices {
  search(input: { query: string; offeringType?: "service" | "product"; offeringKind?: "booking" | "event" | "product"; countryCode?: string; limit?: number; includeMe?: boolean; availableFrom?: string; availableTo?: string }): Promise<{ results: PeopleRecord[]; [key: string]: unknown }>;
}
export type AgentGeneratedImageAsset = {
  id: string; attachmentId: string; name: string; mimeType: string; size: number;
  width: number | null; height: number | null; url: string; storageKey: string;
};
export type AgentGeneratedImageAction = {
  kind: "generated"; status: "complete"; prompt: string; revisedPrompt: string | null;
  providerId: string; model: string; reason: null; assets: AgentGeneratedImageAsset[];
};
export type AgentImageGenerationResult =
  | { status: "complete"; operationId: string; action: AgentGeneratedImageAction }
  | { status: "unknown"; operationId: string; error: string }
  | { status: "failed"; operationId?: string; error: string };
/** Fractions of the image's width and height, measured from its top-left corner. */
export type AgentImageEditRegion = { x: number; y: number; width: number; height: number };
type AgentImageOperationInput = { idempotencyKey: string; threadId: string; turnId: string; requestId: string; signal: AbortSignal };
export interface AgentImageGenerationServices {
  generate(prompt: string, input: AgentImageOperationInput): Promise<AgentImageGenerationResult>;
  /** Saves an edited copy of an image already in the conversation; the newest one when none is named. */
  edit?(instruction: string, input: AgentImageOperationInput & { attachmentId?: string; region?: AgentImageEditRegion }): Promise<AgentImageGenerationResult>;
}
/** Payment proposal records; Core never charges. See apps/worker/src/agent-payments.ts. */
export type PaymentProposalRecord = { id: string; status: string; proposalHash: string; amount: string; currency: string; merchant: { name: string; url: string }; [key: string]: unknown };
export interface AgentPaymentServices {
  propose(input: Record<string, unknown>, scope: { threadId: string; turnId: string; idempotencyKey: string }): Promise<PaymentProposalRecord>;
  handOver(proposalId: string, proposalHash: string): Promise<{ proposal: PaymentProposalRecord; handOver: { openUrl: string; instructions: string } }>;
  recordReceipt(input: Record<string, unknown>): Promise<PaymentProposalRecord>;
  list(options: { status?: string; limit?: number }): Promise<{ payments: PaymentProposalRecord[] }>;
  limits(currency: string): Promise<Record<string, unknown>>;
  shopifyCart?(input: { productUrl: unknown; options?: unknown; quantity?: unknown }): Promise<Record<string, unknown>>;
  /** Buying from another ME3 site through its agent commerce API (network commerce). */
  networkCheck?(seller: NetworkSellerRef, input: { offeringId: unknown; from?: unknown; to?: unknown }): Promise<Record<string, unknown>>;
  proposeNetwork?(input: { seller: NetworkSellerRef | null; offeringId?: unknown; slotStart?: unknown; quantity?: unknown; items?: unknown; purpose: unknown }, scope: { threadId: string; turnId: string; idempotencyKey: string }): Promise<PaymentProposalRecord>;
  handOverNetwork?(proposalId: string, proposalHash: string): Promise<{ outcome: string; proposal: PaymentProposalRecord; handOver: { openUrl: string; instructions: string; expiresAt: string | null } | null; next: string; [key: string]: unknown }>;
  refreshNetwork?(proposalId: string): Promise<PaymentProposalRecord>;
}
/** A seller from the network index. Its spec URL is the only address ME3 calls to buy. */
export type NetworkSellerRef = { profileId: string | null; name: string; handle: string | null; profileUrl: string | null; specUrl: string; offeringUrl?: string | null; publicUrl?: string | null };

/** Custom Home cards, provided by the worker. Each call throws an owner-facing Error on bad input. */
export interface AgentHomeCardServices {
  list(): Promise<unknown>;
  read(cardId: string): Promise<unknown>;
  create(input: unknown): Promise<unknown>;
  update(cardId: string, input: unknown, summary: unknown): Promise<unknown>;
  act(cardId: string, input: unknown): Promise<unknown>;
}
/** Claude Code through GitHub issues, provided by the worker once the owner connects GitHub. */
export interface AgentCodingServices {
  status(input: { repository?: string }): Promise<unknown>;
  /** Returns owner/name for a repository the token can reach; throws an owner-facing Error otherwise. */
  resolveRepository(repository: string): Promise<string>;
  send(input: { repository: string; title: string; brief: string }): Promise<unknown>;
}
/** News (me3-6ptk, on the Soup services from me3-ydf4): settings, today's paper and a pick on request. Everything personal stays in the install. */
export type AgentSoupServices = {
  serve(input: { topics: string[]; medium?: "watch" | "listen" | "read"; maxMinutes?: number; soups?: string[]; title?: string; occasion?: string }, signal: AbortSignal): Promise<unknown>;
  /** The owner's news settings. */
  readTaste(): Promise<unknown>;
  updateTaste(patch: Record<string, unknown>): Promise<unknown>;
  /** Today's paper, built now if it is not ready yet. */
  paper(input: { fresh?: boolean }, signal: AbortSignal): Promise<unknown>;
};

/** Outreach prospects in People. See packages/agent-chat/src/contact-outreach.ts. */
export type OutreachProspect = { id: string; name: string; email: string | null; status: string | null; [key: string]: unknown };
export interface AgentOutreachServices {
  list(input: { filter?: string; limit?: number }): Promise<{ prospects: OutreachProspect[]; total: number }>;
  save(prospects: Array<Record<string, unknown>>): Promise<{ saved: Array<OutreachProspect & { created: boolean }>; skipped: Array<{ name: string; reason: string }> }>;
}
/** Accounts for the assistant. Amounts are decimal strings in the entry's currency ("19.99"), never cents. */
export type AccountsEntryRecord = {
  id: string; entryType: "income" | "expense"; date: string; description: string; amount: string; currency: string;
  status: string; category: string | null; source: string; notes: string | null; customerName: string | null; receiptFileId: string | null;
};
export type AccountsEntryInput = { entryType?: string; amount?: number; currency?: string; date?: string; description?: string; category?: string | null; status?: string; notes?: string | null };
export interface AgentAccountsServices {
  summary(): Promise<Record<string, unknown>>;
  listEntries(input: { entryType?: string; dateFrom?: string; dateTo?: string; search?: string; category?: string; status?: string; limit?: number }): Promise<{ entries: AccountsEntryRecord[]; total: number; totals: Array<{ currency: string; amount: string }> }>;
  getEntry(entryId: string): Promise<AccountsEntryRecord | null>;
  /** With a receipt photo the entry is saved for review and the photo is kept in Files; the same photo twice returns the first entry. */
  createEntry(input: AccountsEntryInput, scope: { threadId: string; receiptAttachmentId?: string }): Promise<{ entry: AccountsEntryRecord; duplicate?: boolean; receipt?: { saved: boolean; folder?: string; reason?: string } }>;
  updateEntry(entryId: string, patch: AccountsEntryInput): Promise<{ entry: AccountsEntryRecord }>;
}
/** One person in the owner's People, with what ME3 holds about them. */
export type ContactRecord = { id: string; name: string; email: string | null; [key: string]: unknown };
export interface AgentContactServices {
  /** Bring in people linked elsewhere (Soulink) since the last sync; force skips the daily freshness window. */
  refresh?(options?: { force?: boolean }): Promise<void>;
  read(contactId: string): Promise<{ contact: ContactRecord; [key: string]: unknown } | null>;
  save(input: Record<string, unknown>, timezone: string): Promise<{ contact: ContactRecord; created: boolean; reminderAt?: string | null }>;
}
/** The owner's Files for the assistant: read, and change cells in sheets. folder is the folder names joined with " / ", empty at the top level; size is in bytes. */
export type FileRecord = { id: string; filename: string; folder: string; type: string; mimeType: string; size: number; updatedAt: string };
export type FileCellEdit = { sheet?: string; cell: string; value?: string | number | boolean | null; formula?: string };
export interface AgentFilesServices {
  /** Matches the file name or the text inside text files; with no query, the most recently changed files. */
  search(input: { query?: string; folder?: string; limit?: number }): Promise<{ files: FileRecord[] }>;
  /** Text, Markdown and CSV files are read as they are and .xlsx workbooks cell by cell; anything else is refused with a message for the owner. */
  read(fileId: string, options: { maxChars?: number }): Promise<{ id: string; filename: string; folder: string; text: string; truncated: boolean }>;
  /** Changes single cells of an .xlsx workbook; the file before the change is kept as an earlier version. */
  editCells(fileId: string, cells: FileCellEdit[]): Promise<{ id: string; filename: string; changed: number }>;
}
export interface AgentDomainServices {
  accounts?: AgentAccountsServices;
  files?: AgentFilesServices;
  contacts?: AgentContactServices;
  outreach?: AgentOutreachServices;
  cards?: AgentHomeCardServices;
  soup?: AgentSoupServices;
  coding?: AgentCodingServices;
  /** Reports to the ME3 team about something ME3 could not do; absent where the installation does not send them. */
  feedback?: { reportGap(input: { area: string; asked: string; missing: string; wanted: string }, signal: AbortSignal): Promise<void> };
  quotes?: { save(input: Record<string, unknown>, options?: { signal?: AbortSignal; authorization?: import("../owner-create-intent").OwnerCreateAuthorization }): Promise<unknown> };
  mailbox?: AgentMailboxServices;
  scheduling?: AgentSchedulingServices;
  people?: AgentPeopleServices;
  images?: AgentImageGenerationServices;
  payments?: AgentPaymentServices;
  /** Background browser jobs; present only when the installation has Browser Run. */
  computer?: import("../computer/tools").ComputerChatServices;
  web?: { search: WebResearchService["search"]; open: WebContentFetcher["open"] };
  landingPageEnv?: AgentLandingPageEnv;
  /** The owner's first site, drafted in one call and published after their approval. See apps/worker/src/site-starter.ts. */
  sites?: AgentSiteStarterServices;
  /** Start sharing a published site blog post; the owner reviews it in Social. Nothing is posted. */
  socialShare?: { shareSitePost(input: { slug: string }): Promise<{ postId: string; created: boolean; platforms: string[] }> };
}
/** What the draft card shows: where the site will live, how to preview it and which looks it can switch between. */
export type AgentSiteStarterDraft = {
  username: string; name: string; publicUrl: string; previewPath: string; theme: string; themes: Array<{ id: string; name: string }>;
  services: Array<{ title: string; bookable: boolean }>; newsletter: boolean;
  /** The site already has a photo; without one the card sends the owner to add it before publishing. */
  hasPhoto?: boolean;
};
export interface AgentSiteStarterServices {
  draft(input: Record<string, unknown>): Promise<AgentSiteStarterDraft>;
  publish(): Promise<{ username: string; name: string; publicUrl: string; publishedAt: string; hasPhoto?: boolean }>;
  /** Domains the owner can get through ME3 for their site; absent off ME3 hosting. */
  domainOptions?(query?: string): Promise<{
    available: boolean; message?: string; site?: { username: string; url?: string };
    options: Array<{ domain: string; included: boolean; extraFirstYearCents?: number; extraYearlyCents?: number }>;
  }>;
}
