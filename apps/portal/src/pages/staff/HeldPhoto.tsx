import { useEffect, useState } from 'react';
import { api, ApiRequestError } from '../../api';
import { Icon } from '../../ui';

type State =
  | { status: 'loading' }
  | { status: 'shown'; url: string }
  /** Taken down, or gone missing: the API answers 404 for both. */
  | { status: 'gone' }
  | { status: 'failed' };

const NOTE: Record<Exclude<State['status'], 'shown'>, string> = {
  loading: 'Loading the photo…',
  gone: 'This photo is no longer available.',
  failed: 'The photo couldn’t be loaded.',
};

/**
 * The photo on a post staff are judging. Read through a short-lived signed link held only in
 * state: never stored or logged. A link that has expired by the time the image loads gets one
 * fresh fetch; a second failure says so instead of retrying forever.
 */
export const HeldPhoto = ({ mediaId }: { mediaId: string }) => {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.mediaLink(mediaId).then(
      (link) => {
        if (live) setState({ status: 'shown', url: link.url });
      },
      (error: unknown) => {
        const gone = error instanceof ApiRequestError && error.status === 404;
        if (live) setState({ status: gone ? 'gone' : 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [mediaId, attempt]);

  const retryOnce = () => {
    if (attempt > 0) return setState({ status: 'failed' });
    setState({ status: 'loading' });
    setAttempt(1);
  };

  return (
    <figure className="ti-photo" aria-busy={state.status === 'loading'}>
      {state.status === 'shown' ? (
        <img src={state.url} alt="Photo attached to this post" onError={retryOnce} />
      ) : (
        <figcaption className="ti-photo__note" role="status">
          <Icon name="image" />
          {NOTE[state.status]}
        </figcaption>
      )}
    </figure>
  );
};
