import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card } from '@/components/ui/Primitives';
import { colors, type } from '@/theme';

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
        <View style={styles.wrap} accessibilityRole="alert">
          <Card style={styles.card}>
            <Text style={styles.title}>{this.props.screenName} ran into an error</Text>
            <Text style={styles.detail}>{this.state.errorMessage}</Text>
            <Button
              label="Retry"
              variant="secondary"
              onPress={this.handleReset}
              accessibilityLabel={`Retry ${this.props.screenName}`}
            />
          </Card>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  wrap: { padding: 16 },
  card: {
    backgroundColor: colors.badSoft,
    borderColor: colors.badLine,
    gap: 10,
  },
  title: { ...type.rowTitle, color: colors.text },
  detail: { ...type.body, color: colors.bad },
});
