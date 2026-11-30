import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GetDomainDialog from "./GetDomainDialog.vue";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../api", () => ({ api }));

enableAutoUnmount(afterEach);
const AppDialogStub = { props: ["open"], template: '<div v-if="open"><slot /></div>' };

describe("GetDomainDialog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.get.mockReset();
    api.post.mockReset();
    api.get.mockImplementation(async (path: string) => {
      if (path === "/commerce/status") return { suggestedCountry: "IE" };
      if (path.startsWith("/domains/clara/registration/search")) {
        return {
          eligibility: { eligible: true },
          options: [
            { domain: "clara.com", included: true },
            { domain: "clara.ai", included: false, extra_first_year_cents: 6000, extra_yearly_cents: 6000 },
          ],
        };
      }
      return { eligibility: { eligible: true }, registration: { domain: "clara.ai", state: "succeeded", connection_state: "connected", message: "Live" } };
    });
  });
  afterEach(() => vi.useRealTimers());

  it("searches, says what's missing instead of silently disabling Get, then registers", async () => {
    const wrapper = mount(GetDomainDialog, { props: { open: true, username: "clara" }, global: { stubs: { AppDialog: AppDialogStub } } });
    await flushPromises();

    await wrapper.get('input[type="search"]').setValue("clara");
    await vi.advanceTimersByTimeAsync(400);
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith("/domains/clara/registration/search?q=clara");
    const rows = wrapper.findAll(".get-domain__option");
    expect(rows.map((row) => row.text())).toEqual(["clara.comIncluded", "clara.ai+$60/yr"]);

    await rows[1].trigger("click");
    expect(wrapper.text()).toContain("$60 is charged to your card now");
    expect((wrapper.get("select").element as HTMLSelectElement).value).toBe("IE");
    expect(wrapper.get('[data-test="missing"]').text()).toContain("Add your full name, email, phone (starting with + and country code)");

    const fields: Record<string, string> = { name: "Clara", email: "clara@example.com", tel: "+353 87 123 4567", "street-address": "1 Main St", "address-level2": "Cork", "address-level1": "Cork", "postal-code": "T12" };
    for (const [autocomplete, value] of Object.entries(fields)) await wrapper.get(`input[autocomplete="${autocomplete}"]`).setValue(value);
    expect(wrapper.find('[data-test="missing"]').exists()).toBe(false);

    api.post.mockResolvedValue({ domain: "clara.ai", state: "registering", connection_state: "not_started", message: "Registering clara.ai" });
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/domains/clara/registration", expect.objectContaining({
      domain: "clara.ai",
      extra_first_year_cents: 6000,
      extra_yearly_cents: 6000,
      registrant: expect.objectContaining({ phone: "+353 87 123 4567", state: "Cork", country_code: "IE" }),
    }));
    expect(wrapper.text()).toContain("Registering clara.ai");

    await vi.advanceTimersByTimeAsync(3000);
    await flushPromises();
    expect(wrapper.text()).toContain("Live");
    expect(wrapper.findAll("button").some((button) => button.text() === "Done")).toBe(true);
  });
});
