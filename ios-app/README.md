# 식당 원가 계산기 — 아이폰 앱

운영 사이트(https://www.kimsiljang.com/cal/?source=ios)를 앱 화면으로 여는 아이폰 앱이에요 (Capacitor).
웹을 배포하면 앱도 바로 바뀌어요. 앱을 다시 설치할 필요는 화면 밖(아이콘·이름·로그인 설정)이 바뀔 때만이에요.

- 앱 안에서는 **결제·업그레이드 화면이 숨겨져요** (안드로이드 앱과 같음).
- **로그인은 Google과 Apple**이에요 (Apple 버튼은 아이폰 앱에서만 보여요). Apple 로그인은 유료 Apple 개발자 계정과 Firebase 콘솔의 Apple 사용 설정이 필요해요.
- 구글 로그인 설명: 구글은 앱 안 웹 화면에서의 로그인을 막기 때문에, 아이폰 기본 구글 로그인 창을 띄워서 로그인해요. 같은 구글 계정이면 웹·안드로이드와 데이터가 그대로 이어져요.
- 앱 아이디(Bundle ID): `com.kimsiljang.cal`

## 맥북에서 따라 하기

### 1. 준비
- Xcode (App Store에서 설치, 처음 한 번 열어서 추가 구성요소 설치)
- Node.js (https://nodejs.org 에서 LTS)
- 이 저장소를 맥북에 받기: `git clone https://github.com/im-kimsiljang/cost-calculator.git`

### 2. Firebase에 아이폰 앱 등록 (처음 한 번)
1. https://console.firebase.google.com → 프로젝트 `kimsiljang-1e06d` → 프로젝트 설정(톱니바퀴) → **앱 추가** → **iOS**
2. Apple 번들 ID에 `com.kimsiljang.cal` 입력 → 앱 등록
3. **GoogleService-Info.plist 다운로드** → 이 `ios-app` 폴더에 넣기 (git에는 안 올라가요)
4. 나머지 단계(SDK 추가 등)는 건너뛰기 — 스크립트가 해요

### 3. 스크립트 실행
```sh
cd cost-calculator/ios-app
sh setup-mac.sh
```
끝나면 Xcode가 열려요.

### 4. Xcode에서
1. 왼쪽 파일 목록의 **App > App** 폴더에 `GoogleService-Info.plist`가 보이는지 확인 (스크립트가 넣어 줘요).
   안 보이면 Finder에서 `ios-app/ios/App/App/GoogleService-Info.plist`를 그 폴더로 끌어다 놓고, "Add to targets: App" 체크.
   이게 빠지면 구글 로그인이 "Google sign-in provider is not enabled" 로 실패해요.
2. 왼쪽 맨 위 **App** 클릭 → TARGETS **App** → **Signing & Capabilities**
   - Team: 사장님 Apple 계정 선택 (없으면 "Add an Account…")
   - Bundle Identifier: `com.kimsiljang.cal`
3. 아이폰을 케이블로 맥북에 연결 → 위쪽 기기 목록에서 내 아이폰 선택 → ▶ 버튼

### 5. 아이폰에서 (처음 한 번)
- **설정 > 개인정보 보호 및 보안 > 개발자 모드** 켜기 (재시동)
- **설정 > 일반 > VPN 및 기기 관리**에서 내 개발자 앱 "신뢰"

## 알아둘 점
- 무료 Apple 계정으로 설치하면 **7일마다** 맥북에 연결해 ▶를 다시 눌러야 해요. Apple 개발자 프로그램(연 129,000원)에 가입돼 있으면 1년 유지돼요.
- 앱스토어에 올릴 때는 구글 로그인만 있으면 Apple 심사에서 **Apple로 로그인**을 함께 넣으라고 할 수 있어요. 내 폰에 설치하는 데는 상관없어요.
- 웹 코드에서 아이폰 앱 구분: `cost-calculator/index.html`의 `IS_IOS_APP`, 결제 숨김은 `IS_STORE_APP`.
