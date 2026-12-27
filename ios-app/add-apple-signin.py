#!/usr/bin/env python3
"""Xcode 프로젝트에 'Sign in with Apple' 기능을 켠다 (Xcode의 + Capability 와 같은 일).
App/App.entitlements 를 만들고, App 타깃 빌드 설정에 CODE_SIGN_ENTITLEMENTS 를 넣는다. 여러 번 실행해도 안전."""
import os, sys

ENT = 'ios/App/App/App.entitlements'
PBX = 'ios/App/App.xcodeproj/project.pbxproj'

if not os.path.exists(ENT):
    open(ENT, 'w', encoding='utf-8').write('''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.applesignin</key>
	<array>
		<string>Default</string>
	</array>
</dict>
</plist>
''')

s = open(PBX, encoding='utf-8').read()
if 'CODE_SIGN_ENTITLEMENTS' in s:
    print('Sign in with Apple: 이미 켜져 있어요')
    sys.exit(0)
anchor = 'INFOPLIST_FILE = App/Info.plist;'
n = s.count(anchor)
if n == 0:
    sys.exit('Xcode 프로젝트 모양이 예상과 달라요. Xcode > Signing & Capabilities > + Capability 에서 Sign in with Apple 을 직접 추가해 주세요.')
s = s.replace(anchor, 'CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n\t\t\t\t' + anchor)
open(PBX, 'w', encoding='utf-8').write(s)
print('Sign in with Apple: 켰어요 (빌드 설정 %d곳)' % n)
