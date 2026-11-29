import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import {
  formatPaymentMoney,
  isFreshAuthenticationRequired,
  paymentActions,
  paymentApprovalView,
  paymentAuditLabel,
  paymentHandOver,
  paymentNetworkNote,
  paymentReauthLocation,
  paymentDisplayStatus,
  paymentReceiptWarning,
  paymentStalledHandOver,
  paymentStatusLabel,
  paymentTimestamp,
  type PaymentRecord,
  paymentHoldExpired,
  paymentExpiryAnnounced,
  supersededPaymentApprovals,
} from "./agentPayments";

const card = {
  kind: "payment", requiresFreshAuthentication: true, proposalId: "p1", proposalHash: "h1",
  merchant: { name: "Bramble <b>", url: "https://bramble.example/book" }, purpose: "Friday dinner deposit",
  items: [{ name: "Table for four", quantity: 1, options: "Fri 19:30" }, { name: "Gift card", quantity: 2 }],
  amount: "20.00", currency: "EUR", checkoutUrl: "https://pay.other.example/c/1", checkoutDomainDiffers: true,
  refundPolicy: "Refundable until Thursday 18:00",
  limits: { currency: "EUR", perPaymentMax: "250.00", monthlyMax: "1000.00", usedLast30Days: "600.00", remaining: "400.00" },
  howItWorks: "You pay on your own device. ME3 does not charge you and never sees your card details.",
};
const approval = { id: "a1", threadId: "t1", title: "Approve payment", summary: "20.00 EUR to Bramble", status: "pending", payload: card };

const payment = (overrides: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id: "p1", status: "handed_over", merchant: { name: "Bramble", url: "https://bramble.example/book" }, purpose: "Deposit",
  items: [{ name: "Table", quantity: 1 }], amount: "20.00", currency: "EUR", checkoutUrl: null, checkoutDomainDiffers: false,
  refundPolicy: null, createdAt: "2026-10-17 10:00:00", decidedAt: null, handedOverAt: null, completedAt: null, receipt: null, ...overrides,
});

describe("paymentApprovalView", () => {
  it("ignores approvals that are not payments", () => {
    expect(paymentApprovalView({ id: "a2", title: "Send email", payload: { recipient: "a@example.test" } })).toBeNull();
  });

  it("keeps the full proposal: merchant, items with quantity and options, total, purpose, refund policy and limit", () => {
    const view = paymentApprovalView(approval)!;
    expect(view).toMatchObject({
      approvalId: "a1", threadId: "t1", proposalId: "p1", pending: true,
      merchantName: "Bramble <b>", merchantHref: "https://bramble.example/book", merchantHost: "bramble.example",
      purpose: "Friday dinner deposit", refundPolicy: "Refundable until Thursday 18:00",
      items: [{ name: "Table for four", quantity: 1, options: "Fri 19:30" }, { name: "Gift card", quantity: 2, options: null }],
      howItWorks: "You pay on your own device. ME3 does not charge you and never sees your card details.",
    });
    expect(view.total).toBe(formatPaymentMoney("20.00", "EUR"));
    expect(view.remainingLimit).toBe(`${formatPaymentMoney("400.00", "EUR")} left of your ${formatPaymentMoney("1000.00", "EUR")} 30-day limit`);
  });

  it("warns when the checkout link is on a different site than the merchant", () => {
    const view = paymentApprovalView(approval)!;
    expect(view.checkoutHref).toBe("https://pay.other.example/c/1");
    expect(view.checkoutWarning).toBe("The checkout link opens pay.other.example, not bramble.example. Check it is the merchant's payment page before you pay.");
    expect(paymentApprovalView({ ...approval, payload: { ...card, checkoutDomainDiffers: false } })!.checkoutWarning).toBeNull();
  });

  it("never turns a non-https merchant or checkout link into a clickable link", () => {
    const view = paymentApprovalView({ ...approval, payload: { ...card, merchant: { name: "X", url: "javascript:alert(1)" }, checkoutUrl: "http://plain.example/pay" } })!;
    expect(view.merchantHref).toBeNull();
    expect(view.checkoutHref).toBeNull();
  });

  it("always shows the you-pay-on-your-device line even when the card omits it", () => {
    const { howItWorks: _omit, ...rest } = card;
    expect(paymentApprovalView({ ...approval, payload: rest })!.howItWorks).toBe("You pay on your own device. ME3 does not charge you and never sees your card details.");
  });

  it("reads cards that only carry fields at the top level", () => {
    expect(paymentApprovalView({ id: "a3", ...card })!.proposalId).toBe("p1");
  });
});

