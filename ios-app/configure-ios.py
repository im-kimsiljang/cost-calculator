#!/usr/bin/env python3
"""앱스토어에 올리기 전 앱 설정을 Xcode 프로젝트에 넣는다. setup-mac.sh 가 부른다. 여러 번 실행해도 결과가 같다.

아이패드 지원 스위치 (기본: 꺼짐)
  - 꺼짐: 아이폰 전용. 지금 스토어에 낸 1.0 과 같은 설정이다. 1.0 을 다시 올릴 때는 반드시 꺼짐으로 만든다
  - 켜짐: 아이폰 + 아이패드 (1.1 부터). 환경 변수 IPAD=1 로 켠다 →  IPAD=1 sh setup-mac.sh
  - 스크립트 끝에 "아이패드 지원: 켜짐/꺼짐" 을 한 줄로 알려 준다
  - 한 번 아이패드 지원으로 스토어에 내면 다음 버전에서 아이패드를 뺄 수 없다 (README '아이패드 지원' 참고)

Info.plist
  - 화면 방향: 아이폰 세로만. 아이패드는 꺼짐이면 설정을 지우고, 켜짐이면 네 방향 모두 (UIRequiresFullScreen 은 넣지 않는다)
  - ITSAppUsesNonExemptEncryption = false (HTTPS 말고 따로 쓰는 암호화가 없다 → 올릴 때마다 묻는 수출 규정 질문을 건너뛴다)
  - 카메라·사진 고르기 안내 문구 (한국어). 쓰지 않는 '사진 저장' 권한 문구는 지운다
  - 앱 언어: 한국어 (CFBundleDevelopmentRegion = ko, CFBundleLocalizations = [ko]).
    Capacitor 기본값은 영어(en)라서, 아이폰이 한국어여도 아이폰이 대신 띄워 주는 화면(사진 고르기 등)이 영어로 나온다
project.pbxproj
  - TARGETED_DEVICE_FAMILY = 1 (아이폰 전용) / 켜짐이면 "1,2" (아이폰 + 아이패드)

경로를 바꿔 시험할 때: python3 configure-ios.py <ios/App 폴더>   (켜짐: IPAD=1 python3 configure-ios.py <ios/App 폴더>)
"""
import os
import plistlib
import re
import sys

APP_DIR = sys.argv[1] if len(sys.argv) > 1 else 'ios/App'
PLIST = os.path.join(APP_DIR, 'App', 'Info.plist')
PBX = os.path.join(APP_DIR, 'App.xcodeproj', 'project.pbxproj')

# 아이패드 지원 스위치. IPAD=1 일 때만 켜진다. 비어 있거나 0 이면 꺼짐, 그 밖의 값은 헷갈리지 않게 멈춘다
_ipad = os.environ.get('IPAD', '').strip()
if _ipad not in ('', '0', '1'):
    sys.exit('IPAD 값을 알 수 없어요: "%s". 아이패드 지원을 켜려면 IPAD=1, 끄려면 IPAD 를 빼고 실행해 주세요.' % _ipad)
IPAD = _ipad == '1'
IPAD_KEY = 'UISupportedInterfaceOrientations~ipad'
IPAD_ORIENTATIONS = [
    'UIInterfaceOrientationPortrait',
    'UIInterfaceOrientationPortraitUpsideDown',
    'UIInterfaceOrientationLandscapeLeft',
    'UIInterfaceOrientationLandscapeRight',
]

USAGE = {
    'NSCameraUsageDescription': '영수증과 메뉴판을 찍어 식자재 단가와 메뉴를 등록할 때 카메라를 사용해요.',
    'NSPhotoLibraryUsageDescription': '앨범에 있는 영수증·메뉴판·음식 사진을 골라 식자재와 메뉴에 등록할 때 사진을 사용해요.',
}
REMOVE = [
    'NSPhotoLibraryAddUsageDescription',       # 앱이 앨범에 사진을 저장하지 않는다
]
if not IPAD:
    REMOVE.append(IPAD_KEY)                    # 아이폰 전용

# ── Info.plist ──
with open(PLIST, 'rb') as f:
    info = plistlib.load(f)
before = plistlib.dumps(info, sort_keys=False)

info['UISupportedInterfaceOrientations'] = ['UIInterfaceOrientationPortrait']
info['ITSAppUsesNonExemptEncryption'] = False
for k, v in USAGE.items():
    info[k] = v
for k in REMOVE:
    info.pop(k, None)
if IPAD:
    info[IPAD_KEY] = list(IPAD_ORIENTATIONS)   # 아이패드는 네 방향 모두 (아이폰은 위에서 세로만)
# 앱 언어를 한국어로 알린다. 화면 글자가 모두 한국어라 한국어 하나만 적는다
# (지원 언어 목록 + 맞는 언어가 없을 때 쓰는 기본 언어. 둘 다 ko 라 어느 아이폰에서든 한국어로 잡힌다)
info['CFBundleDevelopmentRegion'] = 'ko'
info['CFBundleLocalizations'] = ['ko']

after = plistlib.dumps(info, sort_keys=False)
if after != before:
    with open(PLIST, 'wb') as f:
        f.write(after)
    if IPAD:
        print('Info.plist: 아이폰 세로 고정·아이패드 네 방향·암호화 답·카메라/사진 안내·한국어 표시를 넣었어요')
    else:
        print('Info.plist: 세로 고정·암호화 답·카메라/사진 안내·한국어 표시를 넣었어요')
else:
    print('Info.plist: 이미 맞게 들어가 있어요')
if IPAD and info.get('UIRequiresFullScreen'):
    print('확인 필요: Info.plist 에 UIRequiresFullScreen 이 켜져 있어요. 아이패드에서 창 줄이기가 안 돼요. '
          'Xcode > TARGETS App > General > Deployment Info 의 "Requires full screen" 을 꺼 주세요.')

# ── project.pbxproj ──
with open(PBX, encoding='utf-8') as f:
    s = f.read()
found = re.findall(r'TARGETED_DEVICE_FAMILY = [^;]*;', s)
if not found:
    sys.exit('Xcode 프로젝트에서 TARGETED_DEVICE_FAMILY 를 못 찾았어요. '
             'Xcode > TARGETS App > General > Supported Destinations 에서 iPad 를 직접 %s 주세요.'
             % ('넣어' if IPAD else '빼'))
FAMILY = 'TARGETED_DEVICE_FAMILY = "1,2";' if IPAD else 'TARGETED_DEVICE_FAMILY = 1;'
t = re.sub(r'TARGETED_DEVICE_FAMILY = [^;]*;', FAMILY, s)
if t != s:
    with open(PBX, 'w', encoding='utf-8', newline='') as f:
        f.write(t)
    print('%s: 넣었어요 (빌드 설정 %d곳)' % ('아이폰 + 아이패드' if IPAD else '아이폰 전용', len(found)))
else:
    print('%s: 이미 맞게 들어가 있어요' % ('아이폰 + 아이패드' if IPAD else '아이폰 전용'))

# 지금 어느 모드로 만들었는지 (setup-mac.sh 도 맨 끝에 한 번 더 알려 준다)
if IPAD:
    print('아이패드 지원: 켜짐 (아이폰 + 아이패드 · 아이폰은 세로만, 아이패드는 네 방향). 버전 1.1 부터 쓰는 설정이에요')
else:
    print('아이패드 지원: 꺼짐 (아이폰 전용 · 세로만). 버전 1.0 과 같은 설정이에요')
