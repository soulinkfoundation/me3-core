import { icons } from "lucide";
import type { IconNode } from "lucide";
import type { ProductDelivery } from "./product-delivery.js";
import { normalizeSiteTheme, siteThemes, type SiteColorMode, type SiteThemeId } from "./themes.js";
import { modernSiteCss } from "./modern-css.js";
import { bookingNavigationScript } from "./booking-navigation.js";
import { bookingConfirmationMarkup, bookingConfirmationRuntime, bookingConfirmationCss } from "./booking-confirmation.js";
export { normalizeSiteTheme, siteThemes } from "./themes.js";
export type { SiteColorMode, SiteThemeId } from "./themes.js";
import { renderProductCheckout, renderProductDock, productCheckoutCss, rememberBuyerDetailsScript, safeEnquireHref } from "./product-checkout.js";
import type { ProductOption } from "./product-offer.js";
import { productShopCss, renderProductGallery, renderShopAvailabilityScript, renderShopCard } from "./product-shop.js";
import { localizeRegionalPrices, regionalPricingCountries, type RegionalPrice } from "./regional-pricing.js";
import { applyImageMetadata, type SiteImageMetadata } from "./image-metadata.js";
export * from "./image-metadata.js";
import { discoveryLinks, jsonLd, publicDiscoveryFiles, publicSiteUrl, socialMetadata } from "./public-metadata.js";
export * from "./public-metadata.js";
import { buildSiteStructuredData, pageStructuredData, type StructuredDataService } from "./structured-data.js";
import { publicTrade } from "./trade.js";
export * from "./trade.js";
import {
  formatPublicLocation,
  type PublicLocationData,
} from "./location-display.js";

export { formatPublicLocation } from "./location-display.js";
export type { PublicLocationData, PublicLocationProfile } from "./location-display.js";

export type Me3LinkMap = Record<string, string | undefined>;

export const SITE_LAYOUT_LINK_KEY = "_layout";
export type SiteLayout = "classic" | "portrait" | "card" | "split" | "cover" | "minimal";

export function normalizeSiteLayout(value: unknown): SiteLayout {
  return value === "portrait" || value === "card" || value === "split" || value === "cover" || value === "minimal" ? value : "classic";
}

export const SITE_NAVIGATION_STYLE_LINK_KEY = "_navigation_style";
export type SiteNavigationStyle = "standard" | "compact";

export function normalizeSiteNavigationStyle(
  value: unknown,
): SiteNavigationStyle {
  return value === "compact" ? "compact" : "standard";
}

export type Me3Button = {
  text?: string;
  url?: string;
  style?: "primary" | "secondary" | "outline" | string;
  icon?: string;
};

type Me3Page = {
  slug?: string;
  title?: string;
  file?: string;
  visible?: boolean;
  navigationGroup?: string;
  draft?: boolean;
};

type Me3Post = Me3Page & {
  publishedAt?: string;
  excerpt?: string;
  draft?: boolean;
  type?: string;
  media?: { url?: string; duration?: number; thumbnail?: string };
};

type Me3Product = Me3Page & {
  regionalPrices?: RegionalPrice[];
  delivery?: ProductDelivery;
  price?: number;
  currency?: string;
  images?: string[];
  excerpt?: string;
  available?: boolean;
  paymentMethod?: "stripe" | "manual";
  /** With paymentMethod "stripe": the buyer may pay the owner directly instead of by card. */
  allowPayDirectly?: boolean;
  paymentInstructions?: string;
  /** Set at publish when nobody can pay for this product yet: the page shows Enquire, linking here, instead of Buy. */
  enquireUrl?: string;
  publishedAt?: string;
  stock?: number;
  stockSetAt?: string;
  options?: ProductOption[];
};

export type SiteSectionPaths = {
  blog: string;
  shop: string;
  testimonials: string;
  bookings: string;
};

type Me3Testimonial = {
  name?: string;
  handle?: string;
  avatar?: string;
  quote?: string;
  profileUrl?: string;
};

type BookingPricingConfig = PricingConfig & {
  allowFlexiblePricing?: boolean;
  minimumAmount?: number;
  paymentMethod?: "stripe" | "manual";
  /** With paymentMethod "stripe": the buyer may pay the owner directly instead of by card. */
  allowPayDirectly?: boolean;
  paymentInstructions?: string;
};

type BookingOffer = {
  id?: string;
  title?: string;
  description?: string;
  duration?: number;
  pricing?: BookingPricingConfig;
  meetingProvider?: "none" | "soulink" | "external";
  meetingUrl?: string;
  availability?: { windows?: Record<string, string[]> };
  pageSlug?: string;
  /** Site file path of the offer's photo. */
  image?: string;
  /** Where it happens; `place` is public text such as a venue and town. */
  location?: { mode?: "in_person" | "online" | "phone"; place?: string };
  /** Button wording that replaces the default "Book …". */
  buttonLabel?: string;
  /** Set at publish when nobody can pay for this paid offer yet: it shows Enquire, linking here, instead of Book. */
  enquireUrl?: string;
};

type BookingClass = BookingOffer & {
  timezone?: string;
  recurrence?: {
    frequency?: "weekly" | "biweekly" | string;
    weekday?: string;
    startTime?: string;
    startDate?: string;
  };
  capacity?: number | null;
};

type BookingRetreat = BookingOffer & {
  durationDays?: number;
  startDate?: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  timezone?: string;
  capacity?: number | null;
};

type BookingType = {
  id?: string;
  type?: "one_to_one" | "class" | "retreat" | string;
  label?: string;
  title?: string;
  description?: string;
  offers?: BookingOffer[];
  classes?: BookingClass[];
  retreats?: BookingRetreat[];
  availability?: { timezone?: string; windows?: Record<string, string[]> };
};

/**
 * Private site-authoring source consumed by the renderer.
 * This is intentionally separate from the public me3-protocol profile.
 */
export type Me3SiteProfile = {
  version?: string;
  visibility?: "public" | "private";
  name?: string;
  handle?: string;
  location?: string;
  locationData?: PublicLocationData;
  bio?: string;
  /** What the owner does, in a few words people search for ("Hairdresser"). Published as me.json `trade`. */
  trade?: string;
  /** Site branding asset. Used for the favicon and available to future site layouts. */
  logo?: string;
  avatar?: string;
  banner?: string;
  links?: Me3LinkMap;
  extensions?: { "me3.app/site"?: SitePresentationSettings; [key: string]: unknown };
  buttons?: Me3Button[];
  pages?: Me3Page[];
  posts?: Me3Post[];
  blogEnabled?: boolean;
  products?: Me3Product[];
  /** Offers that are not booked through the calendar (asked about on a call). me.json lists them as manual services. */
  services?: Array<{ id?: string; title?: string; description?: string; durationMinutes?: number }>;
  testimonials?: Me3Testimonial[];
  blogTitle?: string;
  shopTitle?: string;
  testimonialsTitle?: string;
  testimonialDisplay?: string;
  footer?: false | { text?: string; link?: { text?: string; url?: string } };
  business?: {
    positioningStatement?: string;
    audience?: string;
    primaryProblem?: string;
    solution?: string;
    targetMarket?: string;
    primaryOutcome?: string;
  };
  intents?: {
    subscribe?: {
      enabled?: boolean;
      title?: string;
      description?: string;
      doubleOptIn?: boolean;
      buttonLabel?: string;
      placeholder?: string;
      /** Site file path for an optional image shown beside the form, e.g. a free guide's cover. */
      image?: string;
      /** Sent once a subscriber joins (after confirming, when confirmation is required). */
      welcomeEmail?: {
        enabled?: boolean;
        subject?: string;
        message?: string;
        /** Site file path of a free download linked from the email and confirmation page. */
        download?: { path: string; name?: string };
      };
    };
    book?: {
      enabled?: boolean;
      title?: string;
      description?: string;
      duration?: number;
      pricing?: BookingPricingConfig;
      offers?: BookingOffer[];
      offerDisplayMode?: "cards" | "dropdown";
      classes?: BookingClass[];
      retreats?: BookingRetreat[];
      bookingTypes?: BookingType[];
      availability?: { timezone?: string; windows?: Record<string, string[]> };
      bufferTime?: number;
      url?: string;
    };
    gift?: { enabled?: boolean; title?: string; description?: string; icon?: string };
  };
};

export type SitePresentationSettings = {
  theme?: SiteThemeId;
  layout?: SiteLayout;
  navigationStyle?: SiteNavigationStyle;
  colorMode?: SiteColorMode;
  accent?: string;
  visitorThemeToggle?: boolean;
  primaryAction?: { kind: "offer" | "subscribe" | "button"; id?: string };
  sections?: Array<{ id: "offers" | "shop" | "booking" | "writing" | "testimonials" | "newsletter"; visible: boolean }>;
};

export const DEFAULT_HOME_SECTIONS: NonNullable<SitePresentationSettings["sections"]> = [
  { id: "offers", visible: true },
  { id: "shop", visible: true },
  { id: "booking", visible: false },
  { id: "writing", visible: true },
  { id: "testimonials", visible: true },
  { id: "newsletter", visible: true },
];

/**
 * The owner's home sections, with any section added since they last saved placed where the defaults put it
 * (Shop goes right after offers) and shown, so older sites pick up new sections without losing their order.
 */
export function normalizeHomeSections(sections: SitePresentationSettings["sections"] | undefined): NonNullable<SitePresentationSettings["sections"]> {
  if (!Array.isArray(sections)) return DEFAULT_HOME_SECTIONS.map((section) => ({ ...section }));
  const known = new Set(DEFAULT_HOME_SECTIONS.map((section) => section.id));
  const result = sections.filter((section, index) => known.has(section.id) && sections.findIndex((other) => other.id === section.id) === index)
    .map((section) => ({ id: section.id, visible: section.visible !== false }));
  DEFAULT_HOME_SECTIONS.forEach((section, defaultIndex) => {
    if (result.some((item) => item.id === section.id)) return;
    const previous = DEFAULT_HOME_SECTIONS.slice(0, defaultIndex).map((item) => item.id);
    const after = result.reduce((found, item, index) => (previous.includes(item.id) ? index : found), -1);
    result.splice(after + 1, 0, { ...section });
  });
  return result;
}

type PricingConfig = {
  regionalPrices?: RegionalPrice[];
  enabled?: boolean;
  suggestedAmount?: number;
  currency?: string;
  allowFree?: boolean;
};

export type SiteRenderCapabilities = {
  navigationEnabled?: boolean;
  footerCustomization: boolean;
  bookingsEnabled: boolean;
  newsletterSignup: boolean;
  productCheckoutEnabled: boolean;
  /** Business plan: offers with a `pageSlug` and no site page of that slug get a generated page of their own. */
  offerPagesEnabled?: boolean;
};

const DEFAULT_CAPABILITIES: SiteRenderCapabilities = {
  navigationEnabled: true,
  footerCustomization: true,
  bookingsEnabled: true,
  newsletterSignup: true,
  productCheckoutEnabled: true,
};

export const STARTER_PROFILE_CAPABILITIES: Readonly<SiteRenderCapabilities> = Object.freeze({
  navigationEnabled: false,
  footerCustomization: false,
  bookingsEnabled: false,
  newsletterSignup: false,
  productCheckoutEnabled: false,
});

/** Render identity and links only, even if the input contains installation content. */
export async function renderStarterProfileHtml(
  profile: Me3SiteProfile,
  context: Parameters<typeof generateSiteHtml>[3] = {},
): Promise<Record<string, string>> {
  if (profile.visibility === "private") return {};
  const look = profile.extensions?.["me3.app/site"];
  const output = await generateSiteHtml({
    name: profile.name, handle: profile.handle, bio: profile.bio,
    avatar: profile.avatar, banner: profile.banner,
    location: profile.location, locationData: profile.locationData,
    links: Object.fromEntries(Object.entries(profile.links || {}).filter(([key]) => !key.startsWith("_"))),
    buttons: profile.buttons,
    extensions: { "me3.app/site": {
      theme: normalizeSiteTheme(look?.theme), layout: normalizeSiteLayout(look?.layout),
      colorMode: look?.colorMode === "light" || look?.colorMode === "dark" ? look.colorMode : "auto",
      accent: look?.accent, visitorThemeToggle: look?.visitorThemeToggle,
    } },
  }, [], STARTER_PROFILE_CAPABILITIES, context);
  return { "index.html": output["index.html"] };
}

const DEFAULT_VIBE = "warm";

const VIBE_FONT_URLS: Record<string, string> = {
  tech: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap",
  paper:
    "https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&display=swap",
};

const ICONS: Record<string, string> = {
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  infinity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8"/></svg>',
  twitter:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>',
  instagram:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"/></svg>',
  youtube:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  substack:
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z"/></svg>',
  email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M22 6l-10 7L2 6"/></svg>',
  website: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z"/></svg>',
  github: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577v-2.04c-3.338.724-4.042-1.61-4.042-1.61-.546-1.385-1.335-1.755-1.335-1.755-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22v3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 2v4"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>',
  shoppingcart:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>',
  graduationcap:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></svg>',
  helpcircle:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>',
};

const LUCIDE_ICON_NAMES = new Map(
  Object.keys(icons).map((name) => [normalizeIconName(name), name]),
);

export async function generateSiteHtml(
  profile: Me3SiteProfile,
  files: { name: string; content: string }[],
  capabilities: Partial<SiteRenderCapabilities> = DEFAULT_CAPABILITIES,
  context: { baseUrl?: string; entityType?: "Person" | "Organization"; images?: SiteImageMetadata; placeholders?: boolean } = {},
): Promise<Record<string, string>> {
  if (profile.visibility === "private") return {};
  const offerPages = resolveOfferPages(profile, { ...DEFAULT_CAPABILITIES, ...capabilities });
  profile = offerPages.profile;
  const pricingCountries = regionalPricingCountries(profile);
  if (pricingCountries.length) {
    const output = await generateSiteHtml(localizeRegionalPrices(profile, null), files, capabilities, context);
    for (const [path, html] of Object.entries(output)) {
      if (path.endsWith(".html")) output[path] = html.replace("</head>", `<meta name="me3-pricing-countries" content="${escapeHtml(pricingCountries.join(","))}">\n</head>`);
    }
    for (const country of pricingCountries) {
      const localized = await generateSiteHtml(localizeRegionalPrices(profile, country), files, capabilities, context);
      for (const [path, html] of Object.entries(localized)) {
        if (path.endsWith(".html")) output[`_pricing/${country}/${path}`] = html;
      }
    }
    return output;
  }
  const output: Record<string, string> = {};
  const fileMap = new Map(files.map((file) => [normalizeSitePath(file.name), file.content]));
  const sectionPaths = resolveSiteSectionPaths(profile);
  const access = { ...DEFAULT_CAPABILITIES, ...capabilities };

  output["index.html"] = generateIndexHtml(profile, access, context.placeholders === true, fileMap);

  // Admin pages (visible: false) still publish, unlisted: they stay out of navigation and discovery files.
  const unlistedFiles = new Set<string>();
  for (const page of profile.pages || []) {
    if (page.draft || !page.slug || !page.file) continue;
    const markdown = fileMap.get(normalizeSitePath(page.file));
    if (markdown !== undefined) {
      if (page.visible === false) unlistedFiles.add(`${normalizeSitePath(page.slug)}.html`);
      output[`${normalizeSitePath(page.slug)}.html`] = generateContentPageHtml(profile, page.title || titleFromSlug(page.slug), markdown, page.slug, "./", access);
    }
  }

  const posts = (profile.posts || [])
    .filter((post) => !post.draft && post.slug)
    .sort((a, b) => timestampForSort(b.publishedAt) - timestampForSort(a.publishedAt));
  if (posts.length > 0) {
    output[`${sectionPaths.blog}/index.html`] = generateCollectionIndex(profile, profile.blogTitle || "Blog", posts, "blog", access, fileMap);
    for (const post of posts) {
      if (!post.file || !post.slug) continue;
      const markdown = fileMap.get(normalizeSitePath(post.file));
      if (markdown !== undefined) {
        output[`${sectionPaths.blog}/${normalizeSitePath(post.slug)}.html`] = generateContentPageHtml(profile, post.title || titleFromSlug(post.slug), markdown, "blog", "../", access);
      }
    }
  }

  for (const page of offerPages.pages) {
    output[`${page.slug}.html`] = generateOfferPageHtml(profile, page.entry, access);
  }

  const products = (profile.products || []).filter((product) => product.slug);
  if (products.length > 0) {
    output[`${sectionPaths.shop}/index.html`] = generateCollectionIndex(profile, profile.shopTitle || "Shop", products, "shop", access, fileMap);
    for (const product of products) {
      if (!product.slug) continue;
      const markdown = (product.file ? fileMap.get(normalizeSitePath(product.file)) : undefined) || product.excerpt || "";
      output[`${sectionPaths.shop}/${normalizeSitePath(product.slug)}.html`] = generateContentPageHtml(profile, product.title || titleFromSlug(product.slug), markdown, "shop", "../", access, product);
    }
  }

  const name = profile.name || profile.handle || "ME3 site";
  const pages: Array<{ path: string; title: string }> = [];
  const structuredData = context.baseUrl ? buildSiteStructuredData({
    baseUrl: context.baseUrl, entityType: context.entityType, name,
    description: profile.bio ? contentToPlainText(profile.bio) : undefined,
    trade: publicTrade(profile),
    image: profile.avatar || profile.logo || profile.banner,
    links: Object.entries(profile.links || {})
      .filter(([key, value]) => value && !key.startsWith("_") && !key.endsWith("_label"))
      .map(([key, value]) => formatLinkHref(key, value || "")),
    location: profile.location, locationData: profile.locationData,
    services: structuredDataServices(profile, access),
    products: products.map((product) => ({ ...product, description: plainTextFromMaybeHtml(product.excerpt || "") })),
    shopPath: sectionPaths.shop,
    externalBookingUrl: /^https:\/\//i.test(formatHref(profile.intents?.book?.url || "")) ? formatHref(profile.intents?.book?.url || "") : undefined,
    windows: normalizeBookingTypes(profile.intents?.book).find((type) => type.type === "one_to_one")?.availability?.windows,
    checkoutEnabled: access.productCheckoutEnabled,
  }) : null;
  const offerPageFiles = new Map(offerPages.pages.map((page) => [`${page.slug}.html`, page.slug]));
  const productFiles = new Map(products.map((product) => [`${sectionPaths.shop}/${normalizeSitePath(product.slug || "")}.html`, product.slug || ""]));
  for (const [file, html] of Object.entries(output)) {
    const path = file.replace(/index\.html$/, "").replace(/\.html$/, "");
    const canonicalUrl = publicSiteUrl(context.baseUrl, path);
    const basePath = "../".repeat(file.split("/").length - 1) || "./";
    const title = html.match(/<title>(.*?)<\/title>/)?.[1] || name;
    if (!unlistedFiles.has(file)) pages.push({ path, title: path || name });
    // Existing title/description are escaped by pageShell; recover plain text before metadata escaping.
    const decode = (value: string) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const description = decode(html.match(/<meta name="description" content="([^"]*)"/)?.[1] || "");
    const image = publicSiteUrl(context.baseUrl, profile.banner || profile.avatar || profile.logo || "");
    const metadata = socialMetadata({ title: decode(title), description, canonicalUrl, image: (profile.banner || profile.avatar || profile.logo) ? image : undefined }) +
      discoveryLinks(publicSiteUrl(context.baseUrl, "me.json") || `${basePath}me.json`) +
      jsonLd(structuredData
        ? pageStructuredData(structuredData, {
            home: file === "index.html", name: decode(title), url: canonicalUrl,
            about: structuredData.productBySlug.get(productFiles.get(file) || "") || structuredData.serviceByPage.get(offerPageFiles.get(file) || ""),
          })
        // A preview has no public address to identify anything by, so it only names the page and its owner.
        : { "@context": "https://schema.org", "@type": file === "index.html" ? "ProfilePage" : "WebPage", name: decode(title), mainEntity: { "@type": context.entityType || "Person", name, ...(profile.bio ? { description: contentToPlainText(profile.bio) } : {}) } });
    // A replacer function, so "$&" or "$'" in author text is not read as a replacement pattern.
    output[file] = applyImageMetadata(html.replace("</head>", () => `${metadata}\n</head>`), context.images || {}, { baseUrl: context.baseUrl, pagePath: file, sizes: "(max-width: 640px) 100vw, 640px" });
  }
  Object.assign(output, publicDiscoveryFiles({ baseUrl: context.baseUrl, name, description: contentToPlainText(profile.bio || ""), pages }));
  return output;
}

/** What the site offers, as its structured data describes it: calendar offers people can book, then services arranged by hand. */
function structuredDataServices(profile: Me3SiteProfile, capabilities: SiteRenderCapabilities): StructuredDataService[] {
  const book = profile.intents?.book;
  const shared = normalizeBookingTypes(book).find((type) => type.type === "one_to_one")?.availability?.windows;
  const booked: StructuredDataService[] = capabilities.bookingsEnabled && book?.enabled
    ? bookingOfferEntries(book).map(({ offer, kind }) => ({
        id: offer.id, title: offer.title, description: plainTextFromMaybeHtml(offer.description || ""),
        duration: kind === "retreat" ? undefined : offer.duration || (kind === "one_to_one" ? book.duration : undefined),
        pricing: offer.pricing, image: offer.image,
        pageSlug: offer.pageSlug ? normalizeSitePath(offer.pageSlug) : undefined,
        remote: offer.location?.mode ? offer.location.mode !== "in_person" : offer.meetingProvider === "soulink" || offer.meetingProvider === "external",
        bookable: !offerEnquireHref(offer), priced: true,
        windows: kind === "one_to_one" ? offer.availability?.windows || shared : undefined,
      }))
    : [];
  const manual: StructuredDataService[] = (profile.services || []).map((service) => ({
    id: service.id, title: service.title, description: plainTextFromMaybeHtml(service.description || ""),
    duration: service.durationMinutes, bookable: false, priced: false,
  }));
  return [...booked, ...manual];
}

function generateIndexHtml(profile: Me3SiteProfile, capabilities: SiteRenderCapabilities, placeholders = false, fileMap: Map<string, string> = new Map()): string {
  if (profile.extensions?.["me3.app/site"]) return generateModernIndexHtml(profile, capabilities, placeholders, fileMap);
  const vibe = getVibe(profile);
  const title = profile.name || profile.handle || "ME3 site";
  const description = profile.bio
    ? contentToPlainText(profile.bio)
    : `${title} on ME3`;
  const bannerPath = profile.banner ? filePathForHtml(profile.banner) : "";
  const avatarPath = profile.avatar ? filePathForHtml(profile.avatar) : "";
  const banner = bannerPath
    ? `<div class="banner"><img src="${escapeHtml(bannerPath)}" alt="" loading="eager" decoding="async" fetchpriority="high"></div>`
    : "";
  const avatar = avatarPath
    ? `<img class="avatar" src="${escapeHtml(avatarPath)}" alt="${escapeHtml(title)}" width="120" height="120" decoding="async" loading="eager" fetchpriority="${bannerPath ? "auto" : "high"}">`
    : "";
  const booking = capabilities.bookingsEnabled ? generateBooking(profile) : "";
  const newsletter = capabilities.newsletterSignup ? generateNewsletter(profile) : "";
  const displayLocation = formatPublicLocation(profile);

  return pageShell(profile, {
    title,
    description,
    activeSlug: "",
    basePath: "./",
    body: `${banner}
      <main class="main${banner ? "" : " no-banner"}">
        <header class="profile-header">
          ${avatar}
          <h1 class="name">${escapeHtml(title)}</h1>
          ${displayLocation ? `<p class="location">${escapeHtml(displayLocation)}</p>` : ""}
          ${profile.bio ? `<div class="bio">${renderRichText(profile.bio)}</div>` : ""}
        </header>
        ${generateNav(profile, "", "./", "home")}
        ${generateButtons(profile)}
        ${generateLinks(profile)}
        ${generateTestimonials(profile) || (placeholders ? testimonialsPlaceholder() : "")}
        ${booking}
        ${newsletter}
      </main>`,
    footer: generateFooter(profile, capabilities.footerCustomization),
    vibe,
  });
}

