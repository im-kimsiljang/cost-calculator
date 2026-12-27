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

// ── 연간 결제 (연 59,000원, 365일) ──
const plan = require('../lib/plan');
const yreq = (quoted) => ({ ...req('alba', quoted), period: 'year' });
const notices = () => { const sent = []; return { sent, send: async (m) => { sent.push(m); return 'sent'; } }; };
test('연간: 첫 결제 59,000원, 365일, 주기를 저장한다. 월간 견적은 그대로', async () => {
  const db = fakeDb(), toss = fakeToss();
  const st = await alba.status(db, me, OPEN);
  assert.deepEqual(st.quotes.albaYear, { amount: 59000, credit: 0, days: 365, price: 59000 });
  assert.deepEqual(st.quotes.alba, { amount: 5900, credit: 0, days: 30, price: 5900 });
  assert.equal(st.annualOpen, true);
  await rejects(alba.subscribe({ db, toss }, me, yreq(5900), OPEN), 'QUOTE_CHANGED');
  const r = await alba.subscribe({ db, toss }, me, yreq(59000), OPEN);
  assert.equal(toss.charges[0].amount, 59000); assert.match(toss.charges[0].orderName, /1년/);
  assert.equal(r.subscription.expiresAt, new Date(OPEN + 365 * DAY).toISOString());
  assert.deepEqual([r.subscription.period, r.subscription.nextPeriod, r.subscription.renewAmount], ['year', null, 59000]);
  assert.equal(db.at('subscriptions/u1').period, 'year');
  assert.equal(db.at('payments/pk_' + toss.charges[0].orderId).period, 'year');
  const m = await alba.subscribe({ db: fakeDb(), toss: fakeToss() }, me, req('alba', 5900), OPEN);
  assert.deepEqual([m.subscription.period, m.subscription.renewAmount], ['month', 5900]);
});
test('연간: 시작일 전에는 일반 회원은 거절(카드 등록·결제 없음), 관리자는 결제할 수 있다. 묶음은 연간 없음', async () => {
  const keep = pricing.ANNUAL_OPENS_AT; pricing.ANNUAL_OPENS_AT = '2027-06-01T00:00:00+09:00';
  try {
    const db = fakeDb(), toss = fakeToss();
    assert.equal((await alba.status(db, me, OPEN)).annualOpen, false);
    await rejects(alba.subscribe({ db, toss }, me, yreq(59000), OPEN), 'ANNUAL_NOT_OPEN');
    assert.equal(toss.charges.length, 0); assert.equal(db.at('billings/u1'), undefined);
    assert.equal((await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN)).charged, true); // 월간은 된다
    await rejects(alba.setPeriod(db, me, 'year', OPEN + DAY), 'ANNUAL_NOT_OPEN');
    const adb = fakeDb({ 'admins/a@b.c': {} }), atoss = fakeToss();
    assert.equal((await alba.status(adb, me, OPEN)).annualOpen, true);
    assert.equal((await alba.subscribe({ db: adb, toss: atoss }, me, yreq(59000), OPEN)).charged, true);
    assert.equal(atoss.charges[0].amount, 59000);
  } finally { pricing.ANNUAL_OPENS_AT = keep; }
  assert.equal(new Date(pricing.ANNUAL_OPENS_AT).getTime(), new Date('2027-01-27T00:00:00+09:00').getTime());
  await rejects(alba.subscribe({ db: fakeDb(), toss: fakeToss() }, me, { ...req('bundle', 9800), period: 'year' }, OPEN), 'BAD_PERIOD');
  await rejects(alba.subscribe({ db: fakeDb(), toss: fakeToss() }, me, { ...req('alba', 5900), period: 'week' }, OPEN), 'BAD_PERIOD');
});
test('연간 자동결제: 만료 하루 전부터 59,000원, 365일 연장, 두 번 돌아도 한 번만', async () => {
  const db = fakeDb(), toss = fakeToss(), n = notices();
  await alba.subscribe({ db, toss }, me, yreq(59000), OPEN);
  const run = (t) => alba.runCron({ db, toss, userGone: async () => false, sendNotice: n.send }, t);
  assert.equal((await run(OPEN + 29.5 * DAY)).charged, 0); // 월간처럼 30일에 청구하지 않는다
  assert.equal((await run(OPEN + 363 * DAY)).charged, 0);
  assert.equal((await run(OPEN + 364.5 * DAY)).charged, 1);
  assert.equal((await run(OPEN + 364.6 * DAY)).charged, 0);
  assert.deepEqual(toss.charges.map((c) => c.amount), [59000, 59000]);
  assert.match(toss.charges[1].orderName, /1년 \(자동\)/);
  assert.equal(db.at('subscriptions/u1').expiresAt, new Date(OPEN + 730 * DAY).toISOString());
  assert.equal(db.at('subscriptions/u1').period, 'year');
});
test('월간 → 연간 전환: 예약만 하고, 다음 자동결제 때 59,000원·365일. 예약은 취소할 수 있다', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  let s = await alba.setPeriod(db, me, 'year', OPEN + DAY);
  assert.deepEqual([s.period, s.nextPeriod, s.renewAmount], ['month', 'year', 59000]);
  assert.equal(toss.charges.length, 1); // 예약할 때는 결제하지 않는다
  s = await alba.setPeriod(db, me, 'month', OPEN + 2 * DAY);
  assert.deepEqual([s.nextPeriod, s.renewAmount], [null, 5900]);
  await alba.setPeriod(db, me, 'year', OPEN + 3 * DAY);
  await rejects(alba.setPeriod(db, me, 'month', OPEN + 29.5 * DAY), 'TOO_LATE'); // 자동결제가 도는 때에는 바꾸지 않는다
  await rejects(alba.setPeriod(db, me, 'week', OPEN + 3 * DAY), 'BAD_PERIOD');
  assert.equal((await cron(db, toss, OPEN + 29.5 * DAY)).charged, 1);
  assert.deepEqual(toss.charges.map((c) => c.amount), [5900, 59000]);
  const sub = db.at('subscriptions/u1');
  assert.deepEqual([sub.period, sub.nextPeriod, sub.expiresAt], ['year', null, new Date(OPEN + 395 * DAY).toISOString()]);
  await rejects(alba.setPeriod(db, me, 'month', OPEN + 40 * DAY), 'YEAR_TO_MONTH_UNSUPPORTED');
  assert.equal((await cron(db, toss, OPEN + 60 * DAY)).charged, 0);
});
test('월간 → 연간 전환: 묶음·끝난 구독은 안 되고, 카드 실패 재시도(7일)는 연간 금액으로 그대로', async () => {
  const bdb = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db: bdb, toss }, me, req('bundle', 9800), OPEN);
  await rejects(alba.setPeriod(bdb, me, 'year', OPEN + DAY), 'BUNDLE_NO_ANNUAL');
  await rejects(alba.setPeriod(fakeDb(), me, 'year', OPEN), 'NO_ACTIVE_SUBSCRIPTION');
  const db = fakeDb(), t2 = fakeToss();
  await alba.subscribe({ db, toss: t2 }, me, req('alba', 5900), OPEN);
  await alba.setPeriod(db, me, 'year', OPEN + DAY);
  t2.decline = true;
  await cron(db, t2, OPEN + 29.5 * DAY); await cron(db, t2, OPEN + 30.5 * DAY);
  assert.equal(db.at('subscriptions/u1').failCount, 2); assert.equal(db.at('subscriptions/u1').period, 'month');
  t2.decline = false;
  assert.equal((await cron(db, t2, OPEN + 31.5 * DAY)).charged, 1);
  assert.equal(t2.charges.at(-1).amount, 59000);
  const db3 = fakeDb(), t3 = fakeToss();
  await alba.subscribe({ db: db3, toss: t3 }, me, req('alba', 5900), OPEN); t3.decline = true;
  await cron(db3, t3, OPEN + 29.5 * DAY);
  assert.equal((await cron(db3, t3, OPEN + 38 * DAY)).expired, 1);
});
test('월간 이용 중에 연간을 골라 카드를 다시 등록하면 결제하지 않고 전환만 예약한다', async () => {
  const db = fakeDb(), toss = fakeToss();
  await alba.subscribe({ db, toss }, me, req('alba', 5900), OPEN);
  const r = await alba.subscribe({ db, toss }, me, yreq(59000), OPEN + DAY);
  assert.equal(r.charged, false); assert.equal(toss.charges.length, 1);
  assert.deepEqual([r.subscription.period, r.subscription.nextPeriod], ['month', 'year']);
  assert.equal(db.at('subscriptions/u1').nextPeriod, 'year');
});
test('연간 갱신 안내 메일: 결제 7일 전에 한 번만, 해지했거나 월간이면 보내지 않는다', async () => {
  const db = fakeDb(), toss = fakeToss(), n = notices();
  await alba.subscribe({ db, toss }, me, yreq(59000), OPEN);
  const run = (t) => alba.runCron({ db, toss, userGone: async () => false, sendNotice: n.send }, t);
  assert.equal((await run(OPEN + 357 * DAY)).noticed, 0); // 8일 전
  assert.equal((await run(OPEN + 358.5 * DAY)).noticed, 1);
  assert.equal((await run(OPEN + 359.5 * DAY)).noticed, 0);
  assert.equal(n.sent.length, 1);
  assert.deepEqual([n.sent[0].to, n.sent[0].product, n.sent[0].amount, n.sent[0].payDate], ['a@b.c', 'alba', 59000, new Date(OPEN + 365 * DAY).toISOString()]);
  assert.equal(toss.charges.length, 1); // 안내만 하고 청구하지 않는다
  await run(OPEN + 364.5 * DAY); // 갱신
  assert.equal((await run(OPEN + 725 * DAY)).noticed, 1); // 다음 해에도 다시 알린다
  // 메일이 실패하면 표시하지 않아 다음 날 다시 보낸다
  const fdb = fakeDb(); await alba.subscribe({ db: fdb, toss: fakeToss() }, me, yreq(59000), OPEN);
  let calls = 0;
  const flaky = (t) => alba.runCron({ db: fdb, toss, userGone: async () => false, sendNotice: async () => (++calls === 1 ? 'failed' : 'sent') }, t);
  assert.equal((await flaky(OPEN + 359 * DAY)).noticed, 0); assert.equal((await flaky(OPEN + 360 * DAY)).noticed, 1);
  // 해지한 연간, 월간은 보내지 않는다. 연간 전환을 예약한 월간은 보낸다
  const cdb = fakeDb(), c = notices(); await alba.subscribe({ db: cdb, toss: fakeToss() }, me, yreq(59000), OPEN);
  await alba.setCancelled(cdb, 'u1', true, OPEN);
  await alba.runCron({ db: cdb, toss, userGone: async () => false, sendNotice: c.send }, OPEN + 360 * DAY);
  const mdb = fakeDb(); await alba.subscribe({ db: mdb, toss: fakeToss() }, me, req('alba', 5900), OPEN);
  await alba.runCron({ db: mdb, toss, userGone: async () => false, sendNotice: c.send }, OPEN + 25 * DAY);
  assert.equal(c.sent.length, 0);
  await alba.setPeriod(mdb, me, 'year', OPEN + 25 * DAY);
  await alba.runCron({ db: mdb, toss, userGone: async () => false, sendNotice: c.send }, OPEN + 26 * DAY);
  assert.equal(c.sent.length, 1); assert.equal(c.sent[0].amount, 59000);
});
test('안내 메일 내용: 서비스 이름, 결제 예정일, 59,000원, 해지 방법, 문의 메일', () => {
  const mail = require('../lib/renewal-mail');
  for (const [product, name] of [['alba', '알바 관리'], ['premium', '식당 원가 계산기 프리미엄']]) {
    const m = mail.buildMail({ product, payDate: '2028-01-27T15:30:00.000Z', amount: 59000 });
    for (const body of [m.html, m.text]) for (const w of [name, '2028년 1월 28일', '59,000원', '설정 → 구독 정보', 'cony@yumyum.im']) assert.ok(body.includes(w), `${product}: ${w}`);
    assert.ok(m.subject.includes(name));
  }
});
test('환불 금액 계산 (약관 제9조)', () => {
  const t = new Date('2027-02-01T03:00:00Z').getTime();
  const r = (period, amount, days, extra = {}) => plan.refundAmount({ period, amount, paidAt: new Date(t).toISOString(), now: t + days * DAY, ...extra });
  // 월간: 결제 금액 ÷ 30 × 남은 일수 (원 미만 절사)
  assert.equal(r('month', 5900, 9.5), 3933); // 10일째 → 20일 남음
  assert.equal(r('month', 5900, 0.5), 5703); // 1일째 → 29일 남음
  assert.equal(r('month', 5900, 29.5), 0); assert.equal(r('month', 5900, 45), 0);
  // 연간: 결제 금액 − 5,900 × 이용 개월 수 (30일 단위, 올림)
  assert.equal(r('year', 59000, 99.5), 35400); // 100일째 → 4개월
  assert.equal(r('year', 59000, 0.5), 53100); assert.equal(r('year', 59000, 30), 53100); assert.equal(r('year', 59000, 30.1), 47200);
  assert.equal(r('year', 59000, 269), 5900); assert.equal(r('year', 59000, 270.5), 0);
  assert.equal(r('year', 59000, 301), 0); assert.equal(r('year', 59000, 364), 0); // 300일 넘으면 0
  // 7일 안에 쓰지 않았으면 전액
  assert.equal(r('year', 59000, 6.9, { unused: true }), 59000); assert.equal(r('month', 5900, 6.9, { unused: true }), 5900);
  assert.equal(r('year', 59000, 7.1, { unused: true }), 53100); assert.equal(r('month', 5900, 7.1, { unused: true }), 4326);
  assert.equal(r('month', 0, 3), 0); assert.equal(r('year', 59000, -1), 59000);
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

// ── 원가 계산기 연간 (API) ──
const ANNUAL_ON = now >= new Date(pricing.ANNUAL_OPENS_AT).getTime(); // 실제 시작일이 지났는지
const sub1 = () => db.at('users/u1').data.subscription;
const near = (isoStr, t) => Math.abs(new Date(isoStr).getTime() - t) < 60000;
test('API 원가 계산기: 월간은 5,900원·30일(주기 없이 보내도), 연간은 시작일 전 일반 회원 거절', async () => {
  db = fakeDb(); toss = fakeToss();
  let r = await call('issue', { authKey: 'a', customerKey: 'u1' });
  assert.equal(r.body.charged, true); assert.equal(toss.charges[0].amount, 5900);
  assert.equal(sub1().period, 'month'); assert.ok(near(sub1().expiresAt, Date.now() + 30 * DAY));
  db = fakeDb(); toss = fakeToss();
  assert.equal((await call('issue', { authKey: 'a', customerKey: 'u1', period: 'week' })).body.code, 'BAD_PERIOD');
  assert.equal((await call('issue', { authKey: 'a', customerKey: 'u1', period: 'year', amount: 5900 })).body.code, 'QUOTE_CHANGED');
  r = await call('issue', { authKey: 'a', customerKey: 'u1', period: 'year', amount: 59000 });
  if (!ANNUAL_ON) {
    assert.equal(r.code, 403); assert.equal(r.body.code, 'ANNUAL_NOT_OPEN');
    assert.equal(toss.charges.length, 0); assert.equal(db.at('billings/u1'), undefined); assert.equal(db.at('users/u1'), undefined);
    assert.equal((await call('period', null, 'GET')).body.annualOpen, false);
  }
});
test('API 원가 계산기: 연간 첫 결제 59,000원·365일 (시작일 전에는 관리자)', async () => {
  db = fakeDb({ 'admins/a@b.c': {} }); toss = fakeToss();
  assert.equal((await call('period', null, 'GET')).body.annualOpen, true);
  const r = await call('issue', { authKey: 'a', customerKey: 'u1', period: 'year', amount: 59000 });
  assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.charged, true);
  assert.equal(toss.charges[0].amount, 59000); assert.equal(toss.charges[0].orderName, '김실장 프리미엄 1년');
  assert.equal(sub1().period, 'year'); assert.equal(sub1().amount, 59000); assert.ok(near(sub1().expiresAt, Date.now() + 365 * DAY));
  assert.equal(db.at('payments/' + sub1().lastPaymentKey).period, 'year');
  assert.deepEqual((({ period, nextPeriod }) => [period, nextPeriod])((await call('period', null, 'GET')).body), ['year', null]);
});
test('API 원가 계산기: 연간 자동결제는 59,000원·365일, 월간은 그대로 5,900원·30일', async () => {
  db = fakeDb({ 'users/u1': calSub(now, 0.5, { period: 'year', amount: 59000 }), 'billings/u1': { billingKey: 'bk', customerKey: 'u1' },
    'users/u2': calSub(now, 0.5), 'billings/u2': { billingKey: 'bk2', customerKey: 'u2' },
    'users/u3': calSub(now, 5, { period: 'year', amount: 59000 }), 'billings/u3': { billingKey: 'bk3', customerKey: 'u3' } });
  toss = fakeToss();
  const r = await runCronApi();
  assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.summary.scanned, 2);
  assert.deepEqual(toss.charges.map((c) => [c.customerKey, c.amount, c.orderName]).sort(), [['u1', 59000, '김실장 프리미엄 1년 (자동)'], ['u2', 5900, '김실장 프리미엄 1개월 (자동)']]);
  assert.equal(sub1().expiresAt, new Date(now + 365.5 * DAY).toISOString()); assert.equal(sub1().period, 'year');
  assert.equal(db.at('users/u2').data.subscription.expiresAt, new Date(now + 30.5 * DAY).toISOString());
  assert.equal(db.at('users/u2').data.subscription.period, 'month');
  await runCronApi(); assert.equal(toss.charges.length, 2); // 5일 남은 연간(u3)은 아직 청구하지 않는다
});
test('API 원가 계산기: 월간 → 연간 전환 예약·취소, 예약하면 다음 자동결제부터 59,000원·365일', async () => {
  const seed = (days, extra = {}) => ({ 'admins/a@b.c': {}, 'users/u1': calSub(now, days, extra), 'billings/u1': { billingKey: 'bk', customerKey: 'u1' } });
  db = fakeDb(seed(10)); toss = fakeToss();
  let r = await call('period', { period: 'year' });
  assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.subscription.nextPeriod, 'year');
  assert.equal(sub1().nextPeriod, 'year'); assert.equal(sub1().period, undefined); assert.equal(toss.charges.length, 0);
  assert.deepEqual((({ period, nextPeriod }) => [period, nextPeriod])((await call('period', null, 'GET')).body), ['month', 'year']);
  assert.equal((await call('period', { period: 'month' })).body.subscription.nextPeriod, null); // 예약 취소
  assert.equal(sub1().nextPeriod, null);
  assert.equal((await call('period', { period: 'week' })).body.code, 'BAD_PERIOD');
  assert.equal((await call('period', {}, 'POST', {})).code, 401);
  // 예약한 채로 결제일이 오면 연간으로 결제
  db = fakeDb(seed(0.5, { nextPeriod: 'year' })); toss = fakeToss();
  assert.equal((await call('period', { period: 'month' })).body.code, 'TOO_LATE');
  await runCronApi();
  assert.deepEqual(toss.charges.map((c) => c.amount), [59000]);
  assert.deepEqual([sub1().period, sub1().nextPeriod, sub1().expiresAt], ['year', null, new Date(now + 365.5 * DAY).toISOString()]);
  assert.equal((await call('period', { period: 'month' })).body.code, 'YEAR_TO_MONTH_UNSUPPORTED');
  await runCronApi(); assert.equal(toss.charges.length, 1);
  // 묶음·무료·체험은 바꿀 수 없다
  db = fakeDb(bundleDocs(10)); assert.equal((await call('period', { period: 'year' })).body.code, 'BUNDLE_NO_ANNUAL');
  db = fakeDb(); assert.equal((await call('period', { period: 'year' })).body.code, 'NO_ACTIVE_SUBSCRIPTION');
  db = fakeDb(seed(10, { lastOrderId: '' })); assert.equal((await call('period', { period: 'year' })).body.code, 'NO_ACTIVE_SUBSCRIPTION');
  if (!ANNUAL_ON) { // 시작일 전 일반 회원은 예약도 못 한다
    db = fakeDb({ 'users/u1': calSub(now, 10) });
    r = await call('period', { period: 'year' });
    assert.equal(r.code, 403); assert.equal(r.body.code, 'ANNUAL_NOT_OPEN'); assert.equal(sub1().nextPeriod, undefined);
  }
});
test('API 원가 계산기: 월간 이용 중 연간을 골라 카드를 다시 등록하면 결제 없이 전환만 예약', async () => {
  db = fakeDb({ 'admins/a@b.c': {}, 'users/u1': calSub(now, 10, { cancelled: true }) }); toss = fakeToss();
  const r = await call('issue', { authKey: 'a', customerKey: 'u1', period: 'year', amount: 59000 });
  assert.equal(r.body.charged, false); assert.equal(toss.charges.length, 0);
  assert.deepEqual([sub1().cancelled, sub1().nextPeriod], [false, 'year']); assert.equal(r.body.subscription.nextPeriod, 'year');
});
test('API 원가 계산기: 연간 결제 7일 전 안내 메일을 한 번만 보낸다 (가짜 메일 서버)', async () => {
  const withEmail = (days, extra) => { const d = calSub(now, days, extra); d.data.user = { email: 'boss@example.com' }; return d; };
  db = fakeDb({ 'users/u1': withEmail(5, { period: 'year', amount: 59000 }), 'users/u2': withEmail(5, {}),
    'users/u3': withEmail(5, { period: 'year', cancelled: true }), 'users/u4': withEmail(9, { period: 'year' }),
    'users/u5': withEmail(3, { nextPeriod: 'year' }) });
  toss = fakeToss();
  const sent = []; const realFetch = global.fetch; const key = process.env.RESEND_API_KEY;
  global.fetch = async (url, opt) => { sent.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200, json: async () => ({}) }; };
  try {
    delete process.env.RESEND_API_KEY;
    assert.equal((await runCronApi()).body.summary.noticed, 0); // 메일 설정이 없으면 보내지 않고 표시도 하지 않는다
    assert.equal(sent.length, 0); assert.equal(sub1().renewNoticeFor, undefined);
    process.env.RESEND_API_KEY = 'fake';
    const r = await runCronApi();
    assert.equal(r.body.summary.noticed, 2, JSON.stringify(r.body));
    assert.equal(sent.length, 2); assert.ok(sent.every((s) => s.url === 'https://api.resend.com/emails' && s.body.to[0] === 'boss@example.com'));
    assert.ok(sent[0].body.text.includes('59,000원') && sent[0].body.text.includes('식당 원가 계산기 프리미엄') && sent[0].body.text.includes('설정 → 구독 정보'));
    assert.equal(sub1().renewNoticeFor, sub1().expiresAt); assert.equal(db.at('users/u5').data.subscription.renewNoticeFor, db.at('users/u5').data.subscription.expiresAt);
    assert.equal((await runCronApi()).body.summary.noticed, 0); assert.equal(sent.length, 2);
    assert.equal(toss.charges.length, 0);
  } finally { global.fetch = realFetch; if (key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = key; }
});

(async () => {
  const quiet = console.error; let bad = 0;
  for (const [name, fn] of tests) {
    console.error = () => {}; const qw = console.warn, ql = console.log; console.warn = () => {}; console.log = () => {};
    let err = null;
    try { await fn(); } catch (e) { err = e; }
    console.log = ql;
    if (err) { bad++; console.log('❌', name, '\n', err.stack); } else console.log('✅', name);
    console.error = quiet; console.warn = qw;
  }
  console.log(`${tests.length - bad}/${tests.length} 통과`); process.exitCode = bad ? 1 : 0;
})();
