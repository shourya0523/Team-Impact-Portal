import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { RESUME_UPLOAD_LIMITS } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { BigChoice, InfoRow } from '@/components/cardflows/rows';
import { pickResume, type PickedResume, type ResumeKind } from '@/components/resumeFile';
import { ErrorText, Gutter, IconButton, Info, Screen, SectionLabel } from '@/components/ui';
import { Button, Icon, Input, makeStyles, Text, useTheme } from '@/ui';

const MB = 1024 * 1024;

/**
 * "/card/upload": hand over a resume (PDF, or a photo of a printed one). The file is read on the
 * server and deleted straight after; nothing it suggests reaches the card until the athlete
 * checks it on the next screen. In development the reader can also be tried with pasted text.
 */
export default function UploadResume() {
  const styles = useStyles();
  const theme = useTheme();
  const [file, setFile] = useState<PickedResume | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (kind: ResumeKind) => {
    setError(null);
    pickResume(kind).then(
      (picked) => picked && setFile(picked),
      (e: Error) => setError(e.message),
    );
  };

  const send = (body: Parameters<typeof api.uploadResume>[0]) => {
    setBusy(true);
    setError(null);
    api.uploadResume(body).then(
      () => router.replace('/card/review'),
      (e: unknown) => {
        setBusy(false);
        setError(describeError(e));
      },
    );
  };

  return (
    <Screen
      back="Card"
      eyebrow="Impact Card"
      title="Upload resume"
      accent="resume"
      footer={
        <>
          <Button
            label={busy ? 'Reading…' : 'Upload and read'}
            disabled={busy || !file}
            onPress={() => file && send(file)}
          />
          <Button
            label="Fill it in myself instead"
            variant="ghost"
            onPress={() => router.replace('/card/editor')}
          />
        </>
      }
    >
      <Gutter gap="snug">
        <Info label="Who can see this" icon="lock">
          We read your resume and suggest card fields. Nothing shows on your card, or to anyone,
          until you check and confirm it. We don’t keep addresses or birthdates, and the file is
          deleted after reading.
        </Info>

        <SectionLabel inGutter>File</SectionLabel>
        <View style={styles.row}>
          <BigChoice icon="doc" label="Choose PDF" onPress={() => choose('pdf')} />
          <BigChoice icon="camera" label="Choose photo" onPress={() => choose('photo')} />
        </View>
        <Text variant="small" color="muted">
          Up to {RESUME_UPLOAD_LIMITS.maxBytes / MB} MB and {RESUME_UPLOAD_LIMITS.maxPages} pages. A
          clear, flat photo reads best.
        </Text>
      </Gutter>
      {file && (
        <InfoRow
          top={false}
          left={<Icon name="doc" size={28} color={theme.stage.good} />}
          title={file.fileName}
          sub={`${Math.max(1, Math.round(file.sizeBytes / 1024))} KB`}
          right={<IconButton icon="x" label="Remove file" quiet onPress={() => setFile(null)} />}
        />
      )}
      {error && (
        <Gutter>
          <ErrorText>{error}</ErrorText>
        </Gutter>
      )}

      {__DEV__ && (
        <Gutter gap="snug">
          <SectionLabel inGutter>Try the reader with text (development)</SectionLabel>
          <Input
            label="Resume text"
            value={text}
            onChangeText={setText}
            multiline
            placeholder={'Major: Economics\nClass: 2027\nSkills: Excel, Spanish'}
          />
          <Button
            label="Read pasted text"
            variant="secondary"
            disabled={busy || !text.trim()}
            onPress={() =>
              send({
                fileName: 'pasted-resume.txt',
                mimeType: 'application/pdf',
                sizeBytes: text.length,
                text,
              })
            }
          />
        </Gutter>
      )}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', gap: spacing.snug - spacing['2xs'] },
}));
