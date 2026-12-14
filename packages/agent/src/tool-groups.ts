import type { AgentMessage, AgentTool } from "./types";

/**
 * Rarely used tool groups stay out of model calls until the model loads them,
 * which keeps every ordinary turn ~3k tokens lighter. Execution still sees the
 * full tool list, so a deferred tool called by name keeps working.
 */
export const TOOL_LOADER_NAME = "core_tools_load";
export const DEFERRED_TOOL_GROUPS: Record<string, { prefix: string; summary: string }> = {
  accounts: { prefix: "core_accounts_", summary: "the owner's Accounts: income, expenses and profit by period, list and total entries, log an income or expense, add a photographed receipt or invoice, and correct or confirm entries. Load it when the owner asks about money in or out, profit, tax totals, expenses, invoices or receipts, or sends a photo of a receipt or invoice" },
  files: { prefix: "core_files_", summary: "the owner's Files: search them by file name, folder or the text inside text, Markdown and CSV files, list recent files, read a text, Markdown or CSV file or an Excel workbook, and change cells in an Excel workbook. It cannot upload, move, rename or delete. Load it when the owner asks about a file, document, folder or spreadsheet they keep in Files, asks what a file says, or asks for a change to a sheet" },
  people: { prefix: "core_contact_", summary: "one person in the owner's People in full (details, emails, bookings, payments, outreach, reminder) and add or change a contact, mark them as in touch, or set a reminder to get in touch. Load it when the owner asks about a specific person they know, or wants someone added, updated or followed up" },
  cards: { prefix: "core_cards_", summary: "build, change, read and use the owner's own custom Home cards: habit trackers and counters, and live cards that show their bookings, money in against a goal, unpaid invoices, enquiries, a goal with its tasks, or reminders. Use it whenever the owner asks for a card or widget on Home, wants to track, count or log something, or says they did a habit" },
  sites: { prefix: "core_sites_", summary: "create, update or list landing pages on the owner's websites, and read site blog posts" },
  payments: { prefix: "core_payments_", summary: "propose a purchase for the owner to approve and pay on their own device (including from other ME3 sites found with core_people_search, checked live with the seller), record receipts, and list payments" },
  computer: { prefix: "core_computer_", summary: "start, check or cancel a background browser job in which ME3 reads public websites to find or check information such as prices, availability or opening hours" },
  coding: { prefix: "core_coding_", summary: "send a coding task to Claude Code in one of the owner's GitHub repositories (it opens a pull request to review) and check on tasks already sent. Use it whenever the owner asks Claude to build, change or fix something in a repo or app. Also use it when the owner asks you for something ME3 itself cannot do because no tool covers it, or a tool gets it wrong: say plainly what you cannot do, then offer in one line to send the gap to Claude so ME3 learns it, and load this group when they agree" },
  mission: { prefix: "core_mission_statement_", summary: "draft and save the owner's private Mission (who they help, the change they want, how, and why). Use it whenever the owner asks for help with their mission or mission statement, or agrees to draft one" },
  memory: { prefix: "core_memory_", summary: "check what you remember about the owner and forget something when they ask. Use it when the owner asks what you know or remember about them, or to forget or stop remembering something. Saving needs no tool: ME3 remembers what the owner tells it automatically after each reply" },
  news: { prefix: "core_news_", summary: "News, the owner's morning paper: open today's paper (core_news_paper), read their news settings (core_news_settings_read), set up or change topics and the delivery time (core_news_settings_update), and find one good thing to read, watch or listen to when they ask (core_news_serve). Load it when the owner says 'set up my news', asks for today's news or headlines, wants more or less of a topic, or asks for something good, a podcast or a video" },
  outreach: { prefix: "core_outreach_", summary: "track the people and organisations the owner is contacting to win work: save prospects with what was offered and a follow-up date, set their status, and list who is due a follow-up. Load it when the owner wants to email a list of organisations, track outreach or prospects, or asks who to follow up with. Emails are drafted with core_mailbox_draft and only the owner sends them" },
  social: { prefix: "core_social_", summary: "read the social queue (scheduled, reposts, nudges), save a social draft in the owner's own words from their message, start sharing one of their published site blog posts, and search their past social posts. ME3 never writes post copy; scheduling and posting need the owner's button press in Social. Load it when the owner asks to share a site post, save a post they wrote, asks what's scheduled or wants nudges off" },
};

