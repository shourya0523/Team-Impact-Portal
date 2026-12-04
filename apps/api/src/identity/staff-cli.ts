// Creates a Team Impact staff account, or promotes an existing one (staff.ts says how).
//
//   DATABASE_URL=… pnpm --filter @team-impact/api staff:create \
//     --email maya@teamimpact.org --first Maya --last Chen --birth-date 1990-05-01
//
// The password is never a flag (it would land in shell history): it is asked for on the
// terminal without echo, or read from the first line of stdin when piped. Only DATABASE_URL is
// needed; nothing is emailed. See docs/auth.md ("Staff accounts") for running it against staging.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { createDb } from '../db/client';
import { staffNeeds, upsertStaff } from './staff';

const USAGE = `Usage: pnpm --filter @team-impact/api staff:create --email <address>
  [--first <name> --last <name> --birth-date YYYY-MM-DD]   needed for a new account
  [--set-password]                                         replace an existing account's password`;

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    email: { type: 'string' },
    first: { type: 'string' },
    last: { type: 'string' },
    'birth-date': { type: 'string' },
    'set-password': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help || !values.email) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

/** One line from stdin. On a terminal the typing isn't echoed. */
const readSecret = (prompt: string) =>
  new Promise<string>((resolve) => {
    const tty = Boolean(process.stdin.isTTY);
    let muted = false;
    const output = new Writable({
      write(chunk, _encoding, done) {
        if (!muted) process.stdout.write(chunk);
        done();
      },
    });
    const rl = createInterface({ input: process.stdin, output, terminal: tty });
    rl.question(prompt, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = tty;
  });

const askPassword = async () => {
  const password = await readSecret('Password (12 to 128 characters): ');
  if (process.stdin.isTTY && (await readSecret('Same password again: ')) !== password) {
    console.error('The passwords don’t match. Nothing was changed.');
    process.exit(1);
  }
  return password;
};

const { db, close } = createDb(databaseUrl);
try {
  const needs = await staffNeeds(db, values.email);
  if (needs.details && !(values.first && values.last && values['birth-date'])) {
    console.error(`No account uses that address yet, so a new one needs its details.\n${USAGE}`);
    process.exit(1);
  }
  const password = needs.password || values['set-password'] ? await askPassword() : undefined;

  const result = await upsertStaff(db, {
    email: values.email,
    firstName: values.first,
    lastName: values.last,
    birthDate: values['birth-date'],
    password,
  });
  if (result.outcome === 'refused') {
    console.error(`Refused: ${result.reason}`);
    process.exitCode = 1;
  } else {
    const what = {
      created: 'Created a staff account',
      promoted: 'Promoted the account to staff',
      already_staff: 'Already staff; updated',
    }[result.outcome];
    // No email or password in the output: it may be pasted into a ticket.
    console.log(
      `${what} (user ${result.userId}).${result.passwordSet ? ' Password set.' : ''} ` +
        'Its sessions were ended; it signs in on the portal with email and password.',
    );
  }
} finally {
  await close();
}
