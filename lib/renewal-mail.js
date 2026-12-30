// 연간 플랜 자동결제 7일 전 안내 메일 (약관 제6조에서 약속). api/billing/cron.js 와 lib/alba-billing.js 가 쓴다.
// 발송 방식은 api/admin/notify-answer.js 와 같다 (Resend, RESEND_API_KEY · RESEND_FROM).
// 개인정보: 로그에는 uid·상태만 남기고 이메일 주소는 남기지 않는다.

const DAY = 86400000;
const NOTICE_DAYS = 7;
const DEFAULT_FROM = '김실장 <noreply@kimsiljang.com>';
const CONTACT = 'kim@yumyum.im'; // 김실장 문의 주소는 하나로 쓴다 (푸터·약관과 같은 주소)
const SERVICE = {
  premium: { name: '원가계산기 프리미엄', url: 'https://www.kimsiljang.com/cal/' },
  alba: { name: '알바관리', url: 'https://www.kimsiljang.com/alba/' },
};

const won = (n) => Number(n || 0).toLocaleString('ko-KR') + '원';
// 한국 시간 기준 날짜
function koDate(iso) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600000);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

// 지금 이 구독에 안내를 보낼 때인지: 다음 결제가 연간이고, 해지하지 않았고, 결제일이 7일 안이며, 이 결제일로는 아직 안 보냈을 때
function noticeDue({ expiresAt, nextPeriod, cancelled, noticeFor }, now) {
  if (nextPeriod !== 'year' || cancelled || !expiresAt || noticeFor === expiresAt) return false;
  const left = new Date(expiresAt).getTime() - now;
  return left > 0 && left <= NOTICE_DAYS * DAY;
}

function buildMail({ product, payDate, amount }) {
  const svc = SERVICE[product] || SERVICE.premium;
  const date = koDate(payDate);
  const subject = `[김실장] ${svc.name} 연간 플랜이 ${date}에 자동 결제돼요`;
  const rows = [['서비스', `${svc.name} (연간)`], ['결제 예정일', date], ['결제 금액', `${won(amount)} (부가세 포함)`], ['이용 기간', '결제일부터 365일']];
  const html = `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:0;background:#f4f5f7;">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#191f28;">
  <div style="font-size:15px;font-weight:700;margin-bottom:18px;">김실장</div>
  <div style="background:#fff;border-radius:16px;padding:22px 20px;">
    <div style="font-size:18px;font-weight:800;margin-bottom:14px;">사장님, 연간 플랜 결제일이 다가와요</div>
    <table style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.7;">
      ${rows.map(([k, v]) => `<tr><td style="color:#6b7684;padding:4px 0;width:96px;">${k}</td><td style="font-weight:700;padding:4px 0;">${v}</td></tr>`).join('')}
    </table>
    <div style="border-left:4px solid #d1d5db;background:#f9fafb;border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.7;margin-top:16px;">
      계속 쓰실 거면 따로 하실 일은 없어요. 등록한 카드로 자동 결제돼요.<br>
      그만 쓰시려면 결제 예정일 전에 <strong>설정 → 구독 정보</strong>에서 정기결제를 해지해 주세요. 해지해도 ${date}까지는 그대로 쓸 수 있어요.
    </div>
    <a href="${svc.url}" style="display:block;margin-top:20px;background:#3b5fff;color:#fff;text-decoration:none;text-align:center;font-weight:700;font-size:15px;padding:13px 0;border-radius:12px;">구독 정보 보러 가기</a>
  </div>
  <div style="font-size:12px;color:#8b95a1;line-height:1.6;margin-top:16px;">
    연간 플랜은 다음 결제 7일 전에 미리 알려 드려요.<br>
    이 메일은 발신 전용이에요. 궁금한 점은 ${CONTACT} 로 보내 주세요.
  </div>
</div></body></html>`;
  const text = `사장님, 연간 플랜 결제일이 다가와요.

${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}

계속 쓰실 거면 따로 하실 일은 없어요. 등록한 카드로 자동 결제돼요.
그만 쓰시려면 결제 예정일 전에 설정 → 구독 정보에서 정기결제를 해지해 주세요. 해지해도 ${date}까지는 그대로 쓸 수 있어요.

구독 정보 보러 가기: ${svc.url}

연간 플랜은 다음 결제 7일 전에 미리 알려 드려요.
이 메일은 발신 전용이에요. 궁금한 점은 ${CONTACT} 로 보내 주세요.`;
  return { subject, html, text };
}

// 'sent' | 'no_key' | 'no_email' | 'failed' — 던지지 않는다 (메일 때문에 자동결제가 멈추면 안 된다)
async function sendRenewalNotice({ to, product, payDate, amount, uid }) {
  const tag = `[renewal-mail] ${product} ${uid || ''}`;
  try {
    if (!to) { console.log(tag, 'skipped: no email'); return 'no_email'; }
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) { console.warn(tag, 'no RESEND_API_KEY'); return 'no_key'; }
    const { subject, html, text } = buildMail({ product, payDate, amount });
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM || DEFAULT_FROM, to: [to], subject, html, text }),
    });
    if (!r.ok) { console.error(tag, 'resend status', r.status); return 'failed'; }
    console.log(tag, 'sent');
    return 'sent';
  } catch (e) {
    console.error(tag, 'error', (e && e.code) || '');
    return 'failed';
  }
}

module.exports = { noticeDue, buildMail, sendRenewalNotice, NOTICE_DAYS };
