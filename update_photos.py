#!/usr/bin/env python3
"""
Keeps your galleries in sync with the folders inside photos/.

You normally never run this yourself: the preview (preview.command) runs it
every time a page loads, so a photo you drop into a folder shows up when you
refresh.

HOW THE FOLDERS WORK
  photos/<gallery>/   Every photo in the folder is shown in that gallery. New
                      photos go at the end, in filename order; drag them into
                      any order in the Website Editor. Delete a photo from the folder and it disappears
                      from the site. A new folder becomes a new gallery.
  firstphoto...       Name a photo starting with "firstphoto" (for example
                      firstphotogolden.jpg) to make it the gallery's cover.
  photos/_home/       Up to 6 photos for the home page, in filename order.
  photos/_awards/<award>/
                      The photos shown on that award's gallery page (opened by
                      clicking the award's logo on the About page). One folder
                      per award on the About page, made automatically.
  _info.txt           Optional title and description for each folder, and
                      "cover position" (top, center, bottom or a % such as
                      80%) to choose which part of the cover shows on the
                      gallery's tile.

Your original files stay in photos/ on your Mac and are never changed or
uploaded. The website uses smaller copies (2400px, made automatically) that
are saved in images/gallery/. That keeps the site fast and small enough to
publish.

Photos uploaded through the online editor are kept as they are.
"""
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PHOTOS_DIR = os.path.join(ROOT, "photos")
WEB_DIR = os.path.join(ROOT, "images", "gallery")
WEB_URL = "images/gallery"
SMALL_DIR = os.path.join(ROOT, "images", "small")
SMALL_URL = "images/small"
GALLERIES_FILE = os.path.join(ROOT, "content", "galleries.json")
HOME_FILE = os.path.join(ROOT, "content", "home.json")
ABOUT_FILE = os.path.join(ROOT, "content", "about.json")
AWARDS_DIR = "_awards"  # photos/_awards/<award>/ holds the photos for each award's gallery
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".tif", ".tiff", ".heic", ".heif"}
MAX_EDGE = 2400  # longest side, in pixels, of the photos on the website
SMALL_EDGE = 1200  # quicker-loading copies used in the photo grids and home page

# Width and height of every web photo, saved in galleries.json so pages can be
# laid out before the photos have finished downloading.
SIZES = {}
SEEN = set()

QUIET = "--quiet" in sys.argv


def say(msg):
    if not QUIET:
        print(msg)


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def natural(f):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", f)]


def originals_in(folder):
    return sorted(
        (f for f in os.listdir(folder)
         if os.path.splitext(f)[1].lower() in IMAGE_EXTS and not f.startswith(".")),
        key=natural,
    )


def web_name(original):
    return (slugify(os.path.splitext(original)[0]) or "photo") + ".jpg"


