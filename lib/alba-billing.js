// 알바 관리 단독(alba)·묶음(bundle) 구독.
//
// 저장 위치: subscriptions/{uid} — 서버만 읽고 쓴다 (Firestore 규칙 없음 = 클라이언트 차단).
//   { product, status: 'active'|'ended', expiresAt, amount, credit, lastOrderId, lastPaymentKey, failCount, cancelled, ... }
//   period: 'month'|'year' (없으면 월간), nextPeriod: 다음 자동결제부터 바꿀 주기(전환 예약, 없으면 null)
//   renewNoticeFor: 연간 갱신 7일 전 안내 메일을 보낸 결제일(expiresAt). 묶음에는 연간이 없다.
// 묶음이면 원가 계산기가 읽는 users/{uid}.data.subscription 에도 bundle:true 로 같은 기간을 적는다.
// 묶음의 자동결제·종료는 여기서만 하고, 원가 계산기 쪽 cron 은 bundle:true 를 건너뛴다.

const pricing = require('./pricing');
const { ALBA_AMOUNT, BUNDLE_AMOUNT, ALBA_OPENS_AT } = pricing;
const { saveChargeWithRetry, recordBillingError } = require('./billing-save');
const plan = require('./plan');
const mail = require('./renewal-mail');

const DAY = 86400000;
const PERIOD_DAYS = 30;
const MAX_RETRY_DAYS = 7;
const MIN_CHARGE = 100; // 카드 최소 결제 금액
const PRICE = { alba: ALBA_AMOUNT, bundle: BUNDLE_AMOUNT };
const NAME = { alba: '김실장 알바 관리', bundle: '김실장 묶음 (원가 계산기 + 알바 관리)' };

const ms = (iso) => (iso ? new Date(iso).getTime() : 0);
const iso = (t) => new Date(t).toISOString();
const subRefOf = (db, uid) => db.collection('subscriptions').doc(uid);
const userRefOf = (db, uid) => db.collection('users').doc(uid);
const isCurrent = (sub, now) => !!sub && sub.status === 'active' && ms(sub.expiresAt) > now;

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

// 남은 일수만큼의 금액. 차감해 준 금액(credit)도 낸 것으로 본다.
function remainingValue(sub, now) {
  const total = plan.periodOf(sub) === 'year' ? pricing.YEAR_DAYS : PERIOD_DAYS;
  const paid = (Number(sub.amount) || 0) + (Number(sub.credit) || 0);
  const days = Math.min(total, Math.ceil((ms(sub.expiresAt) - now) / DAY));
  return days > 0 ? Math.floor((paid * days) / total) : 0;
}

// 지금 가입하면 얼마를 내는지. 이미 쓰던 유료 플랜이 있으면 묶음 첫 결제에서 남은 금액을 뺀다.
// 알바 단독은 period('month'|'year')에 따라 금액·기간이 달라진다. 묶음은 월간만.
function quote(product, albaSub, calSub, now, period = 'month') {
  const price = PRICE[product];
  if (product !== 'bundle') {
    const p = plan.planOf(product, period);
    return { amount: p.amount, credit: 0, days: p.days, price: p.amount };
  }
  let value = 0;
  if (isCurrent(albaSub, now) && albaSub.product === 'alba') value += remainingValue(albaSub, now);
  if (calSub && calSub.plan === 'premium' && !calSub.bundle && calSub.lastOrderId && ms(calSub.expiresAt) > now) {
    value += remainingValue(calSub, now);
  }
  const credit = Math.min(value, price - MIN_CHARGE);
  // 다 못 뺀 금액은 이용 기간으로 돌려준다
  const extraDays = Math.ceil(((value - credit) * PERIOD_DAYS) / price);
  return { amount: price - credit, credit, days: PERIOD_DAYS + extraDays, price };
}

async function load(db, uid) {
  const [subSnap, userSnap] = await Promise.all([subRefOf(db, uid).get(), userRefOf(db, uid).get()]);
  return {
    sub: subSnap.exists ? subSnap.data() : null,
    cal: (userSnap.exists && (userSnap.data().data || {}).subscription) || null,
    userExists: userSnap.exists,
  };
}

const isOpen = (now) => now >= ms(ALBA_OPENS_AT);

async function isAdmin(db, decoded) {
  if (!decoded.email || !decoded.email_verified) return false;
  const snap = await db.collection('admins').doc(decoded.email).get();
  return snap.exists && snap.data().mustChangePassword !== true;
}

