// The sign-in code email (recruiters' second step, src/identity/two-factor.ts): plain text, like
// the auth emails in identity/emails.ts. The code, how long it lasts, and what to do if it wasn't
// them. No links, no tracking, nothing about anyone else.
import type { MailMessage } from '../identity/mailer';

export const signInCodeEmail = (input: {
  to: string;
  firstName: string;
  code: string;
  minutes: number;
}): MailMessage => ({
  to: input.to,
  subject: `${input.code} is your Team Impact sign-in code`,
  text: [
    `Hi ${input.firstName},`,
    '',
    'Your Team Impact sign-in code is:',
    '',
    `    ${input.code}`,
    '',
    `It works once, for ${input.minutes} minutes. Team Impact will never ask you for it by phone or email.`,
    'If you didn’t just sign in, someone has your password: reset it now with “Forgot your password?” on the sign-in page.',
    '',
    'Team Impact',
  ].join('\n'),
});
