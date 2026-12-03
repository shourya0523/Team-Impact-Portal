import { useState } from 'react';
import { api } from '../../api';
import { Checkbox, Form, FormError, Textarea, useAction } from '../../forms';
import {
  SectionTitle,
  Async,
  Button,
  Card,
  formatDate,
  InfoPill,
  PageHeader,
  Table,
} from '../../ui';
import { useApi } from '../../useApi';

/**
 * S1: Team Impact's own voice. Announcements go to everyone in Team Impact's community, labelled as
 * from Team Impact. Staff wrote them, so they skip the review queue.
 */
export const AnnouncementsPage = () => {
  const posted = useApi(() => api.staff.announcements());
  const { busy, error, run } = useAction();
  const [text, setText] = useState('');
  const [sendPush, setSendPush] = useState(true);

  const publish = () =>
    run(
      () => api.staff.announce({ text, sendPush }),
      () => {
        setText('');
        posted.reload();
      },
    );

  return (
    <>
      <PageHeader
        title="Announcements"
        info={
          <InfoPill label="How announcements appear">
            Posted as Team IMPACT, straight into the feed.
          </InfoPill>
        }
      />
      <Card rise={0}>
        <Form onSubmit={publish}>
          <InfoPill label="Who sees it" icon="eye">
            Goes to everyone on Team Impact, including recruiters, parents and teens.
          </InfoPill>
          <Textarea
            label="Announcement"
            required
            minLength={10}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Checkbox
            label="Also send a push notification"
            checked={sendPush}
            onChange={setSendPush}
          />
          <FormError>{error}</FormError>
          <Button type="submit" label="Post announcement" disabled={busy} />
        </Form>
      </Card>
      <SectionTitle>Posted</SectionTitle>
      <Async state={posted.state}>
        {(posts) => (
          <Table
            rows={posts}
            rowKey={(p) => p.id}
            empty="No announcements yet."
            columns={[
              { header: 'Announcement', cell: (p) => p.text, width: '55%' },
              { header: 'Community', cell: (p) => p.community.name },
              { header: 'Rallies', cell: (p) => p.likeCount, align: 'right', width: 88 },
              { header: 'Posted', cell: (p) => formatDate(p.createdAt), width: 128 },
            ]}
          />
        )}
      </Async>
    </>
  );
};
