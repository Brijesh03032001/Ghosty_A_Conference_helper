"""Generates the business-card eval set: fictional cards drawn with Pillow,
each degraded the way real phone photos are (angled on a desk, dim, blurry,
low resolution), then resized and compressed exactly like the app does before
upload (max 1280 px wide, JPEG quality 0.7).

Every person, company, email and URL is made up; phone numbers use the
fictional 555-01xx range.

Run: python3 evals/cards/make_cards.py   (writes evals/cards/images/ and truth.json)
"""

import json
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / "images"
FONTS = Path("/System/Library/Fonts/Supplemental")
W, H = 1050, 600  # 3.5 x 2 in at 300 dpi
APP_MAX_WIDTH = 1280
APP_JPEG_QUALITY = 70

CARDS = [
    dict(id="01-header-clean", layout="header", condition="clean", accent=(20, 60, 120),
         name="Priya Raman", title="Staff Machine Learning Engineer", company="Northwind Robotics",
         email="priya.raman@northwind-robotics.com", phone="+1 (480) 555-0142", url="linkedin.com/in/priyaraman-ml"),
    dict(id="02-bar-angled", layout="bar", condition="angled", accent=(196, 90, 30),
         name="Marco Bellini", title="Head of Partnerships", company="Lumen Grid Energy",
         email="marco@lumengrid.io", phone="+1 (602) 555-0178", url="lumengrid.io"),
    dict(id="03-centered-dim", layout="centered", condition="dim", accent=(90, 30, 110),
         name="Amara Okafor", prefix="Dr. ", title="Associate Professor of Bioengineering",
         company="Sonoran Institute of Technology",
         email="a.okafor@sonoran-tech.edu", phone="(480) 555-0110", url="sonoran-tech.edu/~aokafor"),
    dict(id="04-dark-clean", layout="dark", condition="clean", accent=(230, 190, 80),
         name="Kenji Watanabe", title="Senior Product Designer", company="Pebble & Pine Studio",
         email="kenji@pebbleandpine.design", phone="+81 3-5550-0127", url="linkedin.com/in/kenjiwatanabe"),
    dict(id="05-header-blur", layout="header", condition="blur", accent=(30, 120, 90),
         name="Sofía Herrera-Núñez", title="Data Science Manager", company="Cactus Analytics",
         email="sofia.herrera@cactusanalytics.com", phone="+1 (520) 555-0163", url="cactusanalytics.com"),
    dict(id="06-tagline-angled", layout="centered", condition="angled", accent=(20, 100, 160),
         tagline="Caring for every community since 1952",
         name="Ethan Brooks", title="Talent Acquisition Partner", company="Harborview Health",
         email="ethan.brooks@harborviewhealth.org", phone="(206) 555-0191", url="linkedin.com/in/ethanbrooks-ta"),
    dict(id="07-minimal-lowres", layout="minimal", condition="lowres", accent=(0, 0, 0),
         name="Leila Haddad", title="Founder & CEO", company="Quillstack",
         email="leila@quillstack.ai", phone="+1 (415) 555-0134", url="quillstack.ai"),
    dict(id="08-bar-dim", layout="bar", condition="dim", accent=(60, 60, 70),
         name="Grace O'Neill", title="Principal Security Engineer", company="Ironclad Cloud Systems",
         email="grace.oneill@ironclad-cloud.com", phone="+1 (512) 555-0156", url="linkedin.com/in/graceoneill-sec"),
    dict(id="09-columns-blur", layout="columns", condition="blur", accent=(120, 40, 40),
         name="Rahul Iyer", title="Developer Advocate", company="Tessellate Labs",
         email="rahul@tessellatelabs.dev", phone="+1 (408) 555-0185", url="tessellatelabs.dev"),
    dict(id="10-header-angled", layout="header", condition="angled", accent=(150, 100, 20),
         name="Hannah Becker", title="Recruiting Coordinator", company="Copperline Bank",
         email="hbecker@copperlinebank.com", phone="(312) 555-0147", url="copperlinebank.com/careers"),
    dict(id="11-portrait-clean", layout="portrait", condition="clean", accent=(40, 70, 140),
         name="Tomás Silva", title="Mechanical Engineer II", company="Arcwell Aerospace",
         email="tomas.silva@arcwell-aero.com", phone="+1 (623) 555-0129", url="linkedin.com/in/tomassilva-me"),
    dict(id="12-columns-lowres", layout="columns", condition="lowres", accent=(30, 110, 150),
         name="Mei Lin Zhou", title="VP of Engineering", company="Brightpath Learning",
         email="meilin.zhou@brightpathlearning.com", phone="+1 (617) 555-0172", url="brightpathlearning.com"),
]

