#!/bin/sh
# 원가계산기 아이폰 앱 — 맥북에서 실행. Xcode 프로젝트(ios 폴더)를 만들고 앱 설정을 넣는다.
# 여러 번 실행해도 된다: git pull 로 새 설정을 받은 뒤 다시 돌리면 같은 설정이 그대로 다시 들어간다.
# 준비물: Xcode, Node.js, 이 폴더에 GoogleService-Info.plist (Firebase 콘솔에서 받기, README 2단계)
#
# 아이패드 지원 (기본: 꺼짐 = 아이폰 전용, 버전 1.0 과 같은 설정)
#   sh setup-mac.sh          → 아이폰 전용
#   IPAD=1 sh setup-mac.sh   → 아이폰 + 아이패드 (버전 1.1 부터. README 의 '아이패드 지원' 을 먼저 읽기)
# 맨 끝에 어느 쪽으로 만들었는지 한 줄로 알려 준다. 다시 돌리면 그때 고른 쪽으로 바뀐다.
set -e
cd "$(dirname "$0")"

case "${IPAD:-}" in
  ""|0|1) ;;
  *) echo "IPAD 값을 알 수 없어요: \"$IPAD\". 아이패드 지원을 켜려면 IPAD=1 sh setup-mac.sh, 끄려면 sh setup-mac.sh 로 실행해 주세요."; exit 1 ;;
esac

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

# Info.plist 의 글자 값을 넣거나 바꾼다
set_usage() {
  if /usr/libexec/PlistBuddy -c "Print :$1" "$PLIST" >/dev/null 2>&1; then
    /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST"
  else
    /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST"
  fi
}

# 앱스토어용 설정: 아이폰 전용(IPAD=1 이면 아이폰 + 아이패드), 세로 고정, 암호화 답, 카메라·사진 안내 문구, 앱 언어 한국어 (configure-ios.py 위쪽 설명 참고)
# IPAD 값은 환경 변수로 그대로 넘어간다
IPAD="${IPAD:-}" python3 configure-ios.py

# 홈 화면 아이콘 아래에 나오는 앱 이름 (이미 만든 ios 폴더에도 반영되게 매번 넣는다)
set_usage CFBundleDisplayName "김실장 원가계산기"
echo "앱 이름: 김실장 원가계산기"

# 앱 아이콘 (하늘색 바탕에 카메라). 기본 Capacitor 아이콘 자리에 덮어쓴다
for f in ios/App/App/Assets.xcassets/AppIcon.appiconset/*.png; do
  [ -f "$f" ] && cp assets/AppIcon-1024.png "$f"
done

# 시작 화면(앱을 켤 때 잠깐 보이는 화면): 흰 바탕 가운데에 앱 아이콘. 기본 Capacitor 그림 자리에 덮어쓴다
for f in ios/App/App/Assets.xcassets/Splash.imageset/*.png; do
  [ -f "$f" ] && cp assets/Splash-2732.png "$f"
done
echo "앱 아이콘·시작 화면: 넣었어요"

npx cap sync ios
echo ""
echo "준비 끝! Xcode가 열리면 README.md 4단계부터 따라 해 주세요. (앱스토어에 올릴 때는 README 의 '앱스토어에 올리기')"
if [ "${IPAD:-}" = "1" ]; then
  echo "아이패드 지원: 켜짐 (아이폰 + 아이패드). 버전 1.1 부터 쓰는 설정이에요. 1.0 을 다시 올릴 때는 'sh setup-mac.sh' 로 다시 돌려 주세요."
else
  echo "아이패드 지원: 꺼짐 (아이폰 전용 · 세로만). 버전 1.0 과 같은 설정이에요. 켜려면 'IPAD=1 sh setup-mac.sh'"
fi
npx cap open ios
