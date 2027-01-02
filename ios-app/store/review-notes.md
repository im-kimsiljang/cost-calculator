# 앱 심사 메모 (초안)

App Store Connect → 버전 `1.0` → **앱 심사 정보** 에 넣을 내용이에요.
심사용 아이디와 비밀번호는 **이 파일에 적지 않아요.** App Store Connect 의 칸에 직접 넣어요.

## 1. 로그인 정보 칸

| 칸 | 넣을 값 |
|---|---|
| 로그인 필요 | 체크 |
| 사용자 이름 | (App Store Connect 에 직접 입력) |
| 암호 | (App Store Connect 에 직접 입력) |

## 2. 연락처 정보 칸

| 칸 | 넣을 값 |
|---|---|
| 이름 | (App Store Connect 에 직접 입력) |
| 전화번호 | (App Store Connect 에 직접 입력, `+82` 로 시작하는 국제 형식) |
| 이메일 | (App Store Connect 에 직접 입력) |

## 3. 메모 칸에 붙여 넣을 글 (영어)

심사 담당자가 바로 읽을 수 있게 영어로 적었어요. 4000 bytes 제한 안이에요 (2026-12-29 에 세어 보니 3892 bytes). 아래 한국어 풀이와 같은 내용이에요.

```
Thank you for reviewing our app.

WHAT THE APP DOES
"원가계산기" (Menu Cost Calculator) helps restaurant, cafe and bakery owners in Korea see the ingredient cost and cost ratio of each menu item. The app UI is in Korean.

HOW TO SIGN IN (REVIEW ACCOUNT)
1. Open the app. On first launch three intro slides appear; tap "건너뛰기" (Skip). The sign-in screen follows. The main screens open only after sign-in.
2. At the bottom of the sign-in screen tap "심사용 로그인" (Review sign-in). User name and password fields appear.
3. Enter the user name and password from the "Sign-In Information" section of this submission, then tap "로그인".
No Apple, Google or Kakao account is needed for review. Regular users sign in with Sign in with Apple, Google or Kakao.

SAMPLE DATA
The review account already contains a sample shop, "김실장 베이커리" (Kim Siljang Bakery), with ingredients and menu items.

MAIN SCREENS (bottom tabs)
- 식자재 관리 (Ingredients): ingredient list with unit prices
- 메뉴 원가 (Menu cost): cost, cost ratio and margin per menu item
- 분석 (Analysis): ingredients whose price went up and the menu items affected
- 커뮤니티 (Community): a board for shop owners

RECEIPT PHOTO RECOGNITION (AI) AND CONSENT
In "식자재 관리", tap "영수증 사진 등록" (Add receipt photo) and take a photo of a grocery receipt or choose one from the library. The photo is sent to our server and read by an AI model, which returns item names, quantities and prices. The user reviews and edits the result; nothing is saved until the user confirms. Menu boards can be read the same way from "메뉴 원가".
Before the first photo is chosen or sent, the app shows a consent sheet titled "사진을 AI로 읽어요" (Photos are read by AI). It states what is sent (the photo and the text in it), who receives it (Anthropic, AI service Claude) and why (to read items, quantities and prices), and links to the privacy policy. No photo is sent unless the user taps "동의하고 계속" (Agree and continue). If the user taps "취소" (Cancel), nothing is sent and items can still be entered by hand.
Consent can be withdrawn in "설정" (Settings) > "사진 AI 인식 동의" (AI photo recognition consent); the app then asks again before the next photo. The privacy policy states the same (Guidelines 5.1.1, 5.1.2(i)). The review account has not agreed yet, so the sheet will appear.
Camera permission is requested only when taking a photo. The app does not save photos to the photo library.
Any printed grocery receipt can be used for testing. The number of receipts that can be read per month is limited.

USER-GENERATED CONTENT (COMMUNITY)
- Users must agree to the terms before their first post.
- Each post has "신고" (Report) and "차단" (Block). Blocking hides all posts from that user.
- Reported posts are reviewed and removed by the operator. Only the operator can write comments; users cannot message each other.
- Contact: the e-mail address at the end of the App Store description and the Support URL.

ACCOUNT DELETION
Tap the gear icon at the top right to open "설정" (Settings), scroll to the bottom and tap "회원탈퇴" (Delete account). After two confirmations the account and all of its data are deleted immediately.
Please do not delete the review account until the review is finished.

PURCHASES
This version has no purchase function. There are no in-app purchases, no subscriptions, and no screens, buttons or links for buying anything. Every feature in this version is available without payment. The number of ingredients and menu items that can be registered is limited, and this version offers no way to raise those limits.

OTHER
- The app is for iPhone, portrait only.
- The app needs an internet connection. When offline it shows a screen with a "다시 시도" (Try again) button.
- Encryption: standard HTTPS only.
```

## 4. 한국어 풀이 (참고용, 붙여 넣지 않아요)

