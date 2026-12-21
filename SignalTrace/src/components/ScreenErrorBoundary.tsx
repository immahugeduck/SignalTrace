import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface ScreenErrorBoundaryProps {
  screenName: string;
  children: React.ReactNode;
}

interface ScreenErrorBoundaryState {
  errorMessage: string | null;
}

export class ScreenErrorBoundary extends React.Component<
  ScreenErrorBoundaryProps,
  ScreenErrorBoundaryState
> {
  override state: ScreenErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: unknown): ScreenErrorBoundaryState {
    const message = error instanceof Error ? error.message : 'Unexpected screen error.';
    return { errorMessage: message };
  }

  override componentDidUpdate(prevProps: ScreenErrorBoundaryProps): void {
    if (prevProps.screenName !== this.props.screenName && this.state.errorMessage) {
      this.setState({ errorMessage: null });
    }
  }

  private handleReset = (): void => {
    this.setState({ errorMessage: null });
  };

  override render(): React.ReactNode {
    if (this.state.errorMessage) {
      return (
        <View style={styles.card} accessibilityRole="alert">
          <Text style={styles.title}>{this.props.screenName} ran into an error</Text>
          <Text style={styles.detail}>{this.state.errorMessage}</Text>
          <Pressable
            style={styles.button}
            onPress={this.handleReset}
            accessibilityRole="button"
            accessibilityLabel={`Retry ${this.props.screenName}`}
          >
            <Text style={styles.buttonLabel}>Retry</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#1f1215',
    borderRadius: 14,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: '#7f1d1d',
  },
  title: { color: '#fee2e2', fontSize: 16, fontWeight: '700' },
  detail: { color: '#fca5a5', fontSize: 13, lineHeight: 18 },
  button: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  buttonLabel: { color: '#f8fafc', fontWeight: '700' },
});
