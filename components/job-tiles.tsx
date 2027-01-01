import { Icon } from '@/components/icon';
import {
  JOB_TILE_MIN_HEIGHT,
  jobTileColumns,
  jobTileSpansRow,
  type JobTile,
} from '@/data/jobHome';
import { SITE_BAR_BADGE_FONT, SITE_BAR_BADGE_SIZE } from '@/data/siteListSeen';
import { JOB_HOME_MAX_WIDTH } from '@/data/jobHome';
import { space, textStyle, theme } from '@/lib/theme';
import { Text } from '@/src/theme/text';
import { Pressable, View, useWindowDimensions } from 'react-native';

export function JobTiles({
  tiles,
  counts,
  details,
  onOpen,
}: {
  tiles: readonly JobTile[];
  counts: Partial<Record<string, number>>;
  details?: Partial<Record<string, string>>;
  onOpen: (tile: JobTile) => void;
}) {
  const { width } = useWindowDimensions();
  const columns = jobTileColumns(width);
  const gap = space.md;
  const inner = Math.min(width, JOB_HOME_MAX_WIDTH) - space.lg * 2;
  const tileWidth = Math.max(48, (inner - gap * (columns - 1)) / columns);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {tiles.map((tile, index) => {
        const count = counts[tile.id] ?? 0;
        const showBadge = count > 0;
        const detail = details?.[tile.id];
        const span = jobTileSpansRow(index, tiles.length, columns);
        return (
          <Pressable
            key={tile.id}
            accessibilityRole="button"
            accessibilityLabel={showBadge ? `${tile.label}, ${count} new` : tile.label}
            onPress={() => onOpen(tile)}
            style={{
              width: span ? inner : tileWidth,
              minHeight: JOB_TILE_MIN_HEIGHT,
              minWidth: 48,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.line,
              backgroundColor: theme.surface,
              padding: space.lg,
              justifyContent: 'space-between',
              gap: space.sm,
            }}>
            <View>
              <Icon name={tile.icon} size={32} color={theme.text} />
              {showBadge ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -6,
                    left: 22,
                    minWidth: SITE_BAR_BADGE_SIZE,
                    height: SITE_BAR_BADGE_SIZE,
                    borderRadius: SITE_BAR_BADGE_SIZE / 2,
                    paddingHorizontal: 4,
                    backgroundColor: theme.danger,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Text
                    style={{
                      color: theme.bg,
                      fontSize: SITE_BAR_BADGE_FONT,
                      lineHeight: SITE_BAR_BADGE_FONT,
                      fontWeight: '800',
                    }}>
                    {count > 99 ? '99+' : String(count)}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={{ gap: space.xs }}>
              <Text style={textStyle.bodyStrong}>{tile.label}</Text>
              {detail ? <Text style={textStyle.meta}>{detail}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
