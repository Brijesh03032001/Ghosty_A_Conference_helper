// Captures saved on the phone that haven't finished syncing yet, with what is
// happening to each and what the user can do about it.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CloudOff, FileText, IdCard, Mic, QrCode, RefreshCw } from 'lucide-react-native';

import { useIsOnline } from '../../offline/useNetworkStore';
import { QueueItem, QueueStage, useQueueStore } from '../../store/useQueueStore';
import { colors } from '../../theme/colors';

const stageLabels: Record<QueueStage, string> = {
  waiting: 'Waiting to sync',
  transcribing: 'Transcribing…',
  analyzing: 'Building the contact card…',
  saving: 'Saving…',
  needs_review: 'Needs you',
  failed: 'Didn’t sync',
  done: 'Synced'
};

export function SyncQueueList({
  excludeId,
  onEditAsText
}: {
  excludeId?: string | null;
  onEditAsText: (item: QueueItem) => void;
}) {
  const online = useIsOnline();
  const items = useQueueStore((state) => state.items).filter(
    (item) => item.stage !== 'done' && item.id !== excludeId
  );
  const retry = useQueueStore((state) => state.retry);
  const discard = useQueueStore((state) => state.discard);

  if (!items.length) return null;
  const allNeedUser = items.every((item) => item.stage === 'needs_review' || item.stage === 'failed');

  return (
    <View style={styles.wrap} testID="sync-queue">
      <View style={styles.header}>
        <Text style={styles.title}>Saved on this phone ({items.length})</Text>
        {!online && (
          <View style={styles.offline}>
            <CloudOff size={14} color={colors.amber} />
            <Text style={styles.offlineText}>Offline</Text>
          </View>
        )}
      </View>
      <Text style={styles.subtitle}>
        {online
          ? allNeedUser
            ? 'These need you before Ghosty can sync them.'
            : 'Ghosty is syncing these to your account.'
          : 'You’re offline. These are safe on your phone and sync when you reconnect.'}
      </Text>
      {items.map((item) => {
        const Icon = item.source === 'voice' ? Mic : item.source === 'qr' ? QrCode : item.source === 'card' ? IdCard : FileText;
        const needsUser = item.stage === 'needs_review' || item.stage === 'failed';
        return (
          <View key={item.id} style={styles.row}>
            <Icon size={18} color={needsUser ? colors.red : colors.amber} />
            <View style={styles.body}>
              <Text style={styles.rowTitle}>
                {item.prefill?.name || (item.source === 'voice' ? 'Voice memo' : 'Note')} ·{' '}
                {new Date(item.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </Text>
              <Text style={[styles.stage, needsUser && styles.stageAlert]}>
                {stageLabels[item.stage]}
                {item.stage === 'waiting' && item.attempts > 0 ? ` · retry ${item.attempts}` : ''}
              </Text>
              {item.error && needsUser ? <Text style={styles.error}>{item.error}</Text> : null}
              <View style={styles.actions}>
                {(needsUser || item.stage === 'waiting') && (
                  <Pressable
                    style={styles.action}
                    onPress={() => retry(item.id)}
                    accessibilityRole="button"
                    testID={item.recovered ? 'process-recovered' : undefined}
                  >
                    <RefreshCw size={13} color={colors.text} />
                    <Text style={styles.actionText}>{item.recovered ? 'Process' : 'Retry now'}</Text>
                  </Pressable>
                )}
                {needsUser && (
                  <Pressable style={styles.action} onPress={() => onEditAsText(item)} accessibilityRole="button">
                    <Text style={styles.actionText}>Edit as text</Text>
                  </Pressable>
                )}
                {/* Once saving has started the contact may already exist, so it can't be discarded here. */}
                {item.stage !== 'saving' && (
                  <Pressable
                    style={styles.action}
                    onPress={() => discard(item.id)}
                    accessibilityRole="button"
                    testID={item.recovered ? 'discard-recovered' : undefined}
                  >
                    <Text style={[styles.actionText, styles.discard]}>Discard</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 9,
    paddingVertical: 4
  },
  offlineText: {
    color: colors.amber,
    fontSize: 11,
    fontWeight: '900'
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10
  },
  body: {
    flex: 1,
    gap: 4
  },
  rowTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800'
  },
  stage: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700'
  },
  stageAlert: {
    color: colors.red
  },
  error: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.grayChip,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  actionText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800'
  },
  discard: {
    color: colors.red
  }
});
