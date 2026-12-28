// node test/account-merge.test.js — Firebase 없이 가짜로 휴대폰 번호·계정 합치기를 검증
const assert = require('node:assert/strict');
const M = require('../lib/account-merge');

// ── 가짜 Firestore·Auth (필요한 기능만) ──
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(structuredClone(seed)));
  const ref = (p) => ({
    path: p, id: p.split('/').at(-1),
    get: async () => ({ id: p.split('/').at(-1), exists: store.has(p), data: () => structuredClone(store.get(p)), ref: ref(p) }),
    set: async (d) => { store.set(p, structuredClone(d)); },
    delete: async () => { if (db.failDelete) throw Object.assign(new Error('x'), { code: 'unavailable' }); store.delete(p); },
    collection: (c) => col(`${p}/${c}`),
  });
  const col = (c) => ({
    doc: (id) => ref(`${c}/${id}`),
    listDocuments: async () => [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(ref),
    where: (f, _op, v) => ({ get: async () => {
      const docs = [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === 2 && store.get(k)[f] === v).map((k) => ({ id: k.split('/')[1], ref: ref(k) }));
      return { docs, size: docs.length };
    } }),
  });
  const db = { store, has: (p) => store.has(p), at: (p) => store.get(p), collection: col, failDelete: false };
  return db;
}
function fakeAuth(users) {
  const map = new Map(Object.entries(structuredClone(users)));
  return {
    map, failLink: false,
    getUser: async (uid) => { if (!map.has(uid)) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return { uid, providerData: map.get(uid) }; },
    deleteUser: async (uid) => { map.delete(uid); },
    updateUser: async function (uid, { providerToLink }) {
      if (this.failLink) throw Object.assign(new Error('x'), { code: 'auth/internal-error' });
      map.get(uid).push({ providerId: providerToLink.providerId, uid: providerToLink.uid });
    },
  };
}

