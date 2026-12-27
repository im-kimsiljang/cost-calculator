#!/bin/sh
# 식당 원가 계산기 아이폰 앱 — 맥북에서 처음 한 번 실행
# 준비물: Xcode, Node.js, 이 폴더에 GoogleService-Info.plist (Firebase 콘솔에서 받기, README 2단계)
set -e
cd "$(dirname "$0")"

if [ ! -f GoogleService-Info.plist ]; then
  echo "GoogleService-Info.plist 가 없어요. README.md 2단계대로 Firebase 콘솔에서 받아 이 폴더(ios-app)에 넣어 주세요."
  exit 1
fi

npm install
[ -d ios ] || npx cap add ios

# Firebase 설정 파일을 앱 폴더로
cp GoogleService-Info.plist ios/App/App/GoogleService-Info.plist
python3 add-firebase-plist.py
python3 add-apple-signin.py

# 구글 로그인이 끝나고 앱으로 돌아오는 주소(URL Scheme) 등록
PLIST=ios/App/App/Info.plist
REVERSED=$(/usr/libexec/PlistBuddy -c "Print :REVERSED_CLIENT_ID" GoogleService-Info.plist)
if ! /usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" >/dev/null 2>&1; then
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$PLIST"
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$PLIST"
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PLIST"
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string $REVERSED" "$PLIST"
fi

# 앱 아이콘 (주판). 기본 Capacitor 아이콘 자리에 덮어쓴다
for f in ios/App/App/Assets.xcassets/AppIcon.appiconset/*.png; do
  [ -f "$f" ] && cp assets/AppIcon-1024.png "$f"
done

npx cap sync ios
echo ""
echo "준비 끝! Xcode가 열리면 README.md 4단계부터 따라 해 주세요."
npx cap open ios
