// 원가 계산기 프리미엄의 결제 주기 (월간·연간)
//  GET                              → { annualOpen, annualOpensAt, period, nextPeriod }
//      annualOpen: 이 사용자가 연간으로 결제할 수 있는지 (시작일 전에는 관리자만 true). 화면은 이 값이 true 일 때만 연간 칸을 보여 준다.
//  POST { period: 'year' }          → 월간 이용 중: 지금 기간이 끝나는 날(다음 자동결제)부터 연간으로 결제하도록 예약
//  POST { period: 'month' }         → 그 예약을 취소
// 지금 바로 결제하지 않는다. 실제 결제는 cron.js 가 한다. 알바 관리는 alba.js 의 action:'period' 를 쓴다.

const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const alba = require('../../lib/alba-billing');
const plan = require('../../lib/plan');
const { ANNUAL_OPENS_AT } = require('../../lib/pricing');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  const idToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let decoded;
  try {
    if (!idToken) throw new Error('no token');
    decoded = await verifyIdToken(idToken);
  } catch (e) {
    return res.status(401).json({ error: '로그인이 필요해요. 다시 로그인해 주세요.', code: 'UNAUTHENTICATED' });
  }

  try {
    const db = getFirestore();
    const now = Date.now();
    const userRef = db.collection('users').doc(decoded.uid);
    const snap = await userRef.get();
    const sub = (snap.exists && (snap.data().data || {}).subscription) || {};
    const active = sub.plan === 'premium' && !!sub.expiresAt && new Date(sub.expiresAt).getTime() > now;
    const annualOpen = async () => plan.annualOpenAt(now) || (await alba.isAdmin(db, decoded));

    if (req.method === 'GET') {
      const next = plan.nextPeriodOf(sub);
      return res.status(200).json({
        annualOpen: await annualOpen(),
        annualOpensAt: ANNUAL_OPENS_AT,
        period: active ? plan.periodOf(sub) : null,
        nextPeriod: active && next !== plan.periodOf(sub) ? next : null,
      });
    }

    // 결제한 프리미엄만 (체험·묶음 제외)
    if (!active || !sub.lastOrderId) return res.status(400).json({ error: '이용 중인 프리미엄이 없어요.', code: 'NO_ACTIVE_SUBSCRIPTION' });
    if (sub.bundle) return res.status(400).json({ error: '묶음은 연간으로 바꿀 수 없어요.', code: 'BUNDLE_NO_ANNUAL' });
    const d = plan.decidePeriodChange(sub, (req.body || {}).period, now);
    if (d.error) return res.status(d.error.status).json({ error: d.error.message, code: d.error.code });
    if (d.needsAnnualOpen && !(await annualOpen())) {
      return res.status(403).json({ error: '연간 결제는 아직 시작하지 않았어요.', code: 'ANNUAL_NOT_OPEN' });
    }
    const at = new Date(now).toISOString();
    await userRef.update({ 'data.subscription.nextPeriod': d.nextPeriod, updatedAt: at });
    return res.status(200).json({ success: true, subscription: { ...sub, nextPeriod: d.nextPeriod } });
  } catch (e) {
    console.error('[billing/period] error:', e);
    return res.status(e.status || 500).json({ error: e.message || 'Internal error', code: e.code || 'UNKNOWN' });
  }
};
