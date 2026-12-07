import { useEffect, useState } from 'react';
import { imageSource } from '@/api/media';

/**
 * The `<Image>` source for a photo link from the API (`post.imageUrl`), or null while it's being
 * worked out or when it can't be shown. See `resolveImageSource`: the session never rides on the
 * image request itself.
 */
export const useImageSource = (uri: string | null | undefined) => {
  const [source, setSource] = useState<{ uri: string } | null>(null);
  useEffect(() => {
    let live = true;
    setSource(null);
    void imageSource(uri).then((s) => {
      if (live) setSource(s);
    });
    return () => {
      live = false;
    };
  }, [uri]);
  return source;
};
