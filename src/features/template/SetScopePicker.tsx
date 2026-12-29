import { desc } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { browsableSet } from '../../db/cards';
import { db } from '../../db/client';
import { sets } from '../../db/schema';
import { normalizeQuery, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import type { TemplateScope } from '../../lib/template/scope';
import { pickerStyles as styles } from './pickerStyles';

interface Props {
  onChange: (scope: TemplateScope | null, setName?: string) => void;
}

export function SetScopePicker({ onChange }: Props) {
  const { data: setRows } = useLiveQuery(
    db.select().from(sets).where(browsableSet).orderBy(desc(sets.releaseDate)),
  );
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<'complete' | 'master'>('complete');

  const visibleSets = useMemo(() => {
    const needle = normalizeQuery(query).toLowerCase();
    return (setRows ?? []).filter(
      (row) =>
        needle === '' ||
        row.name.toLowerCase().includes(needle) ||
        row.series.toLowerCase().includes(needle),
    );
  }, [setRows, query]);

  const report = (setId: string | null, nextMode: 'complete' | 'master') => {
    const row = (setRows ?? []).find((candidate) => candidate.id === setId);
    onChange(row ? { type: 'set', setId: row.id, mode: nextMode } : null, row?.name);
  };

  return (
    <View style={{ flex: 1 }}>
      <TextInput
        style={styles.search}
        placeholder="Search sets"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
      />
      <View style={styles.segmentRow}>
        {(['complete', 'master'] as const).map((option) => (
          <Pressable
            key={option}
            style={[styles.segment, mode === option && styles.segmentSelected]}
            onPress={() => {
              setMode(option);
              report(selectedId, option);
            }}
          >
            <Text style={[styles.segmentText, mode === option && styles.segmentTextSelected]}>
              {option === 'complete' ? 'Complete set' : 'Master set'}
            </Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        data={visibleSets}
        keyExtractor={(row) => row.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => {
          const downloaded = item.cardsIngestedAt !== null;
          return (
            <Pressable
              style={[
                styles.row,
                selectedId === item.id && styles.rowSelected,
                !downloaded && styles.rowDisabled,
              ]}
              disabled={!downloaded}
              onPress={() => {
                setSelectedId(item.id);
                report(item.id, mode);
              }}
            >
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.rowSub}>
                {item.series} · {downloaded ? `${item.total} cards` : 'cards not downloaded yet'}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}
