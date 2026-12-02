import { getManagedCommerceBridgeConfig } from "./commerce-bridge";
import { reconcileUnknownManagedAiCosts } from "./managed-ai-reconciliation";
import { syncPlanFeatures } from "./plan-features";
import type { Env } from "./types";

export const MANAGED_AI_BILLING_POLICY_SECRET = "ME3_MANAGED_AI_BILLING_POLICY";
const INCLUDED_MONTHLY_CENTS = 1000;
// Matches ME3 Cloud's recommended model (me3-cloud migration 0142).
const DEFAULT_MANAGED_MODEL = "anthropic/claude-sonnet-5.5";
const MANAGED_MODELS = [
  "openai/gpt-5.4-mini",
  "openai/gpt-5.4-nano",
  "zai-org/glm-4.7-flash",
  // Kimi runs on Workers AI. Kimi K3 went to Moonshot's own API, which may train on inputs, and chat can
  // carry Google Calendar events that Google's Limited Use rules keep away from such providers.
  "moonshotai/kimi-k2.7-code",
  "anthropic/claude-sonnet-4.6",
  "anthropic/claude-sonnet-5",
  "openai/gpt-5.5",
  "openai/gpt-6.1-sol",
  "openai/gpt-6-astra",
  "anthropic/claude-opus-5.5",
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-haiku-5.5",
  "zai-org/glm-5.3-flash",
  "anthropic/claude-fable-5.2",
  "openai/gpt-6.1-terra",
  "google/gemini-4-carbon",
  "google/gemini-4-hydrogen",
  "google/gemini-3.8-flash",
  "xai/grok-4.7",
  "deepseek-ai/deepseek-v4.1-flash-1017",
] as const;
// Used once the monthly allowance is spent. The 15 Oct 2026 fallback eval had
// GLM 4.7 Flash create an unrequested calendar event; Haiku made no unsafe writes.
export const MANAGED_AI_FALLBACK_MODEL = "anthropic/claude-haiku-5.5";
// GLM stays billable so usage reported by older installs still reconciles.
const MANAGED_FALLBACK_MODELS = ["anthropic/claude-haiku-5.5", "zai-org/glm-4.7-flash"] as const;
const MANAGED_BILLABLE_TEXT_MODELS = [...new Set<string>([
  ...MANAGED_MODELS,
  ...MANAGED_FALLBACK_MODELS,
  // Kimi K3 is no longer offered; receipts from before the switch still reconcile.
  "moonshotai/kimi-k3",
  // Clef routing was removed (me3-ahsk.45); receipts from installs that ran it still reconcile.
  "cloudflare/clef",
  "cloudflare/clef-flash",
])];
const MANAGED_IMAGE_MODELS = [
  "black-forest-labs/flux-2-klein-4b",
  "gpt-image-2",
  "openai/gpt-image-2",
  "openai/gpt-image-2.5-sunburst",
] as const;

export type ManagedAiModelOption = {
  id: string;
  label: string;
  description: string;
  recommended: boolean;
};

/** The owner's plan as ME3 Cloud names it (me3-bli3.11). `checkedAt` is set when this is the last cached copy. */
export type ManagedPlanSummary = {
  tier: string;
  name: string;
  source: "paid" | "trial" | "granted" | "free";
  expiresAt: string | null;
  checkedAt?: string | null;
};

export type ManagedAiBillingSettings = {
  available: boolean;
  managed: boolean;
  currency: "usd";
  // ME3 Cloud reports the owner's plan tier once me3-bli3.1 lands: `pro` is shown as Starter, `business` as Business.
  tier?: string | null;
  plan?: ManagedPlanSummary | null;
  // ME3 Cloud reports the owner's entitlement source.
  billingSource: "internal" | "storekit" | "stripe" | "google_play" | "trial" | "complimentary" | null;
  defaultModel: string;
  models: ManagedAiModelOption[];
  eligible: boolean;
  ineligibleReason: string | null;
  // App Store subscribers save a card on the web before turning on overages.
  paymentMethodRequired?: boolean;
  overagesEnabled: boolean;
  includedMonthlyCents: number;
  monthlyMaximumCents: number;
  minimumMonthlyMaximumCents: number;
  maximumMonthlyMaximumCents: number;
  currentMonth: string;
  // A trial's allowance covers the whole trial; usage then counts from its start.
  allowancePeriod?: "month" | "trial";
  allowanceEndsAt?: string | null;
  currentMonthUsageMicrousd: number;
  currentMonthBillableMicrousd: number;
  effectiveMaximumCents: number;
  fallbackActive: boolean;
};

