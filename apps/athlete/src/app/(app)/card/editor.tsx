import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CARD_HEALTH_TEXT_MESSAGE,
  classYearProblem,
  MAX_EXPERIENCE_ENTRIES,
  REGIONS,
  UpdateCardRequest,
  type ExperienceEntry,
  type MyCardState,
  type Region,
} from '@team-impact/contracts';
import { radius, spacing } from '@team-impact/ui-tokens';
import { api, ApiRequestError } from '@/api';
import { describeError } from '@/api/errors';
import { faceKindOf, FIELD_LABEL, type CardFaceKind } from '@/components/cardData';
import {
  Async,
  Chip,
  ErrorText,
  FooterRow,
  Gutter,
  Info,
  Screen,
  SectionLabel,
} from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, GlassPanel, Input, RingAvatar, Text, useLightTeam, type InputProps } from '@/ui';

type TextField =
  | 'position'
  | 'jerseyNumber'
  | 'hometown'
  | 'city'
  | 'lookingFor'
  | 'story'
  | 'offers'
  | 'hiringFor';

/** The photo is resized on the device to this width (square) before it's saved. */
const PHOTO_SIZE = 600;
const PHOTO_QUALITY = 0.7;

/**
 * Pick a square photo, as the card demo does, and shrink it to a small JPEG data URL the API
 * stores with the draft. Null when the athlete cancels.
 */
const pickPhoto = async (): Promise<string | null> => {
  // The system picker needs no permission prompt; it's scoped to the one photo chosen.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const image = await ImageManipulator.manipulate(asset.uri)
    .resize({ width: PHOTO_SIZE, height: PHOTO_SIZE })
    .renderAsync();
  try {
    const { base64 } = await image.saveAsync({
      format: SaveFormat.JPEG,
      compress: PHOTO_QUALITY,
      base64: true,
    });
    if (!base64) throw new Error('Couldn’t read that photo. Try another one.');
    return `data:image/jpeg;base64,${base64}`;
  } finally {
    image.release();
  }
};

/** Extra props for an editor field beyond label, value and error. */
type InputExtras = Omit<InputProps, 'label' | 'value' | 'onChangeText' | 'error'>;

/** "7" is saved as "07", the way the card prints it. */
const padJersey = (v: string | null) => (v && /^\d$/.test(v) ? `0${v}` : v);

const REGION_LABEL: Record<Region, string> = {
  northeast: 'Northeast',
  midwest: 'Midwest',
  south: 'South',
  west: 'West',
};

/** The editor's starting values: the stored card with the draft on top. */
const startingValues = ({ card, draft }: MyCardState): UpdateCardRequest => ({
  ...(card && {
    firstName: card.firstName,
    lastName: card.lastName,
    photoUrl: card.photoUrl,
    position: card.position,
    jerseyNumber: card.jerseyNumber,
    classYear: card.classYear,
    major: card.major,
    hometown: card.hometown,
    city: card.city,
    region: card.region,
    experience: card.experience,
    skills: card.skills,
    lookingFor: card.lookingFor,
    story: card.story,
    offers: card.offers,
    hiringFor: card.hiringFor,
  }),
  ...draft,
});

const ENTRY_FIELDS: { key: keyof ExperienceEntry; label: string; placeholder: string }[] = [
  { key: 'role', label: 'Role', placeholder: 'Treasurer' },
  { key: 'organization', label: 'Organization', placeholder: 'Investment club' },
  { key: 'period', label: 'When', placeholder: '2025 – Now' },
];

const blankEntry = (): ExperienceEntry => ({ role: '', organization: '', period: '' });

/**
 * Empty text means "not set", so optional fields clear rather than fail validation. Only the
 * fields the owner's face shows are sent (`kind`); the rest stay as saved.
 */
