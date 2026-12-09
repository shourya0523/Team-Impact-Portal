import { useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import type { Post } from '@team-impact/contracts';
import { alpha, colors, layout, spacing } from '@team-impact/ui-tokens';
import { useImageSource } from '@/hooks/useImageSource';
import { gradient, LitEdge, makeStyles, useReducedMotion, useTheme } from '@/ui';

export const postPhotos = ({
  images,
  imageUrl,
}: Pick<Post, 'imageUrl'> & Partial<Pick<Post, 'images'>>) =>
  images ?? (imageUrl ? [{ url: imageUrl }] : []);

function PhotoPage({ url, width, label }: { url: string; width: number | '100%'; label: string }) {
  const { source, onError } = useImageSource(url);
  const styles = useStyles();
  return (
    <View style={[styles.page, { width }]}>
      {source && (
        <Image
          source={source}
          onError={onError}
          style={styles.image}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          accessibilityLabel={label}
        />
      )}
    </View>
  );
}

export function PhotoGallery({
  photos,
  height = layout.app.photo,
}: {
  photos: Post['images'];
  height?: number;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(0);
  const first = photos[0];
  if (!first) return null;
  const multiple = photos.length > 1;

  return (
    <View>
      <View
        style={[styles.frame, { height }]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {multiple ? (
          width > 0 && (
            <ScrollView
              ref={scroll}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={(e) => {
                const page = Math.round(e.nativeEvent.contentOffset.x / width);
                setActive(Math.max(0, Math.min(page, photos.length - 1)));
              }}
            >
              {photos.map(({ url }, index) => (
                <PhotoPage
                  key={`${index}:${url}`}
                  url={url}
                  width={width}
                  label={`Post photo ${index + 1} of ${photos.length}`}
                />
              ))}
            </ScrollView>
          )
        ) : (
          <PhotoPage url={first.url} width="100%" label="Photo with the post" />
        )}
        <View
          pointerEvents="none"
          style={[
            styles.shade,
            gradient(
              `linear-gradient(180deg, ${alpha(colors.black, 0)} 55%, ${theme.stage.shade} 100%)`,
            ),
          ]}
        >
          <View style={styles.edge}>
            <LitEdge height={spacing['2xs']} />
          </View>
        </View>
      </View>
      {multiple && (
        <View style={styles.dots}>
          {photos.map(({ url }, index) => (
            <Pressable
              key={`${index}:${url}`}
              style={styles.dotTarget}
              accessibilityRole="button"
              accessibilityLabel={`Show photo ${index + 1} of ${photos.length}`}
              accessibilityState={{ selected: index === active }}
              onPress={() =>
                scroll.current?.scrollTo({ x: index * width, animated: !reduceMotion })
              }
            >
              <View style={[styles.dot, index === active && styles.selected]} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((theme) => ({
  frame: { backgroundColor: theme.stage.tile },
  page: { height: '100%' },
  image: { width: '100%', height: '100%' },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dots: { flexDirection: 'row', justifyContent: 'center' },
  dotTarget: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: layout.dot,
    height: layout.dot,
    borderRadius: layout.dot / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.text.secondary,
  },
  selected: { backgroundColor: theme.text.secondary },
}));