// 다음 자동결제의 주기·금액·기간 (묶음은 늘 월간)
function renewalOf(sub) {
  const period = sub.product === 'bundle' ? 'month' : plan.nextPeriodOf(sub);
  return { period, ...plan.planOf(sub.product, period) };
}

// period: 지금 주기, nextPeriod: 전환 예약(없으면 null), renewAmount: 다음 자동결제 금액
function publicSub(sub, now) {
  if (!isCurrent(sub, now)) return null;
  const { product, expiresAt, cancelled } = sub;
  const next = renewalOf(sub);
  const period = plan.periodOf(sub);
  return { product, period, nextPeriod: next.period !== period ? next.period : null, expiresAt, cancelled: !!cancelled, renewAmount: next.amount };
}

async function status(db, decoded, now = Date.now()) {
  const { sub, cal } = await load(db, decoded.uid);
  const open = isOpen(now), annual = plan.annualOpenAt(now);
  const admin = open && annual ? false : await isAdmin(db, decoded);
  return {
    opensAt: ALBA_OPENS_AT,
    annualOpensAt: pricing.ANNUAL_OPENS_AT,
    canPay: open || admin,
    annualOpen: (open && annual) || admin, // 이 사용자가 연간으로 결제할 수 있는지
    subscription: publicSub(sub, now),
    quotes: {
      alba: quote('alba', sub, cal, now),
      albaYear: quote('alba', sub, cal, now, 'year'),
      bundle: quote('bundle', sub, cal, now),
    },
  };
}

// 원가 계산기 쪽에 묶음 구독을 적는다
function writeCalBundle(batch, db, uid, userExists, sub) {
  const calSub = {
    plan: 'premium', bundle: true, expiresAt: sub.expiresAt, amount: sub.amount,
    lastOrderId: sub.lastOrderId, lastPaymentKey: sub.lastPaymentKey, paidAt: sub.paidAt,
    failCount: 0, cancelled: false,
  };
  const updatedAt = sub.updatedAt;
  if (userExists) batch.update(userRefOf(db, uid), { 'data.subscription': calSub, updatedAt });
  else batch.set(userRefOf(db, uid), { data: { subscription: calSub }, updatedAt });
}

function paymentDoc(uid, product, kind, charge, credit, period = 'month') {
  return {
    uid, product, period, orderId: charge.orderId, paymentKey: charge.paymentKey, amount: charge.totalAmount,
    ...(credit ? { credit } : {}),
    label: `${product === 'bundle' ? '묶음' : '알바 관리'}${period === 'year' ? ' 연간' : ''} ${kind === 'cron' ? '정기결제' : '첫 결제'}`, // 관리자 화면에 보이는 이름
    type: `${product}-${kind}`, status: charge.status, method: charge.method || null,
    approvedAt: charge.approvedAt || null, createdAt: iso(Date.now()),
  };
}