function primarySiteAction(profile: Me3SiteProfile): { label: string; href: string } | null {
  const choice = profile.extensions?.["me3.app/site"]?.primaryAction;
  const sections = profile.extensions?.["me3.app/site"]?.sections || DEFAULT_HOME_SECTIONS;
  const bookingOnHome = sections.some((section) => section.visible && (section.id === "booking" || (section.id === "offers" && normalizeBookingTypes(profile.intents?.book || {}).some((type) => (type.offers || type.classes || type.retreats || []).length))));
  const newsletterOnHome = sections.some((section) => section.id === "newsletter" && section.visible);
  if (choice?.kind === "subscribe" && profile.intents?.subscribe?.enabled && newsletterOnHome) {
    return { label: "Subscribe", href: "#newsletter" };
  }
  if (choice?.kind === "offer" && profile.intents?.book?.enabled && bookingOnHome) {
    const entry = bookingOfferEntries(profile.intents.book).find((item) => item.offer.id === choice.id);
    if (entry && offerEnquireHref(entry.offer)) return { label: "Enquire", href: offerEnquireHref(entry.offer) };
    return { label: entry ? entry.offer.buttonLabel || `Book ${entry.offer.title || "a session"}` : "Book a session", href: "#booking" };
  }
  const button = choice?.kind === "button"
    ? profile.buttons?.[Number(choice.id)]
    : profile.buttons?.find((item) => item.text && item.url);
  if (button?.text && button.url) return { label: button.text, href: formatHref(button.url) };
  if (profile.intents?.book?.enabled && bookingOnHome) {
    const entries = bookingOfferEntries(profile.intents.book);
    const first = entries.find((entry) => !offerEnquireHref(entry.offer));
    if (!first && entries[0]) return { label: "Enquire", href: offerEnquireHref(entries[0].offer) };
    return { label: first ? first.offer.buttonLabel || defaultOfferButtonLabel(first.kind) : "Book a session", href: "#booking" };
  }
  if (profile.intents?.subscribe?.enabled && newsletterOnHome) return { label: "Subscribe", href: "#newsletter" };
  return null;
}

function siteActionLink(profile: Me3SiteProfile, className: string, basePath = "./"): string {
  const action = primarySiteAction(profile);
  if (!action || action.href === "#") return "";
  const href = action.href.startsWith("#") && basePath !== "./" ? `${basePath}${action.href}` : action.href;
  const external = /^https?:\/\//i.test(href) ? ' target="_blank" rel="noopener"' : "";
  return `<a class="${className}" href="${escapeHtml(href)}"${external}>${escapeHtml(action.label)}</a>`;
}

function generateModernIndexHtml(profile: Me3SiteProfile, capabilities: SiteRenderCapabilities, placeholders = false, fileMap: Map<string, string> = new Map()): string {
  const title = profile.name || profile.handle || "ME3 site";
  const description = profile.bio ? contentToPlainText(profile.bio) : `${title} on ME3`;
  const layout = modernSiteLayout(profile);
  const bannerPath = profile.banner ? filePathForHtml(profile.banner) : "";
  const avatarPath = profile.avatar ? filePathForHtml(profile.avatar) : "";
  const banner = bannerPath && layout !== "minimal" && layout !== "split"
    ? `<div class="site-hero__banner"><img src="${escapeHtml(bannerPath)}" alt="" loading="eager" decoding="async" fetchpriority="high"${layout === "cover" ? ` sizes="${COVER_BANNER_SIZES}"` : ""}></div>` : "";
  // Until the owner adds a photo, their initials hold its place so the site already looks finished.
  const initials = siteInitials(title);
  const avatar = avatarPath ? `<img class="site-hero__avatar" src="${escapeHtml(avatarPath)}" alt="" loading="eager" decoding="async">`
    : initials ? `<span class="site-hero__avatar site-hero__avatar--initials" aria-hidden="true">${escapeHtml(initials)}</span>` : "";
  const displayLocation = formatPublicLocation(profile);
  const location = displayLocation ? `<p class="location">${escapeHtml(displayLocation)}</p>` : "";
  const hero = `<section class="site-hero site-hero--${layout}">${banner}${layout === "split" ? `<div class="site-hero__portrait">${avatar}</div>` : ""}<div class="site-hero__intro">${layout === "split" ? location : avatar}<h1 class="name">${escapeHtml(title)}</h1>${profile.bio ? `<div class="bio">${renderRichText(profile.bio)}</div>` : ""}${layout === "split" ? "" : location}${generateButtons(profile)}${generateLinks(profile)}</div></section>`;
  const sections = normalizeHomeSections(profile.extensions?.["me3.app/site"]?.sections);
  // Offer cards open the booking calendar beneath themselves, so when they show, the separate booking block would repeat the offers.
  const offersHtml = capabilities.bookingsEnabled && sections.some((section) => section.id === "offers" && section.visible)
    ? generateOffers(profile, true) : "";
  const sectionHtml = sections.filter((section) => section.visible).map((section) => {
    switch (section.id) {
      case "offers": return offersHtml;
      case "booking": return capabilities.bookingsEnabled && !offersHtml ? generateBooking(profile) : "";
      case "shop": return generateHomeShop(profile, capabilities);
      case "writing": return generateLatestWriting(profile, fileMap);
      case "testimonials": return generateTestimonials(profile) || (placeholders ? testimonialsPlaceholder() : "");
      case "newsletter": return capabilities.newsletterSignup ? generateNewsletter(profile) : "";
    }
  }).join("");
  return pageShell(profile, {
    title, description, activeSlug: "", basePath: "./", vibe: getVibe(profile),
    navigationEnabled: capabilities.navigationEnabled,
    body: `<main class="site-main">${hero}<div class="site-home-sections">${sectionHtml}</div></main>${capabilities.bookingsEnabled && profile.intents?.book?.enabled ? `<script>(function(){document.querySelectorAll('a[href="#booking"]').forEach(function(link){link.addEventListener('click',function(){var booking=document.getElementById('booking');if(!booking)return;var wrapper=booking.closest('.site-offer-booking');if(wrapper)wrapper.hidden=false;var offerId=${jsonForScript(profile.extensions?.["me3.app/site"]?.primaryAction?.kind === "offer" ? profile.extensions["me3.app/site"]?.primaryAction?.id || "" : "")};if(offerId){var card=Array.prototype.find.call(booking.querySelectorAll('.booking-card'),function(item){return item.dataset.offerId===offerId});if(card)card.click();var select=booking.querySelector('[data-booking-offer-select]');if(select){select.value=offerId;select.dispatchEvent(new Event('change',{bubbles:true}));}}})})})();</script>` : ""}`,
    footer: generateFooter(profile, capabilities.footerCustomization),
  });
}

type OfferKind = "one_to_one" | "class" | "retreat";
type OfferEntry = { offer: BookingOffer & Partial<BookingClass> & Partial<BookingRetreat>; kind: OfferKind; index: number };

function bookingOfferEntries(book: NonNullable<Me3SiteProfile["intents"]>["book"]): OfferEntry[] {
  return normalizeBookingTypes(book).flatMap((type) => {
    const kind: OfferKind = type.type === "class" || type.type === "retreat" ? type.type : "one_to_one";
    const list = kind === "class" ? type.classes || [] : kind === "retreat" ? type.retreats || [] : type.offers || [];
    return list.map((offer, index) => ({ offer, kind, index }));
  });
}

function defaultOfferButtonLabel(kind: OfferKind): string {
  if (kind === "class") return "Book a place";
  if (kind === "retreat") return "Reserve a place";
  return "Book a session";
}

/** Where a paid offer nobody can pay for yet sends visitors instead of booking, or "" when it can be booked. */
function offerEnquireHref(offer: { enquireUrl?: string; pricing?: { enabled?: boolean } }): string {
  return offer.pricing?.enabled === true ? safeEnquireHref(offer.enquireUrl) : "";
}

/** The site's own label for the offer, or Enquire when it can't be booked yet. */
function offerActionLabel(entry: OfferEntry): string {
  return offerEnquireHref(entry.offer) ? "Enquire" : entry.offer.buttonLabel || defaultOfferButtonLabel(entry.kind);
}

/** Static cards for offers that show Enquire, beside (not inside) the booking widget. */
function renderEnquireCards(entries: Array<{ offer: BookingOffer; meta: string }>): string {
  if (!entries.length) return "";
  return `<div class="booking-enquire-list">${entries.map(({ offer, meta }) => `<div class="booking-card booking-card--enquire"><strong>${escapeHtml(offer.title || "Session")}</strong>${renderBookingOfferDescription(offer.description)}${meta ? `<span>${escapeHtml(meta)}</span>` : ""}<a class="booking-submit booking-enquire" href="${escapeHtml(offerEnquireHref(offer))}" rel="nofollow" aria-label="${escapeHtml(`Enquire about ${offer.title || "this offer"}`)}">Enquire</a></div>`).join("")}</div>`;
}

const WEEKDAY_LABELS: Record<string, string> = { monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday", friday: "Friday", saturday: "Saturday", sunday: "Sunday" };

function formatOfferDate(date: string, withYear = false): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(parsed);
}

/** When an offer happens, in the words a visitor scans for: "60 min", "Thursdays 19:00", "13–15 Mar". */
function offerWhen(entry: OfferEntry, fallbackDuration?: number): string {
  const { offer, kind } = entry;
  if (kind === "class") {
    const day = WEEKDAY_LABELS[offer.recurrence?.weekday || ""] || "";
    const time = offer.recurrence?.startTime || "";
    if (!day) return `${offer.duration || 60} min`;
    return `${offer.recurrence?.frequency === "biweekly" ? `Every other ${day}` : `${day}s`}${time ? ` ${time}` : ""}`;
  }
  if (kind === "retreat") {
    const start = offer.startDate || "";
    const end = offer.endDate || start;
    if (!formatOfferDate(start)) return `${offer.durationDays || 1} ${offer.durationDays === 1 || !offer.durationDays ? "day" : "days"}`;
    if (start === end) return `${formatOfferDate(start)}${offer.startTime ? `, ${offer.startTime}${offer.endTime ? `–${offer.endTime}` : ""}` : ""}`;
    const [startYear, startMonth] = start.split("-");
    const [endYear, endMonth] = end.split("-");
    if (startYear === endYear && startMonth === endMonth) return `${Number(start.slice(8))}–${formatOfferDate(end)}`;
    return `${formatOfferDate(start)} – ${formatOfferDate(end)}`;
  }
  return `${offer.duration || fallbackDuration || 30} min`;
}

function offerPlace(offer: BookingOffer): string {
  if (offer.location?.mode === "in_person") return (offer.location.place || "").trim();
  if (offer.location?.mode === "phone") return "By phone";
  if (offer.location?.mode === "online" || offer.meetingProvider === "soulink" || offer.meetingProvider === "external") return "Online";
  return "";
}

function generateOffers(profile: Me3SiteProfile, inlineBooking: boolean): string {
  const book = profile.intents?.book;
  if (!book?.enabled) return "";
  const entries = bookingOfferEntries(book);
  if (!entries.length) return "";
  // The booking widget leaves Enquire offers out, so a Book button counts only the bookable offers before it.
  const bookableBefore: Record<string, number> = {};
  const cards = entries.map((entry) => {
    const { offer, kind } = entry;
    const enquireHref = offerEnquireHref(offer);
    const index = enquireHref ? -1 : (bookableBefore[kind] = (bookableBefore[kind] ?? -1) + 1);
    const title = offer.title || "Session";
    const label = offerActionLabel(entry);
    const place = offerPlace(offer);
    const places = kind !== "one_to_one" && typeof offer.capacity === "number" ? `${offer.capacity} places` : "";
    const pills = [offerWhen(entry, book.duration), place, formatPricing(offer.pricing), places].filter(Boolean);
    const image = offer.image ? `<img class="site-offer__image" src="${escapeHtml(filePathForHtml(offer.image))}" alt="" loading="lazy" decoding="async">` : "";
    return `<article class="site-offer${image ? " site-offer--image" : ""}">${image}<div class="site-offer__body"><h3>${escapeHtml(title)}</h3><div class="site-offer__pills">${pills.map((pill) => `<span>${escapeHtml(pill)}</span>`).join("")}</div>${offer.description ? `<p>${escapeHtml(plainTextFromMaybeHtml(offer.description))}</p>` : ""}<div class="site-offer__actions">${enquireHref ? `<a class="site-offer__enquire" href="${escapeHtml(enquireHref)}" rel="nofollow" aria-label="${escapeHtml(`${label}: ${title}`)}">${escapeHtml(label)}</a>` : `<button type="button" data-offer-book-type="${kind}" data-offer-book="${index}" aria-label="${escapeHtml(`${label}: ${title}`)}">${escapeHtml(label)}</button>`}${offer.pageSlug ? `<a class="site-offer__more" href="./${escapeHtml(normalizeSitePath(offer.pageSlug))}" aria-label="${escapeHtml(`More about ${title}`)}">More →</a>` : ""}</div></div></article>`;
  }).join("");
  const booking = inlineBooking ? `<div class="site-offer-booking" hidden>${generateBooking(profile)}</div>` : "";
  return `<section class="site-offers"><div class="site-section-heading"><h2>Work with me</h2></div><div class="site-offers__grid">${cards}</div>${booking}<script>(function(){var section=document.currentScript.parentElement;section.querySelectorAll('[data-offer-book]').forEach(function(button){button.addEventListener('click',function(){var booking=section.querySelector('.site-offer-booking');if(booking)booking.hidden=false;var target=booking||document.getElementById('booking');if(!target)return;var type=button.getAttribute('data-offer-book-type')||'one_to_one';var tab=target.querySelector('[data-booking-type-tab="'+type+'"]');if(tab)tab.click();var panel=target.querySelector('[data-booking-type-panel="'+type+'"]')||target;var index=Number(button.getAttribute('data-offer-book'));var card=panel.querySelectorAll('.booking-card')[index];if(card)card.click();var select=panel.querySelector('[data-booking-offer-select]');if(select&&select.options[index]){select.selectedIndex=index;select.dispatchEvent(new Event('change',{bubbles:true}));}target.scrollIntoView({behavior:'smooth',block:'start'});});});})();</script></section>`;
}

/** Paths an offer page can't take: the owner app, the API and the site's own files and sections. */
export const RESERVED_SITE_PAGE_SLUGS: ReadonlySet<string> = new Set([
  "account", "accounts", "agent", "api", "assets", "assistant", "auth", "blog", "bookings", "calendar", "clients",
  "contacts", "create", "dashboard", "email", "files", "home", "index", "journal", "llms", "login", "me", "messages",
  "mission-control", "mobile", "preview", "robots", "settings", "shop", "site", "sitemap", "sites", "social",
  "socials", "tasks", "testimonials", "wheel-of-life",
]);

type OfferPage = { slug: string; entry: OfferEntry };

/**
 * Decides which offers get a generated page. An offer whose `pageSlug` names a visible site page links to that
 * page as before; otherwise, on the Business plan, it gets its own page at that slug. Any other `pageSlug` is
 * dropped so no card links to a page that doesn't exist.
 */
function resolveOfferPages(profile: Me3SiteProfile, capabilities: SiteRenderCapabilities): { profile: Me3SiteProfile; pages: OfferPage[] } {
  const book = profile.intents?.book;
  if (!book) return { profile, pages: [] };
  const contentSlugs = new Set((profile.pages || [])
    .filter((page) => page.visible !== false && page.file && page.slug)
    .map((page) => normalizeSitePath(page.slug || "")));
  const sectionPaths = Object.values(resolveSiteSectionPaths(profile));
  const generate = Boolean(capabilities.offerPagesEnabled && capabilities.bookingsEnabled && book.enabled);
  const taken = new Set<string>();
  const pages: OfferPage[] = [];
  const resolve = <T extends BookingOffer>(offer: T, kind: OfferKind, index: number): T => {
    if (!offer.pageSlug) return offer;
    const slug = normalizeSitePath(offer.pageSlug);
    if (contentSlugs.has(slug)) return offer;
    const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !RESERVED_SITE_PAGE_SLUGS.has(slug) && !sectionPaths.includes(slug) && !taken.has(slug);
    if (!generate || !valid) {
      const { pageSlug: _dropped, ...rest } = offer;
      return rest as T;
    }
    taken.add(slug);
    const resolved = { ...offer, pageSlug: slug };
    pages.push({ slug, entry: { offer: resolved, kind, index } });
    return resolved;
  };
  const resolveList = <T extends BookingOffer>(list: T[] | undefined, kind: OfferKind) =>
    Array.isArray(list) ? list.map((offer, index) => resolve(offer, kind, index)) : list;
  const explicitTypes = Array.isArray(book.bookingTypes) && book.bookingTypes.length > 0;
  // The booking types are the source the widget reads. The top-level copies only keep a link the types kept.
  const bookingTypes = explicitTypes
    ? book.bookingTypes!.map((type) => {
        if (!type || typeof type !== "object") return type;
        if (type.type === "class") return { ...type, classes: resolveList(type.classes, "class") };
        if (type.type === "retreat") return { ...type, retreats: resolveList(type.retreats, "retreat") };
        return { ...type, offers: resolveList(type.offers, "one_to_one") };
      })
    : book.bookingTypes;
  const linked = new Map(pages.map((page) => [page.entry.offer.id, page.slug]));
  const mirror = <T extends BookingOffer>(list: T[] | undefined) => Array.isArray(list)
    ? list.map((offer) => {
        if (!offer.pageSlug) return offer;
        const slug = normalizeSitePath(offer.pageSlug);
        if (contentSlugs.has(slug) || linked.get(offer.id) === slug) return { ...offer, pageSlug: slug };
        const { pageSlug: _dropped, ...rest } = offer;
        return rest as T;
      })
    : list;
  const resolvedBook = explicitTypes
    ? { ...book, bookingTypes, offers: mirror(book.offers), classes: mirror(book.classes), retreats: mirror(book.retreats) }
    : { ...book, offers: resolveList(book.offers, "one_to_one"), classes: resolveList(book.classes, "class"), retreats: resolveList(book.retreats, "retreat") };
  return { profile: { ...profile, intents: { ...profile.intents, book: resolvedBook } }, pages };
}

/** A page for one offer: what it is, when, where and the price, then the booking form for just that offer. */
function generateOfferPageHtml(profile: Me3SiteProfile, entry: OfferEntry, capabilities: SiteRenderCapabilities): string {
  const { offer, kind } = entry;
  const book = profile.intents?.book;
  const title = offer.title || "Session";
  const label = offerActionLabel(entry);
  const enquireHref = offerEnquireHref(offer);
  const place = offerPlace(offer);
  const places = kind !== "one_to_one" && typeof offer.capacity === "number" ? `${offer.capacity} places` : "";
  const pills = [offerWhen(entry, book?.duration), place, formatPricing(offer.pricing), places].filter(Boolean);
  const type = normalizeBookingTypes(book).find((item) => (item.type || "one_to_one") === kind);
  const singleType = type && (kind === "class" ? { ...type, classes: [offer] } : kind === "retreat" ? { ...type, retreats: [offer] } : { ...type, offers: [offer] });
  const booking = singleType && book
    ? generateBooking({ ...profile, intents: { ...profile.intents, book: { ...book, title: label, description: "", bookingTypes: [singleType] as NonNullable<typeof book.bookingTypes> } } })
    : "";
  const modern = Boolean(profile.extensions?.["me3.app/site"]);
  const description = plainTextFromMaybeHtml(offer.description || "");
  return pageShell(profile, {
    title: `${title} | ${profile.name || "ME3"}`,
    description: description.slice(0, 160) || `${title} with ${profile.name || "me"}`,
    activeSlug: entry.offer.pageSlug || "",
    basePath: "./",
    body: `${modern ? "" : `<header class="page-header"><a class="back-link" href="./">${profile.avatar ? `<img src="${escapeHtml(filePathForHtml(profile.avatar, "./"))}" alt="" class="avatar-small">` : ""}<span>${escapeHtml(profile.name || "Home")}</span></a>${generateNav(profile, "", "./", "header")}</header>`}
      <main class="content offer-page">${offer.image ? `<img class="offer-page__image" src="${escapeHtml(filePathForHtml(offer.image, "./"))}" alt="" decoding="async">` : ""}<h1>${escapeHtml(title)}</h1>${pills.length ? `<div class="offer-page__pills">${pills.map((pill) => `<span>${escapeHtml(pill)}</span>`).join("")}</div>` : ""}${offer.description ? `<div class="offer-page__description">${renderRichText(offer.description)}</div>` : ""}${enquireHref ? `<p><a class="offer-page__cta" href="${escapeHtml(enquireHref)}" rel="nofollow">${escapeHtml(label)}</a></p>` : booking ? `<p><a class="offer-page__cta" href="#booking">${escapeHtml(label)}</a></p>${booking}` : ""}</main>`,
    footer: generateFooter(profile, capabilities.footerCustomization),
    vibe: getVibe(profile),
  });
}

function offerPageCss(): string {
  return `.offer-page__image{display:block;width:100%;max-width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:var(--radius,12px);margin:0 0 20px}
.offer-page h1{margin-top:0}
.offer-page__pills{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px}
.offer-page__pills span{padding:4px 11px;border-radius:999px;background:var(--raised,rgba(127,127,127,.14));font-family:var(--font,inherit);font-size:.85rem;font-weight:500}
.offer-page a.offer-page__cta{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:var(--button-radius,999px);background:var(--accent,#222);color:var(--accent-text,#fff);font-weight:700;text-decoration:none}
.offer-page a.offer-page__cta:focus-visible{outline:3px solid var(--accent,#222);outline-offset:2px}
.offer-page .booking{margin-top:32px}`;
}

function postThumbnailHtml(post: Me3Post, markdown: string, basePath: string, className = "blog-item-thumbnail"): string {
  const image = post.media?.thumbnail || markdownToHtml(markdown).match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1];
  const imagePath = image ? decodeHtmlEntities(image).trim() : "";
  if (!imagePath || /^(?:javascript|data|vbscript):/i.test(imagePath)) return "";
  return `<img class="${className}" src="${escapeHtml(filePathForHtml(contentAssetPathForHtml(imagePath), basePath))}" alt="" loading="lazy" decoding="async">`;
}

/** The first three products on the home page, one row like Latest writing, linking to the full shop. */
function generateHomeShop(profile: Me3SiteProfile, capabilities: SiteRenderCapabilities): string {
  const products = (profile.products || []).filter((product) => product.slug && !product.draft);
  if (!products.length) return "";
  const path = resolveSiteSectionPaths(profile).shop;
  const cards = products.slice(0, 3).map((product) => {
    const slug = normalizeSitePath(product.slug || "");
    return renderShopCard(product, { slug, title: product.title || titleFromSlug(slug), excerpt: product.excerpt || "", basePath: "./", href: `./${path}/${slug}` });
  }).join("");
  const counted = capabilities.productCheckoutEnabled && products.some((product) => product.stock !== undefined || (product.options || []).some((option) => option.stock !== undefined));
  return `<section class="site-shop"><div class="site-section-heading"><h2>${escapeHtml(profile.shopTitle || "Shop")}</h2><a href="./${escapeHtml(path)}/">All products →</a></div><div class="shop-items site-shop__grid">${cards}</div>${counted ? renderShopAvailabilityScript(profile.handle || "") : ""}</section>`;
}

