import { api } from "../api";

/**
 * Get your domain (included with Business on ME3 hosting). ME3 registers the domain to the owner
 * through Cloudflare and connects it, so there are no DNS steps. Cloud decides who is eligible and which
 * names are included; the web app shows the result and collects the owner's details.
 * Self-hosted installs and older Cloud don't answer these calls, so everything built on them hides.
 */

export type DomainEligibility = {
  eligible: boolean;
  /** not_business, trialing, already_used, disabled, installation_inactive. */
  reason?: string | null;
  message?: string | null;
  /** For "trialing": when the trial ends and the included domain opens. ISO 8601 or SQLite UTC. */
  ready_at?: string | null;
  /** For "trialing": the owner can pay now on me3.app instead of waiting. */
  can_start_now?: boolean | null;
};

export type DomainRegistrationStatus = {
  domain: string;
  state: string;
  connection_state: string;
  sandbox?: boolean;
  message: string;
  email?: { address: string; receiving: boolean; sending: boolean } | null;
};

export type DomainRegistrationOverview = {
  eligibility: DomainEligibility;
  registration: DomainRegistrationStatus | null;
};

export type DomainOption = {
  domain: string;
  included?: boolean;
  extra_first_year_cents?: number | null;
  extra_yearly_cents?: number | null;
};

export type DomainSearchResponse = { eligibility: DomainEligibility; options: DomainOption[] };

export type Registrant = {
  name: string;
  organization: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
};

export function registrationPath(username: string): string {
  return `/domains/${encodeURIComponent(username)}/registration`;
}

/** The overview, or null where Core or Cloud doesn't offer registration (self-hosted, older Cloud). */
export async function loadDomainRegistration(username: string): Promise<DomainRegistrationOverview | null> {
  try {
    const overview = await api.get<DomainRegistrationOverview>(registrationPath(username));
    return overview && typeof overview.eligibility === "object" ? { ...overview, registration: overview.registration ?? null } : null;
  } catch {
    return null;
  }
}

/** Cloud sends ISO 8601 or SQLite's "2026-11-27 12:00:00" (UTC). */
export function parseReadyAt(raw: string | null | undefined): Date | null {
  const value = raw?.trim();
  if (!value) return null;
  const iso = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : new Date(time);
}

/** "Your included domain is ready on 27 November, after your first Business payment." */
export function trialLine(eligibility: DomainEligibility | null | undefined, locale?: string): string {
  const date = parseReadyAt(eligibility?.ready_at);
  if (!date) return "Your included domain is ready after your first Business payment.";
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(date);
  return `Your included domain is ready on ${day}, after your first Business payment.`;
}

/** "kieranbutler.com" from "Kieran Butler"; the handle when the name has too few letters to use. */
export function exampleDomain(name: string | null | undefined, handle: string | null | undefined): string {
  const asciiOnly = (value: string) =>
    value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const letters = asciiOnly(name ?? "");
  const base = letters.length >= 3 ? letters : asciiOnly(handle ?? "");
  return `${base ? base.slice(0, 30) : "yourname"}.com`;
}

/** Still worth polling: Cloudflare is registering, or ME3 is connecting the site. */
export function registrationIsSettling(status: DomainRegistrationStatus | null | undefined): boolean {
  if (!status) return false;
  return status.state === "registering" || status.state === "pending" || (status.state === "succeeded" && status.connection_state === "not_started");
}

/** A domain ME3 registered lives in ME3's Cloudflare account, so there's nothing for the owner to add anywhere. */
export function registeredByME3(domain: string | null | undefined, overview: DomainRegistrationOverview | null | undefined): boolean {
  const registered = overview?.registration;
  if (!domain || !registered || registered.state !== "succeeded") return false;
  const host = domain.toLowerCase();
  const root = registered.domain.toLowerCase();
  return host === root || host === `www.${root}`;
}

/** Live, Setting up (a domain ME3 registered), Waiting for DNS (one the owner brought), or Failed. */
export function domainStatusTag(status: string | null | undefined, byME3: boolean): string {
  if (status === "active") return "Live";
  if (status === "failed") return "Failed";
  return byME3 ? "Setting up" : "Waiting for DNS";
}

