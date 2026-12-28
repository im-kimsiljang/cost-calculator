// 카카오 로그인 → Firebase 로그인 표(커스텀 토큰)
//
// GET /api/auth/kakao?return=/cal/        → 카카오 로그인 화면으로 보낸다 (state 쿠키를 심는다)
// GET /api/auth/kakao?return=/cal/&js=1   → state 만 JSON 으로 (웹 카카오 SDK 가 카카오톡 앱으로 로그인할 때)
// GET /api/auth/kakao?code=...&state=...  → 카카오가 돌려보낸 주소. 카카오에 확인한 뒤
//                                           /cal/#kakao_token=<Firebase 커스텀 토큰> 으로 돌려보낸다.
//
// - 토큰은 주소의 # 뒤에 붙인다: 서버 로그·Referer 에 남지 않는다.
// - Firebase 계정 uid 는 'kakao:<카카오 회원번호>'. 카카오가 확인한 이메일이 이미 다른 계정(구글 등)에 있으면
//   그 계정으로 로그인한다 (같은 사람으로 본다).
// - 계정을 합친 적이 있으면(api/auth/merge.js) kakao_links/<카카오 회원번호> = { uid } 에 적힌 계정으로 로그인한다.
// - 이메일·닉네임·토큰은 로그에 남기지 않는다.
//
//
// 아이폰 앱: GET /api/auth/kakao?return=/cal/&app=ios&pk=<앱이 만든 임의 키>
//   앱은 아이폰 기본 브라우저 창(SFSafariViewController)으로 연다. 로그인이 끝나면 앱 주소
//   com.kimsiljang.cal://kakao#d=<암호문> 으로 돌려보낸다. 토큰은 pk 로 암호화(AES-GCM)하므로
//   같은 앱 주소를 가로채는 다른 앱이 있어도 토큰을 읽을 수 없다 (pk 는 앱 메모리에만 있음).
//
// 아이폰 앱(카카오 SDK, 카카오톡 앱 로그인): POST /api/auth/kakao  {"accessToken": "<카카오 액세스 토큰>"}
//   → 이 토큰이 김실장 카카오 앱(KAKAO_APP_ID)에서 나온 것인지 카카오에 확인한 뒤 {"token": <Firebase 커스텀 토큰>}.
//
// 환경 변수: KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET (Sensitive), FIREBASE_SERVICE_ACCOUNT
const crypto = require('crypto');
const { admin, init: initAdmin, getFirestore } = require('../../lib/firebase-admin');

const SITE = 'https://www.kimsiljang.com';
const REDIRECT_URI = `${SITE}/api/auth/kakao`;
const STATE_COOKIE = 'ksj_kakao_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const KAKAO_APP_ID = Number(process.env.KAKAO_APP_ID || 1713155); // 카카오 개발자 콘솔의 앱 ID (공개 값)

// state = nonce.만료시각.돌아갈곳.서명 — 서버 비밀값으로 서명하므로, 카카오톡 앱을 거쳐 다른 창·브라우저로
// 돌아와 쿠키가 없어도 위조 여부를 확인할 수 있다. 쿠키가 남아 있으면 쿠키와도 맞춰 본다.
function stateKey() {
  return process.env.KAKAO_STATE_SECRET || process.env.KAKAO_CLIENT_SECRET || process.env.KAKAO_REST_API_KEY || '';
}
function sign(body) {
  return crypto.createHmac('sha256', stateKey()).update(body).digest('base64url');
}
function makeState(nonce, ret, pk) {
  let body = `${nonce}.${Date.now() + STATE_TTL_MS}.${Buffer.from(ret).toString('base64url')}`;
  if (pk) body += `.${pk}`;
  return `${body}.${sign(body)}`;
}
function readState(state) {
  const parts = String(state || '').split('.');
  if (parts.length !== 4 && parts.length !== 5) return null;
  const sig = parts.pop();
  const [nonce, exp, retB64, pk] = parts;
  const want = sign(parts.join('.'));
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(exp) > Date.now())) return { expired: true };
  let ret = '/cal/';
  try { ret = safeReturn(Buffer.from(retB64, 'base64url').toString()); } catch (_) {}
  return { nonce, ret, pk: pk || '' };
}

const APP_SCHEME = 'com.kimsiljang.cal://kakao';
function safePk(v) { const s = String(v || ''); return /^[\w-]{43}$/.test(s) ? s : ''; } // 32바이트 base64url
// 토큰을 앱 키로 암호화: iv.암호문(+태그)  (브라우저 WebCrypto AES-GCM 과 같은 형식)
function sealForApp(pk, text) {
  const key = crypto.createHash('sha256').update(Buffer.from(pk, 'base64url')).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(text, 'utf8'), c.final(), c.getAuthTag()]);
  return `${iv.toString('base64url')}.${ct.toString('base64url')}`;
}

// 로그인 뒤 돌아갈 곳은 김실장 앱(/cal/ 원가계산기, /alba/ 알바관리, /price/ 식자재 가격알림) 아래만 허용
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

function back(res, ret, hash, pk) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (pk) return backToApp(res, hash, pk);
  res.statusCode = 302;
  res.setHeader('Location', `${SITE}${safeReturn(ret)}#${hash}`);
  res.end();
}

