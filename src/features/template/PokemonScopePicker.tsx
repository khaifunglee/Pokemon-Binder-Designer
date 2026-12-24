import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { db } from '../../db/client';
import { loadScopeCatalogue } from '../../db/templateService';
import { errorSummary } from '../../lib/errorSummary';
import { foldText, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import type { TemplateScope } from '../../lib/template/scope';
import { pickerStyles as styles } from './pickerStyles';

interface Props {
  onChange: (scope: TemplateScope | null, displayName?: string) => void;
}

type Mode = 'complete' | 'master';

interface Species {
  dex: number;
  name: string;
  foldedName: string;
}

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'complete', label: 'Complete' },
  { mode: 'master', label: 'Master set' },
];

function dexLabel(dex: number): string {
  return `#${String(dex).padStart(3, '0')}`;
}

export function PokemonScopePicker({ onChange }: Props) {
  const [species, setSpecies] = useState<Species[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Species | null>(null);
  const [mode, setMode] = useState<Mode>('master');

  useEffect(() => {
    let cancelled = false;
    // Only Pokédex and Pokémon scopes load the species index (set and artist return an empty one);
    // a one-Pokémon Pokédex range is the cheapest, with no extras to fetch.
    loadScopeCatalogue(db, { type: 'pokedex', from: 1, to: 1 })
      .then(({ species: index }) => {
        if (cancelled) return;
        const entries = [...index.nameByDex.entries()]
          .map(([dex, name]) => ({ dex, name, foldedName: foldText(name) }))
          .sort((a, b) => a.dex - b.dex);
        setSpecies(entries);
      })
      .catch((e: unknown) => {
        console.warn('[template] species list failed', errorSummary(e));
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Parent state is set from effects of the picker's own state, not inside render.
  useEffect(() => {
    if (!selected) {
      onChange(null);
      return;
    }
    onChange({ type: 'pokemon', dex: selected.dex, mode, extras: [] }, selected.name);
  }, [selected, mode, onChange]);

  const visibleSpecies = useMemo(() => {
    const needle = foldText(query.trim());
    if (needle === '') return species ?? [];
    const dexNeedle = needle.replace(/^#/, '');
    return (species ?? []).filter(
      (entry) =>
        entry.foldedName.includes(needle) ||
        (/^\d+$/.test(dexNeedle) && entry.dex === Number(dexNeedle)),
    );
  }, [species, query]);

  if (loadFailed) {
    return <Text style={styles.rowSub}>Could not load the Pokémon list. Go back and try again.</Text>;
  }
  if (!species) return <ActivityIndicator style={{ marginTop: 24 }} />;

  return (
    <View style={{ flex: 1 }}>
      <TextInput
        style={styles.search}
        placeholder="Search by name or Pokédex number"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
      />
      <FlatList
        data={visibleSpecies}
        keyExtractor={(entry) => String(entry.dex)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => (
          <Pressable
            style={[styles.row, selected?.dex === item.dex && styles.rowSelected]}
            onPress={() => setSelected(item)}
          >
            <Text style={styles.rowTitle}>
              {dexLabel(item.dex)} {item.name}
            </Text>
          </Pressable>
        )}
      />
      <View style={[styles.segmentRow, { paddingTop: 8 }]}>
        {MODES.map((option) => (
          <Pressable
            key={option.mode}
            style={[styles.segment, mode === option.mode && styles.segmentSelected]}
            onPress={() => setMode(option.mode)}
          >
            <Text style={[styles.segmentText, mode === option.mode && styles.segmentTextSelected]}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
