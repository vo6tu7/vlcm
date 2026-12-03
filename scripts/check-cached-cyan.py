import os
from PIL import Image

dir_path = 'dumped_effects'
effects = [10169, 10170, 10171, 10172, 10173, 10174, 10175, 10176, 10177, 10178, 10179, 10180, 10181, 10182, 10188, 10189, 10192, 10194, 10195, 10197, 10199, 10200, 10203, 10309, 10311, 10312, 10313, 10314, 10366, 10369, 10388]

for eid in effects:
    p = os.path.join(dir_path, f"eid{eid}.jpg")
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert('RGB')
    w, h = im.size
    pixels = list(im.getdata())
    cyan_count = 0
    total = len(pixels)
    for r, g, b in pixels:
        if b > 80 and g > 80 and b > r + 15 and g > r + 10:
            cyan_count += 1
    pct = cyan_count / total * 100
    if pct > 1.0 or cyan_count > 500:
        print(f"eid{eid}: size=({w}, {h}), cyan_pct={pct:.2f}%, cyan_count={cyan_count}")
