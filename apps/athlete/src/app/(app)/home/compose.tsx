import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { canPostIn } from '@team-impact/contracts';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { api, newPostBody, photoUploadError, postFailure, uploadPhoto } from '@/api';
import { WherePicker } from '@/components/feed/form';
import { CheckRow } from '@/components/signup';
import { Async, ErrorText, Gutter, Info, Screen } from '@/components/ui';
import { markPostsChanged } from '@/hooks/postsChanged';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Input, Text } from '@/ui';

/** A post photo is re-encoded on the device as a JPEG no wider than this. */
const PHOTO_MAX_WIDTH = 1600;
const PHOTO_QUALITY = 0.8;

/** An uploaded photo: its upload id (what the post sends) and the local file to preview. */
type PickedPhoto = { mediaId: string; uri: string };

/**
 * Picks a photo and re-encodes it as a JPEG (so a HEIC photo works too), no wider than
 * `PHOTO_MAX_WIDTH`. Null when the person cancels.
 */
const pickPhoto = async (): Promise<string | null> => {
  // The system picker needs no permission prompt; it's scoped to the one photo chosen.
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;
  const image = await ImageManipulator.manipulate(asset.uri)
    .resize({ width: Math.min(asset.width || PHOTO_MAX_WIDTH, PHOTO_MAX_WIDTH) })
    .renderAsync();
  try {
    return (await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY })).uri;
  } finally {
    image.release();
  }
};

/**
 * Adds a photo to the post through the one upload path (TI-111), as the child photo does: the
 * author first confirms they have the right to share it, which the API requires for every photo.
 * The post then carries only the upload's id; links to photos elsewhere aren't accepted.
 */
function PostPhoto({
  photo,
  onChange,
  onBusy,
  posting,
}: {
  photo: PickedPhoto | null;
  onChange: (p: PickedPhoto | null) => void;
  onBusy: (busy: boolean) => void;
  /** The post is being sent: nothing here changes meanwhile. */
  posting: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The re-encoded photo whose upload failed, so "Try again" doesn't mean picking it again.
  const [failed, setFailed] = useState<string | null>(null);
  const locked = busy || posting;

  const send = async (pick: () => Promise<string | null>) => {
    if (locked) return;
    setError(null);
    setBusy(true);
    onBusy(true);
    let uri: string | null = null;
    try {
      uri = await pick();
      if (!uri) return;
      const mediaId = await uploadPhoto(uri, { purpose: 'post_image' }, 'image/jpeg');
      onChange({ mediaId, uri });
      setFailed(null);
      setOpen(false);
      setRights(false);
    } catch (e) {
      setFailed(uri);
      setError(photoUploadError(e));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  if (photo) {
    return (
      <View style={styles.fields}>
        <Image
          source={{ uri: photo.uri }}
          style={styles.preview}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          accessibilityLabel="Your photo"
        />
        <Button
          label="Remove photo"
          icon="close"
          variant="secondary"
          size="sm"
          disabled={posting}
          onPress={() => onChange(null)}
        />
      </View>
    );
  }
  if (!open) {
    return (
      <Button
        label="Add photo"
        icon="image"
        variant="secondary"
        size="sm"
        disabled={posting}
        onPress={() => setOpen(true)}
      />
    );
  }
  return (
    <View style={styles.fields}>
      <View pointerEvents={locked ? 'none' : 'auto'} accessibilityState={{ disabled: locked }}>
        <CheckRow
          label="I have the right to share this photo"
          checked={rights}
          onToggle={() => {
            if (!locked) setRights((r) => !r);
          }}
        />
      </View>
      {error && <ErrorText>{error}</ErrorText>}
      <View style={styles.buttons}>
        <View style={styles.wide}>
          <Button
            label="Cancel"
            variant="secondary"
            size="sm"
            stretch
            disabled={locked}
            onPress={() => {
              setOpen(false);
              setRights(false);
              setError(null);
              setFailed(null);
            }}
          />
        </View>
        <View style={styles.wide}>
          <Button
            label={busy ? 'Uploading…' : failed ? 'Try again' : 'Choose photo'}
            size="sm"
            stretch
            disabled={!rights || locked}
            onPress={() => void send(failed ? async () => failed : pickPhoto)}
          />
        </View>
      </View>
    </View>
  );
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
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options =
    role && state.status === 'ready' ? state.data.filter((x) => canPostIn(role, x)) : [];
  const communityId =
    picked && options.some((x) => x.id === picked)
      ? picked
      : options.length === 1
        ? options[0]!.id
        : null;
  const canPost = !!role && role !== 'parent' && role !== 'recruiter';
  const submit = () => {
    if (busy || uploading) return;
    if (!communityId) return setError('Pick a community.');
    setBusy(true);
    setError(null);
    api
      .createPost(communityId, newPostBody(text, photo?.mediaId ?? null))
      .then(
        (p) => {
          // Home and the community page refresh when you go back, so the post shows there.
          markPostsChanged();
          router.replace({ pathname: '/home/posts/[id]', params: { id: p.id } });
        },
        (e: Error) => {
          const failure = postFailure(e, !!photo);
          if (failure.dropPhoto) setPhoto(null);
          setError(failure.message);
        },
      )
      .finally(() => setBusy(false));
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
              label={busy ? 'Posting…' : 'Post'}
              disabled={busy || uploading || !text.trim() || !communityId}
              onPress={submit}
            />
            {role !== 'teen' && (
              <Button
                label="Make it an event"
                variant="secondary"
                icon="calendar"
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
                <PostPhoto photo={photo} onChange={setPhoto} onBusy={setUploading} posting={busy} />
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
  preview: { width: '100%', height: layout.app.photo / 2, borderRadius: radius.box },
  buttons: { flexDirection: 'row', gap: spacing.snug },
  wide: { flex: 1, flexDirection: 'row' },
});
