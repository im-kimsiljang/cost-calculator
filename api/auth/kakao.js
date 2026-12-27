// 카카오 로그인 → Firebase 로그인 표(커스텀 토큰)
//
// GET /api/auth/kakao?return=/cal/        → 카카오 로그인 화면으로 보낸다 (state 쿠키를 심는다)
// GET /api/auth/kakao?code=...&state=...  → 카카오가 돌려보낸 주소. 카카오에 확인한 뒤
//                                           /cal/#kakao_token=<Firebase 커스텀 토큰> 으로 돌려보낸다.
//
// - 토큰은 주소의 # 뒤에 붙인다: 서버 로그·Referer 에 남지 않는다.
// - Firebase 계정 uid 는 'kakao:<카카오 회원번호>'. 카카오가 확인한 이메일이 이미 다른 계정(구글 등)에 있으면
//   그 계정으로 로그인한다 (같은 사람으로 본다).
// - 이메일·닉네임·토큰은 로그에 남기지 않는다.
//
// 환경 변수: KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET (Sensitive), FIREBASE_SERVICE_ACCOUNT
const crypto = require('crypto');
const { admin, init: initAdmin } = require('../../lib/firebase-admin');

const SITE = 'https://www.kimsiljang.com';
const REDIRECT_URI = `${SITE}/api/auth/kakao`;
const STATE_COOKIE = 'ksj_kakao_state';
const STATE_TTL_MS = 10 * 60 * 1000;

// state = nonce.만료시각.돌아갈곳.서명 — 서버 비밀값으로 서명하므로, 카카오톡 앱을 거쳐 다른 창·브라우저로
// 돌아와 쿠키가 없어도 위조 여부를 확인할 수 있다. 쿠키가 남아 있으면 쿠키와도 맞춰 본다.
function stateKey() {
  return process.env.KAKAO_STATE_SECRET || process.env.KAKAO_CLIENT_SECRET || process.env.KAKAO_REST_API_KEY || '';
}
function sign(body) {
  return crypto.createHmac('sha256', stateKey()).update(body).digest('base64url');
}
function makeState(nonce, ret) {
  const body = `${nonce}.${Date.now() + STATE_TTL_MS}.${Buffer.from(ret).toString('base64url')}`;
  return `${body}.${sign(body)}`;
}
function readState(state) {
  const parts = String(state || '').split('.');
  if (parts.length !== 4) return null;
  const [nonce, exp, retB64, sig] = parts;
  const want = sign(`${nonce}.${exp}.${retB64}`);
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(exp) > Date.now())) return { expired: true };
  let ret = '/cal/';
  try { ret = safeReturn(Buffer.from(retB64, 'base64url').toString()); } catch (_) {}
  return { nonce, ret };
}

// 로그인 뒤 돌아갈 곳은 김실장 앱(/cal/ 원가 계산기, /alba/ 알바 관리, /price/ 식자재 가격 알림) 아래만 허용
// (다른 사이트로 보내는 데 쓰이지 않게)
function safeReturn(v) {
  const s = String(v || '');
  return /^\/(cal|alba|price)\/[\w\-./?=&%]*$/.test(s) && !s.includes('//') ? s : '/cal/';
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function back(res, ret, hash) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.statusCode = 302;
  res.setHeader('Location', `${SITE}${safeReturn(ret)}#${hash}`);
  res.end();
}

async function kakaoToken(code) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: process.env.KAKAO_REST_API_KEY,
    redirect_uri: REDIRECT_URI,
    code,
  });
  if (process.env.KAKAO_CLIENT_SECRET) body.set('client_secret', process.env.KAKAO_CLIENT_SECRET);
  const r = await fetch('https://kauth.kakao.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error('kakao_token'), { why: j.error_code || j.error || r.status });
  return j.access_token;
}

async function kakaoMe(accessToken) {
  const r = await fetch('https://kapi.kakao.com/v2/user/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw Object.assign(new Error('kakao_me'), { why: j.code || r.status });
  return j;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const q = req.query || {};
  if (!process.env.KAKAO_REST_API_KEY) return back(res, '/cal/', 'kakao_error=not_configured');

  // 1) 시작: 카카오 로그인 화면으로
  if (!q.code && !q.error) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const ret = safeReturn(q.return);
    const state = makeState(nonce, ret);
    res.setHeader('Set-Cookie', `${STATE_COOKIE}=${nonce}; Path=/api/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    res.setHeader('Cache-Control', 'no-store');
    const url = new URL('https://kauth.kakao.com/oauth/authorize');
    url.searchParams.set('client_id', process.env.KAKAO_REST_API_KEY);
    url.searchParams.set('redirect_uri', REDIRECT_URI);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    res.statusCode = 302;
    res.setHeader('Location', url.toString());
    return res.end();
  }

  // 2) 카카오가 돌려보냄
  const st = readState(q.state);
  const ret = st && st.ret ? st.ret : '/cal/';
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  if (q.error) return back(res, ret, 'kakao_error=cancelled');
  if (!st) { console.warn('[kakao] state: bad signature'); return back(res, ret, 'kakao_error=state'); }
  if (st.expired) { console.warn('[kakao] state: expired'); return back(res, ret, 'kakao_error=expired'); }
  const saved = readCookie(req, STATE_COOKIE);
  if (saved && saved !== st.nonce) console.warn('[kakao] state: cookie differs (다른 시도에서 돌아옴), 서명으로 통과');
  if (!saved) console.warn('[kakao] state: no cookie (다른 창·브라우저로 돌아옴), 서명으로 통과');

  try {
    const access = await kakaoToken(String(q.code));
    const me = await kakaoMe(access);
    const acct = me.kakao_account || {};
    const profile = acct.profile || {};
    const name = String(profile.nickname || '').slice(0, 40);
    const photo = /^https:\/\//.test(profile.profile_image_url || '') && !profile.is_default_image ? profile.profile_image_url : undefined;
    const email = acct.email && acct.is_email_valid && acct.is_email_verified ? String(acct.email).toLowerCase() : '';

    initAdmin();
    const auth = admin.auth();
    let uid = `kakao:${me.id}`;
    let exists = false;
    try { await auth.getUser(uid); exists = true; } catch (_) {}
    if (!exists && email) {
      // 같은 이메일로 이미 가입한 계정(구글·애플)이 있으면 그 계정으로
      try { uid = (await auth.getUserByEmail(email)).uid; exists = true; } catch (_) {}
    }
    if (!exists) {
      const create = { uid, displayName: name || undefined, photoURL: photo };
      if (email) { create.email = email; create.emailVerified = true; }
      try { await auth.createUser(create); }
      catch (e) {
        // 이메일이 겹치는 등으로 실패하면 이메일 없이 만든다
        if (create.email) { delete create.email; delete create.emailVerified; await auth.createUser(create); }
        else throw e;
      }
    }
    const token = await auth.createCustomToken(uid, { provider: 'kakao' });
    return back(res, ret, `kakao_token=${encodeURIComponent(token)}`);
  } catch (e) {
    console.warn('[kakao] login failed:', e && e.message, e && e.why);
    return back(res, ret, 'kakao_error=failed');
  }
};
