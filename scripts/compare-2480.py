from PIL import Image

aura = Image.open('top_aura_candidates/frame0_2480.png').convert('RGBA')
official = Image.open('crop_official_meditation.png').convert('RGBA')

# Also inspect all frames of eid2480!
full_2480 = Image.open('top_aura_candidates/full_2480.png')
print("full_2480 size:", full_2480.size)

# Create side by side comparison
comp = Image.new('RGB', (aura.width + official.width + 20, max(aura.height, official.height)), (0, 0, 0))
comp.paste(aura, (0, 0))
comp.paste(official, (aura.width + 20, 0))
comp.save('compare_2480_official.png')
print("Saved compare_2480_official.png")
