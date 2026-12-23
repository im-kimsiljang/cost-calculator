// 어드민 API 공통: 요청자가 "비밀번호 변경까지 마친" 관리자인지 확인
const { verifyIdToken, getFirestore } = require('./firebase-admin');

// 임시 비밀번호 = 휴대폰 번호 뒷자리 4자리 + 고정 문자 (Firebase 최소 6자)
const TEMP_PW_SUFFIX = 'ksj';
const tempPasswordFor = phone => String(phone).replace(/\D/g, '').slice(-4) + TEMP_PW_SUFFIX;

async function getCaller(req) {
  const h = req.headers.authorization || '';
  const idToken = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!idToken) { const e = new Error('No auth token'); e.status = 401; throw e; }
  let decoded;
  try { decoded = await verifyIdToken(idToken); }
  catch (_) { const e = new Error('로그인이 만료됐어요. 다시 로그인해 주세요.'); e.status = 401; throw e; }
  const email = (decoded.email || '').toLowerCase();
  const db = getFirestore();
  const snap = email ? await db.collection('admins').doc(email).get() : null;
  return { decoded, email, db, adminDoc: snap && snap.exists ? snap.data() : null };
}

async function requireActiveAdmin(req) {
  const c = await getCaller(req);
  if (!c.decoded.email_verified || !c.adminDoc) { const e = new Error('관리자가 아니에요.'); e.status = 403; throw e; }
  if (c.adminDoc.mustChangePassword) { const e = new Error('먼저 비밀번호를 바꿔 주세요.'); e.status = 403; throw e; }
  return c;
}

module.exports = { getCaller, requireActiveAdmin, tempPasswordFor };
