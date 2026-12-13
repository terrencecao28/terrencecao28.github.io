/* Builds every page from the files in content/.
   You shouldn't need to edit this file: change text and photos in the
   online editor (Pages CMS) or in the content/*.json files. */
(function () {
  const page = document.body.dataset.page;
  // On the live site (and the preview) each page comes with its content
  // built in, and has a clean address like /industrial.
  const BUILT = !!window.SITE_DATA;
  const enc = encodeURIComponent;
  const URLS = BUILT
    ? { home: "/", galleries: "/galleries", about: "/about", contact: "/contact",
        gallery: (s) => `/${enc(s)}`, award: (s) => `/awards/${enc(s)}` }
    : { home: "index.html", galleries: "galleries.html", about: "about.html", contact: "contact.html",
        gallery: (s) => `gallery.html?g=${enc(s)}`, award: (s) => `award.html?a=${enc(s)}` };
  const pageSlug = (key) => document.body.dataset.slug || new URLSearchParams(location.search).get(key);
  const PAGE_FILES = {
    home: ["home", "galleries"],
    galleries: ["galleries"],
    gallery: ["galleries"],
    award: ["about", "galleries"],
    about: ["about"],
    contact: ["contact"],
    notfound: [],
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const slugify = (s) => String(s || "").toLowerCase().normalize("NFKD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "gallery";
  // The editor saves image paths like "/images/photo.jpg". Make them relative
  // so the site also works when hosted in a sub-folder (e.g. GitHub Pages).
  const img = (p) => {
    const src = typeof p === "string" ? p : p && p.src;
    if (!src) return "";
    return /^\/(?!\/)/.test(src) ? src.slice(1) : src;
  };
  // Width and height of each photo (from galleries.json), and a smaller copy
  // of it for the grids, so pages can be laid out and shown quickly.
  let SIZES = {};
  // Photo sizes chosen in the Website Editor (content/site.json "layout").
  let LAYOUT = {};
  function applyLayout(L) {
    LAYOUT = L || {};
    // In the Website Editor's preview: sizes being tried out, not yet saved.
    try {
      const trying = /[?&]editor=/.test(location.search) && sessionStorage.getItem("editorLayout");
      if (trying) LAYOUT = JSON.parse(trying);
    } catch (e) { /* no preview sizes */ }
    const shapes = { tall: [4, 5], square: [1, 1], wide: [3, 2] };
    const [w, h] = shapes[LAYOUT.coverShape] || shapes.tall;
    const css = document.documentElement.style;
    css.setProperty("--per-row", LAYOUT.galleriesPerRow || 4);
    css.setProperty("--cover-ratio", `${w} / ${h}`);
    css.setProperty("--cover-h", h / w);
    css.setProperty("--wide-frac", (LAYOUT.wideBoxHeight ?? 50) / 100);
    css.setProperty("--photo-gap", (LAYOUT.photoGap ?? 16) + "px");
  }
  const small = (p) => {
    const src = img(p);
    return SIZES[src] && src.startsWith("images/gallery/") ? "images/small/" + src.slice(15) : src;
  };
  const paragraphs = (text) => String(text || "").split(/\n\s*\n/)
    .filter((t) => t.trim()).map((t) => `<p>${esc(t.trim()).replace(/\n/g, "<br>")}</p>`).join("");

  async function load(name) {
    if (BUILT && window.SITE_DATA[name]) return window.SITE_DATA[name];
    const res = await fetch(`content/${name}.json`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`content/${name}.json: ${res.status}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      const err = new Error(`content/${name}.json — ${e.message}`);
      err.typo = `${name}.json`;
      throw err;
    }
  }

  /* ---------- Header & footer ---------- */
  function renderChrome(SITE) {
    // The built pages already have a header and footer; draw them afresh.
    document.querySelectorAll(".site-header, .site-footer").forEach((el) => el.remove());
    const header = document.createElement("header");
    header.className = "site-header";
    const link = (href, label, keys) =>
      `<a href="${href}"${keys.includes(page) ? ' class="active" aria-current="page"' : ""}>${label}</a>`;
    header.innerHTML = `
      <a class="brand" href="${URLS.home}">
        <span class="brand-name">${esc(SITE.name)}</span>
        <span class="brand-tag">${esc(SITE.tagline)}</span>
      </a>
      <nav class="nav">
        ${link(URLS.galleries, "Galleries", ["galleries", "gallery"])}
        ${link(URLS.about, "About", ["about", "award"])}
        ${link(URLS.contact, "Contact", ["contact"])}
      </nav>
      ${SITE.instagram ? `
      <a class="header-icon" href="${esc(SITE.instagram)}" target="_blank" rel="noopener" aria-label="Instagram">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>
      </a>` : ""}
      <button class="nav-toggle" aria-label="Menu" aria-expanded="false"><span></span><span></span><span></span></button>`;
    document.body.prepend(header);

    const toggle = header.querySelector(".nav-toggle");
    toggle.addEventListener("click", () => {
      const open = document.body.classList.toggle("nav-open");
      toggle.setAttribute("aria-expanded", open);
    });

    const footer = document.createElement("footer");
    footer.className = "site-footer";
    footer.innerHTML = `
      <span>&copy; ${new Date().getFullYear()} ${esc(SITE.name)}. All rights reserved.</span>
      <nav class="footer-links">
        <a href="${URLS.galleries}">Galleries</a><a href="${URLS.about}">About</a><a href="${URLS.contact}">Contact</a>
        ${SITE.instagram ? `<a href="${esc(SITE.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ""}
      </nav>`;
    document.body.append(footer);

    // The top bar slides away while scrolling down, and comes back as soon
    // as the visitor scrolls up (or reaches the top of the page).
    let lastY = window.scrollY;
    window.addEventListener("scroll", () => {
      const y = window.scrollY;
      if (document.querySelector(".lightbox.open") || document.body.classList.contains("nav-open")) { lastY = y; return; }
      if (Math.abs(y - lastY) < 6) return;
      header.classList.toggle("tucked", y > lastY && y > header.offsetHeight);
      lastY = y;
    }, { passive: true });

    // Each page's own title and description (written for Google) are kept.
    if (SITE.name && !document.title.includes(SITE.name)) {
      document.title = page === "home"
        ? (SITE.tagline ? `${SITE.name} — ${SITE.tagline}` : SITE.name)
        : `${document.title} — ${SITE.name}`;
    }
    if (SITE.description && !document.querySelector('meta[name="description"]')) {
      document.head.appendChild(Object.assign(document.createElement("meta"),
        { name: "description", content: SITE.description }));
    }
  }

  /* ---------- Home: sharing the photos between the two sides ---------- */
  // Where each of 3 photos goes in a W x H box (for the box to the right of
  // the logo; the left box is its mirror image). r = each photo's width/height.
  //   row:  three side by side
  //   pair: the first photo next to the logo, the other two stacked outside it
  //   column: three on top of each other
  function layoutCells(tpl, r, W, H, g) {
    if (tpl === "row") {
      const sum = r.reduce((a, b) => a + b, 0);
      let x = 0;
      return r.map((ri) => { const w = (W - 2 * g) * ri / sum, c = { x, y: 0, w, h: H }; x += w + g; return c; });
    }
    if (tpl === "column") {
      const sum = r.reduce((a, b) => a + 1 / b, 0);
      let y = 0;
      return r.map((ri) => { const h = (H - 2 * g) / ri / sum, c = { x: 0, y, w: W, h }; y += h + g; return c; });
    }
    // pair
    const inv = 1 / r[1] + 1 / r[2];
    let w2 = (H - g) / inv;                                   // the stack's natural width
    w2 = Math.min(Math.max(w2, 0.25 * W), 0.75 * W - g);      // ...within reason
    const ws = W - g - w2, ha = (H - g) * (1 / r[1]) / inv;
    return [{ x: 0, y: 0, w: ws, h: H }, { x: ws + g, y: 0, w: w2, h: ha }, { x: ws + g, y: ha + g, w: w2, h: H - g - ha }];
  }
  // How much has to be trimmed off the photos to fill their spots.
  const trim = (cells, r) => cells.reduce((t, c, i) => t + Math.abs(Math.log(c.w / c.h / r[i])), 0);
  function bestSide(items, A) {
    let best = null;
    const H = 1000, W = A * H, g = 12;
    const orders = [[0, 1, 2], [1, 0, 2], [2, 0, 1]];
    for (const tpl of ["pair", "row", "column"]) {
      for (const o of tpl === "pair" ? orders : [[0, 1, 2]]) {
        const its = o.map((k) => items[k]);
        const cost = trim(layoutCells(tpl, its.map((p) => p.r), W, H, g), its.map((p) => p.r));
        if (!best || cost < best.cost) best = { tpl, items: its, cost };
      }
    }
    return best;
  }
  function planSides(list) {
    const half = Math.ceil(list.length / 2);
    if (list.length < 2) return { A: list[0] ? list[0].r : 1, sides: [{ tpl: "row", items: [] }, { tpl: "row", items: list }] };
    const sideOf = (items, A) => items.length === 3 ? bestSide(items, A)
      : { tpl: "row", items, cost: trim(layoutCells("row", items.map((p) => p.r), A * 1000, 1000, 12), items.map((p) => p.r)) };
    let best = null;
    const idx = list.map((_, i) => i);
    // Every way of putting half the photos on the left, and every box shape.
    const combos = [];
    const pick = (start, chosen) => {
      if (chosen.length === half) { combos.push(chosen); return; }
      for (let i = start; i < list.length; i++) pick(i + 1, [...chosen, i]);
    };
    pick(0, []);
    for (const left of combos) {
      const L = left.map((i) => list[i]), R = idx.filter((i) => !left.includes(i)).map((i) => list[i]);
      if (!R.length) continue;
      for (let A = 0.6; A <= 2.2; A += 0.02) {
        const a = sideOf(L, A), b = sideOf(R, A);
        const cost = a.cost + b.cost;
        if (!best || cost < best.cost) best = { A, cost, sides: [a, b] };
      }
    }
    return best;
  }

  /* ---------- Home: a single row of photos around your signature ---------- */
  function renderHome(SITE, HOME, GALLERIES) {
    const strip = document.getElementById("home-strip");

    // Photos chosen in the editor; if none, the cover photos of the galleries
    // listed in "coverGalleries" (or of all galleries), in a random order.
    let picks = (HOME.photos || []).filter(Boolean).slice(0, 6);
    if (!picks.length) {
      const wanted = (HOME.coverGalleries || []).map(slugify);
      picks = GALLERIES
        .filter((g) => !wanted.length || wanted.includes(g.slug))
        .map((g) => g.cover || g.photos[0])
        .filter(Boolean);
      for (let i = picks.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [picks[i], picks[j]] = [picks[j], picks[i]];
      }
      picks = picks.slice(0, 6);
    }
    const photo = (src, i) => `
      <button type="button" class="strip-photo" data-i="${i}" aria-label="View photo ${i + 1} full screen" style="animation-delay:${200 + i * 110}ms">
        <img src="${esc(small(src))}" alt="Photograph by Terrence Cao">
      </button>`;
    const signature = HOME.signature
      ? `<img src="${esc(img(HOME.signature))}" alt="${esc(SITE.name)}">`
      : `<span>${esc(SITE.name)}</span>`;
    const sigHTML = `
      <a class="signature${HOME.signature ? " has-logo" : ""}" href="${URLS.galleries}" aria-label="View galleries">${signature}</a>
      <span class="strip-break" aria-hidden="true"></span>`;
    strip.innerHTML = sigHTML; // logo first, photos once their shapes are known

    // Find each photo's shape, then lay them out: on each side of the logo,
    // the tall photos sit next to the logo and the wide ones further out.
    const shapeOf = (src) => new Promise((done) => {
      const known = SIZES[img(src)];
      if (known) return done({ src, r: known[0] / known[1] });  // no need to wait for the download
      const im = new Image();
      im.onload = () => done({ src, r: im.naturalWidth / im.naturalHeight || 1 });
      im.onerror = () => done(null);
      im.src = img(src);
    });
    Promise.all(picks.map(shapeOf)).then((list) => {
      list = list.filter(Boolean);
      // Three photos on each side of the logo. Both sides are boxes of exactly
      // the same size, so the logo sits in the exact middle. The photos are
      // shared out, and arranged inside each box, so as little as possible of
      // any photo is trimmed to fit.
      const plan = planSides(list);
      let n = 0;
      const sides = plan.sides.map((s) => ({ ...s, tiles: s.items.map((p) => { p.i = n++; return p; }) }));
      const sideHTML = (s, k) => `<div class="strip-side" data-side="${k}">${s.items.map((p) => photo(p.src, p.i)).join("")}</div>`;
      strip.insertAdjacentHTML("afterbegin", sideHTML(sides[0], 0));
      strip.insertAdjacentHTML("beforeend", sideHTML(sides[1], 1));
      const tiles = [...strip.querySelectorAll(".strip-photo")].sort((a, b) => a.dataset.i - b.dataset.i);
      tiles.forEach((t) => t.classList.add("sized"));

      // Clicking a photo opens it full screen; the arrows go through all of them.
      const ordered = [];
      list.forEach((p) => { ordered[p.i] = img(p.src); });
      setupLightbox(ordered, strip);

      const fit = () => {
        const mobile = window.matchMedia("(max-width: 760px)").matches;
        const g = parseFloat(getComputedStyle(strip).columnGap) || 0;
        const header = document.querySelector(".site-header");
        const hCap = Math.max(160, window.innerHeight - (header ? header.offsetHeight : 0) - (mobile ? 140 : 90));
        const sig = strip.querySelector(".signature");
        let H;
        if (mobile) H = Math.min(strip.clientWidth / plan.A, hCap / 2);
        else H = Math.min((strip.clientWidth - sig.offsetWidth - 2 * g) / (2 * plan.A), hCap);
        H = Math.max(H, 60);
        const W = H * plan.A;
        sides.forEach((s, k) => {
          const box = strip.querySelector(`.strip-side[data-side="${k}"]`);
          box.style.width = W + "px"; box.style.height = H + "px";
          layoutCells(s.tpl, s.items.map((p) => p.r), W, H, g).forEach((c, j) => {
            // The left box is a mirror image of the right one, so the
            // arrangement is the same on both sides of the logo.
            const x = k === 0 ? W - c.x - c.w : c.x;
            Object.assign(tiles[s.items[j].i].style, { left: x + "px", top: c.y + "px", width: c.w + "px", height: c.h + "px" });
          });
        });
      };
      fit();
      window.addEventListener("resize", fit);
    });

    // Shrink the name until its longest word fits between the photos.
    const span = strip.querySelector(".signature span");
    if (span) {
      const fitText = () => {
        span.style.fontSize = "";
        const box = span.parentElement;
        const room = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) * 2;
        let size = parseFloat(getComputedStyle(span).fontSize);
        while (span.scrollWidth > room && size > 14) {
          size -= 1;
          span.style.fontSize = size + "px";
        }
      };
      (document.fonts ? document.fonts.ready : Promise.resolve()).then(fitText);
      window.addEventListener("resize", fitText);
    }
  }


  /* ---------- Galleries: gallery tiles ---------- */
  // Which part of the cover photo the tile shows when it has to crop it:
  // "top", "center", "bottom", or a percentage down the photo such as "80%".
  function coverStyle(position) {
    const p = String(position || "").trim().toLowerCase();
    const y = { top: "0%", center: "50%", middle: "50%", bottom: "100%" }[p] ||
      (/^\d{1,3}(\.\d+)?%$/.test(p) ? p : "");
    return y ? ` style="object-position:50% ${y};transform-origin:50% ${y}"` : "";
  }
  function renderGalleries(GALLERIES) {
    const grid = document.getElementById("portfolio-grid");
    grid.innerHTML = GALLERIES.map((g, i) => {
      const cover = g.cover || g.photos[0];
      const soon = !g.photos.length;
      return `
      <a class="tile${soon ? " tile-soon" : ""}${g.wide ? " tile-wide" : ""}" href="${URLS.gallery(g.slug)}" style="animation-delay:${i * 120}ms">
        ${cover && !g.wide ? `<img src="${esc(small(cover))}" alt="${esc(`${g.title} photography by Terrence Cao`)}" loading="${i < 4 ? "eager" : "lazy"}"${coverStyle(g.coverPosition)}>` : ""}
        <div class="tile-overlay">
          <h2 class="tile-title">${esc(g.title)}</h2>
          ${g.wide ? "" : `<span class="tile-count">${soon ? "Coming soon" : `${g.photos.length} photograph${g.photos.length === 1 ? "" : "s"}`}</span>`}
        </div>
      </a>`;
    }).join("");

    // On touch screens there is no hover, so reveal the tile nearest the
    // middle of the screen as the visitor scrolls.
    if (window.matchMedia("(hover: none)").matches && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => e.target.classList.toggle("revealed", e.isIntersecting));
      }, { rootMargin: "-40% 0px -40% 0px" });
      grid.querySelectorAll(".tile").forEach((t) => io.observe(t));
    }
  }

  /* ---------- Single gallery page ---------- */
  function renderGallery(SITE, GALLERIES) {
    const slug = pageSlug("g");
    const index = GALLERIES.findIndex((g) => g.slug === slug);
    const g = GALLERIES[index];
    const head = document.getElementById("gallery-head");
    const wall = document.getElementById("masonry");

    if (!g) {
      head.innerHTML = `<a class="back-link" href="${URLS.galleries}">&larr; All galleries</a><h1>Gallery not found</h1>`;
      return;
    }
    document.title = `${g.title} — ${SITE.name}`;
    const about = `${g.title} photography by Terrence Cao${g.description ? ". " + g.description : "."}`;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = about;
    if (!document.querySelector('link[rel="canonical"]'))
      document.head.appendChild(Object.assign(document.createElement("link"),
        { rel: "canonical", href: `https://terrencecaophoto.com/${enc(g.slug)}` }));
    head.innerHTML = `
      <a class="back-link" href="${URLS.galleries}">&larr; All galleries</a>
      <h1>${esc(g.title)}</h1>
      ${g.description ? `<p>${esc(g.description.trim().replace(/ (\S+)$/, "\u00a0$1"))}</p>` : ""}
      ${g.caption ? `<div class="gallery-caption">${paragraphs(g.caption)}</div>` : ""}`;

    if (g.photos.length) renderWall(wall, g.photos, g.title);
    else wall.outerHTML = `<p class="coming-soon">Coming soon</p>`;

    if (GALLERIES.length > 1) {
      const prev = GALLERIES[(index - 1 + GALLERIES.length) % GALLERIES.length];
      const next = GALLERIES[(index + 1) % GALLERIES.length];
      document.getElementById("gallery-nav").innerHTML = `
        <a href="${URLS.gallery(prev.slug)}">&larr; ${esc(prev.title)}</a>
        <a href="${URLS.gallery(next.slug)}">${esc(next.title)} &rarr;</a>`;
    }

    if (g.photos.length) setupLightbox(g.photos.map(img), wall);
  }

  // The column of photos on a gallery or award page.
  function renderWall(wall, photos, title) {
    wall.innerHTML = photos.map((p, i) => `
      <button type="button" data-i="${i}" aria-label="Open photo ${i + 1}">
        <img src="${esc(small(p))}" alt="${esc(`${title} photograph ${i + 1} by Terrence Cao`)}" loading="lazy"${SIZES[img(p)] ? ` width="${SIZES[img(p)][0]}" height="${SIZES[img(p)][1]}"` : ""}>
      </button>`).join("");
    wall.querySelectorAll("img").forEach((el) => {
      if (el.complete) el.classList.add("loaded");
      else el.addEventListener("load", () => el.classList.add("loaded"));
    });
    balanceColumns(wall, photos.map((p) => {
      const s = SIZES[img(p)];
      return s && s[0] ? s[1] / s[0] : 1;
    }));
  }

  /* ---------- Award gallery page: award.html?a=award-name ---------- */
  function renderAward(SITE, ABOUT) {
    const AWARDS = (ABOUT.awards || []).filter((a) => a && a.title && a.gallery !== false)
      .map((a) => ({ ...a, slug: slugify(a.title), photos: (a.photos || []).filter(Boolean) }));
    const slug = pageSlug("a");
    const index = AWARDS.findIndex((a) => a.slug === slug);
    const a = AWARDS[index];
    const head = document.getElementById("gallery-head");
    const wall = document.getElementById("masonry");
    const back = `<a class="back-link" href="${URLS.about}">&larr; All awards</a>`;

    if (!a) {
      head.innerHTML = `${back}<h1>Award not found</h1>`;
      return;
    }
    document.title = `${a.title} — ${SITE.name}`;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = `Award-winning photographs by Terrence Cao in the ${a.title}${a.details ? ": " + a.details : "."}`;
    if (!document.querySelector('link[rel="canonical"]'))
      document.head.appendChild(Object.assign(document.createElement("link"),
        { rel: "canonical", href: `https://terrencecaophoto.com/awards/${enc(a.slug)}` }));
    head.innerHTML = `
      ${back}
      <h1>${esc(a.title)}</h1>
      ${a.details ? `<p>${esc(a.details)}${a.year ? ` &middot; ${esc(a.year)}` : ""}</p>` : ""}
      ${a.link ? `<p><a class="award-site" href="${esc(a.link)}" target="_blank" rel="noopener">Visit the competition website &rarr;</a></p>` : ""}`;

    if (a.photos.length) {
      renderWall(wall, a.photos, a.title);
      setupLightbox(a.photos.map(img), wall);
    } else {
      wall.outerHTML = `<p class="award-empty">Photos coming soon.</p>`;
    }

    if (AWARDS.length > 1) {
      const prev = AWARDS[(index - 1 + AWARDS.length) % AWARDS.length];
      const next = AWARDS[(index + 1) % AWARDS.length];
      document.getElementById("gallery-nav").innerHTML = `
        <a href="${URLS.award(prev.slug)}">&larr; ${esc(prev.title)}</a>
        <a href="${URLS.award(next.slug)}">${esc(next.title)} &rarr;</a>`;
    }
  }

  // Split the photos into columns whose heights come out as close to equal as
  // possible, so no column runs far below the others. Each photo's height is
  // known from its shape, so this is worked out before any photo downloads.
  function balanceColumns(wall, ratios) {
    const tiles = [...wall.children];
    const GAP = LAYOUT.photoGap ?? 16, MAX_COLS = Math.max(1, LAYOUT.galleryColumns || 3);
    const MIN_COL = MAX_COLS >= 4 ? 220 : 320;
    // One photo per row: keep it from getting bigger than a screen.
    if (MAX_COLS === 1) Object.assign(wall.style, { maxWidth: "1100px", marginLeft: "auto", marginRight: "auto" });
    let lastCount = 0;

    const arrange = () => {
      const width = wall.clientWidth - parseFloat(getComputedStyle(wall).paddingLeft) * 2;
      const count = Math.max(1, Math.min(MAX_COLS, Math.floor((width + GAP) / (MIN_COL + GAP)), tiles.length));
      if (count === lastCount) return;
      lastCount = count;
      const colW = (width - GAP * (count - 1)) / count;
      const h = ratios.map((r) => r + GAP / colW); // each photo's height plus its gap, in column widths

      const sum = (c) => c.reduce((t, i) => t + h[i], 0);
      const spread = (cs) => { const s = cs.map(sum); return Math.max(...s) - Math.min(...s); };

      // Put photos one by one into whichever column is shortest so far, then
      // keep moving or swapping photos between columns while that brings the
      // column bottoms closer together.
      const solve = (order) => {
        const cols = Array.from({ length: count }, () => []);
        order.forEach((i) => {
          let best = 0;
          for (let c = 1; c < count; c++) if (sum(cols[c]) < sum(cols[best])) best = c;
          cols[best].push(i);
        });
        for (let round = 0; round < 500 && count > 1; round++) {
          const sums = cols.map(sum);
          let bestGain = 1e-9, move = null;
          for (let p = 0; p < count; p++) for (let q = 0; q < count; q++) {
            if (sums[p] <= sums[q]) continue; // only shift height from taller p to shorter q
            const diff = sums[p] - sums[q];
            cols[p].forEach((a, ai) => {
              // Shifting d from p to q lowers their squared heights by 2d(diff - d).
              const tryShift = (d, bi) => {
                const gain = 2 * d * (diff - d);
                if (d > 0 && gain > bestGain) { bestGain = gain; move = [p, q, ai, bi]; }
              };
              tryShift(h[a], -1);
              cols[q].forEach((b, bi) => tryShift(h[a] - h[b], bi));
            });
          }
          if (!move) break;
          const [p, q, ai, bi] = move;
          const a = cols[p].splice(ai, 1)[0];
          if (bi >= 0) cols[p].push(cols[q].splice(bi, 1)[0]);
          cols[q].push(a);
        }
        return cols;
      };

      // Try several starting orders and keep the most even result. The
      // shuffles use a fixed seed so the layout is the same on every visit.
      const inOrder = ratios.map((_, i) => i);
      let seed = 12345;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      let cols = solve(inOrder);
      const starts = [[...inOrder].sort((x, y) => h[y] - h[x])];
      for (let t = 0; t < 40; t++) starts.push([...inOrder].sort(() => rand() - 0.5));
      starts.forEach((o) => { const c = solve(o); if (spread(c) < spread(cols) - 1e-9) cols = c; });

      wall.replaceChildren(...cols.map((c) => {
        const col = document.createElement("div");
        col.className = "masonry-col";
        c.sort((x, y) => x - y).forEach((i) => col.append(tiles[i]));
        return col;
      }));
    };
    arrange();
    window.addEventListener("resize", arrange);
  }

  /* ---------- Lightbox ----------
     Clicking a photo grows it out of its spot in the grid to full size, and
     closing shrinks it back into place. Everything moves on springs written
     out below (no animation library). Swipe sideways between photos, drag
     down to close. With "reduce motion" turned on, it cross-fades instead. */
  const STEP = 1 / 240; // springs are advanced in small fixed steps
  // x: current value, v: velocity per second, target: where it's heading
  function stepSpring(s, dt, response = 0.4) {
    const k = ((2 * Math.PI) / response) ** 2; // stiffness
    const c = (4 * Math.PI) / response;        // damping ratio 1 = no bounce
    s.v += (-k * (s.x - s.target) - c * s.v) * dt;
    s.x += s.v * dt;
  }
  const makeSpring = (x, eps) => ({ x, v: 0, target: x, eps });
  // Once a spring has all but stopped, put it exactly on its target.
  const settle = (s) => {
    if (Math.abs(s.x - s.target) > s.eps || Math.abs(s.v) > s.eps * 10) return false;
    s.x = s.target;
    s.v = 0;
    return true;
  };
  const freeze = (s) => { s.target = s.x; s.v = 0; };
  const put = (s, x) => { s.x = s.target = x; s.v = 0; };
  const rubber = (over, size) => (1 - 1 / (over * 0.55 / size + 1)) * size;
  const unrubber = (y, size) => (1 / (1 - Math.min(y / size, 0.999)) - 1) * size / 0.55;
  const mix = (a, b, t) => (t === 1 ? b : t === 0 ? a : a + (b - a) * t);
  const mixRect = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });
  const rectOf = (el) => {
    const r = el && el.getBoundingClientRect();
    return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };

  function setupLightbox(photos, wall) {
    const N = photos.length;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const still = () => motion.matches;
    const lb = document.createElement("div");
    lb.className = "lightbox";
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-label", "Photo viewer");
    lb.innerHTML = `
      <div class="lb-bg"></div>
      <div class="lb-slides"></div>
      <div class="lb-ghosts"></div>
      <div class="lb-controls">
        <button type="button" class="lb-btn lb-close" aria-label="Close">&times;</button>
        <button type="button" class="lb-btn lb-prev" aria-label="Previous">&#8249;</button>
        <button type="button" class="lb-btn lb-next" aria-label="Next">&#8250;</button>
        <div class="lb-counter"></div>
      </div>`;
    document.body.append(lb);
    const $ = (sel) => lb.querySelector(sel);
    const bg = $(".lb-bg"), slidesEl = $(".lb-slides"), ghostsEl = $(".lb-ghosts");
    const controls = $(".lb-controls"), counter = $(".lb-counter");
    const closeBtn = $(".lb-close"), prevBtn = $(".lb-prev"), nextBtn = $(".lb-next");

    const thumbBtn = (i) => wall.querySelector(`button[data-i="${i}"]`);
    const thumbImg = (i) => { const b = thumbBtn(i); return b && b.querySelector("img"); };

    // Screen size, the room left around a full-size photo for the controls,
    // and the distance from one photo to the next in the strip.
    let W = 0, H = 0, S = 0, padX = 20, padY = 56;
    const measure = () => {
      W = lb.clientWidth || window.innerWidth;
      H = lb.clientHeight || window.innerHeight;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      padX = 1.25 * rem;
      padY = 3.5 * rem;
      S = W + 2.5 * rem;
    };
    const shapeOf = (i) => {
      const d = SIZES[photos[i]];
      if (d && d[0] && d[1]) return d;
      const t = thumbImg(i);
      if (t && t.naturalWidth) return [t.naturalWidth, t.naturalHeight];
      const r = rectOf(t);
      return r ? [r.w, r.h] : [3, 2];
    };
    // Full size: as large as fits on screen, whole and uncropped, centred.
    const fullRect = (i) => {
      const [w, h] = shapeOf(i);
      const s = Math.max(0, Math.min((W - 2 * padX) / w, (H - 2 * padY) / h));
      return { x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s };
    };
    // Where the photo sits in the grid (a speck in the middle if it's missing).
    const thumbRect = (i, F) => rectOf(thumbImg(i)) ||
      { x: F.x + F.w / 2 - 1, y: F.y + F.h / 2 - 1, w: 2, h: (2 * F.h) / F.w };

    // One slide per photo near the one on show, side by side in a strip.
    const slides = new Map();
    const place = (s, i) => {
      s.rect = fullRect(i);
      Object.assign(s.ph.style, {
        left: s.rect.x + "px", top: s.rect.y + "px", width: s.rect.w + "px", height: s.rect.h + "px",
      });
    };
    const makeSlide = (i) => {
      const el = document.createElement("div");
      el.className = "lb-slide";
      const ph = document.createElement("div");
      ph.className = "lb-photo";
      // The grid's copy is usually downloaded already, so it shows at once;
      // the full-size photo on top covers it as soon as it arrives.
      const t = thumbImg(i);
      const quick = t && t.complete && t.naturalWidth ? t.currentSrc || t.src : small(photos[i]);
      [quick, photos[i]].forEach((src, k) => {
        const im = new Image();
        im.alt = k ? (t && t.alt) || "" : "";
        im.draggable = false;
        im.decoding = "async";
        im.src = src;
        ph.append(im);
      });
      el.append(ph);
      slidesEl.append(el);
      const s = { el, ph, rect: null };
      place(s, i);
      return s;
    };
    const fetched = {};
    const prefetch = (i) => {
      if (i < 0 || i >= N || fetched[i]) return;
      fetched[i] = [small(photos[i]), photos[i]].map((src) => Object.assign(new Image(), { src }));
    };

    let current = 0;  // the photo on show
    let act = 0;      // the photo that travels between the grid and full size
    let isOpen = false, closing = false, landed = false, gesture = null;
    let T = null, Ffrom = null; // that photo's rectangle in the grid, and at full size
    const P = makeSpring(0, 1e-4);   // 0 = on its thumbnail, 1 = full size
    const OFF = makeSpring(0, 0.05); // the strip's sideways offset, px
    const OX = makeSpring(0, 0.05), OY = makeSpring(0, 0.05), SC = makeSpring(1, 1e-4); // a drag's move and shrink
    const BG = makeSpring(1, 1e-4);  // how solid the background is while dragging down
    const springs = [P, OFF, OX, OY, SC, BG];
    const fade = { x: 1, target: 1 }; // reduced motion: the whole lightbox cross-fades
    let ghosts = [];                  // reduced motion: old photos fading out over the new one
    let hidden = null;                // the thumbnail whose photo is out of the grid

    const hideThumb = (i) => {
      const b = thumbBtn(i);
      if (hidden && hidden !== b) hidden.style.visibility = "";
      if (b) b.style.visibility = "hidden";
      hidden = b;
    };
    const showThumb = () => {
      if (hidden) hidden.style.visibility = "";
      hidden = null;
    };

    // The travelling photo's rectangle: between grid and full size, plus any drag.
    const drawn = () => {
      const R = mixRect(T, Ffrom, P.x);
      const w = R.w * SC.x, h = R.h * SC.x;
      return { x: R.x + R.w / 2 + OX.x - w / 2, y: R.y + R.h / 2 + OY.x - h / 2, w, h };
    };
    const atRest = (s) => P.x === 1 && !OX.x && !OY.x && SC.x === 1 && Ffrom === s.rect;

    const ensureSlides = () => {
      const lo = Math.max(0, Math.min(current - 1, current + Math.floor((-OFF.x - W) / S)));
      const hi = Math.min(N - 1, Math.max(current + 1, current + Math.ceil((-OFF.x + W) / S)));
      slides.forEach((s, j) => {
        if ((j < lo || j > hi) && j !== act) { s.el.remove(); slides.delete(j); }
      });
      for (let j = lo; j <= hi; j++) if (!slides.has(j)) slides.set(j, makeSlide(j));
      if (!slides.has(act)) slides.set(act, makeSlide(act));
    };

    // Transforms go straight onto the page every frame.
    function render() {
      ensureSlides();
      const rm = still();
      slides.forEach((s, j) => {
        const dx = (j - current) * S + (rm ? 0 : OFF.x);
        s.el.style.transform = dx ? `translate3d(${dx}px,0,0)` : "";
        let t = "";
        if (j === act && !rm && !atRest(s)) {
          const D = drawn(), F = s.rect;
          t = `translate3d(${D.x - F.x}px,${D.y - F.y}px,0) scale(${D.w / F.w},${D.h / F.h})`;
        }
        s.ph.style.transform = t;
      });
      const o = rm ? 1 : Math.min(1, Math.max(0, P.x * BG.x));
      bg.style.opacity = o;
      controls.style.opacity = o;
      lb.style.opacity = rm ? fade.x : "";
      ghosts.forEach((g) => { g.el.style.opacity = g.x; });
    }

    // One animation loop for everything; it stops when nothing is moving.
    let raf = 0, last = 0, acc = 0;
    const kick = () => {
      if (raf) return;
      last = performance.now();
      acc = 0;
      raf = requestAnimationFrame(frame);
    };
    function frame() {
      raf = 0;
      const now = performance.now();
      acc += Math.min(Math.max(now - last, 0) / 1000, 1 / 30);
      last = now;
      for (; acc >= STEP; acc -= STEP) {
        if (!gesture) springs.forEach((s) => stepSpring(s, STEP, closing ? 0.28 : 0.4));
        const d = STEP / 0.25;
        fade.x = fade.x < fade.target ? Math.min(fade.target, fade.x + d) : Math.max(fade.target, fade.x - d);
        ghosts.forEach((g) => { g.x = Math.max(0, g.x - d); });
      }
      ghosts = ghosts.filter((g) => g.x > 0 || (g.el.remove(), false));
      let resting = springs.map(settle).every(Boolean) && fade.x === fade.target && !ghosts.length;
      render();
      if (closing && resting) {
        if (landed) return finishClose();
        landed = true; // show it exactly on its thumbnail for a frame, then hand over
        resting = false;
      }
      if (!resting) raf = requestAnimationFrame(frame);
    }

    const update = () => {
      counter.textContent = `${current + 1} / ${N}`;
      prevBtn.setAttribute("aria-disabled", N < 2);
      nextBtn.setAttribute("aria-disabled", N < 2);
      [1, -1, 2, -2].forEach((d) => prefetch((current + d + N) % N));
    };

    // Scroll the page behind so the photo on show is in view in the grid,
    // so closing lands you right where you left off.
    const reveal = (i) => {
      const b = thumbBtn(i);
      if (!b) return;
      const r = b.getBoundingClientRect();
      const header = document.querySelector(".site-header");
      const top = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
      if (r.top >= top && r.bottom <= window.innerHeight) return;
      const room = window.innerHeight - top;
      window.scrollTo({ top: window.scrollY + r.top - top - Math.max(0, (room - r.height) / 2), behavior: "instant" });
    };

    function open(i) {
      if (isOpen) return;
      isOpen = true;
      closing = landed = false;
      lb.classList.remove("closing");
      current = act = i;
      springs.forEach((s) => put(s, s === SC || s === BG ? 1 : 0));
      const bar = window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = "hidden";
      if (bar > 0) document.body.style.paddingRight = bar + "px";
      lb.classList.add("open");
      measure();
      ensureSlides();
      const s = slides.get(i);
      Ffrom = s.rect;
      T = thumbRect(i, s.rect);
      if (still()) {
        put(P, 1);
        fade.x = 0;
        fade.target = 1;
      } else {
        fade.x = fade.target = 1;
        P.target = 1;
        hideThumb(i);
      }
      update();
      render();
      kick();
      closeBtn.focus({ preventScroll: true });
    }

    // Closing shrinks the photo back into its spot in the grid. The viewer
    // drops behind the top bar while it does, so the photo never covers it.
    function close() {
      if (!isOpen || closing) return;
      closing = true;
      landed = false;
      lb.classList.add("closing");
      if (still()) { fade.target = 0; kick(); return; }
      reveal(current);
      ensureSlides();
      let D;
      if (act !== current) {
        D = slides.get(current).rect;
        act = current;
        hideThumb(current);
      } else D = drawn();
      T = thumbRect(current, slides.get(current).rect);
      // Restart the path from wherever the photo is drawn now, so nothing jumps.
      const p = Math.max(P.x, 0.05);
      P.x = p;
      Ffrom = {
        x: T.x + (D.x - T.x) / p, y: T.y + (D.y - T.y) / p,
        w: T.w + (D.w - T.w) / p, h: T.h + (D.h - T.h) / p,
      };
      put(OX, 0);
      put(OY, 0);
      put(SC, 1);
      P.target = 0;
      render();
      kick();
    }

    function finishClose() {
      isOpen = closing = landed = false;
      lb.classList.remove("open", "closing");
      lb.style.opacity = "";
      slides.forEach((s) => s.el.remove());
      slides.clear();
      ghosts.forEach((g) => g.el.remove());
      ghosts = [];
      showThumb();
      document.body.style.overflow = document.body.style.paddingRight = "";
      const b = thumbBtn(current);
      if (b) b.focus({ preventScroll: true });
    }

    function go(j) {
      if (!isOpen || closing) return;
      // Past the last photo comes the first again, and before the first, the last.
      let step = j - current;
      if (j < 0 || j >= N) {
        step = j < 0 ? -1 : 1;
        j = (j % N + N) % N;
      }
      if (j !== current) {
        if (still()) {
          const old = slides.get(current);
          if (old) {
            const el = old.el.cloneNode(true);
            el.style.transform = "";
            ghostsEl.append(el);
            ghosts.push({ el, x: 1 });
          }
        } else OFF.x += step * S;
        current = j;
        update();
        reveal(j);
        // Once the photo that opened is settled, the new one takes over its role.
        if (!still() && P.target === 1 && slides.has(act) && atRest(slides.get(act))) {
          ensureSlides();
          act = j;
          Ffrom = slides.get(j).rect;
          T = thumbRect(j, Ffrom);
          hideThumb(j);
        }
      }
      OFF.target = 0;
      render();
      kick();
    }

    // Express the photo as "between grid and full size, plus a drag", so a
    // finger can pick it up from exactly where it's drawn.
    const normalize = () => {
      const s = slides.get(current);
      if (!s || (act === current && Ffrom === s.rect)) return;
      let D;
      if (act !== current) {
        D = s.rect;
        act = current;
        hideThumb(current);
        T = thumbRect(current, s.rect);
      } else D = drawn();
      Ffrom = s.rect;
      const R = mixRect(T, Ffrom, P.x);
      put(SC, D.w / R.w);
      put(OX, D.x + D.w / 2 - (R.x + R.w / 2));
      put(OY, D.y + D.h / 2 - (R.y + R.h / 2));
    };

    // Rubber band past the first and last photo.
    const stretch = (raw) => current === 0 && raw > 0 ? rubber(raw, W)
      : current === N - 1 && raw < 0 ? -rubber(-raw, W) : raw;
    const unstretch = (off) => current === 0 && off > 0 ? unrubber(off, W)
      : current === N - 1 && off < 0 ? -unrubber(-off, W) : off;

    // The finger's speed over the last 100 ms (zero if it has paused), px/ms.
    const velocity = (g) => {
      const s = g.samples, end = s[s.length - 1];
      if (performance.now() - end.t > 80) return { vx: 0, vy: 0 };
      const start = s.find((q) => end.t - q.t <= 100);
      const dt = end.t - start.t;
      return dt > 0 ? { vx: (end.x - start.x) / dt, vy: (end.y - start.y) / dt } : { vx: 0, vy: 0 };
    };

    lb.addEventListener("pointerdown", (e) => {
      if (!isOpen || gesture || e.button > 0 || e.target.closest(".lb-btn")) return;
      if (still() && closing) return;
      e.preventDefault();
      try { lb.setPointerCapture(e.pointerId); } catch (err) { /* not a real pointer */ }
      const saved = springs.map((s) => s.target);
      const wasClosing = closing;
      let c0 = null;
      if (!still()) {
        springs.forEach(freeze); // hold everything exactly where it's drawn
        closing = false;
        normalize();
        const D = drawn();
        c0 = { x: D.x + D.w / 2, y: D.y + D.h / 2 };
      }
      gesture = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, axis: null,
        onPhoto: !!e.target.closest(".lb-photo"), saved, wasClosing, c0,
        raw0: unstretch(OFF.x), sc0: SC.x, bg0: BG.x,
        samples: [{ t: performance.now(), x: e.clientX, y: e.clientY }],
      };
      render();
    });

    lb.addEventListener("pointermove", (e) => {
      const g = gesture;
      if (!g || e.pointerId !== g.id) return;
      g.x = e.clientX;
      g.y = e.clientY;
      const now = performance.now();
      g.samples.push({ t: now, x: g.x, y: g.y });
      while (g.samples.length > 2 && now - g.samples[0].t > 150) g.samples.shift();
      const dx = g.x - g.x0, dy = g.y - g.y0;
      if (!g.axis) {
        if (Math.hypot(dx, dy) < 6) return;
        g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      }
      if (still()) return; // decided when the finger lifts
      if (g.axis === "x") {
        put(OFF, stretch(g.raw0 + dx)); // the strip follows the finger 1:1
      } else {
        const down = Math.max(0, dy);
        const shrink = 1 - 0.35 * Math.min(1, down / H);
        const lift = dy >= 0 ? dy : -rubber(-dy, H);
        // The photo follows the finger and shrinks around the point you grabbed.
        const R = mixRect(T, Ffrom, P.x);
        const cx = g.x0 + (g.c0.x - g.x0) * shrink;
        const cy = g.y0 + lift + (g.c0.y - g.y0) * shrink;
        put(SC, g.sc0 * shrink);
        put(OX, cx - (R.x + R.w / 2));
        put(OY, cy - (R.y + R.h / 2));
        put(BG, g.bg0 * (1 - 0.85 * Math.min(1, down / (H * 0.5))));
      }
      render();
    });

    const release = (e) => {
      const g = gesture;
      if (!g || e.pointerId !== g.id) return;
      gesture = null;
      springs.forEach((s, k) => { s.target = g.saved[k]; });
      if (!g.axis || e.type === "pointercancel") {
        // A tap carries on with whatever was happening; a tap off the photo closes.
        if (g.wasClosing) closing = true;
        if (e.type === "pointerup" && !g.onPhoto) close();
        kick();
        return;
      }
      const { vx, vy } = velocity(g);
      if (g.axis === "x") {
        // Where a flick would coast to; go to the nearest photo, at most one away.
        const pos = still() ? -(g.x - g.x0) : -OFF.x;
        const aim = pos - vx * (0.998 / (1 - 0.998));
        const d = Math.max(-1, Math.min(1, Math.round(aim / S)));
        if (!still()) OFF.v = vx * 1000;
        go(current + d);
        if (g.wasClosing) closing = true;
        kick();
      } else if (vy > 0.3 || g.y - g.y0 > 0.15 * H) {
        close();
        if (!still()) {
          const span = Ffrom.y + Ffrom.h / 2 - (T.y + T.h / 2);
          if (Math.abs(span) > 1) P.v = Math.max(-8, Math.min(0, (vy * 1000) / span));
        }
      } else {
        // Not far or fast enough: spring back to full size.
        P.target = SC.target = BG.target = 1;
        OX.target = OY.target = OFF.target = 0;
        if (!still()) OY.v = vy * 1000;
        kick();
      }
    };
    lb.addEventListener("pointerup", release);
    lb.addEventListener("pointercancel", release);

    wall.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (b) open(+b.dataset.i);
    });
    closeBtn.addEventListener("click", close);
    prevBtn.addEventListener("click", () => go(current - 1));
    nextBtn.addEventListener("click", () => go(current + 1));
    document.addEventListener("keydown", (e) => {
      if (!isOpen || closing) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") go(current - 1);
      else if (e.key === "ArrowRight") go(current + 1);
      else if (e.key === "Tab") { // keep keyboard focus inside the lightbox
        const list = [closeBtn, prevBtn, nextBtn];
        const k = list.indexOf(document.activeElement);
        list[(k + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
      } else return;
      e.preventDefault();
    });
    window.addEventListener("resize", () => {
      if (!isOpen) return;
      measure();
      slides.forEach((s, j) => {
        const was = s.rect === Ffrom;
        place(s, j);
        if (was) Ffrom = s.rect;
      });
      render();
    });
  }

  /* ---------- About ---------- */
  function renderAbout(ABOUT) {
    const el = document.getElementById("about");
    const awards = (ABOUT.awards || []).length ? `
      <div class="about-awards">
        <h2>${esc(ABOUT.awardsHeading || "Awards")}</h2>
        <ul class="awards">${ABOUT.awards.map((a) => `
          <li class="award">
            ${a.title && a.gallery !== false
              ? `<a class="award-logo" href="${URLS.award(slugify(a.title))}" aria-label="${esc(a.title)} photos">${a.logo ? `<img src="${esc(img(a.logo))}" alt="">` : ""}</a>`
              : `<span class="award-logo">${a.logo ? `<img src="${esc(img(a.logo))}" alt="">` : ""}</span>`}
            <span class="award-text">
              ${a.link
                ? `<a class="award-title" href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.title || "")}</a>`
                : `<span class="award-title">${esc(a.title || "")}</span>`}
              ${a.details ? `<span class="award-org">${esc(a.details)}</span>` : ""}
            </span>
            ${a.year ? `<span class="award-year">${esc(a.year)}</span>` : ""}
          </li>`).join("")}
        </ul>
      </div>` : "";
    el.innerHTML = `
      ${awards}
      <div class="about-side">
        ${ABOUT.portrait ? `<img class="about-photo" src="${esc(img(ABOUT.portrait))}" alt="Terrence Cao, photographer">` : ""}
        ${ABOUT.headline ? `<h1>${esc(ABOUT.headline)}</h1>` : ""}
        ${paragraphs(ABOUT.bio)}
        ${ABOUT.buttonText ? `<a class="button" href="${URLS.contact}">${esc(ABOUT.buttonText)}</a>` : ""}
      </div>`;
  }


  /* ---------- Contact ---------- */
  function renderContact(SITE, CONTACT) {
    document.getElementById("contact-intro").innerHTML = `
      <h1>${esc(CONTACT.headline)}</h1>
      ${paragraphs(CONTACT.intro)}
      ${CONTACT.showEmail !== false && SITE.email
        ? `<p>Or email me directly at <a href="mailto:${esc(SITE.email)}">${esc(SITE.email)}</a></p>` : ""}
      ${CONTACT.photo ? `<img class="contact-photo" src="${esc(img(CONTACT.photo))}" alt="">` : ""}`;

    const form = document.getElementById("contact-form");
    const select = form.querySelector("#subject");
    const interests = CONTACT.interests || [];
    if (interests.length) select.innerHTML = interests.map((o) => `<option>${esc(o)}</option>`).join("");
    else select.closest(".field").remove();
    form.querySelector("button[type=submit]").textContent = CONTACT.buttonText || "Send message";
    const status = form.querySelector(".form-status");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      if (data.get("_honey")) return; // spam bot filled the hidden field

      // Messages are emailed to you by Web3Forms (using your access key).
      // Without a key, FormSubmit is used with the email in Site settings.
      const subject = `New message from ${data.get("name")} — ${data.get("subject") || "website"}`;
      let endpoint, body, headers = { Accept: "application/json" };
      if (SITE.web3formsKey) {
        endpoint = "https://api.web3forms.com/submit";
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({
          access_key: SITE.web3formsKey,
          subject,
          from_name: SITE.name || "Website",
          name: data.get("name"),
          email: data.get("email"),
          "interested in": data.get("subject") || "",
          message: data.get("message"),
          botcheck: "",
        });
      } else if (SITE.formEndpoint || SITE.email) {
        endpoint = SITE.formEndpoint || `https://formsubmit.co/ajax/${encodeURIComponent(SITE.email)}`;
        data.append("_subject", subject);
        data.append("_template", "table");
        data.append("_captcha", "false");
        body = data;
      } else {
        status.className = "form-status err";
        status.textContent = "This form isn't set up yet.";
        return;
      }

      const button = form.querySelector("button[type=submit]");
      button.disabled = true;
      status.className = "form-status";
      status.textContent = "Sending…";
      try {
        const res = await fetch(endpoint, { method: "POST", body, headers });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === "false" || json.success === false) {
          // e.g. FormSubmit hasn't been activated yet: say so instead of a vague error.
          console.warn("Contact form:", json.message || res.status);
          if (/activat/i.test(json.message || "")) {
            status.className = "form-status err";
            status.textContent = `This form is still being set up, so your message wasn't delivered. Please email me directly at ${SITE.email}.`;
            return;
          }
          throw new Error();
        }
        form.reset();
        status.className = "form-status ok";
        status.textContent = CONTACT.successMessage || "Thanks — your message has been sent.";
      } catch {
        status.className = "form-status err";
        status.textContent = SITE.email
          ? `Something went wrong. Please email me directly at ${SITE.email}.`
          : "Something went wrong. Please try again later.";
      } finally {
        button.disabled = false;
      }
    });
  }

  /* ---------- Start ---------- */
  async function start() {
    let SITE, data;
    try {
      const names = PAGE_FILES[page] || [];
      const results = await Promise.all(["site", ...names].map(load));
      SITE = results[0];
      data = Object.fromEntries(names.map((n, i) => [n, results[i + 1]]));
    } catch (err) {
      console.error(err);
      document.body.innerHTML = `
        <div style="max-width:560px;margin:15vh auto;padding:0 20px;font-family:system-ui;color:#ddd;line-height:1.6">
          ${err.typo ? `
          <h1 style="font-weight:400">There's a small typo in <b>${esc(err.typo)}</b></h1>
          <p>Open <b>content/${esc(err.typo)}</b> and check what you last changed.
          The usual cause is a missing or extra comma or quote mark, or curly quotes
          (“ ”) where there should be straight ones (").</p>` : `
          <h1 style="font-weight:400">The website couldn't load its content.</h1>
          <p>If you opened this file directly from your computer, double-click
          <b>preview.command</b> in the website folder instead. It opens the site
          the way it will look online.</p>`}
          <p style="color:#888;font-size:14px">${esc(err.message)}</p>
        </div>`;
      return;
    }

    SIZES = (data.galleries && data.galleries.sizes) || {};
    const GALLERIES = ((data.galleries && data.galleries.galleries) || [])
      .filter((g) => g && g.title)
      .map((g) => ({ ...g, slug: slugify(g.title), photos: (g.photos || []).filter(Boolean) }))
      // A gallery with no photos yet stays hidden, unless it's marked "coming soon".
      .filter((g) => g.photos.length || g.comingSoon);

    applyLayout(SITE.layout);
    renderChrome(SITE);
    if (page === "home") renderHome(SITE, data.home || {}, GALLERIES);
    if (page === "galleries") renderGalleries(GALLERIES);
    if (page === "gallery") renderGallery(SITE, GALLERIES);
    if (page === "award") renderAward(SITE, data.about || {});
    if (page === "about") renderAbout(data.about);
    if (page === "contact") renderContact(SITE, data.contact);
  }

  start();
})();
