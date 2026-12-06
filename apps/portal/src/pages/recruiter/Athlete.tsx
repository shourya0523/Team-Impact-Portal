import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ContactSharing } from '@team-impact/contracts';
import { AthleteCard } from '@team-impact/ui-primitives/web';
import { toCardData } from '../../athleteCard';
import { api, track } from '../../api';
import { Form, FormError, useAction } from '../../forms';
import { Async, Button, Card, Icon, InfoPill, PageHeader, Select, Text } from '../../ui';
import { useApi } from '../../useApi';
import { AlumPill } from './AlumPill';

/** R6: save the athlete to any of your company's lists. */
const SaveToList = ({ athleteId }: { athleteId: string }) => {
  const { state } = useApi(() => api.lists());
  const { busy, error, run } = useAction();
  const [listId, setListId] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  if (state.status !== 'ready') return null;
  const lists = state.data;
  return (
    <Card rise={1}>
      <Text as="h2" variant="title">
        Save to a list
      </Text>
      {lists.length === 0 ? (
        <Text color="muted">No lists yet. Create one under Lists.</Text>
      ) : (
        <Form
          onSubmit={() =>
            run(
              () => api.addToList(listId, athleteId),
              () => setSaved(lists.find((l) => l.id === listId)?.name ?? 'the list'),
            )
          }
        >
          <Select
            label="List"
            required
            value={listId}
            onChange={(e) => {
              setListId(e.target.value);
              setSaved(null);
            }}
          >
            <option value="">Pick a list</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          <FormError>{error}</FormError>
          {saved && (
            <Text role="status" color="secondary">
              Saved to {saved}.
            </Text>
          )}
          <Button type="submit" label="Save" icon="save" disabled={busy || !listId} />
        </Form>
      )}
    </Card>
  );
};

type Channel = keyof ContactSharing;

const HREF: Record<Channel, (value: string) => string> = {
  email: (v) => `mailto:${v}`,
  phone: (v) => `tel:${v.replace(/[^+\d]/g, '')}`,
  linkedin: (v) => (/^https?:\/\//.test(v) ? v : `https://${v}`),
};

/** A shared contact detail. Opening or copying it is logged as a contact view. */
const Row = ({
  label,
  channel,
  value,
  onOpen,
}: {
  label: string;
  channel: Channel;
  value: string | null | undefined;
  onOpen: (channel: Channel) => void;
}) =>
  value ? (
    <div>
      <dt>{label}</dt>
      <dd>
        <a
          className="ti-link"
          href={HREF[channel](value)}
          target={channel === 'linkedin' ? '_blank' : undefined}
          rel="noreferrer"
          onClick={() => onOpen(channel)}
          onCopy={() => onOpen(channel)}
        >
          {value}
        </a>
      </dd>
    </div>
  ) : null;

/** R5: an athlete's Impact Card with the contacts they chose to share with recruiters. */
export const AthletePage = () => {
  const { id = '' } = useParams();
  const { state } = useApi(() => api.card(id), [id]);
  const [flipped, setFlipped] = useState(false);
  const card = state.status === 'ready' ? state.data : null;

  // Logged when the card arrives rather than on mount, so StrictMode's double mount counts once.
  useEffect(() => {
    if (card) {
      track({ name: 'card.viewed', properties: { cardId: card.id }, subjectId: card.athleteId });
    }
  }, [card?.id]);

  const viewContact = (channel: Channel) =>
    card && track({ name: 'contact.viewed', properties: { channel }, subjectId: card.athleteId });

  return (
    <>
      <Link to="/recruiter/search" className="ti-link ti-back">
        <Icon name="back" size={14} />
        Back to search
      </Link>
      <Async state={state}>
        {(card) => (
          <>
            <PageHeader
              title={`${card.firstName} ${card.lastName}`}
              info={
                <span className="ti-row ti-row--nowrap">
                  {card.team && (
                    <Text color="secondary" weight="semibold">
                      {`${card.team.college.name} · ${card.team.name}`}
                    </Text>
                  )}
                  {card.alumni && <AlumPill />}
                </span>
              }
            />
            <div className="ti-row ti-row--top ti-row--wide">
              <div className="ti-hero-card ti-rise">
                <AthleteCard
                  athlete={toCardData(card, card.contact)}
                  width={340}
                  flipped={flipped}
                  onFlippedChange={setFlipped}
                />
                <Button
                  label={flipped ? 'Show resume' : 'Show personal'}
                  variant="secondary"
                  size="sm"
                  icon="flip"
                  onClick={() => setFlipped((f) => !f)}
                />
              </div>
              <div className="ti-stack ti-grow">
                <SaveToList athleteId={card.athleteId} />
                <Card rise={2}>
                  <Text as="h2" variant="title">
                    Contact
                  </Text>
                  <InfoPill label="What you can see" icon="eye">
                    Only what {card.firstName} chose to share with recruiters. Reach out outside the
                    app.
                  </InfoPill>
                  <dl className="ti-dl">
                    <Row
                      label="Email"
                      channel="email"
                      value={card.contact.email}
                      onOpen={viewContact}
                    />
                    <Row
                      label="Phone"
                      channel="phone"
                      value={card.contact.phone}
                      onOpen={viewContact}
                    />
                    <Row
                      label="LinkedIn"
                      channel="linkedin"
                      value={card.contact.linkedinUrl}
                      onOpen={viewContact}
                    />
                  </dl>
                  {!card.contact.email && !card.contact.phone && !card.contact.linkedinUrl && (
                    <Text color="muted">No contact shared.</Text>
                  )}
                </Card>
              </div>
            </div>
          </>
        )}
      </Async>
    </>
  );
};
