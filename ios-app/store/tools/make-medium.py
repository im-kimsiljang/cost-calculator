# 앱스토어 필수 크기(다이내믹 아일랜드가 있는 아이폰 · 중간 화면, 1179×2556) 스크린샷을 만든다.
# ../screenshots/screenshot-N.png (1290×2796, 큰 화면용)을 크기만 줄여 ../screenshots/1179x2556/ 에 저장한다.
# 두 크기는 가로세로 비율이 거의 같아서(차이 0.02%) 자르거나 다시 그리지 않아도 된다.
# 큰 화면용을 다시 만들었으면(compose-cover.py, compose-light.py) 이 스크립트도 다시 돌린다.
import glob, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(os.path.dirname(HERE), "screenshots")
out = os.path.join(src, "1179x2556")
W, H = 1179, 2556
os.makedirs(out, exist_ok=True)
for f in sorted(glob.glob(os.path.join(src, "screenshot-*.png"))):
    im = Image.open(f).convert("RGB")  # 투명 배경이 있으면 애플이 받지 않는다
    assert im.size == (1290, 2796), (f, im.size)
    p = os.path.join(out, os.path.basename(f))
    im.resize((W, H), Image.LANCZOS).save(p, optimize=True)
    print(os.path.basename(p), Image.open(p).size, Image.open(p).mode, os.path.getsize(p))
