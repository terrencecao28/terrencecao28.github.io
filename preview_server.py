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


def publish():
    """Commit the photo changes and push them to GitHub (the live site)."""
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")  # fail fast instead of waiting for a login prompt
    run = lambda *a: subprocess.run(["git", *a], cwd=ROOT, env=env, capture_output=True, text=True, timeout=180)
    run("add", "-A", "--", "content", "images", "photos")
    if run("diff", "--cached", "--quiet").returncode != 0:
        c = run("commit", "-m", "Update photos (Add Photos page)")
        if c.returncode != 0:
            return False, "Couldn't save the changes: " + (c.stderr or c.stdout).strip()
    ahead = run("rev-list", "--count", "@{u}..HEAD").stdout.strip()
    if ahead == "0":
        return True, "Everything is already on the live site."
    p = run("push")
    if p.returncode != 0:
        return False, ("Your changes are saved on this Mac, but couldn't be sent to GitHub "
                       "(it needs you to sign in). Open GitHub Desktop and click Push origin.\n\n"
                       + p.stderr.strip())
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
            if url.path == "/api/upload":
                return self.upload(q)
            if url.path == "/api/remove":
                return self.remove(q)
            if url.path == "/api/new-gallery":
                return self.new_gallery(q)
            if url.path == "/api/publish":
                with LOCK:
                    ok, msg = publish()
                return self.reply(200 if ok else 500, {"message": msg})
        except Exception as e:  # show the problem on the page instead of failing silently
            return self.reply(500, {"error": str(e)})
        self.reply(404, {"error": "Unknown action."})

    def folder_from(self, q):
        name = q.get("gallery", "")
        folder = os.path.join(up.PHOTOS_DIR, name)
        if not FOLDER_RE.match(name.lstrip("_")) or not os.path.isdir(folder):
            raise ValueError("That gallery doesn't exist.")
        return folder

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


port = int(os.environ.get("PORT", "8765"))
print(f"Previewing your website at http://localhost:{port}")
print(f"Add photos at http://localhost:{port}/add-photos.html")
http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
