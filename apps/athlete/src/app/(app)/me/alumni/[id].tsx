import { useLocalSearchParams } from 'expo-router';
import { ProfileScreen } from '@/components/me/ProfileView';

/**
 * "/me/alumni/[id]": an alumni profile (mock-up HfAlumniProfile). Athletes may open alumni
 * profiles; the API shapes it for the viewer like any other profile.
 */
export default function AlumniProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileScreen id={id} back="Alumni" alumni />;
}
