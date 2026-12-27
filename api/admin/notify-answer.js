// 커뮤니티 답변 알림 메일: 운영자가 답변을 처음 달면 글쓴이의 Google 로그인 이메일로 1통 보낸다.
//
// POST /api/admin/notify-answer   Authorization: Bearer <관리자 ID 토큰>
// body: { postId }
// 응답: { ok: true, sent: true } | { ok: true, skipped: true, reason }
// 같은 글은 한 번만 보낸다(posts/{id}.answerMailedAt). 답변을 고쳐도 다시 보내지 않는다.
// 개인정보: 로그에는 postId와 상태만 남기고 이메일 주소·답변 내용은 남기지 않는다.
const { admin } = require('../../lib/firebase-admin');
const { requireActiveAdmin } = require('../../lib/admin-auth');

// 공통 커뮤니티(홈)로 보낸다. 어느 서비스에서 쓴 글이든 여기서 보인다.
const APP_URL = 'https://www.kimsiljang.com/community/';
const DEFAULT_FROM = '김실장 <noreply@kimsiljang.com>';

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function buildMail(title, answer) {
  const subject = '[김실장] 남기신 글에 답변이 달렸어요';
  const answerHtml = esc(answer).replace(/\n/g, '<br>');
  const html = `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:0;background:#f4f5f7;">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#191f28;">
  <div style="font-size:15px;font-weight:700;margin-bottom:18px;">김실장</div>
  <div style="background:#fff;border-radius:16px;padding:22px 20px;">
    <div style="font-size:18px;font-weight:800;margin-bottom:6px;">사장님, 남기신 글에 답변이 달렸어요</div>
    <div style="font-size:13px;color:#6b7684;margin-bottom:16px;">글 제목: ${esc(title)}</div>
    <div style="border-left:4px solid #d1d5db;background:#f9fafb;border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.7;">
      <div style="font-size:12px;font-weight:800;margin-bottom:6px;">김실장 답변</div>
      ${answerHtml}
    </div>
    <a href="${APP_URL}" style="display:block;margin-top:20px;background:#3b5fff;color:#fff;text-decoration:none;text-align:center;font-weight:700;font-size:15px;padding:13px 0;border-radius:12px;">답변 보러 가기</a>
  </div>
  <div style="font-size:12px;color:#8b95a1;line-height:1.6;margin-top:16px;">
    김실장 커뮤니티에 남기신 글에 답변이 달려 보내드리는 알림이에요.<br>
    이 메일은 발신 전용이라 회신하셔도 받지 못해요. 더 하실 말씀은 커뮤니티에 남겨 주세요.
  </div>
</div></body></html>`;
  const text = `사장님, 남기신 글에 답변이 달렸어요.

글 제목: ${title}

[김실장 답변]
${answer}

답변 보러 가기: ${APP_URL}

김실장 커뮤니티에 남기신 글에 답변이 달려 보내드리는 알림이에요.
이 메일은 발신 전용이라 회신하셔도 받지 못해요.`;
  return { subject, html, text };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const postId = String((req.body || {}).postId || '').trim();
  try {
    const { db } = await requireActiveAdmin(req);
    if (!postId || postId.includes('/')) return res.status(400).json({ error: '글 정보가 없어요.' });

    const ref = db.collection('posts').doc(postId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: '글을 찾지 못했어요.' });
    const p = snap.data();
    const answer = p.answer && typeof p.answer.body === 'string' ? p.answer.body.trim() : '';
    if (!answer) return res.status(400).json({ error: '답변이 없어요.' });
    if (p.answerMailedAt) return res.status(200).json({ ok: true, skipped: true, reason: 'already_sent' });

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.warn('[admin/notify-answer]', postId, 'no RESEND_API_KEY');
      return res.status(503).json({ error: '메일 설정이 아직 안 됐어요.' });
    }

    let email = '';
    try { email = (await admin.auth().getUser(p.uid)).email || ''; }
    catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
    if (!email) {
      console.log('[admin/notify-answer]', postId, 'skipped: no email');
      return res.status(200).json({ ok: true, skipped: true, reason: 'no_email' });
    }

    const { subject, html, text } = buildMail(p.title || '', answer);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || DEFAULT_FROM, to: [email], subject, html, text }),
    });
    if (!r.ok) {
      console.error('[admin/notify-answer]', postId, 'resend status', r.status);
      return res.status(502).json({ error: '메일을 보내지 못했어요.' });
    }
    await ref.update({ answerMailedAt: Date.now() });
    console.log('[admin/notify-answer]', postId, 'sent');
    return res.status(200).json({ ok: true, sent: true });
  } catch (e) {
    console.error('[admin/notify-answer]', postId, e.code || '', e.status || '');
    return res.status(e.status || 500).json({ error: e.status ? e.message : '메일을 보내지 못했어요.' });
  }
};
