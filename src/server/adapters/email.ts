import { env } from '../env';
import { logInfo } from '../log';

export interface Mailer {
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}

const brevo: Mailer = {
  async send({ to, subject, text }) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env().BREVO_API_KEY!, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { email: env().EMAIL_FROM, name: env().EMAIL_FROM_NAME },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
    });
    if (!response.ok) throw new Error(`Email API answered ${response.status}`);
  },
};

const developmentConsole: Mailer = {
  async send({ to, subject, text }) {
    logInfo(`Email (development only) to ${to}\n${subject}\n${text}`);
  },
};

/** Null when no email can be sent: members then ask the admin for a reset link. */
export function mailer(): Mailer | null {
  if (env().BREVO_API_KEY && env().EMAIL_FROM) return brevo;
  return env().isProduction ? null : developmentConsole;
}