async function subscribe({ db, toss }, decoded, { product, authKey, customerKey, quoted, period }, now = Date.now()) {
  const uid = decoded.uid;
  if (!PRICE[product]) throw fail(400, 'BAD_PRODUCT', '상품을 확인해 주세요.');
  const per = plan.normPeriod(period);
  const tier = per && plan.planOf(product, per);
  if (!tier) throw fail(400, 'BAD_PERIOD', per === 'year' ? '묶음은 연간으로 결제할 수 없어요.' : '결제 주기를 확인해 주세요.');
  if (!authKey || !customerKey) throw fail(400, 'BAD_REQUEST', '카드 등록 정보가 없어요. 다시 시도해 주세요.');
  if (customerKey !== uid) throw fail(403, 'WRONG_CUSTOMER', '로그인한 계정과 카드 등록 계정이 달라요.');
  let adminKnown;
  const admin = async () => (adminKnown === undefined ? (adminKnown = await isAdmin(db, decoded)) : adminKnown);
  if (!isOpen(now) && !(await admin())) throw fail(403, 'NOT_OPEN', '아직 유료 플랜을 시작하지 않았어요.');
  if (per === 'year' && !plan.annualOpenAt(now) && !(await admin())) throw fail(403, 'ANNUAL_NOT_OPEN', '연간 결제는 아직 시작하지 않았어요.');

  const { sub: prev, cal, userExists } = await load(db, uid);
  const q = quote(product, prev, cal, now, per);
  // 이미 이용 중(묶음은 알바 관리를 포함)이면 카드만 바꾸고 결제하지 않는다
  const cardOnly = isCurrent(prev, now) && (prev.product === product || prev.product === 'bundle');
  if (product === 'bundle' && !cardOnly && !pricing.BUNDLE_OPEN) {
    throw fail(403, 'BUNDLE_CLOSED', '지금은 묶음 가입을 받지 않아요. 알바 관리와 원가 계산기에 따로 가입해 주세요.');
  }
  if (!cardOnly && Number(quoted) !== q.amount) {
    throw fail(409, 'QUOTE_CHANGED', '결제할 금액이 바뀌었어요. 금액을 다시 확인하고 결제해 주세요.');
  }

  const billing = await toss.issueBillingKey({ authKey, customerKey });
  await db.collection('billings').doc(uid).set({
    uid, billingKey: billing.billingKey, customerKey: billing.customerKey, mId: billing.mId || null,
    method: billing.method || null, authenticatedAt: billing.authenticatedAt || null,
    card: billing.card || null, createdAt: iso(now),
  });

  if (cardOnly) {
    await setCancelled(db, uid, false, now);
    // 월간 이용 중에 연간을 골라 다시 등록했으면, 지금 기간이 끝나는 날부터 연간으로 결제하도록 예약한다
    let nextPeriod = prev.nextPeriod || null;
    if (per === 'year' && prev.product === 'alba') {
      const d = plan.decidePeriodChange(prev, 'year', now);
      if (!d.error) { nextPeriod = d.nextPeriod; await subRefOf(db, uid).update({ nextPeriod, updatedAt: iso(now) }); }
    }
    return { charged: false, subscription: publicSub({ ...prev, cancelled: false, nextPeriod }, now) };
  }

  const orderId = `${product}_${uid}_init_${now}`.slice(0, 64);
  const charge = await toss.chargeBilling({
    billingKey: billing.billingKey, customerKey, amount: q.amount, orderId,
    orderName: `${NAME[product]} ${tier.term}`, customerEmail: decoded.email || '', customerName: decoded.name || '',
  });
  if (charge.status !== 'DONE' || Number(charge.totalAmount) !== q.amount) {
    await recordBillingError(db, {
      uid, where: 'alba-subscribe', reason: 'unexpected_charge_response', orderId,
      paymentKey: charge.paymentKey || null, status: charge.status || null, totalAmount: charge.totalAmount ?? null,
    });
    throw fail(502, 'UNEXPECTED_CHARGE_RESPONSE', '결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요.');
  }

  const sub = {
    uid, product, period: per, nextPeriod: null, status: 'active', expiresAt: iso(now + q.days * DAY),
    amount: charge.totalAmount, credit: q.credit, lastOrderId: charge.orderId, lastPaymentKey: charge.paymentKey,
    paidAt: charge.approvedAt || iso(now), failCount: 0, cancelled: false,
    email: decoded.email || '', name: decoded.name || '', updatedAt: iso(now),
  };
  // 돈은 이미 나갔다. 저장이 실패해도 "결제 실패"라고 하지 않는다.
  let saveFailed = false;
  try {
    await saveChargeWithRetry(async () => {
      const batch = db.batch();
      batch.set(subRefOf(db, uid), sub);
      if (product === 'bundle') writeCalBundle(batch, db, uid, userExists, sub);
      batch.set(db.collection('payments').doc(charge.paymentKey), paymentDoc(uid, product, 'initial', charge, q.credit, per));
      await batch.commit();
    });
  } catch (e) {
    saveFailed = true;
    console.error('[alba-billing] CHARGED_BUT_NOT_SAVED', uid, charge.paymentKey, e);
    await recordBillingError(db, {
      uid, where: 'alba-subscribe', reason: 'charged_but_not_saved', orderId: charge.orderId,
      paymentKey: charge.paymentKey, amount: charge.totalAmount, subscription: sub,
      message: String((e && e.message) || e).slice(0, 200),
    });
  }
  return { charged: true, amount: charge.totalAmount, saveFailed, subscription: publicSub(sub, now) };
}

// 해지 예약(true) / 철회(false). 묶음이면 원가 계산기 쪽 표시도 같이 바꾼다.
async function setCancelled(db, uid, cancelled, now = Date.now()) {
  const { sub, cal } = await load(db, uid);
  if (!isCurrent(sub, now)) throw fail(400, 'NO_ACTIVE_SUBSCRIPTION', '이용 중인 유료 플랜이 없어요.');
  const at = iso(now);
  const batch = db.batch();
  batch.update(subRefOf(db, uid), { cancelled, [cancelled ? 'cancelledAt' : 'resumedAt']: at, updatedAt: at });
  if (sub.product === 'bundle' && cal && cal.bundle) {
    batch.update(userRefOf(db, uid), { 'data.subscription.cancelled': cancelled, updatedAt: at });
  }
  await batch.commit();
  return publicSub({ ...sub, cancelled }, now);
}

