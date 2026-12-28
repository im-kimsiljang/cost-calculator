// 회원이 어떤 방법(카카오·구글·애플·비밀번호)으로 가입했는지 알려 준다 — 관리자 화면 회원 목록용
//
// POST /api/admin/user-providers   Authorization: Bearer <관리자 ID 토큰>
// body: { uids: ['...', ...] }  →  { providers: { '<uid>': ['kakao' | 'google' | 'apple' | 'password', ...] } }
//
// - 카카오 계정은 uid 가 'kakao:<회원번호>' 로 시작한다
// - 로그인 정보가 지워진 uid 는 결과에 넣지 않는다 (화면에서 '-' 로 보임)
const { admin } = require('../../lib/firebase-admin');
const { requireActiveAdmin } = require('../../lib/admin-auth');

const NAMES = { 'google.com': 'google', 'apple.com': 'apple', password: 'password' };

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  try {
    await requireActiveAdmin(req);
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
    return res.status(200).json({ ok: true, providers });
  } catch (e) {
    console.error('[admin/user-providers]', e.code || '', e.message);
    return res.status(e.status || 500).json({ error: e.status ? e.message : '가입 방법을 읽지 못했어요.' });
  }
};
