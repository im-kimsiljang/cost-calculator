// 회원이 어떤 방법(카카오·구글·애플·비밀번호)으로 가입했는지 알려 준다 — 관리자 화면 회원 목록용
//
// POST /api/admin/user-providers   Authorization: Bearer <관리자 ID 토큰>
// body: { uids: ['...', ...] }  →  { providers: { '<uid>': ['kakao' | 'google' | 'apple' | 'password', ...] } }
//
//   + alba: { '<uid>': { product: 'alba' | 'bundle', period: 'month' | 'year', expiresAt, cancelled } }
//     알바관리(묶음 포함) 구독 중인 회원만 들어 있다. 구독 자료를 읽지 못했으면 alba 는 null.
//     알바관리 구독(subscriptions/{uid})은 서버만 읽을 수 있어서 여기서 함께 알려 준다. 읽기만 한다.
//
// - 카카오 계정은 uid 가 'kakao:<회원번호>' 로 시작한다
// - 로그인 정보가 지워진 uid 는 결과에 넣지 않는다 (화면에서 '-' 로 보임)
const { admin } = require('../../lib/firebase-admin');
const { requireActiveAdmin } = require('../../lib/admin-auth');

const NAMES = { 'google.com': 'google', 'apple.com': 'apple', password: 'password' };

// 알바관리 구독이 지금 유효하면 화면에 보여 줄 값만 추린다. 판정은 lib/alba-billing.js 의 isCurrent 와 같다
// (status 가 active 이고 expiresAt 이 지금보다 뒤). 주기는 lib/plan.js 의 periodOf 와 같다(없으면 월간).
function albaOf(sub, now = Date.now()) {
  if (!sub || sub.status !== 'active') return null;
  const exp = sub.expiresAt ? new Date(sub.expiresAt).getTime() : 0;
  if (!(exp > now)) return null;
  return {
    product: sub.product === 'bundle' ? 'bundle' : 'alba',
    period: sub.period === 'year' ? 'year' : 'month',
    expiresAt: sub.expiresAt,
    cancelled: !!sub.cancelled,
  };
}

async function loadAlba(db, uids, now) {
  const out = {};
  for (let i = 0; i < uids.length; i += 100) {
    const refs = uids.slice(i, i + 100).filter(u => !u.includes('/')).map(uid => db.collection('subscriptions').doc(uid));
    if (!refs.length) continue;
    const snaps = await db.getAll(...refs);
    snaps.forEach(s => { const a = s.exists ? albaOf(s.data(), now) : null; if (a) out[s.id] = a; });
  }
  return out;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  try {
    const { db } = await requireActiveAdmin(req);
    const raw = (req.body && req.body.uids) || [];
    const uids = [...new Set((Array.isArray(raw) ? raw : []).filter(u => typeof u === 'string' && u && u.length <= 128))].slice(0, 2000);
    const auth = admin.auth();
    const providers = {};
    for (let i = 0; i < uids.length; i += 100) {
      const r = await auth.getUsers(uids.slice(i, i + 100).map(uid => ({ uid })));
      r.users.forEach(u => {
        const list = [];
        if (String(u.uid).startsWith('kakao:')) list.push('kakao');
        (u.providerData || []).forEach(p => { const n = NAMES[p.providerId]; if (n && !list.includes(n)) list.push(n); });
        providers[u.uid] = list;
      });
    }
    // 구독을 못 읽어도 가입 방법은 그대로 돌려준다
    let alba = null;
    try { alba = await loadAlba(db, uids, Date.now()); }
    catch (e) { console.error('[admin/user-providers] alba', e.code || '', e.message); }
    return res.status(200).json({ ok: true, providers, alba });
  } catch (e) {
    console.error('[admin/user-providers]', e.code || '', e.message);
    return res.status(e.status || 500).json({ error: e.status ? e.message : '가입 방법을 읽지 못했어요.' });
  }
};
module.exports.albaOf = albaOf;
