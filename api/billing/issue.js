const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const { issueBillingKey, chargeBilling } = require('../../lib/toss');
const { saveChargeWithRetry, recordBillingError } = require('../../lib/billing-save');
const plan = require('../../lib/plan');
const alba = require('../../lib/alba-billing');

// 원가 계산기 프리미엄: 카드 등록 + 첫 결제
// body: { authKey, customerKey, period: 'month'|'year' (없으면 월간), amount: 화면에 보여 준 금액(있으면 서버 금액과 비교) }
// 구독 정보(users/{uid}.data.subscription)에 period 를 적는다. 자동결제는 cron.js 가 period 를 보고 한다.

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.replace(/^Bearer\s+/i, '');
    if (!idToken) return res.status(401).json({ error: 'No auth token' });

    const decoded = await verifyIdToken(idToken);
    const uid = decoded.uid;

    const { authKey, customerKey } = req.body || {};
    if (!authKey || !customerKey) {
      return res.status(400).json({ error: 'authKey and customerKey required' });
    }
    if (customerKey !== uid) {
      return res.status(403).json({ error: 'customerKey must match authenticated uid' });
    }
    const period = plan.normPeriod((req.body || {}).period);
    if (!period) return res.status(400).json({ error: '결제 주기를 확인해 주세요.', code: 'BAD_PERIOD' });
    const tier = plan.planOf('premium', period);
    const quoted = (req.body || {}).amount;
    if (quoted != null && Number(quoted) !== tier.amount) {
      return res.status(409).json({ error: '결제할 금액이 바뀌었어요. 금액을 다시 확인하고 결제해 주세요.', code: 'QUOTE_CHANGED' });
    }

    const db = getFirestore();
    // 연간은 시작일 전에는 관리자 계정만 결제할 수 있다 (카드 등록 전에 거절)
    if (period === 'year' && !plan.annualOpenAt(Date.now()) && !(await alba.isAdmin(db, decoded))) {
      return res.status(403).json({ error: '연간 결제는 아직 시작하지 않았어요.', code: 'ANNUAL_NOT_OPEN' });
    }

    const billing = await issueBillingKey({ authKey, customerKey });

    await db.collection('billings').doc(uid).set({
      uid,
      billingKey: billing.billingKey,
      customerKey: billing.customerKey,
      mId: billing.mId || null,
      method: billing.method || null,
      authenticatedAt: billing.authenticatedAt || null,
      card: billing.card || null,
      createdAt: new Date().toISOString(),
    });

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const prev = ((userSnap.exists && userSnap.data().data) || {}).subscription || {};
    const prevExpiry = prev.expiresAt ? new Date(prev.expiresAt).getTime() : 0;

    // 이미 이용 중인 프리미엄(만료 전)이면 다시 결제하지 않는다.
    // 새 카드만 저장하고(다음 자동결제부터 이 카드로), 해지 예약했던 경우엔 다시 이어지게 한다.
    if (prev.plan === 'premium' && prevExpiry > Date.now()) {
      const subscription = { ...prev, cancelled: false };
      if (prev.bundle) {
        await alba.setCancelled(db, uid, false);
        return res.status(200).json({ success: true, charged: false, subscription });
      }
      const patch = { 'data.subscription.cancelled': false, updatedAt: new Date().toISOString() };
      // 월간 이용 중에 연간을 골라 다시 등록했으면, 지금 기간이 끝나는 날부터 연간으로 결제하도록 예약한다
      if (period === 'year' && prev.lastOrderId) {
        const d = plan.decidePeriodChange(prev, 'year');
        if (!d.error) { patch['data.subscription.nextPeriod'] = d.nextPeriod; subscription.nextPeriod = d.nextPeriod; }
      }
      await userRef.update(patch);
      return res.status(200).json({ success: true, charged: false, subscription });
    }

    const orderId = `sub_${uid}_init_${Date.now()}`.slice(0, 64);
    const charge = await chargeBilling({
      billingKey: billing.billingKey,
      customerKey,
      amount: tier.amount,
      orderId,
      orderName: `김실장 프리미엄 ${tier.term}`,
      customerEmail: decoded.email || '',
      customerName: decoded.name || '',
    });

    if (charge.status !== 'DONE' || Number(charge.totalAmount) !== tier.amount) {
      await recordBillingError(db, {
        uid, where: 'issue', reason: 'unexpected_charge_response',
        orderId, paymentKey: charge.paymentKey || null,
        status: charge.status || null, totalAmount: charge.totalAmount ?? null,
      });
      return res.status(502).json({ error: '결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요.', code: 'UNEXPECTED_CHARGE_RESPONSE' });
    }

    const now = new Date();
    const subscription = {
      plan: 'premium',
      period,
      nextPeriod: null,
      expiresAt: new Date(now.getTime() + tier.days * 86400000).toISOString(),
      lastOrderId: charge.orderId,
      lastPaymentKey: charge.paymentKey,
      amount: charge.totalAmount,
      paidAt: charge.approvedAt || now.toISOString(),
      failCount: 0,
      cancelled: false,
    };

    // 여기서부터는 돈이 이미 나갔다. 저장이 실패해도 사용자에게 "결제 실패"라고 하지 않는다.
    try {
      await saveChargeWithRetry(async () => {
        // 결제가 밀려 만료된 묶음이 남아 있으면 끝낸다 → 나중에 묶음까지 두 번 결제되지 않게
        if (prev.bundle && prev.plan === 'premium') await alba.end(db, uid, 'replaced_by_premium');
        const batch = db.batch();
        // 프론트는 users/{uid}.data.subscription 경로에서 읽는다
        if (userSnap.exists) {
          batch.update(userRef, { 'data.subscription': subscription, updatedAt: new Date().toISOString() });
        } else {
          batch.set(userRef, { data: { subscription }, updatedAt: new Date().toISOString() });
        }
        batch.set(db.collection('payments').doc(charge.paymentKey), {
          uid,
          orderId: charge.orderId,
          paymentKey: charge.paymentKey,
          amount: charge.totalAmount,
          period,
          type: 'subscription-initial',
          status: charge.status,
          method: charge.method || null,
          approvedAt: charge.approvedAt || null,
          createdAt: new Date().toISOString(),
        });
        await batch.commit();
      });
    } catch (saveErr) {
      console.error('[billing/issue] CHARGED_BUT_NOT_SAVED', uid, charge.paymentKey, saveErr);
      await recordBillingError(db, {
        uid, where: 'issue', reason: 'charged_but_not_saved',
        orderId: charge.orderId, paymentKey: charge.paymentKey, amount: charge.totalAmount,
        subscription,
        message: String(saveErr && saveErr.message || saveErr).slice(0, 200),
      });
      return res.status(200).json({ success: true, charged: true, saveFailed: true, subscription });
    }

    return res.status(200).json({ success: true, charged: true, subscription });
  } catch (e) {
    console.error('[billing/issue] error:', e);
    return res.status(e.status || 500).json({
      error: e.message || 'Internal error',
      code: e.code || 'UNKNOWN',
      tossResponse: e.tossResponse || null,
    });
  }
};
