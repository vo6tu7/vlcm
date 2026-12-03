import os
from PIL import Image

results = []
dir_path = 'dumped_effects'
for f in os.listdir(dir_path):
    if not f.endswith('.jpg'):
        continue
    p = os.path.join(dir_path, f)
    try:
        im = Image.open(p).convert('RGB')
        w, h = im.size
        pixels = list(im.getdata())
        cyan_count = 0
        total = len(pixels)
        avg_r, avg_g, avg_b = 0, 0, 0
        for r, g, b in pixels:
            avg_r += r
            avg_g += g
            avg_b += b
            if b > 80 and g > 80 and b > r + 20 and g > r + 15:
                cyan_count += 1
        results.append({
            'file': f,
            'size': (w, h),
            'cyan_pct': cyan_count / total * 100,
            'cyan_count': cyan_count,
            'avg_rgb': (avg_r // total, avg_g // total, avg_b // total)
        })
    except Exception as e:
        print('Error', f, e)

results.sort(key=lambda x: x['cyan_count'], reverse=True)
print("Top cyan effects by pixel count:")
for r in results[:25]:
    print(f"{r['file']}: size={r['size']}, cyan_pct={r['cyan_pct']:.2f}%, cyan_count={r['cyan_count']}, avg={r['avg_rgb']}")
