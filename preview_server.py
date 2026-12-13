#!/usr/bin/env python3
"""Local preview server. Every time a page loads, it first adds any new photos
from the photos/ folders, so you only need to refresh to see them.

It also runs the Add Photos page (add-photos.html): adding and removing
photos, making new galleries and publishing to the live site, all from the
browser. That page only works here on your Mac, never on the live site."""
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, ROOT)
import update_photos as up  # noqa: E402
import build  # noqa: E402

LOCK = threading.Lock()
FOLDER_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")


def sync():
    # Runs the current update_photos.py each time (never a stale copy).
    subprocess.run([sys.executable, os.path.join(ROOT, "update_photos.py"), "--quiet"])


def galleries():
    """Every photos/ folder, with its title and the photos in it, in order."""
    out = []
    for name in sorted(os.listdir(up.PHOTOS_DIR)):
        folder = os.path.join(up.PHOTOS_DIR, name)
        if not os.path.isdir(folder) or name.startswith(".") or (name.startswith("_") and name != "_home"):
            continue
        info = up.read_info(folder)
        title = "Home page (up to 6)" if name == "_home" else \
            info.get("title") or name.replace("-", " ").replace("_", " ").title()
        files = up.originals_in(folder)
        first = next((f for f in files if f.lower().startswith("firstphoto")), None)
        if first:
            files = [first] + [f for f in files if f != first]
        photos = [{"file": f, "thumb": f"{up.SMALL_URL}/{name}/{up.web_name(f)}", "cover": f == first} for f in files]
        out.append({"folder": name, "title": title, "slug": up.slugify(title), "photos": photos})
    out.sort(key=lambda g: (g["folder"] != "_home", g["title"].lower()))
    return out


def unique_path(folder, filename):
    base, ext = os.path.splitext(filename)
    path, n = os.path.join(folder, filename), 2
    while os.path.exists(path):
        path, n = os.path.join(folder, f"{base} {n}{ext}"), n + 1
    return path


GIT = next((g for g in ("/Applications/GitHub Desktop.app/Contents/Resources/app/git/bin/git",
                        "/opt/homebrew/bin/git", "/usr/local/bin/git") if os.path.exists(g)), "git")


def git(*a):
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")  # fail fast instead of waiting for a login prompt
    return subprocess.run([GIT, *a], cwd=ROOT, env=env, capture_output=True, text=True, timeout=180)


def unpublished():
    """How many saved changes aren't on the live site yet."""
    changed = git("status", "--porcelain", "--", "content", "images", "photos").stdout.strip()
    ahead = git("rev-list", "--count", "@{u}..HEAD").stdout.strip()
    return {"changed": bool(changed), "ahead": int(ahead) if ahead.isdigit() else 0}


def publish():
    """Commit the changes and push them to GitHub (the live site)."""
    run = git
    run("pull", "--ff-only", "--autostash", "--quiet")  # anything changed online meanwhile
    run("add", "-A", "--", "content", "images", "photos")
    if run("diff", "--cached", "--quiet").returncode != 0:
        c = run("commit", "-m", "Update website (Website Editor)")
        if c.returncode != 0:
            return False, "Couldn't save the changes: " + (c.stderr or c.stdout).strip()
    ahead = run("rev-list", "--count", "@{u}..HEAD").stdout.strip()
    if ahead == "0":
        return True, "Everything is already on the live site."
    p = run("push")
    if p.returncode != 0:
        subprocess.run(["open", "-a", "GitHub Desktop", ROOT])
        return True, ("Almost done: GitHub Desktop just opened. Click \"Push origin\" at the top "
                      "and your changes go live a minute or two later.")
    return True, "Published! The live site updates in a minute or two."


def built_page(path):
    """The page at this address, made the same way as on the live site."""
    name = urllib.parse.unquote(path).lstrip("/") or "index.html"
    if os.path.splitext(name)[1] not in ("", ".html", ".xml"):
        return None
    with LOCK:
        sync()
        pages = build.Site().pages()
    for key in (name, name + ".html"):
        if key in pages:
            return 200, pages[key]
    if os.path.isfile(os.path.join(ROOT, name)):
        return None  # e.g. the Add Photos page, which only exists here
    return 404, pages["404.html"]


