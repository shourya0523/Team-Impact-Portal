import { useEffect, useState } from 'react';
import { API_URL } from '@/api/config';
import { imageSource, initialImageSource } from '@/api/media';

/**
 * The `<Image>` source for an image link from the API (post photos, child photos, team logos,
 * avatars), or null while it's being
 * worked out or when it can't be shown. See `resolveImageSource`: the session never rides on the
 * image request itself.
 */
export const useImageSource = (uri: string | null | undefined) => {
  const [source, setSource] = useState(() => initialImageSource(uri, API_URL));
  useEffect(() => {
    let live = true;
    setSource(initialImageSource(uri, API_URL));
    void imageSource(uri).then((s) => {
      if (live) setSource(s);
    });
    return () => {
      live = false;
    };
  }, [uri]);
  return source;
};