function generateLatestWriting(profile: Me3SiteProfile, fileMap: Map<string, string>): string {
  const posts = (profile.posts || []).filter((post) => !post.draft && post.slug)
    .sort((a, b) => timestampForSort(b.publishedAt) - timestampForSort(a.publishedAt)).slice(0, 3);
  if (!posts.length) return "";
  const path = resolveSiteSectionPaths(profile).blog;
  const rows = posts.map((post) => {
    const markdown = post.file ? fileMap.get(normalizeSitePath(post.file)) || "" : "";
    const thumbnail = postThumbnailHtml(post, markdown, "./", "site-writing-row__image");
    const date = formatPostDate(post.publishedAt);
    return `<a class="site-writing-row" href="./${escapeHtml(path)}/${escapeHtml(normalizeSitePath(post.slug || ""))}">${thumbnail}<span class="site-writing-row__body"><strong>${escapeHtml(post.title || titleFromSlug(post.slug || ""))}</strong>${date ? `<time>${escapeHtml(date)}</time>` : ""}</span></a>`;
  }).join("");
  return `<section class="site-writing"><div class="site-section-heading"><h2>Latest writing</h2><a href="./${escapeHtml(path)}/">All posts →</a></div><div class="site-writing__rows">${rows}</div></section>`;
}

/** The Cover hero is full-bleed and at least 560px tall; a 16:10 photo fills it at max(100vw, 960px). */
export const COVER_BANNER_SIZES = "max(100vw, 960px)";

function modernSiteLayout(profile: Me3SiteProfile): "card" | "split" | "cover" | "minimal" {
  const value = profile.extensions?.["me3.app/site"]?.layout || profile.links?.[SITE_LAYOUT_LINK_KEY];
  if (value === "portrait" || value === "split") return "split";
  if (value === "cover" || value === "minimal") return value;
  return "card";
}

function generateContentPageHtml(
  profile: Me3SiteProfile,
  title: string,
  markdown: string,
  activeSlug: string,
  basePath: string,
  capabilities: SiteRenderCapabilities,
  product?: Me3Product,
): string {
  const htmlContent = expandReusableContentBlocks(
    profile,
    markdownToHtml(markdown, basePath),
    basePath,
    capabilities,
  );
  const endAction = profile.extensions?.["me3.app/site"] ? siteActionLink(profile, "site-end-action__button", basePath) : "";
  const purchase = product ? { ...product, username: profile.handle || "", payeeName: profile.name, slug: product.slug || "", enabled: capabilities.productCheckoutEnabled } : null;
  const gallery = product ? renderProductGallery(product, title, basePath) : "";
  // A product page sets its photo beside a buy panel; the description follows the purchase box.
  const main = purchase
    ? `<main class="content content--product"><div class="product${gallery ? "" : " product--no-media"}">${gallery ? `<div class="product__media">${gallery}</div>` : ""}<div class="product__panel"><h1>${escapeHtml(title)}</h1>${renderProductCheckout(purchase)}${htmlContent.trim() ? `<div class="product__description">${htmlContent}</div>` : ""}</div></div></main>`
    : `<main class="content"><h1>${escapeHtml(title)}</h1>${htmlContent}${endAction ? `<aside class="site-end-action"><h2>Work with me</h2>${endAction}</aside>` : ""}</main>`;
  return pageShell(profile, {
    title: `${title} | ${profile.name || "ME3"}`,
    description: contentToPlainText(markdown).slice(0, 160),
    activeSlug,
    basePath,
    body: `${profile.extensions?.["me3.app/site"] ? "" : `<header class="page-header"><a class="back-link" href="${basePath}">${profile.avatar ? `<img src="${escapeHtml(filePathForHtml(profile.avatar, basePath))}" alt="" class="avatar-small">` : ""}<span>${escapeHtml(profile.name || "Home")}</span></a>${generateNav(profile, activeSlug, basePath, "header")}</header>`}
      ${main}`,
    dock: purchase ? renderProductDock(purchase) : "",
    footer: generateFooter(profile, capabilities.footerCustomization),
    vibe: getVibe(profile),
    afterContainer: htmlContent.includes("<img") ? buildContentLightbox() : "",
  });
}

function generateCollectionIndex(
  profile: Me3SiteProfile,
  title: string,
  items: Array<Me3Post | Me3Product>,
  activeSlug: string,
  capabilities: SiteRenderCapabilities,
  fileMap: Map<string, string>,
): string {
  const cards = items
    .map((item) => generateCollectionCard(item, activeSlug, fileMap))
    .join("");
  const listClass = activeSlug === "shop" ? "shop-items" : "blog-items";
  const endAction = profile.extensions?.["me3.app/site"] ? siteActionLink(profile, "site-end-action__button", "../") : "";
  return pageShell(profile, {
    title: `${title} | ${profile.name || "ME3"}`,
    description: `${title} by ${profile.name || "ME3"}`,
    activeSlug,
    basePath: "../",
    body: `${profile.extensions?.["me3.app/site"] ? "" : `<header class="page-header"><a class="back-link" href="../">${profile.avatar ? `<img src="${escapeHtml(filePathForHtml(profile.avatar, "../"))}" alt="" class="avatar-small">` : ""}<span>${escapeHtml(profile.name || "Home")}</span></a>${generateNav(profile, activeSlug, "../", "header")}</header>`}
      <main class="content${activeSlug === "shop" ? " content--shop" : ""}"><h1>${escapeHtml(title)}</h1><div class="${listClass}">${cards}</div>${activeSlug === "shop" && capabilities.productCheckoutEnabled && items.some((item) => (item as Me3Product).stock !== undefined || ((item as Me3Product).options || []).some((option) => option.stock !== undefined)) ? renderShopAvailabilityScript(profile.handle || "") : ""}${endAction ? `<aside class="site-end-action"><h2>Work with me</h2>${endAction}</aside>` : ""}</main>`,
    footer: generateFooter(profile, capabilities.footerCustomization),
    vibe: getVibe(profile),
  });
}

function generateCollectionCard(
  item: Me3Post | Me3Product,
  activeSlug: string,
  fileMap: Map<string, string>,
): string {
  const slug = normalizeSitePath(item.slug || "");
  const title = escapeHtml(item.title || titleFromSlug(slug));
  const markdown = item.file ? fileMap.get(normalizeSitePath(item.file)) || "" : "";
  if (activeSlug === "shop") {
    const product = item as Me3Product;
    const excerpt = getCollectionExcerpt(product.excerpt, markdown, 140);
    return renderShopCard(product, { slug, title: item.title || titleFromSlug(slug), excerpt, basePath: "../" });
  }

  const post = item as Me3Post;
  const date = formatPostDate(post.publishedAt);
  const excerpt = getCollectionExcerpt(post.excerpt, markdown, 160);
  const type = post.type === "video" ? ` <span class="post-type">Video</span>` : "";
  const thumbnail = postThumbnailHtml(post, markdown, "../");
  return `<a class="blog-item${thumbnail ? " blog-item--with-image" : ""}" href="./${escapeHtml(slug)}">${thumbnail}<div class="blog-item-body"><div class="blog-item-title">${title}${type}</div>${date ? `<div class="blog-item-date">${escapeHtml(date)}</div>` : ""}${excerpt ? `<div class="blog-item-excerpt">${escapeHtml(excerpt)}</div>` : ""}</div></a>`;
}

