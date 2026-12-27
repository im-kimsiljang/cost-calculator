// 원가 계산기 프리미엄 요금 — 첫 결제(issue)와 자동결제(cron)가 함께 쓴다.
// 바꿀 때는 cost-calculator/index.html 의 PREMIUM_MONTHLY_PRICE, 약관, intro.html 도 같이 고친다.
const PREMIUM_AMOUNT = 5900;
// 2026-12-27 인상 전 요금. 이 금액으로 구독 중인 회원은 약관(30일 전 개별 안내) 없이 올려 받을 수 없으므로 그대로 청구한다.
const LEGACY_AMOUNT = 3900;

function renewalAmount(sub) {
  const last = Number(sub && sub.amount);
  return last > 0 && last < PREMIUM_AMOUNT ? LEGACY_AMOUNT : PREMIUM_AMOUNT;
}

module.exports = { PREMIUM_AMOUNT, LEGACY_AMOUNT, renewalAmount };