const toRequest = (
  form: Record<string, string>,
  region: Region | null,
  experience: ExperienceEntry[],
  kind: CardFaceKind,
): UpdateCardRequest => {
  const text = (k: TextField) => {
    const v = form[k]?.trim() ?? '';
    return v === '' ? null : v;
  };
  const year = Number(form.classYear);
  const athlete = kind === 'athlete';
  return {
    // Names and major are required: blank means "leave as saved", never "clear".
    firstName: form.firstName?.trim() || undefined,
    lastName: form.lastName?.trim() || undefined,
    ...(athlete && {
      major: form.major?.trim() || undefined,
      classYear: Number.isInteger(year) && year > 0 ? year : undefined,
      lookingFor: text('lookingFor'),
      region,
    }),
    ...(kind !== 'athlete' && { story: text('story') }),
    ...(kind === 'community' && { offers: text('offers') }),
    ...(kind === 'recruiter' && { hiringFor: text('hiringFor') }),
    position: text('position'),
    jerseyNumber: padJersey(text('jerseyNumber')),
    hometown: text('hometown'),
    city: text('city'),
    // Rows left completely blank are dropped; a row with only an organisation still needs a role.
    experience: experience
      .map((e) => ({
        role: e.role.trim(),
        organization: e.organization.trim(),
        period: e.period.trim(),
      }))
      .filter((e) => e.role || e.organization || e.period),
    skills: (form.skills ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
};

/** Two fields side by side, like the mockup's First | Last and Position | Number. */
function Pair({ children }: { children: ReactNode[] }) {
  return (
    <View style={styles.pair}>
      {children.map((child, i) => (
        <View key={i} style={styles.half}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** The athlete's own fields: academics and where they want to work (the rookie front). */
function AthleteFields({
  field,
  form,
  set,
  issues,
  region,
  setRegion,
}: {
  field: (key: 'major' | 'city' | 'hometown', props?: InputExtras) => ReactNode;
  form: Record<string, string>;
  set: (key: string) => (value: string) => void;
  issues: Record<string, string>;
  region: Region | null;
  setRegion: (r: Region | null) => void;
}) {
  return (
    <>
      <SectionLabel inGutter>Academics</SectionLabel>
      <Pair>
        {field('major', { placeholder: 'Economics' })}
        <Input
          label={FIELD_LABEL.classYear}
          value={form.classYear}
          onChangeText={set('classYear')}
          keyboardType="number-pad"
          maxLength={4}
          placeholder="2027"
          error={issues.classYear}
        />
      </Pair>

      <SectionLabel inGutter>Where you want to work</SectionLabel>
      {field('city', { placeholder: 'Boston' })}
      <SectionLabel inGutter>{FIELD_LABEL.region}</SectionLabel>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {REGIONS.map((r) => (
          <Chip
            key={r}
            label={REGION_LABEL[r]}
            selected={region === r}
            onPress={() => setRegion(region === r ? null : r)}
          />
        ))}
      </View>
      {field('hometown', { placeholder: 'Lowell, MA' })}
    </>
  );
}

function Editor({
  initial,
  season,
  hasCard,
  teamColor,
}: {
  initial: UpdateCardRequest;
  season: number;
  hasCard: boolean;
  teamColor?: string | null;
}) {
  useLightTeam(teamColor);
  const [form, setForm] = useState<Record<string, string>>(() => ({
    firstName: initial.firstName ?? '',
    lastName: initial.lastName ?? '',
    major: initial.major ?? '',
    classYear: initial.classYear ? String(initial.classYear) : '',
    position: initial.position ?? '',
    jerseyNumber: initial.jerseyNumber ?? '',
    hometown: initial.hometown ?? '',
    city: initial.city ?? '',
    lookingFor: initial.lookingFor ?? '',
    story: initial.story ?? '',
    offers: initial.offers ?? '',
    hiringFor: initial.hiringFor ?? '',
    skills: (initial.skills ?? []).join(', '),
  }));
  const [region, setRegion] = useState<Region | null>(initial.region ?? null);
  const [experience, setExperience] = useState<ExperienceEntry[]>(() => [
    ...(initial.experience ?? []),
  ]);
  const { role } = useRole();
  const kind = faceKindOf(role ?? 'athlete');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(initial.photoUrl ?? null);
  /** Only a changed photo is sent, so saving other fields never re-uploads it. */
  const [photoChanged, setPhotoChanged] = useState(false);

  const choosePhoto = () => {
    setError(null);
    pickPhoto().then(
      (picked) => {
        if (!picked) return;
        setPhoto(picked);
        setPhotoChanged(true);
      },
      (e: Error) => setError(e.message),
    );
  };
  const removePhoto = () => {
    setPhoto(null);
    setPhotoChanged(true);
  };

  const fail = (e: unknown) => {
    setBusy(false);
    if (e instanceof ApiRequestError && e.body.error.issues?.length) {
      // Keyed by field ("major") and by full path ("experience.0.role") for the entry rows.
      setIssues(
        Object.fromEntries(
          e.body.error.issues.flatMap((i) => [
            [String(i.path[1] ?? ''), i.message],
            [i.path.slice(1).join('.'), i.message],
          ]),
        ),
      );
      setError('Fix the highlighted fields.');
      return;
    }
    setError(describeError(e));
  };

  const save = (thenPublish: boolean) => {
    setIssues({});
    setError(null);
    const request = toRequest(form, region, experience, kind);
    // Health details are caught here too, so they never leave the phone; the API refuses them as
    // well. Other problems are left to the API, which explains them field by field.
    const checked = UpdateCardRequest.safeParse(request);
    const health = checked.success
      ? []
      : checked.error.issues.filter((i) => i.message === CARD_HEALTH_TEXT_MESSAGE);
    if (health.length > 0) {
      setIssues(Object.fromEntries(health.map((i) => [String(i.path[0]), i.message])));
      setError(CARD_HEALTH_TEXT_MESSAGE);
      return;
    }
    // The class year a current athlete can have (this year to six ahead), shown on its field.
    const yearProblem =
      role && typeof request.classYear === 'number'
        ? classYearProblem(role, request.classYear)
        : null;
    if (yearProblem) {
      setIssues({ classYear: yearProblem });
      setError(yearProblem);
      return;
    }
    setBusy(true);
    return api
      .saveCardDraft({
        ...request,
        ...(photoChanged && { photoUrl: photo }),
      })
      .then(() => (thenPublish ? api.publishCard() : undefined))
      .then(() => router.replace('/card'), fail);
  };

  const set = (key: string) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const setEntry = (i: number, key: keyof ExperienceEntry) => (value: string) =>
    setExperience((list) => list.map((e, n) => (n === i ? { ...e, [key]: value } : e)));
  const move = (i: number, by: -1 | 1) =>
    setExperience((list) => {
      const next = [...list];
      const [entry] = next.splice(i, 1);
      next.splice(i + by, 0, entry!);
      return next;
    });
  const remove = (i: number) => setExperience((list) => list.filter((_, n) => n !== i));

  const field = (
    key: TextField | 'firstName' | 'lastName' | 'major',
    props: InputExtras = {},
    label: string = FIELD_LABEL[key],
  ) => (
    <Input label={label} value={form[key]} onChangeText={set(key)} error={issues[key]} {...props} />
  );

  return (
    <Screen
      back="Card"
      eyebrow="Impact Card"
      title="Edit card"
      accent="card"
      footer={
        <FooterRow>
          <Button
            label="Save draft"
            variant="secondary"
            stretch
            disabled={busy}
            onPress={() => save(false)}
          />
          <Button label="Publish" stretch disabled={busy} onPress={() => save(true)} />
        </FooterRow>
      }
    >
      <Gutter gap="snug">
        <SectionLabel inGutter first>
          About you
        </SectionLabel>
        <View style={styles.photo}>
          <RingAvatar
            name={`${form.firstName} ${form.lastName}`.trim() || 'Your photo'}
            uri={photo}
            lead
            size={AVATAR}
          />
          <Button
            label={photo ? 'Change photo' : 'Add a photo'}
            variant="secondary"
            size="sm"
            icon="camera"
            onPress={choosePhoto}
          />
          {photo && <Button label="Remove" variant="ghost" size="sm" onPress={removePhoto} />}
        </View>
        {issues.photoUrl && <ErrorText>{issues.photoUrl}</ErrorText>}
        <Pair>
          {field('firstName', {
            autoComplete: 'given-name',
            textContentType: 'givenName',
            maxLength: 80,
          })}
          {field('lastName', {
            autoComplete: 'family-name',
            textContentType: 'familyName',
            maxLength: 80,
          })}
        </Pair>
        {kind === 'athlete' || role === 'teen' ? (
          <Pair>
            {field('position', { placeholder: 'Midfielder' })}
            {field('jerseyNumber', { placeholder: '07', keyboardType: 'number-pad', maxLength: 2 })}
          </Pair>
        ) : kind === 'coach' ? (
          field('position', { placeholder: 'Head coach' }, 'Title')
        ) : kind === 'recruiter' ? (
          field('position', { placeholder: 'Campus recruiter' }, 'Job title')
        ) : null}

        {kind === 'athlete' ? (
          <AthleteFields
            field={field}
            form={form}
            set={set}
            issues={issues}
            region={region}
            setRegion={setRegion}
          />
        ) : (
          <>
            {kind === 'recruiter' && (
              <>
                <SectionLabel inGutter>What you hire for</SectionLabel>
                {field('hiringFor', {
                  placeholder: 'Analyst roles in finance, Boston and New York',
                  multiline: true,
                })}
              </>
            )}
            <SectionLabel inGutter>{kind === 'coach' ? 'About you' : 'Your story'}</SectionLabel>
            {field('story', {
              placeholder:
                kind === 'coach'
                  ? 'How you coach and what the team means to you'
                  : 'How you’re part of Team IMPACT',
              multiline: true,
              maxLength: 500,
            })}
            {kind === 'community' && role !== 'teen' && (
              <>
                <SectionLabel inGutter>What you offer</SectionLabel>
                {field('offers', {
                  placeholder: 'Mentoring, career advice, a friendly ear',
                  multiline: true,
                })}
              </>
            )}
            <SectionLabel inGutter>Where you are</SectionLabel>
            {field('city', { placeholder: 'Boston' })}
            {field('hometown', { placeholder: 'Lowell, MA' })}
          </>
        )}

        <SectionLabel inGutter>
          {kind === 'coach' ? 'Coaching history' : 'Experience and skills'}
        </SectionLabel>
        <Text variant="small" color="secondary">
          {`Up to ${MAX_EXPERIENCE_ENTRIES}. Each one is a row on your card, in this order.`}
        </Text>
        {experience.map((entry, i) => (
          <GlassPanel key={i} style={styles.entry}>
            <Text variant="eyebrow" color="secondary">
              {`${FIELD_LABEL.experience} ${i + 1}`}
            </Text>
            {ENTRY_FIELDS.map((f) => (
              <Input
                key={f.key}
                label={f.label}
                value={entry[f.key]}
                onChangeText={setEntry(i, f.key)}
                placeholder={f.placeholder}
                error={issues[`experience.${i}.${f.key}`]}
              />
            ))}
            <View style={styles.actions}>
              <Button
                label="Up"
                variant="secondary"
                size="sm"
                stretch
                disabled={i === 0}
                accessibilityLabel={`Move ${FIELD_LABEL.experience.toLowerCase()} ${i + 1} up`}
                onPress={() => move(i, -1)}
              />
              <Button
                label="Down"
                variant="secondary"
                size="sm"
                stretch
                disabled={i === experience.length - 1}
                accessibilityLabel={`Move ${FIELD_LABEL.experience.toLowerCase()} ${i + 1} down`}
                onPress={() => move(i, 1)}
              />
              <Button
                label="Remove"
                variant="secondary"
                size="sm"
                stretch
                accessibilityLabel={`Remove ${FIELD_LABEL.experience.toLowerCase()} ${i + 1}`}
                onPress={() => remove(i)}
              />
            </View>
          </GlassPanel>
        ))}
        {issues.experience && !experience.some((_, i) => issues[`experience.${i}.role`]) && (
          <ErrorText>{issues.experience}</ErrorText>
        )}
        {experience.length < MAX_EXPERIENCE_ENTRIES && (
          <Button
            label="Add experience"
            icon="plus"
            variant="secondary"
            onPress={() => setExperience((list) => [...list, blankEntry()])}
          />
        )}
        <Input
          label={`${FIELD_LABEL.skills} (comma separated)`}
          value={form.skills}
          onChangeText={set('skills')}
          placeholder="Excel, SQL, team captain"
          error={issues.skills}
        />
        {kind === 'athlete' &&
          field('lookingFor', { placeholder: 'Finance internships, Boston', multiline: true })}

        <Text variant="small" color="muted">
          {`Saved as your ${season} season card. No health details, please.`}
        </Text>
        <Info label="Saving and publishing">
          {hasCard
            ? 'Saving keeps changes private; publishing shows them wherever your card appears.'
            : 'Nobody sees it until you publish.'}
        </Info>
        {error && <ErrorText>{error}</ErrorText>}
      </Gutter>
    </Screen>
  );
}

/**
 * "/card/editor": every card field, typed by hand or corrected after a resume upload. Saves go to
 * a private draft for the current season; nobody sees them until Publish.
 */
export default function CardEditor() {
  const { me } = useRole();
  const { state } = useApi(() => api.myCard());
  if (state.status === 'ready') {
    const s = state.data;
    return (
      <Editor
        // Before the first card, the names start from the account; a saved card or draft wins.
        initial={{ firstName: me?.firstName, lastName: me?.lastName, ...startingValues(s) }}
        season={s.currentSeason}
        hasCard={!!s.card}
        teamColor={s.card?.team?.color}
      />
    );
  }
  return (
    <Screen back="Card" eyebrow="Impact Card" title="Edit card" accent="card">
      <Async state={state}>{() => null}</Async>
    </Screen>
  );
}

/** The photo beside its buttons (mock-up `crest(…, 72)`). */
const AVATAR = 72;

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
  photo: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.snug - spacing['2xs'],
  },
  entry: { gap: spacing.snug, padding: spacing.md, borderRadius: radius.box },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
