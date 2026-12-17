"""Dev-only: regenerates src/lib/colour/__fixtures__/artwork-windows.json.

Needs Pillow in a throwaway venv (python3 -m venv v && v/bin/pip install Pillow).
Never run by tests or CI: the committed JSON is what the tests read, so tests need
no network. Run with `python -I scripts/generate-colour-fixtures.py [image-cache-dir]`.
Images are fetched with curl (python's own HTTPS certificates are unreliable on some
dev machines) and cached in the optional directory as <card-id>.webp.

The crop mirrors the app: box-downscale to 80x112, then crop the artwork window
(x 8-92%, y 11-53%, rounded) as in spec section 7.4.
"""
import base64
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "src", "lib", "colour", "__fixtures__", "artwork-windows.json")
ART_BOX = (0.08, 0.11, 0.92, 0.53)
URL = "https://assets.tcgdex.net/en/{path}/low.webp"

# (id, image path, supertype, rarity, types, expected groups, known miss note)
CARDS = [
    ("sv07-175", "sv/sv07/175", "Trainer", "Hyper rare", [], ["gold"], None),
    ("sv08-247", "sv/sv08/247", "Pokémon", "Hyper rare", ["Lightning"], ["gold"], None),
    ("sv03-203", "sv/sv03/203", "Pokémon", "Illustration rare", ["Fighting"], ["brown"], None),
    ("sv08-205", "sv/sv08/205", "Pokémon", "Illustration rare", ["Fighting"], ["brown"], None),
    ("sv08-194", "sv/sv08/194", "Pokémon", "Illustration rare", ["Grass"], ["black"], None),
    ("sv10.5w-173", "sv/sv10.5w/173", "Pokémon", "Black White Rare", ["Fire"], ["white"], None),
    ("sv10.5b-172", "sv/sv10.5b/172", "Pokémon", "Black White Rare", ["Lightning"], ["black"], None),
    ("sv04.5-151", "sv/sv04.5/151", "Pokémon", "Shiny rare", ["Psychic"], ["white"], None),
    ("sv04.5-181", "sv/sv04.5/181", "Pokémon", "Shiny rare", ["Darkness"], ["white"], None),
    ("sv04.5-160", "sv/sv04.5/160", "Pokémon", "Shiny rare", ["Psychic"], ["white"], None),
    ("sv08.5-041", "sv/sv08.5/041", "Pokémon", "Double rare", ["Psychic"], ["light"], None),
    ("sv08.5-156", "sv/sv08.5/156", "Pokémon", "Special illustration rare", ["Psychic"], ["light"], None),
    ("sv04-207", "sv/sv04/207", "Pokémon", "Illustration rare", ["Darkness"], ["black"], None),
    ("sv06-047", "sv/sv06/047", "Pokémon", "Common", ["Water"], ["blue"], None),
    ("swsh7-215", "swsh/swsh7/215", "Pokémon", "Secret Rare", ["Darkness"], ["blue"], None),
    ("sv01-224", "sv/sv01/224", "Pokémon", "Ultra Rare", ["Fire"], ["red", "white"], None),
    ("sv06-191", "sv/sv06/191", "Pokémon", "Ultra Rare", ["Fire"], ["red", "white"], None),
    ("sv01-201", "sv/sv01/201", "Pokémon", "Illustration rare", ["Grass"], ["blue"],
     "Toedscool IR: user expects Blue, the rules give Green"),
    ("sv02-223", "sv/sv02/223", "Pokémon", "Illustration rare", ["Darkness"], ["grey"],
     "Grafaiai IR: user expects Grey, the rules give Blue"),
]


def load_image(card_id, path, cache_dir):
    cached = os.path.join(cache_dir, card_id + ".webp") if cache_dir else None
    if cached and os.path.exists(cached):
        return Image.open(cached)
    target = cached or os.path.join(tempfile.mkdtemp(), card_id + ".webp")
    subprocess.run(["curl", "-sSfL", "-o", target, URL.format(path=path)], check=True)
    return Image.open(target)


def main():
    cache_dir = sys.argv[1] if len(sys.argv) > 1 else None
    out = []
    for card_id, path, supertype, rarity, types, expected, miss in CARDS:
        img = load_image(card_id, path, cache_dir).convert("RGB").resize((80, 112), Image.BOX)
        w, h = img.size
        l, t, r, b = ART_BOX
        window = img.crop((round(w * l), round(h * t), round(w * r), round(h * b)))
        entry = {"id": card_id, "supertype": supertype, "rarity": rarity, "types": types,
                 "expected": expected}
        if miss:
            entry["knownMiss"] = miss
        entry.update(width=window.width, height=window.height,
                     rgb=base64.b64encode(window.tobytes()).decode("ascii"))
        out.append(entry)
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {len(out)} fixtures, {os.path.getsize(OUT)} bytes")


if __name__ == "__main__":
    main()
