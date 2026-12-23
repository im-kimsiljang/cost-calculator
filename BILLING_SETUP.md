# 토스 빌링 백엔드 셋업 가이드

## 1. Vercel 환경변수 등록

Vercel 대시보드 → 프로젝트 → **Settings → Environment Variables**

### 토스 시크릿 키 (MID별)
토스는 MID(상점)마다 키가 다르다. 정기결제(빌링)와 후원(일반결제)은 서로 다른 MID의 키를 쓴다.

| Name | 용도 | 값 |
|---|---|---|
| `TOSS_BILLING_SECRET_KEY` | 정기결제 issue / charge / cron | 빌링 MID(`bill_…`)의 API 개별 연동 시크릿 키 `live_sk_…` |
| `TOSS_PAYMENT_SECRET_KEY` | 후원 결제 승인 `/api/billing/donation-confirm` | 일반결제 MID의 시크릿 키 `live_sk_…` |
| `TOSS_SECRET_KEY` | 위 두 값이 없을 때 폴백 (테스트용) | 개발자센터 → API 키 → **테스트** 탭의 `test_sk_…` |

- **Environments**: Production만 라이브 키, Preview / Development는 테스트 키 권장
- 키 값은 개발자센터에서 복사해 Vercel 대시보드에 직접 입력. 문서·채팅·git에 적지 않는다.

### FIREBASE_SERVICE_ACCOUNT
1. Firebase Console → 프로젝트 (`kimsiljang-1e06d`) → **프로젝트 설정 → 서비스 계정** 탭
2. **새 비공개 키 생성** → JSON 파일 다운로드
3. JSON 파일 내용 전체를 한 줄로 압축(또는 base64 인코딩)
4. Vercel 환경변수로 등록:
   - **Name**: `FIREBASE_SERVICE_ACCOUNT`
   - **Value**: JSON 원본(`{...}`) 또는 base64 문자열
   - **Environments**: Production / Preview / Development 모두

> ⚠️ 절대 git에 커밋 X, 채팅/스크린샷에 공유 X

---

## 2. 로컬 개발 시 테스트

Vercel Functions를 로컬에서 돌리려면:

```bash
npm install -g vercel
vercel dev
```

`.env.local` 파일을 프로젝트 루트에 만들고 (gitignore 처리됨):

```
TOSS_SECRET_KEY=test_sk_...   # 개발자센터 테스트 탭에서 복사
FIREBASE_SERVICE_ACCOUNT={...JSON 한 줄...}
```

`vercel dev`가 자동으로 `.env.local`을 읽고 `http://localhost:3000` 에 띄움. 그 후 `http://localhost:3000/cost-calculator/` 로 접속해 테스트.

> python http.server 로는 백엔드 라우트가 안 떠요. `vercel dev` 써야 `/api/...` 호출 가능.

---

## 3. Firestore 데이터 구조

### `billings/{uid}`
사용자별 빌링키 보관. 카드 인증 1회당 1개.

```json
{
  "uid": "abc123",
  "billingKey": "bil_...",
  "customerKey": "abc123",
  "mId": "tosspayments",
  "method": "카드",
  "authenticatedAt": "2026-05-12T01:23:45+09:00",
  "card": { "issuerCode": "..", "acquirerCode": "..", "number": "433012****1234", "cardType": "신용", "ownerType": "개인" },
  "createdAt": "2026-05-12T01:23:50.000Z"
}
```

### `users/{uid}.subscription`
현재 구독 상태.

```json
{
  "plan": "premium",
  "expiresAt": "2026-06-11T01:23:50.000Z",
  "lastOrderId": "sub_1715476430000_a1b2c3",
  "lastPaymentKey": "...",
  "amount": 3900,
  "paidAt": "2026-05-12T01:23:50.000Z"
}
```

### `payments/{paymentKey}`
결제 이력.

```json
{
  "uid": "abc123",
  "orderId": "sub_...",
  "paymentKey": "...",
  "amount": 3900,
  "type": "subscription-initial" | "subscription-renewal",
  "status": "DONE",
  "method": "카드",
  "approvedAt": "...",
  "createdAt": "..."
}
```

---

## 4. API 엔드포인트

### `POST /api/billing/issue`
- **Auth**: `Authorization: Bearer <firebase-id-token>`
- **Body**: `{ authKey, customerKey }`
- **동작**: authKey를 billingKey로 교환 → Firestore에 저장 → 즉시 첫달 3,900원 결제 → 구독 활성화
- **Response (성공)**: `{ success: true, subscription: {...} }`

### `POST /api/billing/donation-confirm`
- **Auth**: 선택 (`Authorization: Bearer <firebase-id-token>` 있으면 uid 기록)
- **Body**: `{ paymentKey, orderId, amount, message }`
- **동작**: 후원 금액 화이트리스트(5,000 / 10,000) 검증 → 토스 `/v1/payments/confirm` 승인 → `payments/{paymentKey}` 저장
- **주의**: successUrl 복귀 후 10분 안에 승인해야 청구됨. 승인 없이는 돈이 들어오지 않는다.

### `POST /api/billing/charge`
- **Auth**: `Authorization: Bearer <firebase-id-token>`
- **Body**: `{}` (Firestore에 저장된 본인 billingKey 사용)
- **동작**: 저장된 billingKey로 3,900원 결제 → 30일 연장
- **Response (성공)**: `{ success: true, subscription: {...} }`
- **용도**: 사용자가 수동으로 갱신 결제 / 추후 cron 자동 호출용

---

## 5. 실결제(라이브) 전환 체크리스트

- [x] 라이브 가맹점 계약 (우공이산 — 일반결제 + 빌링 MID `bill_…` 보유)
- [ ] 토스 확인: 빌링 MID로 신 API(v2 SDK) 라이브 자동결제 가능 여부, 후원용 일반결제 MID
- [ ] 토스 확인: kimsiljang.com 이 계약 사이트로 등록돼 있는지 (없으면 사이트 추가 / MID 추가)
- [ ] **API 개별 연동 키** 사용 (결제위젯 키 `live_gck_` 는 `payment()` / `requestBillingAuth()` 에서 동작 안 함)
- [ ] 클라이언트 키 교체 — `cost-calculator/index.html` 의 `TOSS_BILLING_CLIENT_KEY`, `TOSS_PAYMENT_CLIENT_KEY`
- [ ] Vercel Production env 에 `TOSS_BILLING_SECRET_KEY`, `TOSS_PAYMENT_SECRET_KEY` 등록 후 재배포
- [ ] 테스트 빌링키로 등록된 구독(`billings/*`, `users/*.data.subscription`) 정리 — 라이브 cron 에서 청구 실패함
- [ ] 본인 카드로 후원 5,000원 + 정기결제 3,900원 실결제 → 상점관리자에서 확인 후 취소
- [ ] 환불 정책 / 약관 / 개인정보처리방침 노출 확인 (앱 설정·하단에 있음)
- [ ] 웹훅 등록 — 개발자센터 → 웹훅 → `https://www.kimsiljang.com/api/billing/webhook`, 이벤트 `PAYMENT_STATUS_CHANGED`
  (상점관리자에서 결제 취소·환불 시 구독 즉시 종료. 구독 상태는 서버만 쓰고 앱은 읽기만 함)

## 6. 다음 라운드 (옵션)

- Vercel Cron으로 매월 자동 청구
- 토스 웹훅 받기 (`/api/billing/webhook`)
- 환불 API (`/api/billing/cancel`)
- 카드 변경 (재인증 흐름)
