// 김실장 공통 가게 정보 — 원가 계산기·알바 관리·식자재 가격 알림이 같은 가게 정보를 쓴다.
// 원본은 원가 계산기 계정 문서(users/{uid})의 store 칸. 예전 데이터는 원가 계산기 storeInfo → 가격 알림 store 순서로 채워 준다.
//
// GET  /api/auth/store  Authorization: Bearer <Firebase ID 토큰> → { store: {...} | null, profile: { name, photo } }
//   profile = 원가 계산기에서 정한 별명·사진 (상단 '○○ 사장님' 표시를 세 서비스가 똑같이 쓰려고)
// POST /api/auth/store  body { store: { name, address, detail, sido, sigungu, zonecode, category, owner, phone }, app }
//   → 보낸 칸만 바꾼다(merge). 가게 이름·주소는 로그에 남기지 않는다.
const { verifyIdToken, getFirestore } = require('../../lib/firebase-admin');

const LIMITS = { name: 40, address: 120, detail: 60, sido: 20, sigungu: 30, zonecode: 10, category: 30, owner: 20, phone: 20 };
const APPS = ['cal', 'alba', 'price'];

function clean(src) {
  const out = {};
  for (const [k, max] of Object.entries(LIMITS)) {
    if (src && src[k] !== undefined && src[k] !== null) out[k] = String(src[k]).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  }
  return out;
}

async function readUser(fs, uid) {
  const snap = await fs.collection('users').doc(uid).get();
  return snap.exists ? snap.data() : {};
}
function profileOf(d) {
  const u = (d.data && d.data.user) || {};
  const name = String(u.nickname || (u.name !== '사장님' ? u.name : '') || '').slice(0, 30);
  const photo = String(u.profilePhoto || '').startsWith('https://') ? String(u.profilePhoto).slice(0, 500) : '';
  return { name, photo };
}
async function readStore(fs, uid, pre) {
  const d = pre || await readUser(fs, uid);
  if (d.store && (d.store.name || d.store.address)) return d.store;
  const si = d.data && d.data.storeInfo;
  if (si && (si.name || si.address)) return { name: si.name || '', address: si.address || '', from: 'cal' };
  try {
    const w = await fs.collection('priceWatches').doc(uid).get();
    const ps = w.exists && w.data().store;
    if (ps && !ps.skipped && (ps.name || ps.address)) return { ...clean(ps), from: 'price' };
  } catch (_) {}
  return null;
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
    const fs = getFirestore();
    if (req.method === 'GET') {
      const d = await readUser(fs, uid);
      return res.status(200).json({ store: await readStore(fs, uid, d), profile: profileOf(d) });
    }
    const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch (_) { return {}; } })();
    const patch = clean(body.store || {});
    if (!Object.keys(patch).length) return res.status(400).json({ error: 'bad_request' });
    const app = APPS.includes(body.app) ? body.app : 'cal';
    // 공통 칸이 아직 없으면 지금 보이는 값(원가 계산기·가격 알림에서 가져온 값)을 바탕으로 처음 만든다
    const cur = await readStore(fs, uid);
    const base = cur && cur.from ? clean(cur) : {};
    await fs.collection('users').doc(uid).set({ store: { ...base, ...patch, updatedAt: Date.now(), by: app } }, { merge: true });
    return res.status(200).json({ store: await readStore(fs, uid) });
  } catch (e) {
    console.warn('[store] failed:', e && e.code);
    return res.status(500).json({ error: 'failed' });
  }
};
