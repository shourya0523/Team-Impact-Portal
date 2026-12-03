import { router } from 'expo-router';
import { FlowScreen } from '@/components/cardflows/FlowScreen';
import { PendingLinks, PendingPanel } from '@/components/cardflows/Pending';
import { Button } from '@/ui';

/**
 * "/lists" (mock-up Lists): your company's shortlists and who is on them. Lists aren't wired into
 * the app yet, so none show; a new list and an athlete card stay reachable.
 */
export default function RecruiterLists() {
  return (
    <FlowScreen
      eyebrow="Recruiter"
      title="Lists"
      accent="lists"
      titleRight={
        <Button
          label="New list"
          variant="secondary"
          size="sm"
          icon="plus"
          onPress={() => router.push('/lists/new')}
        />
      }
    >
      <PendingPanel title="Your lists show here">
        Every shortlist your company keeps, how many athletes are on it, and who they are.
      </PendingPanel>
      <PendingLinks
        links={[
          {
            icon: 'card',
            title: 'An athlete card',
            sub: 'Card, contacts and your note',
            href: '/review/athletes/1',
          },
        ]}
      />
    </FlowScreen>
  );
}
