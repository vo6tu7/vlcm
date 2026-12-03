import os
from PIL import Image

parts = {
    '10309': {'file': 'dumped_effects/eid10309.jpg', 'sx': 185, 'sy': 96, 'w': 98, 'h': 95},
    '10311': {'file': 'dumped_effects/eid10311.jpg', 'sx': 71, 'sy': 0, 'w': 65, 'h': 148},
    '10312': {'file': 'dumped_effects/eid10312.jpg', 'sx': 0, 'sy': 106, 'w': 55, 'h': 70},
    '10313': {'file': 'dumped_effects/eid10313.jpg', 'sx': 80, 'sy': 0, 'w': 86, 'h': 99},
    '10314': {'file': 'dumped_effects/eid10314.jpg', 'sx': 620, 'sy': 248, 'w': 114, 'h': 118},
}

for eid, info in parts.items():
    if not os.path.exists(info['file']): continue
    im = Image.open(info['file'])
    cropped = im.crop((info['sx'], info['sy'], info['sx'] + info['w'], info['sy'] + info['h']))
    cropped.save(f"frame0_eid{eid}.png")
    print(f"Saved frame0_eid{eid}.png")
