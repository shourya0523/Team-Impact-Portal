import { router } from 'expo-router';
import { FlowScreen } from '@/components/cardflows/FlowScreen';
import { PendingPanel } from '@/components/cardflows/Pending';
import { Button } from '@/ui';

/**
 * "/lists/new" (mock-up ListNew): name, note and colour for a new shortlist. Lists aren't wired into
 * the app yet, so the form isn't shown.
 */
export default function NewList() {
  return (
    <FlowScreen
      close
      eyebrow="Lists"
      title="New list"
      accent="list"
      footer={<Button label="Create list" onPress={() => router.replace('/lists')} />}
    >
      <PendingPanel title="The list form shows here">
        A name, an optional note on what the list is for, and a colour.
      </PendingPanel>
    </FlowScreen>
  );
}
