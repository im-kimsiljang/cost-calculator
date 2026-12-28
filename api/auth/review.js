// 스토어 심사용 로그인 — 애플·구글 심사자가 구글·카카오·Apple 계정 없이 앱을 살펴볼 수 있게 하는 입구.
//
// POST /api/auth/review  {"id": "...", "password": "..."}  → {"token": <Firebase 커스텀 토큰>}
//
// - 환경 변수 REVIEW_LOGIN_ID, REVIEW_LOGIN_PASSWORD (Sensitive) 가 둘 다 있을 때만 켜진다.
//   비밀번호가 10자보다 짧으면 꺼진 것으로 본다 (약한 비밀번호 방지). 변수를 지우면 입구가 닫힌다.
// - 맞으면 언제나 심사용 계정 하나(uid 'review:store')로만 로그인한다. 다른 회원 계정으로는 들어갈 수 없다.
// - 틀린 시도는 세어 둔다: 같은 곳(IP)에서 15분에 8번, 전체로 1시간에 100번을 넘으면 잠시 막는다.
// - 아이디·비밀번호·IP 는 로그에 남기지 않는다 (IP 는 해시로만 센다).
const crypto = require('crypto');
const { admin, init: initAdmin, getFirestore } = require('../../lib/firebase-admin');

const REVIEW_UID = 'review:store';
const IP_WINDOW_MS = 15 * 60 * 1000, IP_MAX = 8;
const ALL_WINDOW_MS = 60 * 60 * 1000, ALL_MAX = 100;

function same(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  return {};
}
function ipKey(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  return crypto.createHash('sha256').update('review-login:' + ip).digest('hex').slice(0, 32);
}
const recent = (list, windowMs, now) => (Array.isArray(list) ? list : []).filter(t => now - t < windowMs);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const wantId = process.env.REVIEW_LOGIN_ID || '';
  const wantPw = process.env.REVIEW_LOGIN_PASSWORD || '';
  if (!wantId || wantPw.length < 10) return res.status(404).json({ error: 'not_configured' });

  const body = readJson(req);
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const pw = typeof body.password === 'string' ? body.password : '';
  if (!id || !pw || id.length > 100 || pw.length > 200) return res.status(400).json({ error: 'bad_request' });

  try {
    const fs = getFirestore();
    const now = Date.now();
    const ipRef = fs.collection('auth_review_attempts').doc(ipKey(req));
    const allRef = fs.collection('auth_review_attempts').doc('_all');
    const [ipSnap, allSnap] = await Promise.all([ipRef.get(), allRef.get()]);
    const ipFails = recent(ipSnap.exists && ipSnap.data().fails, IP_WINDOW_MS, now);
    const allFails = recent(allSnap.exists && allSnap.data().fails, ALL_WINDOW_MS, now);
    if (ipFails.length >= IP_MAX || allFails.length >= ALL_MAX) return res.status(429).json({ error: 'too_many' });

    const ok = same(id, wantId) & same(pw, wantPw); // 둘 다 끝까지 비교
    if (!ok) {
      await Promise.all([
        ipRef.set({ fails: [...ipFails, now] }),
        allRef.set({ fails: [...allFails, now] }),
      ]);
      console.warn('[review-login] wrong id or password');
      return res.status(401).json({ error: 'invalid' });
    }

    initAdmin();
    const auth = admin.auth();
    try { await auth.getUser(REVIEW_UID); }
    catch (_) { await auth.createUser({ uid: REVIEW_UID, displayName: '김실장' }); }
    const token = await auth.createCustomToken(REVIEW_UID, { provider: 'review' });
    return res.status(200).json({ token });
  } catch (e) {
    console.warn('[review-login] failed:', e && e.code);
    return res.status(500).json({ error: 'failed' });
  }
};
