// node test/alba-billing.test.js — 토스·Firestore 없이 가짜로 알바 관리·묶음 구독 흐름을 검증
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

// ── 가짜 Firestore (필요한 기능만) ──
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(structuredClone(seed)));
  const setPath = (obj, key, v) => {
    const ks = key.split('.'); let o = obj;
    ks.slice(0, -1).forEach((k) => { o = o[k] = o[k] || {}; });
    o[ks.at(-1)] = v;
  };
  const getPath = (o, key) => key.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
  const snap = (p) => ({ id: p.split('/')[1], exists: store.has(p), data: () => structuredClone(store.get(p)), ref: ref(p) });
  const set = (p, d, o) => store.set(p, structuredClone(o && o.merge ? { ...store.get(p), ...d } : d));
  const update = (p, d) => {
    if (!store.has(p)) throw new Error('NOT_FOUND ' + p);
    const cur = store.get(p); Object.entries(structuredClone(d)).forEach(([k, v]) => setPath(cur, k, v));
  };
  const ref = (p) => ({ path: p, get: async () => snap(p), set: async (d, o) => set(p, d, o), update: async (d) => update(p, d) });
  const db = {
    failCommits: 0, store, at: (p) => store.get(p),
    collection: (c) => {
      const query = (fs) => ({
        where: (f, op, v) => query([...fs, [f, op, v]]),
        get: async () => {
          const docs = [...store.keys()].filter((p) => p.startsWith(c + '/') && fs.every(([f, op, v]) => {
            const x = getPath(store.get(p), f); return op === '==' ? x === v : x <= v;
          })).map(snap);
          return { docs, size: docs.length };
        },
      });
      return { doc: (id) => ref(`${c}/${id}`), add: async (d) => set(`${c}/auto${store.size}`, d), ...query([]) };
    },
    batch: () => {
      const ops = [];
      return {
        set: (r, d, o) => ops.push(() => set(r.path, d, o)), update: (r, d) => ops.push(() => update(r.path, d)),
        commit: async () => { if (db.failCommits > 0) { db.failCommits--; throw new Error('commit failed'); } ops.forEach((f) => f()); },
      };
    },
    runTransaction: async (fn) => {
      const b = db.batch();
      const out = await fn({ get: (r) => r.get(), set: b.set, update: b.update });
      await b.commit(); return out;
    },
  };
  return db;
}
function fakeToss() {
  const t = {
    charges: [], byOrder: {}, decline: false, status: {},
    issueBillingKey: async ({ customerKey }) => ({ billingKey: 'bk', customerKey }),
    chargeBilling: async (p) => {
      if (t.decline) throw Object.assign(new Error('거절'), { code: 'REJECT_CARD' });
      if (!t.byOrder[p.orderId]) { t.charges.push(p); t.byOrder[p.orderId] = { status: 'DONE', totalAmount: p.amount, orderId: p.orderId, paymentKey: 'pk_' + p.orderId }; }
      return t.byOrder[p.orderId];
    },
    getPayment: async () => ({ status: 'CANCELED', cancels: [{ cancelAmount: 1 }] }),
  };
  return t;
}

