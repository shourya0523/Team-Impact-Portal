import { router } from 'expo-router';
import { FlowScreen } from '@/components/cardflows/FlowScreen';
import { PendingPanel } from '@/components/cardflows/Pending';
import { Gutter, Info } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button } from '@/ui';

/**
 * "/card/claim" (mock-up CardClaim): an alumni athlete claims the card Team Impact pre-built for
 * them. The app has no claim call yet, so no card is shown here; the actions lead on as before.
 */
export default function ClaimCard() {
  const { me } = useRole();
  return (
    <FlowScreen
      back="Me"
      eyebrow={me ? `Welcome back, ${me.firstName}` : 'Impact Card'}
      title="Claim your pre-built card"
      accent="card"
      footer={
        <>
          <Button label="Review the card" onPress={() => router.push('/card/review')} />
          <Button label="Not me" variant="ghost" onPress={() => router.back()} />
        </>
      }
    >
      <PendingPanel title="Your pre-built card shows here">
        Team Impact builds cards for alumni athletes. When yours is ready you see it here, check
        every field and publish it yourself.
      </PendingPanel>
      <Gutter>
        <Info label="Who sees it" icon="lock">
          Only you see this card until you publish it. You can change every field first.
        </Info>
      </Gutter>
    </FlowScreen>
  );
}
