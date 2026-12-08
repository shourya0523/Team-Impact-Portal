import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { canPostIn, MAX_POST_PHOTOS, TOO_MANY_PHOTOS_MESSAGE } from '@team-impact/contracts';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { api, newPostBody, photoUploadError, postFailure, uploadPhoto } from '@/api';
import { WherePicker } from '@/components/feed/form';
import { CheckRow } from '@/components/signup';
import { Async, ErrorText, Gutter, Info, Screen } from '@/components/ui';
import { markPostsChanged } from '@/hooks/postsChanged';
import { useApi } from '@/hooks/useApi';
import { addPicked, postPhotoMediaIds, type Picked } from '@/lib/pickPhotos';
import { useRole } from '@/navigation/role';
import { Button, Input, Text } from '@/ui';

/** A post photo is re-encoded on the device as a JPEG no wider than this. */
const PHOTO_MAX_WIDTH = 1600;
const PHOTO_QUALITY = 0.8;

type PostPhoto = Picked & { width: number; selectionId: number };

async function uploadPostPhoto({ uri, width }: PostPhoto): Promise<string> {
  const image = await ImageManipulator.manipulate(uri)
    .resize({ width: Math.min(width || PHOTO_MAX_WIDTH, PHOTO_MAX_WIDTH) })
    .renderAsync();
  try {
    const jpeg = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
    return await uploadPhoto(jpeg.uri, { purpose: 'post_image' }, 'image/jpeg');
  } finally {
    image.release();
  }
}

/**
 * "/home/compose": a new post into one community. Staff, coaches, athletes and members post in any
 * community they belong to; teens only in their team's (T3); parents and recruiters don't post.
 * Every post waits for review before anyone else sees it (P5). `?communityId=` preselects one.
 * Mock-up HfCompose: a close bar, "NEW POST", the community chips, the fields, and the actions
 * pinned at the bottom.
 */
