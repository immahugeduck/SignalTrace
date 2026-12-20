import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Pill, PillTone, SectionHeader } from '@/components/ui/Primitives';
import { formatTime, space, tnum, type } from '@/theme';
import { AnomalySeverity, TrafficAnomaly } from '@/types';

interface DataAnomalyListProps {
  anomalies: TrafficAnomaly[];
}

const SEVERITY_TONE: Record<AnomalySeverity, PillTone> = {
  info: 'accent',
  warning: 'warn',
  critical: 'bad',
};

export function DataAnomalyList({ anomalies }: DataAnomalyListProps): React.JSX.Element {
  return (
    <Card style={styles.card}>
      <SectionHeader
        title="NETWORK ALERTS"
        right={<Text style={type.rowMeta}>{anomalies.length}</Text>}
      />
      {anomalies.length === 0 ? (
        <Text style={type.body}>
          No unusual traffic patterns detected. Alerts for suspicious uploads or exfiltration-like
          bursts appear here while scanning.
        </Text>
      ) : (
        <View style={styles.list}>
          {anomalies.map((anomaly, index) => (
            <View
              key={anomaly.id}
              style={[styles.row, index === 0 ? styles.rowFirst : undefined]}
            >
              <View style={styles.rowHeader}>
                <Pill label={anomaly.severity.toUpperCase()} tone={SEVERITY_TONE[anomaly.severity]} />
                <Text style={[type.rowMeta, tnum]}>{formatTime(anomaly.timestamp)}</Text>
              </View>
              <Text style={type.rowTitle}>{anomaly.title}</Text>
              <Text style={type.body}>{anomaly.detail}</Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  list: { gap: 4 },
  row: {
    paddingTop: 12,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#1B2440',
    gap: 6,
  },
  rowFirst: {
    borderTopWidth: 0,
    paddingTop: 4,
    marginTop: 0,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
