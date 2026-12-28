#!/usr/bin/env python3
"""앱스토어에 올리기 전 앱 설정을 Xcode 프로젝트에 넣는다. setup-mac.sh 가 부른다. 여러 번 실행해도 결과가 같다.

Info.plist
  - 화면 방향: 아이폰 세로만
  - ITSAppUsesNonExemptEncryption = false (HTTPS 말고 따로 쓰는 암호화가 없다 → 올릴 때마다 묻는 수출 규정 질문을 건너뛴다)
  - 카메라·사진 고르기 안내 문구 (한국어). 쓰지 않는 '사진 저장' 권한 문구는 지운다
project.pbxproj
  - TARGETED_DEVICE_FAMILY = 1 (아이폰 전용)

경로를 바꿔 시험할 때: python3 configure-ios.py <ios/App 폴더>
"""
import os
import plistlib
import re
import sys

APP_DIR = sys.argv[1] if len(sys.argv) > 1 else 'ios/App'
PLIST = os.path.join(APP_DIR, 'App', 'Info.plist')
PBX = os.path.join(APP_DIR, 'App.xcodeproj', 'project.pbxproj')

USAGE = {
    'NSCameraUsageDescription': '영수증과 메뉴판을 찍어 식자재 단가와 메뉴를 등록할 때 카메라를 사용해요.',
    'NSPhotoLibraryUsageDescription': '앨범에 있는 영수증·메뉴판·음식 사진을 골라 식자재와 메뉴에 등록할 때 사진을 사용해요.',
}
REMOVE = [
    'NSPhotoLibraryAddUsageDescription',       # 앱이 앨범에 사진을 저장하지 않는다
    'UISupportedInterfaceOrientations~ipad',   # 아이폰 전용
]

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

after = plistlib.dumps(info, sort_keys=False)
if after != before:
    with open(PLIST, 'wb') as f:
        f.write(after)
    print('Info.plist: 세로 고정·암호화 답·카메라/사진 안내를 넣었어요')
else:
    print('Info.plist: 이미 맞게 들어가 있어요')

# ── project.pbxproj ──
with open(PBX, encoding='utf-8') as f:
    s = f.read()
found = re.findall(r'TARGETED_DEVICE_FAMILY = [^;]*;', s)
if not found:
    sys.exit('Xcode 프로젝트에서 TARGETED_DEVICE_FAMILY 를 못 찾았어요. '
             'Xcode > TARGETS App > General > Supported Destinations 에서 iPad 를 직접 빼 주세요.')
t = re.sub(r'TARGETED_DEVICE_FAMILY = [^;]*;', 'TARGETED_DEVICE_FAMILY = 1;', s)
if t != s:
    with open(PBX, 'w', encoding='utf-8', newline='') as f:
        f.write(t)
    print('아이폰 전용: 넣었어요 (빌드 설정 %d곳)' % len(found))
else:
    print('아이폰 전용: 이미 맞게 들어가 있어요')