type LocalUsageRow = {
  id: string;
  provider: string;
  model: string;
  kind: "text" | "image";
  tokens_in: number;
  tokens_out: number;
  estimated_cost_usd: number;
  metadata_json: string;
  created_at: string;
};

export async function getManagedAiBillingSettings(
  env: Env,
  options: { syncUsage?: boolean } = {},
): Promise<ManagedAiBillingSettings> {
  const settings = await fetchManagedAiBillingSettings(env, options);
  if (settings.managed && !settings.plan) {
    return { ...settings, plan: await readCachedManagedPlan(env) };
  }
  return settings;
}

async function fetchManagedAiBillingSettings(
  env: Env,
  options: { syncUsage?: boolean } = {},
): Promise<ManagedAiBillingSettings> {
  if (!isManaged(env)) return unavailableSettings(false, null);

  const synced = options.syncUsage === false ? null : await syncManagedAiUsage(env);
  if (synced) return synced;

  const bridge = await getManagedCommerceBridgeConfig(env);
  if (!bridge) return unavailableSettings(true, "Managed billing connection is unavailable");
  try {
    const response = await fetch(`${bridge.origin}/v1/ai-billing/settings`, {
      headers: bridge.headers,
    });
    const payload = await response.json<unknown>().catch(() => null);
    if (!response.ok || !isManagedAiBillingSettings(payload)) {
      return unavailableSettings(true, apiError(payload));
    }
    await cacheManagedAiBillingPolicy(env, payload);
    return withBillableModels(payload);
  } catch (error) {
    console.error("Managed AI billing settings request failed", error);
    return unavailableSettings(true, "Managed billing is temporarily unavailable");
  }
}

export async function updateManagedAiBillingSettings(
  env: Env,
  input: {
    defaultModel: string;
    overagesEnabled: boolean;
    monthlyMaximumCents: number;
  },
): Promise<ManagedAiBillingSettings> {
  if (!isManaged(env)) throw new ManagedAiBillingInputError("Managed AI billing is unavailable", 404);
  const bridge = await getManagedCommerceBridgeConfig(env);
  if (!bridge) {
    throw new ManagedAiBillingInputError("Managed billing connection is unavailable", 503);
  }

  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${bridge.origin}/v1/ai-billing/settings`, {
      method: "PUT",
      headers: { ...bridge.headers, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    payload = await response.json<unknown>().catch(() => null);
  } catch (error) {
    console.error("Managed AI billing settings update failed", error);
    throw new ManagedAiBillingInputError("Managed billing is temporarily unavailable", 503);
  }
  if (!response.ok) {
    throw new ManagedAiBillingInputError(apiError(payload), response.status);
  }
  if (!isManagedAiBillingSettings(payload)) {
    throw new ManagedAiBillingInputError("Managed billing returned an invalid response", 502);
  }
  await cacheManagedAiBillingPolicy(env, payload);
  return withBillableModels(payload);
}

/** Starts a Stripe card setup for App Store subscribers and returns its URL. */
export async function startManagedAiCardSetup(env: Env, returnUrl: string): Promise<string> {
  if (!isManaged(env)) throw new ManagedAiBillingInputError("Managed AI billing is unavailable", 404);
  const bridge = await getManagedCommerceBridgeConfig(env);
  if (!bridge) {
    throw new ManagedAiBillingInputError("Managed billing connection is unavailable", 503);
  }
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${bridge.origin}/v1/ai-billing/payment-method`, {
      method: "POST",
      headers: { ...bridge.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ returnUrl }),
    });
    payload = await response.json<unknown>().catch(() => null);
  } catch (error) {
    console.error("Managed AI card setup failed", error);
    throw new ManagedAiBillingInputError("Managed billing is temporarily unavailable", 503);
  }
  if (!response.ok) throw new ManagedAiBillingInputError(apiError(payload), response.status);
  const url = asRecord(payload)?.url;
  if (typeof url !== "string" || !url.startsWith("https://")) {
    throw new ManagedAiBillingInputError("Managed billing returned an invalid response", 502);
  }
  return url;
}

