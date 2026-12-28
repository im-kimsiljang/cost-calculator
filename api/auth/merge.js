// 계정 합치기 — 같은 휴대폰 번호를 적은 내 다른 계정과 하나로 합친다.
//
// POST /api/auth/merge   Authorization: Bearer <지금 로그인한 계정의 ID 토큰>
//   body { otherToken: <방금 로그인해서 확인한 다른 계정의 ID 토큰>, keep?: 'current' | 'other' }
//
// - 번호가 같다는 것만으로는 합치지 않는다: 두 계정 모두 토큰이 있어야 하고(둘 다 본인이 로그인),
//   다른 계정 토큰은 10분 안에 로그인한 것만 받는다. 두 계정에 저장된 번호가 같아야 한다.
// - 두 계정 모두 자료가 있는데 keep 이 없으면 { needChoice: true, current, other } (자료 요약)만 돌려준다 → 화면에서 고른 뒤 다시 부른다.
//   한쪽이 비어 있으면 묻지 않고 자료 있는 쪽을 남긴다. 자료는 섞지 않고, 안 남기는 쪽은 지운다.
// - 지워질 계정에 유효한 구독(원가계산기·알바관리)이 있으면 409.
// - 끝나면 { ok: true, kept: 'current'|'other', token? } — kept 가 'other' 면 그 계정의 로그인 표(token)로 다시 로그인한다.
// 순서와 실제 처리는 lib/account-merge.js 의 mergeAccounts. 이메일·번호·계정 번호는 로그에 남기지 않는다.
const { admin, init: initAdmin, verifyIdToken, getFirestore } = require('../../lib/firebase-admin');
const { mergeAccounts } = require('../../lib/account-merge');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: '로그인이 필요해요.' });
  const body = (req.body && typeof req.body === 'object') ? req.body : (() => { try { return JSON.parse(req.body || '{}'); } catch (_) { return {}; } })();
  const otherToken = typeof body.otherToken === 'string' ? body.otherToken : '';
  if (!otherToken || otherToken.length > 5000) return res.status(400).json({ error: 'bad_request' });
  let me, other;
  try { me = await verifyIdToken(m[1]); }
  catch (_) { return res.status(401).json({ error: '로그인이 만료됐어요. 다시 로그인해 주세요.' }); }
  try { other = await verifyIdToken(otherToken); }
  catch (_) { return res.status(401).json({ error: '다른 계정 확인이 만료됐어요. 다시 로그인해 주세요.', code: 'LOGIN_TOO_OLD' }); }

  try {
    initAdmin();
    const auth = admin.auth();
    const out = await mergeAccounts({ db: getFirestore(), auth }, {
      currentUid: me.uid, otherUid: other.uid, otherAuthTime: Number(other.auth_time) * 1000,
      keep: body.keep === 'current' || body.keep === 'other' ? body.keep : undefined,
    });
    if (out.needChoice) return res.status(200).json(out);
    const done = { ok: true, kept: out.kept };
    // 다른 계정을 남겼으면 그 계정으로 다시 로그인할 표를 준다 (카카오로 확인했으면 카카오 표시를 이어 간다)
    if (out.kept === 'other') done.token = await auth.createCustomToken(out.keepUid, other.provider === 'kakao' ? { provider: 'kakao' } : undefined);
    return res.status(200).json(done);
  } catch (e) {
    if (e && e.status && e.status < 500) return res.status(e.status).json({ error: e.message, code: e.code });
    if (!(e && e.code === 'MERGE_FAILED')) console.warn('[merge] failed:', e && e.code);
    return res.status(500).json({ error: '합치는 중에 문제가 생겼어요. 다시 시도해 주세요.', code: 'MERGE_FAILED' });
  }
};
