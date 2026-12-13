/* The online half of the Website Editor (terrencecaophoto.com/edit).

   On your Mac, the editor talks to the small program started by
   Edit Website.command. Online there's no such program, so this file does
   the same jobs in the browser and saves the results straight to your
   website's files on GitHub:
     - photos are resized here (to 2400px, plus a 1200px copy for the grids)
     - changes are kept until you click "Publish to website", which saves
       them all to GitHub at once; GitHub then updates the live site.

   Signing in uses a private key ("fine-grained personal access token") from
   your GitHub account. It's kept only in this browser. */
window.EditorOnline = (function () {
  const REPO = "terrencecao28/terrencecao28.github.io";
  const BRANCH = "main";
  const NAMES = ["site", "home", "about", "contact", "galleries"];
  const RESERVED = ["index", "galleries", "gallery", "about", "contact", "award", "awards", "404", "css", "js",
    "images", "content", "sitemap", "robots", "photos", "add-photos", "edit", "editor"];
  const slugify = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  let token = localStorage.getItem("ghToken") || "";
  let base = null;            // the version of the website being edited (a commit)
  let paths = new Set();      // every file in the website
  let F = {};                 // the content files, as being edited
  let orig = {};              // ...and as they were
  const pending = new Map();  // file -> { sha } (new picture) or { content } (text) or null (delete)
  const previews = new Map(); // new picture -> a local preview of it
  let loaded = false;

  async function gh(path, opts = {}) {
    const headers = { Accept: opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" };
    if (opts.json !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch("https://api.github.com" + path, {
      method: opts.method || (opts.json !== undefined ? "POST" : "GET"), headers, cache: "no-store",
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined });
    if (!res.ok) {
      let m = ""; try { m = (await res.json()).message || ""; } catch (e) { /* no details */ }
      const err = new Error(res.status === 401 ? "Your sign-in key isn't valid any more. Sign out and sign in with a new one."
        : res.status === 403 || res.status === 404 ? "Your sign-in key isn't allowed to change the website. Check that it has Contents: Read and write for terrencecao28.github.io."
        : `GitHub said: ${m || res.status}`);
      err.status = res.status;
      throw err;
    }
    return opts.raw ? res.text() : res.status === 204 ? {} : res.json();
  }

  /* ---------- signing in ---------- */
  async function signIn(key) {
    token = key.trim();
    const repo = await gh(`/repos/${REPO}`);
    if (!repo.permissions || !repo.permissions.push) {
      token = "";
      throw new Error("That key can only read the website, not change it. Give it Contents: Read and write.");
    }
    localStorage.setItem("ghToken", token);
  }
  function signOut() { localStorage.removeItem("ghToken"); token = ""; location.reload(); }

  /* ---------- reading the website ---------- */
  async function fetchAll() {
    const ref = await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`);
    base = ref.object.sha;
    const commit = await gh(`/repos/${REPO}/git/commits/${base}`);
    const tree = await gh(`/repos/${REPO}/git/trees/${commit.tree.sha}?recursive=1`);
    paths = new Set(tree.tree.filter((t) => t.type === "blob").map((t) => t.path));
    await Promise.all(NAMES.map(async (n) => {
      orig[n] = await gh(`/repos/${REPO}/contents/content/${n}.json?ref=${base}`, { raw: true });
      F[n] = JSON.parse(orig[n]);
    }));
    pending.clear();
    loaded = true;
  }
  const text = (n) => JSON.stringify(F[n], null, 2) + "\n";
  const changedFiles = () => NAMES.filter((n) => text(n) !== orig[n]);
  const hasChanges = () => pending.size > 0 || changedFiles().length > 0;
  const exists = (p) => (paths.has(p) && pending.get(p) !== null) || (pending.has(p) && pending.get(p) !== null);
  const del = (p) => { if (paths.has(p)) pending.set(p, null); else pending.delete(p); };

  const thumbOf = (web) => previews.get(web) || web.replace("images/gallery/", "images/small/");
  const plist = (arr) => (arr || []).filter((p) => typeof p === "string")
    .map((p) => ({ file: p.split("/").pop(), web: p, thumb: thumbOf(p), broken: false }));

  function state() {
    const G = F.galleries;
    return {
      site: F.site, home: F.home, about: F.about, contact: F.contact,
      galleries: (G.galleries || []).map((g, i) => ({
        index: i, folder: g.folder || "", title: g.title || "", slug: slugify(g.title), description: g.description || "", caption: g.caption || "",
        comingSoon: !!g.comingSoon, wide: !!g.wide, coverPosition: g.coverPosition || "", cover: g.cover || "",
        photos: plist(g.photos) })),
      homePhotos: plist(F.home.photos),
      awardPhotos: (F.about.awards || []).map((a) => ({ folder: a.folder || "", photos: plist(a.photos) })),
      publish: { changed: hasChanges(), ahead: 0 },
    };
  }

  /* ---------- helpers for changes ---------- */
  const gallery = (i) => {
    const g = (F.galleries.galleries || [])[+i];
    if (!g) throw new Error("That gallery doesn't exist any more. Reload the page.");
    return g;
  };
  function info(g) {
    if (!g.folder) return;
    const lines = ["# Gallery settings (all optional). Lines starting with # are ignored.",
      `title: ${g.title}`, `description: ${g.description || ""}`];
    if (g.coverPosition) lines.push(`cover position: ${g.coverPosition}`);
    pending.set(`photos/${g.folder}/_info.txt`, { content: lines.join("\n") + "\n" });
  }
  function newFolder(title) {
    const used = new Set((F.galleries.galleries || []).map((g) => g.folder).filter(Boolean));
    [...paths, ...pending.keys()].forEach((p) => { const m = p.match(/^(?:photos|images\/gallery|images\/small)\/([^/]+)\//); if (m) used.add(m[1]); });
    let name = slugify(title) || "gallery", n = 2;
    const b = name;
    while (used.has(name)) name = `${b}-${n++}`;
    return name;
  }
  function checkTitle(title, except) {
    const slug = slugify(title);
    if (!slug) throw new Error("A gallery needs a name.");
    if (RESERVED.includes(slug)) throw new Error(`"${title}" can't be used as a gallery name: that address is already part of the site.`);
    if ((F.galleries.galleries || []).some((g) => g !== except && slugify(g.title) === slug)) throw new Error(`There's already a gallery called "${title}".`);
  }
  // Which list of photos a request is about: a gallery, the home page or an award.
  function target(q) {
    if (q.get("index") !== null) {
      const g = gallery(q.get("index"));
      if (!g.folder) { g.folder = newFolder(g.title); info(g); }
      return { list: g, dir: g.folder, gallery: g };
    }
    const name = q.get("gallery") || "";
    if (name === "_home") return { list: F.home, dir: "_home", max: 6 };
    if (name.startsWith("_awards/")) {
      const a = (F.about.awards || []).find((x) => x.folder === name.slice(8));
      if (!a) throw new Error("Save the award first, then add its photos.");
      return { list: a, dir: name };
    }
    const g = (F.galleries.galleries || []).find((x) => x.folder === name);
    if (!g) throw new Error("That gallery doesn't exist.");
    return { list: g, dir: g.folder, gallery: g };
  }

  /* ---------- pictures ---------- */
  async function resize(file, edge, quality) {
    let bmp;
    try { bmp = await createImageBitmap(file); }
    catch (e) { throw new Error(`Couldn't read ${file.name}. Try a JPG or PNG.`); }
    const s = Math.min(1, edge / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((done) => c.toBlob(done, "image/jpeg", quality));
    return { blob, w: c.width, h: c.height };
  }
  const base64 = (blob) => new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).split(",")[1]);
    r.onerror = fail;
    r.readAsDataURL(blob);
  });
  async function store(path, blob) {
    const b = await gh(`/repos/${REPO}/git/blobs`, { json: { content: await base64(blob), encoding: "base64" } });
    pending.set(path, { sha: b.sha });
  }
  function freeName(dir, name, ext) {
    let base = slugify(name.replace(/\.[^.]+$/, "")) || "photo", out = base, n = 2;
    while (exists(`${dir}/${out}${ext}`)) out = `${base}-${n++}`;
    return out + ext;
  }

  /* ---------- the editor's actions ---------- */
  const actions = {
    state: () => state(),

    async upload(q, body) {
      const t = target(q);
      t.list.photos = t.list.photos || [];
      if (t.max && t.list.photos.length >= t.max) throw new Error(`The home page has room for ${t.max} photos.`);
      const big = await resize(body, 2400, 0.82), small = await resize(big.blob, 1200, 0.78);
      const name = freeName(`images/gallery/${t.dir}/online`, q.get("name") || "photo", ".jpg");
      const web = `images/gallery/${t.dir}/online/${name}`;
      await store(web, big.blob);
      await store(`images/small/${t.dir}/online/${name}`, small.blob);
      previews.set(web, URL.createObjectURL(small.blob));
      F.galleries.sizes = F.galleries.sizes || {};
      F.galleries.sizes[web] = [big.w, big.h];
      t.list.photos.push(web);
      return { saved: name };
    },

    remove(q) {
      const t = target(q), web = q.get("web");
      if (!web || !(t.list.photos || []).includes(web)) throw new Error("That photo isn't there any more.");
      t.list.photos = t.list.photos.filter((p) => p !== web);
      if (t.list.cover === web) { t.list.cover = ""; delete t.list.coverFixed; }
      if (!web.includes("/online/")) {
        // A photo added on your Mac: your Mac puts its original in the Trash next time.
        t.list.removed = [...new Set([...(t.list.removed || []), web])];
      }
      del(web); del(web.replace("images/gallery/", "images/small/"));
      if (F.galleries.sizes) delete F.galleries.sizes[web];
      return { removed: web };
    },

    "order-photos"(q, body) {
      const order = body.order || [];
      const kind = q.get("kind");
      const list = kind === "gallery" ? gallery(q.get("index")) : kind === "home" ? F.home
        : (F.about.awards || []).find((a) => a.folder === q.get("folder"));
      if (!list) throw new Error("Not found.");
      list.photos = kind === "home" ? order.slice(0, 6) : [...order, ...(list.photos || []).filter((p) => !order.includes(p))];
    },

    "set-cover"(q, body) {
      const g = gallery(q.get("index"));
      if (!(g.photos || []).includes(body.web)) throw new Error("That photo isn't in this gallery.");
      g.cover = body.web; g.coverFixed = true;
    },

    "save-gallery"(q, body) {
      const g = gallery(q.get("index"));
      const title = (body.title || "").trim();
      checkTitle(title, g);
      g.title = title;
      g.description = (body.description || "").trim();
      const caption = (body.caption || "").trim();
      if (caption) g.caption = caption; else delete g.caption;
      for (const k of ["comingSoon", "wide"]) { if (body[k]) g[k] = true; else delete g[k]; }
      const pos = (body.coverPosition || "").trim();
      if (pos) g.coverPosition = pos; else delete g.coverPosition;
      info(g);
    },

    "create-gallery"(q) {
      const title = (q.get("title") || "").trim();
      checkTitle(title);
      const g = { title, description: "", cover: "", photos: [], folder: newFolder(title) };
      F.galleries.galleries.push(g);
      info(g);
      return { index: F.galleries.galleries.length - 1, folder: g.folder };
    },

    "delete-gallery"(q) {
      const g = gallery(q.get("index"));
      if (g.folder) {
        const pre = [`photos/${g.folder}/`, `images/gallery/${g.folder}/`, `images/small/${g.folder}/`];
        [...paths, ...pending.keys()].filter((p) => pre.some((x) => p.startsWith(x))).forEach(del);
        // Your Mac moves the gallery's originals to the Trash next time.
        if ([...paths].some((p) => p.startsWith(`photos/${g.folder}/`)))
          F.galleries.deletedFolders = [...new Set([...(F.galleries.deletedFolders || []), g.folder])];
      }
      (g.photos || []).forEach((p) => { if (F.galleries.sizes) delete F.galleries.sizes[p]; });
      F.galleries.galleries.splice(F.galleries.galleries.indexOf(g), 1);
    },

    "order-galleries"(q, body) {
      const gals = F.galleries.galleries;
      const order = (body.order || []).map(Number);
      if ([...order].sort((a, b) => a - b).join() !== gals.map((_, i) => i).join()) throw new Error("The gallery list changed. Reload the page.");
      F.galleries.galleries = order.map((i) => gals[i]);
    },

    "save-content"(q, body) {
      const name = q.get("name");
      if (!["site", "home", "about", "contact"].includes(name)) throw new Error("Unknown page.");
      if (name === "about") (body.awards || []).forEach((a) => delete a._oldSlug);
      F[name] = body;
    },

    async "upload-image"(q, body) {
      const name = q.get("name") || "picture";
      const keep = /\.(png|gif|webp)$/i.test(name);  // may have see-through parts
      const ext = keep ? name.slice(name.lastIndexOf(".")).toLowerCase() : ".jpg";
      const path = `images/uploads/${freeName("images/uploads", name, ext)}`;
      const blob = keep ? body : (await resize(body, 2000, 0.85)).blob;
      await store(path, blob);
      previews.set(path, URL.createObjectURL(blob));
      return { path };
    },

    async publish() {
      if (!hasChanges()) return { message: "Everything is already on the live site." };
      const ref = await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`);
      let parent = base;
      if (ref.object.sha !== base) {
        // Changed somewhere else (e.g. on your Mac) since this page loaded.
        const cmp = await gh(`/repos/${REPO}/compare/${base}...${ref.object.sha}`);
        const mine = new Set([...changedFiles().map((n) => `content/${n}.json`), ...pending.keys()]);
        if ((cmp.files || []).some((f) => mine.has(f.filename))) {
          throw new Error("Your website was changed somewhere else (probably on your Mac) since you opened this page, " +
            "so publishing now could undo those changes. Reload the page and make your changes again.");
        }
        parent = ref.object.sha;
      }
      const commit = await gh(`/repos/${REPO}/git/commits/${parent}`);
      const tree = [];
      changedFiles().forEach((n) => tree.push({ path: `content/${n}.json`, mode: "100644", type: "blob", content: text(n) }));
      pending.forEach((v, path) => {
        if (v === null) { if (paths.has(path)) tree.push({ path, mode: "100644", type: "blob", sha: null }); }
        else if (v.sha) tree.push({ path, mode: "100644", type: "blob", sha: v.sha });
        else tree.push({ path, mode: "100644", type: "blob", content: v.content });
      });
      const t = await gh(`/repos/${REPO}/git/trees`, { json: { base_tree: commit.tree.sha, tree } });
      const c = await gh(`/repos/${REPO}/git/commits`, { json: { message: "Update website (online editor)", tree: t.sha, parents: [parent] } });
      await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: "PATCH", json: { sha: c.sha } });
      await fetchAll();
      return { message: "Published! The live site updates in a minute or two." };
    },
  };

  // Same requests as the Mac editor makes ("/api/save-gallery?index=2", ...).
  async function call(path, opts = {}) {
    if (!loaded) await fetchAll();
    const url = new URL(path, location.href);
    const name = url.pathname.replace(/^\/api\//, "");
    const act = actions[name];
    if (!act) throw new Error("Not available online.");
    let body = opts.body;
    if (typeof body === "string") body = JSON.parse(body);
    return (await act(url.searchParams, body)) || { ok: true };
  }

  return { call, signIn, signOut, hasToken: () => !!token, hasChanges: () => loaded && hasChanges(),
    preview: (p) => previews.get(p) || p, repo: REPO };
})();
