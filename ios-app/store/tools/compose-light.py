# 앱스토어 스크린샷 2~5번 (1290×2796). 구글 플레이용을 크기만 키운 것. 원래 설명: 구글 플레이 스크린샷 2~5번: 밝은 바탕 + 작은 파란 머리말 + 굵은 제목 + 틀 없는 화면(아래로 흘러나감). 결과는 ../screenshot-2~5.png
# 사용법: python compose-light.py   (raw/s1~s4.png 필요)
# 글꼴: 제목은 페이퍼로지(fonts/Paperlogy-8ExtraBold.ttf), 설명은 프리텐다드(fonts/Pretendard-Medium.otf)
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
BLUE = (59, 95, 255); INK = (17, 20, 34); MUTE = (94, 102, 128); LINE = (221, 227, 240)
W, H = 1290, 2796   # 아이폰 6.9형(6.7형 겸용)
def font(p, s): return ImageFont.truetype(p, s)
def center(d, y, text, f, fill):
    w = d.textlength(text, font=f)
    assert w <= W - 120, f"문구가 너무 길어요: {text} ({w:.0f}px)"
    d.text(((W - w) / 2, y), text, font=f, fill=fill)
SS = 3
def top_round_mask(size, r):
    m = Image.new("L", (size[0] * SS, size[1] * SS), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] * SS - 1, size[1] * SS - 1], r * SS, fill=255)   # 네 귀퉁이 모두 둥글게 (화면 전체가 보이게)
    return m.resize(size, Image.LANCZOS)
shots = [
    ("s1", "식자재 관리", "영수증 한 장이면 끝", "식자재 단가가 알아서 정리돼요"),
    ("s2", "메뉴 원가", "메뉴마다 원가율이 한눈에", "목표보다 높으면 색으로 알려드려요"),
    ("s3", "원가율 계산", "얼마 남는지 바로 확인", "판매가와 재료만 넣으면 돼요"),
    ("s4", "분석", "오른 식자재, 놓치지 마세요", "원가율이 나빠진 메뉴도 알려드려요"),
]
SW, SX, SY, R = 980, 155, 640, 68
for i, (name, tag, h1, h2) in enumerate(shots, 2):
    im = Image.new("RGB", (W, H), (255, 255, 255)); px = im.load()
    for y in range(H):   # 위는 흰색, 아래로 갈수록 옅은 파랑
        t = y / H; c = (round(255 - 21 * t), round(255 - 15 * t), 255)
        for x in range(W): px[x, y] = c
    d = ImageDraw.Draw(im)
    center(d, 190, tag, font(B, 52), BLUE)
    center(d, 284, h1, font(B, 96), INK)
    center(d, 430, h2, font(M, 54), MUTE)
    scr = Image.open(f"{raw}/{name}.png").convert("RGB")
    scr = scr.resize((SW, round(scr.height * SW / scr.width)), Image.LANCZOS)
    SH = scr.height
    assert SY + SH <= H - 90, f'화면이 아래로 넘쳐요: {SY + SH}'
    # 부드러운 그림자
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([SX, SY + 14, SX + SW, SY + SH + 14], R, fill=(40, 60, 140, 70))
    sh = sh.filter(ImageFilter.GaussianBlur(34))
    im.paste(sh, (0, 0), sh)
    # 테두리 + 화면
    im.paste(Image.new("RGB", (SW + 4, SH + 4), LINE), (SX - 2, SY - 2), top_round_mask((SW + 4, SH + 4), R + 2))
    im.paste(scr.crop((0, 0, SW, SH)), (SX, SY), top_round_mask((SW, SH), R))
    im.save(f"{out}/screenshot-{i}.png", optimize=True)
    print(f"screenshot-{i}", Image.open(f"{out}/screenshot-{i}.png").size)
