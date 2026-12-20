import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { ScanSnapshot } from '@/types';

interface TowerMapProps {
  snapshots: ScanSnapshot[];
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

  const points = snapshots
    .map((item) => item.tower)
    .filter((tower): tower is NonNullable<typeof tower> => Boolean(tower));

  if (mapsKeyConfigured === false) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Map tiles disabled (MAPS_API_KEY not configured)</Text>
        <Text style={styles.emptyText}>
          Add MAPS_API_KEY as a GitHub Actions secret and rebuild to enable Google Maps tiles.
        </Text>
        {points.length > 0 ? (
          <View style={styles.coordList}>
            {points.slice(-5).map((tower, index) => (
              <Text key={`${tower.cid}-${index}`} style={styles.coordText}>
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

  const first = points[0];
  return (
    <View style={styles.wrapper}>
      <MapView
        style={styles.map}
        initialRegion={{
          latitude: first.latitude,
          longitude: first.longitude,
          latitudeDelta: 0.2,
          longitudeDelta: 0.2,
        }}
      >
        {points.map((tower, index) => (
          <Marker
            key={`${tower.cid}-${index}`}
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