export function dollars(cents: number): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100);
}

/** "Included", or what it adds each year, e.g. "+$60/yr". */
export function priceLabel(option: DomainOption): string {
  const cents = Math.max(option.extra_first_year_cents ?? 0, option.extra_yearly_cents ?? 0);
  if (option.included !== false || cents <= 0) return "Included";
  return `+${dollars(cents)}/yr`;
}

/** What the owner agrees to before Get, in one sentence; null for an included domain. */
export function chargeNote(option: DomainOption): string | null {
  if (option.included !== false) return null;
  const first = option.extra_first_year_cents ?? 0;
  const yearly = option.extra_yearly_cents ?? 0;
  if (first > 0 && yearly > 0) {
    return `${dollars(first)} is charged to your card now, then ${dollars(yearly)} is added to your bill each year it renews. That's what it costs above the $20 a year Business includes.`;
  }
  if (first > 0) return `${dollars(first)} is charged to your card now. Renewals are included.`;
  if (yearly > 0) return `The first year is included. ${dollars(yearly)} is added to your bill each year it renews.`;
  return null;
}

export function emptyRegistrant(countryCode = defaultCountryCode()): Registrant {
  return { name: "", organization: "", email: "", phone: "", street: "", city: "", state: "", postal_code: "", country_code: countryCode };
}

export function cleanRegistrant(draft: Registrant): Registrant {
  const clean = (value: string) => value.trim();
  return {
    name: clean(draft.name), organization: clean(draft.organization), email: clean(draft.email), phone: clean(draft.phone),
    street: clean(draft.street), city: clean(draft.city), state: clean(draft.state), postal_code: clean(draft.postal_code),
    country_code: clean(draft.country_code).toUpperCase(),
  };
}

/** What still blocks Get, in the order the form asks, as Cloud checks it. Empty when complete. */
export function registrantMissing(draft: Registrant): string[] {
  const p = cleanRegistrant(draft);
  const phoneDigits = p.phone.replace(/\D/g, "");
  return [
    p.name ? null : "full name",
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) ? null : "email",
    p.phone.startsWith("+") && phoneDigits.length >= 7 ? null : "phone (starting with + and country code)",
    p.street ? null : "street",
    p.city ? null : "town or city",
    p.state ? null : "county or state",
    p.postal_code ? null : "postcode",
    /^[A-Z]{2}$/.test(p.country_code) ? null : "country",
  ].filter((item): item is string => item !== null);
}

/** "Add your phone (starting with + and country code) and county or state." */
export function registrantMissingLine(draft: Registrant): string | null {
  const missing = registrantMissing(draft);
  if (!missing.length) return null;
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
  return `Add your ${list}.`;
}

// Codes Intl names that aren't countries a registrar takes (reserved, grouped or unknown).
const NOT_COUNTRIES = new Set(["AA", "AC", "CP", "DG", "EA", "EU", "EZ", "IC", "TA", "UN", "ZZ"]);

/** Every country Intl can name, sorted by name in the owner's language. */
export function registrantCountries(locale?: string): { code: string; name: string }[] {
  let names: Intl.DisplayNames;
  try {
    names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: "region" });
  } catch {
    return [];
  }
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const countries: { code: string; name: string }[] = [];
  for (const a of letters) {
    for (const b of letters) {
      const code = a + b;
      if (NOT_COUNTRIES.has(code) || a === "Q" || a === "X") continue;
      let name: string | undefined;
      try { name = names.of(code); } catch { name = undefined; }
      if (name && name !== code) countries.push({ code, name });
    }
  }
  return countries.sort((x, y) => x.name.localeCompare(y.name, locale));
}

/** The browser's region, e.g. "IE" from en-IE; "US" when the browser doesn't say. */
export function defaultCountryCode(language = typeof navigator === "undefined" ? "" : navigator.language): string {
  try {
    const region = language ? new Intl.Locale(language).maximize().region : undefined;
    return region && /^[A-Z]{2}$/.test(region) ? region : "US";
  } catch {
    return "US";
  }
}
