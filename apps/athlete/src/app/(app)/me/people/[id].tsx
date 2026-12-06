import { useLocalSearchParams } from 'expo-router';
import { ProfileScreen } from '@/components/me/ProfileView';

/**
 * "/me/people/[id]": a profile opened from the people directory. The API shapes it for the viewer
 * like any other profile (badges for alumni, mentoring, hiring and Team IMPACT alum included).
 */
export default function PersonProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileScreen id={id} back="People" />;
}
