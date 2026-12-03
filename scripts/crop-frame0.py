import json
import os
from PIL import Image

# Coordinates from mod5L:
# sx, sy, w, h are source rectangle in jpeg
# tx, ty are offset from origin (px, py)
# alpha/blend: effects are additive (screen or add) or standard rgba

effects = {
    '10038': {'file': 'candidate_effects_2/eid10038.jpg', 'sx': 0, 'sy': 153, 'w': 119, 'h': 153, 'tx': 60, 'ty': 112},
    '10030': {'file': 'candidate_effects/eid10030.jpg', 'sx': 0, 'sy': 200, 'w': 141, 'h': 187, 'tx': 72, 'ty': 120},
    '10032': {'file': 'candidate_effects_2/eid10032.jpg', 'sx': 0, 'sy': 216, 'w': 184, 'h': 185, 'tx': 96, 'ty': 211},
    '10036': {'file': 'candidate_effects_2/eid10036.jpg', 'sx': 0, 'sy': 223, 'w': 74, 'h': 131, 'tx': 38, 'ty': 101},
    '10087': {'file': 'candidate_effects_2/eid10087.jpg', 'sx': 199, 'sy': 238, 'w': 155, 'h': 158, 'tx': 78, 'ty': 112},
}

for eid, info in effects.items():
    if not os.path.exists(info['file']):
        print(f"Missing {info['file']}")
        continue
    im = Image.open(info['file'])
    cropped = im.crop((info['sx'], info['sy'], info['sx'] + info['w'], info['sy'] + info['h']))
    cropped.save(f"frame0_eid{eid}.png")
    print(f"Saved frame0_eid{eid}.png ({info['w']}x{info['h']})")
