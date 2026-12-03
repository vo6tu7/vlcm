from PIL import Image

for eid, p in [
    ('10021', 'candidate_effects/eid10021.jpg'),
    ('10040', 'candidate_effects_2/eid10040.jpg'),
    ('10087', 'candidate_effects_2/eid10087.jpg'),
    ('10038', 'candidate_effects_2/eid10038.jpg'),
    ('10030', 'candidate_effects/eid10030.jpg'),
]:
    im = Image.open(p)
    im.save(f"highres_{eid}.png")
    print(f"Saved highres_{eid}.png ({im.size})")
