"""Second condition of Clean up's "Blurry" (BLUR_FINENESS in core/Cleanup.kt): what ref.edge_fineness adds to the slider's threshold.

usage: python -I edge_tune.py <certh_eval_dir>      (the folder blur_tune.py takes; numpy and Pillow from requirements.txt; a few minutes)
Every picture goes through the phone's own steps: Android keeps a JPEG thumbnail, sampled by a whole number to at least half the screen's
width (540 px); loadThumbnail(512) samples that by a whole number again ("loaded"); Gallery.scores shrinks it to 512 px with a two-tap
bilinear filter ("shrunk"). The Laplacian is taken on the shrunk picture, the fineness on the loaded one. Whether the sampling averages
("mean") or picks single pixels ("point") depends on Android's decoder, so both are measured and the table keeps the worse one.
Pictures: the photos of both sets at full size and as sent on (1600 and 1000 px); five squares cut out of each sharp photo at its own size, as a
cropped photo is ("cut", by side: under 1024 px the phone loads them as they are); a subject cut out on black and the photo at an eighth of
its light, from sharp photos with a detailed middle; drawn mugs and boxes, also with every edge half way between two pixels, at 11 sizes.
"""
import io
import multiprocessing
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I drops the script dir
from blur_tune import SETS, labels  # noqa: E402
from ref import edge_fineness, fineness_at, grey, laplacian_var  # noqa: E402

SLIDER = (26.0, 132.1, 298.8)
SIZES = [(1080, 1080), (1080, 1350), (1080, 1920), (1200, 1200), (1600, 1200), (800, 800), (1000, 1000), (1500, 1000), (2048, 1536), (3000, 3000), (4000, 3000)]
CUTS = (500, 560, 640, 720, 800, 960, 1020, 1100, 1300)
# (scores, cut): below the cut in every one of these scores
RULES = ((), 0), (("shrunk",), 1.5), (("loaded",), 1.2), (("loaded", "shrunk"), 1.2), (("both",), 1.2), (("both",), 1.0)


def jpeg(im, quality):
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality)
    return Image.open(buf).convert("RGB")


