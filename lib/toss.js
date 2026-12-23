const TOSS_API_BASE = 'https://api.tosspayments.com';

// 토스는 MID(상점)마다 시크릿 키가 다르다.
// - billing: 자동결제(빌링) MID 키 → 정기결제 issue / charge / cron
// - payment: 일반결제 MID 키 → 후원 결제 승인(confirm)
// 각 전용 env 가 없으면 기존 TOSS_SECRET_KEY 로 폴백 (테스트 모드 호환).
const SECRET_ENV = {
  billing: 'TOSS_BILLING_SECRET_KEY',
  payment: 'TOSS_PAYMENT_SECRET_KEY',
};

function getAuthHeader(kind) {
  const envName = SECRET_ENV[kind];
  const secret = (envName && process.env[envName]) || process.env.TOSS_SECRET_KEY;
  if (!secret) throw new Error(`${envName || 'TOSS_SECRET_KEY'} env not set`);
  const encoded = Buffer.from(secret + ':').toString('base64');
  return `Basic ${encoded}`;
}

async function tossFetch(kind, path, body, extraHeaders) {
  const res = await fetch(TOSS_API_BASE + path, {
    method: 'POST',
    headers: {
      Authorization: getAuthHeader(kind),
      'Content-Type': 'application/json',
      ...(extraHeaders || {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Toss API failed: ${path}`);
    err.code = data.code;
    err.status = res.status;
    err.tossResponse = data;
    throw err;
  }
  return data;
}

async function issueBillingKey({ authKey, customerKey }) {
  return tossFetch('billing', '/v1/billing/authorizations/issue', { authKey, customerKey });
}

// 자동결제 청구. 같은 orderId 로 다시 불러도 두 번 청구되지 않도록
// Idempotency-Key 를 orderId 로 고정한다 (토스는 같은 키면 첫 응답을 그대로 돌려준다).
async function chargeBilling({ billingKey, customerKey, amount, orderId, orderName, customerEmail, customerName }) {
  return tossFetch('billing', `/v1/billing/${billingKey}`, {
    customerKey,
    amount,
    orderId,
    orderName,
    customerEmail: customerEmail || undefined,
    customerName: customerName || undefined,
  }, { 'Idempotency-Key': `charge_${orderId}` });
}

// 결제 단건 조회. 웹훅 본문은 서명이 없으므로 상태는 항상 토스 API 로 다시 확인한다.
async function getPayment(kind, paymentKey) {
  const res = await fetch(`${TOSS_API_BASE}/v1/payments/${encodeURIComponent(paymentKey)}`, {
    headers: { Authorization: getAuthHeader(kind) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || 'Toss getPayment failed');
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

// 일반결제 승인. successUrl 로 돌아온 뒤 10분 안에 호출해야 실제 청구된다.
// 같은 orderId 로 재시도해도 이중 승인되지 않도록 Idempotency-Key 를 orderId 로 고정.
async function confirmPayment({ paymentKey, orderId, amount }) {
  return tossFetch(
    'payment',
    '/v1/payments/confirm',
    { paymentKey, orderId, amount },
    { 'Idempotency-Key': `confirm_${orderId}` }
  );
}

module.exports = { issueBillingKey, chargeBilling, confirmPayment, getPayment };
