import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { db } from '../../db/client';
import { listArtists } from '../../db/templateService';
import { errorSummary } from '../../lib/errorSummary';
import { SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import type { ArtistEntry } from '../../lib/template/artists';
import type { TemplateScope } from '../../lib/template/scope';
import { pickerStyles as styles } from './pickerStyles';

interface Props {
  onChange: (scope: TemplateScope | null) => void;
}

export function ArtistScopePicker({ onChange }: Props) {
  const [artists, setArtists] = useState<ArtistEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listArtists(db)
      .then((entries) => {
        if (!cancelled) setArtists(entries);
      })
      .catch((e: unknown) => {
        console.warn('[template] artist list failed', errorSummary(e));
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleArtists = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (artists ?? []).filter((entry) => needle === '' || entry.name.toLowerCase().includes(needle));
  }, [artists, query]);

  if (loadFailed) {
    return <Text style={styles.rowSub}>Could not load the artist list. Go back and try again.</Text>;
  }
  if (!artists) return <ActivityIndicator style={{ marginTop: 24 }} />;

  return (
    <View style={{ flex: 1 }}>
      <TextInput
        style={styles.search}
        placeholder="Search artists"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
      />
      <FlatList
        data={visibleArtists}
        keyExtractor={(entry) => entry.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => (
          <Pressable
            style={[styles.row, selectedKey === item.key && styles.rowSelected]}
            onPress={() => {
              setSelectedKey(item.key);
              onChange({ type: 'artist', artist: item.name, extras: [] });
            }}
          >
            <Text style={styles.rowTitle}>{item.name}</Text>
            <Text style={styles.rowSub}>{item.cardCount === 1 ? '1 card' : `${item.cardCount} cards`}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}
