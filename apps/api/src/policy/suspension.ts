import type { Role } from '@team-impact/contracts';

/**
 * Who staff can suspend (PRD §9, contracts `staff-tools.ts`): never a staff account, and never a
 * live team's last active coach, who alone can approve its members (PRD §3).
 *
 * Pure: the caller looks up the person's name and, for a coach, which of their teams they are the
 * last active coach of (`isLastActiveCoach`, `./last-coach.ts`).
 */
export interface SuspendFacts {
  role: Role;
  /** "First Last", for the message. */
  name: string;
  /** Teams (by name) this person is the only active coach of. Empty unless a coach. */
  soleCoachOf: readonly string[];
}

export interface Refusal {
  status: number;
  message: string;
}

/** Why `person` can't be suspended, or null. */
export const suspensionRefusal = (person: SuspendFacts): Refusal | null => {
  if (person.role === 'staff') return { status: 400, message: 'Staff accounts can’t be suspended' };
  if (person.role !== 'coach') return null;
  const team = person.soleCoachOf[0];
  if (team === undefined) return null;
  return {
    status: 409,
    message: `${person.name} is the last coach of ${team}. Add another coach before suspending them.`,
  };
};