describe("fresh sign-in", () => {
  it("recognises only the fresh-authentication refusal", () => {
    expect(isFreshAuthenticationRequired(new ApiError("Sign in again", 403, "fresh_authentication_required"))).toBe(true);
    expect(isFreshAuthenticationRequired(new ApiError("Already decided", 409, "payment_conflict"))).toBe(false);
    expect(isFreshAuthenticationRequired(new ApiError("Forbidden", 403))).toBe(false);
    expect(isFreshAuthenticationRequired(new Error("fresh_authentication_required"))).toBe(false);
  });

  it("sends the owner through the normal sign-in and back to the same approval in Chat", () => {
    expect(paymentReauthLocation({ approvalId: "a 1", threadId: "t/1" })).toEqual({
      path: "/login",
      query: { reauth: "payment", redirect: "/assistant?view=chat&thread=t%2F1&payment=a%201" },
    });
  });
});

describe("hand-over", () => {
  it("opens the checkout link when there is one, otherwise the merchant page, and never says it is paid", () => {
    expect(paymentHandOver(payment({ checkoutUrl: "https://shop.example/cart/1:1" }))).toEqual({
      openUrl: "https://shop.example/cart/1:1",
      instructions: `Open the checkout link on your own device and pay ${formatPaymentMoney("20.00", "EUR")} to Bramble. ME3 does not charge you.`,
    });
    const fallback = paymentHandOver(payment())!;
    expect(fallback.openUrl).toBe("https://bramble.example/book");
    expect(fallback.instructions).toContain("add the items listed");
    expect(fallback.instructions).not.toMatch(/\bpaid\b|complete/i);
  });

  it("has no hand-over for proposals that were not approved", () => {
    expect(paymentHandOver(payment({ status: "proposed" }))).toBeNull();
    expect(paymentHandOver(payment({ status: "declined" }))).toBeNull();
  });
});

describe("receipts", () => {
  it("labels every status", () => {
    expect(["proposed", "declined", "handed_over", "paid", "not_paid"].map(paymentStatusLabel)).toEqual([
      "Waiting for your OK", "Declined", "Waiting for your receipt", "Paid", "Not bought",
    ]);
  });

  it("warns when the receipt amount differs from what was approved", () => {
    const receipt = { amount: "24.00", currency: "EUR", orderReference: "R-1", paidAt: null, source: "email", mismatch: true, ownerConfirmed: false };
    expect(paymentReceiptWarning(payment({ status: "paid", receipt }))).toBe(`The receipt shows ${formatPaymentMoney("24.00", "EUR")}, but you approved ${formatPaymentMoney("20.00", "EUR")}.`);
    expect(paymentReceiptWarning(payment({ status: "paid", receipt: { ...receipt, mismatch: false } }))).toBeNull();
  });

  it("only offers receipt actions the server accepts", () => {
    expect(paymentActions(payment())).toEqual({ confirm: true, notPaid: true, checkSeller: false });
    expect(paymentActions(payment({ status: "paid", receipt: { amount: "20.00", currency: "EUR", orderReference: null, paidAt: null, source: "email", mismatch: false, ownerConfirmed: false } }))).toEqual({ confirm: true, notPaid: false, checkSeller: false });
    for (const status of ["proposed", "declined", "not_paid"]) expect(paymentActions(payment({ status }))).toEqual({ confirm: false, notPaid: false, checkSeller: false });
  });

  it("describes audit events in plain words", () => {
    expect(paymentAuditLabel({ event: "approved", data: { auth: { channel: "web" } } })).toBe("You approved it after signing in again");
    expect(paymentAuditLabel({ event: "approved", data: { auth: { channel: "mobile" } } })).toBe("You approved it on your phone");
    expect(paymentAuditLabel({ event: "receipt_recorded", data: { source: "email", mismatch: true } })).toBe("Receipt read from the order email · amount differs");
    expect(paymentAuditLabel({ event: "receipt_recorded", data: { source: "owner" } })).toBe("You confirmed the receipt");
    expect(paymentAuditLabel({ event: "something_new", data: {} })).toBe("something new");
  });

  it("falls back to the plain amount for an unknown currency", () => {
    expect(formatPaymentMoney("20.00", "ZZZZ")).toBe("20.00 ZZZZ");
  });
});