# ---------- Website Editor ----------
CONTENT = {n: os.path.join(ROOT, "content", n + ".json") for n in ("site", "home", "about", "contact", "galleries")}


def read_json(name):
    with open(CONTENT[name], encoding="utf-8") as f:
        return json.load(f)


def write_json(name, data):
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    tmp = CONTENT[name] + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, CONTENT[name])


def write_info(folder, title, description, cover_position=""):
    lines = ["# Gallery settings (all optional). Lines starting with # are ignored.",
             f"title: {title}", f"description: {description}"]
    if cover_position:
        lines.append(f"cover position: {cover_position}")
    with open(os.path.join(folder, "_info.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def photo_list(folder_name, order):
    """The photos in a photos/ folder, in the order the site shows them."""
    folder = os.path.join(up.PHOTOS_DIR, folder_name)
    files = up.originals_in(folder) if os.path.isdir(folder) else []
    by_web = {}
    used = set()
    for f in files:
        out = up.web_name(f)
        if out in used:
            out = up.slugify(f) + ".jpg"
        used.add(out)
        by_web[f"{up.WEB_URL}/{folder_name}/{out}"] = f
    # Photos added in the online editor have no original here, only web copies.
    for p in order or []:
        if up.is_online(p) and p.startswith(f"{up.WEB_URL}/{folder_name}/online/"):
            by_web[p] = "online/" + os.path.basename(p)
    ordered = [p for p in order or [] if p in by_web] + [p for p in by_web if p not in (order or [])]
    return [{"file": by_web[p], "web": p, "thumb": p.replace(up.WEB_URL + "/", up.SMALL_URL + "/", 1),
             "broken": not os.path.exists(os.path.join(ROOT, p))} for p in ordered]


def editor_state():
    gal = read_json("galleries")
    home, about = read_json("home"), read_json("about")
    galleries = []
    for i, g in enumerate(gal.get("galleries") or []):
        folder = g.get("folder") or ""
        info = up.read_info(os.path.join(up.PHOTOS_DIR, folder)) if folder else {}
        galleries.append({
            "index": i, "folder": folder, "title": g.get("title", ""), "slug": up.slugify(g.get("title", "")),
            "description": g.get("description", ""), "caption": g.get("caption", ""), "comingSoon": bool(g.get("comingSoon")), "wide": bool(g.get("wide")),
            "coverPosition": g.get("coverPosition") or info.get("cover position", ""), "cover": g.get("cover", ""),
            "photos": photo_list(folder, g.get("photos")) if folder else []})
    awards = []
    for a in about.get("awards") or []:
        folder = a.get("folder") or up.slugify(a.get("title", ""))
        awards.append({"folder": folder, "photos": photo_list(f"{up.AWARDS_DIR}/{folder}", a.get("photos")) if folder else []})
    return {"site": read_json("site"), "home": home, "about": about, "contact": read_json("contact"),
            "galleries": galleries, "homePhotos": photo_list("_home", home.get("photos")),
            "awardPhotos": awards, "publish": unpublished()}


def find_gallery(data, index):
    gals = data.get("galleries") or []
    i = int(index)
    if not 0 <= i < len(gals):
        raise ValueError("That gallery doesn't exist any more. Reload the page.")
    return gals[i]


def save_gallery(index, body):
    data = read_json("galleries")
    g = find_gallery(data, index)
    title = (body.get("title") or "").strip()
    if not title:
        raise ValueError("A gallery needs a name.")
    slug = up.slugify(title)
    if slug in build.RESERVED:
        raise ValueError(f'"{title}" can\'t be used as a gallery name: that address is already part of the site.')
    if any(up.slugify(o.get("title", "")) == slug for o in data["galleries"] if o is not g):
        raise ValueError(f'There\'s already a gallery called "{title}".')
    g["title"] = title
    g["description"] = (body.get("description") or "").strip()
    caption = (body.get("caption") or "").strip()
    if caption:
        g["caption"] = caption
    else:
        g.pop("caption", None)
    for key in ("comingSoon", "wide"):
        if body.get(key):
            g[key] = True
        else:
            g.pop(key, None)
    pos = (body.get("coverPosition") or "").strip()
    if pos:
        g["coverPosition"] = pos
    else:
        g.pop("coverPosition", None)
    if g.get("folder") and os.path.isdir(os.path.join(up.PHOTOS_DIR, g["folder"])):
        write_info(os.path.join(up.PHOTOS_DIR, g["folder"]), title, g["description"], pos)
    write_json("galleries", data)


def ensure_folder(index):
    """Every gallery gets a photos/ folder the first time photos are added."""
    data = read_json("galleries")
    g = find_gallery(data, index)
    if g.get("folder") and os.path.isdir(os.path.join(up.PHOTOS_DIR, g["folder"])):
        return g["folder"]
    name = up.slugify(g.get("title", "")) or "gallery"
    base, n = name, 2
    while os.path.exists(os.path.join(up.PHOTOS_DIR, name)) and name != g.get("folder"):
        name, n = f"{base}-{n}", n + 1
    os.makedirs(os.path.join(up.PHOTOS_DIR, name), exist_ok=True)
    write_info(os.path.join(up.PHOTOS_DIR, name), g["title"], g.get("description", ""), g.get("coverPosition", ""))
    g["folder"] = name
    write_json("galleries", data)
    return name


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path in ("/content/galleries.json", "/content/home.json"):
            with LOCK:
                sync()
        page = built_page(path) if not path.startswith("/api/") else None
        if page:
            code, text = page
            body = text.encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/xml" if path.endswith(".xml") else "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/api/state":
            with LOCK:
                sync()
                return self.reply(200, editor_state())
        if path == "/api/galleries":
            with LOCK:
                sync()
                return self.reply(200, {"galleries": galleries()})
        super().do_GET()

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        # Only this Mac's own pages may make changes.
        origin = self.headers.get("Origin", "")
        if origin and not re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", origin):
            return self.reply(403, {"error": "Not allowed."})
        try:
            if url.path == "/api/upload-image":
                return self.reply(200, self.act_upload_image(q))
            if url.path == "/api/upload":
                return self.upload(q)
            if url.path == "/api/remove":
                return self.remove(q)
            if url.path == "/api/new-gallery":
                return self.new_gallery(q)
            if url.path.startswith("/api/") and url.path[5:] in EDITOR_ACTIONS:
                with LOCK:
                    out = EDITOR_ACTIONS[url.path[5:]](self, q)
                return self.reply(200, out or {"ok": True})
            if url.path == "/api/publish":
                with LOCK:
                    ok, msg = publish()
                return self.reply(200 if ok else 500, {"message": msg})
        except Exception as e:  # show the problem on the page instead of failing silently
            return self.reply(500, {"error": str(e)})
        self.reply(404, {"error": "Unknown action."})

    def folder_from(self, q):
        if q.get("index", "") != "":
            with LOCK:
                q["gallery"] = ensure_folder(q["index"])
        name = q.get("gallery", "")
        if name.startswith(up.AWARDS_DIR + "/"):
            ok = FOLDER_RE.match(name[len(up.AWARDS_DIR) + 1:] or "-")
            if ok:
                os.makedirs(os.path.join(up.PHOTOS_DIR, name), exist_ok=True)
        else:
            ok = FOLDER_RE.match(name.lstrip("_"))
        folder = os.path.join(up.PHOTOS_DIR, name)
        if not ok or not os.path.isdir(folder):
            raise ValueError("That gallery doesn't exist.")
        return folder

    def body_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(length) or b"{}")

    # --- Website Editor actions (each runs with the lock held) ---
    def act_save_content(self, q):
        name = q.get("name")
        if name not in ("site", "home", "about", "contact"):
            raise ValueError("Unknown page.")
        data = self.body_json()
        if not isinstance(data, dict):
            raise ValueError("Nothing to save.")
        if name == "about":
            for a in data.get("awards") or []:
                a.pop("_oldSlug", None)  # (each award keeps its own photos folder, even when renamed)
        write_json(name, data)
        sync()

    def act_save_gallery(self, q):
        save_gallery(q.get("index", "-1"), self.body_json())
        sync()

    def act_order_galleries(self, q):
        order = [int(i) for i in self.body_json().get("order") or []]
        data = read_json("galleries")
        gals = data.get("galleries") or []
        if sorted(order) != list(range(len(gals))):
            raise ValueError("The gallery list changed. Reload the page and try again.")
        data["galleries"] = [gals[i] for i in order]
        write_json("galleries", data)

    def act_order_photos(self, q):
        order = self.body_json().get("order") or []
        kind = q.get("kind")
        if kind == "gallery":
            data = read_json("galleries")
            g = find_gallery(data, q.get("index", "-1"))
            g["photos"] = order + [p for p in g.get("photos") or [] if p not in order]
            write_json("galleries", data)
        elif kind == "home":
            home = read_json("home")
            home["photos"] = order[:6]
            write_json("home", home)
        elif kind == "award":
            about = read_json("about")
            for a in about.get("awards") or []:
                if (a.get("folder") or up.slugify(a.get("title", ""))) == q.get("folder"):
                    a["photos"] = order + [p for p in a.get("photos") or [] if p not in order]
            write_json("about", about)
        sync()

    def act_set_cover(self, q):
        data = read_json("galleries")
        g = find_gallery(data, q.get("index", "-1"))
        web = self.body_json().get("web", "")
        if web not in (g.get("photos") or []):
            raise ValueError("That photo isn't in this gallery.")
        g["cover"], g["coverFixed"] = web, True
        write_json("galleries", data)

    def act_new_gallery(self, q):
        title = (q.get("title") or "").strip()
        slug = up.slugify(title)
        if not slug:
            raise ValueError("Give the gallery a name.")
        if slug in build.RESERVED:
            raise ValueError(f'"{title}" can\'t be used as a gallery name: that address is already part of the site.')
        data = read_json("galleries")
        if any(up.slugify(g.get("title", "")) == slug for g in data["galleries"]):
            raise ValueError(f'There\'s already a gallery called "{title}".')
        data["galleries"].append({"title": title, "description": "", "cover": "", "photos": []})
        write_json("galleries", data)
        folder = ensure_folder(len(data["galleries"]) - 1)
        return {"index": len(data["galleries"]) - 1, "folder": folder}

    def act_delete_gallery(self, q):
        data = read_json("galleries")
        g = find_gallery(data, q.get("index", "-1"))
        if g.get("folder") and os.path.isdir(os.path.join(up.PHOTOS_DIR, g["folder"])):
            up.to_trash(os.path.join(up.PHOTOS_DIR, g["folder"]))  # the originals go to the Trash
        data["galleries"].remove(g)
        write_json("galleries", data)
        sync()

    def act_upload_image(self, q):
        """A single picture for the site itself: a logo, your portrait..."""
        filename = os.path.basename(q.get("name", "")).strip()
        ext = os.path.splitext(filename)[1].lower()
        if ext not in up.IMAGE_EXTS:
            raise ValueError(f"{filename or 'That file'} isn't a picture this site can use.")
        length = int(self.headers.get("Content-Length") or 0)
        data = self.rfile.read(length)
        os.makedirs(os.path.join(ROOT, "images", "uploads"), exist_ok=True)
        base = up.slugify(os.path.splitext(filename)[0]) or "picture"
        keep = ext in (".png", ".gif", ".webp")  # may have see-through parts: keep as they are
        out_ext = ext if keep else ".jpg"
        rel, n = f"images/uploads/{base}{out_ext}", 2
        while os.path.exists(os.path.join(ROOT, rel)):
            rel, n = f"images/uploads/{base}-{n}{out_ext}", n + 1
        dst = os.path.join(ROOT, rel)
        if keep:
            with open(dst, "wb") as f:
                f.write(data)
        else:
            tmp = dst + ".upload" + ext
            with open(tmp, "wb") as f:
                f.write(data)
            ok = up.resize(tmp, dst, 2000, 85)
            os.remove(tmp)
            if not ok:
                raise ValueError(f"Couldn't read {filename}.")
        return {"path": rel}

    def upload(self, q):
        folder = self.folder_from(q)
        filename = os.path.basename(q.get("name", "")).strip()
        if not filename or filename.startswith(".") or os.path.splitext(filename)[1].lower() not in up.IMAGE_EXTS:
            return self.reply(400, {"error": f"{filename or 'That file'} isn't a photo this site can use."})
        length = int(self.headers.get("Content-Length") or 0)
        data = self.rfile.read(length)
        with LOCK:
            path = unique_path(folder, filename)
            with open(path, "wb") as f:
                f.write(data)
            sync()
        self.reply(200, {"saved": os.path.basename(path)})

    def remove(self, q):
        folder = self.folder_from(q)
        if q.get("file", "").startswith("online/"):
            # A photo added online: only its website copies exist.
            name = os.path.basename(q["file"])
            rel = os.path.relpath(folder, up.PHOTOS_DIR)
            found = False
            for base in (up.WEB_DIR, up.SMALL_DIR):
                path = os.path.join(base, rel, "online", name)
                if os.path.isfile(path):
                    with LOCK:
                        up.to_trash(path)
                    found = True
            if not found:
                return self.reply(404, {"error": "That photo isn't there any more."})
            with LOCK:
                sync()
            return self.reply(200, {"removed": name})
        filename = os.path.basename(q.get("file", ""))
        path = os.path.join(folder, filename)
        if not filename or not os.path.isfile(path):
            return self.reply(404, {"error": "That photo isn't there any more."})
        with LOCK:
            up.to_trash(path)  # the original goes to the Trash, never deleted outright
            sync()
        self.reply(200, {"removed": filename})

    def new_gallery(self, q):
        title = (q.get("title") or "").strip()
        name = up.slugify(title)
        if not name:
            return self.reply(400, {"error": "Give the gallery a name."})
        folder = os.path.join(up.PHOTOS_DIR, name)
        if not os.path.isdir(folder):
            os.makedirs(folder)
            with open(os.path.join(folder, "_info.txt"), "w", encoding="utf-8") as f:
                f.write(f"# Gallery settings (all optional). Lines starting with # are ignored.\n"
                        f"title: {title}\ndescription: \n")
        self.reply(200, {"folder": name})

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


EDITOR_ACTIONS = {
    "save-content": Handler.act_save_content, "save-gallery": Handler.act_save_gallery,
    "order-galleries": Handler.act_order_galleries, "order-photos": Handler.act_order_photos,
    "set-cover": Handler.act_set_cover, "create-gallery": Handler.act_new_gallery,
    "delete-gallery": Handler.act_delete_gallery,
}
# Uploading a picture reads the request itself, outside the lock.
def get_latest():
    """Changes made in the online editor (terrencecaophoto.com/edit) are on
    GitHub: bring them here first, so both editors work on the same site."""
    if git("rev-parse", "--is-inside-work-tree").returncode != 0:
        return
    r = git("pull", "--ff-only", "--autostash", "--quiet")
    if r.returncode == 0:
        print("Your website is up to date with the online editor.")
    else:
        print("Couldn't get the latest changes from GitHub (open GitHub Desktop and click Fetch origin, then Pull origin).")


get_latest()
port = int(os.environ.get("PORT", "8765"))
print(f"Previewing your website at http://localhost:{port}")
print(f"Edit your website at http://localhost:{port}/editor.html")
http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