def resize(src, dst, edge, quality):
    """Save a JPG copy of src whose longest side is at most `edge` pixels."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + ".tmp.jpg"
    if sys.platform == "darwin":
        cmd = ["sips", "-Z", str(edge), "-s", "format", "jpeg", "-s", "formatOptions", str(quality), src, "--out", tmp]
        ok = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    else:
        try:
            from PIL import Image, ImageOps
            with Image.open(src) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((edge, edge), Image.LANCZOS)
                im.save(tmp, quality=quality, optimize=True, progressive=True)
            ok = True
        except Exception:
            ok = False
    if ok and os.path.exists(tmp):
        os.replace(tmp, dst)
        return True
    if os.path.exists(tmp):
        os.remove(tmp)
    return False


def size_of(path):
    if sys.platform == "darwin":
        out = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", path],
                             capture_output=True, text=True).stdout
        nums = re.findall(r"pixel(?:Width|Height): (\d+)", out)
        return [int(nums[0]), int(nums[1])] if len(nums) == 2 else None
    try:
        from PIL import Image
        with Image.open(path) as im:
            return list(im.size)
    except Exception:
        return None


def newer(src, dst):
    return not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src)


def make_web_copy(src, dst, url):
    """Fast-loading JPG copies of an original: a 2400px one for full-screen
    viewing and a 1200px one for the grids (only redone when the original changes)."""
    changed = False
    if newer(src, dst):
        if not resize(src, dst, MAX_EDGE, 82):
            say(f"  Couldn't read {os.path.relpath(src, ROOT)} (skipped)")
            return False
        say(f"  Prepared {os.path.relpath(src, ROOT)}")
        changed = True
    small = os.path.join(SMALL_DIR, os.path.relpath(dst, WEB_DIR))
    if newer(dst, small):
        resize(dst, small, SMALL_EDGE, 78)
    if changed or url not in SIZES:
        dims = size_of(dst)
        if dims:
            SIZES[url] = dims
    SEEN.add(url)
    return True


def to_trash(path):
    """Move a file or folder to the Trash instead of deleting it for good, so
    nothing removed here is ever lost."""
    base, ext = os.path.splitext(os.path.basename(path))
    for trash in (os.path.expanduser("~/.Trash"), os.path.join(ROOT, ".removed")):
        try:
            os.makedirs(trash, exist_ok=True)
            dst, n = os.path.join(trash, base + ext), 2
            while os.path.exists(dst):
                dst, n = os.path.join(trash, f"{base} {n}{ext}"), n + 1
            shutil.move(path, dst)
            return
        except OSError:
            continue  # Trash not reachable: keep it in .removed/ next to the site instead


def adopt_stray_photos(name):
    """A photo put straight into images/gallery/<folder>/ (instead of
    photos/<folder>/) is moved into photos/<folder>/, so it's kept and shown
    rather than being treated as a leftover. Web copies the script makes always
    have tidy lowercase names, so anything else was put there by hand."""
    web_folder = os.path.join(WEB_DIR, name)
    if not os.path.isdir(web_folder):
        return
    for f in os.listdir(web_folder):
        src = os.path.join(web_folder, f)
        if (f.startswith(".") or not os.path.isfile(src) or f.endswith(".tmp.jpg")
                or os.path.splitext(f)[1].lower() not in IMAGE_EXTS or web_name(f) == f):
            continue
        dst = os.path.join(PHOTOS_DIR, name, f)
        if os.path.exists(dst):
            continue  # the original is already there; this copy gets tidied below
        shutil.move(src, dst)
        say(f"  Moved {os.path.relpath(src, ROOT)} into photos/{name}/")


def sync_folder(name):
    """Make web copies for one photos/ folder. Returns the web paths, in order,
    plus the web path of the "firstphoto" cover (or None)."""
    folder = os.path.join(PHOTOS_DIR, name)
    adopt_stray_photos(name)
    files = originals_in(folder)
    first = next((f for f in files if f.lower().startswith("firstphoto")), None)
    if first:
        files = [first] + [f for f in files if f != first]
    paths, used = [], set()
    for f in files:
        out = web_name(f)
        if out in used:  # e.g. photo.jpg and photo.png
            out = slugify(f) + ".jpg"
        used.add(out)
        url = f"{WEB_URL}/{name}/{out}"
        if make_web_copy(os.path.join(folder, f), os.path.join(WEB_DIR, name, out), url):
            paths.append(url)
    # Remove web copies of photos that were deleted from the folder.
    for base in (WEB_DIR, SMALL_DIR):
        web_folder = os.path.join(base, name)
        if os.path.isdir(web_folder):
            for f in os.listdir(web_folder):
                if f not in used and not f.startswith(".") and f != "online":
                    to_trash(os.path.join(web_folder, f))
    cover = f"{WEB_URL}/{name}/{web_name(first)}" if first else None
    return paths, (cover if cover in paths else None)


def is_online(p):
    """A photo added in the online editor (terrencecaophoto.com/edit). Only
    its website copies exist, in an online/ folder; there's no original here."""
    return isinstance(p, str) and "/online/" in p and os.path.exists(os.path.join(ROOT, p))