# Hard tier: the same kind of cards, photographed badly.
HARD_CARDS = [
    dict(id="14-hard-heavy-blur", layout="header", condition="heavy-blur", accent=(110, 50, 140),
         name="Noah Fitzgerald", title="Solutions Architect", company="Granite Peak Software",
         email="noah.fitzgerald@granitepeak.io", phone="+1 (303) 555-0115", url="granitepeak.io"),
    dict(id="15-hard-tiny", layout="bar", condition="tiny", accent=(20, 120, 120),
         name="Ines Moreau", title="Senior Data Engineer", company="Bluefin Logistics",
         email="ines.moreau@bluefinlogistics.com", phone="+1 (469) 555-0138", url="linkedin.com/in/inesmoreau-data"),
    dict(id="16-hard-steep-angle", layout="centered", condition="steep", accent=(160, 40, 60),
         name="Samuel Adeyemi", title="Product Manager, Payments", company="Kestrel Finance",
         email="samuel.adeyemi@kestrelfinance.com", phone="(646) 555-0163", url="kestrelfinance.com"),
    dict(id="17-hard-glare", layout="dark", condition="glare", accent=(120, 200, 230),
         name="Yuki Tanaka", title="Research Scientist", company="Aurora Vision Lab",
         email="yuki.tanaka@auroravision.ai", phone="+1 (650) 555-0181", url="auroravision.ai/team/yuki"),
]

NOT_A_CARD = dict(id="13-not-a-card", condition="clean")


def font(size, bold=False, italic=False):
    name = "Arial Bold.ttf" if bold else "Arial Italic.ttf" if italic else "Arial.ttf"
    return ImageFont.truetype(str(FONTS / name), size)