function pageShell(
  profile: Me3SiteProfile,
  options: {
    title: string;
    description: string;
    activeSlug: string;
    basePath: string;
    body: string;
    footer: string;
    vibe: string;
    afterContainer?: string;
    navigationEnabled?: boolean;
    /** The phone action bar's own button for this page, such as a product's Buy button. Empty keeps the site's action. */
    dock?: string;
  },
): string {
  const siteSettings = profile.extensions?.["me3.app/site"];
  const modern = Boolean(siteSettings);
  const themeId = normalizeSiteTheme(siteSettings?.theme || options.vibe);
  const fontUrl = modern ? siteThemes[themeId].fontUrl : VIBE_FONT_URLS[options.vibe];
  const fontLinks = fontUrl
    ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${escapeHtml(fontUrl)}">`
    : "";
  const faviconSource = profile.logo || profile.avatar;
  const faviconPath = faviconSource
    ? filePathForHtml(faviconSource, options.basePath)
    : "";
  const faviconLinks = faviconPath
    ? `<link rel="icon" href="${escapeHtml(faviconPath)}">\n  <link rel="apple-touch-icon" href="${escapeHtml(faviconPath)}">`
    : "";
  const headLinks = [faviconLinks, fontLinks].filter(Boolean).join("\n  ");
  const navigationStyle = getSiteNavigationStyle(profile);
  const navigationEnabled = options.navigationEnabled !== false;
  const navigationScript = navigationEnabled && hasSiteNavigation(profile)
    ? buildNavigationDialogScript()
    : "";
  const topbar = modern ? (navigationEnabled
    ? generateSiteTopbar(profile, options.activeSlug, options.basePath)
    : siteSettings?.visitorThemeToggle !== false
      ? `<div class="starter-theme-control">${themeToggleMarkup(false)}</div>` : "") : "";
  // Phones get a sticky bar only for a product's Buy action; the site's own action stays in the page.
  const actionDock = modern ? options.dock || "" : "";
  const footer = modern ? generateModernFooter(profile, options.basePath, options.footer, navigationEnabled) : options.footer;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>
  <meta name="description" content="${escapeHtml(options.description)}">
  ${headLinks}
  ${modern ? siteThemeHeadScript(profile) : ""}
  <style>${siteCss(modern ? "__modern" : options.vibe, profile.links?._accent)}${!modern && options.vibe === "paper" ? paperSiteCss() : ""}${siteCssOverrides(modern ? "__modern" : options.vibe)}${contentImageCss()}${contentAudioCss()}${profilePolishCss(modern)}${navigationGroupCss()}${bookingControlsCss()}${offerPageCss()}${productCheckoutCss}${productShopCss}.main.no-banner .profile-header{margin-top:0}${modern ? modernSiteCss(themeId, siteSettings?.colorMode || "auto", siteSettings?.accent) : ""}${bookingConfirmationCss}</style>
</head>
<body data-vibe="${escapeHtml(modern ? themeId : options.vibe)}" data-navigation-style="${navigationStyle}" data-layout="${modern ? modernSiteLayout(profile) : normalizeSiteLayout(profile.links?.[SITE_LAYOUT_LINK_KEY])}" data-page="${options.activeSlug ? "inner" : "home"}">
  <div class="container">
    ${topbar}
    ${options.body}
    ${footer}
  </div>
  ${actionDock ? `<div class="site-action-dock">${actionDock}</div>` : ""}
  ${options.afterContainer || ""}
  ${navigationScript}
  ${modern ? `<script>(function(){function update(){document.body.classList.toggle("is-scrolled",window.scrollY>24)}addEventListener("scroll",update,{passive:true});update()})();</script>` : ""}
  ${modern && siteSettings?.visitorThemeToggle !== false ? siteThemeToggleScript(profile) : ""}
</body>
</html>`;
}

/** "Sam Rivera" is "SR": the first letter or digit of each of the first two words that have one. */
function siteInitials(name: string): string {
  return name.split(/\s+/).map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] || "").filter(Boolean).slice(0, 2).join("").toUpperCase();
}

function generateSiteTopbar(profile: Me3SiteProfile, activeSlug: string, basePath: string): string {
  const name = profile.name || profile.handle || "ME3 site";
  // One identity mark: the photo already sits in the page, and a logo often carries the name.
  const identity = profile.logo ? `<img class="site-topbar__logo" src="${escapeHtml(filePathForHtml(profile.logo, basePath))}" alt="${escapeHtml(name)}">` : `<span>${escapeHtml(name)}</span>`;
  return `<header class="site-topbar"><div class="site-topbar__inner"><a class="site-topbar__identity" href="${basePath}">${identity}</a>${generateNav(profile, activeSlug, basePath, "header")}${profile.extensions?.["me3.app/site"]?.visitorThemeToggle !== false ? themeToggleMarkup(false) : ""}${siteActionLink(profile, "site-topbar__action", basePath)}</div></header>`;
}

function themeToggleMarkup(menu: boolean): string {
  const sun = '<svg class="site-theme-icon site-theme-icon--sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
  const moon = '<svg class="site-theme-icon site-theme-icon--moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20.5 14.4A9 9 0 0 1 9.6 3.5 9 9 0 1 0 20.5 14.4Z"/></svg>';
  return `<button type="button" class="site-theme-toggle${menu ? " site-theme-toggle--menu" : ""}" data-site-theme-toggle aria-label="Switch to dark mode"><span class="site-theme-icons">${sun}${moon}</span>${menu ? '<span class="site-theme-toggle__label">Dark mode</span>' : ""}</button>`;
}

function siteThemeStorageKey(profile: Me3SiteProfile): string {
  return `me3:site-theme:${profile.handle || profile.name || "site"}`;
}

function siteThemeHeadScript(profile: Me3SiteProfile): string {
  const settings = profile.extensions?.["me3.app/site"];
  const mode = settings?.colorMode || "auto";
  return `<script>(function(){var key=${jsonForScript(siteThemeStorageKey(profile))};var saved=null;${settings?.visitorThemeToggle === false ? "" : "try{saved=localStorage.getItem(key)}catch(e){}"}var mode=saved==='light'||saved==='dark'?saved:${jsonForScript(mode)};document.documentElement.dataset.colorMode=mode==='auto'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):mode})();</script>`;
}

function siteThemeToggleScript(profile: Me3SiteProfile): string {
  return `<script>(function(){var key=${jsonForScript(siteThemeStorageKey(profile))};var buttons=document.querySelectorAll('[data-site-theme-toggle]');function update(){var dark=document.documentElement.dataset.colorMode==='dark';buttons.forEach(function(button){button.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');var label=button.querySelector('.site-theme-toggle__label');if(label)label.textContent=dark?'Light mode':'Dark mode'});}buttons.forEach(function(button){button.addEventListener('click',function(){var next=document.documentElement.dataset.colorMode==='dark'?'light':'dark';document.documentElement.dataset.colorMode=next;try{localStorage.setItem(key,next)}catch(e){}update()})});update()})();</script>`;
}

function generateModernFooter(profile: Me3SiteProfile, basePath: string, legacyFooter: string, navigationEnabled = true): string {
  if (!legacyFooter) return "";
  if (!navigationEnabled) return `<footer class="site-footer"><p>Powered by <a href="https://me3.app">ME3</a></p></footer>`;
  const pages = (profile.pages || []).filter((page) => page.visible !== false && !page.draft && page.slug)
    .map((page) => `<a href="${basePath}${escapeHtml(normalizeSitePath(page.slug || ""))}">${escapeHtml(page.title || titleFromSlug(page.slug || ""))}</a>`);
  const blog = (profile.posts || []).some((post) => !post.draft)
    ? `<a href="${basePath}${escapeHtml(resolveSiteSectionPaths(profile).blog)}/">${escapeHtml(profile.blogTitle || "Blog")}</a>` : "";
  const shop = profile.products?.length
    ? `<a href="${basePath}${escapeHtml(resolveSiteSectionPaths(profile).shop)}/">${escapeHtml(profile.shopTitle || "Shop")}</a>` : "";
  const copyright = `© ${new Date().getUTCFullYear()} ${escapeHtml(profile.name || "ME3")} · Powered by <a href="https://me3.app">ME3</a>`;
  return `<footer class="site-footer"><div class="site-footer__top"><nav aria-label="Footer navigation"><a href="${basePath}">Home</a>${pages.join("")}${blog}${shop}</nav>${generateLinks(profile)}</div><p>${copyright}</p></footer>`;
}

type NavigationPlacement = "home" | "header";

function getSiteNavigationStyle(profile: Me3SiteProfile): SiteNavigationStyle {
  if (profile.extensions?.["me3.app/site"]) return normalizeSiteNavigationStyle(profile.extensions["me3.app/site"].navigationStyle);
  const groups = new Set<string>();
  let count = 1; // Home is a top-level item too.
  for (const page of profile.pages || []) {
    if (page.visible === false || page.draft || !page.slug) continue;
    const group = page.navigationGroup?.trim().toLocaleLowerCase();
    if (group && groups.has(group)) continue;
    if (group) groups.add(group);
    count++;
  }
  if ((profile.posts || []).some((post) => !post.draft)) count++;
  if (profile.products?.length) count++;
  return count <= 4 ? "standard" : "compact";
}

function hasSiteNavigation(profile: Me3SiteProfile): boolean {
  return (
    Boolean(profile.extensions?.["me3.app/site"]) ||
    (profile.pages || []).some(
      (page) => page.visible !== false && !page.draft && Boolean(page.slug),
    ) ||
    (profile.posts || []).some((post) => !post.draft) ||
    (profile.products || []).length > 0
  );
}

function navigationChevronMarkup(): string {
  return `<span class="nav-group-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" focusable="false"><path d="m5 7.5 5 5 5-5"/></svg></span>`;
}

function generateNav(
  profile: Me3SiteProfile,
  activeSlug: string,
  basePath: string,
  placement: NavigationPlacement,
): string {
  const sectionPaths = resolveSiteSectionPaths(profile);
  const pages = (profile.pages || []).filter((page) => page.visible !== false && !page.draft && page.slug);
  const hasPosts = (profile.posts || []).some((post) => !post.draft);
  const hasProducts = (profile.products || []).length > 0;
  if (pages.length === 0 && !hasPosts && !hasProducts && !profile.extensions?.["me3.app/site"]) return "";

  const style = getSiteNavigationStyle(profile);
  const linkOptions = {
    profile,
    pages,
    activeSlug,
    basePath,
    sectionPaths,
    hasPosts,
    hasProducts,
  };
  const drawerLinks = generateNavLinks({ ...linkOptions, drawer: true });
  const inlineNavigation = style === "standard"
    ? `<nav class="nav nav-inline" aria-label="Primary navigation">${generateNavLinks({ ...linkOptions, drawer: false })}</nav>`
    : "";
  const menuIcon = `<svg class="site-menu-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`;
  const closeIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>`;

  return `<div class="site-navigation site-navigation-${placement} site-navigation-${style}">${inlineNavigation}<button class="site-menu-trigger" type="button" data-site-menu-open aria-label="Open menu" aria-haspopup="dialog" aria-controls="site-navigation-dialog" aria-expanded="false">${menuIcon}</button><dialog id="site-navigation-dialog" class="site-menu-dialog" data-site-menu-dialog aria-labelledby="site-navigation-title"><div class="site-menu-panel"><header class="site-menu-header"><span id="site-navigation-title" class="site-menu-title">Menu</span><button class="site-menu-close" type="button" data-site-menu-close aria-label="Close menu">${closeIcon}</button></header><nav class="site-menu-nav" aria-label="Primary navigation">${drawerLinks}</nav>${profile.extensions?.["me3.app/site"]?.visitorThemeToggle !== false && profile.extensions?.["me3.app/site"] ? themeToggleMarkup(true) : ""}${profile.extensions?.["me3.app/site"] ? siteActionLink(profile, "site-menu-action", basePath) : ""}</div></dialog></div>`;
}

function generateNavLinks(options: {
  profile: Me3SiteProfile;
  pages: Me3Page[];
  activeSlug: string;
  basePath: string;
  sectionPaths: SiteSectionPaths;
  hasPosts: boolean;
  hasProducts: boolean;
  drawer: boolean;
}): string {
  const {
    profile,
    pages,
    activeSlug,
    basePath,
    sectionPaths,
    hasPosts,
    hasProducts,
    drawer,
  } = options;

  const pageLinks: string[] = [];
  const renderedGroups = new Set<string>();
  for (const page of pages) {
    const groupLabel = page.navigationGroup?.trim();
    if (!groupLabel) {
      pageLinks.push(generateNavPageLink(page, activeSlug, basePath));
      continue;
    }

    const groupKey = groupLabel.toLocaleLowerCase();
    if (renderedGroups.has(groupKey)) continue;
    renderedGroups.add(groupKey);

    const children = pages.filter(
      (candidate) =>
        candidate.navigationGroup?.trim().toLocaleLowerCase() === groupKey,
    );
    const groupActive = children.some((child) => child.slug === activeSlug);
    pageLinks.push(
      `<details class="nav-group${groupActive ? " active" : ""}"${drawer && groupActive ? " open" : ""}><summary class="nav-link nav-group-toggle${groupActive ? " active" : ""}">${escapeHtml(groupLabel)}${navigationChevronMarkup()}</summary><div class="nav-submenu">${children.map((child) => generateNavPageLink(child, activeSlug, basePath)).join("")}</div></details>`,
    );
  }

  const links = [
    `<a href="${basePath}" class="nav-link${activeSlug ? "" : " active"}">Home</a>`,
    ...pageLinks,
    hasPosts ? `<a href="${basePath}${escapeHtml(sectionPaths.blog)}/" class="nav-link${activeSlug === "blog" ? " active" : ""}">${escapeHtml(profile.blogTitle || "Blog")}</a>` : "",
    hasProducts ? `<a href="${basePath}${escapeHtml(sectionPaths.shop)}/" class="nav-link${activeSlug === "shop" ? " active" : ""}">${escapeHtml(profile.shopTitle || "Shop")}</a>` : "",
  ].join("");

  return links;
}

function buildNavigationDialogScript(): string {
  return `<script>
    (function() {
      var trigger = document.querySelector("[data-site-menu-open]");
      var dialog = document.querySelector("[data-site-menu-dialog]");
      var closeButton = dialog && dialog.querySelector("[data-site-menu-close]");
      if (!trigger || !dialog || !closeButton || typeof dialog.showModal !== "function") return;

      var navigation = trigger.closest(".site-navigation");
      var inline = navigation.querySelector(".nav-inline");
      var mobile = window.matchMedia("(max-width:700px)");
      function updateNavigation() {
        if (!inline) return;
        // Measure the real labels in the available row, including loaded theme fonts.
        navigation.classList.remove("site-navigation-overflow");
        var collapsed = mobile.matches || inline.scrollWidth > navigation.clientWidth;
        navigation.classList.toggle("site-navigation-overflow", collapsed);
        inline.inert = collapsed;
        if (!collapsed && dialog.open) dialog.close();
      }
      if (inline) {
        updateNavigation();
        window.addEventListener("resize", updateNavigation);
        if (typeof ResizeObserver === "function") {
          new ResizeObserver(updateNavigation).observe(navigation.parentElement);
        }
        if (document.fonts) document.fonts.ready.then(updateNavigation);
      }

      function openMenu() {
        if (dialog.open) return;
        dialog.showModal();
        trigger.setAttribute("aria-expanded", "true");
        document.documentElement.classList.add("site-menu-open");
        closeButton.focus();
      }

      function closeMenu() {
        if (dialog.open) dialog.close();
      }

      trigger.addEventListener("click", openMenu);
      closeButton.addEventListener("click", closeMenu);
      dialog.addEventListener("click", function(event) {
        if (event.target === dialog) closeMenu();
      });
      dialog.addEventListener("close", function() {
        trigger.setAttribute("aria-expanded", "false");
        document.documentElement.classList.remove("site-menu-open");
        if (inline && !inline.inert) {
          inline.querySelector("a, summary").focus();
        } else {
          trigger.focus();
        }
      });
    })();
  </script>`;
}

function generateNavPageLink(
  page: Me3Page,
  activeSlug: string,
  basePath: string,
): string {
  const slug = page.slug || "";
  return `<a href="${basePath}${escapeHtml(normalizeSitePath(slug))}" class="nav-link${slug === activeSlug ? " active" : ""}">${escapeHtml(page.title || titleFromSlug(slug))}</a>`;
}

function expandReusableContentBlocks(
  profile: Me3SiteProfile,
  html: string,
  basePath: string,
  capabilities: SiteRenderCapabilities,
): string {
  const withSiteBlocks = html.replace(
    /<div\b([^>]*\bdata-me3-site-block=(?:"[^"]*"|'[^']*')[^>]*)>[^<]*<\/div>/gi,
    (_match, attributes: string) => {
      const blockType = htmlAttribute(attributes, "data-me3-site-block");
      if (blockType === "newsletter") {
        return capabilities.newsletterSignup
          ? generateNewsletter(profile, { embedded: true, basePath })
          : "";
      }
      if (blockType === "testimonials") {
        return generateTestimonials(profile, basePath);
      }
      if (blockType === "booking") {
        return capabilities.bookingsEnabled ? generateBooking(profile) : "";
      }
      return "";
    },
  );

  return withSiteBlocks.replace(
    /<div\b([^>]*\bdata-me3-cta-button=(?:"[^"]*"|'[^']*')[^>]*)>[^<]*<\/div>/gi,
    (_match, attributes: string) => generateEmbeddedCtaButton(attributes),
  );
}

function htmlAttribute(attributes: string, name: string): string {
  const match = attributes.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"),
  );
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? "");
}

function generateEmbeddedCtaButton(attributes: string): string {
  const text = htmlAttribute(attributes, "data-text").trim();
  const rawUrl = htmlAttribute(attributes, "data-url").trim();
  if (!text || !rawUrl) return "";

  const href = formatHref(rawUrl);
  if (href === "#") return "";
  const rawStyle = htmlAttribute(attributes, "data-style");
  const style =
    rawStyle === "secondary" || rawStyle === "outline"
      ? rawStyle
      : "primary";
  const iconHtml = iconMarkup(htmlAttribute(attributes, "data-icon"));
  const icon = iconHtml ? `<span class="btn-icon">${iconHtml}</span>` : "";
  const external = /^https?:\/\//i.test(href)
    ? ' target="_blank" rel="noopener"'
    : "";
  return `<div class="buttons content-buttons"><a class="cta-button ${style}" href="${escapeHtml(href)}"${external}>${icon}${escapeHtml(text)}</a></div>`;
}

function generateButtons(profile: Me3SiteProfile): string {
  const buttons = profile.buttons || [];
  const gift = profile.intents?.gift;
  if (buttons.length === 0 && !gift?.enabled) return "";

  const giftButton = gift?.enabled
    ? `<a href="#gift" class="cta-button primary"><span class="btn-icon">${iconMarkup("gift")}</span>${escapeHtml(gift.title || "Send a gift")}</a>`
    : "";
  const buttonHtml = buttons
    .filter((button) => button.text && button.url)
    .map((button) => {
      const iconHtml = iconMarkup(button.icon);
      const icon = iconHtml ? `<span class="btn-icon">${iconHtml}</span>` : "";
      const href = formatHref(button.url || "");
      const external = /^https?:\/\//i.test(href)
        ? ' target="_blank" rel="noopener"'
        : "";
      return `<a class="cta-button ${escapeHtml(button.style || "primary")}" href="${escapeHtml(href)}"${external}>${icon}${escapeHtml(button.text || "")}</a>`;
    })
    .join("");

  return `<div class="buttons">${giftButton}${buttonHtml}</div>`;
}

function generateLinks(profile: Me3SiteProfile): string {
  const entries = Object.entries(profile.links || {}).filter(([key, value]) => value && !key.startsWith("_") && !key.endsWith("_label"));
  if (entries.length === 0) return "";

  const items = entries
    .map(([key, value]) => {
      const label = profile.links?.[`${key}_label`] || titleFromSlug(key);
      const icon = platformIconMarkup(key, label);
      return `<a class="link-item" href="${escapeHtml(formatLinkHref(key, value || ""))}" target="_blank" rel="noopener" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><span class="link-icon" aria-hidden="true">${icon}</span><span class="link-label">${escapeHtml(label)}</span></a>`;
    })
    .join("");

  return `<div class="links">${items}</div>`;
}

function platformIconMarkup(name: string, label = ""): string {
  const key = normalizeIconName(name);
  const labelKey = normalizeIconName(label);
  const aliases: Record<string, string> = {
    mail: "email",
    envelope: "email",
    x: "twitter",
    xcom: "twitter",
    twitterx: "twitter",
    website: "link",
    url: "link",
  };
  const icon = ICONS[key] || ICONS[aliases[key]];
  if (icon && aliases[key] !== "link") return icon;
  return ICONS[labelKey] || icon || ICONS.link;
}

function iconMarkup(name?: string): string {
  const key = (name || "").trim();
  if (!key) return "";
  const normalized = normalizeIconName(key);
  const aliases: Record<string, string> = {
    envelope: "email",
    mail: "email",
    cart: "shoppingcart",
    x: "twitter",
    xcom: "twitter",
    twitterx: "twitter",
  };
  const curatedIcon = ICONS[key] || ICONS[normalized] || ICONS[aliases[normalized]];
  if (curatedIcon) return curatedIcon;

  const lucideName = LUCIDE_ICON_NAMES.get(normalized);
  if (lucideName) return renderLucideIcon(icons[lucideName as keyof typeof icons]);

  return escapeHtml(key);
}

function renderLucideIcon(icon: IconNode): string {
  const elements = icon
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => {
          const attributeName = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
          return `${attributeName}="${escapeHtml(String(value))}"`;
        })
        .join(" ");
      return `<${tag}${attributes ? ` ${attributes}` : ""}/>`;
    })
    .join("");

  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${elements}</svg>`;
}

function normalizeIconName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function generateTestimonials(profile: Me3SiteProfile, basePath = "./"): string {
  const testimonials = (profile.testimonials || []).filter((item) => item.name && item.quote);
  if (testimonials.length === 0) return "";
  const cards = testimonials.map((item) => {
    const avatar = item.avatar
      ? `<img class="testimonial-avatar" src="${escapeHtml(filePathForHtml(item.avatar, basePath))}" alt="${escapeHtml(item.name || "")}" loading="lazy" decoding="async">`
      : `<div class="testimonial-avatar placeholder" aria-hidden="true"><span>${escapeHtml(initialsForName(item.name || ""))}</span></div>`;
    const profileLink = item.profileUrl
      ? `<a class="testimonial-link" href="${escapeHtml(formatHref(item.profileUrl))}" target="_blank" rel="noopener">View site</a>`
      : "";
    const handle = item.handle ? `<p class="testimonial-handle">@${escapeHtml(item.handle.replace(/^@/, ""))}</p>` : "";
    return `<article class="testimonial-card"><header class="testimonial-header">${avatar}<div class="testimonial-meta"><p class="testimonial-name">${escapeHtml(item.name || "")}</p>${handle}</div>${profileLink}</header><p class="testimonial-quote">&ldquo;${escapeHtml(item.quote || "")}&rdquo;</p></article>`;
  });

  if (testimonials.length === 1) {
    return `<section class="testimonials-section"><h3 class="section-title">${escapeHtml(profile.testimonialsTitle || "Testimonials")}</h3><div class="testimonials-single">${cards[0]}</div></section>`;
  }

  const slides = cards
    .map((card) => `<div class="testimonials-slide">${card}</div>`)
    .join("");
  const dots = testimonials
    .map((_, index) => `<button type="button" class="carousel-dot${index === 0 ? " active" : ""}" data-testimonial-dot="${index}" aria-label="Show testimonial ${index + 1}"></button>`)
    .join("");

  return `<section class="testimonials-section"><h3 class="section-title">${escapeHtml(profile.testimonialsTitle || "Testimonials")}</h3><div class="testimonials-carousel" data-testimonials-carousel><div class="testimonials-track">${slides}</div></div><div class="carousel-dots">${dots}</div></section><script src="https://unpkg.com/embla-carousel/embla-carousel.umd.js"></script><script>${testimonialCarouselScript()}</script>`;
}

/**
 * Owner-only previews of a draft show where testimonials will go. The published
 * site never renders it: the block appears once a real quote exists.
 */
function testimonialsPlaceholder(): string {
  return `<section class="testimonials-placeholder" aria-label="Testimonials placeholder" style="margin:32px 0;padding:20px;border:1.5px dashed var(--border);border-radius:var(--radius,16px);color:var(--muted)"><h2 style="margin:0 0 6px;font-size:18px;line-height:1.2;color:var(--text)">What clients say</h2><p style="margin:0;font-size:15px;line-height:1.45">Only you see this. It goes live once you add a real quote from a client.</p></section>`;
}

function testimonialCarouselScript(): string {
  return `(function(){
  function init(){
    document.querySelectorAll('[data-testimonials-carousel]').forEach(function(root){
      var track=root.querySelector('.testimonials-track');
      var slides=Array.prototype.slice.call(root.querySelectorAll('.testimonials-slide'));
      var section=root.closest('.testimonials-section');
      var dots=section?Array.prototype.slice.call(section.querySelectorAll('[data-testimonial-dot]')):[];
      var index=0;
      var embla=window.EmblaCarousel?window.EmblaCarousel(root,{loop:true,align:'center',dragFree:false}):null;
      function updateDots(next){
        index=typeof next==='number'?next:(embla?embla.selectedScrollSnap():index);
        dots.forEach(function(dot,i){dot.classList.toggle('active',i===index);});
      }
      if(embla){
        dots.forEach(function(dot,i){dot.addEventListener('click',function(){embla.scrollTo(i);});});
        embla.on('select',updateDots);
        updateDots(embla.selectedScrollSnap());
        return;
      }
      function show(next){
        if(!slides.length||!track)return;
        index=Math.max(0,Math.min(slides.length-1,next));
        track.style.transform='translateX(-'+slides[index].offsetLeft+'px)';
        updateDots(index);
      }
      dots.forEach(function(dot,i){dot.addEventListener('click',function(){show(i);});});
      window.addEventListener('resize',function(){show(index);});
      show(0);
    });
  }
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',init);}else{init();}
})();`;
}

function generateBooking(profile: Me3SiteProfile): string {
  const book = profile.intents?.book;
  if (!book?.enabled) return "";
  const bookingTypes = normalizeBookingTypes(book);
  if (bookingTypes.length === 0) return "";
  const activeType = bookingTypes[0];
  const title = normalizeBookingHeading(book.title || activeType.title);
  const description = renderRichText(activeType.description || book.description || "");
  const tabs =
    bookingTypes.length > 1
      ? `<div class="booking-type-tablist" role="tablist" aria-label="Booking types">${bookingTypes
          .map((type, index) => `<button type="button" class="booking-type-tab${index === 0 ? " active" : ""}" role="tab" aria-selected="${index === 0}" data-booking-type-tab="${escapeHtml(type.type || "one_to_one")}">${escapeHtml(type.label || bookingTypeLabel(type.type))}</button>`)
          .join("")}</div>`
      : "";
  const panels = bookingTypes
    .map(
      (type, index) =>
        `<div class="booking-type-panel" data-booking-type-panel="${escapeHtml(type.type || "one_to_one")}"${index === 0 ? "" : " hidden"}>${generateBookingTypeBody(type, book, profile)}</div>`,
    )
    .join("");
  const tabScript = bookingTypes.length > 1 ? `<script>${bookingTypeTabsScript()}</script>` : "";

  return `<section class="booking" id="booking"><h2>${escapeHtml(title || "Book a session")}</h2>${description ? `<div class="booking-intro">${description}</div>` : ""}${tabs}${panels}${tabScript}<script>${bookingNavigationScript()}</script></section>`;
}

function bookingTypeTabsScript(): string {
  return `(function(){
  var script=document.currentScript;
  var root=script&&script.closest('.booking');
  if(!root)return;
  var tabs=Array.prototype.slice.call(root.querySelectorAll('[data-booking-type-tab]'));
  var panels=Array.prototype.slice.call(root.querySelectorAll('[data-booking-type-panel]'));
  tabs.forEach(function(tab){tab.addEventListener('click',function(){
    var type=tab.getAttribute('data-booking-type-tab');
    tabs.forEach(function(item){var active=item===tab;item.classList.toggle('active',active);item.setAttribute('aria-selected',String(active));});
    panels.forEach(function(panel){panel.hidden=panel.getAttribute('data-booking-type-panel')!==type;});
  });});
})();`;
}

function normalizeBookingHeading(value?: string): string {
  const trimmed = (value || "").trim();
  if (trimmed.toLowerCase() === "book a call") return "Book a session";
  return trimmed;
}

function normalizeBookingTypes(book: NonNullable<Me3SiteProfile["intents"]>["book"]): BookingType[] {
  if (!book) return [];
  const explicitTypes = Array.isArray(book.bookingTypes) ? book.bookingTypes : [];
  const bookingTypes: BookingType[] = [];

  for (const item of explicitTypes) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "one_to_one") {
      bookingTypes.push({
        type: "one_to_one",
        label: item.label || "1:1",
        title: item.title || book.title || "1:1",
        description: item.description || book.description || "",
        offers: Array.isArray(item.offers) ? item.offers : [],
        availability: item.availability || book.availability,
      });
    } else if (item.type === "class") {
      bookingTypes.push({
        type: "class",
        label: item.label || "Classes",
        title: item.title || "Classes",
        description: item.description || "",
        classes: Array.isArray(item.classes) ? item.classes : [],
      });
    } else if (item.type === "retreat") {
      bookingTypes.push({
        type: "retreat",
        label: item.label || "Retreats",
        title: item.title || "Retreats",
        description: item.description || "",
        retreats: Array.isArray(item.retreats) ? item.retreats : [],
      });
    }
  }

  if (bookingTypes.length === 0 && (Array.isArray(book.offers) || book.availability?.windows)) {
    bookingTypes.push({
      type: "one_to_one",
      label: "1:1",
      title: book.title || "1:1",
      description: book.description || "",
      availability: book.availability,
      offers:
        Array.isArray(book.offers) && book.offers.length > 0
          ? book.offers
          : [
              {
                id: "book-session",
                title: book.title || "Book a call",
                description: book.description || "",
                duration: book.duration || 30,
                pricing: book.pricing,
              },
            ],
    });
  }

  if (bookingTypes.length === 0 && Array.isArray(book.classes) && book.classes.length > 0) {
    bookingTypes.push({
      type: "class",
      label: "Classes",
      title: "Classes",
      classes: book.classes,
    });
  }

  if (bookingTypes.length === 0 && Array.isArray(book.retreats) && book.retreats.length > 0) {
    bookingTypes.push({
      type: "retreat",
      label: "Retreats",
      title: "Retreats",
      retreats: book.retreats,
    });
  }

  return bookingTypes;
}

function generateBookingTypeBody(
  type: BookingType,
  book: NonNullable<Me3SiteProfile["intents"]>["book"],
  profile: Me3SiteProfile,
): string {
  if (type.type === "class") {
    const all = Array.isArray(type.classes) ? type.classes : [];
    const classes = all.filter((offer) => !offerEnquireHref(offer));
    const enquire = renderEnquireCards(all.filter((offer) => offerEnquireHref(offer)).map((offer, index) => ({
      offer,
      meta: [offerWhen({ offer, kind: "class", index }), formatPricing(offer.pricing)].filter(Boolean).join(" · "),
    })));
    const cards = classes.map((offer, index) => {
      const recurrence = offer.recurrence;
      const capacity = typeof offer.capacity === "number" ? `${offer.capacity} places` : "No place limit";
      const price = formatPricing(offer.pricing);
      return `<button type="button" class="booking-card${index === 0 ? " active" : ""}" aria-pressed="${index === 0}"><strong>${escapeHtml(offer.title || "Class")}</strong>${renderBookingOfferDescription(offer.description)}<span>${escapeHtml(offerWhen({ offer, kind: "class", index }))} · ${offer.duration || 60} min${price ? ` · ${escapeHtml(price)}` : ""}</span><small>${escapeHtml(capacity)}</small><span class="booking-card-selection" aria-hidden="true">✓ Selected</span></button>`;
    }).join("");
    return generateEventBookingWidget({
      username: profile.handle || "owner",
      payeeName: profile.name,
      bookingType: "class",
      modern: Boolean(profile.extensions?.["me3.app/site"]),
      offers: classes,
      cards,
    }) + enquire;
  }

  if (type.type === "retreat") {
    const all = Array.isArray(type.retreats) ? type.retreats : [];
    const retreats = all.filter((offer) => !offerEnquireHref(offer));
    const enquire = renderEnquireCards(all.filter((offer) => offerEnquireHref(offer)).map((offer, index) => ({
      offer,
      meta: [offerWhen({ offer, kind: "retreat", index }), formatPricing(offer.pricing)].filter(Boolean).join(" · "),
    })));
    const cards = retreats.map((offer, index) => {
      const capacity = typeof offer.capacity === "number" ? `${offer.capacity} places` : "No place limit";
      const price = formatPricing(offer.pricing);
      return `<button type="button" class="booking-card${index === 0 ? " active" : ""}" aria-pressed="${index === 0}"><strong>${escapeHtml(offer.title || "Retreat")}</strong>${renderBookingOfferDescription(offer.description)}<span>${escapeHtml(offerWhen({ offer, kind: "retreat", index }))}${price ? ` · ${escapeHtml(price)}` : ""}</span><small>${escapeHtml(capacity)}</small><span class="booking-card-selection" aria-hidden="true">✓ Selected</span></button>`;
    }).join("");
    return generateEventBookingWidget({
      username: profile.handle || "owner",
      payeeName: profile.name,
      bookingType: "retreat",
      modern: Boolean(profile.extensions?.["me3.app/site"]),
      offers: retreats,
      cards,
    }) + enquire;
  }

  const allOffers: BookingOffer[] =
    Array.isArray(type.offers) && type.offers.length > 0
      ? type.offers
      : [
          {
            title: book?.title || "Book a call",
            description: book?.description || "",
            duration: book?.duration || 30,
            pricing: book?.pricing,
          },
        ];
  const offers = allOffers.filter((offer) => !offerEnquireHref(offer));
  const enquire = renderEnquireCards(allOffers.filter((offer) => offerEnquireHref(offer)).map((offer) => ({
    offer,
    meta: [`${offer.duration || book?.duration || 30} min`, formatPricing(offer.pricing)].filter(Boolean).join(" · "),
  })));
  if (!offers.length) return enquire;
  const cards = offers.map((offer, index) => {
    const duration = offer.duration || book?.duration || 30;
    const price = formatPricing(offer.pricing);
    const pageSlug = offer.pageSlug ? normalizeSitePath(offer.pageSlug) : "";
    return `<div class="booking-offer-card"><button type="button" class="booking-card${index === 0 ? " active" : ""}" aria-pressed="${index === 0}"><strong>${escapeHtml(offer.title || `${duration}-min Session`)}</strong>${renderBookingOfferDescription(offer.description)}<span>${duration} min${price ? ` · ${escapeHtml(price)}` : ""}</span><span class="booking-card-selection" aria-hidden="true">✓ Selected</span></button>${pageSlug ? `<a class="booking-offer-link" href="./${escapeHtml(pageSlug)}">Learn more about this offer</a>` : ""}</div>`;
  }).join("");

  return generatePaidBookingWidget({
    username: profile.handle || "owner",
    payeeName: profile.name,
    modern: Boolean(profile.extensions?.["me3.app/site"]),
    offers,
    availability: type.availability || book?.availability || {},
    bufferTime: book?.bufferTime || 0,
    fallbackDuration: book?.duration || 30,
    cards,
    displayMode: book?.offerDisplayMode === "dropdown" ? "dropdown" : "cards",
  }) + enquire;
}

function renderBookingOfferDescription(value?: string): string {
  const description = plainTextFromMaybeHtml(value || "");
  if (!description) return "";
  const limit = 220;
  const preview = description.length > limit
    ? `${description.slice(0, limit).trimEnd()}…`
    : description;
  return `<span class="booking-card-description">${escapeHtml(preview)}</span>`;
}

function generateEventBookingWidget(input: {
  username: string;
  payeeName?: string;
  modern: boolean;
  bookingType: "class" | "retreat";
  offers: Array<BookingClass | BookingRetreat>;
  cards: string;
}): string {
  if (input.offers.length === 0) return "";
  const offers = input.offers.map((offer, index) => ({
    id:
      offer.id ||
      slugify(offer.title || `${input.bookingType}-${index + 1}`) ||
      `${input.bookingType}-${index + 1}`,
    title: offer.title || (input.bookingType === "class" ? "Class" : "Retreat"),
    timezone: offer.timezone || "UTC",
    weekday: input.bookingType === "class" ? (offer as BookingClass).recurrence?.weekday : undefined,
    capacity: typeof offer.capacity === "number" ? offer.capacity : null,
    startDate:
      input.bookingType === "class"
        ? (offer as BookingClass).recurrence?.startDate || ""
        : (offer as BookingRetreat).startDate || "",
    pricing: {
      enabled: offer.pricing?.enabled === true,
      suggestedAmount: offer.pricing?.suggestedAmount || 0,
      currency: offer.pricing?.currency || "USD",
      allowFlexiblePricing: offer.pricing?.allowFlexiblePricing !== false,
      minimumAmount: offer.pricing?.minimumAmount || 5,
      paymentMethod:
        offer.pricing?.paymentMethod === "manual" ? "manual" : "stripe",
      // "Let them choose": a card offer whose buyer may pay the owner directly instead.
      allowPayDirectly: offer.pricing?.paymentMethod !== "manual" && offer.pricing?.allowPayDirectly === true,
    },
  }));
  const first = offers[0];
  const config = {
    username: input.username,
    bookingType: input.bookingType,
    offers,
  };
  const datePicker =
    input.bookingType === "class"
      ? input.modern
        ? bookingDayStripMarkup("Choose a class date")
        : `<div class="booking-date-picker"><label for="booking-date-class">Choose a class date:</label><div class="booking-date-input-wrap" data-event-date-wrap><input id="booking-date-class" name="localDate" type="date" required></div></div>`
      : `<input name="localDate" type="hidden" value="${escapeHtml(first?.startDate || "")}">`;
  const amountInput = `<input name="amount" type="hidden" min="${escapeHtml(String(first?.pricing.minimumAmount || 5))}" step="1" value="${escapeHtml(String(first?.pricing.suggestedAmount || 0))}">`;

  return `${input.offers.length > 1 ? `<h3 class="booking-subtitle">Choose ${input.bookingType === "class" ? "a class" : "an event"}</h3>` : ""}
    <div class="booking-widget event-booking-widget" data-event-booking-widget>
      <script type="application/json" data-event-booking-config>${jsonForScript(config)}</script>
      <div class="booking-session-preview">${input.cards}</div>
      ${datePicker}
      <p class="booking-status" data-event-booking-status role="status" aria-live="polite"></p>
      ${bookingConfirmationMarkup()}
      <form class="booking-form" data-event-booking-form>
        ${amountInput}
        <div class="booking-selected-time" data-event-occurrence></div>
        <label>Attendees<input name="quantity" type="number" min="1" max="${escapeHtml(String(first?.capacity || 20))}" step="1" value="1" required></label>
        <input name="guestName" type="text" autocomplete="name" required placeholder="Your name" aria-label="Your name">
        <input name="guestEmail" type="email" autocomplete="email" inputmode="email" required pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]+" title="Enter a valid email address." placeholder="Your email" aria-label="Your email">
        <textarea name="notes" rows="3" placeholder="Notes (optional)" aria-label="Notes"></textarea>
        <fieldset class="pay-choice" data-pay-choice hidden><legend>How would you like to pay?</legend><label><input type="radio" name="payChoice" value="card" checked><span><strong>Card, Apple Pay or Google Pay</strong><small>Pay now, booked straight away.</small></span></label><label><input type="radio" name="payChoice" value="direct"><span><strong>${escapeHtml(payDirectlyLabel(input.payeeName))}</strong><small>By PayPal, bank transfer or similar. Booked once your payment is confirmed.</small></span></label></fieldset>
        <p class="booking-payment-later" data-event-payment-later hidden>Next you’ll see how to pay. Your spot is held while you pay.</p>
        <button type="submit" class="booking-submit">${input.bookingType === "class" ? "Book class" : "Reserve a place"}</button>
      </form>
    </div>
    <script>${eventBookingWidgetScript()}</script>`;
}

function bookingDayStripMarkup(label: string): string {
  return `<div class="booking-date-picker booking-date-picker--strip"><p>${escapeHtml(label)}</p><input name="localDate" type="hidden"><div class="booking-day-strip" data-booking-day-strip role="group" aria-label="${escapeHtml(label)}"></div></div>`;
}

function bookingDayStripRuntime(timezone: string, enabled: string, onSelect: string): string {
  return `var refreshDayStrip=function(){};var dayStrip=root.querySelector('[data-booking-day-strip]');if(dayStrip){refreshDayStrip=function(){var zone=${timezone};var parts;try{parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());}catch(e){parts=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());}var values={};parts.forEach(function(part){values[part.type]=part.value});var start=Date.UTC(Number(values.year),Number(values.month)-1,Number(values.day));dayStrip.innerHTML='';var first=null;for(var i=0;i<14;i++){var day=new Date(start+i*86400000);var dateValue=day.toISOString().slice(0,10);var weekday=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][day.getUTCDay()];var available=${enabled};var button=document.createElement('button');button.type='button';button.className='booking-day';button.disabled=!available;button.dataset.date=dateValue;button.setAttribute('aria-label',day.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}));button.setAttribute('aria-pressed',String(dateInput.value===dateValue));button.innerHTML='<span>'+day.toLocaleDateString(undefined,{weekday:'short',timeZone:'UTC'})+'</span><strong>'+day.getUTCDate()+'</strong>';button.addEventListener('click',function(){var chosen=this;dateInput.value=chosen.dataset.date;dayStrip.querySelectorAll('.booking-day').forEach(function(item){item.setAttribute('aria-pressed',String(item===chosen));});${onSelect}();});dayStrip.appendChild(button);if(!first&&available)first=button;}var wanted=typeof linkedSlot==='function'&&linkedSlot()?linkedSlot().date:dateInput.value;var current=dayStrip.querySelector('[data-date="'+wanted+'"]');if(current&&!current.disabled)current.click();else if(first)first.click();else dateInput.value='';};refreshDayStrip();}`;
}

function eventBookingWidgetScript(): string {
  return `(function(){
  var script=document.currentScript;
  var root=script&&script.previousElementSibling;
  if(!root||!root.matches('[data-event-booking-widget]'))return;
  var config=JSON.parse(root.querySelector('[data-event-booking-config]').textContent||'{}');
  var form=root.querySelector('[data-event-booking-form]');
  (${rememberBuyerDetailsScript})(form);
  var statusEl=root.querySelector('[data-event-booking-status]');
  ${bookingConfirmationRuntime()}
  var occurrenceEl=root.querySelector('[data-event-occurrence]');
  var dateInput=root.querySelector('input[name="localDate"]');
  var quantityInput=form.elements.quantity;
  var amountInput=form.elements.amount;
  var paymentLaterEl=root.querySelector('[data-event-payment-later]');
  var selectedOfferId=(config.offers[0]&&config.offers[0].id)||'';
  var occurrence=null;
  function offer(){return config.offers.find(function(item){return item.id===selectedOfferId;})||config.offers[0];}
  function setStatus(message,isError){statusEl.textContent=message||'';statusEl.classList.toggle('is-error',!!isError);}
  var submitButton=form.querySelector('.booking-submit');var submitLabel=submitButton?submitButton.textContent:'';
  // Progress shows on the button alone; the status line is for the outcome.
  function setBusy(busy){if(!submitButton)return;submitButton.disabled=busy;submitButton.textContent=busy?'Confirming…':submitLabel;}
  function clearParams(){try{var url=new URL(window.location.href);['event_booking','event_booking_pending','purchase','session_id'].forEach(function(key){url.searchParams.delete(key);});window.history.replaceState({},'',url.pathname+(url.search||'')+url.hash);}catch(_error){}}
  function updateOfferFields(){var selected=offer();if(!selected)return;if(config.bookingType==='retreat')dateInput.value=selected.startDate||'';else if(dateInput&&selected.startDate&&selected.startDate>dateInput.min)dateInput.min=selected.startDate;quantityInput.max=String(selected.capacity||20);amountInput.value=String(selected.pricing.suggestedAmount||0);amountInput.min=String(selected.pricing.minimumAmount||5);paymentLaterEl.hidden=!(selected.pricing.enabled&&selected.pricing.paymentMethod==='manual');var payChoiceEl=root.querySelector('[data-pay-choice]');if(payChoiceEl)payChoiceEl.hidden=!(selected.pricing.enabled&&selected.pricing.allowPayDirectly);}
  function occurrenceLabel(data){var selected=offer();try{var start=new Date(data.startsAt);var end=new Date(data.endsAt);var options={dateStyle:'medium',timeStyle:'short',timeZone:selected.timezone};return start.toLocaleString(undefined,options)+' – '+end.toLocaleString(undefined,options)+(data.remaining===null?'':data.remaining+' space'+(data.remaining===1?'':'s')+' left');}catch(_error){return data.localDate+' '+data.localTime;}}
  function loadAvailability(){
    var selected=offer();var localDate=dateInput&&dateInput.value;
    occurrence=null;form.classList.remove('is-visible');
    if(!selected||config.bookingType==='class'&&!localDate){setStatus('Choose a scheduled date.');return;}
    if(config.bookingType==='retreat'&&!selected.startDate){setStatus('Dates for this have not been set yet, so it cannot be booked online.',true);return;}
    setStatus('Checking availability...');
    var endpoint='/api/book/'+encodeURIComponent(config.username)+'/events/'+encodeURIComponent(config.bookingType)+'/'+encodeURIComponent(selected.id)+'/availability';
    if(localDate)endpoint+='?date='+encodeURIComponent(localDate);
    fetch(endpoint,{headers:{Accept:'application/json'}})
      .then(function(response){return response.json().catch(function(){return {};}).then(function(data){if(!response.ok)throw new Error(data.error||'Could not check availability.');return data;});})
      .then(function(data){if(data.soldOut)throw new Error('This event is sold out.');occurrence=data.occurrence;quantityInput.max=String(data.remaining===null?(selected.capacity||20):Math.max(1,data.remaining));occurrenceEl.textContent=occurrenceLabel({startsAt:data.occurrence.startsAt,endsAt:data.occurrence.endsAt,localDate:data.occurrence.localDate,localTime:data.occurrence.localTime,remaining:data.remaining});form.classList.add('is-visible');setStatus('');})
      .catch(function(error){setStatus(error.message||'This event is not available.',true);});
  }
  root.querySelectorAll('.booking-card').forEach(function(button,index){if(config.offers[index])button.dataset.offerId=config.offers[index].id;button.addEventListener('click',function(){selectedOfferId=button.dataset.offerId||selectedOfferId;root.querySelectorAll('.booking-card').forEach(function(item){var active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));});updateOfferFields();if(root.querySelector('[data-booking-day-strip]'))refreshDayStrip();else loadAvailability();});});
  updateOfferFields();
  if(dateInput&&config.bookingType==='class'){if(root.querySelector('[data-booking-day-strip]')){${bookingDayStripRuntime("offer().timezone", "(!offer().startDate || dateValue >= offer().startDate) && (!offer().weekday || weekday === offer().weekday)", "loadAvailability")}}else{var today=new Date();dateInput.min=String(today.getFullYear())+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');dateInput.addEventListener('change',loadAvailability);}}
  form.addEventListener('submit',function(event){event.preventDefault();if(!occurrence){setStatus('Check availability before booking.',true);return;}if(!form.checkValidity()){form.reportValidity();return;}var selected=offer();var confirmedDetails=confirmationDetails(occurrence,selected.title,selected.timezone);var payload={localDate:dateInput.value,quantity:Number(quantityInput.value),guestName:form.elements.guestName.value,guestEmail:form.elements.guestEmail.value,notes:form.elements.notes.value,amount:Number(amountInput.value),currency:selected.pricing.currency,returnUrl:window.location.href.split('#')[0]};var direct=!!(selected.pricing&&selected.pricing.enabled&&selected.pricing.allowPayDirectly&&form.elements.payChoice&&form.elements.payChoice.value==='direct');if(direct)payload.payDirectly=true;var paid=selected.pricing&&selected.pricing.enabled&&selected.pricing.paymentMethod!=='manual'&&!direct;var endpoint='/api/book/'+encodeURIComponent(config.username)+'/events/'+encodeURIComponent(config.bookingType)+'/'+encodeURIComponent(selected.id)+'/'+(paid?'checkout-session':'register');setStatus('');setBusy(true);fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(function(response){return response.json().catch(function(){return {};}).then(function(data){if(!response.ok)throw new Error(data.error||'Booking failed.');return data;});}).then(function(data){if(paid){if(data.url){window.location.href=data.url;return;}throw new Error('Checkout URL missing.');}if(data&&typeof data.payUrl==='string'&&data.payUrl.indexOf('/api/pay/')===0){window.location.assign(data.payUrl);return;}setBusy(false);form.reset();form.classList.remove('is-visible');occurrence=null;if(data&&data.booking&&data.booking.paymentStatus==='pending'){setStatus('Your place is held. Check your email for how to pay.');return;}setStatus(selected.pricing&&selected.pricing.paymentMethod==='manual'?'Your booking is confirmed. Check your email for payment details.':'Your booking is confirmed.');showConfirmation(confirmedDetails,selected.pricing&&selected.pricing.paymentMethod==='manual'?'Check your email for booking details and payment instructions.':'Check your email for booking details.');}).catch(function(error){setBusy(false);setStatus(error.message||'Booking failed.',true);});});
  if(config.bookingType==='retreat')loadAvailability();
  var params=new URLSearchParams(window.location.search);var paidOffer=config.offers.find(function(item){return params.get('event_booking_pending')===config.bookingType+':'+item.id;});var matches=!!paidOffer;var success=(params.get('event_booking')==='success'||params.get('purchase')==='success')&&params.get('session_id');if(matches&&success){setStatus('Confirming your paid booking...');fetch('/api/book/'+encodeURIComponent(config.username)+'/events/complete-checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:params.get('session_id')})}).then(function(response){return response.json().catch(function(){return {};}).then(function(data){if(!response.ok)throw new Error(data.error||'Payment succeeded, but booking confirmation failed.');return data;});}).then(function(data){setStatus('Payment successful. Your booking is confirmed.');showConfirmation(confirmationDetails(data.booking,paidOffer.title,paidOffer.timezone),'Payment successful. Check your email for booking details.');clearParams();}).catch(function(error){setStatus(error.message,true);});}else if(matches&&(params.get('event_booking')==='cancelled'||params.get('purchase')==='cancelled')){setStatus('Checkout cancelled. No payment was taken.',true);clearParams();}
})();`;
}

/** "Pay Clara directly": the buyer-facing name for paying the owner themselves. */
function payDirectlyLabel(name?: string): string {
  const first = (name || "").trim().split(/\s+/)[0];
  return first ? `Pay ${first} directly` : "Pay directly";
}

function generatePaidBookingWidget(input: {
  username: string;
  payeeName?: string;
  modern: boolean;
  offers: BookingOffer[];
  availability: { timezone?: string; windows?: Record<string, string[]> };
  bufferTime: number;
  fallbackDuration: number;
  cards: string;
  displayMode: "cards" | "dropdown";
}): string {
  const normalizedOffers = input.offers.map((offer, index) => ({
    id: offer.id || slugify(offer.title || `booking-${index + 1}`) || `booking-${index + 1}`,
    title: offer.title || `${offer.duration || input.fallbackDuration}-min Session`,
    duration: offer.duration || input.fallbackDuration,
    windows: offer.availability?.windows || input.availability.windows || {},
    pageHref: offer.pageSlug ? `./${normalizeSitePath(offer.pageSlug)}` : "",
    pricing: {
      enabled: offer.pricing?.enabled === true,
      suggestedAmount: offer.pricing?.suggestedAmount || 0,
      currency: offer.pricing?.currency || "USD",
      allowFlexiblePricing: offer.pricing?.allowFlexiblePricing !== false,
      minimumAmount: offer.pricing?.minimumAmount || 5,
      paymentMethod:
        offer.pricing?.paymentMethod === "manual" ? "manual" : "stripe",
      // "Let them choose": a card offer whose buyer may pay the owner directly instead.
      allowPayDirectly: offer.pricing?.paymentMethod !== "manual" && offer.pricing?.allowPayDirectly === true,
    },
  }));
  const firstOffer = normalizedOffers[0];
  const config = {
    username: input.username,
    timezone: input.availability.timezone || "UTC",
    windows: input.availability.windows || {},
    bufferTime: input.bufferTime || 0,
    offers: normalizedOffers,
  };
  const amountInput = firstOffer?.pricing.allowFlexiblePricing
    ? `<input name="amount" type="hidden" min="${escapeHtml(String(firstOffer.pricing.minimumAmount))}" step="1" value="${escapeHtml(String(firstOffer.pricing.suggestedAmount))}">`
    : "";

  return `<h3 class="booking-subtitle">Choose an offer</h3>
    <div class="booking-widget" data-booking-widget>
      <script type="application/json" data-booking-config>${jsonForScript(config)}</script>
      ${input.displayMode === "dropdown" ? `<select class="booking-offer-select" data-booking-offer-select aria-label="Choose an offer">${normalizedOffers.map((offer) => `<option value="${escapeHtml(offer.id)}">${escapeHtml(offer.title)} · ${offer.duration} min</option>`).join("")}</select><a class="booking-offer-select-link" data-booking-offer-link href="${escapeHtml(firstOffer?.pageHref || "#")}"${firstOffer?.pageHref ? "" : " hidden"}>Learn more about this offer</a>` : `<div class="booking-session-preview">${input.cards}</div>`}
      ${input.modern ? bookingDayStripMarkup("Choose a date") : `<div class="booking-date-picker">
        <label for="booking-date">Select a date:</label>
        <div class="booking-date-input-wrap" data-booking-date-wrap>
          <input id="booking-date" name="localDate" type="date" required>
        </div>
      </div>`}
      <div class="booking-slots" data-booking-slots role="group" aria-label="Available times"></div>
      <p class="booking-empty-times" data-booking-empty>No available times on this day.</p>
      ${input.modern ? '<button type="button" class="booking-continue" data-booking-continue disabled>Continue</button>' : ""}
      <form class="booking-form">
        <input name="localTime" type="hidden" required>
        ${amountInput}
        <div class="booking-selected-time" data-booking-selected-time></div>
        <input name="guestName" type="text" autocomplete="name" required placeholder="Your name" aria-label="Your name">
        <input name="guestEmail" type="email" autocomplete="email" inputmode="email" required pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]+" title="Enter a valid email address." placeholder="Your email" aria-label="Your email">
        <textarea name="notes" rows="3" placeholder="Notes (optional)" aria-label="Notes"></textarea>
        <fieldset class="pay-choice" data-pay-choice hidden><legend>How would you like to pay?</legend><label><input type="radio" name="payChoice" value="card" checked><span><strong>Card, Apple Pay or Google Pay</strong><small>Pay now, booked straight away.</small></span></label><label><input type="radio" name="payChoice" value="direct"><span><strong>${escapeHtml(payDirectlyLabel(input.payeeName))}</strong><small>By PayPal, bank transfer or similar. Booked once your payment is confirmed.</small></span></label></fieldset>
        <p class="booking-payment-later" data-booking-payment-later hidden>Next you’ll see how to pay. Your spot is held while you pay.</p>
        <div class="booking-actions">
          <button type="button" class="booking-back" data-booking-back>Back</button>
          <button type="submit" class="booking-submit">Confirm Booking</button>
        </div>
      </form>
      <p class="booking-status" data-booking-status role="status" aria-live="polite"></p>
      ${bookingConfirmationMarkup()}
      <p class="booking-timezone">Slots are shown in ${escapeHtml(config.timezone)}.</p>
    </div>
    <script>${paidBookingWidgetScript()}</script>`;
}

function paidBookingWidgetScript(): string {
  return `(function(){
  var script=document.currentScript;
  var root=script&&script.previousElementSibling;
  if(!root||!root.matches('[data-booking-widget]')) return;
  var config=JSON.parse(root.querySelector('[data-booking-config]').textContent||'{}');
  var form=root.querySelector('.booking-form');
  (${rememberBuyerDetailsScript})(form);
  var statusEl=root.querySelector('[data-booking-status]');
  ${bookingConfirmationRuntime()}
  var dateInput=root.querySelector('input[name="localDate"]');
  var dateWrap=root.querySelector('[data-booking-date-wrap]');
  var timeInput=form.elements.localTime;
  var amountInput=form.elements.amount;
  var emailInput=form.elements.guestEmail;
  var slotsEl=root.querySelector('[data-booking-slots]');
  var emptyEl=root.querySelector('[data-booking-empty]');
  var selectedTimeEl=root.querySelector('[data-booking-selected-time]');
  var paymentLaterEl=root.querySelector('[data-booking-payment-later]');
  var backButton=root.querySelector('[data-booking-back]');
  var continueButton=root.querySelector('[data-booking-continue]');
  var offerSelect=root.querySelector('[data-booking-offer-select]');
  var offerLink=root.querySelector('[data-booking-offer-link]');
  var selectedOfferId=(config.offers[0]&&config.offers[0].id)||'';
  var selectedTime='';
  var slotRequest=0;
  var dayNames=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  // A link such as ?offer=cut&date=2026-11-28&time=13:00 (from an assistant) opens with that slot chosen, once.
  var linked=(function(){try{var params=new URLSearchParams(window.location.search);var d=params.get('date')||'';var t=params.get('time')||'';return /^\\d{4}-\\d{2}-\\d{2}$/.test(d)&&/^\\d{2}:\\d{2}$/.test(t)?{date:d,time:t,offer:params.get('offer')||'',used:false}:null;}catch(_error){return null;}})();
  function linkedSlot(){return linked&&!linked.used&&(!linked.offer||linked.offer===selectedOfferId)?linked:null;}
  function setStatus(message,isError){statusEl.textContent=message||'';statusEl.classList.toggle('is-error',!!isError);}
  var submitButton=form.querySelector('.booking-submit');var submitLabel=submitButton?submitButton.textContent:'';
  // Progress shows on the button alone; the status line is for the outcome.
  function setBusy(busy){if(!submitButton)return;submitButton.disabled=busy;submitButton.textContent=busy?'Confirming…':submitLabel;}
  function showReturnStatus(message,isError){setStatus(message,isError);try{root.scrollIntoView({block:'start'});}catch(_error){}}
  function clearBookingParams(){try{var url=new URL(window.location.href);url.searchParams.delete('booking');url.searchParams.delete('purchase');url.searchParams.delete('session_id');window.history.replaceState({},'',url.pathname+(url.search||'')+url.hash);}catch(_error){}}
  function isValidEmail(value){return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(value||'').trim().toLowerCase());}
  function validateForm(){
    var hasInvalidEmail=emailInput&&emailInput.value&&!isValidEmail(emailInput.value);
    if(emailInput) emailInput.setCustomValidity(hasInvalidEmail?'Enter a valid email address.':'');
    if(form.checkValidity()) return true;
    setStatus(hasInvalidEmail?'Enter a valid email address.':'Fill in the required booking details.',true);
    if(typeof form.reportValidity==='function') form.reportValidity();
    return false;
  }
  function offer(){return config.offers.find(function(item){return item.id===selectedOfferId;})||config.offers[0];}
  function updateOfferLink(){if(!offerLink)return;var href=offer().pageHref;offerLink.hidden=!href;if(href)offerLink.href=href;}
  function updatePaymentNote(){var selected=offer();if(paymentLaterEl)paymentLaterEl.hidden=!(selected.pricing&&selected.pricing.enabled&&selected.pricing.paymentMethod==='manual');var payChoiceEl=root.querySelector('[data-pay-choice]');if(payChoiceEl)payChoiceEl.hidden=!(selected.pricing&&selected.pricing.enabled&&selected.pricing.allowPayDirectly);updateSubmitLabel();}
  // A card-paid offer says what it costs and that Stripe comes next; anything else confirms the booking.
  function formatAmount(amount,currency){try{return new Intl.NumberFormat(undefined,{style:'currency',currency:String(currency||'USD').toUpperCase(),minimumFractionDigits:amount%1===0?0:2}).format(amount);}catch(_error){return amount+' '+String(currency||'').toUpperCase();}}
  function updateSubmitLabel(){
    if(!submitButton)return;
    var selected=offer();var pricing=selected&&selected.pricing;
    var direct=!!(pricing&&pricing.allowPayDirectly&&form.elements.payChoice&&form.elements.payChoice.value==='direct');
    var amount=amountInput?Number(amountInput.value):pricing&&pricing.suggestedAmount;
    var payDirect=!!(pricing&&pricing.enabled&&(pricing.paymentMethod==='manual'||direct)&&amount>0);
    submitLabel=pricing&&pricing.enabled&&!payDirect&&amount>0?'Continue to payment · '+formatAmount(amount,pricing.currency):payDirect?'Hold my spot':'Confirm Booking';
    if(!submitButton.disabled)submitButton.textContent=submitLabel;
  }
  Array.prototype.forEach.call(form.querySelectorAll('input[name="payChoice"]'),function(input){input.addEventListener('change',updateSubmitLabel);});
  function setDetailsVisible(visible){
    form.classList.toggle('is-visible',!!visible);
    slotsEl.hidden=!!visible||slotsEl.hidden;
  }
  function formatSlotLabel(dateValue,timeValue,duration){
    if(!dateValue||!timeValue)return '';
    var date=new Date(dateValue+'T12:00:00Z');
    var label=date.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});
    return label+', '+timeValue+' '+timezoneLabel(dateValue,timeValue)+' ('+duration+' min)';
  }
  function timezoneLabel(dateValue,timeValue){
    try{
      var date=new Date(dateValue+'T'+timeValue+':00');
      var parts=new Intl.DateTimeFormat('en',{timeZone:config.timezone,timeZoneName:'shortOffset'}).formatToParts(date);
      var zone=parts.find(function(part){return part.type==='timeZoneName';});
      return zone&&zone.value?zone.value.replace('GMT','GMT'):'';
    }catch(_error){return '';}
  }
  function openDatePicker(){
    if(!dateInput)return;
    dateInput.focus();
    if(typeof dateInput.showPicker==='function'){
      try{dateInput.showPicker();}catch(_error){}
    }
  }
  function toMinutes(value){var parts=String(value||'').split(':').map(Number);if(parts.length!==2||parts.some(isNaN))return null;return parts[0]*60+parts[1];}
  function toTime(value){var h=Math.floor(value/60);var m=value%60;return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');}
  function dayName(dateValue){if(!dateValue)return '';return dayNames[new Date(dateValue+'T12:00:00Z').getUTCDay()];}
  function appendSlot(button,minutes){
    if(!root.querySelector('[data-booking-day-strip]')){slotsEl.appendChild(button);return;}
    var period=minutes<720?'Morning':minutes<1020?'Afternoon':'Evening';
    var group=slotsEl.querySelector('[data-period="'+period+'"]');
    if(!group){group=document.createElement('div');group.className='booking-slot-group';group.dataset.period=period;var heading=document.createElement('h4');heading.textContent=period;group.appendChild(heading);var buttons=document.createElement('div');buttons.className='booking-slot-group__buttons';group.appendChild(buttons);slotsEl.appendChild(group);}
    group.querySelector('.booking-slot-group__buttons').appendChild(button);
  }
  function populateSlots(){
    var selected=offer();
    slotsEl.innerHTML='';
    selectedTime='';
    timeInput.value='';
    if(continueButton)continueButton.disabled=true;
    setDetailsVisible(false);
    var linkedDay=linkedSlot();
    if(linkedDay&&!root.querySelector('[data-booking-day-strip]')&&linkedDay.date>=(dateInput.min||''))dateInput.value=linkedDay.date;
    var dateValue=dateInput.value;
    var request=++slotRequest;
    var windows=(selected.windows&&selected.windows[dayName(dateValue)])||[];
    var duration=Number(selected.duration||30);
    if(!Number.isFinite(duration)||duration<=0)duration=30;
    var bufferTime=Number(config.bufferTime||0);
    if(!Number.isFinite(bufferTime)||bufferTime<0)bufferTime=0;
    // The server offers starts every 15 minutes, so only multiples of 15 can be real slots.
    var slotStep=Math.max(15,Math.ceil((duration+bufferTime)/15)*15);
    var found=false;
    if(!dateValue){slotsEl.hidden=true;emptyEl.hidden=true;return;}
    setStatus('Checking availability...');
    fetch('/api/book/'+encodeURIComponent(config.username)+'/slots?date='+encodeURIComponent(dateValue)+'&offerId='+encodeURIComponent(selected.id),{headers:{Accept:'application/json'}})
      .then(function(response){return response.json().then(function(data){if(!response.ok)throw new Error(data.error||'Could not load available times.');return data;});})
      .then(function(data){
      if(request!==slotRequest)return;
      var available={};(data.slots||[]).forEach(function(slot){available[slot.localTime]=true;});
      windows.forEach(function(windowValue){
      var parts=String(windowValue).split('-');
      var start=toMinutes((parts[0]||'').trim());
      var end=parts.length>1?toMinutes((parts[1]||'').trim()):start;
      if(start===null||end===null)return;
      for(var t=start;t+(parts.length>1?duration:0)<=end;t+=slotStep){
        var value=toTime(t);
        var button=document.createElement('button');
        button.type='button';
        button.className='booking-slot';
        button.textContent=value+' '+timezoneLabel(dateValue,value);
        button.dataset.timeValue=value;
        if(!available[value]){button.disabled=true;button.setAttribute('aria-disabled','true');button.title='Already booked or unavailable';button.classList.add('is-unavailable');}
        button.addEventListener('click',function(event){
          if(event.currentTarget.disabled)return;
          var slotButton=event.currentTarget;
          var slotValue=slotButton&&slotButton.dataset?slotButton.dataset.timeValue:value;
          selectedTime=slotValue;
          timeInput.value=slotValue;
          Array.prototype.forEach.call(slotsEl.querySelectorAll('.booking-slot'),function(item){item.classList.toggle('active',item===slotButton);});
          if(selectedTimeEl)selectedTimeEl.textContent=formatSlotLabel(dateValue,slotValue,duration);
          if(continueButton)continueButton.disabled=false;else setDetailsVisible(true);
        });
        appendSlot(button,t);
        found=true;
        if(parts.length===1) break;
      }
      });
      slotsEl.hidden=!found;
      emptyEl.hidden=found||!dateValue;
      setStatus('');
      var linkedTime=linkedSlot();
      if(linkedTime&&linkedTime.date===dateValue){linkedTime.used=true;var linkedButton=slotsEl.querySelector('.booking-slot[data-time-value="'+linkedTime.time+'"]');if(linkedButton&&!linkedButton.disabled)linkedButton.click();}
    }).catch(function(error){
      if(request!==slotRequest)return;
      slotsEl.innerHTML='';
      slotsEl.hidden=true;
      setStatus(error.message||'Could not load available times.',true);
    });
    slotsEl.hidden=!found;
    emptyEl.hidden=true;
  }
  function selectOffer(id){
      selectedOfferId=id||selectedOfferId;
      root.querySelectorAll('.booking-card').forEach(function(item){var active=item.dataset.offerId===selectedOfferId;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));});
      if(offerSelect)offerSelect.value=selectedOfferId;
      var selected=offer();
      if(amountInput&&selected.pricing){
        amountInput.value=selected.pricing.suggestedAmount||amountInput.value;
        amountInput.min=selected.pricing.minimumAmount||5;
        var label=amountInput.closest('label');
        if(label) label.firstChild.textContent='Amount ('+(selected.pricing.currency||'USD')+')';
      }
      updatePaymentNote();
      updateOfferLink();
      if(root.querySelector('[data-booking-day-strip]'))refreshDayStrip();else populateSlots();
  }
  root.querySelectorAll('.booking-card').forEach(function(button,index){
    if(config.offers[index]) button.dataset.offerId=config.offers[index].id;
    button.addEventListener('click',function(){selectOffer(button.dataset.offerId);});
  });
  if(offerSelect)offerSelect.addEventListener('change',function(){selectOffer(offerSelect.value);});
  emptyEl.hidden=true;
  slotsEl.hidden=true;
  setDetailsVisible(false);
  updatePaymentNote();
  updateOfferLink();
  if(root.querySelector('[data-booking-day-strip]')){${bookingDayStripRuntime("config.timezone", "(offer().windows[weekday]||[]).length > 0", "populateSlots")}}else{
    var now=new Date();
    var today=String(now.getFullYear())+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
    dateInput.min=today;
    if(!dateInput.value) dateInput.value=today;
    dateInput.addEventListener('change',populateSlots);
    dateInput.addEventListener('click',openDatePicker);
    if(dateWrap){dateWrap.addEventListener('click',function(event){if(event.target!==dateInput)openDatePicker();});}
    populateSlots();
  }
  if(emailInput){
    emailInput.addEventListener('input',function(){
      emailInput.setCustomValidity('');
      if(statusEl.classList.contains('is-error')) setStatus('');
    });
  }
  if(backButton){
    backButton.addEventListener('click',function(){
      selectedTime='';
      timeInput.value='';
      setDetailsVisible(false);
      populateSlots();
    });
  }
  if(continueButton)continueButton.addEventListener('click',function(){if(!selectedTime)return;setDetailsVisible(true);form.elements.guestName.focus({preventScroll:true});form.scrollIntoView({block:'nearest'});});
  form.addEventListener('submit',function(event){
    event.preventDefault();
    if(!validateForm()) return;
    setStatus('');
    setBusy(true);
    var selected=offer();
    var payload={
      offerId:selected.id,
      localDate:dateInput.value,
      localTime:selectedTime||timeInput.value,
      guestName:form.elements.guestName.value,
      guestEmail:form.elements.guestEmail.value,
      notes:form.elements.notes.value,
      amount:amountInput?Number(amountInput.value):selected.pricing.suggestedAmount,
      currency:selected.pricing.currency,
      returnUrl:window.location.href.split('#')[0]
    };
    var direct=!!(selected.pricing&&selected.pricing.enabled&&selected.pricing.allowPayDirectly&&form.elements.payChoice&&form.elements.payChoice.value==='direct');
    if(direct)payload.payDirectly=true;
    if(!selected.pricing||!selected.pricing.enabled||selected.pricing.paymentMethod==='manual'||direct){
      fetch('/api/book/'+encodeURIComponent(config.username)+'/free',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
        .then(function(response){return response.json().then(function(data){if(!response.ok)throw new Error(data.error||'Failed to confirm booking.');return data;});})
        .then(function(data){if(data&&typeof data.payUrl==='string'&&data.payUrl.indexOf('/api/pay/')===0){window.location.assign(data.payUrl);return;}setBusy(false);var details=selected.title+String.fromCharCode(10)+formatSlotLabel(payload.localDate,payload.localTime,selected.duration);form.reset();dateInput.value='';selectedTime='';timeInput.value='';if(continueButton)continueButton.disabled=true;if(selectedTimeEl)selectedTimeEl.textContent='';setDetailsVisible(false);slotsEl.hidden=true;emptyEl.hidden=true;if(data&&data.booking&&data.booking.paymentStatus==='pending'){setStatus('Your time is held. Check your email for how to pay.');return;}setStatus(selected.pricing&&selected.pricing.paymentMethod==='manual'?'Your booking is confirmed. Check your email for payment details.':'Your booking is confirmed.');showConfirmation(details,selected.pricing&&selected.pricing.paymentMethod==='manual'?'Check your email for booking details and payment instructions.':'Check your email for booking details.');})
        .catch(function(error){setBusy(false);setStatus(error.message||'Failed to confirm booking.',true);});
      return;
    }
    fetch('/api/book/'+encodeURIComponent(config.username)+'/checkout-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      .then(function(response){return response.json().then(function(data){if(!response.ok)throw new Error(data.error||'Failed to create checkout.');return data;});})
      .then(function(data){if(data.url){window.location.href=data.url;return;}throw new Error('Stripe checkout URL missing.');})
      .catch(function(error){setBusy(false);setStatus(error.message||'Failed to create checkout.',true);});
  });
  var params=new URLSearchParams(window.location.search);
  if((params.get('booking')==='success'||params.get('purchase')==='success')&&params.get('session_id')){
    showReturnStatus('Confirming your booking...');
    fetch('/api/book/'+encodeURIComponent(config.username)+'/complete-checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:params.get('session_id')})})
      .then(function(response){return response.json().then(function(data){if(!response.ok)throw new Error(data.error||'Payment succeeded, but booking confirmation failed.');return data;});})
      .then(function(data){var bookedOffer=config.offers.find(function(item){return data.booking&&item.id===data.booking.offerId;});showReturnStatus('Payment successful. Your booking is confirmed. A confirmation email will be sent soon');showConfirmation(confirmationDetails(data.booking,bookedOffer&&bookedOffer.title,config.timezone),'Payment successful. Check your email for booking details.');clearBookingParams();})
      .catch(function(error){showReturnStatus(error.message,true);});
  } else if(params.get('booking')==='cancelled'||params.get('purchase')==='cancelled'){
    showReturnStatus('Checkout cancelled. No payment was taken.',true);
    clearBookingParams();
  }
})();`;
}

function bookingTypeLabel(type?: string): string {
  if (type === "class") return "Classes";
  if (type === "retreat") return "Workshops and events";
  return "1:1";
}

function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function slugify(value: string): string {
  return slugifyAscii(value, 48);
}

function generateNewsletter(
  profile: Me3SiteProfile,
  options: { embedded?: boolean; basePath?: string } = {},
): string {
  const subscribe = profile.intents?.subscribe;
  if (!subscribe?.enabled) return "";
  const description = subscribe.description
    ? `<p class="newsletter-desc">${escapeHtml(subscribe.description)}</p>`
    : "";
  const username = profile.handle?.trim();
  if (!username) return "";
  const action = `/api/sites/${encodeURIComponent(username)}/subscribe`;
  const id = options.embedded ? "" : ' id="newsletter"';
  const privacy = subscribe.doubleOptIn
    ? "Confirm by email. Unsubscribe anytime."
    : "No spam. Unsubscribe anytime.";
  const buttonLabel = subscribe.buttonLabel?.trim() || "Subscribe";
  const placeholder = subscribe.placeholder?.trim() || "Enter your email";
  const imagePath = subscribe.image?.trim()
    ? filePathForHtml(subscribe.image.trim(), options.basePath)
    : "";
  const image = imagePath
    ? `<img class="newsletter-image" src="${escapeHtml(imagePath)}" alt="" loading="lazy" decoding="async">`
    : "";
  return `<section class="newsletter${image ? " has-image" : ""}"${id}>${image}<h2 class="newsletter-title">${escapeHtml(subscribe.title || "Newsletter")}</h2>${description}<form class="newsletter-form" data-newsletter-form action="${escapeHtml(action)}" method="POST"><input type="email" name="email" autocomplete="email" inputmode="email" placeholder="${escapeHtml(placeholder)}" required aria-label="Email address"><label class="newsletter-honeypot" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label><button type="submit">${escapeHtml(buttonLabel)}</button></form><p class="newsletter-status" role="status" aria-live="polite"></p><p class="newsletter-privacy">${privacy}</p><script>(function(){var script=document.currentScript;var root=script&&script.parentElement;var form=root&&root.querySelector('[data-newsletter-form]');var statusEl=root&&root.querySelector('.newsletter-status');if(!form||!statusEl)return;form.addEventListener('submit',async function(event){event.preventDefault();var button=form.querySelector('button[type=submit]');var originalLabel=button?button.textContent:'Subscribe';statusEl.classList.remove('is-error');statusEl.textContent='';if(button){button.disabled=true;button.textContent='Joining…';}try{var response=await fetch(form.action,{method:'POST',headers:{Accept:'application/json'},body:new FormData(form)});var data={};try{data=await response.json();}catch(_error){}if(!response.ok)throw new Error(data.error||'Could not subscribe right now.');form.reset();statusEl.textContent=data.message||'Thanks.';}catch(error){statusEl.classList.add('is-error');statusEl.textContent=error&&error.message?error.message:'Could not subscribe right now.';}finally{if(button){button.disabled=false;button.textContent=originalLabel;}}});})();</script></section>`;
}

function generateFooter(profile: Me3SiteProfile, allowCustom: boolean): string {
  if (allowCustom && profile.footer === false) return "";
  if (allowCustom && profile.footer && typeof profile.footer === "object") {
    const link = profile.footer.link?.text && profile.footer.link.url
      ? ` <a href="${escapeHtml(formatHref(profile.footer.link.url))}">${escapeHtml(profile.footer.link.text)}</a>`
      : "";
    return `<footer class="footer"><p>${escapeHtml(profile.footer.text || "")}${link}</p></footer>`;
  }
  return `<footer class="footer"><p>Powered by <a href="https://me3.app">me3</a></p></footer>`;
}

export function markdownToHtml(markdown: string, basePath = "./"): string {
  // Saved Markdown contains HTML islands for rich editor blocks. Preserve each
  // island, not the entire document, so surrounding Markdown is still parsed.
  const blocks: string[] = [];
  let marker = "ME3HTMLBLOCK";
  while (markdown.includes(marker)) marker += "X";
  // Scan whole elements (including nested galleries) before rendering prose.
  let source = "";
  let cursor = 0;
  const openingTag = /<!--[\s\S]*?-->|<([a-z][a-z0-9-]*)(?=[\s/>])/gi;
  let match: RegExpExecArray | null;
  while ((match = openingTag.exec(markdown))) {
    const start = match.index;
    const end = match[1]
      ? contentHtmlElementEnd(markdown, start, match[1].toLowerCase())
      : start + match[0].length;
    if (end < 0) continue;
    source += markdown.slice(cursor, start);
    const token = `${marker}${blocks.length}END`;
    blocks.push(rewriteContentAssetPaths(markdown.slice(start, end), basePath));
    const block = !match[1] || /^(?:address|article|aside|audio|blockquote|details|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|iframe|main|nav|ol|p|pre|script|section|style|table|ul|video)$/i.test(match[1]);
    source += block ? `\n\n${token}\n\n` : token;
    cursor = end;
    openingTag.lastIndex = end;
  }
  source += markdown.slice(cursor);
  // Preserve existing all-HTML documents byte-for-byte apart from asset URLs.
  const tokenPattern = new RegExp(`${marker}(\\d+)END`, "g");
  if (blocks.length && !source.replace(tokenPattern, "").trim()) {
    return rewriteContentAssetPaths(markdown, basePath);
  }
  const html = renderMarkdownProse(source, basePath);
  return html
    .replace(new RegExp(`<p>(${marker}\\d+END)</p>`, "g"), "$1")
    .replace(tokenPattern, (_token, index: string) => blocks[Number(index)]);
}

function contentHtmlElementEnd(value: string, start: number, name: string): number {
  const openingEnd = findHtmlTagEnd(value, start + 1);
  if (openingEnd < 0) return -1;
  if (/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name) || value[openingEnd - 1] === "/") return openingEnd + 1;
  if (/^(?:script|style|textarea|title)$/.test(name)) {
    const closingTag = new RegExp(`</${name}\\s*>`, "gi");
    closingTag.lastIndex = openingEnd + 1;
    const closing = closingTag.exec(value);
    return closing ? closing.index + closing[0].length : -1;
  }
  let depth = 1;
  let cursor = openingEnd + 1;
  while ((cursor = value.indexOf("<", cursor)) >= 0) {
    if (value.startsWith("<!--", cursor)) {
      const commentEnd = value.indexOf("-->", cursor + 4);
      if (commentEnd < 0) return -1;
      cursor = commentEnd + 3;
      continue;
    }
    const end = findHtmlTagEnd(value, cursor + 1);
    if (end < 0) return -1;
    const tag = parseHtmlTag(value.slice(cursor + 1, end));
    if (tag && !tag.closing && /^(?:script|style|textarea|title)$/.test(tag.name)) {
      const rawEnd = contentHtmlElementEnd(value, cursor, tag.name);
      if (rawEnd < 0) return -1;
      cursor = rawEnd;
      continue;
    }
    if (tag?.name === name) {
      if (tag.closing) depth -= 1;
      else if (value[end - 1] !== "/") depth += 1;
      if (!depth) return end + 1;
    }
    cursor = end + 1;
  }
  return -1;
}

function renderMarkdownProse(markdown: string, basePath: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | null = null;
  let blockquoteLines: string[] = [];
  let pendingImageFilenameCaption = false;
  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    html.push(`<p>${parseInlineMarkdown(unescapeMarkdownPunctuation(paragraph.join(" ")), basePath)}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    html.push(`<${list.type}>${list.items.map((item) => `<li>${parseInlineMarkdown(unescapeMarkdownPunctuation(item), basePath)}</li>`).join("")}</${list.type}>`);
    list = null;
  };
  const flushBlockquote = () => {
    if (blockquoteLines.length === 0) return;
    const groups: string[][] = [[]];

    for (const quoteLine of blockquoteLines) {
      const content = quoteLine.trim();
      if (!content) {
        if (groups[groups.length - 1].length > 0) groups.push([]);
        continue;
      }
      groups[groups.length - 1].push(content);
    }

    const body = groups
      .filter((group) => group.length > 0)
      .map((group) => `<p>${parseInlineMarkdown(unescapeMarkdownPunctuation(group.join(" ")), basePath)}</p>`)
      .join("");
    if (body) html.push(`<blockquote>${body}</blockquote>`);
    blockquoteLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      flushBlockquote();
      continue;
    }
    if (pendingImageFilenameCaption) {
      pendingImageFilenameCaption = false;
      if (isStandaloneImageFilename(trimmed)) continue;
    }
    const blockquote = trimmed.match(/^>\s?(.*)$/);
    if (blockquote) {
      flushParagraph();
      flushList();
      blockquoteLines.push(blockquote[1]);
      continue;
    }
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      flushBlockquote();
      const level = heading[1].length;
      html.push(`<h${level}>${parseInlineMarkdown(unescapeMarkdownPunctuation(heading[2]), basePath)}</h${level}>`);
      continue;
    }
    const image = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]+)")?\)$/);
    if (image) {
      flushParagraph();
      flushList();
      flushBlockquote();
      const caption = image[3] && !isStandaloneImageFilename(image[3])
        ? `<figcaption>${escapeHtml(unescapeMarkdownPunctuation(image[3]))}</figcaption>`
        : "";
      html.push(`<figure><img src="${escapeHtml(contentAssetPathForHtml(image[2], basePath))}" alt="${escapeHtml(unescapeMarkdownPunctuation(image[1] || ""))}" loading="lazy" decoding="async">${caption}</figure>`);
      pendingImageFilenameCaption = true;
      continue;
    }
    const unordered = trimmed.match(/^[-*]\s+(.+)$/);
    if (unordered) {
      flushParagraph();
      flushBlockquote();
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(unordered[1]);
      continue;
    }
    const ordered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      flushBlockquote();
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(ordered[1]);
      continue;
    }
    flushBlockquote();
    flushList();
    paragraph.push(trimmed);
  }
  flushParagraph();
  flushList();
  flushBlockquote();
  return html.join("\n");
}