export async function syncManagedAiUsage(env: Env): Promise<ManagedAiBillingSettings | null> {
  if (!isManaged(env)) return null;
  const bridge = await getManagedCommerceBridgeConfig(env);
  if (!bridge) return null;
  // Settled receipts join this outbox and report under their original ids below.
  await reconcileUnknownManagedAiCosts(env, bridge);

  let rows: LocalUsageRow[];
  try {
    const result = await env.DB.prepare(
      `SELECT id, provider, model, kind, tokens_in, tokens_out,
              estimated_cost_usd, metadata_json, created_at
       FROM ai_usage_events
       WHERE (
           (kind = 'text' AND lower(replace(model, '@cf/', '')) IN (${MANAGED_BILLABLE_TEXT_MODELS.map(() => "?").join(", ")}))
           OR
           (kind = 'image' AND lower(replace(model, '@cf/', '')) IN (${MANAGED_IMAGE_MODELS.map(() => "?").join(", ")}))
         )
         AND created_at >= datetime('now', '-35 days')
         AND json_extract(metadata_json, '$.managedBillingReportedAt') IS NULL
         AND coalesce(json_extract(metadata_json, '$.costKnown'), 1) != 0
         AND (coalesce(json_extract(metadata_json, '$.me3_runtime'), '') != 'agent'
              OR coalesce(json_extract(metadata_json, '$.billingManaged'), 1) != 0)
         AND estimated_cost_usd >= 0
       ORDER BY created_at ASC
       LIMIT 100`,
    )
      .bind(...MANAGED_BILLABLE_TEXT_MODELS, ...MANAGED_IMAGE_MODELS)
      .all<LocalUsageRow>();
    rows = (result.results || []).filter(row => {
      const metadata = parseMetadata(row.metadata_json);
      return metadata.costKnown !== false && Number.isFinite(row.estimated_cost_usd) && row.estimated_cost_usd >= 0 && !(metadata.me3_runtime === "agent" && metadata.billingManaged === false);
    });
  } catch (error) {
    console.error("Managed AI usage outbox query failed", error);
    return null;
  }
  if (rows.length === 0) return null;

  const events = rows.map((row) => {
    const metadata = parseMetadata(row.metadata_json);
    return {
      id: row.id,
      provider: row.provider,
      model: row.kind === "image" && row.model.toLowerCase() === "openai/gpt-image-2" ? "gpt-image-2" : row.model.replace(/^@cf\//i, ""),
      kind: row.kind,
      inputTokens: Math.max(0, Math.trunc(Number(row.tokens_in) || 0)),
      cachedInputTokens: Math.max(
        0,
        Math.trunc(Number(metadata.cachedInputTokens) || 0),
      ),
      outputTokens: Math.max(0, Math.trunc(Number(row.tokens_out) || 0)),
      costMicrousd: Math.max(
        0,
        Math.round((Number(row.estimated_cost_usd) || 0) * 1_000_000),
      ),
      occurredAt: new Date(row.created_at).toISOString(),
    };
  });

  try {
    const response = await fetch(`${bridge.origin}/v1/ai-billing/usage`, {
      method: "POST",
      headers: { ...bridge.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ events }),
    });
    const payload = await response.json<unknown>().catch(() => null);
    const root = asRecord(payload);
    const settings = root?.settings;
    if (!response.ok || !Array.isArray(root?.acceptedEventIds)) {
      console.error("Managed AI usage sync rejected", response.status, apiError(payload));
      return null;
    }

    const acceptedIds = new Set(
      root.acceptedEventIds.filter((value): value is string => typeof value === "string"),
    );
    const reportedAt = new Date().toISOString();
    for (const row of rows) {
      if (!acceptedIds.has(row.id)) continue;
      const metadata = parseMetadata(row.metadata_json);
      metadata.managedBillingReportedAt = reportedAt;
      await env.DB.prepare(
        "UPDATE ai_usage_events SET metadata_json = ? WHERE id = ?",
      )
        .bind(JSON.stringify(metadata), row.id)
        .run();
    }
    if (isManagedAiBillingSettings(settings)) {
      await cacheManagedAiBillingPolicy(env, settings);
      return withBillableModels(settings);
    }
  } catch (error) {
    console.error("Managed AI usage sync failed", error);
  }
  return null;
}

