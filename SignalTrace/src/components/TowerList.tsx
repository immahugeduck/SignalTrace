import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ScanSnapshot } from '@/types';

const MAX_VISIBLE_ROWS = 30;

interface TowerListProps {
  snapshots: ScanSnapshot[];
}

export function TowerList({ snapshots }: TowerListProps): React.JSX.Element {
  if (snapshots.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>
          No cell readings recorded yet. Start a scan to see serving and neighboring towers.
        </Text>
      </View>
    );
  }

  const items = [...snapshots].reverse().slice(0, MAX_VISIBLE_ROWS);

  return (
    <View style={styles.content}>
      {items.map((item, index) => {
        const signal = item.reading.rsrp ?? item.reading.rssi;
        const roleLabel = item.reading.registered === true ? 'Serving' : 'Neighbor';
        return (
          <View
            key={`${item.reading.timestamp}-${item.reading.cid ?? 'na'}-${index}`}
            style={styles.row}
          >
            <Text style={styles.primary}>
              {item.reading.radioType} · {roleLabel} · CID {item.reading.cid ?? 'Unknown'}
            </Text>
            <Text style={styles.secondary}>
              Signal {signal != null ? `${signal} dBm` : 'N/A'} · Source{' '}
              {item.tower?.source ??
                (item.towerLookupStatus === 'not_configured' ? 'Lookup key unset' : 'Unresolved')}
            </Text>
            {item.ghostAssessment.reasons[0] ? (
              <Text style={styles.warning}>{item.ghostAssessment.reasons[0]}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
  },
  empty: {
    backgroundColor: '#111827',
    borderRadius: 16,
    padding: 16,
  },
  emptyText: {
    color: '#d1d5db',
    fontSize: 13,
  },
  row: {
    backgroundColor: '#0b1a26',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1f2937',
  },
  primary: {
    color: '#f3f4f6',
    fontWeight: '600',
  },
  secondary: {
    color: '#9ca3af',
    fontSize: 12,
  },
  warning: {
    marginTop: 6,
    color: '#fca5a5',
    fontSize: 12,
  },
});
