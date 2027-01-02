# 원가계산기 — 아이폰 앱

운영 사이트(https://www.kimsiljang.com/cal/?source=ios)를 앱 화면으로 여는 아이폰 앱이에요 (Capacitor).
웹을 배포하면 앱도 바로 바뀌어요. 앱을 다시 설치할 필요는 화면 밖(아이콘·이름·로그인 설정)이 바뀔 때만이에요.

- 앱 안에서는 **결제·업그레이드 화면이 숨겨져요** (안드로이드 앱과 같음).
- **로그인은 Google과 Apple**이에요 (Apple 버튼은 아이폰 앱에서만 보여요). Apple 로그인은 유료 Apple 개발자 계정과 Firebase 콘솔의 Apple 사용 설정이 필요해요.
- 구글 로그인 설명: 구글은 앱 안 웹 화면에서의 로그인을 막기 때문에, 아이폰 기본 구글 로그인 창을 띄워서 로그인해요. 같은 구글 계정이면 웹·안드로이드와 데이터가 그대로 이어져요.
- 앱 아이디(Bundle ID): `com.kimsiljang.cal`
- **아이폰 전용, 세로 화면**이에요. 아이패드에서는 아이폰 크기로 열려요. (버전 1.0 기준. 아이패드에서 큰 화면으로 쓰게 하는 설정은 꺼 둔 채로 준비돼 있어요 → 아래 "아이패드 지원 (버전 1.1 부터)")
- 인터넷이 끊기면 "인터넷 연결을 확인해 주세요" 화면과 **다시 시도** 버튼이 나와요 (`www/offline.html`).

## 맥북에서 따라 하기

### 1. 준비
- Xcode **27.0 이상** (App Store에서 설치, 처음 한 번 열어서 추가 구성요소 설치). 버전은 Xcode 메뉴 > About Xcode 에서 봐요.
  - 이 앱이 쓰는 Capacitor 9 가 Xcode 27.0 이상을 요구해요 ([Capacitor 문서](https://capacitorjs.com/docs/getting-started/environment-setup), 2026-12-28 확인).
  - Apple 은 Xcode 26 이상으로 만든 앱만 받아요 ([Apple 안내](https://developer.apple.com/news/upcoming-requirements/), 2026-12-28 확인). 이 기준은 해마다 올라가니 올리기 전에 다시 봐 주세요.
- Node.js 24 이상 (https://nodejs.org 에서 LTS)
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

이 스크립트는 **여러 번 실행해도 돼요.** 설정이 바뀌었으면(`git pull` 뒤) 다시 실행하면 같은 설정이 그대로 다시 들어가요.
스크립트가 넣는 것: 구글·카카오·Apple 로그인 설정, 앱 이름과 아이콘, 시작 화면, 아이폰 전용·세로 고정, 카메라·사진 안내 문구, 암호화 관련 답(`ITSAppUsesNonExemptEncryption = false`), 앱 언어 한국어(`CFBundleDevelopmentRegion = ko`, `CFBundleLocalizations = [ko]`).
앱 언어 설정은 2026-12-30 (수)에 넣었어요. 그 전에 올린 버전 1.0 · 빌드 1 에는 들어가 있지 않고, 이 스크립트를 다시 돌려 만든 빌드부터 들어가요.
아이패드 지원은 기본이 **꺼짐**이에요. `sh setup-mac.sh` 로 돌리면 늘 아이폰 전용으로 만들어지고, 맨 끝 줄에 `아이패드 지원: 꺼짐` 이 나와요. 켜는 법은 아래 "아이패드 지원 (버전 1.1 부터)" 에 있어요.
Xcode 에서 손으로 바꾼 값 중 위 항목은 스크립트를 다시 돌리면 스크립트 값으로 돌아가요. 서명 팀(Team), 버전·빌드 번호는 건드리지 않아요.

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

## 앱스토어에 올리기

스토어에 적을 문구와 심사 메모 초안은 `store/listing.md`, `store/review-notes.md` 에 있어요.

### 1. 최신 설정 받기
```sh
cd cost-calculator
git pull
cd ios-app
sh setup-mac.sh
```
Xcode 가 열려요.

### 2. 서명 팀 고르기
왼쪽 맨 위 **App** → TARGETS **App** → **Signing & Capabilities**
- **Automatically manage signing** 체크
- **Team**: Apple 개발자 프로그램에 가입한 팀 선택 (무료 개인 팀 "Personal Team" 으로는 올릴 수 없어요)
- **Bundle Identifier**: `com.kimsiljang.cal`
- 아래에 **Sign in with Apple** 이 보이는지 확인. 빨간 오류가 없어야 해요.

### 3. 버전과 빌드 번호
TARGETS **App** → **General** → **Identity**
- **Version**: 스토어에 보이는 버전. 처음은 `1.0` (App Store Connect 에 만든 버전과 같게 맞춰요)
- **Build**: 올릴 때마다 1씩 올리는 번호. 처음은 `1`. 같은 버전을 다시 올릴 때는 `2`, `3` … 으로 올려야 받아 줘요.
- 같은 화면 **Supported Destinations** 에 iPhone 만 있는지, **Deployment Info** 의 방향이 Portrait 만인지 확인해요 (스크립트가 넣어 줘요).

### 4. Archive 만들기
1. 위쪽 기기 목록에서 **Any iOS Device (arm64)** 선택 (시뮬레이터나 내 아이폰을 고르면 Archive 가 회색이에요)
2. 메뉴 **Product > Archive**
3. 끝나면 Organizer 창이 열려요 (안 열리면 **Window > Organizer**)

### 5. App Store Connect 로 올리기
1. 처음이면 먼저 https://appstoreconnect.apple.com → **앱** → **+** → **신규 앱**: 플랫폼 iOS, 이름 `원가계산기 - 김실장` (`원가계산기` 는 다른 앱이 이미 써서 받아 주지 않아요), 기본 언어 한국어, 번들 ID `com.kimsiljang.cal`, SKU `kimsiljang-cal` (SKU 는 나중에 못 바꿔요)
2. Organizer 에서 방금 만든 Archive 선택 → **Distribute App** → **App Store Connect** → **Upload** → 끝까지 진행
3. "Upload Successful" 이 나오면 끝. Apple 이 처리하는 데 시간이 조금 걸리고, 끝나면 메일이 와요.

### 6. TestFlight 로 확인
1. App Store Connect → 앱 → **TestFlight** 탭에 올린 빌드가 보여요
2. 아이폰에 **TestFlight** 앱 설치 → 내부 테스터로 나를 추가 → 설치
3. 꼭 볼 것: 앱을 켤 때 시작 화면(카메라 아이콘), 구글·카카오·Apple 로그인, **심사용 로그인**, 영수증 사진 찍기와 앨범에서 고르기, 사진을 고를 때 뜨는 아이폰 메뉴(사진 보관함·사진 찍기)가 한국어로 나오는지, 화면을 눕혀도 세로 그대로인지, 비행기 모드에서 켰을 때 "다시 시도" 화면, 설정의 회원탈퇴, 구매·요금 화면이 안 보이는지

### 7. 심사 제출
1. App Store Connect → 앱 → **배포** 탭 → 버전 `1.0`
2. `store/listing.md` 대로 문구·스크린샷·분류·연령 등급·개인정보 답을 채워요
3. **빌드** 에서 TestFlight 에 올라온 빌드 선택
4. **앱 심사 정보** 에 `store/review-notes.md` 의 메모를 붙여 넣고, 심사용 아이디·비밀번호는 **로그인 정보 칸에 직접** 적어요 (파일이나 git 에는 적지 않아요)
5. **심사에 추가** → **제출**

## 아이패드 지원 (버전 1.1 부터)

아이패드에서도 큰 화면으로 쓸 수 있게 만드는 설정이에요. **기본은 꺼짐**이고, 켜서 만들 때만 들어가요.

| | 꺼짐 (기본) | 켜짐 |
|---|---|---|
| 실행 | `sh setup-mac.sh` | `IPAD=1 sh setup-mac.sh` |
| 쓸 수 있는 기기 | 아이폰만 (아이패드에서는 아이폰 크기로 열림) | 아이폰 + 아이패드 |
| 아이폰 화면 방향 | 세로만 | 세로만 (그대로) |
| 아이패드 화면 방향 | 설정 없음 | 네 방향 모두 (세로, 거꾸로 세로, 가로 왼쪽·오른쪽) |
| 맨 끝에 나오는 줄 | `아이패드 지원: 꺼짐 …` | `아이패드 지원: 켜짐 …` |
| 쓰는 때 | 버전 1.0 (반려돼서 다시 올릴 때 포함) | 버전 1.1 부터 |

### 꼭 알아 둘 것
- **한 번 아이패드 지원으로 스토어에 내면 되돌릴 수 없어요.** Apple 은 먼저 낸 버전보다 쓸 수 있는 기기가 줄어든 업데이트를 받아 주지 않아요. 1.1 이 스토어에 나간 뒤에는 아이패드를 뺀 버전을 올릴 수 없고, 올리려 하면 업로드에서 막혀요.
  - 근거: [Apple Technical Q&A QA1623](https://developer.apple.com/library/archive/qa/qa1623/_index.html) (2026-12-30 수 확인. 2012년에 쓴 뒤로 고치지 않는 옛 문서예요. 지금 App Store Connect 안내 문서에서 같은 문장은 찾지 못했어요.)
- **1.0 을 다시 올릴 때는 꺼짐으로 만들어요.** 심사 중인 1.0 이 반려돼 고쳐 올릴 때 아이패드 지원이 섞이면 안 돼요. Archive 하기 전에 스크립트 맨 끝 줄이 `아이패드 지원: 꺼짐` 인지 봐 주세요.
- **1.1 이 스토어에 나간 뒤에는 늘 켜짐으로 만들어요.** 그때부터 `sh setup-mac.sh` (꺼짐)로 만든 빌드는 Apple 이 받아 주지 않아요.- 스크립트는 다시 돌릴 때마다 그때 고른 쪽으로 바꿔요. 켜짐으로 만든 뒤 `sh setup-mac.sh` 를 돌리면 다시 아이폰 전용이 돼요.
- 터미널에서 `export IPAD=1` 을 해 두면 그 창에서는 계속 켜짐이에요. 헷갈리지 않게 `IPAD=1 sh setup-mac.sh` 처럼 한 줄에 같이 적어 주세요.
- 켜짐이어도 앱 안에는 결제·요금·업그레이드 화면이 나오지 않아요 (아이폰과 같음).
- 앱 화면은 웹사이트라서, 아이패드에서 화면이 어떻게 보이는지는 웹 쪽이 정해요. 이 설정은 "아이패드에서 큰 화면으로 열고, 돌릴 수 있게" 하는 것까지예요.

### 1. 아이패드 지원을 켜서 만들기
```sh
cd cost-calculator
git pull
cd ios-app
IPAD=1 sh setup-mac.sh
```
맨 끝 줄에 `아이패드 지원: 켜짐 (아이폰 + 아이패드)` 가 나오면 된 거예요. Xcode 가 열려요.

Xcode 에서 확인: 왼쪽 맨 위 **App** → TARGETS **App** → **General**
- **Supported Destinations** 에 iPhone 과 iPad 가 둘 다 있어요.
- **Deployment Info** 의 iPhone Orientation 은 Portrait 만, iPad Orientation 은 네 개 모두 체크돼 있어요.
- **Requires full screen** 은 체크돼 있지 않아요 (체크하면 아이패드에서 창을 줄일 수 없어요).

### 2. 아이패드에 직접 설치해 보기
1. 아이패드에서 **설정 > 개인정보 보호 및 보안 > 개발자 모드** 를 켜요 (재시동). 이 메뉴가 안 보이면 3번까지 한 번 한 뒤에 다시 보면 나와요.
2. 아이패드를 케이블로 맥북에 연결해요. 아이패드에 "이 컴퓨터를 신뢰하겠습니까?" 가 뜨면 **신뢰** 를 눌러요.
3. Xcode 위쪽 기기 목록에서 내 아이패드를 골라요. 처음 연결하면 Xcode 가 준비하는 데 몇 분 걸려요.
4. ▶ 버튼을 눌러요. 아이패드에 앱이 설치되고 켜져요.
5. "신뢰하지 않는 개발자" 라고 나오면 아이패드 **설정 > 일반 > VPN 및 기기 관리** 에서 내 개발자 앱을 "신뢰" 해요.
6. 아이폰도 같은 방법으로 다시 설치해서, 아이폰에서는 전과 똑같은지 봐요.

### 3. 아이패드에서 확인할 것
- [ ] **위쪽 시계 줄**: 맨 위 시계·배터리 줄과 앱 화면 위쪽(제목, 톱니바퀴 버튼)이 겹치지 않아요. 세로·가로 둘 다 봐요.
- [ ] **아래쪽**: 아래 탭(식자재 관리·메뉴 원가·분석·커뮤니티)이 홈 막대에 가리지 않아요.
- [ ] **회전**: 세로 → 가로 → 거꾸로 세로로 돌려도 화면이 깨지지 않고, 넣던 글자와 열어 둔 창이 그대로예요.
- [ ] **창 줄이기**: 다른 앱과 나란히 띄우거나(Split View) 창 크기를 줄였다 늘려도 화면이 맞게 다시 그려져요. 아주 좁게 줄였을 때도 쓸 수 있어요.
- [ ] **사진 찍기·앨범**: 식자재 관리 → 영수증 사진 등록에서 사진 찍기와 앨범에서 고르기가 둘 다 돼요. iOS 17 이상은 사진이 바로 펼쳐지고(고른 순서 번호, 아래 '사진 N장 추가', 오른쪽 위 카메라) 그 아래 버전은 예전 창이 떠요(`kakao-plugin` 의 `KimsiljangPhotosPlugin.swift`). 고르는 메뉴가 한국어로, 화면 안에 제대로 떠요. 가로로 돌린 채로도 해 봐요.
- [ ] **로그인 세 가지와 심사용 로그인**: 구글, 카카오, Apple 로그인이 되고 끝나면 앱으로 돌아와요. 로그인 화면 맨 아래 **심사용 로그인** 도 돼요. (카카오톡 앱이 없는 아이패드에서는 카카오가 브라우저 창으로 로그인돼요.)
- [ ] **키보드**: 글자 칸을 누르면 키보드가 칸을 가리지 않아요. 키보드를 내리면 화면이 제자리로 돌아와요. 가로 화면에서도 봐요. 블루투스 키보드가 있으면 그것도 봐요.
- [ ] **요금 화면이 안 보이는지**: 설정과 한도에 닿았을 때의 안내를 포함해 어디에도 구매·요금·업그레이드 화면이나 버튼이 없어요.
- [ ] 시작 화면(카메라 아이콘)이 세로·가로에서 찌그러지지 않아요.
- [ ] 비행기 모드에서 켜면 "다시 시도" 화면이 나와요.
- [ ] **아이폰은 그대로**: 아이폰에서는 눕혀도 세로 그대로이고, 다른 것도 전과 같아요.

### 4. 버전 1.1 로 올리는 순서
1. **1.0 이 심사를 통과해 스토어에 나간 것을 먼저 확인해요.** 그 전에는 1.1 을 만들지 않아요.
2. 웹 쪽 아이패드 화면이 배포돼 있는지 확인해요 (앱 화면은 웹사이트예요).
3. 위 1번대로 `IPAD=1 sh setup-mac.sh` 를 돌리고 맨 끝 줄이 `아이패드 지원: 켜짐` 인지 봐요.
4. Xcode → TARGETS **App** → **General** → **Identity** 에서 **Version** 을 `1.1` 로, **Build** 를 지금까지 올린 것보다 큰 숫자로 직접 넣어요 (스크립트는 버전·빌드 번호를 건드리지 않아요).
5. 위 2~3번대로 아이패드와 아이폰에서 확인해요.
6. "앱스토어에 올리기" 4~5단계대로 Archive 를 만들어 올려요.
7. TestFlight 로 아이패드와 아이폰에 설치해 한 번 더 확인해요.
8. App Store Connect → 앱 → **배포** 탭 → 왼쪽 위 **+** 로 버전 `1.1` 을 만들어요.
9. `store/listing.md` 의 "1.1 (아이패드 지원) 때 바꿀 것" 대로 아이패드 스크린샷과 새 기능 문구를 넣고, `store/review-notes.md` 의 같은 절대로 심사 메모를 바꿔요.
10. 빌드를 고르고 **심사에 추가** → **제출**.

아이패드 스크린샷 원본은 윈도우 PC 에서 `node store/tools/capture-store.mjs --device ipad` 로 찍을 수 있어요 (가로 2732×2048, `store/tools/raw/ipad/` 에 저장).

## 알아둘 점
- 무료 Apple 계정으로 설치하면 **7일마다** 맥북에 연결해 ▶를 다시 눌러야 해요. Apple 개발자 프로그램(연 129,000원)에 가입돼 있으면 1년 유지돼요.
- 앱스토어에 올릴 때는 구글 로그인만 있으면 Apple 심사에서 **Apple로 로그인**을 함께 넣으라고 할 수 있어요. 내 폰에 설치하는 데는 상관없어요.
- 웹 코드에서 아이폰 앱 구분: `cost-calculator/index.html`의 `IS_IOS_APP`, 결제 숨김은 `IS_STORE_APP`.