def keep_order(current, folder_photos, ours):
    """The folder's photos, in the order already saved (set in the Website
    Editor), with any new photos added at the end in filename order. Photos
    added in the online editor keep their place."""
    kept = [p for p in current or [] if isinstance(p, str) and p.startswith(ours)
            and (p in folder_photos or is_online(p))]
    return kept + [p for p in folder_photos if p not in kept]


def apply_removed(name, entry):
    """Photos removed in the online editor: their originals here go to the
    Trash too, so they don't come back."""
    removed = entry.pop("removed", None) or []
    folder = os.path.join(PHOTOS_DIR, name)
    if not removed or not os.path.isdir(folder):
        return
    for f in originals_in(folder):
        if f"{WEB_URL}/{name}/{web_name(f)}" in removed or f"{WEB_URL}/{name}/{slugify(f)}.jpg" in removed:
            to_trash(os.path.join(folder, f))
            say(f"  Removed {name}/{f} (removed online)")


def read_info(folder):
    info = {}
    path = os.path.join(folder, "_info.txt")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and ":" in line:
                    key, value = line.split(":", 1)
                    info[key.strip().lower()] = value.strip()
    return info


def is_demo(src):
    return isinstance(src, str) and "picsum.photos" in src


def missing(path):
    return (isinstance(path, str) and path.startswith(("photos/", WEB_URL + "/"))
            and not os.path.exists(os.path.join(ROOT, path)))


def save_if_changed(path, data, before):
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    if text != before:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        return True
    return False


def sync_galleries():
    with open(GALLERIES_FILE, encoding="utf-8") as f:
        before = f.read()
    data = json.loads(before)
    galleries = data.setdefault("galleries", [])

    # Galleries deleted in the online editor: their folders go to the Trash.
    for name in data.pop("deletedFolders", None) or []:
        if name and not name.startswith((".", "_")) and os.path.isdir(os.path.join(PHOTOS_DIR, name)):
            to_trash(os.path.join(PHOTOS_DIR, name))
            say(f"  Removed the {name} folder (gallery deleted online)")

    for name in sorted(os.listdir(PHOTOS_DIR)):
        folder = os.path.join(PHOTOS_DIR, name)
        if not os.path.isdir(folder) or name.startswith((".", "_")):
            continue
        info = read_info(folder)
        title = info.get("title") or name.replace("-", " ").replace("_", " ").title()
        gallery = next((g for g in galleries if g.get("folder") == name), None)
        if gallery:
            apply_removed(name, gallery)
        folder_photos, first_cover = sync_folder(name)
        gallery = gallery or \
            next((g for g in galleries if not g.get("folder")
                  and slugify(g.get("title", "")) in (slugify(title), slugify(name))), None)
        if gallery is None:
            if not folder_photos:
                continue
            gallery = {"title": title, "description": info.get("description", ""), "cover": "", "photos": []}
            galleries.append(gallery)
        gallery["folder"] = name

        ours = (f"{WEB_URL}/{name}/", f"photos/{name}/")
        others = [p for p in gallery.get("photos") or []
                  if not (isinstance(p, str) and p.startswith(ours))]
        if folder_photos:
            others = [p for p in others if not is_demo(p)]  # real photos replace the samples
        gallery["photos"] = keep_order(gallery.get("photos"), folder_photos, ours) + others

        cover = gallery.get("cover") or ""
        if gallery.get("coverFixed") and cover in gallery["photos"]:
            pass  # a cover chosen in the Website Editor stays
        else:
            gallery.pop("coverFixed", None)
            if (folder_photos and is_demo(cover)) or cover.startswith(ours):
                cover = ""
            cover = first_cover or cover
        gallery["cover"] = cover
        if info.get("cover position"):
            gallery["coverPosition"] = info["cover position"]

    # A photo whose file is gone (or whose whole folder was removed) is dropped.
    for g in galleries:
        g["photos"] = [p for p in g.get("photos") or [] if not missing(p)]
        if missing(g.get("cover") or ""):
            g["cover"] = ""

    # Web copies of folders that no longer exist are removed.
    for base in (WEB_DIR, SMALL_DIR):
        if os.path.isdir(base):
            for name in os.listdir(base):
                if not os.path.isdir(os.path.join(PHOTOS_DIR, name)) and os.path.isdir(os.path.join(base, name)):
                    to_trash(os.path.join(base, name))

    data["sizes"] = {k: SIZES[k] for k in sorted(SIZES) if k in SEEN or is_online(k)}

    if save_if_changed(GALLERIES_FILE, data, before):
        for g in galleries:
            say(f"  {g['title']}: {len(g['photos'])} photo(s)")
        return True
    return False


