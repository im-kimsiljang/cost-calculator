// 김실장 유료 플랜 요금 — 첫 결제와 자동결제(cron)가 함께 쓴다.
// 바꿀 때 같이 고칠 곳: cost-calculator/index.html 의 PREMIUM_MONTHLY_PRICE·PREMIUM_YEAR_PRICE, 약관, intro.html,
//   alba-manager 의 alba/index.html(PLAN), home 의 terms/index.html (제5조 요금, 제9조 환불 계산·예시)
//   연간 금액·기간을 바꾸면 lib/plan.js 의 환불 계산(월 요금 × 이용 개월 수)과 lib/renewal-mail.js 안내 메일도 함께 본다.
const PREMIUM_AMOUNT = 5900; // 원가 계산기 프리미엄 (월간, 30일)
const ALBA_AMOUNT = 5900; // 알바 관리 (월간, 30일)
const PREMIUM_YEAR_AMOUNT = 59000; // 원가 계산기 프리미엄 (연간, 365일)
const ALBA_YEAR_AMOUNT = 59000; // 알바 관리 (연간, 365일)
const MONTH_DAYS = 30;
const YEAR_DAYS = 365;
const BUNDLE_AMOUNT = 9800; // 원가 계산기 + 알바 관리 묶음

// 묶음 새 가입을 받는지. 2026-12-27 당분간 받지 않기로 함 (각각 월 5,900원만).
// 다시 받으려면 true 로 바꾸고 알바 관리 결제 화면·소개, home 의 terms/index.html 에도 묶음을 다시 넣는다.
const BUNDLE_OPEN = false;

// 알바 관리 결제를 받기 시작한 때 (김실장 공통 약관 시행일, 2026-12-28). 이미 열려 있다.
// 이 날짜를 뒤로 미루면 그 전에는 관리자 계정만 결제할 수 있다 (실결제 점검용).
const ALBA_OPENS_AT = '2026-12-28T00:00:00+09:00';

// 연간 결제를 받기 시작한 때 (김실장 공통 약관 시행일, 2026-12-28). 이미 열려 있다. 뒤로 미루면 그 전에는 관리자 계정만 연간으로 결제할 수 있다.
// 묶음에는 연간이 없다.
const ANNUAL_OPENS_AT = '2026-12-28T00:00:00+09:00';

module.exports = {
  PREMIUM_AMOUNT, ALBA_AMOUNT, BUNDLE_AMOUNT, PREMIUM_YEAR_AMOUNT, ALBA_YEAR_AMOUNT, MONTH_DAYS, YEAR_DAYS,
  BUNDLE_OPEN, ALBA_OPENS_AT, ANNUAL_OPENS_AT,
};
