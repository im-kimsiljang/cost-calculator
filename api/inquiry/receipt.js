// 홈페이지 문의 접수 안내 메일: 김실장 홈(www.kimsiljang.com)의 문의 폼으로 글을 남기면, 적어 준 이메일로 "접수되었어요" 1통을 보낸다.
//
// POST /api/inquiry/receipt   body: { id }   (id = 방금 저장한 feedbacks 문서 이름)
// 응답: { ok: true, sent: true } | { ok: true, skipped: true, reason }
//
// 아무 주소로나 메일을 보내는 통로가 되지 않도록:
// - 받는 주소는 요청이 아니라 저장된 문의(feedbacks/{id}.userEmail)에서 읽는다. 홈 문의(source 'home')만, 저장된 지 10분 안의 것만.
// - 같은 문의는 한 번만 보낸다(receiptMailedAt). 전체로 1시간에 30통까지만 보낸다.
// - 메일 내용은 정해진 글이다. 방문자가 쓴 글은 넣지 않는다(문의 종류만 정해진 세 가지 중 하나로).
// 발송 방식은 api/admin/notify-answer.js 와 같다 (Resend, RESEND_API_KEY · RESEND_FROM).
// 개인정보: 로그에는 문의 id 와 상태만 남기고 이메일 주소·문의 내용은 남기지 않는다.
const { getFirestore } = require('../../lib/firebase-admin');

const DEFAULT_FROM = '김실장 <noreply@kimsiljang.com>';
const HOME_URL = 'https://www.kimsiljang.com/';
const FRESH_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000, HOUR_MAX = 30;
const CATEGORIES = ['서비스 요청', '이용 문의', '제휴·기타'];
const okEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 80;

function buildMail(category) {
  const kind = CATEGORIES.includes(category) ? category : '문의';
  const subject = '[김실장] 문의가 접수되었어요';
  const html = `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:0;background:#f4f5f7;">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#191f28;">
  <div style="font-size:15px;font-weight:700;margin-bottom:18px;">김실장</div>
  <div style="background:#fff;border-radius:16px;padding:22px 20px;">
    <div style="font-size:18px;font-weight:800;margin-bottom:10px;">사장님, 문의가 잘 접수되었어요</div>
    <div style="font-size:14px;line-height:1.7;">
      김실장 홈페이지에 남겨 주신 글(${kind})을 잘 받았어요.<br>
      확인한 뒤 이 메일 주소로 답변드릴게요.
    </div>
    <a href="${HOME_URL}" style="display:block;margin-top:20px;background:#3b5fff;color:#fff;text-decoration:none;text-align:center;font-weight:700;font-size:15px;padding:13px 0;border-radius:12px;">김실장 홈으로 가기</a>
  </div>
  <div style="font-size:12px;color:#8b95a1;line-height:1.6;margin-top:16px;">
    김실장 홈페이지 문의 폼에 이 메일 주소가 적혀 보내드리는 안내예요. 문의를 남긴 적이 없다면 이 메일은 무시해 주세요.<br>
    이 메일은 발신 전용이라 회신하셔도 받지 못해요.
  </div>
</div></body></html>`;
  const text = `사장님, 문의가 잘 접수되었어요.

김실장 홈페이지에 남겨 주신 글(${kind})을 잘 받았어요.
확인한 뒤 이 메일 주소로 답변드릴게요.

김실장 홈: ${HOME_URL}

김실장 홈페이지 문의 폼에 이 메일 주소가 적혀 보내드리는 안내예요. 문의를 남긴 적이 없다면 이 메일은 무시해 주세요.
이 메일은 발신 전용이라 회신하셔도 받지 못해요.`;
  return { subject, html, text };
}

// 슬랙 #contact 알림: 새 문의가 왔다는 사실과 종류만 알린다. 같은 문의는 한 번만(slackNotifiedAt).
// 이름·연락처·이메일·문의 내용은 슬랙에 보내지 않는다(내용은 관리 화면에서 본다). 실패해도 접수·메일에는 영향이 없다.
// SLACK_CONTACT_WEBHOOK_URL(슬랙 수신 웹훅 주소)이 없으면 아무것도 하지 않는다.
async function notifySlack(ref, f, id, now) {
  const url = process.env.SLACK_CONTACT_WEBHOOK_URL;
  if (!url || f.slackNotifiedAt) return;
  try {
    await ref.update({ slackNotifiedAt: now });
    const kind = CATEGORIES.includes(f.category) ? f.category : '문의';
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `📩 홈페이지에 새 문의가 왔어요 — *${kind}*\n내용은 관리 화면의 고객 의견에서 확인해 주세요.` }),
    });
    if (!r.ok) console.error('[inquiry/receipt]', id, 'slack status', r.status);
  } catch (e) {
    console.error('[inquiry/receipt]', id, 'slack failed');
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  const id = String((body || {}).id || '').trim();
  if (!/^home_\d{10,16}_[a-z0-9]{1,10}$/.test(id)) return res.status(400).json({ error: 'bad_request' });

  try {
    const db = getFirestore();
    const ref = db.collection('feedbacks').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: 'not_found' });
    const f = snap.data();
    const now = Date.now();
    const age = now - new Date(f.createdAt || 0).getTime();
    if (f.source !== 'home' || f.uid !== 'guest' || !(age >= -60000 && age < FRESH_MS)) return res.status(200).json({ ok: true, skipped: true, reason: 'not_eligible' });
    await notifySlack(ref, f, id, now); // 메일을 못 보내는 경우에도 알림은 나간다
    if (f.receiptMailedAt) return res.status(200).json({ ok: true, skipped: true, reason: 'already_sent' });
    const email = String(f.userEmail || '').trim();
    if (!okEmail(email)) return res.status(200).json({ ok: true, skipped: true, reason: 'no_email' });

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) { console.warn('[inquiry/receipt]', id, 'no RESEND_API_KEY'); return res.status(503).json({ error: 'mail_not_configured' }); }

    // 1시간에 보낼 수 있는 수를 넘으면 건너뛴다 (문의 자체는 이미 저장돼 있다)
    const capRef = db.collection('mail_caps').doc('inquiry_receipt');
    const allowed = await db.runTransaction(async (tx) => {
      const c = await tx.get(capRef);
      const sent = ((c.exists && c.data().sent) || []).filter(t => now - t < HOUR_MS);
      if (sent.length >= HOUR_MAX) return false;
      tx.set(capRef, { sent: [...sent, now] });
      return true;
    });
    if (!allowed) { console.warn('[inquiry/receipt]', id, 'skipped: hourly cap'); return res.status(200).json({ ok: true, skipped: true, reason: 'cap' }); }

    await ref.update({ receiptMailedAt: now }); // 먼저 표시해서 같은 문의로 두 번 나가지 않게
    const { subject, html, text } = buildMail(f.category);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || DEFAULT_FROM, to: [email], subject, html, text }),
    });
    if (!r.ok) { console.error('[inquiry/receipt]', id, 'resend status', r.status); return res.status(502).json({ error: 'send_failed' }); }
    console.log('[inquiry/receipt]', id, 'sent');
    return res.status(200).json({ ok: true, sent: true });
  } catch (e) {
    console.error('[inquiry/receipt]', id, e && e.code || '');
    return res.status(500).json({ error: 'failed' });
  }
};
module.exports.buildMail = buildMail;
