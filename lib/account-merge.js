// 휴대폰 번호(선택)로 내 다른 계정을 찾아 하나로 합치기 — 계산만 하는 부분 (서버: api/auth/phone.js, api/auth/merge.js)
//
// 번호가 같다는 것만으로는 합치지 않는다. 다른 계정으로 그 자리에서 한 번 로그인(본인 확인)해야 한다.
// 번호는 phones/{uid} (서버만 읽고 쓰는 곳, Firestore 규칙 없음)에 둔다.

const CHANGE_LIMIT = 5;                    // 하루에 번호를 바꿀 수 있는 횟수 (남의 번호 찔러보기 줄이기)
const CHANGE_WINDOW_MS = 24 * 60 * 60 * 1000;
const FRESH_LOGIN_MS = 10 * 60 * 1000;     // 본인 확인 로그인은 10분 안에 한 것만 인정

const ms = (v) => (v ? new Date(v).getTime() || 0 : 0);

// '010-1234-5678', '+82 10 1234 5678' → '01012345678'. 빈 값은 ''(지우기), 010 번호가 아니면 null.
function normalizePhone(v) {
  let d = String(v == null ? '' : v).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('82')) d = '0' + d.slice(2);
  return /^010\d{8}$/.test(d) ? d : null;
}
const formatPhone = (p) => (p ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : '');

// 번호 바꾸기 횟수 제한: changes = 지난 변경 시각들(ms). 돌려주는 changes 를 그대로 저장한다.
function allowChange(changes, now) {
  const recent = (Array.isArray(changes) ? changes : []).filter((t) => now - t < CHANGE_WINDOW_MS);
  if (recent.length >= CHANGE_LIMIT) return { ok: false, changes: recent };
  return { ok: true, changes: [...recent, now] };
}

// 유효한 구독인지 (원가계산기: users/{uid}.data.subscription, 알바관리: subscriptions/{uid})
const calSubActive = (sub, now) => !!sub && sub.plan === 'premium' && ms(sub.expiresAt) > now;
const albaSubActive = (sub, now) => !!sub && sub.status === 'active' && ms(sub.expiresAt) > now;

// 계정 하나의 자료 요약. user = users/{uid} 문서, watch = priceWatches/{uid} 문서, albaSub = subscriptions/{uid} 문서 (없으면 null)
function summarize({ user, watch, albaSub }, now) {
  const u = user || {}, d = u.data || {};
  const menus = Array.isArray(d.menus) ? d.menus.length : 0;
  const ingredients = Array.isArray(d.ingredients) ? d.ingredients.length : 0;
  const watches = watch && watch.items ? Object.keys(watch.items).length : 0;
  const store = String((u.store && u.store.name) || (d.storeInfo && d.storeInfo.name) || '').slice(0, 40);
  const lastUsed = Math.max(ms(u.updatedAt), ms(watch && watch.updatedAt)) || 0;
  const subscribed = calSubActive(d.subscription, now) || albaSubActive(albaSub, now);
  return { store, menus, ingredients, watches, lastUsed, subscribed, empty: !(menus || ingredients || watches || subscribed) };
}

// 계정에 붙은 로그인 방법. user = Firebase Auth 사용자, kakaoLinked = 이 계정으로 이어진 카카오 연결이 있는지
function methodsOf(user, kakaoLinked = false) {
  const out = [];
  const ids = ((user && user.providerData) || []).map((p) => p && p.providerId);
  if (String((user && user.uid) || '').startsWith('kakao:') || kakaoLinked) out.push('kakao');
  if (ids.includes('google.com')) out.push('google');
  if (ids.includes('apple.com')) out.push('apple');
  return out;
}

// 합쳐도 되는지, 어느 쪽을 남길지.
//   current / other = { uid, phone, summary, methods }   keep = 'current' | 'other' | undefined
//   otherAuthTime = 다른 계정으로 로그인한 때(ms)
// 돌려주는 값: { keep } | { needChoice: true } | { error: { status, code, message } }
function decideMerge({ current, other, keep, otherAuthTime, now }) {
  const err = (status, code, message) => ({ error: { status, code, message } });
  if (!current.uid || !other.uid || current.uid === other.uid) return err(400, 'SAME_ACCOUNT', '같은 계정이에요. 다른 계정으로 로그인해 주세요.');
  if (!(now - otherAuthTime < FRESH_LOGIN_MS) || otherAuthTime > now + 60000) return err(401, 'LOGIN_TOO_OLD', '확인한 지 오래됐어요. 다시 로그인해 주세요.');
  if (!current.phone || current.phone !== other.phone) return err(403, 'PHONE_MISMATCH', '두 계정의 휴대폰 번호가 달라서 합칠 수 없어요.');
  // 구글끼리·애플끼리는 한 계정에 둘을 붙일 수 없다
  const clash = ['google', 'apple'].find((m) => current.methods.includes(m) && other.methods.includes(m));
  if (clash) return err(409, 'SAME_METHOD', '두 계정의 로그인 방법이 같아서 합칠 수 없어요.');

  const a = current.summary, b = other.summary;
  let pick;
  if (a.empty || b.empty) pick = a.empty && !b.empty ? 'other' : 'current'; // 한쪽이 비어 있으면 자료 있는 쪽
  else if (keep === 'current' || keep === 'other') pick = keep;
  else return { needChoice: true };
  const drop = pick === 'current' ? b : a;
  if (drop.subscribed) return err(409, 'SUBSCRIBED', '지워질 계정에 이용 중인 구독이 있어요. 구독이 있는 계정을 남기거나, 구독을 먼저 정리해 주세요.');
  return { keep: pick };
}

