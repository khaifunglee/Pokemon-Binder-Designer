import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { HostInstance } from 'react-native';

import { db } from '../../db/client';
import { BINDER_LAYOUTS } from '../../db/schema';
import type { BinderLayout } from '../../db/schema';
import { createTemplateBinder } from '../../db/templateService';
import { cleanBinderName } from '../../lib/binder/names';
import { scopeLabel } from '../../lib/template/scope';
import type { TemplateScope } from '../../lib/template/scope';
import type { RootStackParamList } from '../../navigation/types';
import { ArtistScopePicker } from './ArtistScopePicker';
import { PokedexScopePicker } from './PokedexScopePicker';
import { PokemonScopePicker } from './PokemonScopePicker';
import { SetScopePicker } from './SetScopePicker';
import { pickerStyles } from './pickerStyles';
import { showFailure } from './showFailure';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateTemplate'>;
type ScopeType = TemplateScope['type'];
type Step = 'type' | 'scope' | 'name';

const TYPE_CHOICES: { type: ScopeType; title: string; blurb: string }[] = [
  { type: 'set', title: 'Set', blurb: 'Every card in one set, as a complete or master set.' },
  { type: 'pokedex', title: 'Pokédex', blurb: 'One pocket per Pokémon, by generation or number range.' },
  { type: 'artist', title: 'Artist', blurb: 'Every card illustrated by one artist.' },
  { type: 'pokemon', title: 'Pokémon', blurb: 'Every card of one Pokémon, all forms.' },
];

export function CreateTemplateScreen({ navigation }: Props) {
  const [step, setStep] = useState<Step>('type');
  const [scopeType, setScopeType] = useState<ScopeType>('set');
  const [scope, setScope] = useState<TemplateScope | null>(null);
  const [chosenSetName, setChosenSetName] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [layout, setLayout] = useState<BinderLayout>('3x3');
  const [creating, setCreating] = useState(false);
  // The header's height: KeyboardAvoidingView measures from its parent, the keyboard from the screen.
  const [screenTop, setScreenTop] = useState(0);
  const screenRef = useRef<HostInstance>(null);

  const handleScopeChange = useCallback((next: TemplateScope | null, displayName?: string) => {
    setScope(next);
    setChosenSetName(displayName);
  }, []);

  const goBack = () => {
    if (step === 'name') {
      // The picker remounts empty, so a kept scope would enable Next for a choice it doesn't show.
      setScope(null);
      setChosenSetName(undefined);
      setStep('scope');
    } else if (step === 'scope') setStep('type');
    else navigation.goBack();
  };

  const create = async () => {
    if (!scope || creating) return;
    setCreating(true);
    try {
      const binderId = await createTemplateBinder(db, {
        name: cleanBinderName(name),
        layout,
        scope,
      });
      navigation.replace('TemplateSetup', { binderId });
    } catch (e) {
      setCreating(false);
      showFailure(
        'create failed',
        "Couldn't create this binder",
        e,
        'Something went wrong. Please try again.',
      );
    }
  };

  return (
    <View
      ref={screenRef}
      style={styles.screen}
      onLayout={() => screenRef.current?.measureInWindow((_x, y) => setScreenTop(y))}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={screenTop}
      >
        {step === 'type' && (
          <ScrollView contentContainerStyle={styles.body}>
            <Text style={styles.heading}>What should this binder cover?</Text>
            {TYPE_CHOICES.map((choice) => (
              <Pressable
                key={choice.type}
                style={styles.choice}
                onPress={() => {
                  setScopeType(choice.type);
                  setScope(null);
                  setStep('scope');
                }}
              >
                <Text style={styles.choiceTitle}>{choice.title}</Text>
                <Text style={styles.choiceBlurb}>{choice.blurb}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {step === 'scope' && (
          <View style={styles.flex}>
            <View style={styles.flex}>
              {scopeType === 'set' && <SetScopePicker onChange={handleScopeChange} />}
              {scopeType === 'pokedex' && <PokedexScopePicker onChange={handleScopeChange} />}
              {scopeType === 'artist' && <ArtistScopePicker onChange={handleScopeChange} />}
              {scopeType === 'pokemon' && <PokemonScopePicker onChange={handleScopeChange} />}
            </View>
            <View style={styles.footer}>
              <Pressable style={styles.secondaryButton} onPress={goBack}>
                <Text style={styles.secondaryText}>Back</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, !scope && styles.disabled]}
                disabled={!scope}
                onPress={() => {
                  if (!scope) return;
                  setName(scopeLabel(scope, chosenSetName));
                  setStep('name');
                }}
              >
                <Text style={styles.primaryText}>Next</Text>
              </Pressable>
            </View>
          </View>
        )}

        {step === 'name' && (
          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <Text style={styles.heading}>Name and layout</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Binder name"
              maxLength={60}
            />
            <Text style={styles.label}>Pocket layout</Text>
            <View style={pickerStyles.segmentRow}>
              {BINDER_LAYOUTS.map((option) => (
                <Pressable
                  key={option}
                  style={[pickerStyles.segment, layout === option && pickerStyles.segmentSelected]}
                  onPress={() => setLayout(option)}
                >
                  <Text
                    style={[
                      pickerStyles.segmentText,
                      layout === option && pickerStyles.segmentTextSelected,
                    ]}
                  >
                    {option}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.note}>Pages are added automatically to fit every card.</Text>
            <View style={styles.footerInline}>
              <Pressable style={styles.secondaryButton} onPress={goBack} disabled={creating}>
                <Text style={styles.secondaryText}>Back</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.primaryButton,
                  (cleanBinderName(name).length === 0 || creating) && styles.disabled,
                ]}
                disabled={cleanBinderName(name).length === 0 || creating}
                onPress={() => void create()}
              >
                <Text style={styles.primaryText}>{creating ? 'Creating…' : 'Create'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  flex: { flex: 1 },
  body: { padding: 16, gap: 12 },
  heading: { fontSize: 18, fontWeight: '700' },
  choice: {
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    gap: 4,
  },
  choiceTitle: { fontSize: 16, fontWeight: '600' },
  choiceBlurb: { fontSize: 13, color: '#78909c' },
  input: {
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  label: { fontSize: 13, fontWeight: '700', color: '#455a64' },
  note: { fontSize: 13, color: '#78909c' },
  footer: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#dde3e6',
  },
  footerInline: { flexDirection: 'row', gap: 12, marginTop: 8 },
  primaryButton: {
    flex: 1,
    backgroundColor: '#e3350d',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondaryButton: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cfd8dc',
  },
  secondaryText: { color: '#455a64', fontWeight: '600', fontSize: 15 },
  disabled: { opacity: 0.4 },
});
