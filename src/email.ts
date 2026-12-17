/** Sends a plain-text message through Cloudflare's Email Routing. Without a
 *  recipient, or in local development, it prints the message instead. */
import { EmailMessage } from 'cloudflare:email';
import type { Env } from './env.ts';
import type { Mail } from './stats.ts';

export async function send(env: Env, mail: Mail, now: Date): Promise<void> {
  const to = env.ALERT_TO;
  if (!to || !env.EMAIL || env.DEV === '1') {
    console.log(`mail not sent (${to ? 'DEV' : 'ALERT_TO unset'}):\n${mail.subject}\n\n${mail.text}`);
    return;
  }
  const domain = env.EMAIL_FROM.split('@')[1] ?? 'localhost';
  const raw = [
    `From: AI Lab Releases <${env.EMAIL_FROM}>`,
    `To: ${to}`,
    // the subject stays ASCII, so it needs no encoding
    `Subject: ${mail.subject.replace(/[^\x20-\x7e]/g, '-')}`,
    `Date: ${now.toUTCString().replace(/GMT$/, '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    mail.text.replace(/\r?\n/g, '\r\n'),
  ].join('\r\n');
  await env.EMAIL.send(new EmailMessage(env.EMAIL_FROM, to, raw));
}
