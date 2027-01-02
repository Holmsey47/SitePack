import { Icon } from '@/components/icon';
import { RevBadge } from '@/components/ui';
import { LATEST_BAR_HEIGHT, LATEST_ROW_HEIGHT } from '@/data/jobHome';
import { readLatestDrawingsOpen, writeLatestDrawingsOpen } from '@/data/latestDrawings';
import type { Drawing } from '@/data/types';
import { space, textStyle, theme } from '@/lib/theme';
import { Text } from '@/src/theme/text';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

export function LatestDrawings({
  drawings,
  onOpen,
}: {
  drawings: readonly Drawing[];
  onOpen: (drawing: Drawing) => void;
}) {
  const [open, setOpen] = useState(() => readLatestDrawingsOpen());

  function toggle() {
    const next = !open;
    setOpen(next);
    writeLatestDrawingsOpen(next);
  }

  return (
    <View style={{ gap: space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Latest drawings"
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        style={({ pressed }) => ({
          minHeight: LATEST_BAR_HEIGHT,
          height: LATEST_BAR_HEIGHT,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: theme.line,
          backgroundColor: theme.surface,
          paddingHorizontal: space.lg,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: pressed ? 0.85 : 1,
        })}>
        <Text style={textStyle.bodyStrong}>Latest drawings</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="expand_more" color={theme.muted} />
        </View>
      </Pressable>
      {open
        ? drawings.map((drawing) => (
            <Pressable
              key={drawing.id}
              accessibilityRole="button"
              accessibilityLabel={drawing.revision ? `${drawing.title}, Rev ${drawing.revision}` : drawing.title}
              onPress={() => onOpen(drawing)}
              style={({ pressed }) => ({
                minHeight: LATEST_ROW_HEIGHT,
                height: LATEST_ROW_HEIGHT,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: theme.line,
                backgroundColor: theme.surface,
                paddingHorizontal: space.lg,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                opacity: pressed ? 0.85 : 1,
              })}>
              <Text style={[textStyle.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {drawing.title}
              </Text>
              {drawing.revision ? <RevBadge revision={drawing.revision} current /> : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}
