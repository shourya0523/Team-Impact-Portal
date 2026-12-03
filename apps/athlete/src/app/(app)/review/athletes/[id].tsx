import { router, useLocalSearchParams } from 'expo-router';
import { FlowScreen } from '@/components/cardflows/FlowScreen';
import { PendingPanel } from '@/components/cardflows/Pending';
import { Button } from '@/ui';

/**
 * "/review/athletes/[id]" (mock-up ReviewAthlete): one athlete's card, the contacts they share with
 * recruiters and your company's note. Not wired into the app yet, so no card or contacts show.
 */
export default function RecruiterCard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <FlowScreen
      back="Review"
      eyebrow="Athlete card"
      title={`Athlete ${id}`}
      accent={id}
      footer={
        <>
          <Button
            label="Save to a list"
            icon="star"
            onPress={() => router.push('/lists', { withAnchor: true })}
          />
          <Button
            label="Back to review"
            variant="ghost"
            onPress={() => router.replace('/review', { withAnchor: true })}
          />
        </>
      }
    >
      <PendingPanel title="The card shows here">
        Their card, the contact details they share with recruiters, and your company’s note.
      </PendingPanel>
    </FlowScreen>
  );
}