const alba = require('../lib/alba-billing');
const pricing = require('../lib/pricing');
const BUNDLE_OPEN_NOW = pricing.BUNDLE_OPEN;
pricing.BUNDLE_OPEN = true; // 묶음을 다시 열 때를 위해 묶음 흐름도 계속 검증한다
const DAY = 86400000;
const OPEN = new Date('2027-02-01T00:00:00Z').getTime();
const me = { uid: 'u1', email: 'a@b.c', email_verified: true };
const req = (product, quoted) => ({ product, quoted, authKey: 'ak', customerKey: 'u1' });
const calSub = (t, days, extra = {}) => ({ data: { menus: [1], subscription: { plan: 'premium', amount: 5900, lastOrderId: 'c', lastPaymentKey: 'cp', expiresAt: new Date(t + days * DAY).toISOString(), ...extra } } });
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code} ${e.message}`));
const cron = (db, toss, now, gone = false) => alba.runCron({ db, toss, userGone: async () => gone }, now);

test('시작일 전에는 일반 회원은 결제할 수 없고, 관리자는 할 수 있다', async () => {
  const early = new Date('2026-12-28T00:00:00Z').getTime();
  const db = fakeDb(), toss = fakeToss();
  await rejects(alba.subscribe({ db, toss }, me, req('alba', 5900), early), 'NOT_OPEN');
  assert.equal(toss.charges.length, 0);
  assert.equal((await alba.status(db, me, early)).canPay, false);
  await db.collection('admins').doc('a@b.c').set({});
  assert.equal((await alba.subscribe({ db, toss }, me, req('alba', 5900), early)).charged, true);
  await rejects(alba.subscribe({ db: fakeDb({ 'admins/a@b.c': {} }), toss }, { ...me, email_verified: false }, req('alba', 5900), early), 'NOT_OPEN');
});
test('알바 단독: 5,900원, 30일. 원가 계산기는 그대로', async () => {
  const db = fakeDb({ 'users/u1': { data: { menus: [1] } } }), toss = fakeToss();
  const r = await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  assert.equal(toss.charges[0].amount, 5900);
  assert.equal(r.subscription.expiresAt, new Date(OPEN + 30 * DAY).toISOString());
  assert.equal(db.at('users/u1').data.subscription, undefined);
  assert.equal((await alba.status(db, me, OPEN + DAY)).subscription.product, 'alba');
  assert.equal((await alba.status(db, me, OPEN + 31 * DAY)).subscription, null);
});
test('묶음 새 가입을 닫아 두면 카드 등록·결제 없이 거절하고, 이미 쓰는 묶음은 카드만 바꿀 수 있다', async () => {
  assert.equal(BUNDLE_OPEN_NOW, false);
  pricing.BUNDLE_OPEN = false;
  try {
    const db = fakeDb({ 'admins/a@b.c': {} }), toss = fakeToss();
    await rejects(alba.subscribe({ db, toss }, me, req('bundle', 9800), OPEN), 'BUNDLE_CLOSED');
    assert.equal(toss.charges.length, 0); assert.equal(db.at('billings/u1'), undefined);
    assert.equal((await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN)).charged, true);
    await rejects(alba.subscribe({ db, toss }, me, req('bundle', 2950), OPEN + DAY), 'BUNDLE_CLOSED');
    const old = fakeDb({ 'subscriptions/u1': { product: 'bundle', status: 'active', amount: 9800, expiresAt: new Date(OPEN + 10 * DAY).toISOString() } });
    assert.equal((await alba.subscribe({ db: old, toss }, me, req('bundle', 9800), OPEN)).charged, false);
  } finally { pricing.BUNDLE_OPEN = true; }
});
test('묶음: 9,800원, 원가 계산기도 프리미엄. 처음 쓰는 회원 문서도 만든다', async () => {
  for (const seed of [{}, { 'users/u1': { data: { menus: [1] } } }]) {
    const db = fakeDb(seed), toss = fakeToss();
    await alba.subscribe({ db, toss }, me, req('bundle', 9800), OPEN);
    assert.equal(toss.charges[0].amount, 9800);
    const s = db.at('users/u1').data.subscription;
    assert.equal(s.plan, 'premium'); assert.equal(s.bundle, true);
    if (seed['users/u1']) assert.deepEqual(db.at('users/u1').data.menus, [1]);
  }
});
test('묶음으로 바꾸면 남은 금액을 뺀다', async () => {
  const db = fakeDb({ 'users/u1': calSub(OPEN, 15) }), toss = fakeToss();
  const q = (await alba.status(db, me, OPEN)).quotes.bundle;
  assert.deepEqual([q.amount, q.credit, q.days], [6850, 2950, 30]);
  await rejects(alba.subscribe({ db, toss }, me, req('bundle', 9800), OPEN), 'QUOTE_CHANGED');
  assert.equal(toss.charges.length, 0);
  await alba.subscribe({ db, toss }, me, req('bundle', 6850), OPEN);
  assert.equal(toss.charges[0].amount, 6850);
});
test('둘 다 쓰던 회원: 100원만 내고, 못 뺀 금액은 기간으로', async () => {
  const q = alba.quote('bundle', { product: 'alba', status: 'active', amount: 5900, expiresAt: new Date(OPEN + 30 * DAY).toISOString() }, calSub(OPEN, 30).data.subscription, OPEN);
  assert.equal(q.amount, 100); assert.equal(q.credit, 9700); assert.equal(q.days, 37);
});
test('만료된 구독·체험은 빼 주지 않는다', async () => {
  assert.equal(alba.quote('bundle', null, calSub(OPEN, -1).data.subscription, OPEN).amount, 9800);
  assert.equal(alba.quote('bundle', null, calSub(OPEN, 10, { lastOrderId: '' }).data.subscription, OPEN).amount, 9800);
});
test('이용 중에 다시 등록하면 카드만 바뀌고 결제하지 않는다', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('bundle', 9800), OPEN);
  await alba.setCancelled(db, 'u1', true, OPEN);
  for (const p of ['bundle', 'alba']) assert.equal((await alba.subscribe({ db, toss }, me, req(p, 1), OPEN + DAY)).charged, false);
  assert.equal(toss.charges.length, 1);
  assert.equal(db.at('users/u1').data.subscription.cancelled, false);
});
test('다른 계정의 카드 등록은 거절', async () => {
  await rejects(alba.subscribe({ db: fakeDb(), toss: fakeToss() }, me, { ...req('alba', 5900), customerKey: 'u2' }, OPEN), 'WRONG_CUSTOMER');
});
test('카드 거절이면 구독이 생기지 않는다', async () => {
  const db = fakeDb(), toss = fakeToss(); toss.decline = true;
  await rejects(alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN), 'REJECT_CARD');
  assert.equal(db.at('subscriptions/u1'), undefined);
});
test('결제 후 저장 실패는 다시 시도하고, 끝내 안 되면 기록한다', async () => {
  let db = fakeDb(), toss = fakeToss(); db.failCommits = 1;
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  assert.equal(db.at('subscriptions/u1').status, 'active');
  db = fakeDb(); db.failCommits = 9;
  const r = await alba.subscribe({ db, toss: fakeToss() }, me, req('alba', 5900), OPEN);
  assert.equal(r.charged, true); assert.equal(r.saveFailed, true);
  assert.ok([...db.store.values()].some((v) => v.reason === 'charged_but_not_saved'));
});
test('자동결제: 만료 하루 전부터, 정가로, 두 번 돌아도 한 번만', async () => {
  const db = fakeDb({ 'users/u1': calSub(OPEN, 15) }), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('bundle', 6850), OPEN);
  assert.equal((await cron(db, toss, OPEN + 28 * DAY)).charged, 0);
  assert.equal((await cron(db, toss, OPEN + 29.5 * DAY)).charged, 1);
  assert.equal((await cron(db, toss, OPEN + 29.6 * DAY)).charged, 0);
  assert.deepEqual(toss.charges.map((c) => c.amount), [6850, 9800]);
  const end = new Date(OPEN + 60 * DAY).toISOString();
  assert.equal(db.at('subscriptions/u1').expiresAt, end);
  assert.equal(db.at('subscriptions/u1').product, 'bundle');
  assert.equal(db.at('users/u1').data.subscription.expiresAt, end);
});
test('자동결제 저장이 실패해도 다음 실행 때 재청구 없이 저장', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  db.failCommits = 3;
  assert.equal((await cron(db, toss, OPEN + 29.5 * DAY)).failed, 1);
  assert.equal((await cron(db, toss, OPEN + 30.5 * DAY)).charged, 1);
  assert.equal(toss.charges.length, 2);
});
test('해지: 기간 끝까지 쓰고, 청구 없이 끝난다 (묶음은 원가 계산기도)', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('bundle', 9800), OPEN);
  await alba.setCancelled(db, 'u1', true, OPEN);
  assert.equal(db.at('users/u1').data.subscription.cancelled, true);
  assert.equal((await alba.status(db, me, OPEN + 29 * DAY)).subscription.cancelled, true);
  await cron(db, toss, OPEN + 29.5 * DAY);
  assert.equal((await cron(db, toss, OPEN + 30.5 * DAY)).expired, 1);
  assert.equal(toss.charges.length, 1);
  assert.equal(db.at('subscriptions/u1').status, 'ended');
  assert.equal(db.at('users/u1').data.subscription.plan, 'free');
  await rejects(alba.setCancelled(db, 'u1', false, OPEN + 31 * DAY), 'NO_ACTIVE_SUBSCRIPTION');
});
test('카드 실패는 7일까지 다시 시도하고 끝낸다', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  toss.decline = true;
  await cron(db, toss, OPEN + 29.5 * DAY); await cron(db, toss, OPEN + 30.5 * DAY);
  assert.equal(db.at('subscriptions/u1').failCount, 2);
  assert.equal((await cron(db, toss, OPEN + 38 * DAY)).expired, 1);
});
test('탈퇴한 계정은 청구하지 않는다', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  assert.equal((await cron(db, toss, OPEN + 29.5 * DAY, true)).expired, 1);
  assert.equal(toss.charges.length, 1);
});

// ── API 파일까지 이어서 (firebase-admin·toss 만 가짜) ──
let db, toss, userDeleted = false;
const fakes = {
  'firebase-admin.js': { verifyIdToken: async () => me, getFirestore: () => db, admin: { auth: () => ({ getUser: async () => { if (userDeleted) throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); } }) } },
  'toss.js': new Proxy({}, { get: (_, k) => (...a) => toss[k](...a), ownKeys: () => [] }),
};
const origLoad = Module._load;
Module._load = function (id, parent, ...r) {
  if (id.startsWith('../../lib/') && fakes[path.basename(id) + '.js']) return fakes[path.basename(id) + '.js'];
  return origLoad.call(this, id, parent, ...r);
};
const api = (n) => require(`../api/billing/${n}`);
async function call(name, body, method = 'POST', headers = { authorization: 'Bearer t' }) {
  const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await api(name)({ method, headers, body }, res); return res;
}
process.env.CRON_SECRET = 's';
const runCronApi = () => call('cron', null, 'GET', { authorization: 'Bearer s' });
const now = Date.now();
const bundleDocs = (days, extra = {}) => {
  const s = { product: 'bundle', status: 'active', amount: 9800, expiresAt: new Date(now + days * DAY).toISOString(), lastOrderId: 'b', lastPaymentKey: 'bp', ...extra };
  return { 'subscriptions/u1': s, 'users/u1': calSub(now, days, { bundle: true, amount: 9800, lastOrderId: 'b', lastPaymentKey: 'bp', ...extra }), 'billings/u1': { billingKey: 'bk', customerKey: 'u1' }, 'payments/bp': { uid: 'u1', product: 'bundle', type: 'bundle-initial' } };
};
test('API: 로그인 없이 부르면 401, 시작일 전 결제는 403', async () => {
  db = fakeDb(); toss = fakeToss();
  assert.equal((await call('alba', {}, 'GET', {})).code, 401);
  assert.equal((await call('alba', null, 'GET')).code, 200);
  assert.equal((await call('alba', { action: 'subscribe', ...req('alba', 5900) })).code, now < new Date('2027-01-27T00:00:00+09:00') ? 403 : 200);
});
test('API: 자동결제가 묶음을 한 번만 청구하고, 원가 계산기 단독도 그대로 청구', async () => {
  db = fakeDb({ ...bundleDocs(0.5), 'users/u2': calSub(now, 0.5), 'billings/u2': { billingKey: 'bk2', customerKey: 'u2' } }); toss = fakeToss();
  const r = await runCronApi();
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.deepEqual(toss.charges.map((c) => [c.customerKey, c.amount]).sort(), [['u1', 9800], ['u2', 5900]]);
  await runCronApi(); assert.equal(toss.charges.length, 2);
});
test('API: 원가 계산기에서 묶음을 해지·철회하면 양쪽 다 바뀐다', async () => {
  db = fakeDb(bundleDocs(10)); toss = fakeToss();
  assert.equal((await call('cancel')).code, 200);
  assert.equal(db.at('subscriptions/u1').cancelled, true); assert.equal(db.at('users/u1').data.subscription.cancelled, true);
  assert.equal((await call('resume')).code, 200);
  assert.equal(db.at('subscriptions/u1').cancelled, false); assert.equal(db.at('users/u1').data.subscription.cancelled, false);
});
test('API: 묶음 환불이면 양쪽 다 바로 끝난다', async () => {
  db = fakeDb(bundleDocs(10)); toss = fakeToss();
  const r = await call('webhook', { eventType: 'PAYMENT_STATUS_CHANGED', data: { paymentKey: 'bp' } });
  assert.equal(r.body.subscription, 'ended');
  assert.equal(db.at('subscriptions/u1').status, 'ended'); assert.equal(db.at('users/u1').data.subscription.plan, 'free');
});
test('API: 밀린 묶음이 있을 때 원가 계산기만 새로 결제하면 묶음은 끝난다', async () => {
  db = fakeDb(bundleDocs(-2)); toss = fakeToss();
  const r = await call('issue', { authKey: 'a', customerKey: 'u1' });
  assert.equal(r.body.charged, true); assert.equal(toss.charges[0].amount, 5900);
  assert.equal(db.at('subscriptions/u1').status, 'ended');
  assert.equal(db.at('users/u1').data.subscription.plan, 'premium'); assert.equal(db.at('users/u1').data.subscription.bundle, undefined);
  await runCronApi(); assert.equal(toss.charges.length, 1);
});
test('API: 탈퇴한 계정의 묶음은 청구하지 않는다', async () => {
  db = fakeDb(bundleDocs(0.5)); db.store.delete('users/u1'); toss = fakeToss(); userDeleted = true;
  await runCronApi(); userDeleted = false;
  assert.equal(toss.charges.length, 0); assert.equal(db.at('subscriptions/u1').status, 'ended');
});

(async () => {
  const quiet = console.error; let bad = 0;
  for (const [name, fn] of tests) {
    console.error = () => {};
    try { await fn(); console.log('✅', name); } catch (e) { bad++; console.log('❌', name, '\n', e.stack); }
    console.error = quiet;
  }
  console.log(`${tests.length - bad}/${tests.length} 통과`); process.exitCode = bad ? 1 : 0;
})();
