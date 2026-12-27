// 결제 주기(월간·연간)와 환불 금액 계산. 원가 계산기(api/billing/*)와 알바 관리(lib/alba-billing.js)가 함께 쓴다.
// 금액·기간의 원본은 lib/pricing.js.

const pricing = require('./pricing');

const DAY = 86400000;
const PLANS = {
  premium: {
    month: { amount: pricing.PREMIUM_AMOUNT, days: pricing.MONTH_DAYS },
    year: { amount: pricing.PREMIUM_YEAR_AMOUNT, days: pricing.YEAR_DAYS },
  },
  alba: {
    month: { amount: pricing.ALBA_AMOUNT, days: pricing.MONTH_DAYS },
    year: { amount: pricing.ALBA_YEAR_AMOUNT, days: pricing.YEAR_DAYS },
  },
  bundle: { month: { amount: pricing.BUNDLE_AMOUNT, days: pricing.MONTH_DAYS } }, // 묶음은 연간 없음
};
const TERM = { month: '1개월', year: '1년' };

// 요청에 온 period 를 'month' | 'year' 로. 없으면 월간, 모르는 값이면 null.
function normPeriod(p) {
  if (p == null || p === '') return 'month';
  return p === 'month' || p === 'year' ? p : null;
}
// 저장된 구독의 지금 주기 (period 가 없는 옛 구독은 월간)
const periodOf = (sub) => (sub && sub.period === 'year' ? 'year' : 'month');
// 다음 자동결제 때 적용할 주기 (전환 예약이 있으면 그쪽)
const nextPeriodOf = (sub) => (sub && (sub.nextPeriod === 'year' || sub.nextPeriod === 'month') ? sub.nextPeriod : periodOf(sub));

// { amount, days, term } — 그 상품에 없는 주기면 null
function planOf(product, period) {
  const p = (PLANS[product] || {})[period];
  return p ? { ...p, term: TERM[period] } : null;
}

const annualOpenAt = (now = Date.now()) => now >= new Date(pricing.ANNUAL_OPENS_AT).getTime();

// 환불할 금액 (약관 제9조). 순수 계산만 하고 실제 환불은 하지 않는다.
//   period : 'month' | 'year'      amount : 그 회차에 실제 결제한 금액
//   paidAt : 결제한 때             now    : 환불을 요청한 때
//   unused : 유료 혜택을 쓰지 않았으면 true → 결제 후 7일 안이면 전액 (청약철회)
//   월간: 결제 금액 ÷ 30 × 남은 일수 (원 미만 절사). 결제한 날이 1일째.
//   연간: 결제 금액 − 월 요금 × 이용 개월 수. 30일 단위로 세고 하루라도 쓴 달은 1개월. 0 이하이면 0.
function refundAmount({ period, amount, paidAt, now = Date.now(), unused = false, monthly = pricing.PREMIUM_AMOUNT }) {
  const paid = Number(amount) || 0;
  const elapsed = new Date(now).getTime() - new Date(paidAt).getTime();
  if (!(paid > 0) || Number.isNaN(elapsed)) return 0;
  if (elapsed <= 0) return paid;
  if (unused && elapsed <= 7 * DAY) return paid;
  if (period === 'year') {
    const months = Math.ceil(elapsed / (pricing.MONTH_DAYS * DAY));
    return Math.max(0, paid - monthly * months);
  }
  const left = pricing.MONTH_DAYS - Math.ceil(elapsed / DAY);
  return left > 0 ? Math.floor((paid * left) / pricing.MONTH_DAYS) : 0;
}

// 월간 ↔ 연간 전환 예약을 받아도 되는지. 지금 기간이 끝나는 날(다음 자동결제)부터 새 주기로 결제한다.
//   want 가 지금 주기와 같으면 예약을 지운다(nextPeriod: null).
//   돌려주는 값: { nextPeriod, needsAnnualOpen } 또는 { error: { status, code, message } }
function decidePeriodChange(sub, want, now = Date.now()) {
  const err = (status, code, message) => ({ error: { status, code, message } });
  if (want !== 'year' && want !== 'month') return err(400, 'BAD_PERIOD', '결제 주기를 확인해 주세요.');
  const cur = periodOf(sub);
  if (cur === 'year' && want === 'month') {
    return err(400, 'YEAR_TO_MONTH_UNSUPPORTED', '연간에서 월간으로는 바로 바꿀 수 없어요. 정기결제를 해지하고 기간이 끝난 뒤 월간으로 다시 시작해 주세요.');
  }
  // 자동결제가 도는 때(만료 하루 전부터)에는 바꾸지 않는다 → 같은 회차를 다른 금액으로 다시 청구하는 일이 없게
  if (new Date(sub.expiresAt).getTime() - now <= DAY) {
    return err(409, 'TOO_LATE', '곧 자동결제가 진행돼요. 결제가 끝난 뒤에 다시 시도해 주세요.');
  }
  return { nextPeriod: want === cur ? null : want, needsAnnualOpen: want === 'year' && cur !== 'year' };
}

module.exports = { normPeriod, periodOf, nextPeriodOf, planOf, annualOpenAt, refundAmount, decidePeriodChange };
