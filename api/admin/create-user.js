// 관리자 추가: 로그인 계정 생성(또는 기존 구글 계정에 비밀번호 연결) + admins 등록
//
// POST /api/admin/create-user   Authorization: Bearer <관리자 ID 토큰>
// body: { email, name, phone }
//
// - 새 계정: 임시 비밀번호(휴대폰 뒷자리 4자리 + 'ksj')로 생성, mustChangePassword=true
// - 이미 있는 계정에 비밀번호가 없으면(구글 전용) 임시 비밀번호를 연결, mustChangePassword=true
// - 이미 비밀번호가 있는 계정은 비밀번호를 건드리지 않는다 (본인이 쓰던 비밀번호 유지)
const { admin } = require('../../lib/firebase-admin');
const { requireActiveAdmin, tempPasswordFor } = require('../../lib/admin-auth');

const normPhone = v => {
  const d = String(v || '').replace(/\D/g, '');
  if (!/^01[016789]\d{7,8}$/.test(d)) return '';
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  try {
    const { db, email: callerEmail } = await requireActiveAdmin(req);
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim().slice(0, 50);
    const phone = normPhone(body.phone);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: '이메일 형식이 올바르지 않아요.' });
    if (!name) return res.status(400).json({ error: '이름을 입력해 주세요.' });
    if (!phone) return res.status(400).json({ error: '휴대폰 번호를 확인해 주세요.' });

    const ref = db.collection('admins').doc(email);
    if ((await ref.get()).exists) return res.status(409).json({ error: '이미 등록된 관리자예요.' });

    const auth = admin.auth();
    const tempPw = tempPasswordFor(phone);
    let user = null;
    try { user = await auth.getUserByEmail(email); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }

    let tempIssued = false;
    let created = false;
    if (!user) {
      user = await auth.createUser({ email, password: tempPw, emailVerified: true, displayName: name });
      tempIssued = true; created = true;
    } else if (!user.providerData.some(p => p.providerId === 'password')) {
      await auth.updateUser(user.uid, { password: tempPw });
      tempIssued = true;
    }

    const now = new Date().toISOString();
    await ref.set({
      email, name, phone,
      addedAt: now,
      addedBy: callerEmail,
      mustChangePassword: tempIssued,
      tempPasswordIssuedAt: tempIssued ? now : null,
    });

    return res.status(200).json({ ok: true, created, tempPassword: tempIssued });
  } catch (e) {
    console.error('[admin/create-user]', e.code || '', e.message);
    return res.status(e.status || 500).json({ error: e.status ? e.message : '계정을 만들지 못했어요.' });
  }
};