// 화면에 보여 줄 요약 (이름·이메일·uid 는 넣지 않는다)
const publicSummary = ({ store, menus, ingredients, watches, lastUsed, subscribed }) => ({ store, menus, ingredients, watches, lastUsed, subscribed });

// 두 계정을 하나로 합친다. db = Firestore(Admin), auth = Firebase Auth(Admin) — 테스트에서는 가짜를 넣는다.
//   순서: 확인(번호·구독) → 로그인 방법 옮기기 → 지울 계정의 자료 삭제(맨 마지막). 중간에 실패하면 어디까지 했는지만 로그에 남긴다.
//   커뮤니티 글·결제 기록·탈퇴 통계(deleted_users)는 건드리지 않는다 (합치기는 탈퇴로 세지 않는다).
// 돌려주는 값: { needChoice: true, current, other } (어느 쪽을 남길지 골라야 함) 또는 { kept: 'current'|'other', keepUid }
async function mergeAccounts({ db, auth }, { currentUid, otherUid, otherAuthTime, keep }, now = Date.now()) {
  const fail = (e) => Object.assign(new Error(e.message), { status: e.status, code: e.code });
  const data = (snap) => (snap.exists ? snap.data() : null);
  const load = async (uid) => {
    const [phone, user, watch, albaSub, links, authUser] = await Promise.all([
      db.collection('phones').doc(uid).get(), db.collection('users').doc(uid).get(),
      db.collection('priceWatches').doc(uid).get(), db.collection('subscriptions').doc(uid).get(),
      db.collection('kakao_links').where('uid', '==', uid).get(),
      auth.getUser(uid).catch(() => null), // 앞선 시도에서 이미 지워졌을 수 있다
    ]);
    return {
      uid, authUser, kakaoIds: links.docs.map((d) => d.id),
      phone: (data(phone) || {}).phone || '',
      summary: summarize({ user: data(user), watch: data(watch), albaSub: data(albaSub) }, now),
      methods: methodsOf(authUser || { uid }, links.size > 0),
    };
  };
  if (!currentUid || currentUid === otherUid) throw fail({ status: 400, code: 'SAME_ACCOUNT', message: '같은 계정이에요. 다른 계정으로 로그인해 주세요.' });
  const [current, other] = await Promise.all([load(currentUid), load(otherUid)]);
  const d = decideMerge({ current, other, keep, otherAuthTime, now });
  if (d.error) throw fail(d.error);
  if (d.needChoice) return { needChoice: true, current: publicSummary(current.summary), other: publicSummary(other.summary) };

  const [keepAcc, dropAcc] = d.keep === 'current' ? [current, other] : [other, current];
  const keepUid = keepAcc.uid, dropUid = dropAcc.uid;
  let step = 'kakao';
  try {
    // 1) 카카오: 지울 계정으로 들어오던 카카오 회원번호를 남길 계정으로 잇는다 (api/auth/kakao.js 가 로그인 때 먼저 본다)
    const kakaoIds = new Set(dropAcc.kakaoIds);
    if (dropUid.startsWith('kakao:')) kakaoIds.add(dropUid.slice(6));
    for (const id of kakaoIds) await db.collection('kakao_links').doc(id).set({ uid: keepUid, at: new Date(now).toISOString() });

    // 2) 구글·애플: 지울 계정을 지워야 그 로그인 방법을 남길 계정에 붙일 수 있다
    step = 'auth';
    const providers = ((dropAcc.authUser && dropAcc.authUser.providerData) || [])
      .filter((p) => p && (p.providerId === 'google.com' || p.providerId === 'apple.com'));
    if (dropAcc.authUser) await auth.deleteUser(dropUid);
    step = 'link';
    for (const p of providers) {
      const link = { providerId: p.providerId, uid: p.uid };
      if (p.email) link.email = p.email;
      if (p.displayName) link.displayName = p.displayName;
      await auth.updateUser(keepUid, { providerToLink: link });
    }

    // 3) 지울 계정의 자료 (탈퇴와 같은 범위: 원가계산기 자료·영수증 사진, 가격알림 찜·알림, 휴대폰 번호)
    step = 'data';
    const userRef = db.collection('users').doc(dropUid);
    for (const r of await userRef.collection('receipts').listDocuments()) await r.delete();
    await userRef.delete();
    for (const c of ['priceWatches', 'pricePush', 'phones']) await db.collection(c).doc(dropUid).delete();
  } catch (e) {
    console.warn('[merge] failed at', step, e && e.code); // 개인정보 없이 단계만
    throw Object.assign(new Error('합치는 중에 문제가 생겼어요. 다시 시도해 주세요.'), { status: 500, code: 'MERGE_FAILED', step });
  }
  return { kept: d.keep, keepUid };
}

module.exports = {
  CHANGE_LIMIT, FRESH_LOGIN_MS,
  normalizePhone, formatPhone, allowChange, calSubActive, albaSubActive, summarize, methodsOf, decideMerge, publicSummary, mergeAccounts,
};
