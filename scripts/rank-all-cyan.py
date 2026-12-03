import os
import json
from PIL import Image

meta_file = 'all_effects_meta.json'
if not os.path.exists(meta_file):
    print("Meta file not yet available")
    exit(0)

with open(meta_file, 'r', encoding='utf-8') as f:
    metas = json.load(f)

meta_by_id = {m['id']: m for m in metas}

dir_path = 'all_cyan_candidates'
results = []

for f in os.listdir(dir_path):
    if not f.endswith('.jpg'):
        continue
    eid_str = f.replace('eid', '').replace('.jpg', '')
    try:
        eid = int(eid_str)
    except:
        continue
    p = os.path.join(dir_path, f)
    try:
        im = Image.open(p).convert('RGB')
        w, h = im.size
        # Downsample for fast check
        small = im.resize((w // 2 or 1, h // 2 or 1))
        pixels = list(small.getdata())
        cyan_count = 0
        total = len(pixels)
        for r, g, b in pixels:
            # Cyan: high G and B, lower R
            if b > 80 and g > 80 and b > r + 20 and g > r + 15:
                cyan_count += 1
        pct = (cyan_count / total) * 100
        m = meta_by_id.get(eid, {})
        part = m.get('samplePart') or {}
        results.append({
            'id': eid,
            'size': (w, h),
            'cyan_pct': pct,
            'cyan_count': cyan_count * 4,
            'frames': m.get('frames'),
            'time': m.get('time'),
            'pw': part.get('w'),
            'ph': part.get('h'),
            'ptx': part.get('tx'),
            'pty': part.get('ty')
        })
    except Exception as e:
        pass

# Filter: must have significant cyan
results = [r for r in results if r['cyan_count'] > 2000 or r['cyan_pct'] > 5.0]
results.sort(key=lambda x: (x['cyan_pct'] > 8.0, x['cyan_count']), reverse=True)

print(f"Top 30 Cyan Effects among {len(metas)} scanned upstream effects:")
for r in results[:30]:
    print(f"eid{r['id']}: frameSize=({r['pw']}x{r['ph']}), origin=({r['ptx']},{r['pty']}), frames={r['frames']}, time={r['time']}, cyan={r['cyan_pct']:.1f}%, count={r['cyan_count']}")

with open('cyan_ranked.json', 'w', encoding='utf-8') as f:
    json.dump(results, f, indent=2)
