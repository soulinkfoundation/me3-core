import { describe, expect, it } from "vitest";
import { generateSiteHtml } from "./index";

describe("site generator", () => {
  it("renders offer dropdowns, per-offer hours, and linked detail pages", async () => {
    const files = await generateSiteHtml({
      name: "Alex", handle: "alex",
      pages: [{ slug: "alignment", title: "Alignment", file: "alignment.md" }],
      intents: { book: {
        enabled: true, offerDisplayMode: "dropdown",
        availability: { timezone: "America/New_York", windows: { monday: ["09:00-17:00"] } },
        offers: [
          { id: "alignment", title: "Alignment", duration: 45, pageSlug: "alignment", availability: { windows: { monday: ["19:00-21:00"] } } },
          { id: "calm", title: "Calm", duration: 30 },
        ],
      } },
    } as any, [{ name: "alignment.md", content: "Details" }]);
    const html = files["index.html"];
    expect(html).toContain('data-booking-offer-select');
    expect(html).not.toContain('<label for="booking-offer-select"');
    expect(html).toContain('href="./alignment"');
    expect(html).toContain('Learn more about this offer');
    expect(html).toContain('"monday":["19:00-21:00"]');
    expect(html).toContain('"monday":["09:00-17:00"]');
    for (const [, script] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      if (script.trim().startsWith("{")) continue;
      expect(() => new Function(script)).not.toThrow();
    }

    const cards = await generateSiteHtml({
      name: "Alex", handle: "alex",
      pages: [{ slug: "alignment", title: "Alignment", file: "alignment.md" }],
      intents: { book: { enabled: true, offers: [{ id: "alignment", title: "Alignment", pageSlug: "alignment" }] } },
    } as any, [{ name: "alignment.md", content: "Details" }]);
    expect(cards["index.html"]).toMatch(/class="booking-offer-card"><button[\s\S]*?<\/button><a class="booking-offer-link" href="\.\/alignment">Learn more about this offer<\/a><\/div>/);
  });
  it.each(["card", "split", "cover", "minimal"] as const)("renders the %s layout with one header and no sticky mobile action bar", async (layout) => {
    const files = await generateSiteHtml({
      name: "Alex",
      avatar: "./files/avatar.jpg",
      banner: "./files/banner.jpg",
      pages: [{ slug: "about", title: "About", file: "about.md" }],
      buttons: [{ text: "Contact", url: "https://example.com" }],
      links: { instagram: "https://instagram.com/alex" },
      extensions: { "me3.app/site": { layout, theme: "meadow", colorMode: "dark" } },
    }, [{ name: "about.md", content: "About Alex" }]);
    const home = files["index.html"];
    const about = files["about.html"];
    expect(home).toContain(`data-layout="${layout}"`);
    expect(home).toContain(`site-hero--${layout}`);
    expect(home.match(/class="site-topbar"/g)).toHaveLength(1);
    expect(about.match(/class="site-topbar"/g)).toHaveLength(1);
    expect(home).not.toContain('class="site-action-dock"');
    expect(home).toContain("@media(max-width:760px)");
    // Social links sit in the hero in every layout, including over the cover photo.
    const hero = home.match(/<section class="site-hero[\s\S]*?<\/section>/)?.[0] || "";
    expect(hero).toContain('aria-label="Instagram"');
    expect(home).not.toContain("site-cover-links");
    // The header's shadow follows the page's scroll state.
    expect(home).toContain("is-scrolled");
    expect(about).toContain("Work with me");
  });

  it("shows the logo alone in the top bar, or the name when there is no logo", async () => {
    const base = { name: "Alex", avatar: "./files/avatar.jpg", extensions: { "me3.app/site": { layout: "card" as const } } };
    const withLogo = await generateSiteHtml({ ...base, logo: "./files/logo.png" }, []);
    const avatarOnly = await generateSiteHtml(base, []);
    const identity = (html: string) => html.match(/<a class="site-topbar__identity"[^>]*>(.*?)<\/a>/)?.[1];
    expect(identity(withLogo["index.html"])).toBe('<img class="site-topbar__logo" src="./files/logo.png" alt="Alex">');
    expect(identity(avatarOnly["index.html"])).toBe("<span>Alex</span>");
  });

  it("shows the owner's initials where the photo goes until they add one", async () => {
    const base = { name: "Sam Rivera", extensions: { "me3.app/site": { layout: "card" as const } } };
    const noPhoto = (await generateSiteHtml(base, []))["index.html"];
    const withPhoto = (await generateSiteHtml({ ...base, avatar: "./files/avatar.jpg" }, []))["index.html"];
    expect(noPhoto).toContain('<span class="site-hero__avatar site-hero__avatar--initials" aria-hidden="true">SR</span>');
    expect(withPhoto).toContain('<img class="site-hero__avatar" src="./files/avatar.jpg"');
    expect(withPhoto).not.toContain('class="site-hero__avatar site-hero__avatar--initials"');
    const split = (await generateSiteHtml({ ...base, extensions: { "me3.app/site": { layout: "split" as const } } }, []))["index.html"];
    expect(split).toContain('<div class="site-hero__portrait"><span class="site-hero__avatar site-hero__avatar--initials"');
  });

  it.each(["warm", "paper", "meadow", "me3", "tech"] as const)("renders %s with light and dark tokens and a visitor switch", async (theme) => {
    const files = await generateSiteHtml({ name: "Alex", handle: "alex", extensions: { "me3.app/site": { theme, colorMode: "auto", visitorThemeToggle: true } } }, []);
    const html = files["index.html"];
    expect(html).toContain('data-site-theme-toggle');
    expect(html).toContain('Switch to dark mode');
    expect(html).toContain('me3:site-theme:alex');
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('html[data-color-mode=dark]');
    expect(html).not.toContain('class="site-action-dock"');
    expect(html).not.toContain(`body[data-vibe=${theme}]`);
    expect(html.indexOf("document.documentElement.dataset.colorMode")).toBeLessThan(html.indexOf("<style>"));
  });

  it("honors an owner's choice to hide the visitor switch", async () => {
    const files = await generateSiteHtml({ name: "Alex", extensions: { "me3.app/site": { theme: "meadow", colorMode: "dark", visitorThemeToggle: false } } }, []);
    expect(files["index.html"]).not.toContain("data-site-theme-toggle");
    expect(files["index.html"]).toContain("var mode=saved==='light'||saved==='dark'?saved:\"dark\"");
  });

  it("renders the themed booking day strip instead of a native date field", async () => {
    const files = await generateSiteHtml({
      name: "Alex", handle: "alex",
      extensions: { "me3.app/site": { layout: "card", theme: "warm", sections: [{ id: "booking", visible: true }] } },
      intents: { book: { enabled: true, offers: [{ id: "intro", title: "Intro call", duration: 30 }], availability: { timezone: "Europe/Dublin", windows: { monday: ["09:00-12:00"] } } } },
    }, []);
    const html = files["index.html"];
    expect(html).toContain('data-booking-day-strip role="group"');
    expect(html).toContain('name="localDate" type="hidden"');
    expect(html).not.toContain('type="date"');
    expect(html).toContain("Europe/Dublin");
    expect(html).toContain("for(var i=0;i<14;i++)");
    expect(html).toContain("offer().windows[weekday]");
  });

  it("shows when, where, photo and button wording on offer cards across booking kinds", async () => {
    const files = await generateSiteHtml({
      name: "Maya", handle: "maya",
      extensions: { "me3.app/site": { sections: [{ id: "offers", visible: true }] } },
      intents: { book: {
        enabled: true,
        bookingTypes: [
          { id: "one_to_one", type: "one_to_one", offers: [{ id: "massage", title: "Sports massage", duration: 60, image: "./files/content/massage.jpg", location: { mode: "in_person", place: "Clifton, Bristol" } }] },
          { id: "class", type: "class", classes: [{ id: "flow", title: "Thursday flow", duration: 60, recurrence: { frequency: "weekly", weekday: "thursday", startTime: "19:00" }, capacity: 12, location: { mode: "online", place: "" } }] },
          { id: "retreat", type: "retreat", retreats: [
            { id: "workshop", title: "Yoga for Runners", startDate: "2026-11-21", startTime: "10:00", endDate: "2026-11-21", endTime: "12:00", buttonLabel: "Reserve your mat" },
            { id: "dartmoor", title: "Dartmoor retreat", startDate: "2027-03-13", startTime: "16:00", endDate: "2027-03-15", endTime: "14:00", durationDays: 2 },
          ] },
        ],
      } },
    } as any, []);
    const home = files["index.html"];
    expect(home).toContain('class="site-offer__image" src="./files/content/massage.jpg"');
    expect(home).toContain("<span>Clifton, Bristol</span>");
    expect(home).toContain("<span>60 min</span>");
    expect(home).toContain("<span>Thursdays 19:00</span>");
    expect(home).toContain("<span>12 places</span>");
    expect(home).toContain("<span>Online</span>");
    expect(home).not.toContain("site-offer__place");
    expect(home).toContain("<span>21 Nov, 10:00–12:00</span>");
    expect(home).toContain("<span>13–15 Mar</span>");
    expect(home).toContain('data-offer-book-type="retreat" data-offer-book="0" aria-label="Reserve your mat: Yoga for Runners">Reserve your mat</button>');
    expect(home).toContain('data-offer-book-type="retreat" data-offer-book="1"');
    expect(home).not.toContain("30 min</span><span>Free</span><span>");
    expect(home).toContain(">Book a session</a>");
  });

  it("tells the visitor an undated workshop cannot be booked online, and survives a non-JSON answer", async () => {
    const files = await generateSiteHtml({
      name: "Erum", handle: "erum",
      extensions: { "me3.app/site": { sections: [{ id: "booking", visible: true }] } },
      intents: { book: {
        enabled: true,
        bookingTypes: [{ id: "retreat", type: "retreat", retreats: [{ id: "retreat", title: "Invite Me", durationDays: 1, capacity: 12 }] }],
      } },
    } as any, []);
    const home = files["index.html"];
    const script = home.slice(home.indexOf("function loadAvailability"));
    const guard = script.indexOf("config.bookingType==='retreat'&&!selected.startDate");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(script.indexOf("fetch(endpoint"));
    expect(script).toContain("Dates for this have not been set yet, so it cannot be booked online.");
    expect(script).not.toContain("response.json().then(");
  });

  it("gives offers their own page on the Business plan and links to it", async () => {
    const profile = {
      name: "Maya", handle: "maya",
      pages: [{ slug: "about", title: "About", file: "about.md" }],
      extensions: { "me3.app/site": { sections: [{ id: "offers", visible: true }] } },
      intents: { book: {
        enabled: true,
        offers: [{ id: "massage", title: "Sports massage", pageSlug: "about" }],
        bookingTypes: [
          { id: "one_to_one", type: "one_to_one", offers: [{ id: "massage", title: "Sports massage", duration: 60, pageSlug: "about" }] },
          { id: "retreat", type: "retreat", retreats: [
            { id: "workshop", title: "Yoga for Runners", description: "Bring a mat.", startDate: "2026-11-21", startTime: "10:00", endDate: "2026-11-21", endTime: "12:00", capacity: 12, image: "./files/content/yoga.jpg", location: { mode: "in_person", place: "St Werburghs, Bristol" }, buttonLabel: "Reserve a mat", pageSlug: "yoga-for-runners" },
            { id: "dup", title: "Same slug", startDate: "2027-03-13", pageSlug: "yoga-for-runners" },
            { id: "reserved", title: "Reserved slug", startDate: "2027-03-14", pageSlug: "shop" },
          ] },
        ],
      } },
    } as any;
    const files = await generateSiteHtml(profile, [{ name: "about.md", content: "About me" }], { offerPagesEnabled: true });
    const page = files["yoga-for-runners.html"];
    expect(page).toContain("<span>St Werburghs, Bristol</span>");
    expect(page).toContain("<h1>Yoga for Runners</h1>");
    expect(page).toContain("<span>21 Nov, 10:00–12:00</span>");
    expect(page).toContain('class="offer-page__image" src="./files/content/yoga.jpg"');
    expect(page).toContain('href="#booking">Reserve a mat</a>');
    expect(page).toContain('id="booking"');
    expect(page).not.toContain("Same slug");
    expect(files["shop.html"]).toBeUndefined();
    expect(Object.keys(files).filter((name) => name.startsWith("yoga"))).toEqual(["yoga-for-runners.html"]);
    const home = files["index.html"];
    expect(home).toContain('href="./yoga-for-runners" aria-label="More about Yoga for Runners">More →</a>');
    expect(home).toContain('href="./about" aria-label="More about Sports massage"');
    expect(home.match(/More →/g)).toHaveLength(2);

    const locked = await generateSiteHtml(profile, [{ name: "about.md", content: "About me" }]);
    expect(locked["yoga-for-runners.html"]).toBeUndefined();
    expect(locked["index.html"]).not.toContain("./yoga-for-runners");
    expect(locked["index.html"]).toContain('href="./about" aria-label="More about Sports massage"');
  });

  it("orders visible home sections while keeping booking blocks on content pages", async () => {
    const files = await generateSiteHtml({
      name: "Alex",
      posts: [1, 2, 3, 4].map((number) => ({ slug: `post-${number}`, title: `Post ${number}`, file: `post-${number}.md`, publishedAt: `2026-09-0${number}` })),
      pages: [{ slug: "about", title: "About", file: "about.md" }],
      intents: { book: { enabled: true, offers: [{ id: "intro", title: "Intro call" }] } },
      extensions: { "me3.app/site": { sections: [
        { id: "writing", visible: true }, { id: "booking", visible: false }, { id: "offers", visible: true },
      ] } },
    }, [{ name: "about.md", content: '<div data-me3-site-block="booking"></div>' }]);
    const home = files["index.html"];
    expect(home.indexOf('class="site-writing"')).toBeLessThan(home.indexOf('class="site-offers"'));
    expect(home).toContain("Post 4");
    expect(home).not.toContain("Post 1");
    expect(home).toContain('class="site-offer-booking" hidden');
    expect(files["about.html"]).toContain('id="booking"');
  });

  it("shows an offer once on the home page: offer cards replace the separate booking block", async () => {
    const book = { enabled: true, offers: [{ id: "intro", title: "Intro call" }] };
    const both = (await generateSiteHtml({
      name: "Alex", intents: { book },
      extensions: { "me3.app/site": { sections: [{ id: "offers", visible: true }, { id: "booking", visible: true }] } },
    }, []))["index.html"];
    expect(both).toContain('class="site-offer-booking" hidden');
    expect(both.match(/id="booking"/g)).toHaveLength(1);

    const bookingOnly = (await generateSiteHtml({
      name: "Alex", intents: { book },
      extensions: { "me3.app/site": { sections: [{ id: "offers", visible: false }, { id: "booking", visible: true }] } },
    }, []))["index.html"];
    expect(bookingOnly).not.toContain('class="site-offers"');
    expect(bookingOnly).toContain('id="booking"');
  });

  it("shows post images in latest writing and skips missing dates", async () => {
    const files = await generateSiteHtml({
      name: "Alex",
      posts: [
        { slug: "with-image", title: "With image", file: "with-image.md", publishedAt: "2026-09-02" },
        { slug: "no-date", title: "No date", file: "no-date.md" },
      ],
      extensions: { "me3.app/site": { sections: [{ id: "writing", visible: true }] } },
    }, [
      { name: "with-image.md", content: "![Cover](/files/cover.jpg)\n\nHello" },
      { name: "no-date.md", content: "Just words" },
    ]);
    const home = files["index.html"];
    expect(home).toContain('<img class="site-writing-row__image" src="./files/cover.jpg"');
    expect(home).toMatch(/No date<\/strong><\/span><\/a>/);
    expect(home).not.toContain("<time></time>");
  });

  it.each([
    ["classic", true], ["classic", false],
    ["portrait", true], ["portrait", false],
  ])("places homepage navigation after the bio for %s (banner: %s)", async (layout, withBanner) => {
    const output = await generateSiteHtml({
      name: "Profile",
      bio: "A short introduction.",
      banner: withBanner ? "./files/banner.jpg" : undefined,
      links: { _layout: String(layout) },
      pages: [{ slug: "about", title: "About" }],
      buttons: [{ text: "Get in touch", url: "https://example.com" }],
    }, []);
    const html = output["index.html"];
    const nav = html.indexOf('<div class="site-navigation');
    expect(nav).toBeGreaterThan(html.indexOf('<div class="bio">'));
    expect(nav).toBeLessThan(html.indexOf('<div class="buttons">'));
    if (withBanner) expect(html.indexOf('<div class="banner">')).toBeLessThan(nav);
  });

  it("safely renders rich HTML in public bios and booking introductions", async () => {
    const files = await generateSiteHtml(
      {
        name: "Rich text profile",
        bio: '<p><strong>Bold</strong> and <em>clear</em>. <a href="/about">About me</a> <a href="javascript:alert(3)">unsafe</a></p><img src=x onerror="alert(1)"><script>alert(2)</script>',
        intents: {
          book: {
            enabled: true,
            title: "Book a session",
            description: '<p>Ask a <em>question</em> or <a href="https://example.com">read more</a>.</p>',
            offers: [{ id: "intro", title: "Intro call", duration: 30 }],
            availability: {
              timezone: "UTC",
              windows: { monday: ["09:00-17:00"] },
            },
          },
        },
      },
      [],
    );

    const html = files["index.html"];
    expect(html).toContain('<div class="bio"><p><strong>Bold</strong> and <em>clear</em>. <a href="/about">About me</a> unsafe</p>');
    expect(html).toContain('<div class="booking-intro"><p>Ask a <em>question</em> or <a href="https://example.com" target="_blank" rel="noopener noreferrer">read more</a>.</p></div>');
    expect(html).not.toContain("onerror=");
    expect(html).not.toContain("<script>alert(2)</script>");
    expect(html).not.toContain('href="javascript:');
  });

  it.each(["warm", "me3", "paper", "tech"])("renders Portrait with unchanged image sources in the %s vibe", async (vibe) => {
    const profile = {
      name: "Portrait profile",
      avatar: "./files/avatar.jpg",
      banner: "./files/banner.jpg",
      links: { _vibe: vibe, _layout: "portrait" },
      pages: [{ slug: "about", title: "About", file: "about.md" }],
    };
    const output = await generateSiteHtml(profile, [{ name: "about.md", content: "# About" }]);
    expect(output["index.html"]).toContain('data-layout="portrait"');
    expect(output["index.html"]).toContain('src="./files/avatar.jpg"');
    expect(output["index.html"]).toContain('src="./files/banner.jpg"');
    expect(output["about.html"]).toContain('<h1>About</h1>');
    const withoutImages = await generateSiteHtml({ name: "Portrait profile", links: profile.links }, []);
    expect(withoutImages["index.html"]).toContain('class="main no-banner"');
    expect(withoutImages["index.html"]).not.toContain('<img class="avatar"');
  });

  it.each([undefined, "classic", "unknown"])("defaults layout %s to Classic", async (layout) => {
    const output = await generateSiteHtml({ name: "Classic profile", links: { _layout: layout } }, []);
    expect(output["index.html"]).toContain('data-layout="classic"');
  });

  it("generates profile HTML without publishing the private source document", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "test site",
        handle: "test",
        bio: "A generated ME3 site.",
        avatar: "./files/avatar.jpg",
        banner: "./files/banner.jpg",
        links: { _vibe: "tech" },
        buttons: [{ text: "Join my course", url: "https://example.com/course" }],
        pages: [{ slug: "about", title: "About", file: "about.md" }],
      },
      [{ name: "about.md", content: "# About\n\nGenerated from markdown." }],
    );

    expect(files["index.html"]).toContain('body data-vibe="tech"');
    expect(files["index.html"]).toContain('src="./files/avatar.jpg"');
    expect(files["index.html"]).toContain("Join my course");
    expect(files["about.html"]).toContain("Generated from markdown.");
    expect(files["me.json"]).toBeUndefined();
  });

  it("allows the full profile name in content-page headers", async () => {
    const files = await generateSiteHtml(
      {
        name: "Kieran Butler",
        pages: [{ slug: "about", title: "About", file: "about.md" }],
      },
      [{ name: "about.md", content: "About" }],
    );

    expect(files["about.html"]).toContain("<span>Kieran Butler</span>");
    expect(files["about.html"]).toContain(
      ".page-header .back-link{min-width:0;max-width:100%;flex:0 1 auto}",
    );
  });

  it("renders one-level navigation groups without changing page URLs", async () => {
    const files = await generateSiteHtml(
      {
        name: "Grouped Site",
        pages: [
          {
            slug: "about",
            title: "About",
            file: "about.md",
          },
          {
            slug: "private-sessions",
            title: "Private Sessions",
            file: "private-sessions.md",
            navigationGroup: "Services",
          },
          {
            slug: "monthly-events",
            title: "Monthly Events",
            file: "monthly-events.md",
            navigationGroup: "Services",
          },
        ],
      },
      [
        { name: "about.md", content: "About" },
        { name: "private-sessions.md", content: "Sessions" },
        { name: "monthly-events.md", content: "Events" },
      ],
    );

    expect(files["index.html"].match(/<details class="nav-group/g)).toHaveLength(2);
    expect(files["index.html"]).toContain(
      '<summary class="nav-link nav-group-toggle">Services',
    );
    expect(files["index.html"]).toContain(
      '<svg viewBox="0 0 20 20" focusable="false">',
    );
    expect(files["index.html"]).toContain('href="./private-sessions"');
    expect(files["index.html"]).toContain('href="./monthly-events"');
    expect(files["index.html"]).toContain('href="./about"');
    expect(files["private-sessions.html"]).toContain(
      'class="nav-group active"',
    );
    expect(files["private-sessions.html"]).toContain(
      'class="nav-link active">Private Sessions</a>',
    );
    expect(files["private-sessions.html"]).toContain(
      '<details class="nav-group active" open>',
    );
  });

  it("offers an accessible drawer on every page when navigation exceeds four items", async () => {
    const files = await generateSiteHtml(
      {
        name: "Compact Site",
        avatar: "./files/avatar.jpg",
        pages: ["about", "classes", "events", "contact"].map((slug) => ({
          slug, title: slug, file: `${slug}.md`,
        })),
      },
      [{ name: "about.md", content: "About" }],
    );

    expect(files["index.html"]).toContain(
      'body data-vibe="warm" data-navigation-style="compact"',
    );
    expect(files["index.html"]).toContain(
      'class="site-navigation site-navigation-home site-navigation-compact"',
    );
    expect(files["index.html"]).not.toContain('class="nav nav-inline"');
    expect(files["index.html"]).toContain(
      'class="site-menu-trigger" type="button" data-site-menu-open aria-label="Open menu"',
    );
    expect(files["index.html"]).not.toContain('<span>Menu</span>');
    expect(files["index.html"]).toContain(
      ".site-navigation-home:is(.site-navigation-compact,.site-navigation-overflow){position:absolute;top:16px;right:16px",
    );
    expect(files["index.html"]).toContain('aria-haspopup="dialog"');
    expect(files["index.html"]).toContain(
      '<dialog id="site-navigation-dialog"',
    );
    expect(files["index.html"]).toContain('aria-label="Close menu"');
    expect(files["index.html"]).toContain('typeof dialog.showModal');
    expect(files["about.html"]).toContain(
      'class="site-navigation site-navigation-header site-navigation-compact"',
    );
    expect(files["about.html"]).toContain(
      '<header class="page-header"><a class="back-link"',
    );
  });

  it.each(["standard", "compact"])("restores inline navigation for short legacy %s profiles", async (style) => {
    const files = await generateSiteHtml({
      name: "Standard Site",
      links: { _navigation_style: style },
      pages: ["about", "classes", "contact"].map((slug) => ({ slug, title: slug, file: `${slug}.md` })),
    }, [{ name: "about.md", content: "About" }]);
    expect(files["index.html"]).toContain('data-navigation-style="standard"');
    expect(files["index.html"]).toContain('<nav class="nav nav-inline"');
    expect(files["index.html"]).toContain('aria-label="Open menu"');
    expect(files["about.html"]).toContain('site-navigation-header site-navigation-standard');
  });

  it("counts visible groups once and includes published blog and shop destinations", async () => {
    const profile = {
      name: "Grouped site",
      pages: [
        { slug: "classes", title: "Classes", navigationGroup: "Explore" },
        { slug: "events", title: "Events", navigationGroup: " explore " },
        { slug: "hidden", title: "Hidden", visible: false },
        { title: "Unpublished" },
      ],
      posts: [{ slug: "draft", title: "Draft", draft: true }],
      products: [{ slug: "cup", title: "Cup" }],
    };
    const short = await generateSiteHtml(profile, []);
    expect(short["index.html"]).toContain('data-navigation-style="standard"');
    const four = await generateSiteHtml({ ...profile, posts: [{ slug: "story", title: "Story" }] }, []);
    expect(four["index.html"]).toContain('data-navigation-style="standard"');
    const five = await generateSiteHtml({ ...profile, pages: [...profile.pages, { slug: "about", title: "About" }], posts: [{ slug: "story", title: "Story" }] }, []);
    expect(five["index.html"]).toContain('data-navigation-style="compact"');
    expect(five["index.html"]).not.toContain('<nav class="nav nav-inline"');
  });

  it("keeps unpublished pages off the site and its navigation", async () => {
    const files = await generateSiteHtml(
      {
        name: "Draft Pages",
        pages: [
          { slug: "about", title: "About", file: "about.md" },
          { slug: "retreat", title: "Retreat", file: "retreat.md", draft: true },
        ],
      },
      [{ name: "about.md", content: "About" }, { name: "retreat.md", content: "Soon" }],
    );
    expect(files["about.html"]).toBeDefined();
    expect(files["retreat.html"]).toBeUndefined();
    expect(files["index.html"]).not.toContain("retreat.html");
  });

  it("publishes admin pages without adding them to navigation", async () => {
    const files = await generateSiteHtml(
      { name: "Admin Pages", pages: [{ slug: "privacy", title: "Privacy", file: "privacy.md", visible: false }] },
      [{ name: "privacy.md", content: "Privacy policy" }],
    );
    expect(files["privacy.html"]).toContain("Privacy policy");
    expect(files["index.html"]).not.toContain("privacy.html");
  });

  it("publishes semantic native audio controls with responsive styling", async () => {
    const files = await generateSiteHtml(
      {
        name: "Audio Site",
        pages: [{ slug: "listen", title: "Listen", file: "listen.md" }],
      },
      [
        {
          name: "listen.md",
          content: `<figure data-me3-audio="true" data-asset-id="audio-id" data-path="./files/content/audio-id.mp3" class="content-audio"><figcaption>Grounding practice</figcaption><audio controls preload="metadata" aria-label="Grounding practice"><source src="./files/content/audio-id.mp3" type="audio/mpeg">Your browser does not support audio playback.</audio></figure>`,
        },
      ],
    );

    const html = files["listen.html"];
    expect(html).toContain("<audio controls");
    expect(html).toContain("Grounding practice");
    expect(html).toContain('src="./files/content/audio-id.mp3"');
    expect(html).toContain(".content .content-audio audio{display:block;width:100%");
    expect(html).not.toContain("blob:");
  });

  it("expands reusable editor blocks from the global site configuration", async () => {
    const files = await generateSiteHtml(
      {
        name: "Reusable Blocks",
        handle: "reusable-blocks",
        testimonials: [
          { name: "Jamie", quote: "This was exactly what I needed." },
        ],
        intents: {
          subscribe: {
            enabled: true,
            title: "Monthly notes",
            description: "One useful note each month.",
          },
        },
        pages: [{ slug: "services", title: "Services", file: "services.md" }],
      },
      [
        {
          name: "services.md",
        content: `<p>Choose your next step.</p>
            <div data-me3-cta-button="true" data-text="Book &amp; begin" data-url="/book" data-style="outline" data-icon=""></div>
            <div data-me3-site-block="testimonials"></div>
            <div data-me3-site-block="newsletter"></div>`,
        },
      ],
    );

    const services = files["services.html"];
    expect(services).toContain(
      '<a class="cta-button outline" href="/book">Book &amp; begin</a>',
    );
    expect(services).toContain("This was exactly what I needed.");
    expect(services).toContain("Monthly notes");
    expect(services).toContain(
      'action="/api/sites/reusable-blocks/subscribe"',
    );
    expect(services).not.toContain("data-me3-site-block");
    expect(services).not.toContain("data-me3-cta-button");
    expect(services).not.toContain('id="newsletter"');
  });

  it("renders internal CTA buttons in the same tab with a distinct secondary style", async () => {
    const files = await generateSiteHtml(
      {
        name: "CTA links",
        buttons: [
          { text: "About me", url: "/about", style: "secondary" },
          { text: "External site", url: "https://example.com" },
        ],
      },
      [],
    );

    expect(files["index.html"]).toContain(
      '<a class="cta-button secondary" href="/about">About me</a>',
    );
    expect(files["index.html"]).toContain(
      '<a class="cta-button primary" href="https://example.com" target="_blank" rel="noopener">External site</a>',
    );
    expect(files["index.html"]).toContain(
      ".cta-button.secondary{border:1px solid var(--text);background:var(--surface);color:var(--text);box-shadow:none}",
    );
  });

  it("renders catalog icons and emoji in published CTA buttons", async () => {
    const files = await generateSiteHtml(
      {
        name: "CTA icons",
        buttons: [
          { text: "Circle", url: "/circle", icon: "CircleDot" },
          { text: "Meditate", url: "/meditate", icon: "🧘‍♀️" },
        ],
      },
      [],
    );
    const html = files["index.html"];

    expect(html).toContain(
      '<span class="btn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"',
    );
    expect(html).toContain('<circle cx="12" cy="12" r="10"');
    expect(html).toContain('<span class="btn-icon">🧘‍♀️</span>');
    expect(html).not.toContain('<span class="btn-icon">CircleDot</span>');
  });

  it("uses WYSIWYG widgets for non-homepage placement and keeps defaults on the homepage", async () => {
    const files = await generateSiteHtml(
      {
        name: "Testimonials placement",
        links: { _testimonials_placement: "page:about" },
        testimonials: [{ name: "Jamie", quote: "A thoughtful experience." }],
        pages: [{ slug: "about", title: "About", file: "about.md" }],
      },
      [
        {
          name: "about.md",
          content: 'About this person.<div data-me3-site-block="testimonials"></div>',
        },
      ],
    );

    expect(files["index.html"]).toContain("A thoughtful experience.");
    expect(files["about.html"]).toContain("A thoughtful experience.");
    expect(files["about.html"].match(/A thoughtful experience\./g)).toHaveLength(1);
  });

  it("expands a booking widget inserted from the page editor", async () => {
    const files = await generateSiteHtml(
      {
        name: "Booking block",
        links: { _booking_placement: "page:contact" },
        intents: {
          book: {
            enabled: true,
            offers: [{ id: "intro", title: "Intro call", duration: 30 }],
            availability: {
              timezone: "UTC",
              windows: { monday: ["09:00-17:00"] },
            },
          },
        },
        pages: [{ slug: "contact", title: "Contact", file: "contact.md" }],
      },
      [
        {
          name: "contact.md",
          content: '<p>Get in touch.</p><div data-me3-site-block="booking"></div>',
        },
      ],
    );

    expect(files["contact.html"]).toContain('id="booking"');
    expect(files["contact.html"]).toContain("Intro call");
    expect(files["contact.html"].match(/id="booking"/g)).toHaveLength(1);
    expect(files["contact.html"]).not.toContain("data-me3-site-block");
  });

  it("renders legacy rich booking intros with safe formatting", async () => {
    const files = await generateSiteHtml(
      {
        name: "Booking Intro",
        handle: "booking-intro",
        intents: {
          book: {
            enabled: true,
            title: "Book a session",
            description: "<p>Choose a path &amp; begin.</p>",
            availability: {
              timezone: "Europe/Dublin",
              windows: { monday: ["09:00"] },
            },
          },
        },
      },
      [],
    );

    expect(files["index.html"]).toContain(
      '<div class="booking-intro"><p>Choose a path &amp; begin.</p></div>',
    );
    expect(files["index.html"]).not.toContain("&lt;p&gt;");
    expect(files["index.html"]).not.toContain("&amp;amp;");
  });

  it("renders offer description previews and keeps the booking intro above type tabs", async () => {
    const files = await generateSiteHtml(
      {
        name: "Booking descriptions",
        intents: {
          book: {
            enabled: true,
            title: "Book a session",
            description: "Choose the session that fits.",
            offers: [
              {
                id: "intro",
                title: "Intro call",
                description: "<p>Includes <strong>planning</strong> &amp; follow-up.</p>",
                duration: 30,
              },
            ],
            bookingTypes: [
              {
                type: "one_to_one",
                label: "1:1",
                offers: [
                  {
                    id: "intro",
                    title: "Intro call",
                    description: "<p>Includes <strong>planning</strong> &amp; follow-up.</p>",
                    duration: 30,
                  },
                ],
                availability: {
                  timezone: "UTC",
                  windows: { monday: ["09:00-17:00"] },
                },
              },
              { type: "class", label: "Classes", classes: [] },
            ],
          },
        },
      },
      [],
    );

    const html = files["index.html"];
    expect(html).toContain(
      '<div class="booking-intro">Choose the session that fits.</div><div class="booking-type-tablist"',
    );
    expect(html).toContain(
      '<span class="booking-card-description">Includes planning &amp; follow-up.</span>',
    );
    expect(html).not.toContain("<strong>planning</strong>");
  });

  it("keeps captions attached and adds one accessible gallery to image pages", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Gallery Site",
        pages: [
          { slug: "paintings", title: "Paintings", file: "paintings.md" },
          { slug: "about", title: "About", file: "about.md" },
        ],
      },
      [
        {
          name: "paintings.md",
          content: `<div data-gallery="true" class="tiptap-gallery">
            <figure data-tiptap-image="true" class="tiptap-image-figure">
              <img src="./files/painting-1.jpg" alt="Number 37">
              <figcaption class="tiptap-figcaption">Number 37. Size: 80cm x 90cm.</figcaption>
            </figure>
            <figure data-tiptap-image="true" class="tiptap-image-figure">
              <img src="./files/painting-2.jpg" alt="Number 38">
              <figcaption class="tiptap-figcaption">Number 38. Size: 120cm x 90cm.</figcaption>
            </figure>
          </div>`,
        },
        { name: "about.md", content: "# About\n\nNo images here." },
      ],
    );

    const paintings = files["paintings.html"];
    expect(paintings).toContain('data-gallery="true"');
    expect(paintings).toContain("Number 37. Size: 80cm x 90cm.</figcaption>");
    expect(paintings).toContain(".content figure>figcaption");
    expect(paintings).toContain("text-align:center");
    expect(paintings).toContain('data-content-lightbox aria-label="Image gallery"');
    expect(paintings).toContain('document.querySelectorAll(".content img")');
    expect(paintings).toContain('trigger.type = "button"');
    expect(paintings).toContain('dialog.showModal()');
    expect(paintings).toContain('event.key === "Escape"');
    expect(paintings).toContain('event.key === "ArrowRight"');
    expect(paintings).toContain('addEventListener("touchend"');
    expect(paintings.match(/<dialog class="content-lightbox"/g)).toHaveLength(1);
    expect(files["about.html"]).not.toContain('data-content-lightbox aria-label="Image gallery"');
    expect(files["index.html"]).not.toContain('data-content-lightbox aria-label="Image gallery"');
  });

  it("renders concise public locations from structured location data", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Cork Coach",
        location: "Cork, County Cork, Eire / Ireland",
        locationData: {
          label: "Cork, County Cork, Eire / Ireland",
          latitude: 51.89851,
          longitude: -8.47264,
          precision: "city",
          region: "County Cork",
          country: "Eire / Ireland",
          countryCode: "IE",
        },
      },
      [],
    );

    expect(files["index.html"]).toContain("Cork, Ireland");
    expect(files["index.html"]).not.toContain("County Cork, Eire / Ireland");
  });

  it("uses custom link labels for platform icons", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Links Site",
        links: {
          custom_youtube: "kieranbutler",
          custom_youtube_label: "Youtube",
        },
      },
      [],
    );

    expect(files["index.html"]).toContain('aria-label="Youtube"');
    expect(files["index.html"]).toContain("M23.498 6.186");
  });

  it("links YouTube and TikTok handles to their profiles", async () => {
    const files = await generateSiteHtml({
      name: "Social links",
      links: {
        youtube: "@creator",
        tiktok: "creator",
        custom_youtube: "https://youtube.com/@full-url",
      },
    }, []);
    expect(files["index.html"]).toContain('href="https://youtube.com/@creator"');
    expect(files["index.html"]).toContain('href="https://tiktok.com/@creator"');
    expect(files["index.html"]).toContain('href="https://youtube.com/@full-url"');
  });

  it("renders escaped markdown links and images as html", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Markdown Site",
        pages: [
          { slug: "now", title: "Now", file: "now.md" },
          { slug: "about", title: "About", file: "about.md" },
        ],
        posts: [
          {
            slug: "hello",
            title: "Hello",
            file: "blog/hello.md",
            publishedAt: "2026-02-03",
            excerpt: "A short hello from the blog.",
          },
          {
            slug: "why-me3",
            title: "Why ME3",
            file: "blog/why-me3.md",
            publishedAt: "2026-02-04",
          },
          {
            slug: "image-import",
            title: "Image Import",
            file: "blog/image-import.md",
            publishedAt: "2026-02-05",
          },
        ],
      },
      [
        {
          name: "now.md",
          content:
            "### Work\n\n\\[\\*\\*ME3\\*\\*\\](https://me3.app)\n\n[**Book here**](https://kieranbutler.com/#booking) **or** [**email me**](<mailto: hello@example.com>)\n\n![Alt text](./files/now-1.webp)",
        },
        {
          name: "about.md",
          content:
            '<figure><img src="https://example.com/preview/testuser/files/about-1.webp" alt="About"></figure>',
        },
        {
          name: "blog/hello.md",
          content:
            '<figure><img src="/preview/testuser/files/post-1.webp" alt="Post"></figure>',
        },
        {
          name: "blog/why-me3.md",
          content:
            "\\_“I’m allergic to tech... I want simple!”\\_\n\n“\\_Me too...\\_” I said, and I pulled that thread.\n\nThe result is **ME3**, free software you own and host yourself.\n\n> Good morning, Ethan.\n>\n> Intelligence suggests that the Ministry of Smoke and Mirrors is harvesting all human knowledge.\n>\n> Godspeed Ethan.",
        },
        {
          name: "blog/image-import.md",
          content:
            '![Ouroboros](https://example.com/ouroboros.webp "ouroboros.png")\n\nouroboros.png\n\nActual story after the imported image.',
        },
      ],
    );

    expect(files["now.html"]).toContain("<h3>Work</h3>");
    expect(files["now.html"]).toContain(
      '<a href="https://me3.app" target="_blank" rel="noopener"><strong>ME3</strong></a>',
    );
    expect(files["now.html"]).toContain(
      '<a href="https://kieranbutler.com/#booking" target="_blank" rel="noopener"><strong>Book here</strong></a>',
    );
    expect(files["now.html"]).toContain(
      '<a href="mailto:hello@example.com"><strong>email me</strong></a>',
    );
    expect(files["now.html"]).toContain(
      '<img src="./files/now-1.webp" alt="Alt text"',
    );
    expect(files["about.html"]).toContain('src="./files/about-1.webp"');
    expect(files["blog/hello.html"]).toContain('src="../files/post-1.webp"');
    expect(files["now.html"]).not.toContain("\\[\\*\\*ME3");
    expect(files["blog/index.html"]).toContain(
      "“I’m allergic to tech... I want simple!” “Me too...” I said",
    );
    expect(files["blog/index.html"]).not.toContain("\\“");
    expect(files["blog/index.html"]).not.toContain("\\Me");
    expect(files["blog/why-me3.html"]).toContain(
      "<em>“I’m allergic to tech... I want simple!”</em>",
    );
    expect(files["blog/why-me3.html"]).toContain(
      "“<em>Me too...</em>” I said",
    );
    expect(files["blog/why-me3.html"]).toContain(
      "The result is <strong>ME3</strong>",
    );
    expect(files["blog/why-me3.html"]).toContain(
      "<blockquote><p>Good morning, Ethan.</p><p>Intelligence suggests that the Ministry of Smoke and Mirrors is harvesting all human knowledge.</p><p>Godspeed Ethan.</p></blockquote>",
    );
    expect(files["blog/why-me3.html"]).not.toContain("<p>&gt;</p>");
    expect(files["blog/image-import.html"]).toContain(
      '<figure><img src="https://example.com/ouroboros.webp" alt="Ouroboros"',
    );
    expect(files["blog/image-import.html"]).not.toContain(
      "<figcaption>ouroboros.png</figcaption>",
    );
    expect(files["blog/image-import.html"]).not.toContain(
      "<p>ouroboros.png</p>",
    );
    expect(files["blog/index.html"]).toContain(
      "Actual story after the imported image.",
    );
    expect(files["blog/index.html"]).not.toContain(
      'blog-item-excerpt">ouroboros.png',
    );
  });

  it("normalizes stale preview-prefixed profile image paths", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Preview Asset Site",
        avatar: "./preview/testuser/files/avatar.jpg",
        banner: "/preview/testuser/files/banner.jpg",
      },
      [],
    );

    expect(files["index.html"]).toContain('src="./files/avatar.jpg"');
    expect(files["index.html"]).toContain('src="./files/banner.jpg"');
    expect(files["index.html"]).not.toContain("/preview/testuser/files/");
  });

  it("renders homepage booking, testimonials, and newsletter like the app site", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Booking Site",
        handle: "booking-site",
        avatar: "./files/avatar.jpg",
        links: {
          _vibe: "tech",
          x: "kieranbutler",
          instagram: "kieranbutler",
          linkedin: "kieranbutler",
          email: "hello@example.com",
          substack: "soulink",
        },
        buttons: [{ text: "Join Soulink", url: "https://soulink.app", icon: "Infinity" }],
        testimonials: [
          {
            name: "Alie Rae",
            quote:
              "Kieran was a pleasure to work with. Incredibly talented in technology.",
            handle: "Author",
            profileUrl: "https://example.com",
          },
          {
            name: "Jane Doe",
            quote: "A grounded, generous collaborator.",
            handle: "Founder",
          },
        ],
        intents: {
          subscribe: {
            enabled: true,
            title: "Newsletter",
            description: "Ideas from the future.",
          },
          book: {
            enabled: true,
            title: "Book a call",
            description: "Choose what fits.",
            bufferTime: 15,
            availability: { timezone: "Europe/Dublin", windows: { monday: ["09:00"] } },
            offers: [
              { title: "ME3 Setup", duration: 60, pricing: { enabled: false } },
              {
                title: "Coaching call",
                duration: 60,
                pricing: {
                  enabled: true,
                  currency: "EUR",
                  suggestedAmount: 75,
                  allowFlexiblePricing: true,
                },
              },
            ],
          },
        },
      },
      [],
    );

    expect(files["index.html"]).toContain("<h2>Book a session</h2>");
    expect(files["index.html"]).not.toContain("<h2>Book a call</h2>");
    expect(files["index.html"]).toContain('<link rel="icon" href="./files/avatar.jpg">');
    expect(files["index.html"]).toContain('<link rel="apple-touch-icon" href="./files/avatar.jpg">');
    expect(files["index.html"]).toContain('href="https://x.com/kieranbutler"');
    expect(files["index.html"]).toContain('href="https://instagram.com/kieranbutler"');
    expect(files["index.html"]).toContain('href="https://linkedin.com/in/kieranbutler"');
    expect(files["index.html"]).toContain('href="mailto:hello@example.com"');
    expect(files["index.html"]).toContain('href="https://soulink.substack.com/"');
    expect(files["index.html"]).toContain('class="btn-icon"><svg');
    expect(files["index.html"]).not.toContain(">Infinity</span>");
    expect(files["index.html"]).toContain("ME3 Setup");
    expect(files["index.html"]).toContain("Coaching call");
    expect(files["index.html"]).toContain("From €75");
    expect(files["index.html"]).toContain("Choose an offer");
    expect(files["index.html"]).toContain('<button type="button" class="booking-card active" aria-pressed="true">');
    expect(files["index.html"]).not.toContain("data-booking-selection");
    expect(files["index.html"]).toContain('type="date"');
    expect(files["index.html"]).toContain("data-booking-date-wrap");
    expect(files["index.html"]).toContain("showPicker");
    expect(files["index.html"]).toContain("if(!dateInput.value) dateInput.value=today");
    expect(files["index.html"]).toContain("populateSlots();");
    expect(files["index.html"]).toContain("cursor:pointer");
    expect(files["index.html"]).toContain('pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]+"');
    expect(files["index.html"]).toContain("setCustomValidity(hasInvalidEmail?'Enter a valid email address.':'')");
    expect(files["index.html"]).toContain("if(!validateForm()) return;");
    expect(files["index.html"]).toContain("'/free'");
    expect(files["index.html"]).toContain("form.reset();dateInput.value='';selectedTime='';timeInput.value=''");
    expect(files["index.html"]).toContain("'Your booking is confirmed.'");
    // Progress shows once, on the button, not again in the status line.
    expect(files["index.html"]).toContain("submitButton.textContent=busy?'Confirming…':submitLabel");
    expect(files["index.html"]).not.toContain("setStatus('Confirming booking...')");
    expect(files["index.html"]).toContain("Your booking is confirmed.");
    expect(files["index.html"]).toContain("data-booking-status");
    expect(files["index.html"]).toContain("clearBookingParams()");
    expect(files["index.html"]).toContain("url.searchParams.delete('booking')");
    expect(files["index.html"]).toContain("url.searchParams.delete('session_id')");
    expect(files["index.html"]).toContain("showReturnStatus('Confirming your booking...')");
    expect(files["index.html"]).toContain("A confirmation email will be sent soon");
    expect(files["index.html"]).not.toContain("if this site has email sending configured");
    expect(files["index.html"]).not.toContain("Your booking request is ready.");
    expect(files["index.html"]).toContain('"bufferTime":15');
    expect(files["index.html"]).toContain("t+=slotStep");
    // Times are drawn on the server's 15-minute grid, so a free time is never shown as booked.
    expect(files["index.html"]).toContain("var slotStep=Math.max(15,Math.ceil((duration+bufferTime)/15)*15)");
    expect(files["index.html"]).toContain("button.dataset.timeValue=value");
    expect(files["index.html"]).toContain("/slots?date='+encodeURIComponent(dateValue)+'&offerId='");
    expect(files["index.html"]).toContain("if(!available[value]){button.disabled=true");
    expect(files["index.html"]).toContain(".booking-slot:disabled{opacity:.45;cursor:not-allowed}");
    expect(files["index.html"]).toContain("var slotButton=event.currentTarget");
    expect(files["index.html"]).toContain("item.classList.toggle('active',item===slotButton)");
    expect(files["index.html"]).toContain("No available times on this day.");
    expect(files["index.html"]).toContain('<h3 class="section-title">Testimonials</h3>');
    expect(files["index.html"]).toContain('class="testimonials-carousel"');
    expect(files["index.html"]).toContain("EmblaCarousel");
    expect(files["index.html"]).toContain("testimonial-quote");
    expect(files["index.html"]).toContain('<h2 class="newsletter-title">Newsletter</h2>');
    expect(files["index.html"]).toContain('class="newsletter-form"');
    expect(files["index.html"]).toContain('action="/api/sites/booking-site/subscribe"');
    expect(files["index.html"]).toContain("event.preventDefault()");
    expect(files["index.html"]).toContain('role="status" aria-live="polite"');
    expect(files["index.html"]).toContain('name="website"');
    expect(files["index.html"]).not.toContain('action="/subscribe"');
    expect(files["index.html"]).toContain("No spam. Unsubscribe anytime.");
    expect(files["index.html"]).toContain("body[data-vibe=tech] .name{font-size:24px");
    expect(files["index.html"]).toContain("body[data-vibe=tech] .newsletter input[type=email]");
    expect(files["index.html"]).not.toContain("readonly");
  });

  it("ignores legacy placement settings and no longer generates standalone widget pages", async () => {
    const files = await generateSiteHtml(
      {
        name: "Placement Site",
        handle: "placement-site",
        testimonialDisplay: "standalone",
        testimonials: [{ name: "Jamie", quote: "A thoughtful experience." }],
        links: { _booking_placement: "page:about" },
        pages: [{ slug: "about", title: "About", file: "about.md" }],
        intents: {
          book: {
            enabled: true,
            offers: [{ id: "intro", title: "Intro call", duration: 30 }],
            availability: { timezone: "UTC", windows: { monday: ["09:00-17:00"] } },
          },
        },
      },
      [{ name: "about.md", content: "A little about me." }],
    );

    expect(files["index.html"]).toContain("A thoughtful experience.");
    expect(files["index.html"]).toContain('id="booking"');
    expect(files["index.html"].indexOf("A thoughtful experience.")).toBeLessThan(
      files["index.html"].indexOf('id="booking"'),
    );
    expect(files["about.html"]).not.toContain('id="booking"');
    expect(files["testimonials/index.html"]).toBeUndefined();
    expect(files["bookings/index.html"]).toBeUndefined();
  });

  it("prefers a custom site logo for icons and otherwise falls back to the avatar", async () => {
    const brandedFiles = await generateSiteHtml(
      {
        name: "Branded Site",
        logo: "./files/logo.png",
        avatar: "./files/avatar.jpg",
      },
      [],
    );
    const avatarFiles = await generateSiteHtml(
      { name: "Avatar Site", avatar: "./files/avatar.jpg" },
      [],
    );
    const unbrandedFiles = await generateSiteHtml({ name: "Plain Site" }, []);

    expect(brandedFiles["index.html"]).toContain(
      '<link rel="icon" href="./files/logo.png">',
    );
    expect(brandedFiles["index.html"]).toContain(
      '<link rel="apple-touch-icon" href="./files/logo.png">',
    );
    expect(brandedFiles["index.html"]).not.toContain(
      '<link rel="icon" href="./files/avatar.jpg">',
    );
    expect(avatarFiles["index.html"]).toContain(
      '<link rel="icon" href="./files/avatar.jpg">',
    );
    expect(unbrandedFiles["index.html"]).not.toContain('rel="icon"');
    expect(unbrandedFiles["index.html"]).not.toContain("favicon.png");
  });

  it("tells visitors when newsletter confirmation is required", async () => {
    const files = await generateSiteHtml(
      {
        name: "Confirmed Newsletter",
        handle: "confirmed-newsletter",
        intents: {
          subscribe: { enabled: true, doubleOptIn: true },
        },
      },
      [],
    );

    expect(files["index.html"]).toContain("Confirm by email. Unsubscribe anytime.");
  });

  it("renders the owner's newsletter button, placeholder and image", async () => {
    const files = await generateSiteHtml(
      {
        name: "Guide Giver",
        handle: "guide-giver",
        intents: {
          subscribe: {
            enabled: true,
            buttonLabel: "Send me the guide",
            placeholder: "Your best email",
            image: "./files/newsletter.webp",
          },
        },
      },
      [],
    );

    expect(files["index.html"]).toContain('<section class="newsletter has-image" id="newsletter"><img class="newsletter-image" src="./files/newsletter.webp"');
    expect(files["index.html"]).toContain('placeholder="Your best email"');
    expect(files["index.html"]).toContain('<button type="submit">Send me the guide</button>');
  });

  it("confirms pay-separately bookings without checkout and keeps instructions private", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        handle: "manual-payments",
        name: "Manual Payments",
        intents: {
          book: {
            enabled: true,
            availability: {
              timezone: "Europe/Dublin",
              windows: { monday: ["09:00-12:00"] },
            },
            offers: [
              {
                id: "healing-session",
                title: "Healing session",
                duration: 60,
                pricing: {
                  enabled: true,
                  suggestedAmount: 80.5,
                  currency: "EUR",
                  paymentMethod: "manual",
                  paymentInstructions: "Private payment link: https://pay.example/secret",
                },
              },
            ],
          },
        },
      },
      [],
    );

    const html = files["index.html"];
    expect(html).toContain(
      "Next you’ll see how to pay. Your spot is held while you pay.",
    );
    expect(html).toContain('"paymentMethod":"manual"');
    expect(html).toContain("selected.pricing.paymentMethod==='manual'");
    expect(html).toContain("'/free'");
    expect(html).not.toContain("Private payment link");
    expect(html).toContain("Confirm Booking");
    // A price with cents keeps both digits, and a pay-directly booking is held, not confirmed.
    expect(html).toContain("€80.50");
    expect(html).not.toContain("€80.5<");
    expect(html).toContain("'Hold my spot'");
    expect(html).toContain("me3_buyer_details");
    // A card-paid offer names its price and the payment step instead of "Confirm Booking";
    // manual and pay-directly bookings keep confirming.
    expect(html).toContain("pricing&&pricing.enabled&&!payDirect&&amount>0?'Continue to payment · '+formatAmount(amount,pricing.currency):payDirect?'Hold my spot':'Confirm Booking'");
    expect(html).toContain("input.addEventListener('change',updateSubmitLabel)");
  });

  it("renders functional class and retreat registration flows with attendee quantities", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        handle: "events",
        name: "Events",
        intents: {
          book: {
            enabled: true,
            bookingTypes: [
              {
                type: "class",
                label: "Classes",
                classes: [
                  {
                    id: "movement-class",
                    title: "Movement class",
                    duration: 60,
                    timezone: "Europe/Dublin",
                    recurrence: {
                      frequency: "weekly",
                      weekday: "monday",
                      startTime: "18:00",
                      startDate: "2026-09-07",
                    },
                    capacity: 12,
                  },
                ],
              },
              {
                type: "retreat",
                label: "Retreats",
                retreats: [
                  {
                    id: "autumn-retreat",
                    title: "Autumn retreat",
                    durationDays: 2,
                    startDate: "2026-10-24",
                    startTime: "10:00",
                    endDate: "2026-10-25",
                    endTime: "16:00",
                    timezone: "Europe/Dublin",
                    capacity: 6,
                    pricing: {
                      enabled: true,
                      suggestedAmount: 300,
                      currency: "EUR",
                    },
                  },
                ],
              },
            ],
          },
        },
      },
      [],
    );

    const html = files["index.html"];
    expect(html).toContain('data-booking-type-tab="class"');
    expect(html).toContain('data-booking-type-tab="retreat"');
    expect(html).not.toContain("data-booking-type-tab=\"class\" disabled");
    expect(html).toContain('data-event-booking-widget');
    expect(html).toContain('name="quantity"');
    expect(html).toContain(
      "'/events/'+encodeURIComponent(config.bookingType)+'/'+encodeURIComponent(selected.id)+'/availability'",
    );
    expect(html).toContain("(paid?'checkout-session':'register')");
    expect(html).toContain("event_booking_pending");
    expect(html).toContain("params.get('purchase')==='success'");
    expect(html).toContain('"bookingType":"class"');
    expect(html).toContain('"bookingType":"retreat"');
  });

  it("publishes me3 vibe with rounded green CTAs and rounded blocks", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "ME3 Site",
        links: { _vibe: "me3" },
        buttons: [{ text: "Personal AI Assistant", url: "https://example.com" }],
        intents: {
          subscribe: { enabled: true, title: "Newsletter" },
          book: {
            enabled: true,
            title: "Book a call",
            offers: [{ title: "ME3 Setup", duration: 60, pricing: { enabled: false } }],
          },
        },
      },
      [],
    );

    expect(files["index.html"]).toContain('body data-vibe="me3"');
    expect(files["index.html"]).toContain('<main class="main no-banner">');
    expect(files["index.html"]).toContain(".main.no-banner .profile-header{margin-top:0}");
    expect(files["index.html"]).toContain("--accent:#3d9b7c");
    expect(files["index.html"]).toContain(".cta-button.primary{background:var(--accent);color:#ffffff}");
    expect(files["index.html"]).toContain(".cta-button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:6px 16px;box-sizing:border-box;border-radius:var(--radius-md)");
    expect(files["index.html"]).toContain(".link-item{width:56px;height:56px;border-radius:999px");
    expect(files["index.html"]).toContain(".testimonials,.booking,.newsletter{margin:32px 0;padding:40px 48px;border-radius:24px;background:var(--border)}");
    expect(files["index.html"]).toContain(".content{margin:32px 0;padding:0 32px 32px;background:transparent;border-radius:0}");
    expect(files["index.html"]).toContain(".content h1{font-size:2.2rem;line-height:1.1;margin-top:0}");
    expect(files["index.html"]).toContain(".booking-card{font:inherit;color:inherit;width:100%;border:0;border-radius:16px");
    expect(files["index.html"]).toContain(".booking-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px");
    expect(files["index.html"]).toContain(".booking-slots{grid-template-columns:repeat(2,minmax(0,1fr))}");
    expect(files["index.html"]).toContain(".booking-back,.booking-submit{font:inherit;font-weight:800;border:0;border-radius:18px");
    expect(files["index.html"]).toContain("Confirm Booking");
    expect(files["index.html"]).toContain("placeholder=\"Your name\"");
    expect(files["index.html"]).toContain(".newsletter button{font:inherit;font-weight:800;min-height:48px;border:0;border-radius:var(--radius-md);background:var(--accent);color:#ffffff;padding:12px 22px");
  });

  it("publishes the paper vibe with editorial type and burnt-orange ink", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Paper Site",
        bio: "Notes from the edge of the page.",
        links: { _vibe: "paper" },
        buttons: [{ text: "Read the latest", url: "https://example.com" }],
      },
      [],
    );

    const html = files["index.html"];
    expect(html).toContain('body data-vibe="paper"');
    expect(html).toContain("family=Fraunces");
    expect(html).toContain("--bg:#efe5d7");
    expect(html).toContain("--surface:#fffaf2");
    expect(html).toContain("--accent:#b5522d");
    expect(html).toContain("body[data-vibe=paper] .name");
    expect(html).toContain("font-family:\"Fraunces\"");
    expect(html).toContain(
      "body[data-vibe=paper] .cta-button.primary{background:var(--accent);color:#fffaf2}",
    );
  });

  it("renders the retired natural vibe as paper", async () => {
    const files = await generateSiteHtml(
      {
        name: "Legacy Natural Site",
        links: { _vibe: "natural" },
      },
      [],
    );

    expect(files["index.html"]).toContain('body data-vibe="paper"');
    expect(files["index.html"]).toContain("--accent:#b5522d");
  });

  it("uses title-derived blog and offerings paths in generated navigation", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Path Site",
        pages: [{ slug: "writing", title: "Writing", file: "writing.md" }],
        posts: [
          {
            slug: "hello",
            title: "Hello",
            file: "blog/hello.md",
            publishedAt: "2026-02-03",
            excerpt: "A short hello from the blog.",
          },
        ],
        products: [
          {
            slug: "pai-setup",
            title: "Pai Setup",
            file: "shop/pai-setup.md",
            price: 7500,
            currency: "EUR",
            excerpt: "Get help setting up a personal AI assistant.",
          },
        ],
        blogTitle: "Writing",
        shopTitle: "Work With Me",
      },
      [
        { name: "writing.md", content: "# Writing" },
        { name: "blog/hello.md", content: "# Hello" },
        { name: "shop/pai-setup.md", content: "# Pai Setup" },
      ],
    );

    expect(files["work-with-me/index.html"]).toContain("Pai Setup");
    expect(files["work-with-me/index.html"]).toContain("€75");
    expect(files["work-with-me/index.html"]).toContain("Get help setting up a personal AI assistant.");
    expect(files["work-with-me/pai-setup.html"]).toContain("<h1>Pai Setup</h1>");
    expect(files["writing-1/index.html"]).toContain("Hello");
    expect(files["writing-1/index.html"]).toContain("2/3/2026");
    expect(files["writing-1/index.html"]).toContain("A short hello from the blog.");
    expect(files["index.html"]).toContain('href="./work-with-me/"');
    expect(files["index.html"]).not.toContain('href="./shop/"');
  });

  it("excludes script and style contents from collection excerpts", async () => {
    const files = await generateSiteHtml(
      {
        version: "0.1",
        name: "Excerpt Site",
        posts: [{ slug: "safe", title: "Safe", file: "blog/safe.md", publishedAt: "2026-02-03" }],
      },
      [
        {
          name: "blog/safe.md",
          content: "Visible <script >do-not-include()</script > after <style >.hidden{display:none}</style > styling.",
        },
      ],
    );

    expect(files["blog/index.html"]).toContain("Visible");
    expect(files["blog/index.html"]).toContain("after");
    expect(files["blog/index.html"]).toContain("styling.");
    expect(files["blog/index.html"]).not.toContain("do-not-include");
    expect(files["blog/index.html"]).not.toContain(".hidden{display:none}");
  });
});

 it("renders checkout for products even without a markdown file", async () => {
   const profile = {name: "Shop", handle:"shop", products:[{slug:"book",title:"Book",file:"missing.md",price:100,currency:"EUR",excerpt:"A book"}]};
   const files = await generateSiteHtml(profile, []);
   expect(files["shop/book.html"]).toContain("€1");
   expect(files["shop/book.html"]).toContain("Continue to checkout");
   expect(files["shop/book.html"]).toContain("data-product-checkout");
   const preview = await generateSiteHtml(profile, [], {productCheckoutEnabled:false});
   expect(preview["shop/book.html"]).not.toContain("<form data-product-checkout");
 });
