import { describe, expect, it } from "vitest";
import {
  chargeNote,
  defaultCountryCode,
  domainStatusTag,
  emptyRegistrant,
  exampleDomain,
  parseReadyAt,
  priceLabel,
  registeredByME3,
  registrantCountries,
  registrantMissingLine,
  trialLine,
} from "./domainRegistration";

describe("exampleDomain", () => {
  it("folds the owner's name to ascii letters and digits", () => {
    expect(exampleDomain("Kieran Butler", "kieran")).toBe("kieranbutler.com");
    expect(exampleDomain("Siobhán Ó Dálaigh", "siobhan")).toBe("siobhanodalaigh.com");
    expect(exampleDomain("Clara & Co. 2", "clara")).toBe("claraco2.com");
  });

  it("falls back to the handle, then yourname, and caps at 30 characters", () => {
    expect(exampleDomain("李", "li-studio")).toBe("listudio.com");
    expect(exampleDomain("", "")).toBe("yourname.com");
    expect(exampleDomain("A".repeat(40), "a")).toBe(`${"a".repeat(30)}.com`);
  });
});

describe("parseReadyAt and trialLine", () => {
  it("reads ISO 8601 and SQLite UTC dates", () => {
    expect(parseReadyAt("2026-12-14T12:00:00.000Z")?.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    expect(parseReadyAt("2026-12-14T12:00:00Z")?.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    expect(parseReadyAt("2026-12-14 12:00:00")?.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    expect(parseReadyAt("")).toBeNull();
    expect(parseReadyAt("soon")).toBeNull();
  });

  it("names the day the included domain opens", () => {
    expect(trialLine({ eligible: false, reason: "trialing", ready_at: "2026-12-14 12:00:00" }, "en-GB"))
      .toBe("Your included domain is ready on 14 December, after your first Business payment.");
    expect(trialLine({ eligible: false, reason: "trialing" }))
      .toBe("Your included domain is ready after your first Business payment.");
  });
});

describe("registrantMissingLine", () => {
  it("lists what still blocks Get, in form order", () => {
    const draft = { ...emptyRegistrant("IE"), name: "Clara", email: "clara@example.com", phone: "087 123 4567", street: "1 Main St", city: "Cork", postal_code: "T12" };
    expect(registrantMissingLine(draft)).toBe("Add your phone (starting with + and country code) and county or state.");
    expect(registrantMissingLine({ ...draft, phone: "+353 87 123 4567", state: "Cork" })).toBeNull();
    expect(registrantMissingLine({ ...draft, phone: "+353 87 123 4567", state: "Cork", email: "clara" })).toBe("Add your email.");
    expect(registrantMissingLine(emptyRegistrant("IE"))).toBe(
      "Add your full name, email, phone (starting with + and country code), street, town or city, county or state and postcode.",
    );
  });
});

describe("prices", () => {
  it("tags included and extra-cost domains", () => {
    expect(priceLabel({ domain: "clara.com", included: true })).toBe("Included");
    expect(priceLabel({ domain: "clara.ai", included: false, extra_first_year_cents: 6000, extra_yearly_cents: 6000 })).toBe("+$60/yr");
    expect(priceLabel({ domain: "clara.io", included: false, extra_yearly_cents: 1250 })).toBe("+$12.50/yr");
  });

  it("says what is charged before Get", () => {
    expect(chargeNote({ domain: "clara.com", included: true })).toBeNull();
    expect(chargeNote({ domain: "clara.ai", included: false, extra_first_year_cents: 6000, extra_yearly_cents: 6000 }))
      .toBe("$60 is charged to your card now, then $60 is added to your bill each year it renews. That's what it costs above the $20 a year Business includes.");
    expect(chargeNote({ domain: "clara.io", included: false, extra_yearly_cents: 1000 }))
      .toBe("The first year is included. $10 is added to your bill each year it renews.");
  });
});

describe("domain status", () => {
  const overview = { eligibility: { eligible: false }, registration: { domain: "clara.com", state: "succeeded", connection_state: "connecting", message: "" } };

  it("knows a domain ME3 registered, with or without www", () => {
    expect(registeredByME3("www.clara.com", overview)).toBe(true);
    expect(registeredByME3("clara.com", overview)).toBe(true);
    expect(registeredByME3("other.com", overview)).toBe(false);
    expect(registeredByME3("clara.com", { ...overview, registration: { ...overview.registration, state: "registering" } })).toBe(false);
    expect(registeredByME3("clara.com", null)).toBe(false);
  });

  it("tags the connected domain", () => {
    expect(domainStatusTag("active", true)).toBe("Live");
    expect(domainStatusTag("pending", true)).toBe("Setting up");
    expect(domainStatusTag("pending", false)).toBe("Waiting for DNS");
    expect(domainStatusTag("failed", false)).toBe("Failed");
  });
});

describe("countries", () => {
  it("lists real countries and defaults to the browser's region", () => {
    const countries = registrantCountries("en");
    expect(countries.find((country) => country.code === "IE")?.name).toBe("Ireland");
    expect(countries.some((country) => country.code === "EU" || country.code === "ZZ")).toBe(false);
    expect(defaultCountryCode("en-IE")).toBe("IE");
    expect(defaultCountryCode("")).toBe("US");
  });
});
