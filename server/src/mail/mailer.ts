/**
 * Gửi mail qua SMTP chung (`nodemailer`).
 *
 * Cấu hình từ `server/src/config.ts`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
 * `SMTP_PASSWORD`, `SMTP_SECURE`, `MAIL_FROM`, `PUBLIC_URL`. Dev/test trỏ về
 * Mailpit (`127.0.0.1:1025`); production bắt buộc đặt `SMTP_HOST` riêng.
 */

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

import type { Config } from '../config.js';

/** Thông tin SMTP đã kiểm tra (không chứa mật khẩu dạng thô khi log). */
export interface MailSettings {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly user: string;
  readonly password: string;
  readonly from: string;
  readonly publicUrl: string;
}

/** Lấy cấu hình mail từ config server. */
export function mailSettingsOf(config: Config): MailSettings {
  return {
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    user: config.smtp.user,
    password: config.smtp.password,
    from: config.mailFrom,
    publicUrl: config.publicUrl,
  };
}

let sharedTransporter: Transporter | undefined;
let sharedKey: string | undefined;

/** Transporter dùng chung (giữ kết nối SMTP giữa các lần gửi). */
export function mailTransporter(settings: MailSettings): Transporter {
  const key = `${settings.host}:${settings.port}:${settings.user}`;
  if (sharedTransporter === undefined || sharedKey !== key) {
    sharedTransporter = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: settings.user.length > 0 ? { user: settings.user, pass: settings.password } : undefined,
    });
    sharedKey = key;
  }
  return sharedTransporter;
}

/** Xoá transporter dùng chung (dùng trong test để đổi cấu hình). */
export function resetMailTransporter(): void {
  sharedTransporter = undefined;
  sharedKey = undefined;
}

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** Gửi một mail (text + HTML). Không bao giờ gửi mật khẩu. */
export async function sendMail(settings: MailSettings, message: MailMessage): Promise<void> {
  await mailTransporter(settings).sendMail({
    from: settings.from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}
