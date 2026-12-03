import { router } from 'expo-router';
import { FlowScreen, FooterRow } from '@/components/cardflows/FlowScreen';
import { PendingPanel } from '@/components/cardflows/Pending';
import { Gutter, Info } from '@/components/ui';
import { Button } from '@/ui';

/**
 * "/review/filters" (mock-up ReviewFilters): class year, region, major, division and, behind its
 * flag, official communities. Search isn't wired into the app yet, so the choices aren't shown.
 */
export default function ReviewFilters() {
  return (
    <FlowScreen
      close
      eyebrow="Quick review"
      title="Filters"
      accent="filters"
      footer={
        <FooterRow>
          <Button label="Clear" variant="secondary" stretch onPress={() => router.back()} />
          <Button
            label="Apply"
            stretch
            onPress={() => router.replace('/review', { withAnchor: true })}
          />
        </FooterRow>
      }
    >
      <PendingPanel title="Filters show here">
        Class year, region, major and division narrow the cards you review.
      </PendingPanel>
      <Gutter>
        <Info label="Who can see this" icon="eye">
          Official community filters find only members who chose to be searchable that way, and
          every search using one is logged.
        </Info>
      </Gutter>
    </FlowScreen>
  );
}
