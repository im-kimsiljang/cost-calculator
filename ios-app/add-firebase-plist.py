#!/usr/bin/env python3
"""GoogleService-Info.plist 를 Xcode 프로젝트(App 타깃 Resources)에 등록한다.
파일을 폴더에 복사만 하면 앱에 안 담겨서 구글 로그인이 'provider is not enabled' 로 실패한다.
Capacitor iOS 템플릿의 고정 ID(config.xml 항목)를 기준으로 끼워 넣는다. 여러 번 실행해도 안전."""
import sys

PBX = 'ios/App/App.xcodeproj/project.pbxproj'
FILE_ID = 'A1B2C3D4E5F6071829304A01'
BUILD_ID = 'A1B2C3D4E5F6071829304A02'

s = open(PBX, encoding='utf-8').read()
if 'GoogleService-Info.plist in Resources' in s:
    print('GoogleService-Info.plist: 이미 Xcode 프로젝트에 들어가 있어요')
    sys.exit(0)

def insert_after(anchor, text):
    global s
    i = s.find(anchor)
    if i < 0:
        sys.exit('Xcode 프로젝트 모양이 예상과 달라요 (못 찾음: %s). Xcode에서 직접 끌어다 넣어 주세요.' % anchor.strip())
    j = s.find('\n', i) + 1
    s = s[:j] + text + s[j:]

insert_after('/* config.xml in Resources */ = {isa = PBXBuildFile;',
    '\t\t%s /* GoogleService-Info.plist in Resources */ = {isa = PBXBuildFile; fileRef = %s /* GoogleService-Info.plist */; };\n' % (BUILD_ID, FILE_ID))
insert_after('/* config.xml */ = {isa = PBXFileReference;',
    '\t\t%s /* GoogleService-Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = "GoogleService-Info.plist"; sourceTree = "<group>"; };\n' % FILE_ID)
insert_after('\t\t\t\t2FAD9762203C412B000D30F8 /* config.xml */,',
    '\t\t\t\t%s /* GoogleService-Info.plist */,\n' % FILE_ID)
insert_after('\t\t\t\t2FAD9763203C412B000D30F8 /* config.xml in Resources */,',
    '\t\t\t\t%s /* GoogleService-Info.plist in Resources */,\n' % BUILD_ID)

open(PBX, 'w', encoding='utf-8').write(s)
print('GoogleService-Info.plist: Xcode 프로젝트에 넣었어요')
