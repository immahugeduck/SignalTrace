import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { deviceInfoModule } from '@/native/SignalTraceNative';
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

  if (mapsKeyConfigured === false) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Map tiles disabled (MAPS_API_KEY not configured)</Text>
        <Text style={styles.emptyText}>
          Add MAPS_API_KEY as a GitHub Actions secret and rebuild to enable Google Maps tiles.
        </Text>
        {points.length > 0 ? (
          <View style={styles.coordList}>
            {points.slice(-5).map((tower) => (
              <Text key={towerKey(tower)} style={styles.coordText}>
                CID {tower.cid ?? 'Unknown'} ({tower.source}): {tower.latitude.toFixed(5)},{' '}
                {tower.longitude.toFixed(5)}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  if (points.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>
          Tower map will appear when OpenCellID or WiGLE resolves coordinates.
        </Text>
      </View>
    );
  }

  if (mapsKeyConfigured === null) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>Checking map configuration…</Text>
      </View>
    );
  }

  const latestTower = points[points.length - 1];
  return (
    <View style={styles.wrapper}>
      <MapView
        style={styles.map}
        initialRegion={{
          latitude: latestTower.latitude,
          longitude: latestTower.longitude,
          latitudeDelta: 0.12,
          longitudeDelta: 0.12,
        }}
      >
        {points.map((tower) => (
          <Marker
            key={towerKey(tower)}
            coordinate={{ latitude: tower.latitude, longitude: tower.longitude }}
            title={`CID ${tower.cid ?? 'Unknown'}`}
            description={`${tower.source} | confidence ${Math.round(tower.confidence * 100)}%`}
          />
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    height: 220,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1f2937',
  },
  map: {
    flex: 1,
  },
  empty: {
    backgroundColor: '#111827',
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  emptyTitle: {
    color: '#fbbf24',
    fontWeight: '700',
    fontSize: 13,
  },
  emptyText: {
    color: '#d1d5db',
    fontSize: 13,
  },
  coordList: {
    marginTop: 6,
    gap: 4,
  },
  coordText: {
    color: '#93c5fd',
    fontSize: 12,
  },
});
