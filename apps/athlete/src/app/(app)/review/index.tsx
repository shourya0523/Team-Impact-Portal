import { router } from 'expo-router';
import { FlowScreen } from '@/components/cardflows/FlowScreen';
import { PendingLinks, PendingPanel } from '@/components/cardflows/Pending';
import { Gutter, Info } from '@/components/ui';
import { Button } from '@/ui';

/**
 * "/review" (mock-up Review): a recruiter flips through the cards of athletes open to recruiting.
 * Search isn't wired into the app yet, so no cards show; the filters and a card stay reachable.
 */
export default function QuickReview() {
  return (
    <FlowScreen
      eyebrow="Recruiter"
      title="Quick review"
      accent="review"
      titleRight={
        <Button
          label="Filters"
          variant="secondary"
          size="sm"
          icon="filter"
          onPress={() => router.push('/review/filters')}
        />
      }
    >
      <PendingPanel title="Cards to review show here">
        Every athlete open to recruiting who matches your filters, one card at a time. Pass, save or
        move on to the next.
      </PendingPanel>
      <Gutter>
        <Info label="Who appears here">
          Only athletes who are open to recruiting appear here. Tap a card to flip it.
        </Info>
      </Gutter>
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
