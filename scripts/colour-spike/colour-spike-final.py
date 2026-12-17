"""Throwaway colour-group spike v3 (the user's rules). Not app code.

1. Frame cards (Common/Uncommon/Rare/Holo Rare) -> energy type colour.
2. Regular trainers + special energy -> Trainer. Full-art trainers -> art rule.
3. Art cards: one bin clearly dominates the artwork -> that colour.
4. Art cards with no dominant colour -> Light if pale, else energy type colour.
"""
import colorsys
import html
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))

GROUP_ORDER = ["Red", "Brown", "Gold", "Yellow", "Green", "Blue", "Purple",
               "Pink", "Light", "White", "Grey", "Black", "Trainer"]
SWATCH = {"Red": "#e5484d", "Orange": "#f58a2a", "Brown": "#8d5a3b", "Gold": "#c9a227",
          "Yellow": "#f5d90a", "Green": "#46a758", "Blue": "#3e7bfa", "Purple": "#8e4ec6",
          "Pink": "#e93d82", "Light": "#ffe4f0", "White": "#f4f4f4", "Grey": "#9aa0a6",
          "Black": "#333", "Trainer": "#5b6470"}
ENERGY_GROUP = {"Grass": "Green", "Fire": "Red", "Water": "Blue", "Lightning": "Yellow",
                "Psychic": "Purple", "Fighting": "Brown", "Darkness": "Black", "Metal": "Grey",
                "Fairy": "Pink", "Dragon": "Gold", "Colorless": "White"}
FRAME_RARITIES = {"common", "uncommon", "rare", "holo rare", "rare holo"}
FULL_ART_TRAINER_RARITIES = {"ultra rare", "illustration rare", "special illustration rare",
                             "hyper rare", "secret rare", "full art trainer", "shiny ultra rare"}

ART_BOX = (0.08, 0.11, 0.92, 0.53)
CHROMA_MIN = 0.18
DOMINANT_MIN = 0.45   # share of artwork pixels one bin needs to "take over"
LIGHT_L_MIN = 0.70


def pixel_bin(r, g, b):
    h, l, _ = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    _, s_v, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    # Night skies and shadows read as black; washed-out tints read as grey/white.
    if v < 0.3:
        return "Black"
    if s_v < 0.28 or s_v * v < CHROMA_MIN:
        return "White" if l > 0.78 else "Black" if l < 0.28 else "Grey"
    d = h * 360
    if d >= 340 or d < 15:
        return "Red"
    if d < 45:
        # Muted or dark orange reads as brown (dirt, wood, fur).
        # Measured as its own colour so it can't inflate red's share;
        # filed under Red at the end (there is no Orange group).
        return "Brown" if v < 0.6 or s_v < 0.55 else "Orange"
    if d < 70:
        return "Yellow"
    if d < 165:
        return "Green"
    if d < 255:
        return "Blue"
    if d < 290:
        return "Purple"
    return "Pink"


ACHROMATIC_SHARE_MIN = 0.55  # mostly colourless artwork -> White/Grey/Black by brightness


PASTEL_SAT_MIN = 0.10        # faint tints count when looking for a pastel rainbow
PASTEL_FAMILY_SHARE = 0.06   # a hue family must tint this share of the artwork
PASTEL_FAMILIES_MIN = 3      # this many tinted families on a bright card = Light
PASTEL_TOTAL_MIN = 0.5       # ...and tints cover this share (shiny foil sheen is ~35%)


def pastel_families(px):
    fams = {}
    for r, g, b in px:
        h, l, _ = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        _, s_v, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if v < 0.5 or s_v < PASTEL_SAT_MIN:
            continue
        d = h * 360
        fam = ("Red" if d >= 340 or d < 45 else "Yellow" if d < 70 else "Green" if d < 165
               else "Blue" if d < 255 else "Purple" if d < 290 else "Pink")
        fams[fam] = fams.get(fam, 0) + 1
    families = sum(1 for c in fams.values() if c / len(px) >= PASTEL_FAMILY_SHARE)
    total = sum(fams.values()) / len(px)
    return families if total >= PASTEL_TOTAL_MIN else 0


def tone_by_lightness(mean_l):
    return "White" if mean_l >= 0.68 else "Grey" if mean_l >= 0.42 else "Black"


