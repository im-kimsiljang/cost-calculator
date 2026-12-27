// 김실장 가입 약관 동의 — 원가 계산기·알바 관리·식자재 가격 알림이 같이 쓴다 (한 곳에서 동의하면 모두 가입)
//
// GET  /api/auth/consent   Authorization: Bearer <Firebase ID 토큰>  → { agreed: true|false }
// POST /api/auth/consent   Authorization: Bearer <Firebase ID 토큰>  body { app: 'cal'|'alba'|'price' }
//   → users/{uid}.agreements = { version, at, app } 를 서버가 기록한다 (사장님이 직접 바꿀 수 없게 관리자 권한으로).
// 이메일 등 개인정보는 로그에 남기지 않는다.
const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');

const AGREEMENT_VERSION = '2026-12-27';
const APPS = ['cal', 'alba', 'price'];

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: '로그인이 필요해요.' });
  let uid;
  try { uid = (await verifyIdToken(m[1])).uid; }
  catch (_) { return res.status(401).json({ error: '로그인이 만료됐어요. 다시 로그인해 주세요.' }); }

  try {
    const ref = getFirestore().collection('users').doc(uid);
    if (req.method === 'GET') {
      const snap = await ref.get();
      const d = snap.exists ? snap.data() : {};
      // 예전부터 쓰던 원가 계산기 사용자(data 가 있음)는 이미 가입한 것으로 본다
      const agreed = !!(d && (d.agreements || (d.data && d.data.agreements)));
      return res.status(200).json({ agreed });
    }
    const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch (_) { return {}; } })();
    const app = APPS.includes(body.app) ? body.app : 'cal';
    await ref.set({ agreements: { version: AGREEMENT_VERSION, terms: true, privacy: true, age14: true, at: new Date().toISOString(), app } }, { merge: true });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.warn('[consent] failed:', e && e.code);
    return res.status(500).json({ error: 'failed' });
  }
};
