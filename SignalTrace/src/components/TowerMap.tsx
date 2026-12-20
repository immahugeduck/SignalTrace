import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { Card, KeyValueRow, SectionHeader } from '@/components/ui/Primitives';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { colors, radius, space, type } from '@/theme';
import { ScanSnapshot, TowerRecord } from '@/types';

interface TowerMapProps {
  snapshots: ScanSnapshot[];
}

function towerKey(tower: TowerRecord): string {
  return `${tower.mcc ?? 'x'}-${tower.mnc ?? 'x'}-${tower.lac ?? 'x'}-${tower.cid ?? 'x'}-${tower.latitude.toFixed(4)},${tower.longitude.toFixed(4)}`;
}

export function TowerMap({ snapshots }: TowerMapProps): React.JSX.Element {
  const [mapsKeyConfigured, setMapsKeyConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!deviceInfoModule) {
      setMapsKeyConfigured(false);
      return;
    }
    deviceInfoModule
      .isMapsApiKeyConfigured()
      .then((configured) => {
        if (mounted) {
          setMapsKeyConfigured(configured);
        }
      })
      .catch(() => {
        if (mounted) {
          setMapsKeyConfigured(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Deduplicate towers by identity/coords so repeated 5s scans don't stack hundreds of markers.
  const points = useMemo(() => {
    const map = new Map<string, TowerRecord>();
    for (const item of snapshots) {
      if (item.tower) {
        map.set(towerKey(item.tower), item.tower);
      }
    }
    return Array.from(map.values());
  }, [snapshots]);

  const first = points[0];

  if (mapsKeyConfigured === false) {
    return (
      <Card style={styles.unavailableCard}>
        <SectionHeader title="TOWER MAP" />
        <Text style={type.body}>
          Tower map unavailable: Google Maps API key is not configured in this build.
        </Text>
        {points.length > 0 ? (
          <View style={styles.coordsList}>
            {points.slice(0, 6).map((tower) => (
              <KeyValueRow
                key={towerKey(tower)}
                first={tower === points[0]}
                label={`CID ${tower.cid ?? '—'} · ${tower.source}`}
                value={`${tower.latitude.toFixed(4)}, ${tower.longitude.toFixed(4)}`}
                mono
              />
            ))}
          </View>
        ) : null}
      </Card>
    );
  }

  if (!first || mapsKeyConfigured === null) {
    return (
      <Card style={styles.unavailableCard}>
        <SectionHeader title="TOWER MAP" />
        <Text style={type.body}>
          {mapsKeyConfigured === null
            ? 'Checking map configuration…'
            : 'No resolved tower coordinates yet. Start a scan with OpenCellID or WiGLE configured to plot serving towers.'}
        </Text>
      </Card>
    );
  }

  return (
    <View style={styles.mapFrame}>
      <MapView
        style={styles.map}
        initialRegion={{
          latitude: first.latitude,
          longitude: first.longitude,
          latitudeDelta: 0.04,
          longitudeDelta: 0.04,
        }}
      >
        {points.map((tower) => (
          <Marker
            key={towerKey(tower)}
            coordinate={{ latitude: tower.latitude, longitude: tower.longitude }}
            title={`Tower ${tower.cid ?? 'Unknown'}`}
            description={`Source: ${tower.source}`}
          />
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  mapFrame: {
    height: 220,
    borderRadius: radius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  map: {
    flex: 1,
  },
  unavailableCard: {
    gap: space.sm,
  },
  coordsList: {
    marginTop: 4,
  },
});
