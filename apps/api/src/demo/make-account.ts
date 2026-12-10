// `pnpm --filter @team-impact/api demo:account <email> [<email> …]`: a demo login for each email
// (docs/demo-mode-plan.md). Prints each fresh password once, then the DEMO_ACCOUNTS value to paste
// into the demo app's secret, with these logins added to any already in DEMO_ACCOUNTS. Nothing is
// written to disk; a password that's lost is replaced by running this again.
import { randomInt } from 'node:crypto';
import argon2 from 'argon2';
import { parseDemoAccounts } from './accounts';

// No look-alikes (0/O, 1/l/I), so a password read aloud or retyped works the first time.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const password = () =>
  Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  ).join('-');

const emails = process.argv.slice(2).map((e) => e.trim().toLowerCase());
if (emails.length === 0) {
  console.error('Usage: pnpm --filter @team-impact/api demo:account <email> [<email> …]');
  process.exit(1);
}

const accounts = new Map(
  process.env.DEMO_ACCOUNTS?.trim() ? parseDemoAccounts(process.env.DEMO_ACCOUNTS) : [],
);
console.log('Demo logins (send each person theirs; they are not shown again):\n');
for (const email of emails) {
  const fresh = password();
  accounts.set(email, await argon2.hash(fresh, { type: argon2.argon2id }));
  console.log(`  ${email}  ${fresh}`);
}
const value = [...accounts].map(([email, hash]) => `${email}:${hash}`).join(';');
parseDemoAccounts(value);
console.log(`\nDEMO_ACCOUNTS (secret, on the demo app's api service):\n\n${value}\n`);
