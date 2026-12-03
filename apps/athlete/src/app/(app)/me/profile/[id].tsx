import { useLocalSearchParams } from 'expo-router';
import { ProfileScreen } from '@/components/me/ProfileView';

/** "/me/profile/[id]": someone's profile, or a child's, shaped by the API for the viewer. */
export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileScreen id={id} back="Back" />;
}
