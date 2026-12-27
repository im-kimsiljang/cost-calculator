#!/bin/sh
# 메뉴 원가 계산기 아이폰 앱 — 맥북에서 처음 한 번 실행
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

# 카카오 로그인이 끝나고 앱으로 돌아오는 주소(com.kimsiljang.cal://kakao) 등록
if ! /usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" | grep -q "com.kimsiljang.cal$"; then
  N=$(/usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" | grep -c "CFBundleURLSchemes")
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N dict" "$PLIST"
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N:CFBundleURLSchemes array" "$PLIST"
  /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N:CFBundleURLSchemes:0 string com.kimsiljang.cal" "$PLIST"
fi
echo "카카오 로그인 돌아오기 주소: 넣었어요"

# 카카오톡 앱 로그인(카카오 SDK): 카카오톡에서 돌아오는 주소 kakao{네이티브 앱 키} + 카카오톡 열기 허용
KAKAO_KEY=$(python3 -c "import json;print(json.load(open('capacitor.config.json'))['plugins']['KimsiljangKakao']['nativeAppKey'])")
if [ -n "$KAKAO_KEY" ]; then
  if ! /usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" | grep -q "kakao$KAKAO_KEY$"; then
    N=$(/usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes" "$PLIST" | grep -c "CFBundleURLSchemes")
    /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N dict" "$PLIST"
    /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N:CFBundleURLSchemes array" "$PLIST"
    /usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:$N:CFBundleURLSchemes:0 string kakao$KAKAO_KEY" "$PLIST"
  fi
  /usr/libexec/PlistBuddy -c "Delete :LSApplicationQueriesSchemes" "$PLIST" >/dev/null 2>&1 || true
  /usr/libexec/PlistBuddy -c "Add :LSApplicationQueriesSchemes array" "$PLIST"
  i=0
  for sch in kakaokompassauth kakaolink kakaotalk "kakao$KAKAO_KEY"; do
    /usr/libexec/PlistBuddy -c "Add :LSApplicationQueriesSchemes:$i string $sch" "$PLIST"; i=$((i+1))
  done
  echo "카카오톡 로그인 설정: 넣었어요"
else
  echo "카카오 네이티브 앱 키가 아직 없어요 (capacitor.config.json). 카카오는 기본 브라우저 창으로 로그인해요."
fi

# 카메라·사진 사용 안내 문구 (없으면 아이폰이 사진 찍기·고르기를 막는다)
set_usage() {
  if /usr/libexec/PlistBuddy -c "Print :$1" "$PLIST" >/dev/null 2>&1; then
    /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST"
  else
    /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST"
  fi
}
set_usage NSCameraUsageDescription "영수증과 메뉴판을 찍어 식자재와 메뉴를 등록할 때 카메라를 사용해요."
set_usage NSPhotoLibraryUsageDescription "앨범에 있는 영수증·메뉴판·음식 사진을 골라 등록할 때 사진을 사용해요."
set_usage NSPhotoLibraryAddUsageDescription "찍은 사진을 앨범에 저장할 때 사용해요."
echo "카메라·사진 사용 안내: 넣었어요"

# 홈 화면 아이콘 아래에 나오는 앱 이름 (이미 만든 ios 폴더에도 반영되게 매번 넣는다)
set_usage CFBundleDisplayName "원가 계산기"
echo "앱 이름: 원가 계산기"

# 앱 아이콘 (주판). 기본 Capacitor 아이콘 자리에 덮어쓴다
for f in ios/App/App/Assets.xcassets/AppIcon.appiconset/*.png; do
  [ -f "$f" ] && cp assets/AppIcon-1024.png "$f"
done

npx cap sync ios
echo ""
echo "준비 끝! Xcode가 열리면 README.md 4단계부터 따라 해 주세요."
npx cap open ios
