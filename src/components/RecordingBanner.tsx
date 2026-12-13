// The app-wide recording indicator. It reads the shared recorder store, so it
// appears on every screen except Capture (which shows the full recorder)
// while a quick capture is recording or being processed.

import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight } from 'lucide-react-native';

import { useGhostyStore } from '../store/useGhostyStore';
import { useQueueStore } from '../store/useQueueStore';
import { formatElapsed, useRecorderStore } from '../store/useRecorderStore';
import { colors } from '../theme/colors';

const stageLabels = {
  transcribing: 'Transcribing your memo…',
  analyzing: 'Building the contact card…',
  saving: 'Saving and drafting follow-ups…'
} as const;

export function RecordingBanner({
  visible,
  onOpenCapture,
  onOpenDraft,
  onOpenContact
}: {
  visible: boolean;
  onOpenCapture: () => void;
  onOpenDraft: (contactId: string) => void;
  onOpenContact: (contactId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const status = useRecorderStore((state) => state.status);
  const owner = useRecorderStore((state) => state.owner);
  const elapsed = useRecorderStore((state) => state.elapsed);
  const trackedItemId = useRecorderStore((state) => state.trackedItemId);
  const trackItem = useRecorderStore((state) => state.trackItem);
  const tracked = useQueueStore((state) => state.items.find((item) => item.id === trackedItemId));
  const forget = useQueueStore((state) => state.forget);
  const resultName = useGhostyStore(
    (state) => state.contacts.find((contact) => contact.id === tracked?.resultContactId)?.name
  );

  const recording = status === 'recording' && owner === 'quick';
  const paused = status === 'paused' && owner === 'quick';
  const stage = tracked?.stage;
  const processing = stage === 'transcribing' || stage === 'analyzing' || stage === 'saving';
  const waiting = stage === 'waiting';
  const ready = stage === 'done' && Boolean(tracked?.resultContactId);
  const failed = stage === 'needs_review' || stage === 'failed';

  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!recording) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [recording, pulse]);

  if (!visible || !(recording || paused || processing || waiting || ready || failed)) return null;

  const onPress = () => {
    if (ready && tracked?.resultContactId) {
      const contactId = tracked.resultContactId;
      const attached = tracked.attached;
      forget(tracked.id);
      trackItem(null);
      if (attached) onOpenContact(contactId);
      else onOpenDraft(contactId);
    } else {
      onOpenCapture();
    }
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 6 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={recording ? 'Recording in progress. Open capture.' : 'Open quick capture'}
        onPress={onPress}
        style={[styles.banner, recording && styles.recording, ready && styles.ready, failed && styles.failed]}
      >
        {recording && <Animated.View style={[styles.dot, { opacity: pulse }]} />}
        <Text style={styles.text} numberOfLines={1}>
          {recording
            ? `Recording ${formatElapsed(elapsed)} · tap to stop`
            : paused
              ? `Recording paused at ${formatElapsed(elapsed)} · tap to resume`
              : processing
                ? stageLabels[stage as keyof typeof stageLabels]
                : waiting
                  ? 'Memo saved on your phone · syncs when online'
                  : ready && tracked?.attached
                    ? `Added to ${resultName ?? 'an existing contact'}`
                    : ready
                      ? `Follow-up ready${resultName ? ` for ${resultName}` : ''}`
                    : 'Memo needs attention'}
        </Text>
        <ChevronRight size={16} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 50
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    maxWidth: '92%',
    shadowColor: colors.black,
    shadowOpacity: 0.4,
    shadowRadius: 12
  },
  recording: {
    backgroundColor: '#3A1018',
    borderColor: colors.red
  },
  ready: {
    backgroundColor: '#0E2A27',
    borderColor: colors.teal
  },
  failed: {
    borderColor: colors.red
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    backgroundColor: colors.red
  },
  text: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1
  }
});