// 아이폰 앱으로 돌려보내기: 앱 주소로 바로 넘기고, 막히면 누를 버튼을 보여 준다
function backToApp(res, hash, pk) {
  const m = /^kakao_token=(.+)$/.exec(hash);
  const frag = m ? `d=${sealForApp(pk, decodeURIComponent(m[1]))}` : hash;
  const url = `${APP_SCHEME}#${frag}`;
  const ok = !!m;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>김실장</title><style>body{font-family:-apple-system,sans-serif;text-align:center;padding:80px 24px;color:#1a1d29}
a{display:inline-block;margin-top:24px;padding:14px 28px;border-radius:12px;background:#3b5bfd;color:#fff;text-decoration:none;font-weight:700}</style></head>
<body><p>${ok ? '카카오 로그인이 끝났어요.' : '카카오 로그인을 마치지 못했어요.'}</p><a href="${url}">앱으로 돌아가기</a>
<script>location.replace(${JSON.stringify(url)});</script></body></html>`);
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

// 카카오 회원 정보 → Firebase 로그인 표
async function firebaseTokenFor(me) {
  const acct = me.kakao_account || {};
  const profile = acct.profile || {};
  const name = String(profile.nickname || '').slice(0, 40);
  const photo = /^https:\/\//.test(profile.profile_image_url || '') && !profile.is_default_image ? profile.profile_image_url : undefined;
  const email = acct.email && acct.is_email_valid && acct.is_email_verified ? String(acct.email).toLowerCase() : '';

  initAdmin();
  const auth = admin.auth();
  let uid = `kakao:${me.id}`;
  let exists = false;
  // 계정을 합쳐서 이 카카오 회원이 다른 계정으로 이어져 있으면 그 계정으로 (그 계정이 탈퇴했으면 무시)
  try {
    const link = await getFirestore().collection('kakao_links').doc(String(me.id)).get();
    const linked = link.exists && link.data().uid;
    if (linked) { await auth.getUser(linked); uid = linked; exists = true; }
  } catch (_) {}
  if (!exists) { try { await auth.getUser(uid); exists = true; } catch (_) {} }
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
  return auth.createCustomToken(uid, { provider: 'kakao' });
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  return {};
}

// 아이폰 앱: 카카오 SDK가 받은 액세스 토큰 → Firebase 로그인 표
async function appLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const body = await readJson(req);
  const access = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!access || access.length > 2000) return res.status(400).json({ error: 'bad_request' });
  try {
    // 다른 앱에서 받은 카카오 토큰으로 로그인하지 못하게, 이 토큰을 만든 앱이 김실장인지 확인
    const r = await fetch('https://kapi.kakao.com/v1/user/access_token_info', { headers: { Authorization: `Bearer ${access}` } });
    const info = await r.json().catch(() => ({}));
    if (!r.ok || Number(info.app_id) !== KAKAO_APP_ID) {
      console.warn('[kakao] app token rejected:', r.status, info.app_id === undefined ? 'no app_id' : 'other app');
      return res.status(401).json({ error: 'invalid_token' });
    }
    const me = await kakaoMe(access);
    if (Number(info.id) !== Number(me.id)) return res.status(401).json({ error: 'invalid_token' });
    return res.status(200).json({ token: await firebaseTokenFor(me) });
  } catch (e) {
    console.warn('[kakao] app login failed:', e && e.message, e && e.why);
    return res.status(500).json({ error: 'failed' });
  }
}

module.exports = async function handler(req, res) {
  if (req.method === 'POST') return appLogin(req, res);
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const q = req.query || {};
  if (!process.env.KAKAO_REST_API_KEY) return back(res, '/cal/', 'kakao_error=not_configured');

  // 1) 시작: 카카오 로그인 화면으로
  if (!q.code && !q.error) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const ret = safeReturn(q.return);
    const pk = q.app === 'ios' ? safePk(q.pk) : '';
    const state = makeState(nonce, ret, pk);
    res.setHeader('Set-Cookie', `${STATE_COOKIE}=${nonce}; Path=/api/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    res.setHeader('Cache-Control', 'no-store');
    // 웹 카카오 SDK(휴대폰·태블릿에서 카카오톡 앱을 바로 연다)용: 서명한 state 만 돌려주고, 로그인 화면은 SDK 가 연다
    if (q.js === '1') return res.status(200).json({ state, redirectUri: REDIRECT_URI });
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
  const pk = st && !st.expired ? safePk(st.pk) : '';
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  if (q.error) {
    // 사용자가 취소(access_denied)한 것만 '취소'로, 그 밖의 카카오 오류는 코드를 남기고 화면에도 알린다 (개인정보 없음)
    const code = String(q.error).replace(/[^\w\-]/g, '').slice(0, 40);
    if (code === 'access_denied') return back(res, ret, 'kakao_error=cancelled', pk);
    console.warn('[kakao] authorize error:', code, String(q.error_description || '').replace(/[^\w\s.:\-]/g, '').slice(0, 120));
    return back(res, ret, 'kakao_error=' + (code || 'unknown'), pk);
  }
  if (!st) { console.warn('[kakao] state: bad signature'); return back(res, ret, 'kakao_error=state'); }
  if (st.expired) { console.warn('[kakao] state: expired'); return back(res, ret, 'kakao_error=expired'); }
  const saved = readCookie(req, STATE_COOKIE);
  if (saved && saved !== st.nonce) console.warn('[kakao] state: cookie differs (다른 시도에서 돌아옴), 서명으로 통과');
  if (!saved) console.warn('[kakao] state: no cookie (다른 창·브라우저로 돌아옴), 서명으로 통과');

  try {
    const access = await kakaoToken(String(q.code));
    const me = await kakaoMe(access);
    const token = await firebaseTokenFor(me);
    return back(res, ret, `kakao_token=${encodeURIComponent(token)}`, pk);
  } catch (e) {
    console.warn('[kakao] login failed:', e && e.message, e && e.why);
    return back(res, ret, 'kakao_error=failed', pk);
  }
};
