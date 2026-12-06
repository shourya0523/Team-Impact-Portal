// =============================================================================================
// Team Impact staff accounts. Staff never sign up (PRD §2: "internal"); the server makes them.
// `staff-cli.ts` runs this against a database: `pnpm --filter @team-impact/api staff:create`.
//
//   - A new address becomes a verified staff account with the password given. No email is sent:
//     whoever runs the script vouches for the person, and hands the password over in person.
//   - An existing, verified account is promoted to staff and keeps its password.
//   - An existing account that never verified its email may be someone else holding the address,
//     so it is only promoted with a new password, which replaces theirs.
//
// Either way the account's sessions end, so the new role applies from the next sign-in, and a
// recruiter's company link is dropped (staff belong to no company), as is any two-factor set-up
// (only recruiters have it, and the athlete app staff also use has no screens for it). Staff are
// adults by role, so no birth date is needed (users_dob_check); one given is still checked.
// =============================================================================================
import { ageBand, ageOn, CalendarDate, PersonName } from '@team-impact/contracts';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { hashPassword, PASSWORD_LENGTH } from './auth';

export const StaffInput = z.object({
  email: z
    .email()
    .trim()
    .transform((e) => e.toLowerCase()),
  firstName: PersonName.optional(),
  lastName: PersonName.optional(),
  /** Optional: staff are adults by role. If given, it must be 18 or over; never shown. */
  birthDate: CalendarDate.optional(),
  /** Needed for a new account or an unverified one; otherwise replaces theirs if given. */
  password: z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max).optional(),
});
export type StaffInput = z.input<typeof StaffInput>;

export type StaffResult =
  | { outcome: 'created' | 'promoted' | 'already_staff'; userId: string; passwordSet: boolean }
  | { outcome: 'refused'; reason: string };

const refused = (reason: string): StaffResult => ({ outcome: 'refused', reason });

const adult = (birthDate: string) => ageBand(ageOn(birthDate)) === 'adult';

/** What the script would need to ask for before `upsertStaff` can run, given the address. */
export const staffNeeds = async (db: Db, email: string) => {
  const [user] = await db
    .select({ emailVerified: schema.users.emailVerified, deletedAt: schema.users.deletedAt })
    .from(schema.users)
    .where(eq(schema.users.email, email.trim().toLowerCase()));
  if (!user) return { exists: false, password: true, details: true } as const;
  return { exists: true, password: !user.emailVerified, details: false } as const;
};

export const upsertStaff = async (db: Db, raw: StaffInput): Promise<StaffResult> => {
  const parsed = StaffInput.safeParse(raw);
  if (!parsed.success) return refused(parsed.error.issues.map((i) => i.message).join('; '));
  const { email, firstName, lastName, birthDate, password } = parsed.data;
  if (birthDate && !adult(birthDate)) return refused('Staff must be 18 or over.');

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
    const passwordHash = password ? await hashPassword(password) : null;

    if (!existing) {
      if (!firstName || !lastName || !passwordHash) {
        return refused('A new staff account needs a first name, last name and password.');
      }
      const [user] = await tx
        .insert(schema.users)
        .values({
          userType: 'staff',
          email,
          firstName,
          lastName,
          dob: birthDate ?? null,
          emailVerified: true,
          emailVerifiedAt: new Date(),
        })
        .returning({ id: schema.users.id });
      // The same row Better Auth writes for an email and password sign-up.
      await tx.insert(schema.authAccounts).values({
        userId: user!.id,
        accountId: user!.id,
        providerId: 'credential',
        password: passwordHash,
      });
      return { outcome: 'created', userId: user!.id, passwordSet: true };
    }

    if (existing.deletedAt) {
      return refused('That account is being deleted. Wait for erasure, then create it again.');
    }
    if (existing.dob && !adult(existing.dob)) return refused('Staff must be 18 or over.');
    if (!existing.emailVerified && !passwordHash) {
      return refused(
        'That address was never verified, so it may not be theirs. Set a new password to take it over.',
      );
    }

    await tx
      .update(schema.users)
      .set({
        userType: 'staff',
        orgId: null,
        status: 'active',
        // Staff don't use two-factor sign-in (TWO_FACTOR_ROLES): a promoted recruiter's goes.
        twoFactorEnabled: false,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(existing.emailVerified ? {} : { emailVerified: true, emailVerifiedAt: new Date() }),
      })
      .where(eq(schema.users.id, existing.id));

    if (passwordHash) {
      const credential = and(
        eq(schema.authAccounts.userId, existing.id),
        eq(schema.authAccounts.providerId, 'credential'),
      );
      const [account] = await tx
        .select({ id: schema.authAccounts.id })
        .from(schema.authAccounts)
        .where(credential);
      if (account) {
        await tx.update(schema.authAccounts).set({ password: passwordHash }).where(credential);
      } else {
        await tx.insert(schema.authAccounts).values({
          userId: existing.id,
          accountId: existing.id,
          providerId: 'credential',
          password: passwordHash,
        });
      }
    }

    await tx.delete(schema.authTwoFactors).where(eq(schema.authTwoFactors.userId, existing.id));
    // Signed out everywhere: the next sign-in carries the new role (and any new password).
    await tx.delete(schema.authSessions).where(eq(schema.authSessions.userId, existing.id));
    return {
      outcome: existing.userType === 'staff' ? 'already_staff' : 'promoted',
      userId: existing.id,
      passwordSet: Boolean(passwordHash),
    };
  });
};