def draw_card(card):
    dark = card["layout"] == "dark"
    portrait = card["layout"] == "portrait"
    size = (H, W) if portrait else (W, H)
    img = Image.new("RGB", size, (24, 26, 30) if dark else (250, 249, 245))
    d = ImageDraw.Draw(img)
    ink = (235, 235, 235) if dark else (25, 25, 25)
    soft = (190, 190, 190) if dark else (85, 85, 85)
    accent = card["accent"]
    name = card.get("prefix", "") + card["name"]
    contact = [card["email"], card["phone"], card["url"]]
    layout = card["layout"]

    if layout == "header":
        d.rectangle([0, 0, W, 96], fill=accent)
        d.text((44, 26), card["company"].upper(), font=font(40, bold=True), fill="white")
        d.text((44, 165), name, font=font(58, bold=True), fill=ink)
        d.text((44, 240), card["title"], font=font(32), fill=soft)
        for i, line in enumerate(contact):
            d.text((44, 360 + i * 48), line, font=font(29), fill=ink)
    elif layout == "bar":
        d.rectangle([0, 0, 26, H], fill=accent)
        d.text((70, 60), card["company"], font=font(44, bold=True), fill=accent)
        d.text((70, 210), name, font=font(54, bold=True), fill=ink)
        d.text((70, 280), card["title"], font=font(30, italic=True), fill=soft)
        for i, line in enumerate(contact):
            right = W - 50 - d.textlength(line, font=font(27))
            d.text((right, 400 + i * 46), line, font=font(27), fill=ink)
    elif layout == "centered":
        def center(text, y, f, fill):
            d.text(((W - d.textlength(text, font=f)) / 2, y), text, font=f, fill=fill)
        center(card["company"], 50, font(40, bold=True), accent)
        if card.get("tagline"):
            center(card["tagline"], 104, font(24, italic=True), soft)
        center(name, 205, font(54, bold=True), ink)
        center(card["title"], 278, font(30), soft)
        d.line([(W / 2 - 160, 345), (W / 2 + 160, 345)], fill=accent, width=3)
        for i, line in enumerate(contact):
            center(line, 375 + i * 46, font(27), ink)
    elif layout == "dark":
        d.text((60, 60), card["company"], font=font(38, bold=True), fill=accent)
        d.text((60, 220), name, font=font(56, bold=True), fill=ink)
        d.text((60, 292), card["title"], font=font(30), fill=soft)
        for i, line in enumerate(contact):
            d.text((60, 400 + i * 46), line, font=font(27), fill=ink)
    elif layout == "minimal":
        d.text((80, 200), name, font=font(60, bold=True), fill=ink)
        d.text((80, 280), f"{card['title']}, {card['company']}", font=font(30), fill=soft)
        d.text((80, 440), "   ·   ".join(contact[:2]), font=font(25), fill=ink)
        d.text((80, 485), contact[2], font=font(25), fill=ink)
    elif layout == "columns":
        d.rectangle([0, 0, 360, H], fill=accent)
        d.text((40, 60), card["company"].split()[0], font=font(40, bold=True), fill="white")
        d.text((40, 110), " ".join(card["company"].split()[1:]), font=font(34), fill="white")
        d.text((400, 110), name, font=font(48, bold=True), fill=ink)
        d.text((400, 175), card["title"], font=font(28), fill=soft)
        labels = ["E", "T", "W"]
        for i, line in enumerate(contact):
            d.text((400, 330 + i * 52), f"{labels[i]}  {line}", font=font(25), fill=ink)
    elif layout == "portrait":
        d.rectangle([0, 0, H, 140], fill=accent)
        d.text((40, 45), card["company"], font=font(40, bold=True), fill="white")
        d.text((40, 300), name, font=font(50, bold=True), fill=ink)
        d.text((40, 370), card["title"], font=font(30), fill=soft)
        for i, line in enumerate(contact):
            d.text((40, 640 + i * 60), line, font=font(26), fill=ink)
    return img


def draw_not_a_card():
    img = Image.new("RGB", (1400, 900), (245, 245, 250))
    d = ImageDraw.Draw(img)
    d.text((70, 60), "DevCon West 2026 — Day 2 Schedule", font=font(52, bold=True), fill=(30, 30, 60))
    rows = ["9:00  Opening keynote — Hall A", "10:30  Workshops: mobile, data, security", "12:00  Lunch & career fair",
            "14:00  Lightning talks — Room 204", "16:30  Closing panel: the future of AI tooling"]
    for i, row in enumerate(rows):
        d.text((90, 200 + i * 110), row, font=font(40), fill=(40, 40, 40))
    return img


