// 휴대폰 번호 (선택) — 다른 방법으로 로그인해서 계정이 둘 생겼을 때 내 자료를 찾는 데 쓴다.
//
// GET  /api/auth/phone   Authorization: Bearer <Firebase ID 토큰>  → { phone: '01012345678' | '' }
// POST /api/auth/phone   body { phone }   (빈 값이면 지운다)
//   → { phone, match: { methods: ['kakao'|'google'|'apple'] } | null }
//   match = 같은 번호를 적은 다른 계정이 있을 때, 그 계정의 로그인 방법만. 이름·이메일·계정 번호는 주지 않는다.
//   번호가 같아도 여기서는 아무것도 합치지 않는다. 합치기는 /api/auth/merge (다른 계정으로 로그인해야 함).
//
// 저장: phones/{uid} = { phone, updatedAt, changes: [바꾼 시각] } — 서버만 읽고 쓴다 (Firestore 규칙 없음 = 화면에서 못 읽음).
// 한 계정이 번호를 바꿀 수 있는 횟수는 하루 5번. 번호는 로그에 남기지 않는다.
const { admin, verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const { normalizePhone, allowChange, methodsOf } = require('../../lib/account-merge');

async function findMatch(db, uid, phone) {
  const q = await db.collection('phones').where('phone', '==', phone).get();
  const others = q.docs.map((d) => d.id).filter((id) => id !== uid).slice(0, 5);
  const methods = new Set();
  for (const other of others) {
    try {
      const [user, links] = await Promise.all([
        admin.auth().getUser(other),
        db.collection('kakao_links').where('uid', '==', other).get(),
      ]);
      methodsOf(user, links.size > 0).forEach((m) => methods.add(m));
    } catch (_) {} // 이미 지워진 계정이면 건너뛴다
  }
  return methods.size ? { methods: [...methods] } : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: '로그인이 필요해요.' });
  let uid;
  try { uid = (await verifyIdToken(m[1])).uid; }
  catch (_) { return res.status(401).json({ error: '로그인이 만료됐어요. 다시 로그인해 주세요.' }); }

  try {
    const db = getFirestore();
    const ref = db.collection('phones').doc(uid);
    const snap = await ref.get();
    const cur = snap.exists ? snap.data() : {};
    if (req.method === 'GET') return res.status(200).json({ phone: cur.phone || '' });

    const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch (_) { return {}; } })();
    const phone = normalizePhone(body.phone);
    if (phone === null) return res.status(400).json({ error: '010으로 시작하는 휴대폰 번호 11자리를 적어 주세요.' });
    const now = Date.now();
    if (phone !== (cur.phone || '')) {
      const lim = allowChange(cur.changes, now);
      if (!lim.ok) return res.status(429).json({ error: '번호를 너무 자주 바꿨어요. 내일 다시 시도해 주세요.' });
      await ref.set({ phone, updatedAt: new Date(now).toISOString(), changes: lim.changes });
    }
    return res.status(200).json({ phone, match: phone ? await findMatch(db, uid, phone) : null });
  } catch (e) {
    console.warn('[phone] failed:', e && e.code);
    return res.status(500).json({ error: '저장하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
};