- **앱 설명**: 식당·카페·빵집 사장님이 메뉴마다 재료비와 원가율을 보는 앱. 화면은 한국어.
- **로그인**: 앱을 처음 열면 소개 3장이 나옴("건너뛰기" 로 넘길 수 있음) → 로그인 화면. 로그인해야 메인 화면에 들어갈 수 있음. 로그인 화면 맨 아래 "심사용 로그인" 을 누르면 아이디·비밀번호 칸이 펼쳐지고, 제출할 때 적은 아이디·비밀번호를 넣은 뒤 "로그인". Apple·구글·카카오 계정 없이 볼 수 있음.
- **예시 자료**: 심사용 계정에 예시 가게 "김실장 베이커리" 의 식자재·메뉴가 들어 있음.
- **주요 화면**: 식자재 관리, 메뉴 원가, 분석, 커뮤니티.
- **영수증 사진 AI 인식**: 식자재 관리 → "영수증 사진 등록" → 사진을 찍거나 앨범에서 고름 → 서버로 보내 AI 가 품목·수량·금액을 읽음 → 사용자가 확인하고 고친 뒤 저장. 메뉴판도 같은 방식.
  - **동의 창**: 처음 사진을 보내기 전, 사진을 고르기도 전에 "사진을 AI로 읽어요" 창이 뜸. 보내는 것(사진과 사진 속 글자), 보내는 곳(Anthropic, AI 서비스 Claude), 이유(품목·수량·금액 읽기), 개인정보처리방침 링크가 적혀 있음. "동의하고 계속" 을 누르기 전에는 사진이 전송되지 않음. "취소" 를 누르면 보내지 않고, 직접 입력으로 그대로 쓸 수 있음.
  - **철회**: 설정 > "사진 AI 인식 동의" 에서 언제든 끌 수 있고, 끄면 다음 사진 등록 때 다시 물음. 개인정보처리방침에도 같은 내용이 있음 (심사 지침 5.1.1, 5.1.2(i) 대응). 심사용 계정은 아직 동의하지 않은 상태라 창이 보인다고 적음.
  - 카메라 권한은 사진을 찍을 때만 물음. 앨범에 저장하지 않음. 한 달 인식 수에 한도 있음.
- **커뮤니티**: 첫 글 전에 약관 동의, 글마다 신고·차단, 신고된 글은 운영자가 확인해 숨김, 댓글은 운영자만, 사용자끼리 쪽지 없음.
- **계정 삭제**: 오른쪽 위 톱니바퀴(설정) → 맨 아래 "회원탈퇴" → 두 번 확인 → 계정과 자료가 바로 삭제. 심사가 끝날 때까지 심사용 계정은 지우지 말아 달라고 부탁.
- **구매**: 이 버전에는 구매 기능이 없음. 인앱결제·구독·구매 화면·버튼·링크 없음. 이 버전의 모든 기능은 결제 없이 쓸 수 있음. 식자재·메뉴 등록 수에 한도가 있고, 이 버전에는 한도를 늘리는 방법이 없음.
- **그 밖**: 아이폰 전용·세로, 인터넷 필요(끊기면 "다시 시도" 화면), 암호화는 표준 HTTPS 만.

## 5. 제출 전에 확인할 것

- 심사용 로그인이 운영 사이트에서 켜져 있는지 (꺼져 있으면 "심사용 로그인을 지금 쓸 수 없어요" 가 떠요)
- 심사용 계정에 "김실장 베이커리" 자료가 들어 있는지, 가게 이름이 메모와 같은지
- 심사용 계정이 **사진 AI 동의를 누르지 않은 상태**인지 (설정 > "사진 AI 인식 동의" 가 "꺼짐" 이어야 해요. 미리 동의돼 있으면 심사자가 동의 창을 못 봐요. 동의는 계정에 저장돼서 다른 기기에서 눌러도 켜져요)
- 심사 기간 동안 심사용 아이디·비밀번호를 바꾸지 않기
- 메모 내용이 실제 화면과 다르면(버튼 이름 등) 메모를 고쳐서 내기

---

## 1.1 (아이패드 지원) 때 바꿀 것

위 내용은 버전 `1.0` 심사용이라 그대로 둬요. 버전 `1.1` 을 낼 때는 App Store Connect → 버전 `1.1` → **앱 심사 정보** 에 1.0 과 같은 값을 넣되, 메모는 **아래 것으로** 바꿔요.
로그인 정보·연락처 칸은 1.0 과 같아요 (값은 App Store Connect 에 직접 넣어요).

### 메모 칸: 통째로 바꿔요

1.0 메모를 지우고 아래를 그대로 붙여 넣어요. 3981 bytes 예요 (제한 4000 bytes, 2027-01-02 토에 셈).
1.0 과 다른 곳은 네 군데예요: 탭 위치, 설정 여는 법, AI 동의 창이 안 보일 때, 아이패드 지원 한 줄.

