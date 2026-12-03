import os
import json
from PIL import Image

with open('all_effects_meta.json', 'r', encoding='utf-8') as f:
    metas = json.load(f)

meta_by_id = {m['id']: m for m in metas}

candidates = [10160, 2480, 2764, 10087, 10337, 2234, 2233, 10400, 2478, 2479, 2481, 2879, 2880]

out_dir = 'top_aura_candidates'
os.makedirs(out_dir, exist_ok=True)

for eid in candidates:
    m = meta_by_id.get(eid)
    if not m: continue
    jpg_path = os.path.join('all_cyan_candidates', f"eid{eid}.jpg")
    if not os.path.exists(jpg_path): continue
    part = m.get('samplePart') or {}
    sx = part.get('sx', 0)
    sy = part.get('sy', 0)
    w = part.get('w', 100)
    h = part.get('h', 100)
    im = Image.open(jpg_path)
    # Also save the full jpg
    im.save(os.path.join(out_dir, f"full_{eid}.png"))
    cropped = im.crop((sx, sy, sx + w, sy + h))
    cropped.save(os.path.join(out_dir, f"frame0_{eid}.png"))
    print(f"Saved {eid}: full={im.size}, frame0=({w}x{h})")
