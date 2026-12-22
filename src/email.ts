/** Sends a message through Cloudflare's Email Routing: plain text, with an
 *  HTML part when the mail has one. Without a recipient or the mail binding,
 *  or in local development, it prints the text instead. */
import { EmailMessage } from 'cloudflare:email';
import type { Env } from './env.ts';
import type { Mail } from './stats.ts';

/** Base64 of the UTF-8 bytes in 76-character lines: the HTML part's lines
 *  are longer than the 998 bytes a mail line can hold. */
function base64Lines(s: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return (btoa(bin).match(/.{1,76}/g) ?? []).join('\r\n');
}

const part = (type: string, body: string): string[] => [`Content-Type: text/${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', base64Lines(body)];

export async function send(env: Env, mail: Mail, now: Date): Promise<void> {
  const to = env.ALERT_TO;
  if (!to || !env.EMAIL || env.DEV === '1') {
    const reason = !to ? 'ALERT_TO unset' : !env.EMAIL ? 'EMAIL unset' : 'DEV';
    console.log(`mail not sent (${reason}):\n${mail.subject}\n\n${mail.text}`);
    return;
  }
  const domain = env.EMAIL_FROM.split('@')[1] ?? 'localhost';
  const id = crypto.randomUUID();
  const boundary = `=_${id}`;
  const text = part('plain', mail.text.replace(/\r?\n/g, '\r\n'));
  const raw = [
    `From: AI Release Log <${env.EMAIL_FROM}>`,
    `To: ${to}`,
    // the subject stays ASCII, so it needs no encoding
    `Subject: ${mail.subject.replace(/[^\x20-\x7e]/g, '-')}`,
    `Date: ${now.toUTCString().replace(/GMT$/, '+0000')}`,
    `Message-ID: <${id}@${domain}>`,
    'MIME-Version: 1.0',
    ...(mail.html === undefined
      ? text
      : [`Content-Type: multipart/alternative; boundary="${boundary}"`, '', `--${boundary}`, ...text, `--${boundary}`, ...part('html', mail.html), `--${boundary}--`, '']),
  ].join('\r\n');
  await env.EMAIL.send(new EmailMessage(env.EMAIL_FROM, to, raw));
}
