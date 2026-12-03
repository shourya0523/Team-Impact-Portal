import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { PageTitle, TopBar } from '@/components/me/parts';
import { Chip, EmptyState, Gutter, Screen } from '@/components/ui';
import { Icon, makeStyles, typeStyle, useTheme } from '@/ui';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'athletes', label: 'Athletes' },
  { value: 'mentors', label: 'Mentors' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

/**
 * "/me/alumni": athletes find alumni who are mentoring or hiring (mock-up HfAlumni). The app has no
 * alumni directory endpoint yet, so the search and filters sit over an honest empty list: no
 * made-up people. Rows will be `LinkRow`s with a `MiniCard` (alumni athletes) or a `Crest`.
 */
export default function AlumniBrowse() {
  const styles = useStyles();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  return (
    <Screen title="Browse alumni" bar={<TopBar title="Me" />}>
      <PageTitle eyebrow="Me" title="Browse alumni" accent="alumni" />
      <Gutter gap="snug">
        <View style={styles.search}>
          <Icon name="search" size={22} color={theme.text.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Name, field or city"
            placeholderTextColor={theme.field.placeholder}
            accessibilityLabel="Search alumni"
            autoCapitalize="none"
            style={styles.input}
          />
        </View>
        <View style={styles.chips}>
          {FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              selected={filter === f.value}
              onPress={() => setFilter(f.value)}
            />
          ))}
        </View>
        <EmptyState title="No alumni here yet">
          Alumni who turn on mentoring or hiring show up here, with their card and how to reach
          them.
        </EmptyState>
      </Gutter>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    minHeight: layout.buttonHeight.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
  },
  input: {
    ...typeStyle(typography.body),
    lineHeight: undefined,
    flex: 1,
    minHeight: layout.buttonHeight.md,
    color: t.text.primary,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
}));