def sample(im, size, mode):
    n = max(im.width // size, im.height // size)
    if n <= 1:
        return im
    return im.reduce(n) if mode == "mean" else Image.fromarray(np.asarray(im)[n // 2::n, n // 2::n])


def shrink(a):
    """Bitmap.createScaledBitmap(..., filter = true) to a long side of 512: the four nearest pixels, no averaging."""
    h, w = a.shape[:2]
    long = max(h, w)
    if long <= 512:
        return a

    def axis(n, size):
        p = np.clip((np.arange(n) + .5) * size / n - .5, 0, size - 1)
        i = np.minimum(p.astype(int), size - 2)
        return i, p - i
    (y, fy), (x, fx) = axis((h * 1024 + long) // (2 * long), h), axis((w * 1024 + long) // (2 * long), w)
    fy, fx, a = fy[:, None, None], fx[None, :, None], a.astype(float)
    top, low = (a[r][:, x] * (1 - fx) + a[r][:, x + 1] * fx for r in (y, y + 1))
    return np.rint(top * (1 - fy) + low * fy).astype(np.uint8)


def scores(im):
    """One per way of sampling; "both" is edge_fineness, the loaded picture and half of it."""
    out = []
    for mode in ("mean", "point")[:1 if max(im.size) < 1024 else 2]:  # under 1024 px nothing is sampled
        loaded = np.asarray(sample(jpeg(sample(im, 540, mode), 90), 512, mode))
        g = grey(shrink(loaded))
        out.append({"lap": laplacian_var(g), "mean": g.mean() / 255, "shrunk": fineness_at(g), "loaded": fineness_at(grey(loaded)), "both": edge_fineness(grey(loaded))})
    return out


def photo(args):
    kind, path = args
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    out = [(kind, "full", scores(im))]
    for side in CUTS if kind == "sharp" else ():
        for fx, fy in ((2, 2), (1, 1), (3, 1), (1, 3), (3, 3)):  # quarters of the room left over
            x, y = (im.width - side) * fx // 4, (im.height - side) * fy // 4
            if x >= 0 and y >= 0:
                out.append((f"cut {side}", "own", scores(im.crop((x, y, x + side, y + side)))))
    for side in (1600, 1000):
        t = im.copy()
        t.thumbnail((side, side), Image.LANCZOS, reducing_gap=3)
        out.append((kind, str(side), scores(jpeg(t, 80))))
        w, h = t.size
        if side == 1600 and kind == "sharp" and laplacian_var(grey(np.asarray(t.reduce(3).crop((w // 8, h // 8, w * 5 // 24, h * 5 // 24))))) > 400:
            m = Image.new("L", t.size, 0)
            ImageDraw.Draw(m).ellipse((w * .325, h * .325, w * .675, h * .675), fill=255)
            out.append(("on black", "1600", scores(Image.composite(t, Image.new("RGB", t.size), m.filter(ImageFilter.GaussianBlur(2))))))
            out.append(("dark", "1600", scores(t.point(lambda v: v // 8))))
    return out


def drawing(args):
    kind, w, h, seed = args
    r = np.random.RandomState(seed)
    k = 4 if max(w, h) < 2500 else 2  # drawn larger and averaged down, so edges fall anywhere
    m, W, H = min(w, h) * k, w * k, h * k
    im = Image.new("RGB", (W, H), tuple(int(v) for v in r.randint(215, 256, 3)))
    d = ImageDraw.Draw(im)
    colour = lambda: tuple(int(v) for v in r.randint(20, 200, 3))
    if kind == "mugs":
        c, x, y, a, b = colour(), W * r.uniform(.4, .6), H * r.uniform(.4, .6), m * r.uniform(.12, .22), m * r.uniform(.12, .24)
        d.ellipse((x + a - b * .5, y - b * .55, x + a + b * .6, y + b * .55), outline=c, width=int(m * r.uniform(.02, .05)))
        d.rounded_rectangle((x - a, y - b, x + a, y + b), m * .03, fill=c)
    elif kind == "boxes":
        for _ in range(r.randint(1, 5)):
            x, y = r.uniform(.05, .7) * W, r.uniform(.05, .7) * H
            d.rectangle((x, y, x + r.uniform(.1, .5) * m, y + r.uniform(.1, .5) * m), fill=colour())
    else:  # every edge on an odd pixel, so averaging two by two leaves it half way
        odd = lambda v: (int(v) // 2 * 2 + 1) * k
        d.rectangle((odd(w * .12), odd(h * .12), odd(w * .86) - 1, odd(h * .86) - 1), fill=colour())
    return [(kind, f"{w}x{h}", scores(im.resize((w, h), Image.BOX)))]


def main(root):
    photos = [("sharp" if y == -1 else "blurred" if s == SETS[0] else "digital", os.path.join(root, s, name if "." in name else name + ".jpg"))
              for s in SETS for name, y in sorted(labels(os.path.join(root, s + ".xlsx")).items())]
    drawings = [(k, w, h, i) for k in ("mugs", "boxes", "half-way boxes") for w, h in SIZES for i in range(80)]
    groups = {}  # (kind, size, mode) -> scores
    with multiprocessing.Pool(max(1, (os.cpu_count() or 2) // 2)) as pool:
        for fn, jobs in ((photo, photos), (drawing, drawings)):
            for out in pool.imap(fn, jobs, chunksize=4):
                for kind, size, both in out:
                    for mode, s in zip(("mean", "point"), both if len(both) == 2 else both * 2):
                        groups.setdefault((kind, size, mode), []).append(s)
    print("pictures: " + ", ".join(f"{k} {z} {len(v)}" for (k, z, m), v in groups.items() if m == "mean" and "x" not in z) + f"; drawings {len(drawings)}")
    kinds = list(dict.fromkeys(k for k, _, _ in groups))
    for names, cut in RULES:
        for t in SLIDER:
            share = {}
            for (kind, size, mode), v in groups.items():
                judged = [s["lap"] < t and all(s[n] < cut for n in names) and (not names or .08 <= s["mean"] <= .95) for s in v]
                share.setdefault(kind, []).append(100 * np.mean(judged))
            # wrong entries: the worst size and way of sampling; blurred photos found: from the worst to the best
            print(f"{' and '.join(names) or 'Laplacian only'}{f' < {cut}' if names else ''}, slider {t}:  " + "  ".join(
                f"{k} {min(share[k]):.0f}-{max(share[k]):.0f}%" if k in ("blurred", "digital") else f"{k} {max(share[k]):.1f}%" for k in kinds))
    print("lowest fineness of a drawing: " + ", ".join(f"{k} {min(s['both'] for g, v in groups.items() if g[0] == k for s in v):.3f}" for k in kinds[-3:]))

if __name__ == "__main__":
    main(sys.argv[1]) if len(sys.argv) == 2 else sys.exit(__doc__)
