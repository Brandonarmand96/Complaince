import nodemailer, { type Transporter } from 'nodemailer';
export interface MailMessage { to: string; subject: string; text: string }
export interface Mailer { send(message: MailMessage): Promise<void> }
export interface SmtpConfig { host: string; port: number; from: string; secure?: boolean; requireTls?: boolean; user?: string; password?: string }
export function createSmtpMailer(config: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.secure ?? false, requireTLS: config.requireTls ?? false,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    ...(config.user ? { auth: { user: config.user, pass: config.password ?? '' } } : {}),
  });
  return { async send(message) { await transport.sendMail({ from: config.from, ...message }); } };
}
export function createCaptureMailer() {
  const messages: MailMessage[] = [];
  const transport: Transporter = nodemailer.createTransport({ jsonTransport: true });
  return { messages, async send(message: MailMessage) { await transport.sendMail({ from: 'capture@complyos.local', ...message }); messages.push(message); } } satisfies Mailer & { messages: MailMessage[] };
}
