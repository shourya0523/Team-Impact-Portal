import { useState } from 'react';
import { canPostIn } from '@team-impact/contracts';
import { api } from '../../api';
import { Form, FormError, Textarea, useAction } from '../../forms';
import {
  SectionTitle,
  Async,
  Button,
  Card,
  formatDate,
  Icon,
  InfoPill,
  PageHeader,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';
import { CommunitySelect, useCommunityChoice } from './CommunitySelect';

const PostedPhoto = ({ url, alt }: { url: string; alt: string }) => {
  const [failed, setFailed] = useState(false);

  return (
    <figure className="ti-photo">
      {failed ? (
        <figcaption className="ti-photo__note" role="status">
          <Icon name="image" />
          The photo couldn’t be loaded.
        </figcaption>
      ) : (
        <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      )}
    </figure>
  );
};

/**
 * S1: a plain post into a community staff belong to, under the staff member's name with a Staff
 * badge. Staff wrote it, so it publishes at once; unlike an announcement, it notifies nobody.
 */
export const PostsPage = () => {
  const posted = useApi(() => api.staff.posts());
  const community = useCommunityChoice((c) => canPostIn('staff', c));
  const { busy, error, run } = useAction();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<string | null>(null);

  const publish = () => {
    const c = community.chosen;
    if (!c) return;
    setSent(null);
    return run(
      () => api.staff.createPost(c.id, { text }),
      () => {
        setText('');
        setSent(`Posted to ${c.name}.`);
        posted.reload();
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Posts"
        info={
          <InfoPill label="How posts appear">
            Posted under your name, with a Staff badge, into a community you belong to. Nobody is
            notified.
          </InfoPill>
        }
      />
      <Card rise={0}>
        <Form onSubmit={publish}>
          <CommunitySelect {...community} />
          <Textarea
            label="Post"
            required
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <FormError>{error}</FormError>
          {sent && (
            <Text role="status" color="secondary">
              {sent}
            </Text>
          )}
          <Button type="submit" label="Post" disabled={busy || !community.chosen} />
        </Form>
      </Card>
      <SectionTitle>Posted</SectionTitle>
      <Async state={posted.state}>
        {(posts) => (
          <Table
            rows={posts}
            rowKey={(p) => p.id}
            empty="No posts yet."
            columns={[
              {
                header: 'Post',
                width: '55%',
                cell: (post) => {
                  const photos = post.images ?? (post.imageUrl ? [{ url: post.imageUrl }] : []);
                  if (!photos.length) return post.text;
                  return (
                    <div className="ti-stack ti-stack--tight">
                      <span>{post.text}</span>
                      {photos.map(({ url }, index) => (
                        <PostedPhoto
                          key={`${index}:${url}`}
                          url={url}
                          alt={`Photo ${index + 1} of ${photos.length}`}
                        />
                      ))}
                    </div>
                  );
                },
              },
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
