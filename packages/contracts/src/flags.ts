import { z } from 'zod';

/**
 * Switches the clients read at start-up. Each hides a whole feature at once, so a "no" from
 * counsel (PRD §11) is a config change, not a release.
 */
export const FeatureFlags = z.object({
  /** Recruiters filtering by official community (PRD §7). Off hides the filter; search still works. */
  identitySearch: z.boolean(),
  /** The medical community kind, everywhere: lists, feed, search, creation (PRD §5). */
  medicalCommunities: z.boolean(),
  /**
   * Set by the API, not by a switch: true only on the mock API (`MOCK_API=1`), which signs in
   * without passwords (`/auth/dev-sign-in`). The clients show their dev sign-in only then, and real
   * email and password sign-in otherwise. Absent reads as false.
   */
  devSignIn: z.boolean().optional(),
});
export type FeatureFlags = z.infer<typeof FeatureFlags>;
