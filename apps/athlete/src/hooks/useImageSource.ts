import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL } from '@/api/config';
import { imageSource, initialImageSource, mediaIdOn } from '@/api/media';

/**
 * The `<Image>` source for an image link from the API (post photos, child photos, team logos,
 * avatars), or null while it's being worked out or when it can't be shown, and an `onError` for
 * that `<Image>`. See `resolveImageSource`: the session never rides on the image request itself.
 * Bucket links are kept across images until shortly before they expire; if one still fails to
 * load (expired, or the device slept), `onError` asks once for a fresh link.
 */
export const useImageSource = (uri: string | null | undefined) => {
  const [source, setSource] = useState(() => initialImageSource(uri, API_URL));
  const retried = useRef(false);
  const live = useRef(0);
  useEffect(() => {
    const run = ++live.current;
    retried.current = false;
    setSource(initialImageSource(uri, API_URL));
    void imageSource(uri).then((s) => {
      if (live.current === run) setSource(s);
    });
    return () => {
      live.current += 1;
    };
  }, [uri]);
  const onError = useCallback(() => {
    // Only this API's files have a link worth asking for again, and only once per image.
    if (retried.current || !uri || !mediaIdOn(uri, API_URL)) return;
    retried.current = true;
    const run = live.current;
    void imageSource(uri, { fresh: true }).then((s) => {
      if (live.current === run) setSource(s);
    });
  }, [uri]);
  return { source, onError };
};
