// 김실장 유료 플랜 요금 — 첫 결제와 자동결제(cron)가 함께 쓴다.
// 바꿀 때 같이 고칠 곳: cost-calculator/index.html 의 PREMIUM_MONTHLY_PRICE, 약관, intro.html,
//   alba-manager 의 alba/index.html(PLAN), home 의 terms/index.html
const PREMIUM_AMOUNT = 5900; // 원가 계산기 프리미엄
const ALBA_AMOUNT = 5900; // 알바 관리
const BUNDLE_AMOUNT = 9800; // 원가 계산기 + 알바 관리 묶음

// 묶음 새 가입을 받는지. 2026-12-27 당분간 받지 않기로 함 (각각 월 5,900원만).
// 다시 받으려면 true 로 바꾸고 알바 관리 결제 화면·소개, home 의 terms/index.html 에도 묶음을 다시 넣는다.
const BUNDLE_OPEN = false;

// 알바 관리·묶음 결제를 받기 시작하는 때. 약관에서 30일 전 안내를 약속해서, 통합 약관 시행일과 맞췄다.
// 그 전에는 관리자 계정만 결제할 수 있다 (실결제 점검용).
const ALBA_OPENS_AT = '2027-01-27T00:00:00+09:00';

module.exports = { PREMIUM_AMOUNT, ALBA_AMOUNT, BUNDLE_AMOUNT, BUNDLE_OPEN, ALBA_OPENS_AT };
