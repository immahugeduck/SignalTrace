import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type IconName =
  | 'cellular'
  | 'wifi'
  | 'bluetooth'
  | 'network'
  | 'device'
  | 'brief'
  | 'lock'
  | 'radar'
  | 'shield'
  | 'refresh'
  | 'alert';

interface IconProps {
  name: IconName;
  color: string;
  size?: number;
}

/**
 * Dependency-free geometric icons drawn with plain RN Views for crisp rendering
 * on Android without adding vector/SVG packages.
 */
export function Icon({ name, color, size = 20 }: IconProps): React.JSX.Element {
  const s = size;

  switch (name) {
    case 'cellular': {
      const barW = Math.max(2.5, Math.round(s * 0.14));
      return (
        <View style={[styles.box, { width: s, height: s, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2, paddingBottom: 2 }]}>
          <View style={{ width: barW, height: s * 0.25, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: barW, height: s * 0.44, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: barW, height: s * 0.64, borderRadius: 1, backgroundColor: color }} />
          <View style={{ width: barW, height: s * 0.84, borderRadius: 1, backgroundColor: color }} />
        </View>
      );
    }

    case 'wifi': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 }]}>
          <View
            style={{
              position: 'absolute',
              top: s * 0.14,
              width: s * 0.9,
              height: s * 0.9,
              borderRadius: s * 0.45,
              borderWidth: 2,
              borderColor: 'transparent',
              borderTopColor: color,
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: s * 0.36,
              width: s * 0.56,
              height: s * 0.56,
              borderRadius: s * 0.28,
              borderWidth: 2,
              borderColor: 'transparent',
              borderTopColor: color,
            }}
          />
          <View style={{ width: Math.max(3, s * 0.18), height: Math.max(3, s * 0.18), borderRadius: s * 0.1, backgroundColor: color }} />
        </View>
      );
    }

    case 'bluetooth': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.48,
              height: s * 0.48,
              borderWidth: 1.8,
              borderColor: color,
              transform: [{ rotate: '45deg' }],
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={{ width: s * 0.2, height: s * 0.2, backgroundColor: color }} />
          </View>
        </View>
      );
    }

    case 'network': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.84,
              height: s * 0.84,
              borderRadius: s * 0.42,
              borderWidth: 1.8,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={{ position: 'absolute', width: s * 0.8, height: 1.4, backgroundColor: color }} />
            <View
              style={{
                width: s * 0.42,
                height: s * 0.8,
                borderRadius: s * 0.22,
                borderWidth: 1.4,
                borderColor: color,
              }}
            />
          </View>
        </View>
      );
    }

    case 'device': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.58,
              height: s * 0.86,
              borderRadius: 3.5,
              borderWidth: 1.8,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 2.5,
            }}
          >
            <View style={{ width: s * 0.22, height: 1.5, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: color }} />
          </View>
        </View>
      );
    }

    case 'brief': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.72,
              height: s * 0.84,
              borderRadius: 3,
              borderWidth: 1.7,
              borderColor: color,
              paddingHorizontal: 3,
              justifyContent: 'center',
              gap: 2.5,
            }}
          >
            <View style={{ width: '100%', height: 1.6, backgroundColor: color, borderRadius: 1 }} />
            <View style={{ width: '80%', height: 1.6, backgroundColor: color, borderRadius: 1 }} />
            <View style={{ width: '60%', height: 1.6, backgroundColor: color, borderRadius: 1 }} />
          </View>
        </View>
      );
    }

    case 'lock': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.42,
              height: s * 0.34,
              borderTopLeftRadius: s * 0.21,
              borderTopRightRadius: s * 0.21,
              borderWidth: 1.8,
              borderBottomWidth: 0,
              borderColor: color,
              marginBottom: -1,
            }}
          />
          <View
            style={{
              width: s * 0.66,
              height: s * 0.46,
              borderRadius: 3,
              borderWidth: 1.8,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={{ width: 2.5, height: 4, borderRadius: 1, backgroundColor: color }} />
          </View>
        </View>
      );
    }

    case 'radar': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.86,
              height: s * 0.86,
              borderRadius: s * 0.43,
              borderWidth: 1.6,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: s * 0.46,
                height: s * 0.46,
                borderRadius: s * 0.23,
                borderWidth: 1.4,
                borderColor: color,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: color }} />
            </View>
          </View>
        </View>
      );
    }

    case 'shield': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.68,
              height: s * 0.78,
              borderTopLeftRadius: 3,
              borderTopRightRadius: 3,
              borderBottomLeftRadius: s * 0.34,
              borderBottomRightRadius: s * 0.34,
              borderWidth: 1.8,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: color }} />
          </View>
        </View>
      );
    }

    case 'refresh': {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ color, fontSize: Math.round(s * 0.85), fontWeight: '700', lineHeight: s }}>
            ↻
          </Text>
        </View>
      );
    }

    case 'alert':
    default: {
      return (
        <View style={[styles.box, { width: s, height: s, alignItems: 'center', justifyContent: 'center' }]}>
          <View
            style={{
              width: s * 0.8,
              height: s * 0.8,
              borderRadius: s * 0.4,
              borderWidth: 1.8,
              borderColor: color,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1.5,
            }}
          >
            <View style={{ width: 2, height: s * 0.28, borderRadius: 1, backgroundColor: color }} />
            <View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
          </View>
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
});
