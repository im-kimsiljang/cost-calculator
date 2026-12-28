# 앱스토어 스크린샷 1번(대표 그림, 1290×2796). 구글 플레이용을 크기만 키운 것. 원래 설명: 구글 플레이 스크린샷 1번(대표 그림): 파란 바탕 + 제목 + 핵심 기능 세 줄 + 비스듬한 화면. 결과: ../draft/screenshot-1.png
# 사용법: python compose-cover.py   (raw/s2.png 필요)
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
raw, out = os.path.join(HERE, "raw"), os.path.join(os.path.dirname(HERE), "screenshots")
os.makedirs(out, exist_ok=True)
def pick(name, fallback):
    for ext in ("otf", "ttf"):
        p = os.path.join(HERE, "..", "..", "..", "android", "play-store", "tools", "fonts", f"{name}.{ext}")
        if os.path.exists(p): return p
    return fallback
B = pick("Paperlogy-8ExtraBold", pick("Pretendard-ExtraBold", "C:/Windows/Fonts/malgunbd.ttf"))   # 제목: 페이퍼로지
M = pick("Pretendard-Medium", "C:/Windows/Fonts/malgun.ttf")
print("글꼴:", os.path.basename(B), os.path.basename(M))
def font(p, s): return ImageFont.truetype(p, s)
W, H = 1290, 2796   # 아이폰 6.9형(6.7형 겸용)
TOP, BOT = (64, 104, 255), (40, 72, 226)
WHITE = (255, 255, 255); MINT = (150, 240, 255); INK = (17, 20, 34); BLUE = (59, 95, 255); DARK = (13, 16, 32)
im = Image.new("RGB", (W, H)); px = im.load()
for y in range(H):
    t = y / H; c = tuple(round(TOP[k] + (BOT[k] - TOP[k]) * t) for k in range(3))
    for x in range(W): px[x, y] = c
d = ImageDraw.Draw(im)
L = 100
d.text((L, 250), "식당 사장님을 위한", font=font(B, 106), fill=WHITE)
d.text((L, 392), "원가계산기", font=font(B, 136), fill=MINT)
# 비스듬한 폰 (먼저 그려서 알약이 위에 오게)
FW, FH, PAD, R = 770, 1558, 19, 72
SS = 2
phone = Image.new("RGBA", (FW * SS, FH * SS), (0, 0, 0, 0)); pd = ImageDraw.Draw(phone)
pd.rounded_rectangle([0, 0, FW * SS - 1, FH * SS - 1], R * SS, fill=DARK + (255,))
scr = Image.open(f"{raw}/s2.png").convert("RGB")
sw = (FW - PAD * 2) * SS; scr = scr.resize((sw, round(scr.height * sw / scr.width)), Image.LANCZOS).crop((0, 0, sw, (FH - PAD * 2) * SS))
m = Image.new("L", scr.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, scr.size[0] - 1, scr.size[1] - 1], (R - PAD) * SS, fill=255)
phone.paste(scr, (PAD * SS, PAD * SS), m)
phone = phone.rotate(-9, expand=True, resample=Image.BICUBIC).resize((0, 0)) if False else phone.rotate(-9, expand=True, resample=Image.BICUBIC)
phone = phone.resize((phone.width // SS, phone.height // SS), Image.LANCZOS)
PX, PY = 470, 960
sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); sh.paste((10, 20, 80, 110), (PX + 10, PY + 30), phone.split()[3])
sh = sh.filter(ImageFilter.GaussianBlur(36)); im.paste(sh, (0, 0), sh)
im.paste(phone, (PX, PY), phone)
d = ImageDraw.Draw(im)
# 핵심 기능 세 줄 (흰 알약)
pills = [("영수증", "한 장으로 식자재 단가 정리"), ("메뉴", "원가율이 바로 계산"), ("분석", "오른 식자재를 알려드려요")]
y = 1500
for tag, text in pills:
    ft, fx = font(B, 55), font(M, 48)
    wt, wx = d.textlength(tag, font=ft), d.textlength(text, font=fx)
    w = 48 + wt + 26 + wx + 52; h = 120
    assert L + w <= W - 40, f"알약이 너무 길어요: {tag} {text}"
    s2 = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(s2).rounded_rectangle([L, y + 8, L + w, y + h + 8], h // 2, fill=(10, 20, 80, 90))
    s2 = s2.filter(ImageFilter.GaussianBlur(14)); im.paste(s2, (0, 0), s2); d = ImageDraw.Draw(im)
    d.rounded_rectangle([L, y, L + w, y + h], h // 2, fill=WHITE)
    d.text((L + 48, y + h / 2), tag, font=ft, fill=BLUE, anchor="lm")
    d.text((L + 48 + wt + 26, y + h / 2), text, font=fx, fill=INK, anchor="lm")
    y += 154
p = f"{out}/screenshot-1.png"; im.save(p, optimize=True); print(p, Image.open(p).size)