// 월간 → 연간 전환 예약('year') / 예약 취소('month'). 지금 기간이 끝나는 날의 자동결제부터 연간으로 결제한다.
async function setPeriod(db, decoded, period, now = Date.now()) {
  const uid = decoded.uid;
  const { sub } = await load(db, uid);
  if (!isCurrent(sub, now)) throw fail(400, 'NO_ACTIVE_SUBSCRIPTION', '이용 중인 유료 플랜이 없어요.');
  if (sub.product !== 'alba') throw fail(400, 'BUNDLE_NO_ANNUAL', '묶음은 연간으로 바꿀 수 없어요.');
  const d = plan.decidePeriodChange(sub, period, now);
  if (d.error) throw fail(d.error.status, d.error.code, d.error.message);
  if (d.needsAnnualOpen && !plan.annualOpenAt(now) && !(await isAdmin(db, decoded))) {
    throw fail(403, 'ANNUAL_NOT_OPEN', '연간 결제는 아직 시작하지 않았어요.');
  }
  await subRefOf(db, uid).update({ nextPeriod: d.nextPeriod, updatedAt: iso(now) });
  return publicSub({ ...sub, nextPeriod: d.nextPeriod }, now);
}

// 연간 갱신 7일 전 안내 메일. 결제일마다 한 번만 보낸다 (renewNoticeFor 에 표시).
async function notifyRenewal(db, uid, sub, now, sendNotice) {
  const next = renewalOf(sub);
  if (!mail.noticeDue({ expiresAt: sub.expiresAt, nextPeriod: next.period, cancelled: sub.cancelled, noticeFor: sub.renewNoticeFor }, now)) return false;
  const sent = await sendNotice({ to: sub.email || '', product: 'alba', payDate: sub.expiresAt, amount: next.amount, uid });
  if (sent !== 'sent') return false;
  await subRefOf(db, uid).update({ renewNoticeFor: sub.expiresAt, renewNoticeAt: iso(now) });
  return true;
}

// 구독 종료. 묶음이면 원가 계산기 프리미엄도 끝낸다.
async function end(db, uid, reason, now = Date.now()) {
  const { sub, cal } = await load(db, uid);
  if (!sub) return;
  const at = iso(now);
  const batch = db.batch();
  batch.update(subRefOf(db, uid), {
    status: 'ended', endedReason: reason, endedAt: at, updatedAt: at,
    ...(ms(sub.expiresAt) > now ? { expiresAt: at } : {}),
  });
  if (sub.product === 'bundle' && cal && cal.bundle) {
    batch.update(userRefOf(db, uid), {
      'data.subscription.plan': 'free', 'data.subscription.endedReason': reason,
      'data.subscription.expiredAt': at, updatedAt: at,
      ...(ms(cal.expiresAt) > now ? { 'data.subscription.expiresAt': at } : {}),
    });
  }
  await batch.commit();
}

// 환불(결제 취소) 웹훅: 지금 구독의 결제일 때만 끝낸다
async function endByRefund(db, uid, paymentKey, now = Date.now()) {
  const { sub } = await load(db, uid);
  if (!sub || sub.status !== 'active' || sub.lastPaymentKey !== paymentKey) return false;
  await end(db, uid, 'payment_canceled', now);
  return true;
}

