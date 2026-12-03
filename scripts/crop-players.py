from PIL import Image

im = Image.open('C:/Users/Administrator/.gemini/antigravity/brain/a0c41eaa-273a-4d0a-9b1f-11f45fcb047e/.user_uploaded/media_1795433602908_2b8c7d54.jpg')
w, h = im.size
print('Original size:', w, h)

# Crop 4 players:
# 1. Player near upper left: around x=315, y=340
c1 = im.crop((280, 270, 370, 420))
c1.save('meditate_player_1.png')

# 2. Player near center: around x=530, y=560
c2 = im.crop((500, 520, 580, 620))
c2.save('meditate_player_2.png')

# 3. Player near right: around x=700, y=600
c3 = im.crop((680, 570, 770, 700))
c3.save('meditate_player_3.png')

# 4. Player near bottom right: around x=680, y=740
c4 = im.crop((670, 730, 760, 840))
c4.save('meditate_player_4.png')

print('Saved meditate_player 1..4')
