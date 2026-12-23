// 후원(일반결제) 승인 API
// 결제창 successUrl 로 돌아온 paymentKey / orderId / amount 를 받아 토스에 승인 요청.
// 승인 호출이 없으면 결제가 확정되지 않으므로(10분 후 자동 만료) 반드시 서버에서 처리한다.

const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const { confirmPayment } = require('../../lib/toss');

// 프론트 coffee-tiers 와 동일해야 한다. URL 금액 변조 방지용 화이트리스트.
const DONATION_TIERS = {
  5000: '커피 한잔',
  10000: '커피 + 케잌',
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { paymentKey, orderId, message } = req.body || {};
    const amount = Number((req.body || {}).amount);

    if (!paymentKey || !orderId || !amount) {
      return res.status(400).json({ error: 'paymentKey, orderId, amount required' });
    }
    if (!/^coffee_/.test(orderId)) {
      return res.status(400).json({ error: 'invalid orderId' });
    }
    if (!DONATION_TIERS[amount]) {
      return res.status(400).json({ error: 'invalid amount' });
    }

    // 로그인 사용자는 uid 기록 (비로그인 후원도 허용)
    let user = null;
    const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (idToken) {
      try { user = await verifyIdToken(idToken); } catch (_) { user = null; }
    }

    const payment = await confirmPayment({ paymentKey, orderId, amount });

    if (payment.totalAmount !== amount || payment.orderId !== orderId) {
      // 토스 승인 결과가 요청과 다르면 기록하지 않고 오류 (정상 흐름에서는 발생하지 않음)
      console.error('[billing/donation-confirm] mismatch', { orderId, amount, got: payment.totalAmount });
      return res.status(400).json({ error: 'payment mismatch' });
    }

    const db = getFirestore();
    await db.collection('payments').doc(payment.paymentKey).set({
      uid: user ? user.uid : 'guest',
      name: user ? (user.name || '') : '익명',
      email: user ? (user.email || '') : '',
      orderId: payment.orderId,
      paymentKey: payment.paymentKey,
      amount: payment.totalAmount,
      type: 'coffee',
      label: DONATION_TIERS[amount],
      message: typeof message === 'string' ? message.slice(0, 200) : '',
      status: payment.status || 'DONE',
      method: payment.method || null,
      approvedAt: payment.approvedAt || null,
      createdAt: new Date().toISOString(),
    }, { merge: true });

    return res.status(200).json({
      success: true,
      amount: payment.totalAmount,
      label: DONATION_TIERS[amount],
    });
  } catch (e) {
    console.error('[billing/donation-confirm] error:', e);
    return res.status(e.status || 500).json({
      error: e.message || 'Internal error',
      code: e.code || 'UNKNOWN',
    });
  }
};
