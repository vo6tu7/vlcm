import os
from PIL import Image

for dir_path in ['candidate_effects', 'candidate_effects_2']:
    if not os.path.exists(dir_path): continue
    results = []
    for f in os.listdir(dir_path):
        if not f.endswith('.jpg'): continue
        p = os.path.join(dir_path, f)
        try:
            im = Image.open(p).convert('RGB')
            w, h = im.size
            pixels = list(im.getdata())
            cyan_count = 0
            total = len(pixels)
            for r, g, b in pixels:
                if b > 80 and g > 80 and b > r + 20 and g > r + 15:
                    cyan_count += 1
            results.append({
                'file': f,
                'size': (w, h),
                'cyan_pct': cyan_count / total * 100,
                'cyan_count': cyan_count
            })
        except Exception as e:
            pass
    results.sort(key=lambda x: x['cyan_count'], reverse=True)
    print(f'Top cyan in {dir_path}:')
    for r in results[:15]:
        print(f"  {r['file']}: size={r['size']}, cyan_pct={r['cyan_pct']:.2f}%, count={r['cyan_count']}")
