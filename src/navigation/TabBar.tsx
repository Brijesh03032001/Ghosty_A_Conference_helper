// Ghosty's floating tab bar. The Capture tab shows a live red dot while the
// shared recorder is recording, so the recording state is visible from every tab.

import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, MessageCircle, Mic, User, WandSparkles } from 'lucide-react-native';

import { useRecorderStore } from '../store/useRecorderStore';
import { colors } from '../theme/colors';
import { TabParamList } from './types';

const tabMeta: Record<keyof TabParamList, { label: string; icon: typeof User }> = {
  Capture: { label: 'Capture', icon: Mic },
  Events: { label: 'Events', icon: CalendarDays },
  FollowUp: { label: 'Follow Up', icon: MessageCircle },
  Wand: { label: 'Wand', icon: WandSparkles },
  Profile: { label: 'Profile', icon: User }
};

export function TabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const recording = useRecorderStore((store) => store.status === 'recording');

  return (
    <View pointerEvents="box-none" style={[styles.navWrap, { bottom: Math.max(insets.bottom, 12) + 4 }]}>
      <View style={styles.nav}>
        {state.routes.map((route, index) => {
          const meta = tabMeta[route.name as keyof TabParamList];
          const active = state.index === index;
          const Icon = meta.icon;
          const showDot = route.name === 'Capture' && recording;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={showDot ? `${meta.label}, recording` : meta.label}
              testID={`tab-${route.name}`}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!active && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              style={styles.navItem}
            >
              <View>
                <Icon size={22} color={showDot ? colors.red : active ? colors.amber : colors.textMuted} strokeWidth={2.2} />
                {showDot && <View style={styles.recordingDot} />}
              </View>
              <Text style={[styles.navLabel, active && styles.navLabelActive]}>{meta.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  navWrap: {
    position: 'absolute',
    left: 18,
    right: 18
  },
  nav: {
    minHeight: 72,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    shadowColor: colors.black,
    shadowOpacity: 0.32,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 }
  },
  navItem: {
    minWidth: 56,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  navLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '800'
  },
  navLabelActive: {
    color: colors.amber
  },
  recordingDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 9,
    height: 9,
    borderRadius: 999,
    backgroundColor: colors.red,
    borderWidth: 1.5,
    borderColor: colors.surface
  }
});
