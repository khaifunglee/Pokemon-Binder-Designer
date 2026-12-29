import { Component, Fragment } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { errorSummary } from '../../lib/errorSummary';

interface State {
  failed: boolean;
  /** Bumped by "Try again" so the whole tree is built afresh. */
  attempt: number;
}

/**
 * The last resort for a render crash, which would otherwise close the app. The text is fixed
 * and our own log line holds only the error's class: the message can hold SQL, user data or
 * file paths. React Native's default handler still logs the full error to the device console.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.warn('[app] render failed', errorSummary(error));
  }

  private retry = () => this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));

  render() {
    if (!this.state.failed) {
      return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    }
    return (
      <View style={styles.screen}>
        <Text style={styles.headline}>Something went wrong.</Text>
        <Pressable style={styles.button} onPress={this.retry} accessibilityRole="button">
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 14,
  },
  headline: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  button: {
    backgroundColor: '#e3350d',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