def degrade(img, condition, rng):
    if condition == "angled":
        background = Image.new("RGB", (int(img.width * 1.5), int(img.height * 1.6)), (120, 84, 52))
        noise = Image.effect_noise(background.size, 28).convert("RGB")
        background = Image.blend(background, noise, 0.18)
        card = img.convert("RGBA").rotate(rng.uniform(-11, 11), resample=Image.BICUBIC, expand=True)
        shadow = Image.new("RGBA", card.size, (0, 0, 0, 0))
        shadow.paste((0, 0, 0, 90), mask=card.split()[3])
        x = (background.width - card.width) // 2
        y = (background.height - card.height) // 2
        background.paste(shadow, (x + 14, y + 16), shadow)
        background.paste(card, (x, y), card)
        return background
    if condition == "dim":
        dim = ImageEnhance.Contrast(ImageEnhance.Brightness(img).enhance(0.42)).enhance(0.75)
        noise = Image.effect_noise(img.size, 40).convert("RGB")
        return Image.blend(dim, noise, 0.08)
    if condition == "blur":
        return img.filter(ImageFilter.GaussianBlur(2.2))
    if condition == "heavy-blur":
        return img.filter(ImageFilter.GaussianBlur(3.6))
    if condition == "tiny":
        small = img.resize((img.width // 4, img.height // 4), Image.BILINEAR)
        return small.resize(img.size, Image.BILINEAR)
    if condition == "steep":
        # Seen from a low angle: the far edge shrinks (perspective), then a tilt.
        w, h = img.size
        squeeze = 0.28 * w
        coeffs = _perspective_coeffs([(squeeze, 0), (w - squeeze, 0), (w, h), (0, h)], [(0, 0), (w, 0), (w, h), (0, h)])
        warped = img.convert("RGBA").transform((w, h), Image.PERSPECTIVE, coeffs, Image.BICUBIC)
        background = Image.new("RGBA", (w + 200, h + 200), (70, 70, 75, 255))
        background.paste(warped, (100, 100), warped)
        return background.rotate(rng.uniform(14, 18), resample=Image.BICUBIC, expand=True, fillcolor=(70, 70, 75)).convert("RGB")
    if condition == "glare":
        glare = Image.new("L", img.size, 0)
        ImageDraw.Draw(glare).ellipse([img.width * 0.45, -img.height * 0.3, img.width * 1.25, img.height * 0.75], fill=210)
        glare = glare.filter(ImageFilter.GaussianBlur(70))
        dim = ImageEnhance.Brightness(img).enhance(0.6)
        return Image.composite(Image.new("RGB", img.size, (255, 255, 250)), dim, glare)
    if condition == "lowres":
        small = img.resize((img.width * 2 // 5, img.height * 2 // 5), Image.BILINEAR)
        return small.resize(img.size, Image.BILINEAR)
    return img


def _perspective_coeffs(source, target):
    """Coefficients for Image.PERSPECTIVE mapping `target` corners to `source` corners."""
    matrix, vector = [], []
    for (x, y), (u, v) in zip(target, source):
        matrix.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); vector.append(u)
        matrix.append([0, 0, 0, x, y, 1, -v * x, -v * y]); vector.append(v)
    # Solve the 8x8 system by Gaussian elimination (no numpy needed).
    n = 8
    a = [row[:] + [vector[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        a[col], a[pivot] = a[pivot], a[col]
        for r in range(n):
            if r != col:
                factor = a[r][col] / a[col][col]
                a[r] = [x - factor * y for x, y in zip(a[r], a[col])]
    return [a[i][n] / a[i][i] for i in range(n)]


def save_like_app(img, path):
    if img.width > APP_MAX_WIDTH:
        img = img.resize((APP_MAX_WIDTH, round(img.height * APP_MAX_WIDTH / img.width)), Image.LANCZOS)
    img.convert("RGB").save(path, "JPEG", quality=APP_JPEG_QUALITY)


def main():
    rng = random.Random(7)
    OUT.mkdir(exist_ok=True)
    truth = []
    for card in CARDS + HARD_CARDS:
        save_like_app(degrade(draw_card(card), card["condition"], rng), OUT / f"{card['id']}.jpg")
        truth.append({key: card[key] for key in ("id", "condition", "name", "title", "company", "email", "phone", "url")}
                     | {"isCard": True})
    save_like_app(draw_not_a_card(), OUT / f"{NOT_A_CARD['id']}.jpg")
    truth.append({"id": NOT_A_CARD["id"], "condition": "clean", "isCard": False})
    (HERE / "truth.json").write_text(json.dumps(truth, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {len(truth)} images to {OUT}")


if __name__ == "__main__":
    main()