```
Thank you for reviewing our app.

WHAT THE APP DOES
"김실장 원가계산기" (Menu Cost Calculator) helps restaurant, cafe and bakery owners in Korea see the ingredient cost and cost ratio of each menu item. The app UI is in Korean.

HOW TO SIGN IN (REVIEW ACCOUNT)
1. Open the app. On first launch three intro slides appear; tap "건너뛰기" (Skip). The sign-in screen follows. The main screens open only after sign-in.
2. At the bottom of the sign-in screen tap "심사용 로그인" (Review sign-in). User name and password fields appear.
3. Enter the user name and password from the "Sign-In Information" section of this submission, then tap "로그인".
No Apple, Google or Kakao account is needed for review. Regular users sign in with Sign in with Apple, Google or Kakao.

SAMPLE DATA
The review account already contains a sample shop, "김실장 베이커리" (Kim Siljang Bakery), with ingredients and menu items.

MAIN SCREENS (tabs)
- 식자재 관리 (Ingredients): ingredient list with unit prices
- 메뉴 원가 (Menu cost): cost, cost ratio and margin per menu item
- 분석 (Analysis): ingredients whose price went up and the menu items affected
- 커뮤니티 (Community): a board for shop owners

RECEIPT PHOTO RECOGNITION (AI) AND CONSENT
In "식자재 관리", tap "영수증 사진 등록" (Add receipt photo) and take a photo of a grocery receipt or choose one from the library. The photo is sent to our server and read by an AI model, which returns item names, quantities and prices. The user reviews and edits the result; nothing is saved until the user confirms. Menu boards can be read the same way from "메뉴 원가".
Before the first photo is chosen or sent, the app shows a consent sheet titled "사진을 AI로 읽어요" (Photos are read by AI). It states what is sent (the photo and the text in it), who receives it (Anthropic, AI service Claude) and why (to read items, quantities and prices), and links to the privacy policy. No photo is sent unless the user taps "동의하고 계속" (Agree and continue). If the user taps "취소" (Cancel), nothing is sent and items can still be entered by hand.
Consent can be withdrawn in "설정" (Settings) > "사진 AI 인식 동의" (AI photo recognition consent); the app then asks again before the next photo. The privacy policy states the same (Guidelines 5.1.1, 5.1.2(i)). If the sheet does not appear, withdraw consent there first.
Camera permission is requested only when taking a photo. The app does not save photos to the photo library.
Any printed grocery receipt can be used for testing. The number of receipts that can be read per month is limited.

USER-GENERATED CONTENT (COMMUNITY)
- Users must agree to the terms before their first post.
- Each post has "신고" (Report) and "차단" (Block). Blocking hides all posts from that user.
- Reported posts are reviewed and removed by the operator. Only the operator can write comments; users cannot message each other.
- Contact: the e-mail address at the end of the App Store description and the Support URL.

ACCOUNT DELETION
Open "설정" (Settings, gear icon), scroll to the bottom and tap "회원탈퇴" (Delete account). After two confirmations the account and all of its data are deleted immediately.
Please do not delete the review account until the review is finished.

PURCHASES
This version has no purchase function. There are no in-app purchases, no subscriptions, and no screens, buttons or links for buying anything. Every feature in this version is available without payment. The number of ingredients and menu items that can be registered is limited, and this version offers no way to raise those limits.

OTHER
- New in 1.1: iPad support (all orientations, resizable windows). On wide iPad windows the tabs and Settings are in a left side menu. iPhone is portrait only.
- The app needs an internet connection. When offline it shows a screen with a "다시 시도" (Try again) button.
- Encryption: standard HTTPS only.
```

### 한국어 풀이 (참고용, 붙여 넣지 않아요)

- **그 밖**: 1.1 에서 새로 생긴 것은 아이패드 지원(네 방향, 창 크기 조절). 넓은 아이패드 창에서는 탭과 설정이 왼쪽 메뉴에 있음. 아이폰은 세로만.

### 제출 전에 확인할 것 (1.0 의 5번에 더해서)

- 아이패드에서 **심사용 로그인** 이 되는지 (심사자가 아이패드로 볼 수 있어요)
- 아이패드에서 세로·가로 모두, 창을 줄였을 때도 화면이 깨지지 않는지
- 아이패드에서도 구매·요금·업그레이드 화면이나 버튼이 어디에도 없는지
- 아이패드에서 영수증 사진 등록(찍기·앨범)과 "사진을 AI로 읽어요" 동의 창이 제대로 뜨는지
- 메모에 적은 버튼 이름·화면이 아이패드 화면과 같은지 (아이패드에서 탭이 아래가 아니라 다른 자리에 있으면 `MAIN SCREENS (bottom tabs)` 줄도 고쳐요)
