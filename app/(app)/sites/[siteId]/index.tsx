import { JobTiles } from '@/components/job-tiles';
import { LatestDrawings } from '@/components/latest-drawings';
import { PeoplePill, SitesBackButton } from '@/components/site-header';
import { Button, EmptyState, Muted, OverflowMenu, Screen } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { recentCurrentDrawings } from '@/data/drawingSearch';
import { JOB_HOME_MAX_WIDTH, visibleJobTiles, type JobTile } from '@/data/jobHome';
import { repo } from '@/data/index';
import { canManageSite } from '@/data/repo';
import { badgeReadIsCurrent } from '@/data/siteListSeen';
import type { Drawing, HomeSite } from '@/data/types';
import { ARCHIVE_SITE_CONFIRM, RESTORE_SITE_CONFIRM } from '@/data/walk';
import { useRefetchOnReconnect } from '@/hooks/useRefetchOnReconnect';
import { refreshDrawingSeen } from '@/lib/drawingSeenSync';
import { cacheSiteCounts, readCachedSiteCounts, readCachedSites, readPackMeta } from '@/lib/offline';
import { withTimeout } from '@/lib/requestTimeout';
import { friendlyNetworkMessage } from '@/lib/offlineCopy';
import { loadSiteDrawings, readOfflineSiteDrawings } from '@/lib/siteDrawings';
import { markSiteListSeen, pendingSiteListSaves, siteBarCounts } from '@/lib/siteListSeenSync';
import { space, textStyle, theme } from '@/lib/theme';
import { Text } from '@/src/theme/text';
import { type Href, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';

export default function JobHomeScreen() {
  const { siteId } = useLocalSearchParams<{ siteId: string }>();
  const { person, refresh } = useAuth();
  const router = useRouter();
  const navigation = useNavigation();
  const manage = person ? canManageSite(person.role) : false;
  const [site, setSite] = useState<HomeSite | null>(null);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState<Partial<Record<string, number>>>({});
  const [confirmArchive, setConfirmArchive] = useState(false);
  const countToken = useRef(0);
  const selfId = person?.id ?? null;

  useLayoutEffect(() => {
    const items: { label: string; danger?: boolean; onPress: () => void }[] = [];
    if (manage && siteId) {
      items.push({
        label: 'Upload',
        onPress: () => router.push(`/sites/${siteId}/upload`),
      });
    }
    if (person?.role === 'owner' && site) {
      items.push({
        label: site.archived_at ? 'Restore site' : 'Archive site',
        danger: !site.archived_at,
        onPress: () => setConfirmArchive(true),
      });
    }
    navigation.setOptions({
      title: '',
      headerTitle: () => null,
      headerBackVisible: false,
      headerTitleContainerStyle: { width: 0, maxWidth: 0 },
      headerLeft: () => <SitesBackButton />,
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {items.length > 0 ? <OverflowMenu label="Site menu" items={items} /> : null}
          {siteId ? <PeoplePill siteId={siteId} /> : null}
        </View>
      ),
    });
  }, [manage, navigation, person?.role, router, site, siteId]);

  const load = useCallback(async () => {
    if (!siteId) return;
    try {
      const nextSite = await withTimeout(repo.getSite(siteId));
      setSite(nextSite);
    } catch {
      const cached = readCachedSites().find((row) => row.id === siteId) ?? null;
      const meta = readPackMeta(siteId);
      if (!cached && !meta) {
        setError('Could not load the pack.');
        return;
      }
      setSite(
        cached ?? {
          id: siteId,
          company_id: '',
          name: 'Site',
          address_line: null,
          main_contractor: null,
          what_it_is: null,
          archived_at: null,
          created_at: meta?.downloadedAt ?? '',
          updated_at: meta?.downloadedAt ?? '',
        },
      );
    }
    const listed = await loadSiteDrawings(siteId);
    setDrawings(listed.drawings.length > 0 ? listed.drawings : readOfflineSiteDrawings(siteId));
    setLoaded(true);
    setError('');
  }, [siteId]);

  const refreshCounts = useCallback(async () => {
    if (!siteId) return;
    const token = ++countToken.current;
    await Promise.all(pendingSiteListSaves(siteId));
    if (!badgeReadIsCurrent(token, countToken.current)) return;
    const bar = await siteBarCounts(siteId, selfId);
    const manageNow = person ? canManageSite(person.role) : false;
    const seen = await refreshDrawingSeen(manageNow, person?.auth_user_id).catch(() => null);
    const newDrawings = seen ? seen.unseen.filter((row) => row.site_id === siteId).length : 0;
    let documents = 0;
    try {
      const unsigned = await repo.listUnsignedSiteDocuments();
      documents = unsigned.filter((row) => row.siteId === siteId).length;
    } catch {
      documents = 0;
    }
    if (!badgeReadIsCurrent(token, countToken.current)) return;
    if (!bar && !seen) {
      const cached = readCachedSiteCounts(siteId);
      if (cached) setCounts(cached);
      return;
    }
    const nextCounts = {
      drawings: newDrawings,
      snags: bar?.snags ?? 0,
      variations: bar?.variations ?? 0,
      requests: bar?.requests ?? 0,
      documents,
    };
    cacheSiteCounts(siteId, nextCounts);
    setCounts(nextCounts);
  }, [person, selfId, siteId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      load().catch(() => setError('Could not load the pack.'));
      void refreshCounts();
    }, [load, refresh, refreshCounts]),
  );
  useRefetchOnReconnect(load);

  const tiles = visibleJobTiles(person?.role);
  const currentCount = drawings.filter((drawing) => drawing.is_current).length;
  const latest = recentCurrentDrawings(drawings);

  function openTile(tile: JobTile) {
    if (!siteId) return;
    if (tile.countSource === 'snags' || tile.countSource === 'variations' || tile.countSource === 'requests') {
      setCounts((current) => ({ ...current, [tile.id]: 0 }));
      const token = ++countToken.current;
      void markSiteListSeen(siteId, tile.countSource).then(async () => {
        if (!badgeReadIsCurrent(token, countToken.current)) return;
        await refreshCounts();
      });
    }
    router.push(tile.route(siteId) as Href);
  }

  if (!site && !loaded && !error) {
    return (
      <Screen>
        <Muted>Loading pack…</Muted>
      </Screen>
    );
  }

  if (!site) {
    return (
      <Screen>
        <EmptyState title={error ? 'Could not load the pack.' : 'This site is not assigned to you.'} />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ width: '100%', maxWidth: JOB_HOME_MAX_WIDTH, alignSelf: 'center', gap: space.md }}>
        <Text style={textStyle.display} numberOfLines={2}>
          {site.name}
        </Text>
        {latest.length > 0 ? (
          <LatestDrawings
            drawings={latest}
            onOpen={(drawing) => router.push(`/sites/${siteId}/drawing/${drawing.id}`)}
          />
        ) : null}
        <JobTiles
          tiles={tiles}
          counts={counts}
          details={{
            drawings: `${currentCount} sheet${currentCount === 1 ? '' : 's'}`,
          }}
          onOpen={openTile}
        />
        {error ? <Text style={{ color: theme.danger }}>{friendlyNetworkMessage(error)}</Text> : null}
        {person?.role === 'owner' && confirmArchive ? (
          <View style={{ gap: space.md }}>
            <Text style={textStyle.body}>
              {site.archived_at ? RESTORE_SITE_CONFIRM : ARCHIVE_SITE_CONFIRM}
            </Text>
            <Button
              label={site.archived_at ? 'Restore site' : 'Archive site'}
              variant={site.archived_at ? 'secondary' : 'danger'}
              minHeight={48}
              onPress={() => {
                void repo
                  .archiveSite(site.id, !site.archived_at)
                  .then(() => {
                    setConfirmArchive(false);
                    return load();
                  })
                  .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not update the site'));
              }}
            />
            <Button label="Cancel" variant="ghost" minHeight={48} onPress={() => setConfirmArchive(false)} />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
