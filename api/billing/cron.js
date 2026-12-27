// Vercel Cron 엔드포인트 - 매일 1회 호출되어 만료 임박/이미 만료된 구독을 자동 청구.
//
// 동작:
//  1. 만료 D-1 ~ 만료 후 7일 이내의 premium 구독을 모두 조회
//  2. 각 구독에 대해 billingKey 로 요금 청구 (금액은 lib/pricing.js)
//     주기는 subscription.period('month'|'year', 없으면 월간). 전환 예약(nextPeriod)이 있으면 이번 결제부터 그 주기.
//  3. 성공: subscription.expiresAt 을 마지막 expiresAt + 30일(연간은 365일)로 연장
//  4. 실패: subscription.failCount 증가, expiresAt 그대로 (자연 만료)
//  5. failCount >= 7 도달 시 plan='free' 로 강제 만료 (재시도 중단)
//  6. 다음 결제가 연간이면 결제일 7일 전에 안내 메일을 한 번 보낸다 (subscription.renewNoticeFor 에 표시)

const { getFirestore, admin } = require('../../lib/firebase-admin');
const toss = require('../../lib/toss');
const alba = require('../../lib/alba-billing');
const { chargeBilling } = toss;
const { recordBillingError, saveChargeWithRetry } = require('../../lib/billing-save');
const plan = require('../../lib/plan');
const mail = require('../../lib/renewal-mail');

const DAY_MS = 24 * 60 * 60 * 1000;
// 탈퇴한 계정이면 true. 탈퇴 때 로그인 계정이 안 지워지는 경우가 있어 탈퇴 기록도 본다.
async function userGone(db, uid) {
  try {
    await admin.auth().getUser(uid);
  } catch (e) {
    if (e.code === 'auth/user-not-found') return true;
    throw e;
  }
  const [gone, user] = await Promise.all([
    db.collection('deleted_users').doc(uid).get(),
    db.collection('users').doc(uid).get(),
  ]);
  return gone.exists && !user.exists;
}

const MAX_RETRY_DAYS = 7;
const CHARGE_WINDOW_BEFORE_MS = 24 * 60 * 60 * 1000; // 만료 24시간 전부터 시도

