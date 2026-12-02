import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WizardDomainCallout from "./WizardDomainCallout.vue";
import { domainSheetOpen } from "../../utils/wizardPublish";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({ api: { get: apiGet, post: vi.fn() } }));

enableAutoUnmount(afterEach);

const AppDialogStub = { props: ["open"], template: '<div v-if="open" data-test="dialog"><slot /></div>' };

type Answer = unknown | Error;
function answer(registration: Answer, status: Answer = { connected: false }) {
  apiGet.mockImplementation(async (path: string) => {
    const value = path.endsWith("/registration") ? registration : path.startsWith("/domains/") ? status : {};
    if (value instanceof Error) throw value;
    return value;
  });
}

async function mountCallout(props: Record<string, unknown> = {}) {
  const wrapper = mount(WizardDomainCallout, {
    props: { username: "clara", ownerName: "Clara Ní Bhriain", ...props },
    global: { stubs: { AppDialog: AppDialogStub } },
  });
  await flushPromises();
  return wrapper;
}

const buttons = (wrapper: Awaited<ReturnType<typeof mountCallout>>) =>
  wrapper.findAll('[data-test="domain-offer"] button, [data-test="domain-offer"] a').map((element) => element.text());

describe("WizardDomainCallout", () => {
  beforeEach(() => {
    apiGet.mockReset();
    domainSheetOpen.value = false;
  });

  it("offers the included domain to Business owners", async () => {
    answer({ eligibility: { eligible: true }, registration: null });
    const wrapper = await mountCallout();
    const card = wrapper.get('[data-test="domain-offer"]');
    expect(card.text()).toContain("Your own domain");
    expect(card.text()).toContain("Included");
    expect(card.text()).toContain("Put your site on a name like claranibhriain.com.");
    expect(buttons(wrapper)).toEqual(["Get your domain"]);

    await card.get("button").trigger("click");
    expect(wrapper.find('[data-test="dialog"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("Get your domain");
  });

  it("shows Starter owners it comes with Business", async () => {
    answer({ eligibility: { eligible: false, reason: "not_business" }, registration: null });
    const wrapper = await mountCallout();
    expect(wrapper.get('[data-test="domain-offer"]').text()).toContain("With Business");
    expect(buttons(wrapper)).toEqual(["Upgrade", "I have one"]);
    expect(wrapper.get('[data-test="domain-offer"] a').attributes("href")).toBe("https://me3.app/pricing");

    const own = wrapper.findAll('[data-test="domain-offer"] button').find((button) => button.text() === "I have one");
    await own!.trigger("click");
    expect(domainSheetOpen.value).toBe(true);
  });

  it("tells trial owners when it opens, and offers to start now when they can", async () => {
    answer({ eligibility: { eligible: false, reason: "trialing", ready_at: "2026-12-14 12:00:00", can_start_now: true }, registration: null });
    const wrapper = await mountCallout();
    const card = wrapper.get('[data-test="domain-offer"]');
    expect(card.text()).toContain("After your trial");
    expect(card.text()).toMatch(/Your included domain is ready on (14 December|December 14), after your first Business payment\./);
    expect(buttons(wrapper)).toEqual(["I have one", "Start Business now"]);
    expect(card.find('a[href="https://me3.app/account"]').exists()).toBe(true);
  });

  it("leaves out Start Business now when the trial can't end early", async () => {
    answer({ eligibility: { eligible: false, reason: "trialing" }, registration: null });
    const wrapper = await mountCallout();
    expect(wrapper.text()).toContain("Your included domain is ready after your first Business payment.");
    expect(buttons(wrapper)).toEqual(["I have one"]);
  });

  it.each(["already_used", "disabled", "installation_inactive"])("has no offer when the reason is %s", async (reason) => {
    answer({ eligibility: { eligible: false, reason }, registration: null });
    const wrapper = await mountCallout();
    expect(wrapper.find('[data-test="domain-offer"]').exists()).toBe(false);
    expect(wrapper.get('[data-test="domain-plain"]').text()).toBe("Use your own domain");
  });

  it("has no offer when the install doesn't answer the registration call", async () => {
    answer(new Error("not found"));
    const wrapper = await mountCallout();
    expect(wrapper.find('[data-test="domain-offer"]').exists()).toBe(false);
    expect(wrapper.find('[data-test="domain-connected"]').exists()).toBe(false);
    expect(wrapper.get('[data-test="domain-plain"]').text()).toBe("Use your own domain");
  });

  it("shows nothing while a domain is being registered", async () => {
    answer({ eligibility: { eligible: false, reason: "already_used" }, registration: { domain: "clara.com", state: "registering", connection_state: "not_started", message: "" } });
    const wrapper = await mountCallout();
    expect(wrapper.find(".domain-callout").exists()).toBe(false);
  });

  it.each([
    ["active", null, "Live"],
    ["pending", { domain: "clara.com", state: "succeeded", connection_state: "connecting", message: "" }, "Setting up"],
    ["pending", null, "Waiting for DNS"],
    ["failed", null, "Failed"],
  ])("shows a connected %s domain as one row tagged per who registered it", async (status, registration, tag) => {
    answer({ eligibility: { eligible: true }, registration }, { connected: true, domain: "www.clara.com", status });
    const wrapper = await mountCallout({ siteDomain: "www.clara.com" });
    const row = wrapper.get('[data-test="domain-connected"]');
    expect(row.text()).toBe(`clara.com${tag}`);
    expect(row.find(".domain-callout__tag--accent").exists()).toBe(tag === "Live");
    expect(wrapper.find('[data-test="domain-offer"]').exists()).toBe(false);

    await row.trigger("click");
    expect(domainSheetOpen.value).toBe(true);
  });

  it("keeps a connected row on installs that don't offer registration", async () => {
    answer(new Error("not found"), { connected: true, domain: "clara.com", status: "pending" });
    const wrapper = await mountCallout();
    expect(wrapper.get('[data-test="domain-connected"]').text()).toBe("clara.comWaiting for DNS");
  });
});
