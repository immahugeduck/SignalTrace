import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Card, Pill, SectionHeader } from '@/components/ui/Primitives';
import { deviceInfoModule } from '@/native/SignalTraceNative';
import { ApiKeyName, keySource, useApiKeyStore } from '@/services/apiKeys';
import { colors, primitives, space, type } from '@/theme';

interface KeyFieldProps {
  name: ApiKeyName;
  label: string;
  helper: string;
  placeholder: string;
}

function KeyField({ name, label, helper, placeholder }: KeyFieldProps): React.JSX.Element {
  const saved = useApiKeyStore((s) => s.saved);
  const saveKey = useApiKeyStore((s) => s.saveKey);
  const clearKey = useApiKeyStore((s) => s.clearKey);
  const [draft, setDraft] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const source = keySource(name, saved);
  const badge =
    source === 'device'
      ? { label: 'Saved locally', tone: 'good' as const }
      : source === 'build'
        ? { label: 'Build key', tone: 'accent' as const }
        : { label: 'Not set', tone: 'neutral' as const };

  async function onSave(): Promise<void> {
    if (!draft.trim()) {
      setMessage('Enter a key before saving.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await saveKey(name, draft);
      setDraft('');
      setVisible(false);
      setMessage('Saved on this phone.');
    } catch (err) {
      setMessage(err instanceof Error ? `Could not save: ${err.message}` : 'Could not save the key.');
    } finally {
      setBusy(false);
    }
  }

  async function onClear(): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await clearKey(name);
      setDraft('');
      setMessage('Cleared from this phone.');
    } catch (err) {
      setMessage(err instanceof Error ? `Could not clear: ${err.message}` : 'Could not clear the key.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.field}>
      <View style={primitives.rowBetween}>
        <Text style={type.rowTitle}>{label}</Text>
        <Pill label={badge.label} tone={badge.tone} dot={source !== 'none'} />
      </View>
      <Text style={type.rowMeta}>{helper}</Text>
      <View style={styles.inputRow}>
        <TextInput
          style={[primitives.input, styles.input]}
          value={draft}
          onChangeText={setDraft}
          placeholder={source === 'device' ? 'Saved · type to replace' : placeholder}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          textContentType="none"
          accessibilityLabel={`${label} input`}
        />
        <Pressable
          style={styles.toggle}
          onPress={() => setVisible((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={visible ? `Hide ${label}` : `Show ${label}`}
          hitSlop={6}
        >
          <Text style={styles.toggleText}>{visible ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      <View style={styles.actions}>
        <Button
          label="Save"
          onPress={() => void onSave()}
          loading={busy}
          disabled={!draft.trim()}
          style={styles.actionBtn}
          accessibilityLabel={`Save ${label}`}
        />
        <Button
          label="Clear"
          variant="secondary"
          onPress={() => void onClear()}
          disabled={busy || source !== 'device'}
          style={styles.actionBtn}
          accessibilityLabel={`Clear ${label}`}
        />
      </View>
      {message ? <Text style={type.rowMeta}>{message}</Text> : null}
    </View>
  );
}

/** On-device API key settings (Device tab). Keys stay on this phone and never enter exports. */
export function ApiKeysCard(): React.JSX.Element {
  const load = useApiKeyStore((s) => s.load);
  const [mapsConfigured, setMapsConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    void load();
    let mounted = true;
    if (!deviceInfoModule) {
      setMapsConfigured(false);
      return;
    }
    deviceInfoModule
      .isMapsApiKeyConfigured()
      .then((ok) => {
        if (mounted) setMapsConfigured(ok);
      })
      .catch(() => {
        if (mounted) setMapsConfigured(false);
      });
    return () => {
      mounted = false;
    };
  }, [load]);

  return (
    <Card style={styles.card}>
      <SectionHeader title="API KEYS" />
      <Text style={type.body}>
        Keys saved here stay on this phone only. They are never uploaded and never included in
        SignalTrace exports. A saved key is used before any key built into the app.
      </Text>

      <KeyField
        name="opencellid"
        label="OpenCellID API Key"
        helper="Your OpenCellID API key from opencellid.org (Account → API keys). Used for tower location lookups."
        placeholder="Paste OpenCellID API key"
      />

      <View style={primitives.divider} />

      <KeyField
        name="wigle"
        label="WiGLE API Token"
        helper="From wigle.net → Account → API Token. Paste either the “Encoded for use” token, or your API Name and API Token as APIName:APIToken. Used as a fallback tower lookup."
        placeholder="Paste WiGLE encoded token or APIName:APIToken"
      />

      <View style={primitives.divider} />

      <View style={styles.field}>
        <View style={primitives.rowBetween}>
          <Text style={type.rowTitle}>Google Maps (tower map)</Text>
          <Pill
            label={mapsConfigured === null ? 'Checking' : mapsConfigured ? 'In build' : 'Not in build'}
            tone={mapsConfigured ? 'good' : 'neutral'}
          />
        </View>
        <Text style={type.rowMeta}>
          The tower map uses the Android Google Maps SDK, which reads MAPS_API_KEY from the app
          manifest when the APK is built. Android cannot swap that key at runtime, so there is no
          on-device field for it. Public builds ship without it and the tower map shows resolved
          coordinates as a list instead. To enable the map, build locally with
          -PMAPS_API_KEY=your_key.
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  field: { gap: space.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1 },
  toggle: {
    minWidth: 56,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.inset,
  },
  toggleText: { color: colors.accentText, fontWeight: '700', fontSize: 13 },
  actions: { flexDirection: 'row', gap: 8 },
  actionBtn: { flex: 1 },
});
