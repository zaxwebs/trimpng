"""Render a silent, text-free TrimPNG promo from two supplied PNGs."""

import argparse
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

W, H, FPS, DURATION = 1920, 1080, 60, 7.6
UNIT = W / 1600
RESAMPLE = Image.Resampling.BICUBIC


def smooth(a, b, t):
    x = min(1.0, max(0.0, (t - a) / (b - a)))
    return x * x * (3 - 2 * x)


def mix(a, b, p):
    return a + (b - a) * p


def pixel(v):
    return round(v * UNIT)


def rect_pixels(rect):
    return tuple(pixel(v) for v in rect)


def make_background():
    grain = np.random.default_rng(42).normal(0, .75, (H, W))
    rgb = np.empty((H, W, 3), dtype=np.uint8)
    for c, base in enumerate((17, 19, 24)):
        rgb[:, :, c] = np.clip(base + grain, 0, 255)
    bg = Image.fromarray(rgb)
    draw = ImageDraw.Draw(bg)
    for py in range(0, H, 28):
        for px in range(0, W, 28):
            draw.ellipse((px, py, px + 2, py + 2), fill=(30, 33, 40))
    return bg


def make_checker():
    tile = Image.new("RGB", (32, 32), (32, 35, 42))
    d = ImageDraw.Draw(tile)
    d.rectangle((0, 0, 15, 15), fill=(38, 41, 49))
    d.rectangle((16, 16, 31, 31), fill=(38, 41, 49))
    result = Image.new("RGB", (W, H))
    for y in range(0, H, 32):
        for x in range(0, W, 32):
            result.paste(tile, (x, y))
    return result


class Asset:
    def __init__(self, path, extra):
        image = Image.open(path).convert("RGBA")
        alpha = image.getchannel("A")
        # Ignore near-invisible stray alpha when establishing the visual crop.
        bounds = alpha.point(lambda a: 255 if a >= 8 else 0).getbbox()
        if not bounds:
            raise ValueError(f"Image has no visible pixels: {path}")
        self.sw = image.width + extra * 2
        self.sh = image.height + extra * 2
        self.bounds = tuple(v + extra for v in bounds)
        self.image = image.crop(bounds)
        self.iw, self.ih = self.image.size
        if self.iw > 2000 or self.ih > 2000:
            self.image.thumbnail((2000, 2000), Image.Resampling.LANCZOS)

    @property
    def crop_size(self):
        l, t, r, b = self.bounds
        return r - l, b - t


def draw_sprite(frame, asset, left, top, scale):
    l, t, _, _ = asset.bounds
    x = pixel(left + l * scale)
    y = pixel(top + t * scale)
    size = (max(1, pixel(asset.iw * scale)), max(1, pixel(asset.ih * scale)))
    sprite = asset.image.resize(size, RESAMPLE)
    frame.paste(sprite, (x, y), sprite)


def guide_color(strength):
    return (255, 65, 83, int(255 * strength))


def scan_light(overlay, rect, progress, strength):
    l, t, r, b = rect_pixels(rect)
    sx = round(mix(l - pixel(35), r + pixel(35), progress))
    if max(0, l) <= sx <= min(W - 1, r):
        ImageDraw.Draw(overlay).line(
            (sx, max(0, t), sx, min(H - 1, b)),
            fill=guide_color(strength), width=pixel(3),
        )


def guides(overlay, rect, strength):
    if strength <= .001:
        return
    d = ImageDraw.Draw(overlay)
    l, t, r, b = rect_pixels(rect)
    accent = guide_color(strength)
    length = min(pixel(24), max(4, (r - l) // 5), max(4, (b - t) // 5))
    for x, y, dx, dy in [(l, t, 1, 1), (r, t, -1, 1), (l, b, 1, -1), (r, b, -1, -1)]:
        d.line((x, y + dy * length, x, y, x + dx * length, y), fill=accent, width=pixel(3))


def scene(bg, checker, asset, t, final=False):
    frame = bg.copy()
    enter = smooth(0, .35, t)
    leave = 1 - (smooth(3.1, 3.55, t) if final else smooth(3.4, 3.8, t))
    visibility = enter * leave
    if visibility <= 0:
        return frame
    crop = smooth(.9, 1.4, t)
    zoom = smooth(1.35, 1.95, t)
    cw, ch = asset.crop_size
    initial = min(1050 / asset.sw, 710 / asset.sh) * mix(.94, 1, enter)
    target = min(1060 / cw, 640 / ch)
    scale = mix(initial, target, zoom)
    l, top, r, bottom = asset.bounds
    cx, cy = (l + r) / 2, (top + bottom) / 2
    # Keep the image fixed while its crop frame closes, then push in.
    left = 800 - asset.sw * scale / 2
    upper = 450 - asset.sh * scale / 2
    # Recenter the cropped region during the push-in.
    left -= (cx - asset.sw / 2) * scale * zoom
    upper -= (cy - asset.sh / 2) * scale * zoom
    full = (left, upper, left + asset.sw * scale, upper + asset.sh * scale)
    tight = (left + l * scale, upper + top * scale, left + r * scale, upper + bottom * scale)
    active = tuple(mix(a, b, crop) for a, b in zip(full, tight))
    box = rect_pixels(active)
    if box[2] > box[0] and box[3] > box[1]:
        patch = checker.crop(box)
        checker_opacity = 1 - smooth(1.45, 1.95, t)
        if checker_opacity < 1:
            patch = Image.blend(bg.crop(box), patch, checker_opacity)
        frame.paste(patch, box[:2])
    draw_sprite(frame, asset, left, upper, scale)
    overlay = Image.new("RGBA", (W, H))
    guide_strength = mix(.92, .48, zoom) * visibility
    if .35 < t < .9:
        scan_light(overlay, active, (t - .35) / .55, guide_strength)
    guides(overlay, active, guide_strength)
    frame = Image.alpha_composite(frame.convert("RGBA"), overlay).convert("RGB")
    return Image.blend(bg, frame, visibility) if visibility < 1 else frame


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("boulder", type=Path)
    parser.add_argument("logo", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--contact-sheet", type=Path)
    args = parser.parse_args()
    assets = [Asset(args.boulder, 130), Asset(args.logo, 0)]
    bg, checker = make_background(), make_checker()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
        "-i", "-", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(args.output),
    ]
    proc = subprocess.Popen(command, stdin=subprocess.PIPE)
    samples = []
    try:
        for i in range(round(DURATION * FPS)):
            t = i / FPS
            if t < 3.8:
                frame = scene(bg, checker, assets[0], t)
            else:
                frame = scene(bg, checker, assets[1], t - 3.8, final=True)
                if t > 7.4:
                    frame = Image.blend(
                        Image.new("RGB", (W, H), "black"), frame, 1 - smooth(7.4, 7.55, t)
                    )
            if args.contact_sheet and i in [round(s * FPS) for s in [.33, .6, 1.5, 2.6, 4.13, 4.4, 5.3, 6.4]]:
                samples.append(frame.resize((480, 270), Image.Resampling.LANCZOS))
            proc.stdin.write(frame.tobytes())
            if i % 60 == 0:
                print(f"Rendered {i}/{round(DURATION * FPS)} frames", flush=True)
    finally:
        proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("FFmpeg failed")
    if args.contact_sheet and samples:
        sheet = Image.new("RGB", (480 * 2, 270 * 4), (12, 14, 19))
        for i, sample in enumerate(samples):
            sheet.paste(sample, ((i % 2) * 480, (i // 2) * 270))
        sheet.save(args.contact_sheet, quality=90)
    print(f"Saved {args.output}", flush=True)


if __name__ == "__main__":
    main()
