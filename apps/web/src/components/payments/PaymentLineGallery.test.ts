import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(async () => ({})), post: vi.fn() }));
vi.mock("../../api", () => ({ API_BASE: "/api", ApiError: class extends Error {}, api }));
vi.mock("../../composables/useAppToast", () => ({ useAppToast: () => ({ toastSuccess: vi.fn(), toastError: vi.fn(), toastFromUnknown: vi.fn() }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }), useRoute: () => ({ query: {} }) }));

import PaymentApprovalCard from "./PaymentApprovalCard.vue";
import PaymentLineGallery from "./PaymentLineGallery.vue";

const photos = ["https://tester.me3.app/files/products/a.jpg", "https://tester.me3.app/files/products/b.jpg", "https://tester.me3.app/files/products/c.jpg"];

describe("product photos on a pay card (me3-ftn5)", () => {
  it("shows every photo with dots and moves between them with the arrow keys", async () => {
    const wrapper = mount(PaymentLineGallery, { props: { images: [...photos, "http://insecure.example/x.jpg"], label: "Samples for sale" } });
    const images = wrapper.findAll("img");
    expect(images.map(img => img.attributes("src"))).toEqual(photos);
    expect(images[0].attributes("alt")).toBe("Samples for sale, photo 1 of 3");
    const dots = wrapper.findAll("button");
    expect(dots).toHaveLength(3);
    expect(dots[0].attributes("aria-current")).toBe("true");

    const track = wrapper.find(".line-gallery__track");
    expect(track.attributes("tabindex")).toBe("0");
    await track.trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.findAll("button")[1].attributes("aria-current")).toBe("true");
    await track.trigger("keydown", { key: "End" });
    expect(wrapper.findAll("button")[2].attributes("aria-current")).toBe("true");
    expect(track.attributes("aria-label")).toBe("Photo 3 of 3. Use the arrow keys for the others.");
    await wrapper.findAll("button")[0].trigger("click");
    expect(wrapper.findAll("button")[0].attributes("aria-current")).toBe("true");
  });

  it("shows one photo without dots and nothing for an older seller", () => {
    const one = mount(PaymentLineGallery, { props: { images: [photos[0]], label: "Kit" } });
    expect(one.findAll("img")).toHaveLength(1);
    expect(one.find("img").attributes("alt")).toBe("Kit");
    expect(one.findAll("button")).toHaveLength(0);
    expect(mount(PaymentLineGallery, { props: { images: [], label: "Kit" } }).html()).not.toContain("<img");
  });

  it("drops a photo that fails to load", async () => {
    const wrapper = mount(PaymentLineGallery, { props: { images: photos.slice(0, 2), label: "Kit" } });
    await wrapper.findAll("img")[1].trigger("error");
    expect(wrapper.findAll("img")).toHaveLength(1);
    expect(wrapper.findAll("button")).toHaveLength(0);
  });

  it("puts a carousel on the product line of the approval card, and none on a line without photos", () => {
    const approval = {
      id: "approval-1", status: "pending",
      payload: { kind: "payment", proposalId: "proposal-1", method: "in_network", merchant: { name: "Tester", url: "https://tester.me3.app/" }, purpose: "Samples",
        items: [{ name: "Coaching", quantity: 1 }, { name: "Samples for sale", quantity: 1, images: photos.slice(0, 2) }], amount: "51.00", currency: "USD" },
    };
    const wrapper = mount(PaymentApprovalCard, { props: { approval }, global: { stubs: { Button: { template: "<button><slot /></button>" }, UiIcon: true } } });
    const galleries = wrapper.findAll("[data-testid='payment-line-gallery']");
    expect(galleries).toHaveLength(1);
    expect(galleries[0].attributes("aria-label")).toBe("Photos of Samples for sale");
    expect(galleries[0].findAll("img")).toHaveLength(2);
  });
});
