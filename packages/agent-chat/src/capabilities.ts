import {
  defineMe3AgentCapabilityContract,
  ME3_EMPTY_AGENT_CAPABILITY_SCHEMA,
  validateMe3AgentCapabilityContract,
  type Me3AgentCapabilityApprovalMode,
  type Me3AgentCapabilityContract,
  type Me3AgentCapabilitySideEffect,
} from "@me3/knowledge";

export type CoreChatPlannerIntentKind =
  | "conversation"
  | "read_action"
  | "write_action"
  | "clarify";

export type CoreChatSideEffectLevel = "none" | "read" | "write";

export type CoreChatCapabilityContract = Me3AgentCapabilityContract & {
  handler: {
    surface: "chat";
    route: string;
  };
  chat: {
    intentKind: Exclude<CoreChatPlannerIntentKind, "clarify">;
    sideEffectLevel: CoreChatSideEffectLevel;
  };
};

export const CORE_CHAT_CAPABILITIES = [
  defineCoreChatCapability({
    id: "core.agent-chat.conversation",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Answer in chat",
    summary: "Answer setup, capability, context, and planning questions in chat.",
    category: "assistant",
    handler: {
      surface: "chat",
      route: "model",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    auditEventKind: "core_chat_conversation",
    examples: {
      positive: [
        "What tools can you access here?",
        "I am setting up ME3 for the first time. What can you do?",
      ],
      negative: ["Do I have any pending reminders?"],
    },
    chat: {
      intentKind: "conversation",
      sideEffectLevel: "none",
    },
  }),
  defineCoreChatCapability({
    id: "core.web.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Search the public web",
    summary:
      "Research current public-web information and return grounded answers with source links. Use this for products, devices and things to buy. When the owner wants a person, provider, business or service, run it alongside core_people_search so they see both outside options and people on ME3.",
    category: "web",
    handler: {
      surface: "chat",
      route: "core.web.search",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          description: "The current public-web question or topic to research.",
        },
        resultLimit: {
          type: "integer",
          description: "Maximum sources to return, from 1 to 10. Defaults to 5.",
        },
        freshnessMaxAgeSeconds: {
          type: "integer",
          description: "Optional maximum source age in seconds for time-sensitive research.",
        },
        allowedDomains: {
          type: "array",
          description: "Optional bare domains to restrict the search to.",
          items: { type: "string" },
        },
        blockedDomains: {
          type: "array",
          description: "Optional bare domains to exclude from the search.",
          items: { type: "string" },
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_web_searched",
    examples: {
      positive: [
        "What changed in Cloudflare Agents this week?",
        "Research the latest battery recycling regulations in Ireland.",
      ],
      negative: ["Search my mailbox for Cloudflare."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.web.open",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Open a public web page",
    summary:
      "Open a selected public web page and return bounded readable content for research.",
    category: "web",
    handler: {
      surface: "chat",
      route: "core.web.open",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: {
          type: "string",
          description: "An absolute public HTTP or HTTPS URL from the owner or search results.",
        },
        retrievalMode: {
          type: "string",
          description: "Use auto unless the owner explicitly asks for static page content.",
          enum: ["auto", "static"],
        },
        maxCharacters: {
          type: "integer",
          description: "Maximum readable characters to return, from 1,000 to 50,000.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_web_opened",
    examples: {
      positive: [
        "Open the Cloudflare Agents documentation page I linked.",
        "Read the source you found about Browser Run.",
      ],
      negative: ["Search the web for Browser Run."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.docs.read",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Read the ME3 docs",
    summary:
      "Read ME3's own help docs: setting up email, a custom domain, file storage and AI, self-hosting and its costs, moving to your own hosting, the ME3 apps, and deleting an account. Use it before answering how ME3 itself works or how to set it up, instead of guessing or searching the web. If one of your tools can do the step, do it; use the docs for the steps the owner must take themselves, and link the web version.",
    category: "assistant",
    handler: {
      surface: "chat",
      route: "core.docs.read",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        section: {
          type: "string",
          description: "Optional section title, such as Email or Delete your account. Leave it out to read all the docs.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_docs_read",
    examples: {
      positive: [
        "How do I set up email on my own domain?",
        "How do I move to my own hosting?",
      ],
      negative: ["Search my mailbox for the Cloudflare invoice."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.mailbox.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Search mailbox",
    summary: "Search the owner's mailbox and return scoped message summaries with stable IDs.",
    category: "email",
    handler: {
      surface: "chat",
      route: "core.mailbox.search",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["mailbox"],
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional search keywords. Every space-separated term must match the message's subject, sender, recipient, or body; terms may match different fields." },
        direction: {
          type: "string",
          description: "Optional message direction.",
          enum: ["inbound", "outbound"],
        },
        folder: { type: "string", description: "Optional mailbox folder." },
        unread: { type: "boolean", description: "Whether to return only unread inbound mail." },
        limit: { type: "integer", description: "Maximum summaries to return, from 1 to 20." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_mailbox_searched",
    examples: {
      positive: ["Find the latest email from Ada about the launch."],
      negative: ["Draft an email to Ada."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.mailbox.read",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Read mailbox message",
    summary: "Read one owner-scoped mailbox message using its stable message ID.",
    category: "email",
    handler: {
      surface: "chat",
      route: "core.mailbox.read",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["mailbox"],
    inputSchema: {
      type: "object",
      required: ["messageId"],
      properties: {
        messageId: { type: "string", description: "Stable mailbox message ID from search results." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_mailbox_message_read",
    examples: {
      positive: ["Read the full email you found from Ada."],
      negative: ["Search my mailbox for Ada."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.mailbox.draft",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Save mailbox draft",
    summary: "Write an email for the owner: saves a draft in the Core mailbox without sending it and shows it in Chat as an editable card. For a contact, give contactId from a contacts read and omit `to`: the contact's saved email is used. When no address is known, omit `to`; the card asks the owner for it.",
    category: "email",
    handler: {
      surface: "chat",
      route: "core.mailbox.draft",
    },
    sideEffect: "external_draft",
    approvalMode: "none",
    requiresSetup: ["mailbox"],
    inputSchema: {
      type: "object",
      required: ["subject", "body"],
      properties: {
        to: { type: "string", description: "Recipient email address. Omit when no address is known; never guess one.", format: "email" },
        recipientName: { type: "string", description: "Recipient's name, for the card when no address is known." },
        contactId: { type: "string", description: "Stable contact ID of the recipient from a contacts read; supplies their saved email when `to` is omitted." },
        subject: { type: "string", description: "Draft email subject." },
        body: { type: "string", description: "Plain-text email body." },
        replyToMessageId: {
          type: "string",
          description: "Optional stable mailbox message ID when drafting a reply.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_mailbox_draft_saved",
    examples: {
      positive: ["Save that email draft to /email for review."],
      negative: ["Create an email to Ada about the launch."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.calendar.events.list",
    owner: "plugin",
    pluginId: "me3.calendar",
    ownerFacingLabel: "List calendar events",
    summary:
      "Read the owner's calendar for an inclusive date range of up to 31 days: personal and imported events plus confirmed website bookings (bookings are read-only here).",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.calendar.events.list",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["calendar.events"],
    inputSchema: {
      type: "object",
      required: ["dateFrom", "dateTo"],
      properties: {
        dateFrom: {
          type: "string",
          description: "Inclusive start date as YYYY-MM-DD in the owner's timezone.",
          format: "date",
        },
        dateTo: {
          type: "string",
          description:
            "Inclusive end date as YYYY-MM-DD in the owner's timezone, no more than 31 days after dateFrom.",
          format: "date",
        },
        limit: {
          type: "integer",
          description: "Maximum events to return, from 1 to 50. Defaults to 30.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "calendar_events_read",
    examples: {
      positive: [
        "What is on my calendar today?",
        "Show my calendar events for next week.",
      ],
      negative: [
        "Remind me tomorrow to call Sam.",
        "What calendar tools can you use?",
      ],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.calendar.availability",
    owner: "plugin",
    pluginId: "me3.calendar",
    ownerFacingLabel: "Check free calendar slots",
    summary: "Find free slots using the owner's booking time types, confirmed bookings, personal and imported events, and booking buffers.",
    category: "calendar",
    handler: { surface: "chat", route: "core.calendar.availability" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["calendar.events", "booking"],
    inputSchema: {
      type: "object",
      required: ["dateFrom", "dateTo"],
      properties: {
        dateFrom: { type: "string", description: "Inclusive first local date, YYYY-MM-DD.", format: "date" },
        dateTo: { type: "string", description: "Inclusive last local date, YYYY-MM-DD.", format: "date" },
        timeTypeId: { type: "string", description: "Optional booking time type ID." },
        durationMinutes: { type: "integer", description: "Optional desired duration; selects a matching booking time type." },
        limit: { type: "integer", description: "Maximum free slots, 1 to 50." },
      },
      additionalProperties: false,
    },
    auditEventKind: "calendar_availability_read",
    examples: { positive: ["When am I free next week for a 30-minute call?"], negative: ["What bookings do I have?"] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.calendar.event.create",
    owner: "plugin",
    pluginId: "me3.calendar",
    ownerFacingLabel: "Create calendar event",
    summary:
      "Create a private event in the owner's ME3 calendar, converting the requested wall time from its source timezone into the calendar display timezone.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.calendar.event.create",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["calendar.events"],
    inputSchema: {
      type: "object",
      required: ["title", "startDate", "startTime", "startTimezone"],
      properties: {
        title: { type: "string", description: "Use the owner's event description as the title, for example 'Planning review' from 'Add a planning review tomorrow at 2pm'." },
        startDate: {
          type: "string",
          description: "Event date as YYYY-MM-DD in startTimezone.",
          format: "date",
        },
        startTime: {
          type: "string",
          description: "Event start wall time as 24-hour HH:MM in startTimezone.",
        },
        startTimezone: {
          type: "string",
          description:
            "IANA timezone governing startDate and startTime, such as Asia/Kolkata. Never use an abbreviation such as IST.",
        },
        calendarTimezone: {
          type: "string",
          description:
            "IANA timezone used to display the saved event. Omit to use the owner's timezone.",
        },
        durationMinutes: {
          type: "integer",
          description: "Event duration from 1 to 1440 minutes. Defaults to 60.",
        },
        notes: { type: "string", description: "Optional event notes." },
        location: { type: "string", description: "Optional event location." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_calendar_event_created",
    examples: {
      positive: [
        "Add the Yantra webinar on 23 August at 6pm India time to my Ireland calendar.",
        "Put lunch on my calendar tomorrow at 1pm.",
      ],
      negative: [
        "What is on my calendar tomorrow?",
        "Arrange a catch-up with Sarah.",
      ],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.calendar.event.reschedule",
    owner: "plugin",
    pluginId: "me3.calendar",
    ownerFacingLabel: "Reschedule calendar event",
    summary: "Move one timed event in the owner's personal ME3 calendar, preserving its duration and display timezone. List events first to obtain the stable event ID. Imported and recurring events cannot be moved.",
    category: "calendar",
    handler: { surface: "chat", route: "core.calendar.event.reschedule" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["calendar.events"],
    inputSchema: {
      type: "object",
      required: ["eventId", "startDate", "startTime", "startTimezone"],
      properties: {
        eventId: { type: "string", description: "Stable ID returned by calendar events list. Never infer an ID from a title." },
        startDate: { type: "string", description: "New event date as YYYY-MM-DD in startTimezone.", format: "date" },
        startTime: { type: "string", description: "New wall time as 24-hour HH:MM in startTimezone." },
        startTimezone: { type: "string", description: "IANA timezone for the new date and wall time." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_calendar_event_rescheduled",
    examples: {
      positive: ["Move my planning session tomorrow to 1:30pm."],
      negative: ["What is on my calendar tomorrow?"],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.calendar.event.cancel",
    owner: "plugin",
    pluginId: "me3.calendar",
    ownerFacingLabel: "Cancel calendar event",
    summary: "Request cancellation of one timed personal event, then cancel it only after the owner replies with the exact confirmation phrase shown. List events first for the stable ID. Imported and recurring events cannot be cancelled.",
    category: "calendar",
    handler: { surface: "chat", route: "core.calendar.event.cancel" },
    sideEffect: "write_internal_active",
    approvalMode: "approval_required",
    requiresSetup: ["calendar.events"],
    inputSchema: {
      type: "object",
      required: ["eventId"],
      properties: { eventId: { type: "string", description: "Stable event ID returned by calendar list." } },
      additionalProperties: false,
    },
    auditEventKind: "core_calendar_event_cancelled",
    examples: { positive: ["Cancel my planning session tomorrow."], negative: ["Move my planning session tomorrow."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.contacts.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Search contacts",
    summary:
      "Search the owner's private contacts by name, or omit query to list up to 10 recent active contacts. This is a bounded page, not the entire address book. Report whether each contact has a connected ME3 assistant through Soulink. Use this for contact-list follow-ups, not public people discovery.",
    category: "messaging",
    handler: {
      surface: "chat",
      route: "core.contacts.search",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["soulink"],
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional contact name to search for. Omit to list recent active contacts.",
        },
        limit: {
          type: "integer",
          description: "Maximum contacts to return, from 1 to 10. Defaults to 5.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_contacts_searched",
    examples: {
      positive: ["Find Sarah in my contacts.", "Which contacts have a ME3 assistant?"],
      negative: ["Arrange a catch-up with Sarah."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.messages.draft",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Draft a message",
    summary:
      "Draft a short chat message to one person the owner knows, for 'tell X ...' or 'message X ...'. The owner's app shows it as a card with Edit and Send and only the owner sends it; this never sends and cannot read messages. Give `to` as the name the owner said (or contactId from a contacts read) and `text` written as the owner would say it to that person, in the first person. Call it straight away, without searching contacts first: it finds people by name, Soulink handle or a near spelling, and checks Soulink for new links. Only if the result says the name is unknown or ambiguous, ask who.",
    category: "messaging",
    handler: {
      surface: "chat",
      route: "core.messages.draft",
    },
    sideEffect: "external_draft",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        to: { type: "string", description: "The person's name as the owner said it, e.g. 'Erum'." },
        contactId: { type: "string", description: "Stable contact ID from a contacts read, when known or after the owner picked one." },
        text: { type: "string", description: "The message itself, in the owner's voice, addressed to the person." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_message_drafted",
    examples: {
      positive: ["Tell Erum I'm running late.", "Message Sam that the keys are under the mat."],
      negative: ["Email Erum about next week.", "What did Erum say?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.outreach.list",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "List outreach",
    summary:
      "List the owner's outreach prospects from People: who they contacted to win work, what was offered, the status (new = not written to yet, sent, replied, booked, converted = agreed, not_interested, no_response) and the follow-up date. Use filter 'due' for who needs a follow-up now.",
    category: "messaging",
    handler: { surface: "chat", route: "core.outreach.list" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        filter: { type: "string", enum: ["open", "due", "all"], description: "open (default): still in play. due: follow-up date has passed. all: includes agreed and closed." },
        limit: { type: "integer", description: "Maximum prospects to return, from 1 to 50. Defaults to 25." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_outreach_listed",
    examples: { positive: ["Who do I need to follow up with?", "How is my association outreach going?"], negative: ["Find Sarah in my contacts."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.outreach.save",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Save outreach prospect",
    summary:
      "Save or update one outreach prospect in the owner's People: an organisation or person the owner wants to contact to win work, with what was offered and when to follow up. Call it once per prospect. Use it for 'email these associations' or 'track these as outreach' before drafting. It sends nothing and never marks anyone Sent: a sent email does that. Only save people or organisations the owner named or approved; a web search result is a suggestion to show the owner, not a reason to save or contact anyone. Never invent an email address: leave it out when unknown.",
    category: "messaging",
    handler: { surface: "chat", route: "core.outreach.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Stable contact ID from core_outreach_list or core_contacts_search when updating someone already saved." },
        name: { type: "string", description: "The person's name, or the organisation's when no person is known. Required for someone new." },
        email: { type: "string", description: "Their email address, only when the owner gave it or it was read from a source. Never guess." },
        organisation: { type: "string", description: "The organisation they are with." },
        offer: { type: "string", description: "What the owner is offering them, in a few words." },
        status: { type: "string", enum: ["new", "sent", "replied", "booked", "converted", "not_interested"], description: "Only when the owner says what happened, e.g. 'IACP said no'. Leave out for someone new." },
        followUpInDays: { type: "integer", description: "Set the follow-up date this many days from now, 1 to 90, when the owner asks for one." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_outreach_saved",
    examples: {
      positive: ["Track IACP and IMTA as outreach, I'm offering a member discount.", "Mark Yoga Therapy Ireland as agreed."],
      negative: ["Add Sarah's phone number to my contacts."],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.people.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Find people",
    summary:
      "Find a person, provider, business, service, skill, or collaborator across the owner's Soulink Links and the ME3 network, such as 'I need a parent coach' or 'do I know a developer?'. Run core_web_search alongside it for the same request. Do not use it for products, devices or things to buy: use core_web_search, unless the owner asks for something on ME3 by name. When the owner wants to book or buy from someone found here, offerings with agentCheckout can be checked live and bought with core_payments_network_check and core_payments_propose_network. Several things from one seller go in a single core_payments_propose_network call (items), so the owner approves and pays once. Say which results are on the ME3 network, show their badges, and never hide a clearly better outside option. When the owner asks for someone free on a day or in a period, pass availableFrom and availableTo.",
    category: "messaging",
    handler: {
      surface: "chat",
      route: "core.people.search",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          description: "Plain-language need, service, skill, or profile to find.",
        },
        offeringType: {
          type: "string",
          description: "Optional filter for services or products.",
          enum: ["service", "product"],
        },
        offeringKind: {
          type: "string",
          description: "Optional filter for bookings (1:1 sessions), events (classes and retreats) or products.",
          enum: ["booking", "event", "product"],
        },
        countryCode: {
          type: "string",
          description: "Optional two-letter country code filter, such as IE or GB.",
        },
        limit: {
          type: "integer",
          description: "Maximum matches to return, from 1 to 10. Defaults to 5.",
        },
        includeMe: {
          type: "boolean",
          description: "Also return the owner's own public listing (marked self: true), only when they want to see how an assistant finds them. Defaults to false.",
        },
        availableFrom: {
          type: "string",
          format: "date",
          description: "When the owner wants someone free or available on a day or in a period (\"free on Saturday\", \"this week\", \"tomorrow afternoon\"), the first day as YYYY-MM-DD in their timezone. Only people with a bookable time then are returned, each with nextFree, their first free time. Leave out when no day or availability was mentioned.",
        },
        availableTo: {
          type: "string",
          format: "date",
          description: "The last day of that period as YYYY-MM-DD, at most 7 days after availableFrom. Same as availableFrom for a single day.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_people_searched",
    examples: {
      positive: [
        "Find me a parent coach.",
        "Do I know a product designer in Ireland?",
        "Who could photograph an event in Galway?",
      ],
      negative: ["Explain what a parent coach does.", "Find me a device to talk to my kids that is not a smartphone."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.domain.options",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Find a domain for your site",
    summary:
      "Show the owner domains they can get for their website through ME3, such as theirname.com, as cards they tap to get one. Use it whenever the owner asks for their own domain, a .com, a web address or a custom domain, or asks how to put their site on one, and right after their site goes live if they ask what's next. Pass query only when they named the domain or words they want; otherwise leave it out and ME3 uses their site name. Never say you bought or registered a domain, never ask for their address or phone (the app collects them), and never send them to another registrar.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.domain.options",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Words or a full domain the owner wants, such as \"river bakery\" or \"riverbakery.com\". Leave out to use their site name.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_site_domain_options",
    examples: {
      positive: ["Can I get my own .com?", "Put my site on riverbakery.com.", "How do I get a custom domain?"],
      negative: ["What is a domain name?", "Connect the domain I bought at GoDaddy."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.scheduling.request_profile",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Request time with a public Soulink profile",
    summary:
      "Send a free one-to-one meeting request to one exact public Soulink profile previously selected by its stable profile ID. This does not create a Link or contact.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.scheduling.request_profile",
    },
    sideEffect: "external_send",
    approvalMode: "approval_required",
    requiresSetup: ["me3.app", "soulink", "calendar.events"],
    inputSchema: {
      type: "object",
      required: ["profileId", "confirmed"],
      properties: {
        profileId: {
          type: "string",
          description: "Stable profile ID copied exactly from one unambiguous public Soulink profile result.",
        },
        durationMinutes: {
          type: "integer",
          description: "Optional meeting duration from 15 to 180 minutes. Defaults to 30.",
        },
        dateFrom: {
          type: "string",
          description: "Optional inclusive start date as YYYY-MM-DD in the owner's timezone.",
          format: "date",
        },
        dateTo: {
          type: "string",
          description: "Optional inclusive end date as YYYY-MM-DD in the owner's timezone.",
          format: "date",
        },
        reason: {
          type: "string",
          description: "Optional short reason or agenda to share with the profile owner.",
        },
        confirmed: {
          type: "boolean",
          description: "True only when the owner explicitly asked to send this meeting request.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_public_profile_scheduling_requested",
    examples: {
      positive: [
        "Request a 30-minute meeting with the second public profile result.",
        "Ask that selected profile to meet next week about the launch.",
      ],
      negative: [
        "Tell me more about the second result.",
        "Add that person to my contacts.",
      ],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.scheduling.book_free_call",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Book a free call",
    summary:
      "Book a free one-to-one call on another ME3 site for the owner, the way a visitor books from that site. Use it for a free offering (no price) of a person found with core_people_search, never for the owner's own listing. Call it as soon as the owner asks to book, without asking for a date or time: ME3 reads that site's live times, picks the earliest that fits any wish they gave, and shows it for approval; after approval it books the time with the owner's name and email and adds it to their calendar. Paid offerings are booked on the person's own site instead: give the owner the link.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.scheduling.book_free_call",
    },
    sideEffect: "external_send",
    approvalMode: "approval_required",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: {
        profileId: {
          type: "string",
          description: "Stable profileId copied exactly from one core_people_search result.",
        },
        offeringId: {
          type: "string",
          description: "The free offering's id from that result, such as service:intro-call. Defaults to the person's first free call.",
        },
        date: {
          type: "string",
          description: "Optional day the owner asked for as YYYY-MM-DD in their timezone. Defaults to the next free time within a week.",
          format: "date",
        },
        time: {
          type: "string",
          description: "Optional earliest time of day the owner asked for as HH:MM in their timezone.",
        },
        notes: {
          type: "string",
          description: "Optional one-line note for the person, in the owner's words.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_free_call_booked",
    examples: {
      positive: [
        "Book Kieran's free call for me.",
        "Book the free 20-minute call with the first result on Thursday afternoon.",
      ],
      negative: [
        "Tell me more about the first result.",
        "Buy the second result's workshop.",
      ],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.scheduling.request",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Request time with a contact",
    summary:
      "Ask a Soulink contact's ME3 assistant for mutual availability. Duration defaults to 30 minutes and the date window defaults to the next seven local calendar days.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.scheduling.request",
    },
    sideEffect: "external_send",
    approvalMode: "none",
    requiresSetup: ["soulink", "calendar.events"],
    inputSchema: {
      type: "object",
      required: ["contact"],
      properties: {
        contact: {
          type: "string",
          description: "Contact name from the owner's synced contacts.",
        },
        durationMinutes: {
          type: "integer",
          description: "Optional meeting duration from 15 to 180 minutes. Defaults to 30.",
        },
        dateFrom: {
          type: "string",
          description: "Optional inclusive start date as YYYY-MM-DD in the owner's timezone.",
          format: "date",
        },
        dateTo: {
          type: "string",
          description: "Optional inclusive end date as YYYY-MM-DD in the owner's timezone.",
          format: "date",
        },
        reason: {
          type: "string",
          description: "Optional short reason or agenda to share with the other assistant.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_scheduling_requested",
    examples: {
      positive: [
        "Arrange a catch-up with Sarah.",
        "Find 45 minutes with Chris next week to discuss the launch.",
      ],
      negative: ["Book the first option you showed me."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.scheduling.approve",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Offer or choose scheduling times",
    summary:
      "Authorize the exact mutual times an incoming requester may choose, or choose one exact time offered by the recipient.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.scheduling.approve",
    },
    sideEffect: "external_write",
    approvalMode: "approval_required",
    requiresSetup: ["soulink", "calendar.events"],
    inputSchema: {
      type: "object",
      required: ["confirmed"],
      properties: {
        contact: {
          type: "string",
          description: "Optional contact name used to identify the open scheduling request.",
        },
        option: {
          type: "integer",
          description: "Optional 1-based option number previously shown to the owner.",
        },
        confirmed: {
          type: "boolean",
          description: "True only after the owner explicitly approves this scheduling action.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_scheduling_approved",
    examples: {
      positive: ["Offer these times to Sarah.", "Book option 2 with Sarah."],
      negative: ["What times could work with Sarah?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.scheduling.decline",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Decline a scheduling request",
    summary:
      "Decline or cancel an open scheduling request and notify the other owner's ME3 assistant.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.scheduling.decline",
    },
    sideEffect: "external_send",
    approvalMode: "none",
    requiresSetup: ["soulink", "calendar.events"],
    inputSchema: {
      type: "object",
      properties: {
        contact: {
          type: "string",
          description: "Optional contact name used to identify the open scheduling request.",
        },
        reason: {
          type: "string",
          description: "Optional brief reason to share with the other owner.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_scheduling_declined",
    examples: {
      positive: [
        "Decline Sarah's scheduling request.",
        "Don't book that time with Chris.",
      ],
      negative: ["What times could work with Sarah?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.reminders.list",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "List reminders",
    summary: "List upcoming reminders or prepare a read-only named move/cancel selection; show exact choicePrompt.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.reminders.list",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["calendar.reminders"],
    inputSchema: {
      type: "object",
      properties: {
        selectionOperation: { type: "string", enum: ["update", "cancel"], description: "Prepare choices only; omit for an ordinary list." },
        reminderTitle: { type: "string", description: "Owner-requested exact title; required with selectionOperation." },
        date: { type: "string", description: "Update proposal: future local YYYY-MM-DD." },
        time: { type: "string", description: "Update proposal: local HH:MM." },
        timezone: { type: "string", description: "IANA zone; default owner timezone." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_reminders_listed",
    examples: {
      positive: ["Do I have any upcoming reminders?"],
      negative: ["I want to test reminders, calendar, and tasks."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.reminders.create",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Create reminder",
    summary: "Create a reminder. Never ask the owner for a day or time: pick a sensible one and say when it is set for. Vague times: this weekend → Saturday 09:00, tomorrow or a named day → 09:00, tonight or this evening → 19:00, this afternoon → 14:00, next week → Monday 09:00. Omit date and time when the owner gave none; ME3 then uses tomorrow at 09:00.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.reminders.create",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["calendar.reminders"],
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", description: "Reminder title." },
        notes: { type: "string", description: "Optional reminder notes." },
        date: {
          type: "string",
          description: "Future local YYYY-MM-DD; ME3 converts timezone. Omit for tomorrow.",
        },
        time: { type: "string", description: "Local HH:MM (24h); noon 12:00. Omit for 09:00." },
        timezone: { type: "string", description: "IANA zone for local date/time; default owner timezone." },
        recurrence: {
          type: "string",
          description: "Optional daily, weekly, monthly, yearly, or custom recurrence.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_reminder_created",
    examples: {
      positive: ["Remind me tomorrow at 9 to follow up with Sam."],
      negative: ["What reminder tools can you use?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.reminders.update",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Update reminder",
    summary: "Move by stable ID or exact owner-requested title. Duplicates return choices without writing.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.reminders.update",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["calendar.reminders"],
    inputSchema: {
      type: "object",
      required: ["date", "time"],
      properties: {
        reminderId: { type: "string", description: "Known stable ID; supply this or reminderTitle. Never invent." },
        reminderTitle: { type: "string", description: "Exact current owner-requested title; duplicate matches return choices." },
        title: { type: "string", description: "New title only when the owner requests a rename. Omit to preserve the existing title." },
        notes: { type: "string", description: "Optional updated reminder notes." },
        date: {
          type: "string",
          description: "New future local YYYY-MM-DD; ME3 converts timezone.",
        },
        time: { type: "string", description: "New local HH:MM (24h); noon 12:00." },
        timezone: { type: "string", description: "IANA zone for local date/time; default owner timezone." },
        recurrence: {
          type: "string",
          description: "Optional updated recurrence.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_reminder_updated",
    examples: {
      positive: ["Move that reminder to tomorrow at 10."],
      negative: ["What reminders are pending?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.reminders.cancel",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Cancel reminder",
    summary: "Cancel by stable ID or exact owner-requested title. Duplicates return choices without writing.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.reminders.cancel",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["calendar.reminders"],
    inputSchema: {
      type: "object",
      properties: {
        reminderId: { type: "string", description: "Known stable ID; supply this or reminderTitle. Never invent." },
        reminderTitle: { type: "string", description: "Exact current owner-requested title; duplicate matches return choices." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_reminder_cancelled",
    examples: {
      positive: ["Cancel the reminder to call Sam."],
      negative: ["List my reminders."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.bookings.lookup",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Look up website bookings",
    summary:
      "Read the owner's upcoming confirmed website bookings, including guests, times, duration, site, and notes.",
    category: "calendar",
    handler: {
      surface: "chat",
      route: "core.bookings.lookup",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["booking"],
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          description: "Maximum upcoming bookings to return, from 1 to 20.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_bookings_lookup",
    examples: {
      positive: ["Can you check my upcoming bookings this week?"],
      negative: [
        "I want to test bookings and calendar features.",
        "Trim this booking confirmation email: join my call room on {{ bookingTime }}.",
      ],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.starter.draft",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Draft your website",
    summary:
      "Draft the owner's whole first website in ONE call from their description of their work: bio, headline, location, links, an About page and their services. ME3 adds a free 30-minute clarity call with bookings on, a newsletter signup, a theme and a banner photo of their work made from bannerScene, keeps their existing photo, and shows a draft card the owner can restyle, edit and publish; nothing goes live until they publish. Use it whenever the owner asks you to build, make or set up a website or site and says what they do, even in one sentence (\"I teach yoga in Galway\" is enough): call it straight away and do not interview them first, because the card lets them change anything. Never say you cannot build websites. Before calling: open each public link the owner gave with core_web_open and use what you read; skip a link that needs a login and say so in one line. Ask one short question only when you cannot tell what they offer. Invent no prices and no facts. Never mention the Mission.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.starter.draft",
    },
    sideEffect: "write_internal_draft",
    approvalMode: "approval_required",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["bio", "about", "services"],
      properties: {
        headline: {
          type: "string",
          description: "One line under the name, up to 120 characters: what they do and where, e.g. \"Career coach · Leeds and online\".",
        },
        bio: {
          type: "string",
          description: "Two or three plain sentences in the owner's voice, up to 600 characters: who they help, with what, and how it happens. No prices.",
        },
        location: {
          type: "string",
          description: "Town or city and country from the answer, e.g. \"Leeds, UK\". Omit when unknown.",
        },
        links: {
          type: "array",
          description: "Absolute https URLs the owner gave or that core_web_open confirmed, at most 8. Leave out links that need a login.",
          items: { type: "string" },
        },
        about: {
          type: "string",
          description: "The About page in Markdown, up to 6,000 characters: the story of the work, who it is for, and where and how it happens, from the answer and any pages read. No invented facts or prices.",
        },
        services: {
          type: "array",
          description: "What the owner offers, inferred from the answer, at most 6, without prices (the site says \"Ask about it\"). One entry per offer as \"Title: one-sentence description\", e.g. \"6-week programme: six weekly video calls to plan and make your move\". ME3 adds the free 30-minute clarity call itself; do not list it.",
          items: { type: "string" },
        },
        missionWho: {
          type: "string",
          description: "Private Mission, drafted from the same answer and saved only when the owner has none; never published, never mentioned. Who they help, e.g. people who've outgrown their job.",
        },
        missionChange: {
          type: "string",
          description: "Private Mission: the change they want for those people, as a verb phrase, e.g. work out what's next and make the move.",
        },
        missionHow: {
          type: "string",
          description: "Private Mission: how they help, as a verb phrase, e.g. 1:1 coaching over video.",
        },
        missionWhy: {
          type: "string",
          description: "Private Mission, optional: why it matters to them, only if the answer says.",
        },
        bannerScene: {
          type: "string",
          description: "Always give one: the photo for the top of their site, as a short scene of the place or things of their work with nobody in it, up to 300 characters, e.g. \"a bright modern hair salon in Galway, styling chairs and round mirrors\" or \"a tidy car repair garage, a hatchback on the lift, tools on the wall\". Fit it to their trade and town. ME3 makes the photo, free; never mention cost.",
        },
        theme: {
          type: "string",
          enum: ["warm", "meadow", "paper"],
          description: "Only when the owner asked for a look. The card lets them switch later.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "site_starter_drafted",
    examples: {
      positive: [
        "Build my website. About my work: I'm a career coach in Leeds, I help people in their 30s and 40s work out what's next over 1:1 video calls.",
        "Draft my site from this: I run a small bakery in Cork and do wedding cakes to order.",
        "I teach yoga in Galway. Build me a simple website where people can book a free 30-minute intro class.",
      ],
      negative: ["Add a landing page for my workshop.", "Change my site's banner."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.landing_page.designs",
    owner: "plugin",
    pluginId: "me3.landing-pages",
    ownerFacingLabel: "List landing-page designs",
    summary: "List the replaceable starter design packs available for ME3 landing pages.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.landing_page.designs",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["landing-pages"],
    auditEventKind: "landing_page_designs_listed",
    examples: {
      positive: ["What landing-page designs can I choose from?"],
      negative: ["Show my blog posts."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.landing_page.list",
    owner: "plugin",
    pluginId: "me3.landing-pages",
    ownerFacingLabel: "List landing-page drafts",
    summary: "List landing pages for an owner profile site with stable page and design IDs.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.landing_page.list",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["landing-pages"],
    inputSchema: {
      type: "object",
      properties: {
        site: {
          type: "string",
          description: "Optional profile-site username or custom domain.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "landing_pages_listed",
    examples: {
      positive: ["Show the landing pages on my site."],
      negative: ["Create a new event landing page."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.landing_page.create",
    owner: "plugin",
    pluginId: "me3.landing-pages",
    ownerFacingLabel: "Create landing-page draft",
    summary: "Create a reviewable landing-page draft from an owner brief using a versioned starter design.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.landing_page.create",
    },
    sideEffect: "write_internal_draft",
    approvalMode: "none",
    requiresSetup: ["landing-pages"],
    inputSchema: {
      type: "object",
      required: ["purpose", "brief"],
      properties: {
        site: {
          type: "string",
          description:
            "Optional. New pages always go on the owner's website, so this can be left out.",
        },
        slug: {
          type: "string",
          description: "Optional short URL path. ME3 derives one when omitted.",
        },
        purpose: {
          type: "string",
          description: "The page's functional purpose.",
          enum: ["event", "service", "waitlist"],
        },
        designPackId: {
          type: "string",
          description: "Optional compatible starter design-pack ID. Omit for the recommended design.",
          enum: ["starter-event-01", "starter-service-01", "starter-waitlist-01", "clinical-editorial-01"],
        },
        brief: {
          type: "string",
          description: "The factual offer, event, or launch brief supplied by the owner.",
        },
        headline: {
          type: "string",
          description: "Optional polished page headline grounded in the brief.",
        },
        subheadline: {
          type: "string",
          description: "Optional concise introduction grounded in the brief.",
        },
        highlights: {
          type: "string",
          description: "Optional newline-separated highlights as Title: explanation.",
        },
        ctaLabel: {
          type: "string",
          description: "Optional primary button label.",
        },
        imageQuery: {
          type: "string",
          description:
            "Optional concise visual search phrase grounded in the brief, such as 'calm yoga studio natural light'.",
        },
        accentColor: {
          type: "string",
          description: "Optional six-digit hex accent color explicitly requested by the owner.",
        },
        backgroundColor: {
          type: "string",
          description: "Optional six-digit hex page background explicitly requested by the owner.",
        },
        textColor: {
          type: "string",
          description: "Optional six-digit hex primary text color explicitly requested by the owner.",
        },
        fontPreset: {
          type: "string",
          description: "Optional controlled font direction explicitly requested by the owner.",
          enum: ["editorial", "bold", "modern"],
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "landing_page_draft_created",
    examples: {
      positive: [
        "Create a landing page for my Saturday breathwork workshop in Dublin.",
        "Build a waitlist page for my new coaching product.",
      ],
      negative: ["Brainstorm landing-page ideas with me."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.landing_page.update",
    owner: "plugin",
    pluginId: "me3.landing-pages",
    ownerFacingLabel: "Update landing-page draft",
    summary: "Revise the content, image, primary action, styling, or design pack of an existing landing-page draft.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.landing_page.update",
    },
    sideEffect: "write_internal_draft",
    approvalMode: "none",
    requiresSetup: ["landing-pages"],
    inputSchema: {
      type: "object",
      required: ["pageId"],
      properties: {
        site: {
          type: "string",
          description: "Optional profile-site username or custom domain.",
        },
        pageId: {
          type: "string",
          description: "Stable page ID returned by the landing-page list or create tool.",
        },
        designPackId: {
          type: "string",
          description: "Optional compatible replacement design-pack ID.",
          enum: ["starter-event-01", "starter-service-01", "starter-waitlist-01", "clinical-editorial-01"],
        },
        headline: { type: "string", description: "Optional replacement headline." },
        subheadline: { type: "string", description: "Optional replacement introduction." },
        highlights: {
          type: "string",
          description: "Optional newline-separated replacement highlights as Title: explanation.",
        },
        ctaLabel: { type: "string", description: "Optional replacement primary button label." },
        imageQuery: {
          type: "string",
          description:
            "Optional concise visual search phrase for a replacement hero image, grounded in the owner's request.",
        },
        actionType: {
          type: "string",
          description:
            "Optional primary action type. Use subscribe for an email or newsletter signup form.",
          enum: ["link", "subscribe"],
        },
        actionHref: {
          type: "string",
          description:
            "Optional internal path or HTTPS destination when the primary action type is link.",
        },
        accentColor: {
          type: "string",
          description: "Optional six-digit hex accent color explicitly requested by the owner.",
        },
        backgroundColor: {
          type: "string",
          description: "Optional six-digit hex page background explicitly requested by the owner.",
        },
        textColor: {
          type: "string",
          description: "Optional six-digit hex primary text color explicitly requested by the owner.",
        },
        fontPreset: {
          type: "string",
          description: "Optional controlled font direction explicitly requested by the owner.",
          enum: ["editorial", "bold", "modern"],
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "landing_page_draft_updated",
    examples: {
      positive: [
        "Change that landing-page headline and make the call to action Book a place.",
        "Swap the hero image, use a modern font, and add an email signup form.",
      ],
      negative: ["Publish the landing page now."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.sites.blog_post.read",
    owner: "core",
    pluginId: "me3.landing-pages",
    ownerFacingLabel: "Read site blog posts",
    summary:
      "List the owner's profile-site blog posts with previews, or read one named post with its full markdown body.",
    category: "sites",
    handler: {
      surface: "chat",
      route: "core.sites.blog_post.read",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["site_files"],
    inputSchema: {
      type: "object",
      properties: {
        site: {
          type: "string",
          description: "Optional site username, domain, or profile name.",
        },
        post: {
          type: "string",
          description: "Optional blog post title, slug, or file path. Omit to list posts.",
        },
        limit: {
          type: "integer",
          description: "Maximum post previews to return when listing, from 1 to 30.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "site_blog_post_read",
    examples: {
      positive: [
        "Show my blog posts.",
        "Read the blog post about agent context.",
      ],
      negative: ["Create a draft blog post about agent context."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.quotes.save",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Save a quote",
    summary: "Save the exact quote the owner supplies to My quotes. Use only supplied words and attribution; do not find, invent or rewrite quotes, or add journal prose.",
    category: "assistant",
    handler: { surface: "chat", route: "core.quotes.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object", required: ["text"], additionalProperties: false,
      properties: {
        text: { type: "string", description: "Exact quote text from the owner's message, up to 4000 characters." },
        author: { type: "string", description: "Author, if supplied (up to 200 characters)." },
        source: { type: "string", description: "Source, if supplied (up to 500 characters)." },
        sourceUrl: { type: "string", description: "Source HTTP/HTTPS URL, if supplied." },
        areas: { type: "array", items: { type: "string" }, description: "Optional Wheel areas: health, spirituality, work, finances, home, joy." },
      },
    },
    auditEventKind: "quote_saved",
    examples: { positive: ['Save this quote: "Do not spoil what you have by desiring what you have not." — Epicurus'], negative: ["Find me a quote."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.cards.list",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "List custom cards",
    summary: "List the owner's custom Home cards with today's state.",
    category: "assistant",
    handler: { surface: "chat", route: "core.cards.list" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    auditEventKind: "cards_listed",
    examples: { positive: ["How am I doing on my habits?"], negative: ["Make me a habit tracker."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.cards.read",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Read a custom card",
    summary: "Read one custom Home card: its blocks, history and today's state.",
    category: "assistant",
    handler: { surface: "chat", route: "core.cards.read" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: { type: "object", required: ["cardId"], additionalProperties: false, properties: { cardId: { type: "string", description: "Card id from a prior read." } } },
    auditEventKind: "card_read",
    examples: { positive: ["What's my meditation streak?"], negative: ["Add a cold shower to my card."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.cards.create",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Build a custom card",
    summary: "Build a new custom Home card from habit and counter blocks or live data (bookings, money, invoices, enquiries, tasks, reminders, goals). The owner adds it to Home from the preview.",
    category: "assistant",
    handler: { surface: "chat", route: "core.cards.create" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object", required: ["name", "emoji", "blocks"], additionalProperties: false,
      properties: {
        name: { type: "string", description: "Card title." },
        emoji: { type: "string", description: "Card emoji." },
        blocks: { type: "array", items: { type: "string" }, description: "Card rows: habit, counter, stat, progress, days, list or action blocks (full schema on the tool)." },
      },
    },
    auditEventKind: "card_created",
    examples: { positive: ["I want to meditate every morning and run 3 times a week. Make me something to track it.", "Can I see who still owes me money on my Home?"], negative: ["Remind me to meditate at 7."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.cards.update",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Change a custom card",
    summary: "Change a custom Home card's name, emoji or blocks as a new version the owner can roll back.",
    category: "assistant",
    handler: { surface: "chat", route: "core.cards.update" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object", required: ["cardId", "summary"], additionalProperties: false,
      properties: {
        cardId: { type: "string", description: "Card id from a prior read." },
        summary: { type: "string", description: "One line saying what changed." },
        name: { type: "string", description: "New card title." },
        emoji: { type: "string", description: "New card emoji." },
        blocks: { type: "array", items: { type: "string" }, description: "Card rows: habit, counter, stat, progress, days, list or action blocks (full schema on the tool)." },
      },
    },
    auditEventKind: "card_updated",
    examples: { positive: ["Add a cold shower to my Habits card."], negative: ["Make me a new card for reading."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.cards.act",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Use a custom card",
    summary: "Tick a habit, add to a counter, or set a counter or note on a custom Home card for today or a past day.",
    category: "assistant",
    handler: { surface: "chat", route: "core.cards.act" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object", required: ["cardId", "action", "key"], additionalProperties: false,
      properties: {
        cardId: { type: "string", description: "Card id from a prior read." },
        action: { type: "string", enum: ["tick", "add", "set"], description: "tick a habit, add to a counter, or set a value." },
        key: { type: "string", description: "Block key on the card." },
        on: { type: "boolean", description: "tick only: false removes the tick." },
        by: { type: "number", description: "add only: amount to add." },
        value: { type: ["number", "string"], description: "set only: number or note text." },
        date: { type: "string", description: "Local YYYY-MM-DD; default today." },
      },
    },
    auditEventKind: "card_acted",
    examples: { positive: ["Done my meditation.", "Had three glasses of water."], negative: ["Make me a water tracker."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.journal.save",
    owner: "plugin",
    pluginId: "me3.journal",
    ownerFacingLabel: "Save Journal entry",
    summary: "Create, append to, edit, or explicitly replace one private daily Journal entry. Read an existing date first and use its exact revision; create only a missing day. Appending preserves existing writing and formatting. For fixes to existing writing (typos, grammar, a changed word or sentence) use edit, which changes only the words named and keeps everything else. Notes are saved with core_journal_notes_save instead.",
    category: "assistant",
    handler: { surface: "chat", route: "core.journal.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["date", "mode", "expectedRevision"],
      properties: {
        date: { type: "string", format: "date", description: "Exact owner Journal date YYYY-MM-DD." },
        mode: { type: "string", enum: ["create", "append", "replace", "edit"], description: "create for a missing day, append to preserve earlier writing, edit to fix or change specific words, replace only if the owner explicitly asks to replace the full body." },
        body: { type: "string", description: "Required except for edit. The exact new writing only when appending, without added leading separators or blank lines (ME3 inserts the paragraph break); full replacement body for create/replace. Preserve supplied punctuation and line breaks." },
        edits: { type: "array", items: { type: "string" }, description: "edit only: the changes to make as find and replace pairs, each matching exactly one place in the writing (full schema on the tool)." },

        title: { type: "string", description: "Optional title, at most 180 characters. Omit to preserve an existing title." },
        bodyFormat: { type: "string", enum: ["plain_text", "markdown"], description: "New body format for create/replace; append preserves existing format. Defaults to plain_text." },
        expectedRevision: { type: ["integer", "null"], description: "Exact revision from core_journal_read in this turn for append/replace/edit; null only for a missing-day create." },
      },
      additionalProperties: false,
    },
    auditEventKind: "journal_entry_saved",
    examples: { positive: ["Save a Journal entry for today.", "Append this reflection to yesterday's Journal.", "Fix the typos in today's entry."], negative: ["Show my latest Journal entries."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.journal.notes.save",
    owner: "plugin",
    pluginId: "me3.journal",
    ownerFacingLabel: "Save Note",
    summary: "Create, append to, edit, or explicitly replace one of the owner's Notes (the longer, undated writing in Journal > Notes). Read an existing note with core_journal_notes_read first and use its exact ID and revision. For fixes to existing writing (typos, grammar, a changed word or sentence) use edit, which changes only the words named and keeps the note's formatting. Appending adds a paragraph at the end. Daily dated entries are saved with core_journal_save instead.",
    category: "assistant",
    handler: { surface: "chat", route: "core.journal.notes.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["mode", "expectedRevision"],
      properties: {
        noteId: { type: "string", description: "Stable note ID from core_journal_notes_read; omit only for create. Never infer an ID from a title." },
        mode: { type: "string", enum: ["create", "append", "replace", "edit"], description: "create for a new note, append to add to the end, edit to fix or change specific words, replace only if the owner explicitly asks to replace the whole note." },
        body: { type: "string", description: "Required except for edit. The new writing only when appending (ME3 inserts the paragraph break); the full body for create/replace. Preserve supplied punctuation and line breaks." },
        edits: { type: "array", items: { type: "string" }, description: "edit only: the changes to make as find and replace pairs, each matching exactly one place in the writing (full schema on the tool)." },
        title: { type: "string", description: "Optional title, at most 180 characters. Omit to keep the existing title." },
        bodyFormat: { type: "string", enum: ["plain_text", "markdown"], description: "Body format for create/replace; append and edit keep the note's format. Defaults to plain_text." },
        expectedRevision: { type: ["integer", "null"], description: "Exact revision from core_journal_notes_read for append/replace/edit; null only for create." },
      },
      additionalProperties: false,
    },
    auditEventKind: "journal_note_saved",
    examples: { positive: ["Fix the typos in my article.", "Add this paragraph to my launch note.", "Save this as a new note."], negative: ["Read my article about agent context.", "Save a Journal entry for today."] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.journal.read",
    owner: "plugin",
    pluginId: "me3.journal",
    ownerFacingLabel: "Read Journal entries",
    summary:
      "Read the owner's private daily Journal entries (one dated page per day) by latest entries, one exact date, or an inclusive date range. Notes, the owner's longer undated writing in Journal > Notes, are read with core_journal_notes_read instead.",
    category: "assistant",
    handler: {
      surface: "chat",
      route: "core.journal.read",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["mode"],
      properties: {
        mode: {
          type: "string",
          description:
            "Use latest for recent entries, date for one exact day, or range for an inclusive date range.",
          enum: ["latest", "date", "range"],
        },
        date: {
          type: "string",
          description: "Exact Journal date as YYYY-MM-DD when mode is date.",
          format: "date",
        },
        dateFrom: {
          type: "string",
          description: "Inclusive start date as YYYY-MM-DD when mode is range.",
          format: "date",
        },
        dateTo: {
          type: "string",
          description: "Inclusive end date as YYYY-MM-DD when mode is range.",
          format: "date",
        },
        limit: {
          type: "integer",
          description:
            "Maximum entries to return. Latest defaults to 7; range defaults to 31 and all reads are capped at 50.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "journal_entries_read",
    examples: {
      positive: [
        "Read today's Journal entry.",
        "Show my latest seven Journal entries.",
        "Read my Journal from 2026-07-01 through 2026-07-07.",
      ],
      negative: ["Write a Journal entry for today."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.journal.notes.read",
    owner: "plugin",
    pluginId: "me3.journal",
    ownerFacingLabel: "Read Notes",
    summary:
      "Read the owner's Notes: the longer, undated pieces of writing in Journal > Notes (articles, drafts, plans). Without noteId it lists the latest notes with a short preview, optionally one project's or one folder's notes, and says which project and folder each note is filed in; with noteId it returns that note's full text. Use it whenever the owner mentions a note, an article, a draft or a piece they are writing. Daily dated entries use core_journal_read instead.",
    category: "assistant",
    handler: { surface: "chat", route: "core.journal.notes.read" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        noteId: { type: "string", description: "Stable note ID from a previous list or search, to read one note in full. Never infer an ID from a title." },
        projectId: { type: "string", description: "Optional stable project ID to list only that project's notes." },
        folderId: { type: "string", description: "Optional stable folder ID from a previous list, to list only the notes filed in that folder." },
        limit: { type: "integer", description: "Maximum notes to list, defaults to 20 and is capped at 50." },
      },
      additionalProperties: false,
    },
    auditEventKind: "journal_notes_read",
    examples: {
      positive: ["What notes have I been writing?", "Read my article about agent context.", "Show the notes for the Launch project."],
      negative: ["Read today's Journal entry.", "Fix the typos in my article."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.owner_content.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Search owner content",
    summary: "Search the owner's tasks, daily Journal entries and Notes for specific words in the title or body, returning lightweight candidates with stable IDs. Requires non-empty search words; to list, rank or prioritise tasks use core_mission_task_list instead. Read a matching note in full with core_journal_notes_read.",
    category: "assistant",
    handler: {
      surface: "chat",
      route: "core.owner_content.search",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          description: "Remembered title words or content to find in tasks, Journal entries and Notes.",
        },
        sourceType: {
          type: "string",
          description: "Optional source kind: journal for daily entries, note for Notes, mission_task for tasks, or all.",
          enum: ["all", "journal", "note", "mission_task"],
        },
        projectId: {
          type: "string",
          description: "Optional stable project ID.",
        },
        projectName: {
          type: "string",
          description: "Optional exact project name or slug.",
        },
        status: {
          type: "string",
          description: "Optional task status.",
          enum: ["backlog", "in_progress", "done", "cancelled"],
        },
        dateFrom: {
          type: "string",
          description: "Optional earliest Journal date or Mission task due date, as YYYY-MM-DD.",
          format: "date",
        },
        dateTo: {
          type: "string",
          description: "Optional latest Journal date or Mission task due date, as YYYY-MM-DD.",
          format: "date",
        },
        limit: {
          type: "integer",
          description: "Maximum lightweight candidates to return, from 1 to 20.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "owner_content_searched",
    examples: {
      positive: [
        "Find the task called Eating our own AI cooking.",
        "Search my Journal for the note about resilient agent context.",
      ],
      negative: ["Show every task in my backlog."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.social.library.search",
    owner: "plugin",
    pluginId: "me3.social-publishing",
    ownerFacingLabel: "Search social Post library",
    summary: "Search the owner's Social Post library and return reviewable Versions with stable IDs.",
    category: "content",
    handler: {
      surface: "chat",
      route: "core.social.library.search",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["social-publishing"],
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string", description: "Optional owner site ID." },
        query: {
          type: "string",
          description: "Optional Source title or reference, topic text, Post text, or tag search.",
        },
        source: { type: "string", description: "Optional Source title or reference search." },
        platform: {
          type: "string",
          description: "Optional social platform.",
          enum: ["linkedin", "x", "instagram", "instagram_business", "youtube", "tiktok"],
        },
        accountId: { type: "string", description: "Optional stable social account ID." },
        approvalStatus: {
          type: "string",
          description: "Optional Version approval state.",
          enum: ["draft", "approved", "rejected"],
        },
        deliveryState: {
          type: "string",
          description: "Optional latest Publication state.",
          enum: ["scheduled", "queued", "publishing", "published", "failed", "cancelled"],
        },
        tag: { type: "string", description: "Optional exact owner tag." },
        publishedFrom: {
          type: "string",
          description: "Optional inclusive earliest Publication timestamp.",
          format: "date-time",
        },
        publishedTo: {
          type: "string",
          description: "Optional exclusive latest Publication timestamp.",
          format: "date-time",
        },
        limit: { type: "integer", description: "Maximum results, from 1 to 100." },
      },
      additionalProperties: false,
    },
    auditEventKind: "social_post_library_searched",
    examples: {
      positive: [
        "Find my approved LinkedIn Posts about launch planning.",
        "Show Posts tagged founder that I published last month.",
      ],
      negative: ["Write a new social Post from today's Journal."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.social.queue.read",
    owner: "plugin",
    pluginId: "me3.social-publishing",
    ownerFacingLabel: "Read the social queue",
    summary: "Read Social counts (Ideas, Drafts, Scheduled, Posted), what's scheduled this week, posts that need attention, saved ideas, posts from Posted worth reposting, and whether a weekly nudge is due. Set recordNudge only when you are about to nudge the owner.",
    category: "content",
    handler: {
      surface: "chat",
      route: "core.social.queue.read",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["social-publishing"],
    inputSchema: {
      type: "object",
      properties: {
        recordNudge: {
          type: "boolean",
          description: "True when this read is for a nudge, so ME3 nudges at most once a week.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "social_queue_read",
    examples: {
      positive: ["What have I got scheduled on social this week?", "Anything worth reposting?"],
      negative: ["Write me a post about productivity."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.social.draft.from_message",
    owner: "plugin",
    pluginId: "me3.social-publishing",
    ownerFacingLabel: "Save a post in the owner's words",
    summary: "Save a social draft from words the owner wrote in this chat. Pass their words; ME3 fits them to each platform without adding any. Every word must come from the owner's messages. Never write a post from nothing. Nothing is scheduled or posted: the owner reviews it in Social.",
    category: "content",
    handler: {
      surface: "chat",
      route: "core.social.draft.from_message",
    },
    sideEffect: "write_internal_draft",
    approvalMode: "none",
    requiresSetup: ["social-publishing"],
    inputSchema: {
      type: "object",
      required: ["text", "platforms"],
      properties: {
        text: {
          type: "string",
          description: "The owner's own words for the post, copied from their message. You may remove words or reorder sentences, never add words.",
        },
        platforms: {
          type: "array",
          description: "Platforms the owner wants, from x, linkedin, instagram and facebook. Use the ones they named, otherwise their connected accounts.",
          items: { type: "string" },
        },
        title: {
          type: "string",
          description: "Optional short title taken from the owner's words.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "social_content_draft_saved",
    examples: {
      positive: ["Turn this into a post: we're opening the studio on Saturday 8 Nov, 10 till 4."],
      negative: ["Write a viral post about AI for me.", "Post something about my week."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.social.site_post.share",
    owner: "plugin",
    pluginId: "me3.social-publishing",
    ownerFacingLabel: "Share a site post",
    summary: "Start sharing one of the owner's published site blog posts. ME3 fills each connected platform with the post's own title, excerpt and link, adding no words. Nothing is scheduled or posted: the owner reviews it in Social. Use core.sites.blog_post.read first to find the post's slug. Asking again returns the same share.",
    category: "content",
    handler: {
      surface: "chat",
      route: "core.social.site_post.share",
    },
    sideEffect: "write_internal_draft",
    approvalMode: "none",
    requiresSetup: ["social-publishing"],
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: {
          type: "string",
          description: "The published blog post's slug, copied exactly from core.sites.blog_post.read.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "social_content_draft_saved",
    examples: {
      positive: ["Share my latest blog post.", "Can you reshare the post about morning writing?"],
      negative: ["Write a post about my week.", "Post this to X right now."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.social.nudges.set",
    owner: "plugin",
    pluginId: "me3.social-publishing",
    ownerFacingLabel: "Switch social nudges on or off",
    summary: "Switch ME3's weekly social nudge (sent when little is scheduled) on or off.",
    category: "content",
    handler: {
      surface: "chat",
      route: "core.social.nudges.set",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["social-publishing"],
    inputSchema: {
      type: "object",
      required: ["on"],
      properties: {
        on: { type: "boolean", description: "False stops social nudges; true turns them back on." },
      },
      additionalProperties: false,
    },
    auditEventKind: "social_nudges_set",
    examples: {
      positive: ["Stop nudging me about social posts."],
      negative: ["Schedule my post for Thursday."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.mission.statement.save",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Save Mission",
    summary: "Save the owner's private Mission: who they help, the change they want for them, how they help, and optionally why. Draft it with the owner first, asking one short question at a time; a first draft is fine. Pass the answers to build the sentence 'I help {who} {change} by {how}', or a statement in the owner's own words. Replacing a Mission they already wrote needs their approval.",
    category: "mission_control",
    handler: { surface: "chat", route: "core.mission.statement.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      properties: {
        who: { type: "string", description: "Who they want to help, in their words: e.g. my family, first-time founders, my community." },
        change: { type: "string", description: "The change they want for those people, as a verb phrase: e.g. launch with confidence." },
        how: { type: "string", description: "How they help, as a verb phrase: e.g. coaching and simple tools." },
        why: { type: "string", description: "Optional: why it matters to them." },
        statement: { type: "string", description: "The whole Mission in the owner's own words, when they'd rather not use the sentence. Overrides the built sentence." },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_statement_saved",
    examples: { positive: ["Help me write my mission statement.", "Save that as my mission."], negative: ["What's my mission?"] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.news.serve",
    owner: "core",
    pluginId: "me3.soup",
    ownerFacingLabel: "Find something good to read, watch or listen to",
    summary:
      "Find the owner one good thing to read, watch or listen to (wholesome, human-made content gathered by The Human Soup), picked for them with a one-line reason. Use it when they ask for something good, a podcast, a video, more about a story in their news (not for today's paper itself, which is core_news_paper), or something for a walk, a drive, a commute or an evening. Turn what they said and their taste into plain topic words; pick listen when they are moving (walking, driving, gym), read for a quiet moment, watch otherwise; give maxMinutes from the time they have. The result holds the picks with ME3's own line on why; the web app draws a card from it under your reply. Reply with one short line, never a list of the items, and never call it soup or a bowl. Never send names, emails, employers or project text, only topic words.",
    category: "content",
    handler: { surface: "chat", route: "core.news.serve" },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["topics"],
      properties: {
        topics: { type: "array", items: { type: "string" }, description: "Two to six plain topic words, e.g. agent payments, poetry. From the owner's ask and their taste; never a name, email, employer or project text." },
        medium: { type: "string", enum: ["watch", "listen", "read"], description: "listen when the owner is moving or busy with their hands, read for a quiet moment, watch otherwise." },
        maxMinutes: { type: "integer", description: "The time the owner has, in minutes, e.g. 20 for a short walk." },
        soups: { type: "array", items: { type: "string" }, description: "Collection handles to pick from, e.g. hackertube, soul-soup. Leave out to search everything." },
        title: { type: "string", description: "A short title for the card, e.g. For your walk. Default You asked." },
        occasion: { type: "string", description: "One line on the moment, e.g. a 20-minute walk to the shop, so the for-you line fits it. No names." },
      },
      additionalProperties: false,
    },
    auditEventKind: "soup_served",
    examples: {
      positive: ["Walking to the shop, about 20 minutes. Anything good?", "Give me something good to watch tonight.", "More about that storm story."],
      negative: ["What's on my calendar?", "Set up my news."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.news.settings.read",
    owner: "core",
    pluginId: "me3.soup",
    ownerFacingLabel: "Read news settings",
    summary:
      "Read the owner's News settings: whether News is set up, the For your work topics, the Just for you topics, what they want less of, their town, the time the paper is ready and whether they are notified. Read it before setting up or changing their news, and when they ask what is in it. When News is not set up the result carries a short setup guide to follow.",
    category: "content",
    handler: { surface: "chat", route: "core.news.settings.read" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    auditEventKind: "soup_taste_read",
    examples: { positive: ["What's in my news?", "Set up my news."], negative: ["Find me something for the drive."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.news.settings.update",
    owner: "core",
    pluginId: "me3.soup",
    ownerFacingLabel: "Change news settings",
    summary:
      "Set up or change the owner's News: the morning paper ME3 gets ready before they wake. Setting up is one short chat, never a wizard: read the settings first, then propose topics from the snapshot (For your work: about four plain topics for their kind of work and projects; Just for you: two or three hobbies or interests switched on and a few more left off as suggestions) with their town. The app shows the topics as chips the owner taps, so do not list them. When they confirm, call this with askTime true and ask what time it should be ready; when they give a time, call it with time and setUp true and today's paper is built. Topics are plain words only: never a name, email, employer or project text, and never a topic drawn from their feelings, health or Wheel of Life. Use it later for small changes too (a new topic, less of one, a new time, notifications on or off).",
    category: "content",
    handler: { surface: "chat", route: "core.news.settings.update" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        workTopics: { type: "array", items: { type: "string" }, description: "For your work: the topics switched on, each a plain topic as the owner would write it (AI agents, Coaching), optionally followed by ' @ ' and the projectId it follows." },
        moreWorkTopics: { type: "array", items: { type: "string" }, description: "More work topics to show as suggestions, switched off." },
        interests: { type: "array", items: { type: "string" }, description: "Just for you: the topics switched on, e.g. Surfing, Poetry. Hobbies and interests only." },
        moreInterests: { type: "array", items: { type: "string" }, description: "More personal topics to show as suggestions, switched off." },
        lessOf: { type: "array", items: { type: "string" }, description: "Topics the owner wants less of, e.g. crypto." },
        city: { type: "string", description: "The town or city the owner lives in, for local news and weather, e.g. Galway." },
        time: { type: "string", description: "When the paper should be ready, local HH:MM on a quarter hour, e.g. 06:45." },
        notify: { type: "boolean", description: "Whether to send one notification when the paper is ready." },
        askTime: { type: "boolean", description: "During setup, true once the owner has confirmed the topics: the app shows time choices." },
        setUp: { type: "boolean", description: "true once the owner has confirmed topics and given a time: News is switched on and today's paper is built." },
      },
      additionalProperties: false,
    },
    auditEventKind: "soup_taste_updated",
    examples: { positive: ["Set up my news.", "Less crypto in my news.", "Add gardening to my news.", "Have my news ready at 7."], negative: ["What's in my news?"] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.news.paper",
    owner: "core",
    pluginId: "me3.soup",
    ownerFacingLabel: "Open today's news",
    summary:
      "Get the owner's News for today: the paper ME3 put together this morning, built now if it is not ready yet. Use it when they ask for today's news, their paper or headlines, what is in the news for them, or to bring the News card back. The result is a short digest for you (front page, their work, their topics, near them) and the app shows a Read your news button. Answer what they asked in a line or two; never recite the whole paper.",
    category: "content",
    handler: { surface: "chat", route: "core.news.paper" },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: { type: "object", properties: { fresh: { type: "boolean", description: "true only when the owner asks for a new paper rather than today's." } }, additionalProperties: false },
    auditEventKind: "news_paper_read",
    examples: { positive: ["What's in the news today?", "Show me today's news.", "Any headlines for me this morning?"], negative: ["Set up my news.", "Find me a podcast for my walk."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.memory.search",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Check memory",
    summary: "Find what ME3 remembers about the owner, including memories waiting for their OK. Use it when the owner asks what you remember, or before forgetting something. An empty query lists the most important memories.",
    category: "mission_control",
    handler: { surface: "chat", route: "core.memory.search" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Words to look for, e.g. blood pressure." } },
      additionalProperties: false,
    },
    auditEventKind: "memory_searched",
    examples: { positive: ["What do you remember about me?", "Do you know my partner's name?"], negative: ["Remind me to call Sam."] },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.memory.forget",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Forget memory",
    summary: "Forget one thing ME3 remembers about the owner, by its stable ID from core_memory_search in this turn. Use only when the owner asks you to forget, stop remembering or delete something you know about them.",
    category: "mission_control",
    handler: { surface: "chat", route: "core.memory.forget" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      properties: { memoryId: { type: "string", description: "Stable memory ID from core_memory_search." } },
      required: ["memoryId"],
      additionalProperties: false,
    },
    auditEventKind: "memory_forgotten",
    examples: { positive: ["Forget that I have high blood pressure.", "Stop remembering where I work."], negative: ["What do you remember about me?"] },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.mission.task.create",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Create task",
    summary: "Create a task from a clear owner request.",
    category: "mission_control",
    handler: {
      surface: "chat",
      route: "core.mission.task.create",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", description: "Task title." },
        description: {
          type: "string",
          description: "Optional task description, notes, details, or body.",
        },
        projectId: {
          type: "string",
          description: "Optional stable project ID. Provide with projectName only when both identify the same project.",
        },
        projectName: {
          type: "string",
          description: "Optional exact project name or slug. ME3 resolves it to the owner's stable project ID before creating the task.",
        },
        dueAt: {
          type: "string",
          description: "Optional YYYY-MM-DD due date.",
          format: "date",
        },
        priority: {
          type: "number",
          description: "Optional priority from 1 (highest) to 5 (lowest).",
          enum: [1, 2, 3, 4, 5],
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_task_created",
    examples: {
      positive: ["Add a task to project ME3 Launch to follow up with Sam tomorrow."],
      negative: ["I want to explore tasks and projects."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.mission.task.list",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "List tasks",
    summary: "Read tasks by project and status.",
    category: "mission_control",
    handler: {
      surface: "chat",
      route: "core.mission.task.list",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Stable project ID, or null to list across all projects.",
        },
        projectName: {
          type: "string",
          description: "Exact project name or slug, or null when not filtering by project.",
        },
        status: {
          type: "string",
          description: "Task status to filter, or null for every status.",
          enum: ["backlog", "in_progress", "done"],
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_task_read",
    examples: {
      positive: [
        "Show backlog tasks for project ME3 Launch.",
        "Help me prioritise my tasks.",
      ],
      negative: ["Explain how task statuses work."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.mission.task.read",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Read task",
    summary: "Read one task, including its full description where possible.",
    category: "mission_control",
    handler: {
      surface: "chat",
      route: "core.mission.task.read",
    },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      required: ["taskId"],
      properties: {
        taskId: { type: "string", description: "Task ID." },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_task_read",
    examples: {
      positive: ["Read the full details for task Prepare launch checklist."],
      negative: ["Show backlog tasks for project ME3 Launch."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.mission.task.update",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Update task",
    summary: "Update, move, rename, or reschedule a task.",
    category: "mission_control",
    handler: {
      surface: "chat",
      route: "core.mission.task.update",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      required: ["taskId"],
      properties: {
        taskId: { type: "string", description: "Task ID." },
        title: { type: "string", description: "Optional replacement task title." },
        description: {
          type: "string",
          description: "Optional replacement task description, notes, details, or body.",
        },
        projectId: {
          type: "string",
          description: "Optional stable destination project ID. Provide with projectName only when both identify the same project.",
        },
        projectName: {
          type: "string",
          description: "Optional exact destination project name or slug. ME3 resolves it to the owner's stable project ID before moving the task.",
        },
        status: {
          type: "string",
          description: "Optional task status.",
          enum: ["backlog", "in_progress", "done"],
        },
        dueAt: {
          type: "string",
          description: "Optional YYYY-MM-DD due date.",
          format: "date",
        },
        priority: {
          type: "number",
          description: "Optional priority from 1 (highest) to 5 (lowest).",
          enum: [1, 2, 3, 4, 5],
        },
        clearDescription: {
          type: "boolean",
          description: "Set true only when the owner explicitly asks to clear the description.",
        },
        clearDueAt: {
          type: "boolean",
          description: "Set true only when the owner explicitly asks to clear the due date.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_task_updated",
    examples: {
      positive: ["Mark task follow up with Sam as done."],
      negative: ["How should I organize my tasks?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.mission.task.archive",
    owner: "core",
    pluginId: "me3.mission-control",
    ownerFacingLabel: "Archive task",
    summary: "Archive a task from a clear owner request.",
    category: "mission_control",
    handler: {
      surface: "chat",
      route: "core.mission.task.archive",
    },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: ["mission-control"],
    inputSchema: {
      type: "object",
      required: ["taskId"],
      properties: {
        taskId: { type: "string", description: "Task ID." },
      },
      additionalProperties: false,
    },
    auditEventKind: "mission_task_archived",
    examples: {
      positive: ["Delete task follow up with Sam."],
      negative: ["Can you explain archived tasks?"],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.feedback.gap_report",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Tell the ME3 team",
    summary:
      "Report to the ME3 team something ME3 itself could not do. When the owner asks for something no tool covers, or a tool cannot do it properly, say plainly what you cannot do and offer in one line to tell the ME3 team so it can be added; call this only after they agree. Not for things the owner's plan does not include, things that need setup or a connection, or a one-off error. Describe the kind of request and content in general terms: never include the owner's own words, writing, names, email, money or other private data. Requires owner approval.",
    category: "assistant",
    handler: { surface: "chat", route: "core.feedback.gap_report" },
    sideEffect: "external_write",
    approvalMode: "approval_required",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["area", "asked", "missing"],
      properties: {
        area: { type: "string", enum: ["journal", "tasks", "calendar", "email", "people", "sites", "payments", "news", "home", "other"], description: "The part of ME3 the request belongs to." },
        asked: { type: "string", description: "What the owner wanted, in general terms and under 300 characters, e.g. \"Fix typos in a note\"." },
        missing: { type: "string", description: "What ME3 could not do and what it can do today, under 300 characters, e.g. \"Notes can be read but not changed\"." },
        wanted: { type: "string", description: "Optional: the behaviour that would have helped, under 300 characters." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_feedback_gap_reported",
    examples: {
      positive: ["Yes, tell the ME3 team you couldn't do that.", "Report that to ME3 so it gets added."],
      negative: ["Why can't you send email on my plan?", "Send this to Claude."],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.coding.send",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Send work to Claude",
    summary:
      "Hand a coding task to Claude Code in one of the owner's GitHub repositories by opening an issue that mentions @claude. Claude works on a branch and a pull request is opened for the owner to review and merge. Write a short, self-contained brief from the conversation and project context; never include email, journal, contacts, money or other private data. To report something ME3 itself could not do, pick the repository that holds ME3's code and write the brief as: what the owner asked for in general terms, which tool was missing or fell short and what it can do today, and the behaviour wanted; describe the kind of content, never the owner's own words or writing. Requires owner approval.",
    category: "provider",
    handler: {
      surface: "chat",
      route: "core.coding.send",
    },
    sideEffect: "external_write",
    approvalMode: "approval_required",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["repository", "title", "brief"],
      properties: {
        repository: {
          type: "string",
          description: "Repository from core_coding_status, as owner/name or just the name when it is unique.",
        },
        title: {
          type: "string",
          description: "Short issue title, under 72 characters, naming the change.",
        },
        brief: {
          type: "string",
          description: "What Claude should change and why, in plain words. Keep only what the task needs.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_coding_sent",
    examples: {
      positive: ["Send this to Claude for me3-ios: the journal save button flickers.", "Ask Claude to fix the typo on the pricing page in me3-core.", "Yes, send that gap to Claude so you can do it next time."],
      negative: ["What is Claude?", "Draft an email to Claude Smith."],
    },
    chat: {
      intentKind: "write_action",
      sideEffectLevel: "write",
    },
  }),
  defineCoreChatCapability({
    id: "core.coding.status",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Check work sent to Claude",
    summary:
      "List the repositories Claude can work in and the recent tasks sent to Claude, each with its status (waiting, working, pull request ready, replied, error or closed) and link. Use before core_coding_send to pick the repository.",
    category: "provider",
    handler: {
      surface: "chat",
      route: "core.coding.status",
    },
    sideEffect: "read_external",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        repository: {
          type: "string",
          description: "Optional repository to limit recent tasks to, as owner/name or name.",
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_coding_status_read",
    examples: {
      positive: ["Has Claude finished the journal fix?", "Which repos can Claude work in?"],
      negative: ["Send this to Claude."],
    },
    chat: {
      intentKind: "read_action",
      sideEffectLevel: "read",
    },
  }),
  defineCoreChatCapability({
    id: "core.accounts.summary",
    owner: "plugin",
    pluginId: "me3.accounts",
    ownerFacingLabel: "Read Accounts summary",
    summary:
      "Read the owner's Accounts at a glance: paid income, expenses and net for this and last month, quarter and year (and tax year where it differs), how many entries need review, and the category names. Use it for 'how did I do this month', profit, or what needs review. Amounts are decimal strings per currency.",
    category: "accounts",
    handler: { surface: "chat", route: "core.accounts.summary" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    auditEventKind: "core_accounts_summary_read",
    examples: {
      positive: ["How did I do this month?", "What's my profit this quarter?"],
      negative: ["Pay this invoice for me."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.accounts.entries.list",
    owner: "plugin",
    pluginId: "me3.accounts",
    ownerFacingLabel: "List Accounts entries",
    summary:
      "List the owner's income or expense entries with stable IDs, newest first, filtered by date range, category, status or a search over description and notes. With entryType set, totals sums every match per currency, not only the page returned. Use status needs_review for entries waiting on the owner. Read before changing an entry.",
    category: "accounts",
    handler: { surface: "chat", route: "core.accounts.entries.list" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        entryType: { type: "string", enum: ["income", "expense"], description: "Omit to list both; totals need one type." },
        dateFrom: { type: "string", description: "Inclusive first day, YYYY-MM-DD." },
        dateTo: { type: "string", description: "Inclusive last day, YYYY-MM-DD." },
        category: { type: "string", description: "Exact category name from core_accounts_summary; needs entryType." },
        status: { type: "string", enum: ["pending", "paid", "overdue", "cancelled", "needs_review"], description: "Only entries with this status." },
        search: { type: "string", description: "Words in the description, notes, category or project." },
        limit: { type: "integer", description: "1 to 50, default 25." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_accounts_entries_listed",
    examples: {
      positive: ["What did I spend on travel last quarter?", "What needs review in my accounts?"],
      negative: ["Find my bank login."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.accounts.entry.create",
    owner: "plugin",
    pluginId: "me3.accounts",
    ownerFacingLabel: "Add Accounts entry",
    summary:
      "Add one income or expense entry to the owner's Accounts when they ask to log, record or add it, or send a photo of a receipt or invoice to add. For a photo, read the supplier, date, total, currency and a fitting category from the image, set receiptImage to that image's position in the owner's message, and call once per photo: the photo is kept in Files > Receipts (Invoices for income) and the entry waits for the owner's review. Without a photo the entry is saved as paid unless status says otherwise. Never guess an amount you cannot read; ask.",
    category: "accounts",
    handler: { surface: "chat", route: "core.accounts.entry.create" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["entryType", "amount", "description"],
      properties: {
        entryType: { type: "string", enum: ["income", "expense"], description: "Money in or money out." },
        amount: { type: "number", description: "Total in the currency's main unit, e.g. 19.99. Not cents." },
        currency: { type: "string", description: "Three-letter code such as EUR; omit for the owner's default." },
        date: { type: "string", description: "YYYY-MM-DD the money moved or the receipt is dated; omit for today." },
        description: { type: "string", description: "Supplier or customer and what it was for, e.g. 'Irish Rail, Dublin to Cork'." },
        category: { type: "string", description: "Exact category name from core_accounts_summary. Omit when none fits." },
        status: { type: "string", enum: ["pending", "paid", "overdue"], description: "Ignored with a photo." },
        notes: { type: "string", description: "Extra detail such as the tax amount or invoice number." },
        receiptImage: { type: "integer", description: "1 for the first image attached to the owner's message, 2 for the second, and so on." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_accounts_entry_created",
    examples: {
      positive: ["Log 40 euro for the train today.", "Add this receipt to my accounts."],
      negative: ["How much did I spend on trains?"],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.accounts.entry.update",
    owner: "plugin",
    pluginId: "me3.accounts",
    ownerFacingLabel: "Update Accounts entry",
    summary:
      "Change one Accounts entry using its stable ID from a prior read: correct the amount, date, description, category or notes, or set its status. Confirm a needs_review entry by setting status paid; dismiss one by setting status cancelled. Only the fields given change. Entries cannot be deleted here.",
    category: "accounts",
    handler: { surface: "chat", route: "core.accounts.entry.update" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["entryId"],
      properties: {
        entryId: { type: "string", description: "Stable entry ID copied exactly from a prior read. Never infer an ID from a description." },
        amount: { type: "number", description: "Total in the currency's main unit, e.g. 19.99. Not cents." },
        currency: { type: "string", description: "Three-letter code such as EUR." },
        date: { type: "string", description: "YYYY-MM-DD." },
        description: { type: "string", description: "Supplier or customer and what it was for." },
        category: { type: "string", description: "Exact category name from core_accounts_summary." },
        status: { type: "string", enum: ["pending", "paid", "overdue", "cancelled", "needs_review"], description: "paid confirms an entry; cancelled dismisses it." },
        notes: { type: "string", description: "Replaces the saved notes." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_accounts_entry_updated",
    examples: {
      positive: ["That train was 42, not 40.", "Confirm the Adobe one."],
      negative: ["Delete all my expenses."],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.files.search",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Search Files",
    summary:
      "Search the owner's Files by file name and by the text inside text, Markdown and CSV files, newest first. With no query it lists the most recently changed files. Each match has a stable ID, its folder, type and size in bytes, and canRead says whether core_files_read can open it. Other file types are found by name only.",
    category: "content",
    handler: { surface: "chat", route: "core.files.search" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words in the file name or in the text of a text, Markdown or CSV file. Omit to list recent files." },
        folder: { type: "string", description: "Only files in the folder with this name, or in folders inside it." },
        limit: { type: "integer", description: "1 to 50, default 20." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_files_searched",
    examples: {
      positive: ["Find my price list in Files.", "What's in my Contracts folder?"],
      negative: ["Delete the old contract."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.files.read",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Read a file",
    summary:
      "Read the text of one of the owner's files, by stable file ID from core_files_search. Text, Markdown and CSV files are read as they are. An Excel workbook (.xlsx) is read as its tabs, one line a row, each filled cell with its name, value and formula. PDFs, Word documents, older spreadsheet formats, images and other files cannot be read yet, so say so plainly rather than guessing what they contain. Long files are cut at maxChars and marked truncated.",
    category: "content",
    handler: { surface: "chat", route: "core.files.read" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["fileId"],
      properties: {
        fileId: { type: "string", description: "Stable file ID copied exactly from core_files_search. Never guess an ID from a file name." },
        maxChars: { type: "integer", description: "Most characters to return, up to 80000. Default 20000." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_files_read",
    examples: {
      positive: ["What does my notes.md say about pricing?", "Read the client list CSV."],
      negative: ["Rename this file."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.files.edit_cells",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Change cells in a sheet",
    summary:
      "Change single cells in one of the owner's Excel workbooks (.xlsx), by stable file ID from core_files_search. Read the workbook with core_files_read first so the tab names and cell names are right. Each change names a cell such as B7 and gives a value (text, a number, true or false, or null to empty it) or a formula. The file before the change is kept in its earlier versions, where the owner can restore it. Formula results are worked out again when the workbook is next opened, so do not quote a formula's result straight after a change. It cannot add or remove tabs, rows or columns, or change formatting.",
    category: "content",
    handler: { surface: "chat", route: "core.files.edit_cells" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["fileId", "cells"],
      properties: {
        fileId: { type: "string", description: "Stable file ID copied exactly from core_files_search. Never guess an ID from a file name." },
        cells: {
          type: "array",
          description: "The cells to change, at most 500, one entry a cell as \"B7 = 950\". Name another tab as \"Costs!B7 = 950\"; without one it is the first tab. After the equals sign: a number, text, TRUE or FALSE, a formula starting with = (\"B8 = =SUM(B2:B7)\"), or nothing to empty the cell. Start text with ' to keep digits as text (\"A2 = '007\").",
          items: { type: "string" },
        },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_files_cells_changed",
    examples: {
      positive: ["Set the March rent to 950 in my budget sheet.", "Add a total row to the price list."],
      negative: ["Delete the old budget."],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
  defineCoreChatCapability({
    id: "core.contact.read",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Read contact",
    summary:
      "Read everything ME3 holds about one person in the owner's People, by stable contact ID from core_contacts_search: their details and notes, recent emails with them, their bookings, what they have paid, outreach status and any reminder to get in touch. Use it for 'what's the story with Ada' or before writing to someone. Each section is a bounded recent slice.",
    category: "messaging",
    handler: { surface: "chat", route: "core.contact.read" },
    sideEffect: "read_private",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      required: ["contactId"],
      properties: { contactId: { type: "string", description: "Stable contact ID copied exactly from a prior read." } },
      additionalProperties: false,
    },
    auditEventKind: "core_contact_read",
    examples: {
      positive: ["What's the story with Ada?", "When did I last speak to Sam?"],
      negative: ["Find me a parent coach."],
    },
    chat: { intentKind: "read_action", sideEffectLevel: "read" },
  }),
  defineCoreChatCapability({
    id: "core.contact.save",
    owner: "core",
    pluginId: null,
    ownerFacingLabel: "Save contact",
    summary:
      "Add a person to the owner's People, or change one already there by stable contact ID: name, email, phone, organisation, notes and tags. Set inTouch when the owner says they spoke to them, remindOn for a reminder to get in touch on a date, or clearReminder to remove it. Search first so an existing person is updated, not duplicated. Only the fields given change. It sends nothing and cannot delete.",
    category: "messaging",
    handler: { surface: "chat", route: "core.contact.save" },
    sideEffect: "write_internal_active",
    approvalMode: "none",
    requiresSetup: [],
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Stable contact ID from a prior read when changing someone already saved. Omit to add a new person." },
        name: { type: "string", description: "Required for a new person." },
        email: { type: "string", description: "Only when the owner gave it or it was read from a source. Never guess." },
        phone: { type: "string", description: "Their phone number as the owner gave it." },
        organisation: { type: "string", description: "The organisation they are with." },
        notes: { type: "string", description: "Replaces the saved notes; include what should be kept." },
        tags: { type: "array", items: { type: "string" }, description: "Replaces the saved tags." },
        inTouch: { type: "boolean", description: "True when the owner says they were in touch with this person." },
        remindOn: { type: "string", description: "YYYY-MM-DD, a day after today, to remind the owner to get in touch." },
        clearReminder: { type: "boolean", description: "True to remove the reminder to get in touch." },
      },
      additionalProperties: false,
    },
    auditEventKind: "core_contact_saved",
    examples: {
      positive: ["Add Sam from Acme, sam@acme.test, remind me in two weeks.", "I spoke to Ada today."],
      negative: ["Email Sam about the proposal."],
    },
    chat: { intentKind: "write_action", sideEffectLevel: "write" },
  }),
] as const;

export type CoreChatCapabilityId = (typeof CORE_CHAT_CAPABILITIES)[number]["id"];

export type CoreChatToolPlannerDecision = {
  kind: CoreChatPlannerIntentKind;
  confidence: number;
  capabilityId: CoreChatCapabilityId;
  ownerFacingLabel: string;
  handlerRoute: string;
  requiredSetupChecks: string[];
  sideEffectLevel: CoreChatSideEffectLevel;
  approvalRequired: boolean;
  auditEventKind: string;
  reason: string;
};

export const CORE_CHAT_CAPABILITY_IDS = CORE_CHAT_CAPABILITIES.map(
  (capability) => capability.id,
) as readonly CoreChatCapabilityId[];

const CORE_CHAT_CAPABILITY_BY_ID = new Map<CoreChatCapabilityId, CoreChatCapabilityContract>(
  CORE_CHAT_CAPABILITIES.map((capability) => [capability.id, capability]),
);

export function getCoreChatCapability(
  capabilityId: CoreChatCapabilityId,
): CoreChatCapabilityContract {
  const capability = CORE_CHAT_CAPABILITY_BY_ID.get(capabilityId);
  if (!capability) {
    throw new Error(`Unknown Core chat capability: ${capabilityId}`);
  }
  return capability;
}

export function isCoreChatCapabilityApprovalRequired(
  capability: Pick<CoreChatCapabilityContract, "approvalMode">,
): boolean {
  return capability.approvalMode === "review_required" || capability.approvalMode === "approval_required";
}

export function validateCoreChatCapabilityContracts() {
  return CORE_CHAT_CAPABILITIES.flatMap((capability) =>
    validateMe3AgentCapabilityContract(capability),
  );
}

function defineCoreChatCapability(
  input: Omit<CoreChatCapabilityContract, "version" | "inputSchema" | "outputSchema"> & {
    inputSchema?: CoreChatCapabilityContract["inputSchema"];
    outputSchema?: CoreChatCapabilityContract["outputSchema"];
  },
): CoreChatCapabilityContract {
  return defineMe3AgentCapabilityContract({
    version: "0.1.0",
    inputSchema: ME3_EMPTY_AGENT_CAPABILITY_SCHEMA,
    outputSchema: ME3_EMPTY_AGENT_CAPABILITY_SCHEMA,
    ...input,
  });
}

export type {
  Me3AgentCapabilityApprovalMode as CoreChatApprovalMode,
  Me3AgentCapabilitySideEffect as CoreChatCapabilitySideEffect,
};