def sync_home():
    home_dir = os.path.join(PHOTOS_DIR, "_home")
    with open(HOME_FILE, encoding="utf-8") as f:
        before = f.read()
    home = json.loads(before)
    photos = home.get("photos") or []
    apply_removed("_home", home)
    files = sync_folder("_home")[0] if os.path.isdir(home_dir) else []
    kept = keep_order(photos, files, (f"{WEB_URL}/_home/",))
    if kept:
        home["photos"] = kept[:6]
    elif photos and all(isinstance(p, str) and p.startswith((f"{WEB_URL}/_home/", "photos/_home/")) for p in photos):
        home["photos"] = []  # folder emptied: go back to the gallery cover photos
    if save_if_changed(HOME_FILE, home, before):
        say(f"  Home page: {len(home['photos'])} photo(s)")
        return True
    return False


def sync_awards():
    """Each award on the About page gets a folder, photos/_awards/<award>/,
    whose photos make up that award's gallery."""
    with open(ABOUT_FILE, encoding="utf-8") as f:
        before = f.read()
    about = json.loads(before)
    awards_root = os.path.join(PHOTOS_DIR, AWARDS_DIR)
    os.makedirs(awards_root, exist_ok=True)
    wanted = set()
    for award in about.get("awards") or []:
        # Each award keeps its folder even if it's renamed.
        name = award.get("folder") or slugify(award.get("title", ""))
        if not name or award.get("gallery") is False:
            continue
        award["folder"] = name
        wanted.add(name)
        rel = f"{AWARDS_DIR}/{name}"
        os.makedirs(os.path.join(PHOTOS_DIR, rel), exist_ok=True)
        apply_removed(rel, award)
        folder_photos, _ = sync_folder(rel)
        ours = (f"{WEB_URL}/{rel}/", f"photos/{rel}/")
        others = [p for p in award.get("photos") or []
                  if not (isinstance(p, str) and p.startswith(ours)) and not missing(p)]
        award["photos"] = keep_order(award.get("photos"), folder_photos, ours) + others
    # Web copies for awards that were renamed or removed are cleared away.
    for base in (WEB_DIR, SMALL_DIR):
        web_root = os.path.join(base, AWARDS_DIR)
        if os.path.isdir(web_root):
            for name in os.listdir(web_root):
                if name not in wanted and os.path.isdir(os.path.join(web_root, name)):
                    to_trash(os.path.join(web_root, name))
    if save_if_changed(ABOUT_FILE, about, before):
        for a in about.get("awards") or []:
            say(f"  Award {a.get('title', '')}: {len(a.get('photos') or [])} photo(s)")
        return True
    return False


def main():
    if not os.path.isdir(PHOTOS_DIR):
        sys.exit("No photos/ folder found next to this script.")
    with open(GALLERIES_FILE, encoding="utf-8") as f:
        SIZES.update(json.load(f).get("sizes") or {})
    changed = sync_home()  # first, so its photo sizes are saved too
    changed = sync_awards() or changed  # also before the galleries, for the same reason
    changed = sync_galleries() or changed
    say("Photos updated. Refresh the page to see them." if changed else "Everything is already up to date.")


if __name__ == "__main__":
    main()
