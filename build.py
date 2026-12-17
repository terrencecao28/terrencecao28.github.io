#!/usr/bin/env python3
"""Builds the website that goes online, into the _site/ folder.

GitHub runs this by itself every time you push (see .github/workflows/), so
you never need to run it. It:
  - gives every page a clean address: terrencecaophoto.com/industrial
  - writes each page's text and photos into the page itself, so it shows
    straight away and Google can read it
  - makes the sitemap for Google and the "page not found" page
  - publishes only the website itself, never the private tools (the
    scripts, your original photos); the Website Editor goes online at /edit,
    where it only works for someone with your GitHub key

The preview (preview.command) uses this same file, so what you see there is
what goes online."""
import glob
import hashlib
import html
import json
import os
import re
import shutil
import sys
import unicodedata

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "_site")
SITE_URL = "https://terrencecaophoto.com"

# Copied online exactly as they are. Nothing else in the folder is published.
PUBLIC = ["css", "js", "images", "content", "robots.txt", "CNAME", "favicon.ico"]
# Addresses a gallery can't use, because the site already uses them.
RESERVED = {"index", "galleries", "gallery", "about", "contact", "award", "awards", "404",
            "css", "js", "images", "content", "sitemap", "robots", "photos", "add-photos", "edit", "editor"}
PAGE_FILES = {
    "home": ["home", "galleries"],
    "galleries": ["galleries"],
    "gallery": ["galleries"],
    "award": ["about", "galleries"],
    "about": ["about"],
    "contact": ["contact"],
    "notfound": [],
}

esc = lambda s: html.escape(str(s if s is not None else ""), quote=True)