module.exports = async function handler(req, res) {
  // Vercel Cron 인증 — CRON_SECRET 검증
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return res.status(500).json({ error: 'CRON_SECRET env not set' });
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (token !== expected) {
    return res.status(401).json({ error: 'Unauthorized cron call' });
  }

  const db = getFirestore();
  const now = Date.now();
  const chargeFrom = now + CHARGE_WINDOW_BEFORE_MS; // 24h 안에 만료될 것들 + 이미 만료된 것들

  const summary = {
    scanned: 0,
    charged: 0,
    failed: 0,
    expired: 0,
    skipped: 0,
    details: [],
  };

  // 알바 관리·묶음 자동결제. 여기서 오류가 나도 원가 계산기 결제는 이어서 한다.
  try {
    summary.alba = await alba.runCron({ db, toss, userGone: (uid) => userGone(db, uid) }, now);
  } catch (e) {
    console.error('[billing/cron] alba error:', e);
    summary.alba = { error: e.message };
  }

  try {
    // 만료 임박 (24시간 안에 만료) 또는 이미 만료된 premium 구독 조회
    // Firestore는 단일 inequality만 허용하므로 expiresAt <= (지금 + 7일) 로 필터.
    // 청구는 24시간 안에 만료될 것만 하고, 그보다 먼 것(7일 안)은 연간 갱신 안내 메일만 본다.
    const snapshot = await db
      .collection('users')
      .where('data.subscription.plan', '==', 'premium')
      .where('data.subscription.expiresAt', '<=', new Date(now + mail.NOTICE_DAYS * DAY_MS).toISOString())
      .get();

    summary.noticed = 0;

    for (const userDoc of snapshot.docs) {
      const uid = userDoc.id;
      const userData = userDoc.data().data || {};
      const sub = userData.subscription || {};
      const expiresAt = sub.expiresAt ? new Date(sub.expiresAt).getTime() : 0;
      const failCount = sub.failCount || 0;
      // 다음 자동결제의 주기·금액·기간 (전환 예약이 있으면 그 주기)
      const nextPeriod = plan.nextPeriodOf(sub);
      const tier = plan.planOf('premium', nextPeriod);

      if (expiresAt > chargeFrom) {
        // 아직 청구할 때가 아니다. 연간 결제 7일 전 안내만 보낸다 (묶음·체험·해지한 구독은 보내지 않는다)
        try {
          if (!sub.bundle && sub.lastOrderId && mail.noticeDue({ expiresAt: sub.expiresAt, nextPeriod, cancelled: sub.cancelled, noticeFor: sub.renewNoticeFor }, now)) {
            let to = (userData.user && userData.user.email) || '';
            if (!to) { try { to = ((await admin.auth().getUser(uid)) || {}).email || ''; } catch (_) {} }
            const sent = await mail.sendRenewalNotice({ to, product: 'premium', payDate: sub.expiresAt, amount: tier.amount, uid });
            if (sent === 'sent') {
              await userDoc.ref.update({
                'data.subscription.renewNoticeFor': sub.expiresAt,
                'data.subscription.renewNoticeAt': new Date().toISOString(),
              });
              summary.noticed++;
            }
          }
        } catch (noticeErr) {
          console.error('[billing/cron] notice error', uid, noticeErr);
        }
        continue;
      }
      summary.scanned++;

      // 묶음 구독은 위의 alba.runCron 이 결제·종료한다
      if (sub.bundle) {
        summary.skipped++;
        continue;
      }

      // 취소된 구독: 청구 skip. 만료 시각이 지나면 자동으로 free 전환.
      if (sub.cancelled) {
        if (now > expiresAt) {
          await userDoc.ref.update({
            'data.subscription.plan': 'free',
            'data.subscription.expiredAt': new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          summary.expired++;
          summary.details.push({ uid, action: 'expired_cancelled' });
        } else {
          summary.skipped++;
          summary.details.push({ uid, action: 'skipped', reason: 'cancelled' });
        }
        continue;
      }

      // 만료 후 MAX_RETRY_DAYS 일 지났으면 자동 만료 (결제 실패 누적)
      const daysAfterExpiry = (now - expiresAt) / (24 * 60 * 60 * 1000);
      if (daysAfterExpiry > MAX_RETRY_DAYS) {
        await userDoc.ref.update({
          'data.subscription.plan': 'free',
          'data.subscription.failedAt': new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        summary.expired++;
        summary.details.push({ uid, action: 'expired', daysAfterExpiry: Math.round(daysAfterExpiry) });
        continue;
      }

      // billingKey 조회
      const billingDoc = await db.collection('billings').doc(uid).get();
      if (!billingDoc.exists) {
        summary.skipped++;
        summary.details.push({ uid, action: 'skipped', reason: 'no_billing_key' });
        continue;
      }
      const billing = billingDoc.data();

      // 토스 청구
      // orderId 를 "구독 기간 + 시도 횟수"로 고정한다.
      //  - 같은 날 cron 이 두 번 돌거나, 청구 후 저장이 실패해 다음 날 다시 돌아도 같은 orderId → 같은 Idempotency-Key
      //    → 토스가 첫 결과를 그대로 돌려줄 뿐 다시 청구하지 않는다.
      //  - 카드 거절 등으로 실패하면 failCount 가 올라가 다음 시도는 새 orderId 로 청구한다.
      const periodKey = (sub.expiresAt || '').slice(0, 10).replace(/-/g, '') || 'none';
      const orderId = `sub_${uid}_${periodKey}_${failCount}`.slice(0, 64);
      let charge;
      try {
        charge = await chargeBilling({
          billingKey: billing.billingKey,
          customerKey: billing.customerKey,
          amount: tier.amount,
          orderId,
          orderName: `김실장 프리미엄 ${tier.term} (자동)`,
          customerEmail: userData.user?.email || '',
          customerName: userData.user?.name || '',
        });
      } catch (chargeErr) {
        // 청구 실패: failCount 증가, expiresAt 유지
        const newFailCount = failCount + 1;
        await userDoc.ref.update({
          'data.subscription.failCount': newFailCount,
          'data.subscription.lastFailedAt': new Date().toISOString(),
          'data.subscription.lastFailReason': (chargeErr.code || '') + ' ' + (chargeErr.message || '').slice(0, 100),
          updatedAt: new Date().toISOString(),
        });
        summary.failed++;
        summary.details.push({
          uid,
          action: 'failed',
          failCount: newFailCount,
          code: chargeErr.code,
          message: (chargeErr.message || '').slice(0, 80),
        });
        continue;
      }

      // 토스 응답 확인: 승인 완료 + 금액 일치가 아니면 구독을 늘리지 않고 기록만 남긴다
      if (charge.status !== 'DONE' || Number(charge.totalAmount) !== tier.amount) {
        await recordBillingError(db, {
          uid, where: 'cron', reason: 'unexpected_charge_response',
          orderId, paymentKey: charge.paymentKey || null,
          status: charge.status || null, totalAmount: charge.totalAmount ?? null,
        });
        summary.failed++;
        summary.details.push({ uid, action: 'unexpected_response', status: charge.status, totalAmount: charge.totalAmount });
        continue;
      }

      // 저장: 트랜잭션 안에서 이미 같은 orderId 로 저장됐는지 확인 → 두 번 연장되지 않는다
      try {
        const newExpiresAt = await saveChargeWithRetry(() => db.runTransaction(async (tx) => {
          const snap = await tx.get(userDoc.ref);
          const cur = ((snap.data() || {}).data || {}).subscription || {};
          if (cur.lastOrderId === charge.orderId) return null; // 이미 저장됨
          const curExpiry = cur.expiresAt ? new Date(cur.expiresAt).getTime() : 0;
          const baseTime = Math.max(curExpiry, now);
          const nextExpiresAt = new Date(baseTime + tier.days * DAY_MS).toISOString();
          const ts = new Date().toISOString();
          tx.update(userDoc.ref, {
            'data.subscription.plan': 'premium',
            'data.subscription.expiresAt': nextExpiresAt,
            'data.subscription.period': nextPeriod,
            'data.subscription.nextPeriod': null,
            'data.subscription.lastOrderId': charge.orderId,
            'data.subscription.lastPaymentKey': charge.paymentKey,
            'data.subscription.amount': charge.totalAmount,
            'data.subscription.paidAt': charge.approvedAt || ts,
            'data.subscription.failCount': 0,
            updatedAt: ts,
          });
          tx.set(db.collection('payments').doc(charge.paymentKey), {
            uid,
            orderId: charge.orderId,
            paymentKey: charge.paymentKey,
            amount: charge.totalAmount,
            period: nextPeriod,
            type: 'subscription-cron',
            status: charge.status,
            method: charge.method || null,
            approvedAt: charge.approvedAt || null,
            createdAt: ts,
          });
          return nextExpiresAt;
        }));

        if (newExpiresAt) {
          summary.charged++;
          summary.details.push({ uid, action: 'charged', newExpiresAt });
        } else {
          summary.skipped++;
          summary.details.push({ uid, action: 'skipped', reason: 'already_saved' });
        }
      } catch (saveErr) {
        // 돈은 나갔는데 저장 실패: failCount 를 올리지 않는다 → 다음 실행이 같은 orderId 로
        // 토스에 다시 물어 (재청구 없이) 같은 결과를 받고 저장을 마친다.
        console.error('[billing/cron] CHARGED_BUT_NOT_SAVED', uid, charge.paymentKey, saveErr);
        await recordBillingError(db, {
          uid, where: 'cron', reason: 'charged_but_not_saved',
          orderId: charge.orderId, paymentKey: charge.paymentKey, amount: charge.totalAmount,
          message: String(saveErr && saveErr.message || saveErr).slice(0, 200),
        });
        summary.failed++;
        summary.details.push({ uid, action: 'charged_but_not_saved', paymentKey: charge.paymentKey });
      }
    }

    return res.status(200).json({ success: true, summary, ranAt: new Date().toISOString() });
  } catch (e) {
    console.error('[billing/cron] fatal error:', e);
    return res.status(500).json({
      error: e.message || 'Internal error',
      code: e.code || 'UNKNOWN',
      summary,
    });
  }
};