describe("payment timestamps", () => {
  it("reads both D1 timestamps and ISO strings as UTC", () => {
    expect(paymentTimestamp("2026-10-17 10:00:00")).toBe(Date.UTC(2026, 9, 17, 10));
    expect(paymentTimestamp("2026-10-17T10:00:00.000Z")).toBe(Date.UTC(2026, 9, 17, 10));
    expect(paymentTimestamp("2026-10-17T12:00:00+02:00")).toBe(Date.UTC(2026, 9, 17, 10));
    expect(paymentTimestamp("not a date")).toBeNull();
  });
});

describe("approved but not handed over", () => {
  const approvedWith = { channel: "web", signedInAt: "2026-10-17T19:50:37.000Z" };

  it("finds an approval whose hand-over never ran, so the owner can try it again", () => {
    expect(paymentStalledHandOver(payment({ status: "proposed", approvalId: "a1", approvedWith }))).toEqual({ approvalId: "a1" });
  });

  it("ignores proposals still waiting for the owner, finished hand-overs and approvals it cannot retry", () => {
    expect(paymentStalledHandOver(payment({ status: "proposed", approvalId: null, approvedWith: null }))).toBeNull();
    expect(paymentStalledHandOver(payment({ status: "proposed", approvalId: "a1", approvedWith: null }))).toBeNull();
    expect(paymentStalledHandOver(payment({ status: "handed_over", approvalId: "a1", approvedWith }))).toBeNull();
    expect(paymentStalledHandOver(payment({ status: "proposed", approvalId: null, approvedWith }))).toBeNull();
  });

  it("labels the stalled state instead of 'Waiting for your OK'", () => {
    expect(paymentDisplayStatus(payment({ status: "proposed", approvalId: "a1", approvedWith }))).toBe("Approved · hand-over not finished");
    expect(paymentDisplayStatus(payment({ status: "proposed" }))).toBe("Waiting for your OK");
    expect(paymentDisplayStatus(payment({ status: "paid" }))).toBe("Paid");
  });
});

