// 결제 후 저장을 돕는 함수들.
// 토스 청구는 성공했는데 Firestore 저장이 실패하면 "돈은 나갔는데 기록이 없는" 상태가 된다.
// - saveChargeWithRetry: 저장을 몇 번 더 시도한다.
// - recordBillingError: 그래도 실패하면 billing_errors 에 남겨 관리자가 찾아볼 수 있게 한다.

async function saveChargeWithRetry(fn, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr;
}

async function recordBillingError(db, info) {
  try {
    await db.collection('billing_errors').add({ ...info, resolved: false, createdAt: new Date().toISOString() });
  } catch (e) {
    console.error('[billing] failed to record billing error', info, e);
  }
}

module.exports = { saveChargeWithRetry, recordBillingError };
