import os
from PIL import Image, ImageDraw, ImageFont

dirs = ['candidate_effects', 'candidate_effects_2']
files = []
for d in dirs:
    if not os.path.exists(d): continue
    for f in os.listdir(d):
        if f.endswith('.jpg'):
            files.append(os.path.join(d, f))

files.sort(key=lambda x: int(os.path.basename(x).replace('eid', '').replace('.jpg', '')))
print(f"Total candidate jpgs: {len(files)}")

# Create contact sheet of 10x12 grid (thumb size 120x120)
cols = 10
rows = (len(files) + cols - 1) // cols
thumb_w, thumb_h = 140, 140

grid = Image.new('RGB', (cols * thumb_w, rows * thumb_h), (20, 20, 20))
draw = ImageDraw.Draw(grid)

for idx, filepath in enumerate(files):
    eid = os.path.basename(filepath).replace('.jpg', '')
    col = idx % cols
    row = idx // cols
    x = col * thumb_w
    y = row * thumb_h
    try:
        im = Image.open(filepath)
        im.thumbnail((thumb_w - 10, thumb_h - 30))
        grid.paste(im, (x + 5, y + 20))
        draw.text((x + 5, y + 2), eid, fill=(255, 255, 0))
    except Exception as e:
        pass

grid.save('candidate_grid.png')
print("Saved candidate_grid.png")