describe("network purchases (another ME3 site)", () => {
  const network = (overrides: Partial<NonNullable<PaymentRecord["network"]>> = {}): NonNullable<PaymentRecord["network"]> => ({
    seller: { name: "Aoife", handle: "aoife", profileId: "cloud-aoife" }, offering: { id: "service:coaching", kind: "booking", title: "Coaching session" },
    slot: { start: "2026-10-22T09:00:00.000Z", end: "2026-10-22T10:00:00.000Z", timezone: "Europe/Dublin" }, quantity: 1,
    sharesWith: { name: "Sam Buyer", email: "sam@example.com" }, checkoutStatus: "pending",
    payUrl: "https://aoife.example/api/agent-commerce/v1/sites/aoife/checkouts/c1/pay", expiresAt: "2099-10-18T10:15:00.000Z",
    livePrice: null, reference: null, calendarEventId: null, ...overrides,
  });

  it("shows the seller, the time and who receives the owner's details on the approval card", () => {
    const view = paymentApprovalView({ id: "a3", threadId: "t1", status: "pending", payload: { ...card, method: "in_network", checkoutUrl: null, checkoutDomainDiffers: false,
      network: { seller: { name: "Aoife" }, slot: { start: "2026-10-22T09:00:00.000Z", timezone: "Europe/Dublin" }, sharesWith: { name: "Sam Buyer", email: "sam@example.com" } },
      sharesNotice: "ignored: the notice is fixed copy" } })!;
    expect(view.network).toMatchObject({ sellerName: "Aoife", sharesNotice: "Shares your name and email with Aoife.", sharesWith: "Sam Buyer · sam@example.com" });
    expect(view.network!.slotLabel).toBeTruthy();
    expect(view.howItWorks).toMatch(/hold it for 15 minutes/);
    expect(paymentApprovalView(approval)!.network).toBeNull();
  });

  it("hands over the seller's payment link only while the hold is open", () => {
    expect(paymentHandOver(payment({ network: network() }))).toMatchObject({ openUrl: "https://aoife.example/api/agent-commerce/v1/sites/aoife/checkouts/c1/pay", instructions: expect.stringMatching(/Aoife's secure checkout.*ME3 does not charge you/) });
    expect(paymentHandOver(payment({ network: network({ checkoutStatus: "expired", payUrl: null }) }))).toBeNull();
    expect(paymentHandOver(payment({ network: network({ payUrl: "http://aoife.example/pay" }) }))).toBeNull();
  });

  it("treats a hold past its time as expired before the background check catches up", () => {
    const lapsed = payment({ network: network({ expiresAt: "2020-01-01T10:15:00.000Z" }) });
    expect(paymentHoldExpired(lapsed)).toBe(true);
    expect(paymentHandOver(lapsed)).toBeNull();
    expect(paymentNetworkNote(lapsed)).toBe("Hold expired · nothing bought");
    expect(paymentHoldExpired(payment({ network: network() }))).toBe(false);
  });

  it("shows the limit up front only when this payment leaves under a quarter of it", () => {
    const view = (remaining: string) => paymentApprovalView({ id: "a9", status: "pending", payload: { ...card, amount: "50.00", currency: "USD", limits: { remaining, monthlyMax: "1000.00", currency: "USD" } } })!;
    expect(view("1000.00").limitLow).toBe(false);
    expect(view("260.00").limitLow).toBe(true);
    expect(view("1000.00").remainingLimit).toMatch(/left of your/);
  });

  it("says what happened at the seller", () => {
    expect(paymentNetworkNote(payment({ network: network({ checkoutStatus: "price_changed", livePrice: { amount: "70.00", currency: "EUR" } }) }))).toMatch(/Price changed to .*70\.00 · nothing bought/);
    expect(paymentNetworkNote(payment({ network: network({ checkoutStatus: "expired" }) }))).toBe("Hold expired · nothing bought");
    expect(paymentNetworkNote(payment({ network: network({ checkoutStatus: "agent_checkout_off" }) }))).toBe("Book on Aoife's page · nothing bought");
    expect(paymentNetworkNote(payment({ status: "paid", network: network({ checkoutStatus: "paid", calendarEventId: "e1" }) }))).toBe("Paid · in your calendar");
    expect(paymentDisplayStatus(payment({ status: "not_paid", network: network({ checkoutStatus: "unavailable" }) }))).toBe("No longer available · nothing bought");
    expect(paymentDisplayStatus(payment({ network: network() }))).toBe("Waiting for you to pay");
    expect(paymentNetworkNote(payment())).toBeNull();
    expect(paymentActions(payment({ network: network() })).checkSeller).toBe(true);
    expect(paymentAuditLabel({ event: "receipt_recorded", data: { source: "seller", mismatch: true } })).toBe("Receipt from the seller · amount differs");
    expect(paymentAuditLabel({ event: "checkout_expired", data: {} })).toBe("The 15-minute hold expired before payment");
  });
});

describe("replaced payment cards", () => {
  const withItems = (id: string, items: string[], merchant = "Bramble <b>") =>
    ({ ...approval, id, payload: { ...card, proposalId: `p-${id}`, merchant: { ...card.merchant, name: merchant }, items: items.map(name => ({ name, quantity: 1 })) } });

  it("marks an older card whose items are all on a newer card from the same seller", () => {
    const replaced = supersededPaymentApprovals([withItems("old", ["Samples"]), withItems("new", ["Session", "samples"])]);
    expect([...replaced]).toEqual(["old"]);
  });

  it("keeps cards for other sellers, other items, or a newer card that is smaller", () => {
    expect(supersededPaymentApprovals([withItems("a", ["Samples"]), withItems("b", ["Samples"], "Other")]).size).toBe(0);
    expect(supersededPaymentApprovals([withItems("a", ["Samples", "Mug"]), withItems("b", ["Samples"])]).size).toBe(0);
    expect(supersededPaymentApprovals([withItems("a", ["Session", "Samples"]), withItems("b", ["Samples"])]).size).toBe(0);
  });

  it("knows when the seller already announced an expired hold", () => {
    expect(paymentExpiryAnnounced({ network: { checkoutStatus: "expired" } } as unknown as PaymentRecord)).toBe(true);
    expect(paymentExpiryAnnounced({ network: { checkoutStatus: "pending" } } as unknown as PaymentRecord)).toBe(false);
    expect(paymentExpiryAnnounced({} as PaymentRecord)).toBe(false);
  });
});
