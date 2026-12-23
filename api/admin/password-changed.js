// 첫 로그인 비밀번호 변경 완료 처리
//
// POST /api/admin/password-changed   Authorization: Bearer <본인 ID 토큰 (변경 직후 새로 받은 것)>
//
// 비밀번호가 바뀌면 Firebase 가 그 계정의 tokensValidAfterTime 을 갱신한다.
// 그 시각이 임시 비밀번호 발급 시각보다 뒤면 → 실제로 바꾼 것으로 보고 mustChangePassword 해제.
// (클라이언트 말만 믿지 않음)
const { admin } = require('../../lib/firebase-admin');
const { getCaller } = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  try {
    const { decoded, email, db, adminDoc } = await getCaller(req);
    if (!adminDoc) return res.status(403).json({ error: '관리자가 아니에요.' });
    if (!adminDoc.mustChangePassword) return res.status(200).json({ ok: true, already: true });

    const user = await admin.auth().getUser(decoded.uid);
    const validAfter = user.tokensValidAfterTime ? new Date(user.tokensValidAfterTime).getTime() : 0;
    const issuedAt = adminDoc.tempPasswordIssuedAt ? new Date(adminDoc.tempPasswordIssuedAt).getTime() : 0;
    if (!(validAfter > issuedAt)) {
      return res.status(409).json({ error: '비밀번호 변경이 확인되지 않았어요. 다시 시도해 주세요.' });
    }

    await db.collection('admins').doc(email).update({
      mustChangePassword: false,
      tempPasswordIssuedAt: null,
      passwordChangedAt: new Date().toISOString(),
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('[admin/password-changed]', e.code || '', e.message);
    return res.status(e.status || 500).json({ error: e.status ? e.message : '처리하지 못했어요.' });
  }
};
