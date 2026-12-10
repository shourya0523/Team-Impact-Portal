// =============================================================================================
// Demo logins (docs/demo-mode-plan.md): one per person we give the demo to.
//
// They live in the DEMO_ACCOUNTS secret, not the database, so reseeding the demo world (which
// empties every table) never removes them. Format: `email:argon2hash` entries separated by `;`
// (argon2 hashes contain commas, never semicolons or colons). `pnpm demo:account <email>` makes one.
// Revoking a login is removing its entry and redeploying.
// =============================================================================================
import argon2 from 'argon2';

/** A login's email (lower case) → its argon2 hash. */
export type DemoAccounts = ReadonlyMap<string, string>;

const EMAIL = /^[^\s@:;]+@[^\s@:;]+\.[^\s@:;]+$/;

/** Parses DEMO_ACCOUNTS; throws on an entry that isn't `email:argon2hash`, naming only its email. */
export const parseDemoAccounts = (value: string): DemoAccounts => {
  const accounts = new Map<string, string>();
  for (const entry of value.split(';')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    const email = trimmed.slice(0, colon).trim().toLowerCase();
    const hash = trimmed.slice(colon + 1).trim();
    if (colon < 1 || !EMAIL.test(email)) throw new Error('An entry has no valid email');
    if (!hash.startsWith('$argon2')) throw new Error(`The entry for ${email} has no argon2 hash`);
    if (accounts.has(email)) throw new Error(`${email} is listed twice`);
    accounts.set(email, hash);
  }
  if (accounts.size === 0) throw new Error('No logins listed');
  return accounts;
};

/** Made once, so an unknown email costs a real argon2 check too and answers no faster. */
let decoy: Promise<string> | undefined;

/**
 * Whether `password` is right for `email`. Unknown emails still run a check against a decoy hash,
 * so neither the answer nor its timing says which emails have a login.
 */
export const checkDemoLogin = async (
  accounts: DemoAccounts,
  email: string,
  password: string,
): Promise<string | null> => {
  const key = email.trim().toLowerCase();
  const hash = accounts.get(key);
  decoy ??= argon2.hash('decoy-password-never-used', { type: argon2.argon2id });
  const ok = await argon2.verify(hash ?? (await decoy), password).catch(() => false);
  return ok && hash ? key : null;
};
