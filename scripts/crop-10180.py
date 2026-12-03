import os
from PIL import Image

# Let's inspect the whole jpeg or frame 0 for these
for eid in [10170, 10176, 10180, 10182, 10188, 10199]:
    p = f"dumped_effects/eid{eid}.jpg"
    if not os.path.exists(p): continue
    im = Image.open(p)
    im.save(f"dumped_effects/full_eid{eid}.png")
    print(f"Saved full_eid{eid}.png ({im.size})")
