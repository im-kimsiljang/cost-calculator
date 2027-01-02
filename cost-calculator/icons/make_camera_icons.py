"""
원가계산기 파비콘/웹 아이콘 생성 — 앱 아이콘(하늘색 바탕 카메라)과 같은 그림 (2027-01-03)

원본: ../../ios-app/assets/AppIcon-1024.png  화면 로고·홈 화면 아이콘
      logo-base.png                           브라우저 탭·이름 옆 작은 로고용(바탕 투명, 카메라만 크게)
"""
from PIL import Image, ImageDraw
import os
HERE = os.path.dirname(os.path.abspath(__file__))
app = Image.open(os.path.join(HERE, '../../ios-app/assets/AppIcon-1024.png')).convert('RGB')
cam = Image.open(os.path.join(HERE, 'logo-base.png')).convert('RGBA')

def rounded(img, size):
    mask = Image.new('L', (4096, 4096))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 4095, 4095), 920, fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask.resize(img.size, Image.LANCZOS))
    return out.resize((size, size), Image.LANCZOS)

def small(size):
    return cam.resize((size, size), Image.LANCZOS)

def save(img, name):
    img.save(os.path.join(HERE, name), optimize=True)
    print(name, img.size)

save(rounded(app, 512), 'icon-512.png')
save(rounded(app, 192), 'icon-192.png')
save(app.resize((512, 512), Image.LANCZOS), 'icon-maskable-512.png')   # 안드로이드가 모양대로 잘라 쓰는 것
save(app.resize((180, 180), Image.LANCZOS), 'apple-touch-icon.png')    # 아이폰이 모서리를 둥글게 자름
save(small(32), 'favicon-32.png')
save(small(16), 'favicon-16.png')
small(48).save(os.path.join(HERE, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)],
               append_images=[small(16), small(32)])
save(small(192), 'logo.png')
