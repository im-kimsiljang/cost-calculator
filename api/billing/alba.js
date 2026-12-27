// 알바 관리·묶음 구독 API (alba-manager 화면이 www.kimsiljang.com/api/billing/alba 로 부른다)
//  GET                                → 구독 상태, 결제할 금액
//  POST { action: 'subscribe', ... }  → 카드 등록 + 첫 결제
//  POST { action: 'cancel'|'resume' } → 해지 예약 / 철회
// 함수 수를 늘리지 않으려고 한 파일에 모았다. 자동결제는 cron.js, 환불은 webhook.js 가 lib/alba-billing.js 를 부른다.

const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const toss = require('../../lib/toss');
const alba = require('../../lib/alba-billing');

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
    if (req.method === 'GET') return res.status(200).json(await alba.status(db, decoded));

    const body = req.body || {};
    if (body.action === 'subscribe') {
      return res.status(200).json({ success: true, ...(await alba.subscribe({ db, toss }, decoded, body)) });
    }
    if (body.action === 'cancel' || body.action === 'resume') {
      return res.status(200).json({ success: true, subscription: await alba.setCancelled(db, decoded.uid, body.action === 'cancel') });
    }
    return res.status(400).json({ error: '알 수 없는 요청이에요.', code: 'BAD_ACTION' });
  } catch (e) {
    if (!e.status || e.status >= 500) console.error('[billing/alba] error:', e);
    return res.status(e.status || 500).json({ error: e.message || 'Internal error', code: e.code || 'UNKNOWN' });
  }
};
