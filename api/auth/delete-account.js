// 회원 탈퇴: 로그인 계정(Firebase Auth) 삭제
//
// POST /api/auth/delete-account   Authorization: Bearer <Firebase ID 토큰>
//
// 브라우저에서 deleteUser()를 부르면 '최근에 로그인하지 않았다'(requires-recent-login)며 거절될 때가 많다.
// 서버는 관리자 권한으로 지우므로 그 제한이 없다. 본인 확인은 ID 토큰으로 한다.
// Firestore 데이터는 앱이 먼저 지운다 (이 API는 계정만 지운다). 이메일 등은 로그에 남기지 않는다.
const { admin, init: initAdmin, verifyIdToken } = require('../../lib/firebase-admin');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: '로그인이 필요해요.' });
  let uid;
  try {
    uid = (await verifyIdToken(m[1])).uid;
  } catch (_) {
    return res.status(401).json({ error: '로그인이 만료됐어요. 다시 로그인해 주세요.' });
  }
  try {
    initAdmin();
    await admin.auth().deleteUser(uid);
    return res.status(200).json({ ok: true });
  } catch (e) {
    if (e && e.code === 'auth/user-not-found') return res.status(200).json({ ok: true });
    console.warn('[delete-account] failed:', e && e.code);
    return res.status(500).json({ error: '탈퇴를 마치지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
