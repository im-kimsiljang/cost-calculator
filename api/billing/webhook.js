// 토스 웹훅 수신 — 결제 취소(환불) 시 구독 즉시 종료
//
// 토스 개발자센터 → 웹훅 → URL: https://www.kimsiljang.com/api/billing/webhook
//   이벤트: PAYMENT_STATUS_CHANGED
//
// 흐름
//  1. 본문의 paymentKey 만 사용하고, 상태는 토스 결제 조회 API 로 다시 확인
//     (웹훅 본문은 서명이 없어 위조될 수 있음 → 조회 결과만 신뢰)
//  2. CANCELED / PARTIAL_CANCELED 이면 payments/{paymentKey} 상태 갱신
//  3. 그 결제가 사용자의 현재 구독 결제(lastPaymentKey)라면 구독을 즉시 free 로 종료
//     → cron 은 plan=premium 만 청구하므로 다음 달 자동결제도 멈춘다
//
// 토스는 200 이 아니면 재시도하므로, 처리할 필요 없는 이벤트도 200 으로 응답한다.

const { getFirestore } = require('../../lib/firebase-admin');
const { getPayment } = require('../../lib/toss');

const alba = require('../../lib/alba-billing');

const CANCEL_STATUSES = ['CANCELED', 'PARTIAL_CANCELED'];

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = req.body || {};
  const eventType = body.eventType || '';
  const paymentKey = (body.data && body.data.paymentKey) || '';

  if (eventType !== 'PAYMENT_STATUS_CHANGED' || !paymentKey) {
    return res.status(200).json({ ok: true, ignored: eventType || 'unknown' });
  }

  try {
    const db = getFirestore();
    const payRef = db.collection('payments').doc(paymentKey);
    const paySnap = await payRef.get();
    if (!paySnap.exists) {
      // 이 서비스의 결제가 아님 (다른 서비스 MID 이벤트 등)
      return res.status(200).json({ ok: true, ignored: 'unknown payment' });
    }
    const payDoc = paySnap.data();
    // 후원 결제는 일반결제 MID 키로 조회해야 한다
    const kind = payDoc.type === 'coffee' ? 'payment' : 'billing';
    const payment = await getPayment(kind, paymentKey);

    if (!CANCEL_STATUSES.includes(payment.status)) {
      return res.status(200).json({ ok: true, status: payment.status });
    }

    const now = new Date().toISOString();
    const cancels = Array.isArray(payment.cancels) ? payment.cancels : [];
    const canceledAmount = cancels.reduce((sum, c) => sum + (c.cancelAmount || 0), 0);
    await payRef.set({
      status: payment.status,
      canceledAmount,
      canceledAt: (cancels[cancels.length - 1] || {}).canceledAt || now,
      updatedAt: now,
    }, { merge: true });

    const uid = payDoc.uid;
    if (!uid || payDoc.type === 'coffee') {
      return res.status(200).json({ ok: true, status: payment.status, subscription: 'n/a' });
    }

    // 알바 관리·묶음 결제
    if (payDoc.product) {
      const ended = await alba.endByRefund(db, uid, paymentKey);
      return res.status(200).json({ ok: true, status: payment.status, subscription: ended ? 'ended' : 'unchanged' });
    }

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const sub = (userSnap.exists && (userSnap.data().data || {}).subscription) || {};

    if (sub.plan !== 'premium' || sub.lastPaymentKey !== paymentKey) {
      // 이미 종료됐거나, 지난 회차 결제의 환불 → 현재 구독은 건드리지 않음
      return res.status(200).json({ ok: true, status: payment.status, subscription: 'unchanged' });
    }

    await userRef.update({
      'data.subscription.plan': 'free',
      'data.subscription.expiresAt': now,
      'data.subscription.cancelled': true,
      'data.subscription.cancelledAt': now,
      'data.subscription.endedReason': 'payment_canceled',
      updatedAt: now,
    });

    console.log('[billing/webhook] subscription ended by payment cancel', { uid, paymentKey, status: payment.status });
    return res.status(200).json({ ok: true, status: payment.status, subscription: 'ended' });
  } catch (e) {
    console.error('[billing/webhook] error:', e);
    // 500 → 토스가 재시도하도록
    return res.status(500).json({ error: e.message || 'Internal error' });
  }
};
