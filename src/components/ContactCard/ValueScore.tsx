import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../../theme/colors';
import { ScoreFactor } from '../../types';

interface ValueScoreProps {
  /** Live score after aging. */
  score: number;
  breakdown: ScoreFactor[];
  /** Score before aging; when it differs from `score`, an aging line is shown. */
  baseScore?: number;
  agingWeeks?: number;
  compact?: boolean;
}

export function ValueScore({ score, breakdown, baseScore, agingWeeks = 0, compact = false }: ValueScoreProps) {
  const agingLoss = baseScore !== undefined ? Math.max(0, Number((baseScore - score).toFixed(1))) : 0;
  const agingPercent = Math.round((1 - Math.pow(0.9, agingWeeks)) * 100);

  return (
    <View style={[styles.wrap, compact && styles.compact]}>
      <View style={styles.header}>
        <Text style={styles.label}>Connection Value</Text>
        <Text style={styles.score}>{score.toFixed(1)} / 10</Text>
      </View>
      {!compact && (
        <View style={styles.breakdown}>
          {breakdown.map((factor) => {
            const percentage = `${Math.min(100, (factor.value / factor.max) * 100)}%` as `${number}%`;
            return (
              <View key={factor.label} style={styles.row}>
                <View style={styles.rowText}>
                  <Text style={styles.factor}>{factor.label}</Text>
                  <Text style={styles.detail}>{factor.detail}</Text>
                </View>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: percentage }]} />
                </View>
                <Text style={styles.points}>
                  {factor.value.toFixed(1)}/{factor.max.toFixed(1)}
                </Text>
              </View>
            );
          })}
          {baseScore !== undefined && (
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={[styles.factor, agingWeeks > 0 && styles.agingText]}>Relationship Aging</Text>
                <Text style={styles.detail}>
                  {agingWeeks > 0
                    ? `${agingWeeks} week${agingWeeks === 1 ? '' : 's'} without action · −${agingPercent}% (10% per week)`
                    : 'Acted on in the last week · no decay yet'}
                </Text>
              </View>
              <Text style={[styles.points, agingWeeks > 0 && styles.agingText]}>
                {agingLoss > 0 ? `−${agingLoss.toFixed(1)}` : '0.0'}
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  agingText: {
    color: colors.red
  },
  wrap: {
    gap: 18
  },
  compact: {
    gap: 8
  },
  header: {
    gap: 4
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase'
  },
  score: {
    color: colors.amber,
    fontSize: 30,
    fontWeight: '900'
  },
  breakdown: {
    gap: 16
  },
  row: {
    gap: 8
  },
  rowText: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12
  },
  factor: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700'
  },
  detail: {
    color: colors.textMuted,
    fontSize: 12,
    flexShrink: 1,
    textAlign: 'right'
  },
  track: {
    height: 8,
    borderRadius: 999,
    backgroundColor: colors.grayChip,
    overflow: 'hidden'
  },
  fill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.amber
  },
  points: {
    alignSelf: 'flex-end',
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700'
  }
});
