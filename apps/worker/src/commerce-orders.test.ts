import { afterEach, describe, expect, it, vi } from "vitest";
import { completeProductCheckout, createProductCheckout } from "./commerce-orders";
import type { DbCommerceOrder, DbSite, Env } from "./types";

const sendProductPurchaseConfirmationEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ status: "sent" }));
const sendProductPaymentInstructionsEmail = vi.hoisted(() => vi.fn());
vi.mock("./transactional-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./transactional-emails")>()),
  sendProductPaymentInstructionsEmail,
  sendProductPurchaseConfirmationEmail,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const site: DbSite = {
  id: "site-1",
  user_id: "owner",
  username: "owner",
  site_type: "profile",
  site_role: "profile",
  template_id: null,
  custom_domain: null,
  custom_domain_status: null,
  custom_domain_cf_id: null,
  created_at: "2026-07-10T12:00:00Z",
  updated_at: "2026-07-10T12:00:00Z",
  published_at: "2026-07-10T12:00:00Z",
};

function createEnv(
  product: Record<string, unknown> = {
    slug: "clarity-kit",
    title: "Clarity Kit",
    price: 4900,
    currency: "EUR",
    available: true,
  },
) {
  const orders: DbCommerceOrder[] = [];
  // Rows of commerce_payment_methods: the owner's saved ways to get paid.
  const paymentMethods: Array<Record<string, unknown>> = [];
  const profile = new TextEncoder().encode(
    JSON.stringify({
      version: "0.1",
      handle: "owner",
      name: "Owner",
      products: [product],
    }),
  );
  const DB = {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...input: unknown[]) {
          values = input;
          return this;
        },
        async first<T>() {
          if (sql.includes("FROM site_files")) {
            return {
              site_id: site.id,
              path: "public/me.json",
              content: profile,
              content_type: "application/json",
              size: profile.byteLength,
              sha256: null,
              updated_at: site.updated_at,
            } as T;
          }
          if (sql.includes("FROM commerce_orders")) {
            return (orders.find(
              (order) => order.site_id === values[0] && order.checkout_session_id === values[1],
            ) || null) as T | null;
          }
          if (sql.includes("FROM commerce_settings")) {
            return {
              user_id: site.user_id,
              encrypted_stripe_secret_key: "retained-direct-key",
              stripe_key_hint: "***1234",
              stripe_key_updated_at: "2026-08-31T10:00:00Z",
              preferred_stripe_provider: "managed",
              default_currency: "EUR",
              created_at: "2026-08-31T10:00:00Z",
              updated_at: "2026-08-31T10:00:00Z",
            } as T;
          }
          return null;
        },
        async all<T>() {
          return { results: (sql.includes("FROM commerce_payment_methods") ? paymentMethods : []) as T[] };
        },
        async run() {
          if (sql.includes("INSERT INTO commerce_orders")) {
            orders.push({
              id: values[0] as string,
              site_id: values[1] as string,
              page_id: values[2] as string | null,
              action_id: values[3] as string | null,
              campaign: values[4] as string | null,
              product_slug: values[5] as string,
              product_title: values[6] as string,
              buyer_name: values[7] as string,
              buyer_email: values[8] as string,
              buyer_note: values[9] as string | null,
              amount_paid: null,
              amount_due: values[10] as number,
              currency: values[11] as string,
              status: "pending",
              provider: sql.includes("'manual'")
                ? "me3_cloud"
                : (values[12] as "me3_cloud"),
              payment_method: sql.includes("'manual'") ? "manual" : "stripe",
              checkout_session_id: null,
              payment_intent_id: null,
              paid_at: null,
              created_at: site.created_at,
              updated_at: site.updated_at,
            });
          } else if (sql.includes("SET delivery_json = ?")) {
            const order = orders.find(candidate => candidate.id === values[1]);
            if (order) order.delivery_json = values[0] as string;
          } else if (sql.includes("SET confirmation_sent_at")) {
            const order = orders.find(candidate => candidate.id === values[0]);
            if (order) order.confirmation_sent_at = "sent";
          } else if (sql.includes("checkout_session_id = ?")) {
            const order = orders.find((candidate) => candidate.id === values[1]);
            if (order) order.checkout_session_id = values[0] as string;
          } else if (sql.includes("status = 'paid'")) {
            const order = orders.find((candidate) => candidate.id === values[3]);
            if (order) {
              order.status = "paid";
              order.payment_intent_id = values[0] as string;
              order.amount_paid = values[1] as number;
              order.currency = values[2] as string;
              order.paid_at = "2026-07-10T12:02:00Z";
            }
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  return {
    env: {
      DB,
      ME3_COMMERCE_BRIDGE_ORIGIN: "https://commerce.me3.app",
      ME3_COMMERCE_BRIDGE_TOKEN: "bridge-token",
    } as unknown as Env,
    orders,
    paymentMethods,
  };
}

// Failure modes: a pay-directly product with neither a note nor a saved method takes an
// order the buyer cannot pay; one with a saved method and no note is still refused; the
// buyer's email leaves out the payment link or the order reference; a saved bank account in
// another currency counts as a way to pay.
describe("pay-directly product orders", () => {
  const product = { slug: "clarity-kit", title: "Clarity Kit", price: 4900, currency: "EUR", available: true, paymentMethod: "manual" };
  const order = (env: Env) => createProductCheckout(env, site, "clarity-kit", { buyerName: "Buyer", buyerEmail: "buyer@example.com" }, "https://owner.example/order");
  const row = (input: Record<string, unknown>) => ({ link: null, account_name: null, iban: null, bic: null, sort_code: null, account_number: null, currency: null, enabled: 1, created_at: "", updated_at: "", ...input });

  it("refuses an order when there is neither a note nor a usable saved method", async () => {
    const { env, orders, paymentMethods } = createEnv(product);
    await expect(order(env)).rejects.toMatchObject({ status: 409, message: "Payment details are not set up for this product." });
    paymentMethods.push(row({ id: "gbp", kind: "bank", account_name: "Owner", sort_code: "401234", account_number: "12345678", currency: "GBP" }));
    paymentMethods.push(row({ id: "off", kind: "paypal", link: "https://paypal.me/owner", enabled: 0 }));
    await expect(order(env)).rejects.toMatchObject({ status: 409 });
    expect(orders).toHaveLength(0);
    expect(sendProductPaymentInstructionsEmail).not.toHaveBeenCalled();
  });

  it("takes an order with a saved method and no note, and emails the link and reference", async () => {
    const { env, orders, paymentMethods } = createEnv(product);
    paymentMethods.push(row({ id: "pp", kind: "paypal", link: "https://paypal.me/owner" }));
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({ status: "sent" });
    await expect(order(env)).resolves.toMatchObject({ paymentMethod: "manual" });
    expect(orders[0]).toMatchObject({ status: "pending", amount_due: 4900, payment_method: "manual" });
    const sent = sendProductPaymentInstructionsEmail.mock.calls[0][1] as { paymentInstructions: string };
    expect(sent.paymentInstructions).toContain("PayPal: https://paypal.me/owner/49EUR");
    expect(sent.paymentInstructions).toMatch(/ME3-[2-9A-HJ-NP-Z]{4}/);
  });

  it("keeps the order and its pay page when the payment email cannot be sent", async () => {
    const { env, orders, paymentMethods } = createEnv(product);
    paymentMethods.push(row({ id: "pp", kind: "paypal", link: "https://paypal.me/owner" }));
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({ status: "failed", error: "SMTP is not ready to send yet" });
    // The fake database keeps no pay-page tokens; give this order one.
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = ((sql: string) => sql.startsWith("SELECT pay_token")
      ? { bind() { return this; }, async first() { return { pay_token: "tok123" }; } }
      : prepare(sql)) as typeof env.DB.prepare;
    const result = await order(env) as { payUrl?: string; message?: string };
    expect(result.payUrl).toBe("/api/pay/tok123");
    expect(result.message).toContain("could not email you");
    expect(orders[0]).toMatchObject({ status: "pending", amount_due: 4900, payment_method: "manual" });
  });

  it("still refuses the order when the email fails and there is no pay page to fall back on", async () => {
    const { env, paymentMethods } = createEnv(product);
    paymentMethods.push(row({ id: "pp", kind: "paypal", link: "https://paypal.me/owner" }));
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({ status: "failed", error: "SMTP is not ready to send yet" });
    await expect(order(env)).rejects.toMatchObject({ status: 502 });
  });

  it("sends only the owner's note when no method is saved", async () => {
    const { env } = createEnv({ ...product, paymentInstructions: "Pay at https://pay.example/clarity" });
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({ status: "sent" });
    await order(env);
    expect(sendProductPaymentInstructionsEmail).toHaveBeenCalledWith(env, expect.objectContaining({ paymentInstructions: expect.stringMatching(/^Pay at https:\/\/pay\.example\/clarity\n\nYour order is held until \d+ \w+ \d{4}\.$/) }));
  });
});

describe("a product that lets the buyer choose how to pay", () => {
  const product = { slug: "clarity-kit", title: "Clarity Kit", price: 4900, currency: "EUR", available: true, paymentMethod: "stripe", allowPayDirectly: true, paymentInstructions: "Pay at https://pay.example/clarity" };
  const order = (env: Env, body: Record<string, unknown> = {}) =>
    createProductCheckout(env, site, "clarity-kit", { buyerName: "Buyer", buyerEmail: "buyer@example.com", ...body }, "https://owner.example/order");

  it("takes a pay-directly order when the buyer chooses that", async () => {
    const { env, orders } = createEnv(product);
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({ status: "sent" });
    await expect(order(env, { payDirectly: true })).resolves.toMatchObject({ paymentMethod: "manual" });
    expect(orders[0]).toMatchObject({ status: "pending", amount_due: 4900, payment_method: "manual" });
  });

  it("goes to card checkout otherwise, and payDirectly does nothing on a card-only product", async () => {
    const { env, orders } = createEnv(product);
    // This fixture has no working card provider: failing there, not holding an order, is the point.
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in this test"); }));
    await expect(order(env)).rejects.toBeDefined();
    const cardOnly = createEnv({ ...product, allowPayDirectly: undefined });
    await expect(order(cardOnly.env, { payDirectly: true })).rejects.toBeDefined();
    vi.unstubAllGlobals();
    expect(orders.filter((row) => row.payment_method === "manual")).toHaveLength(0);
    expect(cardOnly.orders.filter((row) => row.payment_method === "manual")).toHaveLength(0);
    expect(sendProductPaymentInstructionsEmail).not.toHaveBeenCalled();
  });
});

describe("managed commerce orders", () => {
  it.each([["PK", 800000, "pkr"], ["US", 5000, "usd"], [null, 5000, "usd"]] as const)("persists the fixed price for %s in manual orders and emails", async (country, amount, currency) => {
    const { env, orders } = createEnv({ slug: "session", title: "Session", price: 5000, currency: "USD", paymentMethod: "manual", paymentInstructions: "Transfer the amount shown", regionalPrices: [{ country: "PK", currency: "PKR", amount: 800000 }] });
    sendProductPaymentInstructionsEmail.mockResolvedValue({ status: "sent" });
    await createProductCheckout(env, site, "session", { buyerName: "Buyer", buyerEmail: "buyer@example.com" }, "https://owner.example/order", country);
    expect(orders[0]).toMatchObject({ amount_due: amount, currency, payment_method: "manual" });
    expect(sendProductPaymentInstructionsEmail).toHaveBeenCalledWith(env, expect.objectContaining({ amountDue: amount, currency }));
  });

  it("rejects a stale displayed price and never trusts a country supplied in the body", async () => {
    const { env, orders } = createEnv({ slug: "session", title: "Session", price: 5000, currency: "USD", paymentMethod: "manual", paymentInstructions: "Transfer", regionalPrices: [{ country: "PK", currency: "PKR", amount: 800000 }] });
    await expect(createProductCheckout(env, site, "session", { buyerName: "Buyer", buyerEmail: "buyer@example.com", expectedCurrency: "USD", expectedAmount: 5000 }, "https://owner.example/order", "PK")).rejects.toThrow("price has changed");
    expect(orders).toHaveLength(0);
  });

  it.each([["US", 4900, "eur"], ["PK", 800000, "pkr"]] as const)("delegates and verifies the fixed country price for %s through managed checkout", async (country, amount, currency) => {
    const { env, orders } = createEnv({ slug: "clarity-kit", title: "Clarity Kit", price: 4900, currency: "EUR", available: true, regionalPrices: [{ country: "PK", currency: "PKR", amount: 800000 }] });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            connected: true,
            status: "active",
            accountId: "acct_managed",
            chargesEnabled: true,
            payoutsEnabled: true,
            requirementsDue: [],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ url: "https://checkout.stripe.test/session", sessionId: "cs_managed" }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const checkout = await createProductCheckout(
      env,
      site,
      "clarity-kit",
      {
        buyerName: "Buyer",
        buyerEmail: "buyer@example.com",
        pageId: "page-1",
        actionId: "primary-action",
        campaign: "launch",
        returnUrl: "https://owner.example/clarity",
      },
      "https://owner.example/api/shop/owner/clarity-kit/checkout-session",
      country,
    );
    const statusPayload = JSON.parse(
      (fetchMock.mock.calls[1][1] as RequestInit).body as string,
    );
    expect(statusPayload).toMatchObject({
      orderId: checkout.orderId,
      siteId: site.id,
      product: { id: "clarity-kit", amount, currency },
      attribution: { pageId: "page-1", actionId: "primary-action", campaign: "launch" },
    });
    expect(orders[0]).toMatchObject({
      id: checkout.orderId,
      status: "pending",
      provider: "me3_cloud",
      checkout_session_id: "cs_managed",
    });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ paymentStatus: "paid", amountTotal: 1, currency, orderId: checkout.orderId, siteId: site.id })));
    await expect(completeProductCheckout(env, site, "cs_managed")).rejects.toThrow("total does not match");
    expect(orders[0].status).toBe("pending");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ checkoutStatus: "expired", paymentStatus: "unpaid" })));
    expect(await completeProductCheckout(env, site, "cs_managed")).toEqual({ ok: false, checkoutStatus: "expired" });
    expect(orders[0].status).toBe("pending");

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          paymentStatus: "paid",
          paymentIntentId: "pi_managed",
          amountTotal: amount,
          currency,
          orderId: checkout.orderId,
          siteId: site.id,
        }),
        { status: 200 },
      ),
    );
    sendProductPurchaseConfirmationEmail.mockResolvedValueOnce({ status: "failed" });
    const completed = await completeProductCheckout(env, site, "cs_managed");
    expect(completed).toMatchObject({ ok: true, order: { status: "paid", payment_intent_id: "pi_managed" } });
    expect(sendProductPurchaseConfirmationEmail).toHaveBeenCalledWith(env, expect.objectContaining({ subject: "Order confirmed: Clarity Kit", messageText: expect.stringContaining(checkout.orderId) }));
    expect(orders[0].confirmation_sent_at).toBeUndefined();
    await completeProductCheckout(env, site, "cs_managed");
    expect(sendProductPurchaseConfirmationEmail).toHaveBeenCalledTimes(2);
    expect(orders[0].confirmation_sent_at).toBeTruthy();
    await completeProductCheckout(env, site, "cs_managed");
    expect(sendProductPurchaseConfirmationEmail).toHaveBeenCalledTimes(2);
  });

  it("adds server-configured shipping and retains a private delivery snapshot", async () => {
    const { env, orders } = createEnv({slug:"print",title:"Print",price:1000,currency:"EUR",paymentMethod:"manual",paymentInstructions:"Bank transfer", delivery:{kind:"physical",returns:"Contact the seller for returns",shippingCost:500,countries:["IE"],instructions:"Ships in 3 days"}});
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({status:"sent"});
    await createProductCheckout(env,site,"print",{buyerName:"Buyer",buyerEmail:"buyer@example.com",deliveryAddress:{line1:"1 Test Street",city:"Dublin",country:"IE"}},"https://owner.example/order");
    expect(orders[0].amount_due).toBe(1500);
    expect(JSON.parse(orders[0].delivery_json!)).toMatchObject({shippingCost:500,address:{city:"Dublin"}});
    await expect(createProductCheckout(env,site,"print",{buyerName:"Buyer",buyerEmail:"buyer@example.com",deliveryAddress:{line1:"1 Test Street",city:"Boston",country:"US"}},"https://owner.example/order")).rejects.toThrow("supported country");
    expect(orders).toHaveLength(1);
  });

  it("creates a pending manual order and emails payment instructions without Stripe", async () => {
    sendProductPaymentInstructionsEmail.mockResolvedValueOnce({
      status: "sent",
      providerMessageId: "manual-email-1",
    });
    const { env, orders } = createEnv({
      slug: "clarity-kit",
      title: "Clarity Kit",
      price: 4900,
      currency: "EUR",
      available: true,
      paymentMethod: "manual",
      paymentInstructions: "Pay at https://pay.example/clarity",
    });

    const result = await createProductCheckout(
      env,
      site,
      "clarity-kit",
      {
        buyerName: "Buyer",
        buyerEmail: "buyer@example.com",
        returnUrl: "https://owner.example/clarity",
      },
      "https://owner.example/api/shop/owner/clarity-kit/order",
    );

    expect(result).toMatchObject({
      paymentMethod: "manual",
      message: "Your request is confirmed. Check your email for payment details.",
    });
    expect(result.url).toBeUndefined();
    expect(orders[0]).toMatchObject({
      status: "pending",
      amount_paid: null,
      amount_due: 4900,
      payment_method: "manual",
    });
    expect(sendProductPaymentInstructionsEmail).toHaveBeenCalledWith(
      env,
      expect.objectContaining({
        buyerEmail: "buyer@example.com",
        amountDue: 4900,
        currency: "eur",
        paymentInstructions: expect.stringContaining("Pay at https://pay.example/clarity"),
      }),
    );
  });
});