function parseInlineMarkdown(value: string, basePath = "./"): string {
  const escaped = escapeHtml(value);
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w])__([^_\n]+)__($|[^\w])/g, "$1<strong>$2</strong>$3")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/(^|[^\w])_([^_\n]+)_($|[^\w])/g, "$1<em>$2</em>$3")
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\.?\/[^)\s]+|files\/[^)\s]+)\)/g, (_match, alt, src) => `<img src="${escapeHtml(contentAssetPathForHtml(src, basePath))}" alt="${alt}" loading="lazy" decoding="async">`)
    .replace(
      /\[([^\]]+)\]\((&lt;\s*(?:https?:\/\/|mailto:|tel:|#)(?:(?!&gt;).)+&gt;|(?:https?:\/\/|mailto:|tel:|#)[^)\s]+)\)/g,
      (_match, label, href) => {
        const normalizedHref = normalizeMarkdownLinkHref(href);
        const externalAttrs = /^https?:\/\//i.test(normalizedHref)
          ? ' target="_blank" rel="noopener"'
          : "";
        return `<a href="${escapeHtml(normalizedHref)}"${externalAttrs}>${label}</a>`;
      },
    );
}

function renderRichText(value: string): string {
  if (!/<\s*(?:p|strong|b|em|i|a|br)\b/i.test(value)) {
    return parseInlineMarkdown(value);
  }

  const allowedTags: Record<string, string> = {
    p: "p",
    strong: "strong",
    b: "strong",
    em: "em",
    i: "em",
    br: "br",
  };
  let html = "";
  let position = 0;
  let ignoredContentTag: "script" | "style" | null = null;
  let anchorOpen = false;
  while (position < value.length) {
    const tagStart = value.indexOf("<", position);
    if (tagStart < 0) {
      if (!ignoredContentTag) {
        html += escapeHtml(decodeHtmlEntities(value.slice(position)));
      }
      break;
    }
    if (!ignoredContentTag) {
      html += escapeHtml(decodeHtmlEntities(value.slice(position, tagStart)));
    }
    const tagEnd = findHtmlTagEnd(value, tagStart + 1);
    if (tagEnd < 0) {
      html += escapeHtml(decodeHtmlEntities(value.slice(tagStart)));
      break;
    }

    const rawTag = value.slice(tagStart + 1, tagEnd);
    const tag = parseHtmlTag(rawTag);
    if (ignoredContentTag) {
      if (tag?.closing && tag.name === ignoredContentTag) {
        ignoredContentTag = null;
      }
    } else if (
      tag && !tag.closing && (tag.name === "script" || tag.name === "style")
    ) {
      ignoredContentTag = tag.name;
    } else if (tag?.name === "a") {
      if (tag.closing) {
        if (anchorOpen) html += "</a>";
        anchorOpen = false;
      } else {
        const hrefAttribute = rawTag.match(
          /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
        );
        const href = safeRichTextHref(
          decodeHtmlEntities(hrefAttribute?.[1] || hrefAttribute?.[2] || hrefAttribute?.[3] || ""),
        );
        if (href) {
          const external = /^https?:\/\//i.test(href);
          html += `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>`;
          anchorOpen = true;
        }
      }
    } else if (tag && allowedTags[tag.name]) {
      const safeTag = allowedTags[tag.name];
      html += tag.closing && safeTag !== "br" ? `</${safeTag}>` : !tag.closing ? `<${safeTag}>` : "";
    }
    position = tagEnd + 1;
  }
  return html;
}

function safeRichTextHref(value: string): string | null {
  const href = value.trim();
  if (/^(?:https?:\/\/|mailto:|tel:|#)/i.test(href)) return href;
  if (/^(?:\/(?!\/)|\.\.?\/)/.test(href)) return href;
  return null;
}

function unescapeMarkdownPunctuation(value: string): string {
  return value.replace(/\\([\\`*{}[\]()#+\-.!_>"'])/g, "$1");
}

function normalizeMarkdownLinkHref(value: string): string {
  return value
    .trim()
    .replace(/^&lt;\s*/i, "")
    .replace(/&gt;$/i, "")
    .trim()
    .replace(/^(mailto:|tel:)\s+/i, "$1");
}

function rewriteContentAssetPaths(html: string, basePath: string): string {
  return html.replace(
    /\b(src|href)=("([^"]+)"|'([^']+)')/gi,
    (match, attr: string, quoted: string, doubleQuoted?: string, singleQuoted?: string) => {
      const value = doubleQuoted ?? singleQuoted ?? "";
      const normalized = contentAssetPathForHtml(value, basePath);
      if (normalized === value) return match;
      const quote = quoted.startsWith("'") ? "'" : '"';
      return `${attr}=${quote}${escapeHtml(normalized)}${quote}`;
    },
  );
}

function contentAssetPathForHtml(url: string, basePath = "./"): string {
  const trimmed = url.trim();
  const previewAsset = trimmed.match(
    /^(?:https?:\/\/[^/]+)?\/?preview\/[^/]+\/(files\/[^?#\s)]+)([?#][^\s)]*)?$/i,
  );
  if (previewAsset) return `${basePath}${previewAsset[1]}${previewAsset[2] || ""}`;
  if (trimmed.startsWith("/files/")) return `${basePath}${trimmed.slice(1)}`;
  return trimmed;
}

function markdownToText(markdown: string): string {
  return unescapeMarkdownPunctuation(stripImportedImageFilenameCaptions(markdown))
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripImportedImageFilenameCaptions(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let pendingImageFilenameCaption = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push(line);
      continue;
    }

    if (pendingImageFilenameCaption) {
      pendingImageFilenameCaption = false;
      if (isStandaloneImageFilename(trimmed)) continue;
    }

    kept.push(line);
    if (/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]+)")?\)$/.test(trimmed)) {
      pendingImageFilenameCaption = true;
    }
  }

  return kept.join("\n");
}

function isStandaloneImageFilename(value: string): boolean {
  const normalized = unescapeMarkdownPunctuation(value)
    .trim()
    .replace(/^`(.+)`$/, "$1")
    .trim();
  return /^[^/\\<>|?*\n]+\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(normalized);
}

function formatPricing(pricing?: BookingPricingConfig): string {
  if (!pricing?.enabled) return "Free";
  const amount = typeof pricing.suggestedAmount === "number" ? pricing.suggestedAmount : 0;
  if (amount <= 0 && pricing.allowFree) return "Free";
  const prefix = pricing.allowFlexiblePricing === false ? "" : "From ";
  // Whole amounts stay short ("€60"); anything with cents shows both digits ("€60.50").
  const shown = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return `${prefix}${currencySymbol(pricing.currency || "USD")}${shown}`;
}

function currencySymbol(currency: string): string {
  return ({ USD: "$", GBP: "£", EUR: "€", CAD: "C$", AUD: "A$", PKR: "PKR " } as Record<string, string>)[currency] || currency;
}

function filePathForHtml(url: string, basePath = "./"): string {
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  const previewAsset = url.match(
    /^\.?\/?preview\/[^/]+\/(files\/(?:logo|avatar|banner|testimonial-\d+)\.[a-z0-9]+)$/i,
  );
  if (previewAsset) return `${basePath}${previewAsset[1]}`;
  if (url.startsWith("./")) return `${basePath}${url.slice(2)}`;
  if (url.startsWith("/")) return `${basePath}${url.slice(1)}`;
  return `${basePath}${url}`;
}

function formatHref(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "#";
  if (/^(https?:|mailto:|tel:|#)/i.test(trimmed)) return trimmed;
  if (/^(?:\/|\.\.?\/)(?!\/)/.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return "#";
  if (trimmed.includes("@") && !trimmed.includes("/")) {
    return `mailto:${trimmed}`;
  }
  return `https://${trimmed}`;
}

function formatLinkHref(platform: string, value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "#";
  const normalizedPlatform = normalizeIconName(platform);
  const aliases: Record<string, string> = {
    mail: "email",
    envelope: "email",
    x: "twitter",
    xcom: "twitter",
    twitterx: "twitter",
    website: "link",
    url: "link",
  };
  const linkType = aliases[normalizedPlatform] || normalizedPlatform;
  if (linkType === "email") return trimmed.startsWith("mailto:") ? trimmed : `mailto:${trimmed}`;
  if (/^(https?:|mailto:|tel:|#)/i.test(trimmed)) return trimmed;

  const cleaned = trimmed.replace(/^@/, "").replace(/\/+$/, "");
  switch (linkType) {
    case "twitter":
      return `https://x.com/${cleaned}`;
    case "instagram":
      return `https://instagram.com/${cleaned}`;
    case "linkedin":
      return `https://linkedin.com/in/${cleaned}`;
    case "github":
      return `https://github.com/${cleaned}`;
    case "youtube":
      return `https://youtube.com/@${cleaned}`;
    case "tiktok":
      return `https://tiktok.com/@${cleaned}`;
    case "substack":
      return `https://${cleaned}.substack.com/`;
    default:
      return formatHref(trimmed);
  }
}

function getVibe(profile: Me3SiteProfile): string {
  const vibe = profile.extensions?.["me3.app/site"]?.theme || profile.links?._vibe || DEFAULT_VIBE;
  return vibe === "natural" ? "paper" : vibe;
}

function timestampForSort(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatPostDate(value?: string): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "";
  return new Intl.DateTimeFormat("en-US").format(new Date(parsed));
}

function getCollectionExcerpt(explicitExcerpt: string | undefined, source: string, limit: number): string {
  const text = explicitExcerpt?.trim() || contentToPlainText(source);
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 3)).trimEnd()}...`;
}

function contentToPlainText(value: string): string {
  if (!value) return "";
  return markdownToText(stripHtmlTags(value));
}

function plainTextFromMaybeHtml(value: string): string {
  if (!value) return "";
  const withoutMarkup = /<\/?[a-z][^>]*>/i.test(value)
    ? stripHtmlTags(value)
    : value;
  return decodeHtmlEntities(withoutMarkup).replace(/\s+/g, " ").trim();
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return value.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
    (entity, decimal: string | undefined, hex: string | undefined, name: string | undefined) => {
      if (decimal || hex) {
        const point = Number.parseInt(decimal || hex || "", hex ? 16 : 10);
        if (Number.isFinite(point) && point >= 0 && point <= 0x10ffff) {
          try {
            return String.fromCodePoint(point);
          } catch {
            return entity;
          }
        }
        return entity;
      }
      return named[(name || "").toLowerCase()] ?? entity;
    },
  );
}

function stripHtmlTags(value: string): string {
  let result = "";
  let ignoredContentTag: "script" | "style" | null = null;
  let index = 0;
  while (index < value.length) {
    if (value[index] !== "<") {
      if (!ignoredContentTag) result += value[index];
      index += 1;
      continue;
    }
    const tagEnd = findHtmlTagEnd(value, index + 1);
    if (tagEnd < 0) {
      if (!ignoredContentTag) result += value[index];
      index += 1;
      continue;
    }
    const tag = parseHtmlTag(value.slice(index + 1, tagEnd));
    if (!ignoredContentTag) {
      result += " ";
      if (!tag?.closing && (tag?.name === "script" || tag?.name === "style")) {
        ignoredContentTag = tag.name;
      }
    } else if (tag?.closing && tag.name === ignoredContentTag) {
      ignoredContentTag = null;
      result += " ";
    }
    index = tagEnd + 1;
  }
  return result;
}

export function resolveSiteSectionPaths(profile: Me3SiteProfile): SiteSectionPaths {
  const taken = new Set(
    (profile.pages || [])
      .map((page) => page.slug?.trim())
      .filter((slug): slug is string => Boolean(slug)),
  );
  const blog = ensureUniqueSectionPath(slugifySectionPath(profile.blogTitle || "", "blog"), taken);
  const shop = ensureUniqueSectionPath(slugifySectionPath(profile.shopTitle || "", "shop"), taken);
  const testimonials = ensureUniqueSectionPath(
    slugifySectionPath(profile.testimonialsTitle || "", "testimonials"), taken,
  );
  const bookings = ensureUniqueSectionPath("bookings", taken);
  return { blog, shop, testimonials, bookings };
}

function slugifySectionPath(value: string, fallback: string): string {
  const slug = slugifyAscii(value, 60);
  return slug || fallback;
}

function slugifyAscii(value: string, maximumLength: number): string {
  let slug = "";
  let separatorPending = false;
  for (const character of value.trim().toLowerCase()) {
    if (isAsciiLetter(character) || isAsciiDigit(character)) {
      if (separatorPending && slug) slug += "-";
      slug += character;
      separatorPending = false;
    } else if ((character === "-" || isAsciiWhitespace(character)) && slug) {
      separatorPending = true;
    }
  }
  return slug.slice(0, maximumLength);
}

function findHtmlTagEnd(value: string, start: number): number {
  let quote: "'" | '"' | null = null;
  for (let index = start; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === ">") return index;
  }
  return -1;
}

function parseHtmlTag(value: string): { name: string; closing: boolean } | null {
  let cursor = 0;
  while (isAsciiWhitespace(value[cursor] || "")) cursor += 1;
  const closing = value[cursor] === "/";
  if (closing) cursor += 1;
  while (isAsciiWhitespace(value[cursor] || "")) cursor += 1;
  const start = cursor;
  while (isHtmlTagNameCharacter(value[cursor] || "")) cursor += 1;
  if (cursor === start) return null;
  return { name: value.slice(start, cursor).toLowerCase(), closing };
}

function isHtmlTagNameCharacter(value: string): boolean {
  return isAsciiLetter(value) || isAsciiDigit(value) || value === "-";
}

function isAsciiLetter(value: string): boolean {
  const code = value.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(value: string): boolean {
  const code = value.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isAsciiWhitespace(value: string): boolean {
  return value === " " || value === "\t" || value === "\n" || value === "\r";
}

function ensureUniqueSectionPath(basePath: string, taken: Set<string>): string {
  let candidate = basePath;
  let counter = 1;
  while (taken.has(candidate)) {
    candidate = `${basePath}-${counter++}`;
  }
  taken.add(candidate);
  return candidate;
}

function normalizeSitePath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}

function titleFromSlug(slug: string): string {
  const leaf = slug.split("/").pop() || slug;
  return leaf
    .replace(/\.[a-z0-9]+$/i, "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

function initialsForName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  const initials = parts.map((part) => part.charAt(0).toUpperCase()).join("");
  return initials || "ME";
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function siteCssOverrides(vibe: string): string {
  return `.name{font-size:28px;line-height:1.2;margin:12px 0 6px}.location{font-size:14px;line-height:1.5}.bio{font-size:16px;line-height:1.5}.newsletter form{display:flex;flex-wrap:wrap;gap:10px;max-width:520px;margin:18px auto 10px}.newsletter input[type=email]{min-width:200px;flex:1;background:var(--bg);border:2px solid var(--border);color:var(--text);cursor:text}.newsletter input[type=email]::placeholder{color:var(--muted)}.newsletter-image{display:block;width:140px;max-width:100%;height:auto;margin:0 auto 20px;border-radius:var(--radius-md,12px)}.newsletter-honeypot{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important}.newsletter-status{min-height:1.4em;margin:8px 0 0!important;color:var(--muted);font-size:.95rem!important}.newsletter-status.is-error{color:#b42318}.newsletter button:disabled{cursor:wait;opacity:.7}.booking-widget{max-width:760px;margin:0 auto}.booking-date-picker{display:flex;flex-direction:column;align-items:stretch;gap:12px;margin:0 auto 8px;width:100%;max-width:520px}.booking-date-picker label{text-align:center;font-weight:700;color:var(--text);font-size:1.1rem}.booking-date-input-wrap{width:100%;overflow:hidden;border-radius:var(--radius);cursor:pointer}.booking-date-picker input[type=date]{display:block;width:100%;max-width:100%;min-width:0;margin:0;padding:16px 20px;border:0;border-radius:18px;background:var(--surface);color:var(--text);box-sizing:border-box;cursor:pointer;color-scheme:light;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:1.1rem}.booking-date-picker input[type=date]::-webkit-calendar-picker-indicator{cursor:pointer}.booking-date-picker input[type=date]::-webkit-date-and-time-value{text-align:left;min-width:0}.testimonials-section{padding:24px 0;margin:32px 0}.testimonials-section .section-title{font-size:18px;font-weight:700;text-align:center;margin:0 0 16px}.testimonials-carousel{overflow:hidden}.testimonials-track{display:flex;gap:12px;padding:15px;transition:transform .25s ease}.testimonials-slide{flex:0 0 85%}.testimonials-single{display:flex;justify-content:center}.carousel-dots{display:flex;justify-content:center;gap:6px;margin-top:12px}.carousel-dot{width:8px;height:8px;border-radius:999px;border:0;background:var(--border);cursor:pointer;padding:0}.carousel-dot.active{background:var(--text)}.testimonial-card{border:1px solid var(--border);border-radius:18px;background:var(--bg);padding:20px;box-shadow:0 12px 24px rgba(0,0,0,.05);margin:0;color:var(--text)}.testimonial-header{display:flex;align-items:center;gap:14px;margin-bottom:12px}.testimonial-avatar{width:52px;height:52px;border-radius:999px;object-fit:cover;border:1px solid var(--border);flex:0 0 auto}.testimonial-avatar.placeholder{display:flex;align-items:center;justify-content:center;background:var(--border);color:var(--text);font-weight:700}.testimonial-meta{flex:1;min-width:0}.testimonial-name{font-weight:700;font-size:16px;margin:0}.testimonial-handle{color:var(--muted);font-size:14px;margin:0}.testimonial-link{font-weight:700;font-size:13px;text-decoration:underline;color:var(--accent)}.testimonial-quote{font-size:16px;line-height:1.6;margin:0}@media(max-width:480px){.newsletter input[type=email]{min-width:100%}.newsletter button{width:100%}.testimonials-slide{flex-basis:100%}}${vibe === "tech" ? `body[data-vibe=tech]{font-size:14px;line-height:1.5}body[data-vibe=tech] .name{font-size:24px;line-height:1.2;font-weight:700;letter-spacing:0;margin:12px 0 4px}body[data-vibe=tech] .bio{font-size:16px}body[data-vibe=tech] .location{font-size:14px}body[data-vibe=tech] .newsletter input[type=email],body[data-vibe=tech] .booking-date-picker input[type=date]{background:#0a0a0a;border-color:#2a2a2a;color:#e0e0e0;color-scheme:dark}body[data-vibe=tech] .testimonial-card{background:#050505;border-color:#2a2a2a;border-radius:24px;box-shadow:none}body[data-vibe=tech] .testimonial-avatar.placeholder{background:#242424}body[data-vibe=tech] .testimonials-section{background:transparent}` : ""}`;
}

function paperSiteCss(): string {
  return `body[data-vibe=paper]{font-size:17px;line-height:1.65}body[data-vibe=paper] .container{border-right:1px solid var(--border);border-left:1px solid var(--border)}body[data-vibe=paper] .banner{border-bottom:1px solid var(--border);border-radius:0}body[data-vibe=paper] .avatar{border:5px double var(--surface);box-shadow:0 0 0 1px var(--border)}body[data-vibe=paper] .name,body[data-vibe=paper] .content h1,body[data-vibe=paper] .content h2,body[data-vibe=paper] .content h3,body[data-vibe=paper] .booking h2,body[data-vibe=paper] .newsletter h2,body[data-vibe=paper] .testimonials h2{font-family:"Fraunces","Iowan Old Style",Georgia,serif}body[data-vibe=paper] .name{font-size:40px;font-weight:600;letter-spacing:-.025em;line-height:1.05}body[data-vibe=paper] .location{font-size:13px;font-style:normal;letter-spacing:.12em;text-transform:uppercase}body[data-vibe=paper] .bio{max-width:470px;font-size:18px;line-height:1.65}body[data-vibe=paper] .site-navigation-home{padding:8px 0;border-top:1px solid var(--border);border-bottom:1px solid var(--border)}body[data-vibe=paper] .nav-link{border-radius:var(--radius-sm);font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}body[data-vibe=paper] .nav-link:hover{background:rgba(181,82,45,.08);color:var(--accent)}body[data-vibe=paper] .nav-link.active{background:var(--accent);color:#fffaf2}body[data-vibe=paper] .buttons{gap:10px}body[data-vibe=paper] .cta-button{border:1px solid var(--accent);border-radius:var(--radius-sm);font-size:15px;font-weight:600;letter-spacing:.02em}body[data-vibe=paper] .cta-button.primary{background:var(--accent);color:#fffaf2}body[data-vibe=paper] .cta-button.secondary,body[data-vibe=paper] .cta-button.outline{border-color:var(--accent);background:transparent;color:var(--accent)}body[data-vibe=paper] .links{gap:8px}body[data-vibe=paper] .link-item{width:44px;height:44px;border:1px solid var(--border);background:transparent}body[data-vibe=paper] .link-item:hover{border-color:var(--accent);color:var(--accent)}body[data-vibe=paper] .content{font-size:18px;line-height:1.72}body[data-vibe=paper] .content h1{font-size:42px;font-weight:600;letter-spacing:-.025em;line-height:1.08}body[data-vibe=paper] .content h2{margin-top:1.8em;font-size:30px;font-weight:600;line-height:1.15}body[data-vibe=paper] .content h3{font-size:22px;font-weight:600}body[data-vibe=paper] .content a,body[data-vibe=paper] .testimonial-link,body[data-vibe=paper] .footer a{color:var(--accent);text-decoration-color:rgba(181,82,45,.5);text-decoration-thickness:1px;text-underline-offset:3px}body[data-vibe=paper] .content blockquote{margin-left:0;border-left:3px solid var(--accent);padding-left:20px;color:var(--muted);font-family:"Fraunces","Iowan Old Style",Georgia,serif;font-size:1.12em;font-style:italic}body[data-vibe=paper] .content code{border-radius:var(--radius-sm);background:#f3e5d6}body[data-vibe=paper] .content pre,body[data-vibe=paper] .collection-card,body[data-vibe=paper] .blog-item,body[data-vibe=paper] .shop-item{border:1px solid var(--border);border-radius:var(--radius-sm);background:transparent}body[data-vibe=paper] .testimonials,body[data-vibe=paper] .booking,body[data-vibe=paper] .newsletter{border:1px solid var(--border);border-radius:var(--radius-md);background:#f8efe3}body[data-vibe=paper] .testimonial-card,body[data-vibe=paper] .booking-card,body[data-vibe=paper] input,body[data-vibe=paper] select,body[data-vibe=paper] textarea{border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);box-shadow:none}body[data-vibe=paper] .footer{border-top:1px solid var(--border);font-size:13px;letter-spacing:.04em}@media(max-width:640px){body[data-vibe=paper] .container{border-right:0;border-left:0}body[data-vibe=paper] .name{font-size:34px}body[data-vibe=paper] .content h1{font-size:36px}}`;
}

function contentImageCss(): string {
  return `
.content figure{width:fit-content;max-width:100%;margin:24px auto;text-align:center}
.content figure>img{display:block;margin:0 auto}
.content figure>figcaption,.content .tiptap-gallery figcaption{margin-top:8px;color:var(--muted);font-size:14px;line-height:1.5;text-align:center}
.content .tiptap-gallery{display:block;column-count:2;column-gap:16px;margin:24px 0}
.content .tiptap-gallery>figure,.content .tiptap-gallery>img,.content .tiptap-gallery>.content-image-trigger{width:100%;break-inside:avoid;margin:0 0 16px}
.content .tiptap-gallery>figure{margin:0 0 16px}
.content .tiptap-gallery img{display:block;width:100%;margin:0}
.content .content-image-trigger{display:flex;width:fit-content;max-width:100%;margin:16px auto;padding:0;border:0;border-radius:var(--radius-sm);background:transparent;color:inherit;cursor:zoom-in}
.content figure>.content-image-trigger,.content .tiptap-gallery>.content-image-trigger,.content .tiptap-gallery figure>.content-image-trigger{width:100%;margin:0}
.content .content-image-trigger img{display:block;margin:0}
.content .content-image-trigger:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.content-lightbox{width:100vw;max-width:none;height:100vh;height:100dvh;max-height:none;margin:0;padding:0;border:0;background:rgba(8,8,8,.97);color:#fff}
.content-lightbox::backdrop{background:rgba(8,8,8,.97)}
.content-lightbox[open]{display:block}
.content-lightbox-shell{position:relative;width:100%;height:100%}
.content-lightbox-stage{box-sizing:border-box;width:100%;height:100%;padding:64px 76px 56px;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.content-lightbox-figure{display:flex;min-height:100%;margin:0;flex-direction:column;align-items:center;justify-content:center;gap:12px}
.content-lightbox-image{display:block;max-width:100%;max-height:calc(100dvh - 150px);height:auto;object-fit:contain}
.content-lightbox-caption{max-width:720px;margin:0;color:rgba(255,255,255,.86);font-size:14px;line-height:1.5;text-align:center}
.content-lightbox-close,.content-lightbox-arrow{position:absolute;z-index:1;width:48px;height:48px;border:1px solid rgba(255,255,255,.3);border-radius:var(--radius-full);background:rgba(20,20,20,.78);color:#fff;font:inherit;cursor:pointer}
.content-lightbox-close{top:max(12px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));font-size:30px;line-height:1}
.content-lightbox-arrow{top:50%;transform:translateY(-50%);font-size:36px;line-height:1}
.content-lightbox-previous{left:max(16px,env(safe-area-inset-left))}
.content-lightbox-next{right:max(16px,env(safe-area-inset-right))}
.content-lightbox-close:hover,.content-lightbox-arrow:hover{background:rgba(48,48,48,.92)}
.content-lightbox-close:focus-visible,.content-lightbox-arrow:focus-visible{outline:3px solid #fff;outline-offset:3px}
.content-lightbox-count{position:absolute;left:50%;bottom:max(16px,env(safe-area-inset-bottom));transform:translateX(-50%);margin:0;color:rgba(255,255,255,.72);font-size:13px}
@media(max-width:520px){.content .tiptap-gallery{column-count:1}.content-lightbox-stage{padding:64px 16px 88px}.content-lightbox-image{max-height:calc(100dvh - 185px)}.content-lightbox-arrow{top:auto;bottom:max(16px,env(safe-area-inset-bottom));transform:none}.content-lightbox-previous{left:max(16px,env(safe-area-inset-left))}.content-lightbox-next{right:max(16px,env(safe-area-inset-right))}}
`;
}

function contentAudioCss(): string {
  return `
.content .content-audio{box-sizing:border-box;width:100%;max-width:100%;margin:24px 0;padding:18px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);text-align:left}
.content .content-audio figcaption{margin:0 0 12px;color:var(--text);font-size:15px;font-weight:700;line-height:1.45;text-align:left}
.content .content-audio audio{display:block;width:100%;max-width:100%}
.content .content-audio audio:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
@media(max-width:520px){.content .content-audio{padding:14px}}
`;
}

function profilePolishCss(modern = false): string {
  return `
:root{--ui-shadow-sm:0 2px 4px color-mix(in srgb,var(--text) 6%,transparent),0 6px 16px color-mix(in srgb,var(--text) 5%,transparent);--ui-shadow-md:0 4px 8px color-mix(in srgb,var(--text) 7%,transparent),0 12px 28px color-mix(in srgb,var(--text) 8%,transparent)}
${modern ? "" : "body[data-vibe=tech]{--ui-shadow-sm:0 2px 4px #0006,0 6px 16px #0004;--ui-shadow-md:0 4px 8px #0008,0 12px 28px #0006}"}
.avatar{box-shadow:var(--ui-shadow-md)}
body[data-layout=portrait] .main .profile-header{margin-top:24px}
body[data-layout=portrait] .main.no-banner .profile-header{margin-top:0}
body[data-layout=portrait] .profile-header .avatar{display:block;width:clamp(160px,48vw,220px);height:auto;aspect-ratio:1;object-fit:contain;box-sizing:border-box;border:0;border-radius:var(--radius);margin:0 auto 24px}
body[data-layout=portrait] .profile-header .name{font-size:32px;line-height:1.2}
body[data-layout=portrait] .profile-header .bio{max-width:440px;margin:12px auto 24px}
.buttons{gap:12px}
.cta-button{min-height:52px;padding:12px 18px;line-height:1.4;overflow-wrap:anywhere;box-shadow:var(--ui-shadow-sm)}
.cta-button.secondary{border:1px solid var(--text);background:var(--surface);color:var(--text);box-shadow:none}
.cta-button.outline{border-width:1px;box-shadow:none}
.collection-card,.blog-item,.shop-item{border-width:1px;box-shadow:var(--ui-shadow-sm)}
.cta-button,.link-item,.collection-card,.blog-item,.shop-item{transition:transform .18s ease,box-shadow .18s ease}
.nav-link{transition:background-color .18s ease,color .18s ease}
.link-item:focus-visible,.collection-card:focus-visible,.blog-item:focus-visible,.shop-item:focus-visible{outline:3px solid var(--accent);outline-offset:4px}
@media(hover:hover) and (pointer:fine){.cta-button:hover,.collection-card:hover,.blog-item:hover,.shop-item:hover{transform:translateY(-2px);box-shadow:var(--ui-shadow-md)}.link-item:hover{transform:translateY(-2px)}.nav-link:not(.active):hover{background:var(--border);color:var(--text)}}
@media(prefers-reduced-motion:reduce){.cta-button,.link-item,.collection-card,.blog-item,.shop-item,.nav-link{transition:none}.cta-button:hover,.link-item:hover,.collection-card:hover,.blog-item:hover,.shop-item:hover{transform:none}}
`;
}

function navigationGroupCss(): string {
  return `
.container{position:relative}
.site-menu-open{overflow:hidden}
.site-navigation{display:flex;align-items:center;min-width:0}
.site-navigation-home{justify-content:center;margin:24px 0}
.main.no-banner{padding-top:48px}
.main.no-banner:has(>.site-navigation-home:is(.site-navigation-compact,.site-navigation-overflow)){padding-top:88px}
body .site-navigation-home:is(.site-navigation-compact,.site-navigation-overflow){position:absolute;top:16px;right:16px;z-index:10;margin:0;padding:0;border:0}
.site-navigation-header{flex:1;justify-content:flex-end;min-width:0}
.site-navigation-compact{justify-content:flex-end}
.nav{align-items:center;margin:0}
.page-header{display:flex;align-items:center;justify-content:space-between;gap:16px}
.page-header .back-link{min-width:0;max-width:100%;flex:0 1 auto}
.page-header .back-link span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nav-inline{flex-wrap:nowrap;flex-shrink:0;width:max-content}
.nav-inline>.nav-link,.nav-inline .nav-group-toggle{white-space:nowrap}
.site-navigation-overflow .nav-inline{display:none}
.page-header .nav-inline{justify-content:flex-end}
.page-header .nav-link{padding:9px 12px}
.nav-group{position:relative}
.nav-group>summary{list-style:none;cursor:pointer}
.nav-group>summary::-webkit-details-marker{display:none}
.nav-group-toggle{display:flex;min-height:44px;box-sizing:border-box;align-items:center;gap:7px}
.nav-group-chevron{display:inline-flex;width:20px;height:20px;flex:0 0 20px;align-items:center;justify-content:center;transition:transform .18s ease}
.nav-group-chevron svg{display:block;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.nav-group[open] .nav-group-chevron{transform:rotate(180deg)}
.nav-submenu{position:absolute;z-index:20;top:calc(100% + 6px);left:50%;display:grid;min-width:180px;padding:7px;transform:translateX(-50%);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);box-shadow:0 12px 30px rgba(0,0,0,.12)}
.nav-submenu .nav-link{display:block;border-radius:var(--radius-sm);white-space:nowrap}
.site-menu-trigger,.site-menu-close{font:inherit;color:var(--text);cursor:pointer}
.site-menu-trigger{display:none;width:52px;height:52px;min-width:52px;min-height:52px;box-sizing:border-box;align-items:center;justify-content:center;padding:0;border:0;border-radius:var(--radius-full);background:var(--surface);box-shadow:var(--ui-shadow-md);font-weight:800}
.site-navigation-compact .site-menu-trigger,.site-navigation-overflow .site-menu-trigger{display:inline-flex}
.site-menu-icon{display:block;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.site-menu-dialog{box-sizing:border-box;width:100vw;max-width:none;height:100vh;height:100dvh;max-height:none;margin:0;padding:0;border:0;background:transparent;color:var(--text)}
.site-menu-dialog::backdrop{background:rgba(0,0,0,.42)}
.site-menu-dialog[open]{display:flex;justify-content:flex-end}
.site-menu-panel{box-sizing:border-box;width:min(88vw,360px);height:100%;overflow-y:auto;padding:20px;background:var(--surface);border:0;box-shadow:-18px 0 48px rgba(0,0,0,.16)}
.site-menu-header{display:flex;min-height:48px;align-items:center;justify-content:space-between;gap:16px;margin-bottom:18px}
.site-menu-title{font-size:1.25rem;font-weight:800}
.site-menu-close{display:inline-flex;width:44px;height:44px;align-items:center;justify-content:center;padding:0;border:0;border-radius:var(--radius-full);background:var(--border)}
.site-menu-close svg{display:block;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.site-menu-nav{display:grid;gap:4px}
.site-menu-nav>.nav-link,.site-menu-nav>.nav-group>.nav-link{width:100%;min-height:44px;box-sizing:border-box}
.site-menu-nav>.nav-link{display:flex;align-items:center}
.site-menu-nav .nav-group{width:100%}
.site-menu-nav .nav-group-toggle{justify-content:space-between}
.site-menu-nav .nav-group.active>.nav-group-toggle{background:var(--border);color:var(--text)}
.site-menu-nav .nav-submenu{position:static;width:100%;min-width:0;box-sizing:border-box;margin:4px 0 6px;padding:2px 0 2px 14px;transform:none;border:0;border-left:1px solid var(--border);border-radius:0;background:transparent;box-shadow:none}
.site-menu-nav .nav-submenu .nav-link{min-height:44px;box-sizing:border-box;white-space:normal}
.nav-link:focus-visible,.nav-group-toggle:focus-visible,.site-menu-trigger:focus-visible,.site-menu-close:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:700px){body .site-navigation-home{position:absolute;top:16px;right:16px;z-index:10;margin:0;padding:0;border:0}.main.no-banner:has(>.site-navigation-home){padding-top:88px}.site-navigation-standard .nav-inline{display:none}.site-navigation-standard .site-menu-trigger{display:inline-flex}.site-navigation-home{justify-content:flex-end}.page-header{padding:20px 20px 0}}
@media(prefers-reduced-motion:reduce){.nav-group-chevron{transition:none}}
`;
}

function bookingControlsCss(): string {
  return `
.booking-type-tablist{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin:20px 0}
.booking-type-tab{font:inherit;font-weight:800;border:1px solid var(--border);border-radius:999px;padding:10px 16px;background:var(--surface);color:var(--text);cursor:pointer}
.booking-type-tab.active{border-color:var(--text);background:var(--text);color:var(--surface)}
.booking-type-tab:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.booking-type-panel[hidden]{display:none}
.booking-card-description{font-size:.95rem;line-height:1.45}
.booking-offer-card{display:flex;flex-direction:column;box-sizing:border-box;border:2px solid var(--border);border-radius:16px;background:var(--surface);box-shadow:var(--ui-shadow-sm);overflow:hidden}
.booking-session-preview:has(.booking-offer-card:only-child){grid-template-columns:1fr}
.booking-offer-card .booking-card,.booking-offer-card .booking-card.active{border:0;background:transparent}
.booking-offer-card:has(.booking-card.active),.booking-session-preview>.booking-card.active{border-color:color-mix(in srgb,var(--accent) 70%,var(--text));background:color-mix(in srgb,var(--surface) 82%,var(--accent))}
.booking-enquire-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
.booking-enquire-list:has(.booking-card:only-child){grid-template-columns:1fr}
@media (max-width:560px){.booking-enquire-list{grid-template-columns:1fr}}
.booking-card.booking-card--enquire{box-sizing:border-box;border:1px solid var(--border);cursor:default}
.booking-card--enquire .booking-enquire{display:block;box-sizing:border-box;width:100%;margin-top:4px;text-align:center;text-decoration:none}
.booking-session-preview>.booking-card{border-width:2px;border-style:solid;box-shadow:var(--ui-shadow-sm)}
.booking-card .booking-card-selection{visibility:hidden;color:var(--text);font-size:.82rem;font-weight:800}
.booking-card.active .booking-card-selection{visibility:visible}
.booking-offer-card:has(.booking-card:focus-visible),.booking-session-preview>.booking-card:focus-visible{outline:3px solid var(--text);outline-offset:3px}
.booking-offer-link,.booking-offer-select-link{display:block;margin:0 auto 12px;color:var(--muted);font-size:.85rem;text-align:center;text-underline-offset:3px}
.booking-offer-link:focus-visible,.booking-offer-select-link:focus-visible,.booking-offer-select:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.booking-offer-select{max-width:430px;margin:0 auto;box-shadow:var(--ui-shadow-sm)}
.booking-offer-select-link{margin:-8px auto 0}
.booking-intro{max-width:36rem;margin:0 auto 24px;color:var(--muted);font-size:1.1rem;line-height:1.55}
.booking-intro p{margin:0 0 .75em}
.booking-intro p:last-child{margin-bottom:0}
.bio p{margin:0 0 .5em}
.bio p:last-child{margin-bottom:0}
.bio a,.booking-intro a{color:var(--accent);text-underline-offset:3px}
.event-booking-widget .booking-form{margin-top:18px}
.event-booking-widget .booking-submit{width:100%}
`;
}

function buildContentLightbox(): string {
  return `<dialog class="content-lightbox" data-content-lightbox aria-label="Image gallery">
    <div class="content-lightbox-shell">
      <button class="content-lightbox-close" type="button" data-lightbox-close aria-label="Close image gallery">×</button>
      <button class="content-lightbox-arrow content-lightbox-previous" type="button" data-lightbox-previous aria-label="Previous image">‹</button>
      <div class="content-lightbox-stage" data-lightbox-stage>
        <figure class="content-lightbox-figure">
          <img class="content-lightbox-image" data-lightbox-image src="" alt="">
          <figcaption class="content-lightbox-caption" data-lightbox-caption></figcaption>
        </figure>
      </div>
      <button class="content-lightbox-arrow content-lightbox-next" type="button" data-lightbox-next aria-label="Next image">›</button>
      <p class="content-lightbox-count" data-lightbox-count aria-live="polite"></p>
    </div>
  </dialog>
  <script>
    (function() {
      var dialog = document.querySelector("[data-content-lightbox]");
      if (!dialog) return;

      var galleryImage = dialog.querySelector("[data-lightbox-image]");
      var caption = dialog.querySelector("[data-lightbox-caption]");
      var count = dialog.querySelector("[data-lightbox-count]");
      var closeButton = dialog.querySelector("[data-lightbox-close]");
      var previousButton = dialog.querySelector("[data-lightbox-previous]");
      var nextButton = dialog.querySelector("[data-lightbox-next]");
      var stage = dialog.querySelector("[data-lightbox-stage]");
      var currentIndex = 0;
      var lastTrigger = null;
      var touchStartX = null;
      var images = Array.prototype.slice.call(document.querySelectorAll(".content img")).filter(function(img) {
        return !img.closest("a, .tiptap-carousel, .testimonials-section, [data-content-lightbox]");
      });

      if (!images.length || !galleryImage || !caption || !count || !closeButton || !previousButton || !nextButton) return;

      function imageCaption(img) {
        var figure = img.closest("figure");
        var figcaption = figure ? figure.querySelector("figcaption") : null;
        return figcaption ? (figcaption.textContent || "").trim() : "";
      }

      function render(index) {
        currentIndex = (index + images.length) % images.length;
        var source = images[currentIndex];
        galleryImage.src = source.currentSrc || source.src;
        galleryImage.alt = source.getAttribute("alt") || "";
        var captionText = imageCaption(source);
        caption.textContent = captionText;
        caption.hidden = !captionText;
        count.textContent = String(currentIndex + 1) + " of " + String(images.length);
        previousButton.hidden = images.length < 2;
        nextButton.hidden = images.length < 2;
        if (stage) stage.scrollTo(0, 0);
      }

      function open(index, trigger) {
        lastTrigger = trigger;
        render(index);
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
        closeButton.focus();
      }

      function close() {
        if (typeof dialog.close === "function" && dialog.open) dialog.close();
        else {
          dialog.removeAttribute("open");
          if (lastTrigger) lastTrigger.focus();
        }
      }

      images.forEach(function(img, index) {
        if (!img.parentNode) return;
        var trigger = document.createElement("button");
        var label = imageCaption(img) || img.getAttribute("alt") || "image";
        trigger.type = "button";
        trigger.className = "content-image-trigger";
        trigger.setAttribute("aria-label", "Open " + label + " in gallery, image " + String(index + 1) + " of " + String(images.length));
        img.parentNode.insertBefore(trigger, img);
        trigger.appendChild(img);
        trigger.addEventListener("click", function() { open(index, trigger); });
      });

      closeButton.addEventListener("click", close);
      previousButton.addEventListener("click", function() { render(currentIndex - 1); });
      nextButton.addEventListener("click", function() { render(currentIndex + 1); });
      dialog.addEventListener("click", function(event) { if (event.target === dialog) close(); });
      dialog.addEventListener("close", function() { if (lastTrigger) lastTrigger.focus(); });
      dialog.addEventListener("cancel", function(event) { event.preventDefault(); close(); });
      dialog.addEventListener("keydown", function(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        } else if (event.key === "ArrowLeft" && images.length > 1) {
          event.preventDefault();
          render(currentIndex - 1);
        } else if (event.key === "ArrowRight" && images.length > 1) {
          event.preventDefault();
          render(currentIndex + 1);
        }
      });

      if (stage) {
        stage.addEventListener("touchstart", function(event) {
          touchStartX = event.touches.length ? event.touches[0].clientX : null;
        }, { passive: true });
        stage.addEventListener("touchend", function(event) {
          var startX = touchStartX;
          touchStartX = null;
          if (startX === null || !event.changedTouches.length || images.length < 2) return;
          var delta = event.changedTouches[0].clientX - startX;
          if (Math.abs(delta) < 50) return;
          render(currentIndex + (delta < 0 ? 1 : -1));
        }, { passive: true });
      }
    })();
  </script>`;
}

function siteCss(vibe: string, accentOverride?: string): string {
  const theme = siteThemeTokens(vibe, accentOverride);
  return `:root{--bg:${theme.bg};--surface:${theme.surface};--text:${theme.text};--muted:${theme.muted};--border:${theme.border};--accent:${theme.accent};--radius-sm:8px;--radius-md:12px;--radius:16px;--radius-full:9999px;--font:${theme.font};--mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font);line-height:1.55}.container{width:min(640px,100%);margin:0 auto;min-height:100vh;background:var(--surface)}.banner{position:relative;height:190px;overflow:hidden;border-radius:0 0 var(--radius) var(--radius);background:#ddd}.banner img{width:100%;height:100%;object-fit:cover;display:block}.link-icon svg{width:28px;height:28px}.btn-icon svg{width:16px;height:16px}.btn-icon{display:inline-flex;align-items:center;justify-content:center;line-height:1}.main{padding:0 32px 36px}.profile-header{text-align:center;margin-top:-56px;position:relative}.banner+.main .profile-header{margin-top:-56px}.avatar{width:120px;height:120px;border-radius:999px;object-fit:cover;border:5px solid var(--surface);background:var(--surface)}.name{font-size:clamp(2rem,7vw,3rem);line-height:1.05;margin:22px 0 8px;font-weight:800;letter-spacing:0}.location,.bio{color:var(--muted);margin:8px auto;max-width:38rem}.nav{display:flex;gap:8px;justify-content:center;margin:28px 0 24px;flex-wrap:wrap}.nav-link{border-radius:var(--radius-full);padding:9px 16px;text-decoration:none;color:var(--muted);font-weight:700}.nav-link.active{background:var(--text);color:var(--surface)}.buttons{display:grid;gap:8px;margin:20px 0}.cta-button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:6px 16px;box-sizing:border-box;border-radius:var(--radius-md);text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0;background:var(--accent);color:${theme.accentText}}.cta-button.primary{background:var(--accent);color:${theme.accentText}}.cta-button.secondary{background:var(--text);color:var(--surface)}.cta-button.outline{background:transparent;color:var(--text);border:2px solid var(--text)}.links{display:flex;justify-content:center;align-items:center;gap:16px;flex-wrap:wrap;margin:22px 0}.link-item{width:56px;height:56px;border-radius:999px;display:grid;place-items:center;color:var(--text);background:rgba(0,0,0,.06);padding:0;line-height:1}.link-label{display:none}.testimonials,.booking,.newsletter{margin:32px 0;padding:40px 48px;border-radius:24px;background:var(--border)}.booking,.newsletter{text-align:center}.booking h2,.newsletter h2,.testimonials h2{margin:0 0 14px;line-height:1.2}.booking>p,.newsletter>p{max-width:36rem;margin:0 auto 24px;color:var(--muted);font-size:1.1rem;line-height:1.55}.booking-subtitle{font-size:1.1rem;margin:22px 0 18px}.booking-session-preview{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0 24px}.booking-session-preview:has(.booking-card:only-child){grid-template-columns:1fr}.booking-card{font:inherit;color:inherit;width:100%;border:0;border-radius:16px;padding:16px;margin:0;display:grid;gap:8px;text-align:left;background:transparent;cursor:pointer}.booking-card.active{border:2px solid var(--text);background:var(--surface)}.booking-card span,.booking-card small{color:var(--muted)}.booking-widget{display:grid;gap:18px;max-width:760px;margin:0 auto}.booking-form{display:none;gap:16px;margin:8px auto 0;text-align:left;max-width:520px;width:100%}.booking-form.is-visible{display:grid}.booking-actions{display:grid;grid-template-columns:minmax(120px,1fr) minmax(180px,2fr);gap:16px}.booking-back,.booking-submit{font:inherit;font-weight:800;border:0;border-radius:18px;padding:18px 22px;cursor:pointer}.booking-back{background:var(--surface);color:var(--text)}.booking-submit{background:var(--accent);color:${theme.accentText}}.booking-status{min-height:1.4em;color:var(--muted);margin:0}.booking-status.is-error{color:#b42318}.booking-timezone,.booking-empty-times{color:var(--muted);font-size:1rem;margin:8px 0 0}.booking-selected-time{padding:18px 22px;border-radius:18px;background:var(--surface);text-align:center;font-weight:800;font-size:1.1rem}.booking label{display:grid;gap:8px;color:var(--muted);text-align:left}.booking-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;justify-content:center;max-width:520px;margin:0 auto}.booking-slot{font:inherit;border:0;border-radius:14px;background:var(--surface);color:inherit;min-height:44px;padding:10px 8px;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:.95rem}.booking-slot:disabled{opacity:.45;cursor:not-allowed}.booking-slot.active{outline:2px solid var(--text);outline-offset:0;background:var(--surface)}.cta-button:focus-visible,.booking-card:focus-visible,.booking-slot:focus-visible,.newsletter button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}input,select,textarea{font:inherit;padding:18px 22px;border:0;border-radius:18px;background:var(--surface);color:inherit;box-sizing:border-box;width:100%}input::placeholder,textarea::placeholder{color:var(--muted);font-weight:700}textarea{resize:vertical}.booking-note{font-style:italic;color:var(--muted);text-align:center}.pay-choice{display:grid;gap:8px;margin:0;padding:0;border:0;min-width:0}.pay-choice[hidden]{display:none}.pay-choice legend{margin:0 0 8px;padding:0;font-weight:700}.pay-choice label{display:flex;align-items:flex-start;gap:10px;min-height:48px;padding:12px 14px;border:1px solid var(--border);border-radius:14px;cursor:pointer;text-align:left}.pay-choice label:has(input:checked){border-color:var(--text)}.pay-choice input{flex:0 0 auto;width:18px;height:18px;margin:3px 0 0;accent-color:var(--accent)}.pay-choice strong,.pay-choice small{display:block}.pay-choice small{color:var(--muted);font-size:.9rem;line-height:1.4}.booking-payment-later{margin:0;padding:14px 16px;border:1px solid var(--text);border-radius:14px;color:var(--text);font-size:.95rem;line-height:1.5;text-align:left}.testimonial-list{display:grid;gap:16px}.testimonials h2{text-align:center}.testimonial-card{display:grid;gap:20px;padding:24px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--text);margin:0}.testimonial-card__person{display:flex;align-items:center;gap:14px}.testimonial-card__avatar{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;flex:0 0 auto;border-radius:999px;background:rgba(0,0,0,.08);color:var(--text);font-weight:800;object-fit:cover}.testimonial-card__meta{display:grid;gap:2px;min-width:0}.testimonial-card__name{color:var(--text)}.testimonial-card__handle{color:var(--muted);font-size:.9rem}.testimonial-link{margin-left:auto;color:var(--accent);font-weight:700}.testimonial-card__quote{font-size:1.05rem;line-height:1.55;margin:0}.newsletter form{display:flex;gap:10px;max-width:520px;margin:18px auto 10px}.newsletter input{min-width:0;flex:1}.newsletter button{font:inherit;font-weight:800;min-height:48px;border:0;border-radius:var(--radius-md);background:var(--accent);color:${theme.accentText};padding:12px 22px;cursor:pointer}.footer{text-align:center;color:var(--muted);padding:24px 32px}.footer a{color:inherit}.page-header{padding:28px 32px 0}.back-link{display:inline-flex;align-items:center;gap:10px;color:inherit;text-decoration:none;font-weight:800}.avatar-small{width:42px;height:42px;border-radius:999px;object-fit:cover}.content{margin:32px 0;padding:0 32px 32px;background:transparent;border-radius:0}.content h1{font-size:2.2rem;line-height:1.1;margin-top:0}.content img{max-width:100%;height:auto}.content blockquote{margin:24px 0;padding:2px 0 2px 20px;border-left:3px solid var(--accent);color:var(--muted)}.content blockquote p{margin:.6em 0}.collection-list,.blog-items,.shop-items{display:grid;gap:12px}.collection-card,.blog-item,.shop-item{display:grid;gap:8px;text-decoration:none;color:inherit;padding:18px;border:2px solid var(--border);border-radius:var(--radius-md);background:transparent}.blog-item-title,.shop-item-title{font-weight:800;color:var(--text);line-height:1.25}.blog-item-date,.shop-item-price,.blog-item-excerpt,.shop-item-excerpt{color:var(--muted);line-height:1.45}.post-type{display:inline-flex;margin-left:8px;padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.08);font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;vertical-align:middle}@media (max-width:560px){.main{padding:0 20px 28px}.testimonials,.booking,.newsletter{padding:28px}.newsletter form{display:grid}.booking-slots{grid-template-columns:repeat(2,minmax(0,1fr))}.booking-actions{grid-template-columns:1fr}}${vibe === "tech" ? `:root{--radius-sm:0;--radius-md:0;--radius:0}.name{text-transform:lowercase;font-family:var(--font)}.name:before{content:"> ";color:var(--accent)}.banner{border-radius:0}.nav-link{border-radius:0}.nav-link.active{background:var(--text);color:#111}.links{background:#242424;padding:16px}.link-item{border-radius:0;background:transparent}.booking,.newsletter{background:#242424}.content{background:transparent}.testimonials{background:transparent;padding-left:0;padding-right:0}.testimonial-card{background:#050505;border-color:#2a2a2a;border-radius:24px}.testimonial-card__avatar{background:#242424}.booking-card{background:#050505}.booking-slot.active{background:#050505}.cta-button{border-radius:0}` : ""}`;
}

function siteThemeTokens(vibe: string, accentOverride?: string): {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  accentText: string;
  font: string;
} {
  if (vibe === "tech") {
    return {
      bg: "#0a0a0a",
      surface: "#0a0a0a",
      text: "#e0e0e0",
      muted: "#8f8f8f",
      border: "#2a2a2a",
      accent: accentOverride || "#00ff88",
      accentText: "#050505",
      font: '"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
    };
  }

  if (vibe === "paper") {
    return {
      bg: "#efe5d7",
      surface: "#fffaf2",
      text: "#2b211b",
      muted: "#6f6258",
      border: "#d8c8b6",
      accent: accentOverride || "#b5522d",
      accentText: "#fffaf2",
      font: '"Newsreader","Iowan Old Style","Palatino Linotype",serif',
    };
  }

  if (vibe === "me3") {
    return {
      bg: "#ffffff",
      surface: "#ffffff",
      text: "#232428",
      muted: "#5d6368",
      border: "rgba(35,36,40,.12)",
      accent: accentOverride || "#3d9b7c",
      accentText: "#ffffff",
      font: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
    };
  }

  return {
    bg: "#faf8f5",
    surface: "#fff",
    text: "#2d2a26",
    muted: "#6b6560",
    border: "#e8e4df",
    accent: accentOverride || "#2d2a26",
    accentText: "#faf8f5",
    font: 'Georgia,"Times New Roman",serif',
  };
}