/**
 * Extra groups a runtime can defer when every prompt token counts (ME3_AGENT_LEAN_TOOLS). Tasks, reminders
 * and the calendar stay in view; writing and search wait behind the loader.
 */
export const LEAN_TOOL_GROUPS: Record<string, { prefixes: string[]; summary: string; hint: RegExp }> = {
  writing: {
    prefixes: ["core_journal_", "core_quotes_"],
    summary: "read and write the owner's journal (daily pages and notes) and save quotes. Load it when the owner asks about their journal, notes or writing, wants something written down, or shares a quote to keep",
    hint: /\b(?:journal|diary|notes?|wr(?:ite|ote|iting)|jot|quotes?)\b/i,
  },
  images: {
    prefixes: ["core_images_"],
    summary: "make a new image (a picture, drawing, illustration or logo) from a description. Load it when the owner asks you to make, draw or create an image or picture",
    hint: /\b(?:images?|pictures?|pics?|draw(?:ing)?|illustrat\w*|logo|poster|wallpaper|artwork)\b/i,
  },
  web: {
    prefixes: ["core_web_"],
    summary: "search the public web for current information and get an answer with source links. Load it when the owner asks about news, prices, products, places, something recent, or a fact you are not sure of",
    hint: /\b(?:web|online|internet|google|search|look(?:ing)? up|latest|news|current(?:ly)?|prices?|weather|reviews?|open(?:ing)? hours)\b/i,
  },
  search: {
    prefixes: ["core_conversations_", "core_owner_", "core_docs_"],
    summary: "search past conversations and the owner's own content, and read ME3's help docs. Load it when the owner asks what was said or decided before, wants to find something they wrote, or asks how ME3 works",
    hint: /\b(?:we (?:talk(?:ed)?|spoke|discuss(?:ed)?)|you (?:said|told)|i (?:said|told you|mentioned)|last time|earlier|previous(?:ly)?|search|look up|find (?:my|the|that|where)|how (?:do|does|can) (?:i|me3|this))\b/i,
  },
};

export function toolGroupFor(name: string): string | undefined {
  return Object.entries(DEFERRED_TOOL_GROUPS).find(([, group]) => name.startsWith(group.prefix))?.[0];
}

/** Adds the loader when any deferred group still needs loading this turn; preloaded groups are already visible. */
export function withToolLoader(tools: AgentTool[], preloaded: Iterable<string> = []): AgentTool[] {
  const visible = new Set(preloaded);
  const groups = [...new Set(tools.map(tool => tool.group).filter((group): group is string => !!group && !visible.has(group)))];
  if (!groups.length) return tools;
  const loader: AgentTool = {
    name: TOOL_LOADER_NAME, effect: "read", approval: "none",
    description: `Load more tools for this turn, then call them. Groups: ${groups.map(group => `${group} = ${DEFERRED_TOOL_GROUPS[group]?.summary ?? LEAN_TOOL_GROUPS[group]?.summary ?? group}`).join("; ")}.`,
    parameters: { type: "object", properties: { groups: { type: "array", minItems: 1, items: { type: "string", enum: groups } } }, required: ["groups"], additionalProperties: false },
    async execute(args) {
      const requested = new Set(Array.isArray(args.groups) ? args.groups : []);
      return { status: "ok", data: { loaded: [...requested], tools: tools.filter(tool => tool.group && requested.has(tool.group)).map(tool => tool.name) } };
    },
  };
  return [...tools, loader];
}

/** Tools the model sees: always-on tools plus every group loaded earlier in the turn or preloaded by the caller. */
export function visibleTools(tools: readonly AgentTool[], messages: readonly AgentMessage[], preloaded: Iterable<string> = []): AgentTool[] {
  const loaded = new Set<string>(preloaded);
  for (const message of messages) for (const call of message.toolCalls ?? []) {
    if (call.name === TOOL_LOADER_NAME && Array.isArray(call.arguments.groups)) for (const group of call.arguments.groups) loaded.add(String(group));
  }
  return tools.filter(tool => !tool.group || loaded.has(tool.group));
}