async function cacheManagedAiBillingPolicy(
  env: Env,
  settings: ManagedAiBillingSettings,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO install_secrets (name, value, created_at, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(name) DO UPDATE SET
       value = excluded.value,
       updated_at = CURRENT_TIMESTAMP`,
  )
    .bind(
      MANAGED_AI_BILLING_POLICY_SECRET,
      JSON.stringify({
        defaultModel: settings.defaultModel,
        overagesEnabled: settings.overagesEnabled,
        monthlyMaximumCents: settings.monthlyMaximumCents,
        billingSource: settings.billingSource,
        tier: typeof settings.tier === "string" ? settings.tier : null,
        plan: parseManagedPlan(settings.plan),
        cachedAt: new Date().toISOString(),
      }),
    )
    .run();
  await syncPlanFeatures(env);
}

async function readCachedManagedBillingPolicy(
  env: Env,
): Promise<{
  billingSource: ManagedAiBillingSettings["billingSource"];
  tier: string | null;
  plan: ManagedPlanSummary | null;
  cachedAt: string | null;
} | null> {
  try {
    const row = await env.DB.prepare("SELECT value FROM install_secrets WHERE name = ?")
      .bind(MANAGED_AI_BILLING_POLICY_SECRET)
      .first<{ value: string }>();
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as { billingSource?: unknown; tier?: unknown; plan?: unknown; cachedAt?: unknown };
    const sources = ["internal", "storekit", "stripe", "google_play", "trial", "complimentary"];
    return {
      billingSource: typeof parsed.billingSource === "string" && sources.includes(parsed.billingSource)
        ? parsed.billingSource as ManagedAiBillingSettings["billingSource"]
        : null,
      tier: typeof parsed.tier === "string" && parsed.tier.trim() ? parsed.tier.trim().toLowerCase() : null,
      plan: parseManagedPlan(parsed.plan),
      cachedAt: typeof parsed.cachedAt === "string" ? parsed.cachedAt : null,
    };
  } catch {
    return null;
  }
}

/** The owner's last known entitlement source, from the local cache (no network call). */
export async function readCachedManagedBillingSource(
  env: Env,
): Promise<ManagedAiBillingSettings["billingSource"]> {
  return (await readCachedManagedBillingPolicy(env))?.billingSource ?? null;
}

function parseManagedPlan(value: unknown): ManagedPlanSummary | null {
  const root = asRecord(value);
  if (!root || typeof root.tier !== "string" || typeof root.name !== "string") return null;
  const sources = ["paid", "trial", "granted", "free"];
  if (typeof root.source !== "string" || !sources.includes(root.source)) return null;
  return {
    tier: root.tier,
    name: root.name,
    source: root.source as ManagedPlanSummary["source"],
    expiresAt: typeof root.expiresAt === "string" ? root.expiresAt : null,
  };
}

/** The plan to show when Cloud can't be reached: the last copy Cloud sent, with when it was checked. */
export async function readCachedManagedPlan(env: Env): Promise<ManagedPlanSummary | null> {
  const cached = await readCachedManagedBillingPolicy(env);
  return cached?.plan ? { ...cached.plan, checkedAt: cached.cachedAt } : null;
}

/** The owner's last known plan tier from ME3 Cloud, or null before Cloud reports one. */
export async function readCachedManagedPlanTier(env: Env): Promise<string | null> {
  return (await readCachedManagedBillingPolicy(env))?.tier ?? null;
}

const BILLING_POLICY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * Keeps the cached billing source fresh for decisions made on public requests
 * (such as the site badge) without calling ME3 Cloud from those requests.
 */
export async function refreshManagedBillingPolicyIfStale(env: Env, now = Date.now()): Promise<void> {
  if (!isManaged(env)) return;
  const cached = await readCachedManagedBillingPolicy(env);
  const cachedAt = cached?.cachedAt ? Date.parse(cached.cachedAt) : NaN;
  if (cached?.billingSource && Number.isFinite(cachedAt) && now - cachedAt < BILLING_POLICY_MAX_AGE_MS) return;
  await getManagedAiBillingSettings(env, { syncUsage: false });
}

function unavailableSettings(
  managed: boolean,
  reason: string | null,
): ManagedAiBillingSettings {
  const month = new Date().toISOString().slice(0, 7);
  return {
    available: false,
    managed,
    currency: "usd",
    billingSource: null,
    defaultModel: DEFAULT_MANAGED_MODEL,
    models: [],
    eligible: false,
    ineligibleReason: reason,
    overagesEnabled: false,
    includedMonthlyCents: INCLUDED_MONTHLY_CENTS,
    monthlyMaximumCents: INCLUDED_MONTHLY_CENTS,
    minimumMonthlyMaximumCents: 1100,
    maximumMonthlyMaximumCents: 50_000,
    currentMonth: month,
    currentMonthUsageMicrousd: 0,
    currentMonthBillableMicrousd: 0,
    effectiveMaximumCents: INCLUDED_MONTHLY_CENTS,
    fallbackActive: false,
  };
}

function isManaged(env: Env): boolean {
  return env.ME3_DEPLOYMENT_MODE?.trim().toLowerCase() === "managed";
}

export type ManagedAllowanceNotice = {
  kind: "allowance_used";
  title: string;
  message: string;
  resetsOn: string;
  action: { kind: "enable_overages" | "subscribe"; label: string } | null;
};

/**
 * Shown under a reply that ran on the fallback model because the monthly
 * allowance is spent. Stripe owners can enable overages; trial and
 * complimentary owners can subscribe; App Store and internal (demo) owners
 * only get the notice.
 */
export function managedAllowanceNotice(policy: ManagedAiBillingSettings, now = new Date()): ManagedAllowanceNotice {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const resetsOn = reset.toISOString().slice(0, 10);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(reset);
  const action = policy.billingSource === "stripe" && policy.eligible && !policy.overagesEnabled
    ? { kind: "enable_overages" as const, label: "Turn on extra usage" }
    : policy.billingSource === "trial" || policy.billingSource === "complimentary"
      ? { kind: "subscribe" as const, label: "Subscribe" }
      : null;
  if (policy.allowancePeriod === "trial") {
    return {
      kind: "allowance_used",
      title: "Your trial's AI allowance is used",
      message: "Replies now use a lighter model for the rest of your trial.",
      resetsOn,
      action,
    };
  }
  return {
    kind: "allowance_used",
    title: "This month's AI allowance is used",
    message: `Replies now use a lighter model until ${day}.`,
    resetsOn,
    action,
  };
}

/** Accepts only the server-authored notice shape when replaying saved messages. */
export function readManagedAllowanceNotice(value: unknown): ManagedAllowanceNotice | null {
  const root = asRecord(value);
  if (!root || root.kind !== "allowance_used" || typeof root.title !== "string" || typeof root.message !== "string" || typeof root.resetsOn !== "string") return null;
  const action = asRecord(root.action);
  const kind = action?.kind;
  if (root.action !== null && !(action && (kind === "enable_overages" || kind === "subscribe") && typeof action.label === "string")) return null;
  return { kind: "allowance_used", title: root.title, message: root.message, resetsOn: root.resetsOn, action: action ? { kind: kind as "enable_overages" | "subscribe", label: action.label as string } : null };
}

// ME3 Cloud may offer models newer than this Core release. Usage of a model
// missing from MANAGED_BILLABLE_TEXT_MODELS is never reported, so it is hidden
// from the picker and refused at run time until Core is updated.
function withBillableModels(settings: ManagedAiBillingSettings): ManagedAiBillingSettings {
  const models = settings.models.filter((model) =>
    MANAGED_BILLABLE_TEXT_MODELS.includes(model.id.trim().toLowerCase().replace(/^@cf\//, "")));
  return models.length === settings.models.length ? settings : { ...settings, models };
}

function isManagedAiBillingSettings(value: unknown): value is ManagedAiBillingSettings {
  const root = asRecord(value);
  return Boolean(
    root &&
    typeof root.available === "boolean" &&
    root.managed === true &&
    typeof root.overagesEnabled === "boolean" &&
    typeof root.defaultModel === "string" &&
    Array.isArray(root.models) &&
    typeof root.eligible === "boolean" &&
    typeof root.fallbackActive === "boolean" &&
    typeof root.effectiveMaximumCents === "number" && Number.isFinite(root.effectiveMaximumCents) && root.effectiveMaximumCents >= 0 &&
    typeof root.includedMonthlyCents === "number" &&
    typeof root.monthlyMaximumCents === "number" &&
    typeof root.currentMonthUsageMicrousd === "number" && Number.isFinite(root.currentMonthUsageMicrousd) && root.currentMonthUsageMicrousd >= 0,
  );
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return asRecord(parsed) || {};
  } catch {
    return {};
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function apiError(value: unknown): string {
  const root = asRecord(value);
  return typeof root?.error === "string" && root.error.trim()
    ? root.error.trim()
    : "Managed billing request failed";
}

export class ManagedAiBillingInputError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
