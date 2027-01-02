// 앱스토어 스크린샷용 원본 화면 4장을 찍는다 (android/play-store/tools/capture-store.mjs 를 아이폰 크기로 고친 것).
// 원래 설명: 구글 플레이 스크린샷용 원본 화면 4장을 찍는다 (원가계산기 체험 화면 ?demo=1, 예시 가게 "김실장 베이커리").
// instagram/tools/capture.mjs 를 복사해 스토어용(3배 선명도, 4장)으로 고친 것. 이 PC 안에서만 돌고 운영 주소·로그인은 쓰지 않는다.
// 쓰는 법: node capture-store.mjs   →  raw/s1~s4.png (1170×2538)  →  python compose.py 로 합성
// 아이패드용 (버전 1.1, 아이패드 지원 때): node capture-store.mjs --device ipad   →  raw/ipad/s1~s4.png (가로 2732×2048 = 화면 1366×1024 · 2배)
//   이어서 python compose-ipad.py → ../screenshots/ipad/ (App Store Connect '아이패드 13형' 칸 크기). --device 를 안 붙이면 예전과 똑같이 아이폰용을 찍는다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '../../..');                       // cost-calculator 저장소 (읽기만)
const RAW_DIR = path.join(HERE, 'raw');
// puppeteer-core 는 instagram/tools 에 설치된 것을 빌려 쓴다
const require = createRequire(path.resolve(HERE, '../../../../instagram/tools/package.json'));
const puppeteer = require('puppeteer-core');
const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(p => p && fs.existsSync(p));

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const FIX_DATE = arg('date', '2026-12-28');
const MENU_NAME = arg('menu', '크루아상');
// 찍을 기기. 기본은 아이폰(예전 그대로). ipad 는 13형 가로 화면
const DEVICES = {
  // 합성할 때 화면 칸이 692×1500 이라 같은 비율(390×846)로, 3배 선명도로 찍는다 — 아이폰 이미지(1290×2796)의 화면 칸 비율
  iphone: { dir: RAW_DIR, viewport: { width: 390, height: 810, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  // 아이패드 13형 가로: 1366×1024 를 2배로 찍어 2732×2048. compose-ipad.py 로 제목을 붙인다
  ipad: { dir: path.join(RAW_DIR, 'ipad'), viewport: { width: 1366, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
};
const DEVICE = arg('device', 'iphone');
if (!DEVICES[DEVICE]) { console.error(`--device 는 iphone 또는 ipad 만 돼요 (받은 값: ${DEVICE})`); process.exit(1); }
const OUT_DIR = DEVICES[DEVICE].dir;
const FONT_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(APP_ROOT, p);
    if (!file.startsWith(APP_ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  if (!CHROME) throw new Error('크롬을 찾지 못했어요. CHROME_PATH 로 chrome.exe 위치를 알려 주세요.');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await startServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--no-first-run', '--disable-extensions'] });
  const blocked = new Set();
  try {
    const page = await browser.newPage();
    await page.setViewport(DEVICES[DEVICE].viewport);
    await page.setRequestInterception(true);
    page.on('request', req => {
      const u = new URL(req.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:' || u.origin === origin) return req.continue();
      if (FONT_HOSTS.includes(u.hostname) && req.method() === 'GET' && /pretendard|\/css2|fonts\.gstatic/.test(req.url())) return req.continue();
      blocked.add(u.hostname);
      req.abort();
    });
    page.on('pageerror', e => console.warn('[화면 오류]', e.message));
    if (FIX_DATE !== 'today') {
      await page.evaluateOnNewDocument(iso => {
        const fixed = new Date(iso + 'T12:00:00').getTime();
        const RealDate = Date;
        class FakeDate extends RealDate {
          constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
          static now() { return fixed; }
        }
        window.Date = FakeDate;
      }, FIX_DATE);
    }
    await page.evaluateOnNewDocument(() => {
      if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('capture'));
    });
    await page.goto(`${origin}/cost-calculator/index.html?demo=1`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await sleep(800);
    await page.addStyleTag({ content: `
      .toast, #toast, .install-banner, #install-banner, #pwa-install-banner { display: none !important; }
      *, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }
    ` });
    const shot = async name => {
      await sleep(400);
      const bad = await page.evaluate(() => (document.body.innerText.match(/NaN|undefined|Infinity|\[object Object\]|돈까스|돈가스/g) || []).join(','));
      if (bad) console.warn(`[확인 필요] ${name}: 화면에 ${bad} 가 보여요`);
      const file = path.join(OUT_DIR, name + '.png');
      await page.screenshot({ path: file });
      console.log('저장:', file);
    };

    // 아이패드: 왼쪽 목록 + 오른쪽 내용이 함께 보이게, 내용을 연 화면으로 찍는다
    if (DEVICE === 'ipad') {
      // s1) 영수증 — 영수증을 하나 연 화면
      await page.evaluate(() => { navTo('ingredients'); switchIngTab('receipt'); window.scrollTo(0, 0); });
      await sleep(400);
      await page.evaluate(() => { const id = (state.purchaseItems.find(x => x.receiptId && x.purchaseDate === '2026-12-03') || state.purchaseItems.find(x => x.receiptId)).receiptId; return openReceiptDetail(id); });
      await sleep(900);
      await shot('s1');
      // s2) 메뉴 원가 — 메뉴를 하나 연 화면
      await page.evaluate(name => { navTo('menus'); window.scrollTo(0, 0); const m = state.menus.find(x => x.name === name) || state.menus[0]; openMenuEditor(m.id); }, MENU_NAME);
      await sleep(600);
      await shot('s2');
      // s3) 식자재 품목 — 식자재를 하나 연 화면
      await page.evaluate(() => { navTo('ingredients'); switchIngTab('ingredient'); window.scrollTo(0, 0); const g = state.ingredients.find(x => x.name === '버터') || state.ingredients[0]; openIngredientEditor(g.id); });
      await sleep(600);
      await shot('s3');
      // s4) 분석
      await page.evaluate(() => { navTo('stats'); window.scrollTo(0, 0); });
      await shot('s4');
      console.log('끝. 아이패드 2732×2048 · 막은 외부 주소: ' + ([...blocked].join(', ') || '없음'));
      return;
    }

    // s1) 식자재 품목
    await page.evaluate(() => { navTo('ingredients'); switchIngTab('ingredient'); window.scrollTo(0, 0); });
    await shot('s1');
    // s2) 메뉴 원가 목록
    await page.evaluate(() => { navTo('menus'); window.scrollTo(0, 0); });
    await shot('s2');
    // s3) 메뉴 수정 창 — 원가율 결과와 어드바이스
    const info = await page.evaluate(name => {
      const m = state.menus.find(x => x.name === name) || state.menus[0];
      openMenuEditor(m.id);
      return m.name;
    }, MENU_NAME);
    await sleep(500);
    const pos = await page.evaluate(() => {
      const sheet = document.getElementById('editor-sheet');
      const els = [sheet, ...sheet.querySelectorAll('*')].filter(e => e.scrollHeight - e.clientHeight > 20 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      els.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
      const sc = els[0];
      if (!sc) return 'not found';
      sc.scrollTop = sc.scrollHeight;   // 맨 아래: 원가율 결과와 어드바이스 (재료와 원가율 사이에 빈 '메뉴 사진' 칸이 있어 한 화면에 같이 담기지 않는다)
      return sc.scrollTop + '/' + (sc.scrollHeight - sc.clientHeight);
    });
    console.log('메뉴 수정 창:', info, '스크롤', pos);
    await shot('s3');
    await page.evaluate(() => closeSheet());
    await sleep(300);
    // s4) 분석
    await page.evaluate(() => { navTo('stats'); window.scrollTo(0, 0); });
    await shot('s4');
    console.log(`끝. 기기: ${DEVICE} (${DEVICES[DEVICE].viewport.width * DEVICES[DEVICE].viewport.deviceScaleFactor}×${DEVICES[DEVICE].viewport.height * DEVICES[DEVICE].viewport.deviceScaleFactor}) · 화면 속 오늘: ${FIX_DATE} · 막은 외부 주소: ${[...blocked].join(', ') || '없음'}`);
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
}
main().catch(e => { console.error(e); process.exit(1); });