const DAY = 86400000;
const NOW = new Date('2027-01-10T00:00:00Z').getTime();
const PHONE = '01012345678';
const calData = (menus, extra = {}) => ({ data: { menus: Array(menus).fill({}), ingredients: [{}], storeInfo: { name: '김실장 베이커리' }, ...extra }, updatedAt: '2027-01-05T00:00:00.000Z' });
const premium = (days) => ({ subscription: { plan: 'premium', expiresAt: new Date(NOW + days * DAY).toISOString() } });
// g1 = 구글 계정, kakao:7 = 카카오 계정, 둘 다 같은 번호
const world = (over = {}) => ({
  db: fakeDb({ 'phones/g1': { phone: PHONE }, 'phones/kakao:7': { phone: PHONE }, ...over }),
  auth: fakeAuth({ g1: [{ providerId: 'google.com', uid: 'G-1', email: 'a@b.c' }], 'kakao:7': [] }),
});
const run = (w, currentUid, otherUid, keep, ago = 60000) => M.mergeAccounts(w, { currentUid, otherUid, otherAuthTime: NOW - ago, keep }, NOW);
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code} ${e.message}`));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('번호 정리: 010 번호만 받고, 빈 값은 지우기', () => {
  assert.equal(M.normalizePhone('010-1234-5678'), PHONE);
  assert.equal(M.normalizePhone(' 010 1234 5678 '), PHONE);
  assert.equal(M.normalizePhone('+82 10-1234-5678'), PHONE);
  assert.equal(M.normalizePhone(''), ''); assert.equal(M.normalizePhone(null), ''); assert.equal(M.normalizePhone(' - '), '');
  for (const bad of ['011-123-4567', '010-1234-567', '010-1234-56789', '02-123-4567', 'abc1']) assert.equal(M.normalizePhone(bad), null, bad);
  assert.equal(M.formatPhone(PHONE), '010-1234-5678'); assert.equal(M.formatPhone(''), '');
});

test('번호 바꾸기는 하루 5번까지', () => {
  let changes = [];
  for (let i = 0; i < 5; i++) { const r = M.allowChange(changes, NOW + i); assert.ok(r.ok); changes = r.changes; }
  assert.equal(M.allowChange(changes, NOW + 10).ok, false);
  const next = M.allowChange(changes, NOW + DAY); // 하루 지나면 가장 오래된 것이 빠진다
  assert.ok(next.ok); assert.equal(next.changes.length, 5);
  assert.ok(M.allowChange(undefined, NOW).ok);
});

test('구독이 유효한지: 원가계산기는 premium + 남은 기간, 알바관리는 active + 남은 기간', () => {
  assert.ok(M.calSubActive(premium(3).subscription, NOW));
  assert.ok(!M.calSubActive(premium(-1).subscription, NOW));
  assert.ok(!M.calSubActive({ plan: 'free', expiresAt: new Date(NOW + DAY).toISOString() }, NOW));
  assert.ok(!M.calSubActive(null, NOW));
  assert.ok(M.albaSubActive({ status: 'active', expiresAt: new Date(NOW + DAY).toISOString() }, NOW));
  assert.ok(!M.albaSubActive({ status: 'ended', expiresAt: new Date(NOW + DAY).toISOString() }, NOW));
  assert.ok(!M.albaSubActive({ status: 'active', expiresAt: new Date(NOW - DAY).toISOString() }, NOW));
});

test('자료 요약과 로그인 방법', () => {
  const s = M.summarize({ user: calData(3), watch: { items: { a: 1, b: 1 }, updatedAt: NOW }, albaSub: null }, NOW);
  assert.deepEqual([s.store, s.menus, s.ingredients, s.watches, s.subscribed, s.empty], ['김실장 베이커리', 3, 1, 2, false, false]);
  assert.equal(s.lastUsed, NOW);
  assert.ok(M.summarize({ user: { agreements: {} }, watch: null, albaSub: null }, NOW).empty);
  assert.ok(M.summarize({ user: null }, NOW).empty);
  assert.ok(!M.summarize({ user: null, albaSub: { status: 'active', expiresAt: new Date(NOW + DAY).toISOString() } }, NOW).empty); // 구독만 있어도 빈 계정이 아니다
  assert.ok(!('uid' in M.publicSummary(s)) && !('empty' in M.publicSummary(s)));
  assert.deepEqual(M.methodsOf({ uid: 'kakao:7', providerData: [] }), ['kakao']);
  assert.deepEqual(M.methodsOf({ uid: 'g1', providerData: [{ providerId: 'google.com' }, { providerId: 'apple.com' }] }), ['google', 'apple']);
  assert.deepEqual(M.methodsOf({ uid: 'g1', providerData: [{ providerId: 'google.com' }] }, true), ['kakao', 'google']);
});

test('번호가 다르거나 없으면 합치지 않는다 (남의 번호를 적어도 그 계정으로 로그인하지 못하면 소용없다)', async () => {
  await rejects(run(world({ 'phones/kakao:7': { phone: '01099998888' } }), 'g1', 'kakao:7'), 'PHONE_MISMATCH');
  await rejects(run(world({ 'phones/kakao:7': { phone: '' }, 'phones/g1': { phone: '' } }), 'g1', 'kakao:7'), 'PHONE_MISMATCH');
  const w = world(); w.db.store.delete('phones/g1');
  await rejects(run(w, 'g1', 'kakao:7'), 'PHONE_MISMATCH');
});

test('같은 계정이거나, 다른 계정 로그인이 10분을 넘겼으면 거절', async () => {
  await rejects(run(world(), 'g1', 'g1'), 'SAME_ACCOUNT');
  await rejects(run(world(), 'g1', 'kakao:7', undefined, 11 * 60000), 'LOGIN_TOO_OLD');
  await rejects(M.mergeAccounts(world(), { currentUid: 'g1', otherUid: 'kakao:7', otherAuthTime: NaN }, NOW), 'LOGIN_TOO_OLD');
});

test('한쪽이 비어 있으면 묻지 않고 자료 있는 쪽을 남긴다 — 지금 계정(구글)에 자료', async () => {
  const w = world({ 'users/g1': calData(2), 'users/kakao:7': { agreements: {} }, 'priceWatches/kakao:7': { items: {} } });
  const r = await run(w, 'g1', 'kakao:7');
  assert.deepEqual(r, { kept: 'current', keepUid: 'g1' });
  assert.deepEqual(w.db.at('kakao_links/7').uid, 'g1'); // 카카오로 로그인해도 구글 계정으로
  assert.ok(!w.auth.map.has('kakao:7') && w.auth.map.has('g1'));
  assert.ok(!w.db.has('users/kakao:7') && !w.db.has('phones/kakao:7') && !w.db.has('priceWatches/kakao:7'));
  assert.equal(w.db.at('users/g1').data.menus.length, 2); assert.equal(w.db.at('phones/g1').phone, PHONE);
  assert.ok(!w.db.has('deleted_users/kakao:7')); // 탈퇴로 세지 않는다
});

test('한쪽이 비어 있으면 — 다른 계정(카카오)에 자료: 구글 로그인을 카카오 계정에 붙이고 영수증 사진까지 지운다', async () => {
  const w = world({ 'users/g1': { agreements: {} }, 'users/g1/receipts/r1': { photo: 'x' }, 'users/kakao:7': calData(4), 'pricePush/g1': { subs: [] } });
  const r = await run(w, 'g1', 'kakao:7');
  assert.deepEqual(r, { kept: 'other', keepUid: 'kakao:7' });
  assert.ok(!w.auth.map.has('g1'));
  assert.deepEqual(w.auth.map.get('kakao:7'), [{ providerId: 'google.com', uid: 'G-1' }]);
  assert.ok(!w.db.has('users/g1') && !w.db.has('users/g1/receipts/r1') && !w.db.has('pricePush/g1') && !w.db.has('phones/g1'));
  assert.equal(w.db.at('users/kakao:7').data.menus.length, 4);
  assert.ok(!w.db.has('kakao_links/7'));
});

test('둘 다 자료가 있으면 고르기 전에는 아무것도 지우지 않고 요약만 준다 (이름·이메일·계정 번호 없음)', async () => {
  const w = world({ 'users/g1': calData(2), 'users/kakao:7': calData(5) });
  const before = JSON.stringify([...w.db.store]);
  const r = await run(w, 'g1', 'kakao:7');
  assert.equal(r.needChoice, true);
  assert.deepEqual([r.current.menus, r.other.menus, r.other.store], [2, 5, '김실장 베이커리']);
  assert.ok(!/g1|kakao:7|a@b\.c/.test(JSON.stringify(r)));
  assert.equal(JSON.stringify([...w.db.store]), before); assert.equal(w.auth.map.size, 2);
  const done = await run(w, 'g1', 'kakao:7', 'other');
  assert.deepEqual(done, { kept: 'other', keepUid: 'kakao:7' });
  assert.ok(!w.db.has('users/g1')); assert.equal(w.db.at('users/kakao:7').data.menus.length, 5); // 섞지 않는다
});

test('지워질 계정에 유효한 구독이 있으면 막고 아무것도 바꾸지 않는다 (원가계산기·알바관리)', async () => {
  const cal = world({ 'users/g1': calData(2), 'users/kakao:7': calData(1, premium(10)) });
  await rejects(run(cal, 'g1', 'kakao:7', 'current'), 'SUBSCRIBED');
  assert.ok(cal.db.has('users/kakao:7') && cal.auth.map.has('kakao:7') && !cal.db.has('kakao_links/7'));
  assert.deepEqual(await run(cal, 'g1', 'kakao:7', 'other'), { kept: 'other', keepUid: 'kakao:7' }); // 구독 있는 쪽을 남기면 된다

  // 자료는 없고 알바관리 구독만 있는 계정: 빈 계정으로 보지 않고 고르게 한다
  const alba = world({ 'users/g1': calData(2), 'subscriptions/kakao:7': { status: 'active', expiresAt: new Date(NOW + DAY).toISOString() } });
  assert.equal((await run(alba, 'g1', 'kakao:7')).needChoice, true);
  await rejects(run(alba, 'g1', 'kakao:7', 'current'), 'SUBSCRIBED');
  // 끝난 구독은 막지 않는다
  const ended = world({ 'users/g1': calData(2), 'users/kakao:7': calData(0, premium(-1)), 'subscriptions/kakao:7': { status: 'ended', expiresAt: new Date(NOW + DAY).toISOString() } });
  ended.db.at('users/kakao:7').data.ingredients = [];
  assert.deepEqual(await run(ended, 'g1', 'kakao:7'), { kept: 'current', keepUid: 'g1' });
  assert.ok(ended.db.has('subscriptions/kakao:7')); // 결제 기록은 건드리지 않는다
});

test('두 계정 모두 구글(또는 애플)이면 합칠 수 없다', async () => {
  const w = world({ 'phones/g2': { phone: PHONE } });
  w.auth.map.set('g2', [{ providerId: 'google.com', uid: 'G-2' }]);
  await rejects(run(w, 'g1', 'g2'), 'SAME_METHOD');
});

test('이미 합쳐서 이어진 카카오 연결도 남길 계정으로 옮긴다', async () => {
  // a1(애플)에 카카오 9 가 이어져 있고, 이번에 a1 을 구글 계정으로 합친다
  const w = world({ 'phones/a1': { phone: PHONE }, 'kakao_links/9': { uid: 'a1' }, 'users/g1': calData(1) });
  w.auth.map.set('a1', [{ providerId: 'apple.com', uid: 'A-1' }]);
  assert.deepEqual(await run(w, 'g1', 'a1'), { kept: 'current', keepUid: 'g1' });
  assert.equal(w.db.at('kakao_links/9').uid, 'g1');
  assert.deepEqual(w.auth.map.get('g1').map((p) => p.providerId), ['google.com', 'apple.com']);
});

test('중간에 실패해도 남길 자료는 그대로이고, 다시 하면 끝까지 간다', async () => {
  const w = world({ 'users/g1': { agreements: {} }, 'users/kakao:7': calData(4) });
  w.auth.failLink = true;
  await rejects(run(w, 'g1', 'kakao:7'), 'MERGE_FAILED');
  assert.equal(w.db.at('users/kakao:7').data.menus.length, 4); assert.ok(w.db.has('users/g1')); // 자료 삭제 전에 멈췄다
  w.auth.failLink = false; w.db.failDelete = true;
  await rejects(run(w, 'g1', 'kakao:7'), 'MERGE_FAILED');
  w.db.failDelete = false;
  assert.deepEqual(await run(w, 'g1', 'kakao:7'), { kept: 'other', keepUid: 'kakao:7' }); // 지울 계정이 이미 지워졌어도 이어서
  assert.ok(!w.db.has('users/g1') && !w.db.has('phones/g1')); assert.equal(w.db.at('users/kakao:7').data.menus.length, 4);
});

(async () => {
  let bad = 0;
  for (const [name, fn] of tests) {
    const qw = console.warn; console.warn = () => {};
    let err = null;
    try { await fn(); } catch (e) { err = e; }
    console.warn = qw;
    if (err) { bad++; console.log('❌', name, '\n', err.stack); } else console.log('✅', name);
  }
  console.log(`${tests.length - bad}/${tests.length} 통과`); process.exitCode = bad ? 1 : 0;
})();
