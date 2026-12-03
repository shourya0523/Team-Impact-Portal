import { router } from 'expo-router';
import { Placeholder, type PlaceholderLink } from '@/components/Placeholder';
import { api } from '@/api';
import { ROLE_LABEL } from '@/components/format';
import { Segmented } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, Text, useThemePreference } from '@/ui';

const THEME_OPTIONS = [
  { value: 'system' as const, label: 'System' },
  { value: 'light' as const, label: 'Light' },
  { value: 'dark' as const, label: 'Dark' },
];

/** "/me": every role has this tab. Rows depend on the role; sign out to try another role. */
export default function Me() {
  const { role, setRole, setMe } = useRole();
  const { preference, setPreference } = useThemePreference();

  const links: PlaceholderLink[] = [{ label: 'Edit my profile', href: '/me/edit' }];
  if (role === 'athlete') links.push({ label: 'Contacts and recruiting', href: '/me/recruiting' });
  if (role !== 'recruiter') links.push({ label: 'Privacy and search', href: '/me/privacy' });
  if (role !== 'recruiter') links.push({ label: 'My communities', href: '/me/communities' });
  if (role === 'athlete' || role === 'alumni_athlete' || role === 'alumni_mentor') {
    links.push({ label: 'Browse alumni', href: '/me/alumni' });
  }
  if (role === 'alumni_athlete')
    links.push({ label: 'Claim a pre-built card', href: '/card/claim' });
  links.push({ label: 'Notifications, blocked, delete account', href: '/me/safety' });

  return (
    <Placeholder title="Me" eyebrow={role ? ROLE_LABEL[role] : undefined} links={links}>
      <Text variant="eyebrow" color="secondary">
        Appearance
      </Text>
      <Segmented
        label="Appearance"
        options={THEME_OPTIONS}
        value={preference}
        onChange={setPreference}
      />
      <Button
        label="Sign out / switch role"
        variant="secondary"
        onPress={() => {
          // Clear the session cookie too; go to the landing page even if the API is down.
          void api.signOut().catch(() => undefined);
          setMe(null);
          setRole(null);
          router.replace('/welcome');
        }}
      />
    </Placeholder>
  );
}