def slugify(s):
    s = unicodedata.normalize("NFKD", str(s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "gallery"


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


def load(name):
    return json.loads(read(f"content/{name}.json"))


def file_hash(name):
    with open(os.path.join(ROOT, name), "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:10]


def paragraphs(text):
    parts = [t.strip() for t in re.split(r"\n\s*\n", str(text or "")) if t.strip()]
    return "".join(f"<p>{esc(t).replace(chr(10), '<br>')}</p>" for t in parts)


class Site:
    def __init__(self):
        self.data = {n: load(n) for n in ("site", "home", "galleries", "about", "contact")}
        self.SITE = self.data["site"]
        self.SIZES = self.data["galleries"].get("sizes") or {}
        gals = []
        for g in self.data["galleries"].get("galleries") or []:
            if not g or not g.get("title"):
                continue
            g = dict(g, slug=slugify(g["title"]), photos=[p for p in g.get("photos") or [] if p])
            if g["photos"] or g.get("comingSoon"):
                gals.append(g)
        self.GALLERIES = gals
        self.AWARDS = [dict(a, slug=slugify(a["title"]), photos=[p for p in a.get("photos") or [] if p])
                       for a in self.data["about"].get("awards") or []
                       if a and a.get("title") and a.get("gallery") is not False]
        for g in gals:
            if g["slug"] in RESERVED:
                sys.exit(f'A gallery can\'t be called "{g["title"]}": that address is already used by the site.')
        self.versions = {"css/style.css": file_hash("css/style.css"), "js/site.js": file_hash("js/site.js")}

    # ---------- small helpers, the same as in js/site.js ----------
    def img(self, p):
        src = p if isinstance(p, str) else (p or {}).get("src", "")
        return src[1:] if src.startswith("/") and not src.startswith("//") else src

    def small(self, p):
        src = self.img(p)
        return "images/small/" + src[15:] if src in self.SIZES and src.startswith("images/gallery/") else src

    # ---------- header & footer (js/site.js draws the same ones) ----------
    def header(self, page):
        S = self.SITE
        link = lambda href, label, keys: (
            f'<a href="{href}"{" class=\"active\" aria-current=\"page\"" if page in keys else ""}>{label}</a>')
        insta = (f'<a class="header-icon" href="{esc(S["instagram"])}" target="_blank" rel="noopener" aria-label="Instagram">'
                 '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6">'
                 '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/>'
                 '<circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg></a>') if S.get("instagram") else ""
        return (f'<header class="site-header"><a class="brand" href="/"><span class="brand-name">{esc(S.get("name"))}</span>'
                f'<span class="brand-tag">{esc(S.get("tagline"))}</span></a><nav class="nav">'
                f'{link("/galleries", "Galleries", ["galleries", "gallery"])}{link("/about", "About", ["about", "award"])}'
                f'{link("/contact", "Contact", ["contact"])}</nav>{insta}'
                '<button class="nav-toggle" aria-label="Menu" aria-expanded="false"><span></span><span></span><span></span></button></header>')

    def footer(self):
        S = self.SITE
        insta = f'<a href="{esc(S["instagram"])}" target="_blank" rel="noopener">Instagram</a>' if S.get("instagram") else ""
        return (f'<footer class="site-footer"><span>&copy; {__import__("datetime").date.today().year} {esc(S.get("name"))}. All rights reserved.</span>'
                f'<nav class="footer-links"><a href="/galleries">Galleries</a><a href="/about">About</a>'
                f'<a href="/contact">Contact</a>{insta}</nav></footer>')

    # ---------- what each page shows before js/site.js takes over ----------
    def tiles(self):
        out = []
        for i, g in enumerate(self.GALLERIES):
            cover = g.get("cover") or (g["photos"][0] if g["photos"] else None)
            soon = not g["photos"]
            cls = "tile" + (" tile-soon" if soon else "") + (" tile-wide" if g.get("wide") else "")
            im = (f'<img src="{esc(self.small(cover))}" alt="{esc(g["title"])} photography by Terrence Cao" '
                  f'loading="{"eager" if i < 4 else "lazy"}">') if cover and not g.get("wide") else ""
            n = len(g["photos"])
            count = "" if g.get("wide") else \
                f'<span class="tile-count">{"Coming soon" if soon else f"{n} photograph{"" if n == 1 else "s"}"}</span>'
            out.append(f'<a class="{cls}" href="/{g["slug"]}">{im}<div class="tile-overlay">'
                       f'<h2 class="tile-title">{esc(g["title"])}</h2>{count}</div></a>')
        return "".join(out)

    def wall(self, photos, title):
        out = []
        for i, p in enumerate(photos):
            s = self.SIZES.get(self.img(p))
            wh = f' width="{s[0]}" height="{s[1]}"' if s else ""
            out.append(f'<button type="button" data-i="{i}" aria-label="Open photo {i + 1}">'
                       f'<img src="{esc(self.small(p))}" alt="{esc(title)} photograph {i + 1} by Terrence Cao" loading="lazy"{wh}></button>')
        return "".join(out)

    def prev_next(self, items, i, base):
        if len(items) < 2:
            return ""
        prev, nxt = items[i - 1], items[(i + 1) % len(items)]
        return (f'<a href="{base}{prev["slug"]}">&larr; {esc(prev["title"])}</a>'
                f'<a href="{base}{nxt["slug"]}">{esc(nxt["title"])} &rarr;</a>')

    def about(self):
        A = self.data["about"]
        rows = []
        for a in A.get("awards") or []:
            logo = f'<img src="{esc(self.img(a["logo"]))}" alt="">' if a.get("logo") else ""
            if a.get("title") and a.get("gallery") is not False:
                logo = f'<a class="award-logo" href="/awards/{slugify(a["title"])}" aria-label="{esc(a["title"])} photos">{logo}</a>'
            else:
                logo = f'<span class="award-logo">{logo}</span>'
            title = (f'<a class="award-title" href="{esc(a["link"])}" target="_blank" rel="noopener">{esc(a.get("title"))}</a>'
                     if a.get("link") else f'<span class="award-title">{esc(a.get("title"))}</span>')
            org = f'<span class="award-org">{esc(a["details"])}</span>' if a.get("details") else ""
            year = f'<span class="award-year">{esc(a["year"])}</span>' if a.get("year") else ""
            rows.append(f'<li class="award">{logo}<span class="award-text">{title}{org}</span>{year}</li>')
        awards = (f'<div class="about-awards"><h2>{esc(A.get("awardsHeading") or "Awards")}</h2>'
                  f'<ul class="awards">{"".join(rows)}</ul></div>') if rows else ""
        side = (f'<img class="about-photo" src="{esc(self.img(A["portrait"]))}" alt="Terrence Cao, photographer">' if A.get("portrait") else "")
        side += f'<h1>{esc(A["headline"])}</h1>' if A.get("headline") else ""
        side += paragraphs(A.get("bio"))
        side += f'<a class="button" href="/contact">{esc(A["buttonText"])}</a>' if A.get("buttonText") else ""
        return f'{awards}<div class="about-side">{side}</div>'

    def contact_intro(self):
        C = self.data["contact"]
        out = f'<h1>{esc(C.get("headline"))}</h1>{paragraphs(C.get("intro"))}'
        if C.get("photo"):
            out += f'<img class="contact-photo" src="{esc(self.img(C["photo"]))}" alt="">'
        return out

    # ---------- putting a page together ----------
    def page(self, template, kind, title, description, path, fill=None, slug=None, image=None, noindex=False):
        h = read(template)
        h = h.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <base href="/">', 1)
        # One set of title / description / sharing tags, written for this page.
        h = re.sub(r'\s*<(meta|link) (name="description"|property="og:[a-z]+"|name="twitter:card"|rel="canonical"|name="robots")[^>]*>', "", h)
        h = re.sub(r"<title>.*?</title>", lambda m: "<title>" + esc(title) + "</title>", h, count=1, flags=re.S)
        url = SITE_URL + path
        image = SITE_URL + "/" + (image or "images/small/street/firstphotostreet.jpg")
        tags = [f'<meta name="description" content="{esc(description)}">']
        tags += ['<meta name="robots" content="noindex">'] if noindex else [f'<link rel="canonical" href="{esc(url)}">']
        tags += ['<meta property="og:type" content="website">',
                 f'<meta property="og:site_name" content="{esc(self.SITE.get("name"))}">',
                 f'<meta property="og:title" content="{esc(title)}">',
                 f'<meta property="og:description" content="{esc(description)}">',
                 f'<meta property="og:url" content="{esc(url)}">',
                 f'<meta property="og:image" content="{esc(image)}">',
                 '<meta name="twitter:card" content="summary_large_image">']
        h = h.replace("</title>", "</title>\n  " + "\n  ".join(tags), 1)
        for name, v in self.versions.items():
            h = re.sub(re.escape(name) + r"\?v=[0-9a-z]+", f"{name}?v={v}", h)
        # Visitor counter (GoatCounter), once its code is in content/site.json.
        gv = str(self.SITE.get("googleVerification") or "").strip()
        m = re.search(r'content="([^"]+)"', gv)  # the whole tag pasted, or just the code
        gv = re.sub(r"[^A-Za-z0-9_-]", "", m.group(1) if m else gv)
        if gv and path == "/":
            h = h.replace("</title>", f'</title>\n  <meta name="google-site-verification" content="{gv}">', 1)
        gc = str(self.SITE.get("goatcounter") or "").strip()
        if gc and not noindex:
            h = h.replace("</head>", f'  <script data-goatcounter="https://{esc(gc)}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>\n</head>', 1)

        # The page's content, its header and footer, and the content files it
        # needs (so it doesn't have to download them before showing anything).
        body_attrs = f' data-slug="{esc(slug)}"' if slug else ""
        top = self.header(kind)
        h = re.sub(r'(<body data-page="[a-z]+")>', lambda m: m.group(1) + body_attrs + ">\n  " + top, h, count=1)
        for el_id, inner in (fill or {}).items():
            h, n = re.subn(r'(<(\w+)[^>]*\bid="' + re.escape(el_id) + r'"[^>]*>)\s*(</\2>)',
                           lambda m: m.group(1) + inner + m.group(3), h, count=1)
            if not n:
                sys.exit(f"{template}: no empty #{el_id} to fill")
        data = {n: self.data[n] for n in ["site"] + PAGE_FILES[kind]}
        inline = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        h = h.replace('  <script src="js/site.js', f'  {self.footer()}\n  <script>window.SITE_DATA={inline}</script>\n  <script src="js/site.js', 1)
        return h

    def pages(self):
        """Every page of the site: {file name online: its contents}."""
        S, name = self.SITE, self.SITE.get("name", "")
        P = {}
        P["index.html"] = self.page("index.html", "home", name, S.get("description", ""), "/",
                                    {"home-strip": f'<a class="signature" href="/galleries" aria-label="View galleries"><span>{esc(name)}</span></a>'})
        titles = ", ".join(g["title"] for g in self.GALLERIES if g["photos"])
        P["galleries.html"] = self.page("galleries.html", "galleries", f"Galleries — {name}",
                                        f"Photo galleries by Terrence Cao: {titles}.", "/galleries",
                                        {"portfolio-grid": self.tiles()})
        P["about.html"] = self.page("about.html", "about", f"About — {name}",
                                    re.sub(r"<[^>]+>", " ", paragraphs(self.data["about"].get("bio")))[:155].strip() or S.get("description", ""),
                                    "/about", {"about": self.about()}, image=self.img(self.data["about"].get("portrait")) or None)
        P["contact.html"] = self.page("contact.html", "contact", f"Contact — {name}",
                                      "Contact Terrence Cao for prints, gallery shows, collaborations or modeling.",
                                      "/contact", {"contact-intro": self.contact_intro()})
        for i, g in enumerate(self.GALLERIES):
            head = (f'<a class="back-link" href="/galleries">&larr; All galleries</a><h1>{esc(g["title"])}</h1>'
                    + (f'<p>{esc(g["description"].strip()[::-1].replace(" ", "\u00a0", 1)[::-1])}</p>' if g.get("description") else "")
                    + (f'<div class="gallery-caption">{paragraphs(g["caption"])}</div>' if g.get("caption") else ""))
            fill = {"gallery-head": head, "gallery-nav": self.prev_next(self.GALLERIES, i, "/")}
            if g["photos"]:
                fill["masonry"] = self.wall(g["photos"], g["title"])
            cover = g.get("cover") or (g["photos"][0] if g["photos"] else None)
            P[g["slug"] + ".html"] = self.page(
                "gallery.html", "gallery", f'{g["title"]} — {name}',
                f'{g["title"]} photography by Terrence Cao' + (f'. {g["description"]}' if g.get("description") else "."),
                "/" + g["slug"], fill, slug=g["slug"], image=self.small(cover) if cover else None, noindex=not g["photos"])
        for i, a in enumerate(self.AWARDS):
            head = (f'<a class="back-link" href="/about">&larr; All awards</a><h1>{esc(a["title"])}</h1>'
                    + (f'<p>{esc(a["details"])}{" &middot; " + esc(a["year"]) if a.get("year") else ""}</p>' if a.get("details") else ""))
            fill = {"gallery-head": head, "gallery-nav": self.prev_next(self.AWARDS, i, "/awards/")}
            if a["photos"]:
                fill["masonry"] = self.wall(a["photos"], a["title"])
            P[f'awards/{a["slug"]}.html'] = self.page(
                "award.html", "award", f'{a["title"]} — {name}',
                f'Award-winning photographs by Terrence Cao in the {a["title"]}' + (f': {a["details"]}' if a.get("details") else "."),
                f'/awards/{a["slug"]}', fill, slug=a["slug"],
                image=self.small(a["photos"][0]) if a["photos"] else None, noindex=not a["photos"])
        P["404.html"] = self.page("404.html", "notfound", f"Page not found — {name}",
                                  "This page doesn't exist.", "/404", noindex=True)

        # The old addresses (gallery.html?g=industrial) still work: they send
        # visitors on to the new ones.
        for old, q, base, fallback in (("gallery.html", "g", "/", "/galleries"), ("award.html", "a", "/awards/", "/about")):
            P[old] = (f'<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>{esc(name)}</title>'
                      f'<script>var s=new URLSearchParams(location.search).get("{q}");'
                      f'location.replace(s?"{base}"+encodeURIComponent(s):"{fallback}")</script>'
                      f'<a href="{fallback}">Continue</a>')

        # The Website Editor, online (it needs your GitHub key to change anything).
        P["edit.html"] = read("editor.html")

        urls = ["/", "/galleries"] + [f'/{g["slug"]}' for g in self.GALLERIES if g["photos"]] + \
               ["/about"] + [f'/awards/{a["slug"]}' for a in self.AWARDS if a["photos"]] + ["/contact"]
        P["sitemap.xml"] = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                            + "".join(f"  <url><loc>{SITE_URL}{u}</loc></url>\n" for u in urls) + "</urlset>\n")
        return P


def build():
    site = Site()
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    skip = shutil.ignore_patterns(".*", "*.tmp.jpg")
    for name in PUBLIC:
        src = os.path.join(ROOT, name)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(OUT, name), ignore=skip)
        elif os.path.isfile(src):
            shutil.copy2(src, OUT)
    # Google Search Console's "HTML file" verification, e.g. google1a2b3c4d.html
    for name in glob.glob(os.path.join(ROOT, "google*.html")):
        shutil.copy2(name, OUT)
    for name, text in site.pages().items():
        path = os.path.join(OUT, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    print(f"Built {len(site.pages())} pages into _site/")


if __name__ == "__main__":
    build()