export default function Compose() {
  const { role } = useRole();
  const params = useLocalSearchParams<{ communityId?: string }>();
  const { state } = useApi(() => api.communities());
  const [picked, setPicked] = useState<string | null>(params.communityId ?? null);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PostPhoto[]>([]);
  const nextSelectionId = useRef(0);
  const uploadedPhotos = useRef(new Map<number, string>());
  const [rights, setRights] = useState(false);
  const [phase, setPhase] = useState<'picking' | 'uploading' | 'posting' | null>(null);
  const inFlight = useRef(false);
  const [photoNotice, setPhotoNotice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const remaining = MAX_POST_PHOTOS - photos.length;
  const busy = phase !== null;

  const options =
    role && state.status === 'ready' ? state.data.filter((x) => canPostIn(role, x)) : [];
  const communityId =
    picked && options.some((x) => x.id === picked)
      ? picked
      : options.length === 1
        ? options[0]!.id
        : null;
  const canPost = !!role && role !== 'parent' && role !== 'recruiter';
  const choosePhotos = async () => {
    if (inFlight.current || remaining <= 0) return;
    inFlight.current = true;
    setPhase('picking');
    setPhotoNotice('');
    setError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: remaining,
      });
      if (result.canceled) return;
      const added = addPicked(
        photos,
        result.assets.map(({ uri, assetId, width }) => ({
          uri,
          assetId,
          width,
          selectionId: nextSelectionId.current++,
        })),
      );
      setPhotos(added.photos);
      if (added.photos.length > photos.length) setRights(false);
      const notices = [];
      if (added.skippedDuplicates) notices.push('Some photos were already added.');
      if (added.skippedOverLimit) notices.push(TOO_MANY_PHOTOS_MESSAGE);
      setPhotoNotice(notices.join(' '));
    } catch {
      setError('The photos couldn’t be opened. Try again.');
    } finally {
      inFlight.current = false;
      setPhase(null);
    }
  };

  const submit = async () => {
    if (inFlight.current || (photos.length > 0 && !rights)) return;
    if (!communityId) return setError('Pick a community.');
    inFlight.current = true;
    setPhase(photos.length ? 'uploading' : 'posting');
    setError(null);
    try {
      const uploads = uploadedPhotos.current;
      for (const photo of photos) {
        // Keep finished uploads if a later upload or the post request fails.
        if (!uploads.has(photo.selectionId)) {
          uploads.set(photo.selectionId, await uploadPostPhoto(photo));
        }
      }
      const imageMediaIds = postPhotoMediaIds(photos, uploads);
      setPhase('posting');
      try {
        const post = await api.createPost(communityId, newPostBody(text, imageMediaIds));
        markPostsChanged();
        router.replace({ pathname: '/home/posts/[id]', params: { id: post.id } });
      } catch (e) {
        const failure = postFailure(e, photos.length > 0);
        if (failure.dropPhoto) {
          uploads.clear();
          setPhotos([]);
          setRights(false);
        }
        setError(failure.message);
      }
    } catch (e) {
      setError(photoUploadError(e));
    } finally {
      inFlight.current = false;
      setPhase(null);
    }
  };

  return (
    <Screen
      close
      fallback="/home"
      eyebrow={role === 'teen' ? 'Team only' : 'Share'}
      title="New post"
      accent="post"
      footer={
        canPost &&
        state.status === 'ready' && (
          <>
            <Button
              label={
                phase === 'uploading' ? 'Uploading…' : phase === 'posting' ? 'Posting…' : 'Post'
              }
              disabled={busy || !text.trim() || !communityId || (photos.length > 0 && !rights)}
              onPress={() => void submit()}
            />
            {role !== 'teen' && (
              <Button
                label="Make it an event"
                variant="secondary"
                icon="calendar"
                disabled={busy}
                onPress={() =>
                  router.push(
                    communityId
                      ? { pathname: '/events/new', params: { communityId } }
                      : '/events/new',
                  )
                }
              />
            )}
          </>
        )
      }
    >
      <Async state={state}>
        {() =>
          canPost ? (
            <Gutter gap="lg">
              <WherePicker
                label="Where"
                options={options}
                value={communityId}
                onChange={setPicked}
              />
              <View style={styles.fields}>
                <Input
                  label="What’s happening?"
                  value={text}
                  onChangeText={setText}
                  multiline
                  numberOfLines={5}
                  maxLength={2000}
                  placeholder="Share an update with your community"
                />
                <Text variant="small" color="secondary" accessibilityLiveRegion="polite">
                  {photos.length} of {MAX_POST_PHOTOS}
                </Text>
                {photos.length > 0 && (
                  <>
                    <View style={styles.thumbnails}>
                      {photos.map((photo, index) => (
                        <View key={photo.selectionId} style={styles.thumbnail}>
                          <Image
                            source={{ uri: photo.uri }}
                            style={styles.preview}
                            resizeMode="cover"
                            accessibilityIgnoresInvertColors
                            accessibilityLabel={`Selected photo ${index + 1}`}
                          />
                          <Button
                            label="Remove"
                            accessibilityLabel={`Remove photo ${index + 1}`}
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onPress={() => {
                              if (inFlight.current) return;
                              uploadedPhotos.current.delete(photo.selectionId);
                              setPhotos((current) =>
                                current.filter((p) => p.selectionId !== photo.selectionId),
                              );
                              setPhotoNotice('');
                              setError(null);
                            }}
                          />
                        </View>
                      ))}
                    </View>
                    <View
                      pointerEvents={busy ? 'none' : 'auto'}
                      accessibilityState={{ disabled: busy }}
                    >
                      <CheckRow
                        label={
                          photos.length === 1
                            ? 'I have the right to share this photo'
                            : 'I have the right to share these photos'
                        }
                        checked={rights}
                        onToggle={() => {
                          if (!inFlight.current) setRights((checked) => !checked);
                        }}
                      />
                    </View>
                  </>
                )}
                <Button
                  label={phase === 'picking' ? 'Choosing photos…' : 'Add photos'}
                  icon="image"
                  variant="secondary"
                  size="sm"
                  disabled={busy || remaining === 0}
                  onPress={() => void choosePhotos()}
                />
                {photoNotice ? (
                  <Text variant="small" color="secondary" accessibilityLiveRegion="polite">
                    {photoNotice}
                  </Text>
                ) : null}
              </View>
              <Info label="How you are protected" icon="shield">
                Every post is checked before others see it. If yours needs a closer look, it shows
                as “Waiting for review” until Team Impact checks it.
              </Info>
              {error && <ErrorText>{error}</ErrorText>}
            </Gutter>
          ) : (
            <Gutter>
              <Text color="secondary">
                You can rally and comment on posts, but posting isn’t available for your account.
              </Text>
            </Gutter>
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.snug + spacing['2xs'] },
  thumbnails: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  thumbnail: { alignItems: 'center' },
  preview: { width: layout.app.tile, height: layout.app.tile, borderRadius: radius.box },
});