def art_reading(path):
    img = Image.open(path).convert("RGB").resize((80, 112), Image.BOX)
    w, h = img.size
    l, t, r, b = ART_BOX
    px = list(img.crop((round(w * l), round(h * t), round(w * r), round(h * b))).get_flattened_data())
    counts = {}
    light = 0.0
    for p in px:
        k = pixel_bin(*p)
        counts[k] = counts.get(k, 0) + 1
        light += colorsys.rgb_to_hls(*(c / 255 for c in p))[1]
    n = len(px)
    mean_l = light / n
    achromatic = sum(counts.get(k, 0) for k in ("White", "Grey", "Black"))
    if achromatic / n >= ACHROMATIC_SHARE_MIN:
        tone = tone_by_lightness(mean_l)
        if tone == "White" and pastel_families(px) >= PASTEL_FAMILIES_MIN:
            return "Light", achromatic / n, mean_l, True
        return tone, achromatic / n, mean_l, True
    chroma = {k: c for k, c in counts.items() if k not in ("White", "Grey", "Black")}
    top = max(chroma, key=chroma.get)
    return top, chroma[top] / (n - achromatic), mean_l, False


def energy_group(types):
    return ENERGY_GROUP.get(types[0], "White") if types else "White"


def decide(row, path):
    cid, name, url, types_json, supertype, rarity = row
    types = json.loads(types_json or "[]")
    r = rarity.lower()
    if supertype == "Trainer" and r not in FULL_ART_TRAINER_RARITIES:
        return "Trainer", "regular trainer"
    if supertype == "Energy":
        return (energy_group(types), "basic energy") if types else ("Trainer", "special energy")
    if r in FRAME_RARITIES:
        return energy_group(types), f"frame card ({rarity})"
    if r == "hyper rare":
        return "Gold", "gold card (Hyper rare)"
    top, share, mean_l, colourless = art_reading(path)
    if colourless:
        extra = ", pastel rainbow" if top == "Light" else ""
        return top, f"art: colourless {share:.0%}, brightness {mean_l:.2f}{extra}"
    if share >= DOMINANT_MIN:
        group = "Red" if top == "Orange" else top
        return group, f"art: {top} {share:.0%} of colour"
    if mean_l >= LIGHT_L_MIN:
        return "Light", f"art: no main colour, pale (L {mean_l:.2f})"
    return energy_group(types), f"art: no main colour (top {top} {share:.0%}) -> energy"


def main():
    rows = [l.rstrip("\n").split("|") for l in open(os.path.join(HERE, "sample2.txt"))]
    by_group = {g: [] for g in GROUP_ORDER}
    for row in rows:
        path = os.path.join(HERE, "img", row[0] + ".webp")
        if not os.path.exists(path):
            continue
        group, why = decide(row, path)
        by_group[group].append((row, why))
    for items in by_group.values():
        items.sort(key=lambda it: (0 if it[1].startswith("art") else 1, it[0][1]))

    out = ['<h2>Colour test v6: final rules (no Orange, pastel rainbow to Light)</h2>',
           '<p class="subtitle">Frame cards follow energy type · regular trainers in Trainer · art cards follow '
           'their artwork when one colour takes over, else energy type (or Light if pale). '
           'Each card says why it landed there. Click any card in the wrong group, then tell me in the terminal.</p>',
           '<style>.grp{margin:18px 0 6px;font-weight:700;display:flex;gap:8px;align-items:center}'
           '.sw{width:14px;height:14px;border-radius:3px;border:1px solid #555}'
           '.row{display:flex;flex-wrap:wrap;gap:6px}.cd{width:96px;cursor:pointer;text-align:center;font-size:9px;color:#aaa;line-height:1.25}'
           '.cd img{width:96px;border-radius:5px;display:block;margin-bottom:2px}.cd b{color:#ddd;font-weight:600}'
           '.cd.selected img{outline:3px solid #ff3b30}</style>']
    for g in GROUP_ORDER:
        items = by_group[g]
        out.append(f'<div class="grp"><span class="sw" style="background:{SWATCH[g]}"></span>{g} · {len(items)}</div><div class="row">')
        for row, why in items:
            cid, name, url = row[0], row[1], row[2]
            out.append(f'<div class="cd" data-choice="{html.escape(cid)}" onclick="this.classList.toggle(&quot;selected&quot;)">'
                       f'<img src="{html.escape(url)}" loading="lazy"><b>{html.escape(name)}</b><br>{html.escape(why)}</div>')
        out.append('</div>')
    sys.stdout.write("\n".join(out))
    print({g: len(v) for g, v in by_group.items()}, file=sys.stderr)


if __name__ == "__main__":
    main()
