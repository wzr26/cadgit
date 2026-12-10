/**
 * Mẫu mail tiếng Việt (bản HTML đơn giản + bản chữ): xác thực email và đặt
 * lại mật khẩu. Link chứa mã dùng một lần; mail không bao giờ chứa mật khẩu.
 */

import type { MailMessage } from './mailer.js';

/** Khung HTML tối giản (không CSS ngoài, hiển thị được trong mọi client). */
function htmlShell(title: string, heading: string, paragraphs: string[], link: { url: string; label: string } | null): string {
  const items = paragraphs.map((text) => `<p>${text}</p>`).join('\n');
  const button =
    link === null
      ? ''
      : `<p><a href="${link.url}">${link.label}</a></p><p>Nếu nút không bấm được, chép đường dẫn này vào trình duyệt:<br>${link.url}</p>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${heading}</h1>${items}${button}</body></html>`;
}

/** Mail xác thực địa chỉ (đăng ký mới hoặc đổi email). */
export function verifyEmailMail(to: string, link: string): MailMessage {
  const subject = '[cadgit] Xác thực địa chỉ email';
  const text = [
    'Chào bạn,',
    '',
    'Hãy bấm vào đường dẫn sau trong 24 giờ để xác thực địa chỉ email của tài khoản cadgit:',
    '',
    link,
    '',
    'Nếu bạn không tạo tài khoản này, hãy bỏ qua mail này.',
    '— Nhóm cadgit',
  ].join('\n');
  const html = htmlShell(subject, subject, ['Hãy bấm vào nút dưới đây trong <strong>24 giờ</strong> để xác thực địa chỉ email của tài khoản cadgit.', 'Nếu bạn không tạo tài khoản này, hãy bỏ qua mail này.'], {
    url: link,
    label: 'Xác thực email',
  });
  return { to, subject, text, html };
}

/** Mail đặt lại mật khẩu (link hiệu lực 1 giờ). */
export function resetPasswordMail(to: string, link: string): MailMessage {
  const subject = '[cadgit] Đặt lại mật khẩu';
  const text = [
    'Chào bạn,',
    '',
    'Hãy bấm vào đường dẫn sau trong 1 giờ để đặt mật khẩu mới cho tài khoản cadgit:',
    '',
    link,
    '',
    'Nếu bạn không yêu cầu, hãy bỏ qua mail này (mật khẩu cũ vẫn dùng được).',
    '— Nhóm cadgit',
  ].join('\n');
  const html = htmlShell(subject, subject, ['Hãy bấm vào nút dưới đây trong <strong>1 giờ</strong> để đặt mật khẩu mới cho tài khoản cadgit.', 'Nếu bạn không yêu cầu, hãy bỏ qua mail này (mật khẩu cũ vẫn dùng được).'], {
    url: link,
    label: 'Đặt mật khẩu mới',
  });
  return { to, subject, text, html };
}

/** Đường dẫn xác thực/đặt lại từ mã token (mã nằm trong query, không trong log server). */
export function verifyLink(publicUrl: string, token: string): string {
  return `${publicUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
}

/** Đường dẫn đặt lại mật khẩu từ mã token. */
export function resetLink(publicUrl: string, token: string): string {
  return `${publicUrl.replace(/\/$/, '')}/password/reset?token=${encodeURIComponent(token)}`;
}