// 매일 한 번: 만료 하루 전부터 다음 기간(월간 30일, 연간 365일)을 결제한다. 규칙은 원가 계산기 cron 과 같다.
// 전환 예약(nextPeriod)이 있으면 그 결제부터 새 주기로 결제한다. 연간 결제 7일 전에는 안내 메일을 보낸다.
async function runCron({ db, toss, userGone, sendNotice = mail.sendRenewalNotice }, now = Date.now()) {
  const summary = { scanned: 0, charged: 0, failed: 0, expired: 0, skipped: 0, noticed: 0 };
  // status 하나로만 조회하고 날짜는 코드에서 거른다 (복합 색인을 따로 만들지 않아도 되게)
  const snap = await db.collection('subscriptions').where('status', '==', 'active').get();
  for (const doc of snap.docs) {
    const sub = doc.data();
    const uid = doc.id;
    const expiry = ms(sub.expiresAt);
    if (expiry > now + DAY) {
      try { if (await notifyRenewal(db, uid, sub, now, sendNotice)) summary.noticed++; } catch (e) { console.error('[alba-cron] notice error', uid, e); }
      continue;
    }
    summary.scanned++;
    try {
      if (sub.cancelled) {
        if (now > expiry) { await end(db, uid, 'cancelled', now); summary.expired++; } else summary.skipped++;
        continue;
      }
      if (now - expiry > MAX_RETRY_DAYS * DAY) { await end(db, uid, 'payment_failed', now); summary.expired++; continue; }
      if (await userGone(uid)) { await end(db, uid, 'account_deleted', now); summary.expired++; continue; }
      const billingSnap = await db.collection('billings').doc(uid).get();
      if (!billingSnap.exists) { summary.skipped++; continue; }
      const billing = billingSnap.data();

      // 같은 기간·같은 시도 횟수면 orderId 가 같다 → 두 번 돌아도 토스가 다시 청구하지 않는다
      const failCount = sub.failCount || 0;
      const orderId = `${sub.product}_${uid}_${sub.expiresAt.slice(0, 10).replace(/-/g, '')}_${failCount}`.slice(0, 64);
      const next = renewalOf(sub);
      const amount = next.amount;
      let charge;
      try {
        charge = await toss.chargeBilling({
          billingKey: billing.billingKey, customerKey: billing.customerKey, amount, orderId,
          orderName: `${NAME[sub.product]} ${next.term} (자동)`, customerEmail: sub.email || '', customerName: sub.name || '',
        });
      } catch (e) {
        await subRefOf(db, uid).update({
          failCount: failCount + 1, lastFailedAt: iso(now),
          lastFailReason: `${e.code || ''} ${(e.message || '').slice(0, 100)}`, updatedAt: iso(now),
        });
        summary.failed++;
        continue;
      }
      if (charge.status !== 'DONE' || Number(charge.totalAmount) !== amount) {
        await recordBillingError(db, {
          uid, where: 'alba-cron', reason: 'unexpected_charge_response', orderId,
          paymentKey: charge.paymentKey || null, status: charge.status || null, totalAmount: charge.totalAmount ?? null,
        });
        summary.failed++;
        continue;
      }
      try {
        const saved = await saveChargeWithRetry(() => db.runTransaction(async (tx) => {
          const curSnap = await tx.get(subRefOf(db, uid));
          const userSnap = await tx.get(userRefOf(db, uid));
          const cur = curSnap.data() || {};
          if (cur.lastOrderId === charge.orderId) return false; // 이미 저장됨
          const saved = {
            status: 'active', expiresAt: iso(Math.max(ms(cur.expiresAt), now) + next.days * DAY),
            period: next.period, nextPeriod: null,
            amount: charge.totalAmount, credit: 0, lastOrderId: charge.orderId, lastPaymentKey: charge.paymentKey,
            paidAt: charge.approvedAt || iso(now), failCount: 0, updatedAt: iso(now),
          };
          tx.update(subRefOf(db, uid), saved);
          if (sub.product === 'bundle') writeCalBundle(tx, db, uid, userSnap.exists, saved);
          tx.set(db.collection('payments').doc(charge.paymentKey), paymentDoc(uid, sub.product, 'cron', charge, 0, next.period));
          return true;
        }));
        if (saved) summary.charged++; else summary.skipped++;
      } catch (e) {
        // failCount 를 올리지 않는다 → 다음 실행이 같은 orderId 로 물어 재청구 없이 저장을 마친다
        console.error('[alba-cron] CHARGED_BUT_NOT_SAVED', uid, charge.paymentKey, e);
        await recordBillingError(db, {
          uid, where: 'alba-cron', reason: 'charged_but_not_saved', orderId: charge.orderId,
          paymentKey: charge.paymentKey, amount: charge.totalAmount, message: String((e && e.message) || e).slice(0, 200),
        });
        summary.failed++;
      }
    } catch (e) {
      // 한 사람의 오류가 다른 사람 결제를 막지 않게 한다
      console.error('[alba-cron] user error', uid, e);
      summary.failed++;
    }
  }
  return summary;
}

module.exports = { quote, status, subscribe, setCancelled, setPeriod, isAdmin, end, endByRefund, runCron };
