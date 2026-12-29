import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { db } from '../../db/client';
import { loadScopeCatalogue } from '../../db/templateService';
import { errorSummary } from '../../lib/errorSummary';
import { GENERATIONS, generationRange } from '../../lib/template/scope';
import type { TemplateScope } from '../../lib/template/scope';
import { pickerStyles } from './pickerStyles';

interface Props {
  onChange: (scope: TemplateScope | null) => void;
}

// Shown until the catalogue's real maximum has loaded.
const FALLBACK_MAX_DEX = 1025;

function parseNumber(text: string): number | null {
  return /^\d{1,5}$/.test(text.trim()) ? Number(text) : null;
}

/** The selected generations' bounds, or null when the numbers don't line up with whole generations. */
function selectedGenerations(from: number | null, to: number | null): { first: number; last: number } | null {
  const first = GENERATIONS.find((entry) => entry.from === from);
  const last = GENERATIONS.find((entry) => entry.to === to);
  return first && last && first.gen <= last.gen ? { first: first.gen, last: last.gen } : null;
}

export function PokedexScopePicker({ onChange }: Props) {
  const [maxDex, setMaxDex] = useState(FALLBACK_MAX_DEX);
  const [fromText, setFromText] = useState('1');
  const [toText, setToText] = useState('151');

  useEffect(() => {
    let cancelled = false;
    loadScopeCatalogue(db, { type: 'pokedex', from: 1, to: 1 })
      .then(({ species }) => {
        const highest = Math.max(0, ...species.nameByDex.keys());
        if (!cancelled && highest > 0) setMaxDex(highest);
      })
      .catch((e: unknown) => console.warn('[template] catalogue max failed', errorSummary(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  const clamp = (value: number) => Math.min(maxDex, Math.max(1, value));
  const rawFrom = parseNumber(fromText);
  const rawTo = parseNumber(toText);
  const from = rawFrom === null ? null : clamp(rawFrom);
  const to = rawTo === null ? null : clamp(rawTo);
  const isValid = from !== null && to !== null && from <= to;

  // Reported on every render so the parent's Next button always matches the fields.
  useEffect(() => {
    onChange(isValid ? { type: 'pokedex', from, to } : null);
  }, [isValid, from, to, onChange]);

  const chosen = selectedGenerations(from, to);

  const tapGeneration = (gen: number) => {
    let range: { from: number; to: number };
    if (!chosen) {
      range = generationRange(gen, gen);
    } else if (chosen.first === chosen.last && chosen.first === gen) {
      return; // Keep at least one generation selected.
    } else if (gen >= chosen.first && gen <= chosen.last) {
      range = generationRange(gen, gen);
    } else {
      // Outside the run: extend it to include the tapped generation, keeping it contiguous.
      range = generationRange(Math.min(gen, chosen.first), Math.max(gen, chosen.last));
    }
    setFromText(String(range.from));
    setToText(String(range.to));
  };

  return (
    // Scrolls so the fields stay reachable over the number pad, which has no Done key:
    // a drag or a tap outside a field closes it.
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Text style={styles.label}>Generations</Text>
      <View style={styles.chips}>
        {GENERATIONS.map(({ gen }) => {
          const selected = chosen !== null && gen >= chosen.first && gen <= chosen.last;
          return (
            <Pressable
              key={gen}
              style={[styles.chip, selected && pickerStyles.segmentSelected]}
              onPress={() => tapGeneration(gen)}
              accessibilityState={{ selected }}
            >
              <Text style={[pickerStyles.segmentText, selected && pickerStyles.segmentTextSelected]}>
                Gen {gen}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>Or a number range (1–{maxDex})</Text>
      <View style={styles.numbers}>
        <TextInput
          style={styles.numberInput}
          keyboardType="number-pad"
          value={fromText}
          onChangeText={setFromText}
          onEndEditing={() => from !== null && setFromText(String(from))}
          accessibilityLabel="From Pokédex number"
          maxLength={5}
        />
        <Text style={styles.dash}>to</Text>
        <TextInput
          style={styles.numberInput}
          keyboardType="number-pad"
          value={toText}
          onChangeText={setToText}
          onEndEditing={() => to !== null && setToText(String(to))}
          accessibilityLabel="To Pokédex number"
          maxLength={5}
        />
      </View>
      {!isValid ? <Text style={styles.error}>Enter two numbers, with the first no higher than the second.</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  label: { fontSize: 13, fontWeight: '700', color: '#455a64' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cfd8dc',
  },
  numbers: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  numberInput: {
    width: 90,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 8,
    fontSize: 16,
    textAlign: 'center',
  },
  dash: { fontSize: 15, color: '#455a64' },
  error: { fontSize: 13, color: '#d32f2f' },
});
