import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, ListRow, SectionHeader } from '@/components/ui/Primitives';
import { colors, fmt, formatTime, qualityColor, space, type } from '@/theme';
import { ScanSnapshot } from '@/types';
import { distinctCellSnapshots } from '@/services/cellIdentity';
import { classifySignalQuality } from '@/utils/signalQuality';

interface TowerListProps {
  snapshots: ScanSnapshot[];
  maxRows?: number;
  title?: string;
}

export function TowerList({
  snapshots,
  maxRows = 30,
  title = 'RECENT CELLS',
}: TowerListProps): React.JSX.Element {
  // One row per distinct real cell/sector (newest reading), skipping placeholder entries,
  // so repeated 5 s scans don't list the same tower dozens of times.
  const distinct = distinctCellSnapshots(snapshots).sort(
    (a, b) => b.reading.timestamp - a.reading.timestamp,
  );
  const rows = distinct.slice(0, maxRows);

  return (
    <Card style={styles.card}>
      <SectionHeader
        title={title}
        right={<Text style={type.rowMeta}>{rows.length} distinct</Text>}
      />
      {rows.length === 0 ? (
        <Text style={type.body}>
          No cell tower readings recorded yet. Start a scan to inspect serving and neighboring
          towers.
        </Text>
      ) : (
        <View>
          {rows.map((item, index) => {
            const r = item.reading;
            const quality = classifySignalQuality(r);
            const dbm = r.rsrp ?? r.rssi;
            const qColor = qualityColor(quality.level);
            const role = r.registered ? 'Serving' : 'Neighbor';
            const areaLabel = r.tac != null ? `TAC ${r.tac}` : r.lac != null ? `LAC ${r.lac}` : 'TAC —';
            const pciLabel = r.pci != null ? `PCI ${r.pci}` : 'PCI —';
            const status =
              item.ghostAssessment.isLikelyGhost
                ? 'Flagged'
                : item.towerLookupStatus === 'resolved'
                  ? item.tower?.source ?? 'Resolved'
                  : '';

            return (
              <ListRow
                key={`${r.timestamp}-${r.cid ?? 'na'}-${r.pci ?? 'na'}-${index}`}
                first={index === 0}
                icon="cellular"
                iconColor={qColor}
                title={`${r.radioType} · CID ${fmt(r.cid)}`}
                meta={`${role} · ${pciLabel} · ${areaLabel}${status ? ` · ${status}` : ''}`}
                rightPrimary={dbm != null ? `${dbm} dBm` : '—'}
                rightPrimaryColor={dbm != null ? qColor : colors.textMuted}
                rightSecondary={formatTime(r.timestamp)}
              />
            );
          })}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.sm,
  },
});
