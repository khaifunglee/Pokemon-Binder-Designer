import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useDbReady } from './src/db/hooks';
import { OnboardingScreen } from './src/features/catalogue/OnboardingScreen';
import { AboutScreen } from './src/features/settings/AboutScreen';
import { SettingsScreen } from './src/features/settings/SettingsScreen';
import { TourScreen } from './src/features/onboarding/TourScreen';
import { BackupsScreen } from './src/features/backup/BackupsScreen';
import { DatabaseFailedScreen } from './src/features/backup/DatabaseFailedScreen';
import { BinderListScreen } from './src/features/binders/BinderListScreen';
import { BinderScreen } from './src/features/binders/BinderScreen';
import { PickerCardsScreen } from './src/features/cards/PickerCardsScreen';
import { PickerSetsScreen } from './src/features/cards/PickerSetsScreen';
import { ChecklistScreen } from './src/features/checklist/ChecklistScreen';
import { ChecklistSetsScreen } from './src/features/checklist/ChecklistSetsScreen';
import { ErrorBoundary } from './src/features/errors/ErrorBoundary';
import { ImportScreen } from './src/features/import/ImportScreen';
import { MirrorCaptureScreen } from './src/features/binders/MirrorCaptureScreen';
import { MoveListScreen } from './src/features/binders/MoveListScreen';
import { OrganizePreviewScreen } from './src/features/binders/OrganizePreviewScreen';
import { StatsScreen } from './src/features/binders/StatsScreen';
import { CreateTemplateScreen } from './src/features/template/CreateTemplateScreen';
import { SpeciesCardsScreen } from './src/features/template/SpeciesCardsScreen';
import { TemplateSetupScreen } from './src/features/template/TemplateSetupScreen';
import { isUserFacingError } from './src/lib/userFacingError';
import type { RootStackParamList } from './src/navigation/types';

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  return (
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  );
}

/** The startup gates and the navigator, inside the error boundary. */
function Root() {
  const {
    ready,
    error,
    onboarded,
    finishOnboarding,
    backupError,
    retryBackup,
    continueWithoutBackup,
  } = useDbReady();

  if (backupError) {
    return (
      <View style={[styles.gate, styles.padded]}>
        <Text style={styles.headline}>Couldn&apos;t save a backup before updating your data.</Text>
        <Text style={styles.detail}>
          {isUserFacingError(backupError) ? backupError.message : 'Please try again.'}
        </Text>
        <Pressable style={styles.button} onPress={retryBackup}>
          <Text style={styles.buttonText}>Retry</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={continueWithoutBackup}>
          <Text style={styles.secondaryText}>Continue without backup</Text>
        </Pressable>
      </View>
    );
  }
  if (error) return <DatabaseFailedScreen />;
  if (!ready || onboarded === null) return <View style={styles.gate} />;
  if (!onboarded) return <OnboardingScreen onFinished={finishOnboarding} />;

  return (
    <GestureHandlerRootView style={styles.root}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="BinderList">
          <Stack.Screen
            name="BinderList"
            component={BinderListScreen}
            options={{ title: 'Grail Pages' }}
          />
          <Stack.Screen name="Binder" component={BinderScreen} />
          <Stack.Screen
            name="PickerSets"
            component={PickerSetsScreen}
            options={{ title: 'Add card', presentation: 'modal' }}
          />
          <Stack.Screen
            name="PickerCards"
            component={PickerCardsScreen}
            options={{ title: 'Pick a card' }}
          />
          <Stack.Screen
            name="ChecklistSets"
            component={ChecklistSetsScreen}
            options={{ title: 'Checklists' }}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ title: 'Settings' }}
          />
          <Stack.Screen
            name="Backups"
            component={BackupsScreen}
            options={{ title: 'Backups' }}
          />
          <Stack.Screen
            name="About"
            component={AboutScreen}
            options={{ title: 'About' }}
          />
          <Stack.Screen
            name="Tour"
            component={TourScreen}
            options={{ presentation: 'fullScreenModal', headerShown: false }}
          />
          <Stack.Screen name="Checklist" component={ChecklistScreen} />
          <Stack.Screen
            name="Import"
            component={ImportScreen}
            options={{ title: 'Import CSV', presentation: 'modal' }}
          />
          <Stack.Screen name="BinderStats" component={StatsScreen} />
          <Stack.Screen name="MirrorCapture" component={MirrorCaptureScreen} />
          <Stack.Screen name="ResortMoves" component={MoveListScreen} />
          <Stack.Screen name="OrganizePreview" component={OrganizePreviewScreen} />
          <Stack.Screen
            name="CreateTemplate"
            component={CreateTemplateScreen}
            options={{ title: 'New template binder' }}
          />
          <Stack.Screen
            name="TemplateSetup"
            component={TemplateSetupScreen}
            options={{ title: 'Cards you already own' }}
          />
          <Stack.Screen name="SpeciesCards" component={SpeciesCardsScreen} />
        </Stack.Navigator>
      </NavigationContainer>
      <StatusBar style="auto" />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gate: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  // Same look as the onboarding screen's buttons, so startup screens match.
  padded: { padding: 32, gap: 14 },
  headline: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  detail: { fontSize: 15, textAlign: 'center', color: '#333' },
  button: {
    backgroundColor: '#e3350d',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondary: { paddingHorizontal: 20, paddingVertical: 10 },
  secondaryText: { color: '#e3350d', fontWeight: '600', fontSize: 15 },
});
