// 다른 관리자 비밀번호 초기화 → 임시 비밀번호(휴대폰 뒷자리 4자리 + ksj), 다음 로그인 때 강제 변경
//
// POST /api/admin/reset-password   Authorization: Bearer <관리자 ID 토큰>
// body: { email }
// 본인 비밀번호는 어드민 화면에서 직접 바꾼다 (여기서는 거절)
const { admin } = require('../../lib/firebase-admin');
const { requireActiveAdmin, tempPasswordFor } = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  try {
    const { db, email: callerEmail } = await requireActiveAdmin(req);
    const email = String((req.body || {}).email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: '이메일이 없어요.' });
    if (email === callerEmail) return res.status(400).json({ error: '본인 비밀번호는 "비밀번호 변경"에서 직접 바꿔 주세요.' });

    const ref = db.collection('admins').doc(email);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: '등록된 관리자가 아니에요.' });
    const phone = snap.data().phone;
    if (!phone || String(phone).replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: '휴대폰 번호가 없어요. 먼저 "정보 수정"에서 번호를 넣어 주세요.' });
    }

    const auth = admin.auth();
    const tempPw = tempPasswordFor(phone);
    let user = null;
    try { user = await auth.getUserByEmail(email); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
    if (!user) await auth.createUser({ email, password: tempPw, emailVerified: true, displayName: snap.data().name || undefined });
    else await auth.updateUser(user.uid, { password: tempPw, emailVerified: true });

    // 발급 시각은 비밀번호를 바꾼 "뒤"로 기록해야, 이후 본인 변경 여부를 tokensValidAfterTime 으로 판별할 수 있다
    await ref.update({
      mustChangePassword: true,
      tempPasswordIssuedAt: new Date().toISOString(),
      passwordResetBy: callerEmail,
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('[admin/reset-password]', e.code || '', e.message);
    return res.status(e.status || 500).json({ error: e.status ? e.message : '초기화하지 못했어요.' });
  }
};
