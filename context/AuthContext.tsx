import {
  ensureWebAuthUrlStripped,
  INVALID_AUTH_LINK,
  settleAuthLink,
  settleNativeDeepLink,
  takeWebAuthUrl,
  accountIdentityFromUser,
  type ConfirmAccounts,
  type SettleAuthLinkDeps,
} from '@/lib/authLink';
import { captureIncomingLink } from '@/lib/appLinks';
import { clearArchivedDocuments } from '@/data/siteDocuments';
import { bindJoinCodeCacheOwner, clearJoinCodeCache } from '@/lib/joinCodeCache';
import { joinCodeCachePort } from '@/lib/joinCodeCacheStorage';
import { clearOwnedQueues } from '@/lib/unsentQueue';
import { clearCachedPdfs } from '@/lib/pdfCacheFiles';
import { withTimeout } from '@/lib/requestTimeout';
import { clearShareCache } from '@/lib/shareCacheFiles';
import { adoptCacheOwner, cacheOwnerUserId, deleteAllDrawingCaches } from '@/lib/offline';
import { readNativePersonFile, writeNativePersonFile } from '@/lib/nativeDisk';
import { coldStartUsesStoredSession } from '@/lib/offlineSession';
import { deviceIsOnline } from '@/lib/variationQueue';
import { authStorage } from '@/lib/secureSession';
import { subscribeDeviceOnline } from '@/lib/deviceOnline';
import {
  loadPersonKeepingCurrent,
  personAfterRefresh,
  personOnAuthEvent,
} from '@/lib/personRefresh';
import { coldStartCache, userCheckOutcome, userIdFromStoredSession, type UserCheck } from '@/lib/sessionBoot';
import { authTokenStorageKey, performSignOut, removeStoredAuthSession, userIdAfterAuthEvent } from '@/lib/signOut';
import { repo, useFixtures } from '@/data/index';
import { getSupabase, hasSupabaseConfig } from '@/lib/supabase';
import type { JoinWithCodeInput, Person, Role } from '@/data/types';
import { AuthLinkConfirm } from '@/components/auth-link-confirm';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

type AuthState = {
  ready: boolean;
  person: Person | null;
  needsPassword: boolean;
  linkError: string | null;
  usingFixtures: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithUsername: (username: string, password: string) => Promise<void>;
  joinWithCode: (input: JoinWithCodeInput) => Promise<string>;
  redeemPasswordReset: (code: string, password: string) => Promise<void>;
  acknowledgePasswordReset: () => Promise<void>;
  signOut: () => Promise<void>;
  setPassword: (password: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

const PENDING_KEY = 'sitepack.pendingPassword';
const PERSON_KEY = 'sitepack.auth.person';

async function bindCache(userId: string | null, companyId = '') {
  try {
    if (userId) {
      await bindJoinCodeCacheOwner(cacheOwnerUserId(), userId, joinCodeCachePort());
      await adoptCacheOwner(userId, companyId);
    } else {
      clearArchivedDocuments();
      writeRemembered(null);
      await deleteAllDrawingCaches();
      await clearJoinCodeCache(joinCodeCachePort());
      await clearCachedPdfs();
      await clearShareCache();
    }
  } catch {
    // A failed wipe must not keep the previous owner's drawings readable.
  }
}

function authTokenKey(): string | null {
  return authTokenStorageKey();
}

/** The session blob in auth storage. getSession() drops it when an offline refresh fails. */
async function readStoredSessionUser(): Promise<{ userId: string; email: string | null } | null> {
  const key = authTokenKey();
  if (!key) return null;
  try {
    const raw = await authStorage().getItem(key);
    const userId = userIdFromStoredSession(raw);
    if (!userId) return null;
    const parsed = JSON.parse(raw as string) as { user?: { email?: unknown } };
    const email = parsed.user?.email;
    return { userId, email: typeof email === 'string' ? email : null };
  } catch {
    return null;
  }
}

function isRole(value: unknown): value is Role {
  return value === 'operative' || value === 'cm' || value === 'owner';
}

function samePerson(current: Person | null, next: Person | null): boolean {
  if (current === next) return true;
  if (!current || !next) return false;
  return (
    current.id === next.id &&
    current.auth_user_id === next.auth_user_id &&
    current.company_id === next.company_id &&
    current.role === next.role &&
    current.trade === next.trade &&
    current.display_name === next.display_name &&
    current.email === next.email &&
    current.phone === next.phone &&
    (current.username ?? null) === (next.username ?? null) &&
    (current.password_reset_at ?? null) === (next.password_reset_at ?? null)
  );
}

function rememberedStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage;
    if (
      !storage ||
      typeof storage.getItem !== 'function' ||
      typeof storage.setItem !== 'function' ||
      typeof storage.removeItem !== 'function'
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function readRemembered(userId: string): Person | null {
  try {
    const raw =
      Platform.OS === 'web' ? rememberedStorage()?.getItem(PERSON_KEY) : readNativePersonFile();
    if (!raw) return null;
    const person = JSON.parse(raw) as Person;
    if (person?.auth_user_id !== userId || !isRole(person.role) || typeof person.id !== 'string') return null;
    return person;
  } catch {
    return null;
  }
}

function writeRemembered(person: Person | null) {
  try {
    if (Platform.OS !== 'web') {
      writeNativePersonFile(person?.auth_user_id ? JSON.stringify(person) : null);
      return;
    }
    const storage = rememberedStorage();
    if (!storage) return;
    if (!person?.auth_user_id) storage.removeItem(PERSON_KEY);
    else storage.setItem(PERSON_KEY, JSON.stringify(person));
  } catch {
    // The in-memory person still signs this launch in.
  }
}

function personForOffline(userId: string, email: string | null): Person {
  return (
    readRemembered(userId) ?? {
      id: userId,
      auth_user_id: userId,
      company_id: '',
      role: 'operative',
      trade: null,
      display_name: null,
      email,
      phone: null,
      created_at: '',
    }
  );
}

async function classifyOnlineUser(): Promise<UserCheck> {
  try {
    const { data, error } = await withTimeout(getSupabase().auth.getUser());
    return userCheckOutcome(
      error ? { name: error.name, status: error.status, code: error.code } : null,
      Boolean(data.user?.id)
    );
  } catch {
    return 'offline';
  }
}

async function personForStoredUser(
  userId: string,
  email: string | null,
  online: UserCheck
): Promise<Person | null> {
  if (online === 'rejected') return null;
  if (online === 'offline') return personForOffline(userId, email);
  try {
    const me = await withTimeout(repo.me());
    if (me?.auth_user_id) {
      writeRemembered(me);
      return me;
    }
  } catch {
    // The session is valid. The profile call did not reach the server.
  }
  return personForOffline(userId, email);
}

/** Wipe only when storage has no session, or the server rejected the one it has. */
async function restoreStoredSession(): Promise<{ userId: string | null; person: Person | null; rejected: boolean }> {
  const storedFirst = await readStoredSessionUser();
  const deviceOnline = await deviceIsOnline().catch(() => false);
  if (coldStartUsesStoredSession(deviceOnline, storedFirst?.userId ?? null) && storedFirst) {
    const person = personForOffline(storedFirst.userId, storedFirst.email);
    return { userId: storedFirst.userId, person, rejected: false };
  }
  const supabase = getSupabase();
  let data: { session: { user?: { id?: string; email?: string | null } | null } | null };
  try {
    data = (await withTimeout(supabase.auth.getSession())).data;
  } catch {
    if (storedFirst) {
      const person = personForOffline(storedFirst.userId, storedFirst.email);
      return { userId: storedFirst.userId, person, rejected: false };
    }
    return { userId: null, person: null, rejected: false };
  }
  const fromClient = data.session?.user?.id
    ? { userId: data.session.user.id, email: data.session.user.email ?? null }
    : null;
  const stored = fromClient ?? storedFirst ?? (await readStoredSessionUser());
  if (!stored) return { userId: null, person: null, rejected: false };
  const online = await classifyOnlineUser();
  const decision = coldStartCache(stored.userId, online);
  if (decision.wipe || !decision.userId) return { userId: null, person: null, rejected: online === 'rejected' };
  const person = await personForStoredUser(decision.userId, stored.email, online);
  if (!person) return { userId: null, person: null, rejected: true };
  return { userId: decision.userId, person, rejected: false };
}

function readPending(): boolean {
  try {
    return rememberedStorage()?.getItem(PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

function writePending(value: boolean) {
  try {
    const storage = rememberedStorage();
    if (!storage) return;
    if (value) storage.setItem(PENDING_KEY, '1');
    else storage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  ensureWebAuthUrlStripped();
  const [ready, setReady] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [confirmAccounts, setConfirmAccounts] = useState<ConfirmAccounts | null>(null);
  const confirmResolve = useRef<((accepted: boolean) => void) | null>(null);
  const sessionEpoch = useRef(0);
  const personRef = useRef<Person | null>(null);
  personRef.current = person;

  useLayoutEffect(() => {
    ensureWebAuthUrlStripped();
  });

  useEffect(() => {
    let cancelled = false;
    const seen = new Set<string>();

    function confirm(accounts: ConfirmAccounts) {
      return new Promise<boolean>((resolve) => {
        if (cancelled) {
          resolve(false);
          return;
        }
        confirmResolve.current = resolve;
        setConfirmAccounts(accounts);
      });
    }

    function linkDeps(url: string): SettleAuthLinkDeps {
      const supabase = getSupabase();
      return {
        url,
        now: Math.floor(Date.now() / 1000),
        getExisting: async () => {
          try {
            const { data, error } = await supabase.auth.getSession();
            if (error) return { state: 'unknown' };
            const identity = accountIdentityFromUser(data.session?.user);
            if (!identity) return { state: 'none' };
            return { state: 'signed-in', identity };
          } catch {
            return { state: 'unknown' };
          }
        },
        verifyToken: async (accessToken) => {
          try {
            const { data, error } = await supabase.auth.getUser(accessToken);
            if (error || !data.user) return null;
            return accountIdentityFromUser(data.user);
          } catch {
            return null;
          }
        },
        setSession: async (tokens) => {
          const { data, error } = await supabase.auth.setSession({
            access_token: tokens.accessToken,
            refresh_token: tokens.refreshToken,
          });
          return {
            error: error ? error.message : null,
            accessToken: error ? null : data.session?.access_token ?? null,
          };
        },
        signOut: async () => {
          await bindCache(null);
          await removeStoredAuthSession();
          try {
            await supabase.auth.signOut({ scope: 'local' });
          } catch {
            // The stored key is removed with the rest of the session.
          }
          await removeStoredAuthSession();
        },
        confirm,
      };
    }

    async function accept(url: string | null, native: boolean) {
      if (!url || seen.has(url) || useFixtures || !hasSupabaseConfig) return;
      seen.add(url);
      const supabase = getSupabase();
      const outcome = native
        ? await settleNativeDeepLink({
            ...linkDeps(url),
            exchangeCode: async (code) => {
              const { data, error } = await supabase.auth.exchangeCodeForSession(code);
              return {
                error: error ? error.message : null,
                accessToken: error ? null : data.session?.access_token ?? null,
              };
            },
          })
        : await settleAuthLink(linkDeps(url));
      if (cancelled) return;
      if (outcome.status === 'applied') {
        writePending(true);
        setLinkError(null);
        setNeedsPassword(true);
        const loaded = await loadPersonKeepingCurrent(() => repo.me());
        if (loaded.kind === 'person' && loaded.person?.auth_user_id) {
          writeRemembered(loaded.person);
          await bindCache(loaded.person.auth_user_id);
        }
        if (!cancelled) {
          setPerson((current) => {
            const next = personAfterRefresh(current, loaded);
            return samePerson(current, next) ? current : next;
          });
        }
      } else if (outcome.status === 'rejected') {
        if (outcome.signedOut) {
          writePending(false);
          setNeedsPassword(false);
          setPerson(null);
        }
        setLinkError(outcome.message);
      }
      if (!cancelled) setConfirmAccounts(null);
    }

    async function boot() {
      const captured = takeWebAuthUrl();
      let linkUrl = captured;
      if (Platform.OS !== 'web') {
        const initialUrl = await Linking.getInitialURL();
        if (initialUrl) linkUrl = initialUrl;
      }
      try {
        await accept(linkUrl, Platform.OS !== 'web');
        if (!useFixtures && hasSupabaseConfig) {
          const supabase = getSupabase();
          supabase.auth.onAuthStateChange(async (event, session) => {
            const epoch = sessionEpoch.current;
            const still = () => !cancelled && sessionEpoch.current === epoch;
            const stored = event === 'SIGNED_OUT' || session?.user?.id ? null : await readStoredSessionUser();
            if (!still()) return;
            const userId = userIdAfterAuthEvent(event, session?.user?.id ?? null, stored?.userId ?? null);
            const live = userId ? { userId, email: session?.user?.email ?? stored?.email ?? null } : null;
            if (!live) {
              const storedNow = await readStoredSessionUser();
              const online: UserCheck = storedNow ? await classifyOnlineUser() : 'rejected';
              if (!still()) return;
              const restored =
                storedNow && online === 'offline'
                  ? await personForStoredUser(storedNow.userId, storedNow.email, 'offline')
                  : null;
              if (!still()) return;
              const next = personOnAuthEvent({
                event,
                sessionUserId: session?.user?.id ?? null,
                storedUserId: storedNow?.userId ?? null,
                online,
                current: personRef.current,
                restored,
              });
              if (!storedNow || !next || next.auth_user_id !== storedNow.userId) {
                await bindCache(null);
                if (still()) setPerson(null);
                return;
              }
              if (cacheOwnerUserId() !== next.auth_user_id) {
                await bindCache(storedNow.userId);
              }
              if (!still()) return;
              setPerson((current) => (current && current.auth_user_id === storedNow.userId ? current : next));
              return;
            }
            const online = session?.user?.id ? await classifyOnlineUser() : 'offline';
            if (!still()) return;
            const decision = coldStartCache(live.userId, online);
            if (decision.wipe || !decision.userId) {
              await bindCache(null);
              if (online === 'rejected') {
                try {
                  await supabase.auth.signOut({ scope: 'local' });
                } catch {
                  // The stored session is already gone.
                }
                await removeStoredAuthSession();
              }
              if (still()) setPerson(null);
              return;
            }
            const person = await personForStoredUser(decision.userId, live.email, online);
            if (decision.userId) await bindCache(decision.userId, person?.company_id ?? '');
            if (!still()) return;
            if (!person) {
              await bindCache(null);
              if (still()) setPerson(null);
              return;
            }
            if (still()) setPerson(person);
          });
        }
        if (!useFixtures && hasSupabaseConfig) {
          const started = await restoreStoredSession();
          if (!cancelled) {
            if (started.userId) await bindCache(started.userId, started.person?.company_id ?? '');
            else await bindCache(null);
            if (started.person) writeRemembered(started.person);
            if (started.rejected) {
              try {
                await getSupabase().auth.signOut({ scope: 'local' });
              } catch {
                // The stored session is already gone.
              }
            }
            if (!cancelled) {
              setPerson(started.person);
              setNeedsPassword(Boolean(started.person) && readPending());
            }
          }
        } else {
          const me = await repo.restoreSession();
          if (!cancelled) {
            await bindCache(me?.auth_user_id ?? null);
            if (!cancelled) {
              if (me) writeRemembered(me);
              setPerson(me);
              setNeedsPassword(Boolean(me) && readPending());
            }
          }
        }
      } catch {
        if (!cancelled) setLinkError(INVALID_AUTH_LINK);
      } finally {
        if (!cancelled) {
          setConfirmAccounts(null);
          setReady(true);
        }
      }
    }

    void boot();
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (Platform.OS === 'web') return;
      const next = captureIncomingLink(url);
      try {
        router.replace(next as never);
      } catch {
        // Navigation is not mounted yet. +native-intent already returned this path.
      }
      void accept(url, true);
    });
    return () => {
      cancelled = true;
      confirmResolve.current?.(false);
      confirmResolve.current = null;
      sub.remove();
    };
  }, []);

  function chooseConfirm(accepted: boolean) {
    const resolve = confirmResolve.current;
    confirmResolve.current = null;
    resolve?.(accepted);
  }

  const refreshPerson = useCallback(async () => {
    const epoch = sessionEpoch.current;
    const startedId = personRef.current?.auth_user_id ?? null;
    const loaded = await loadPersonKeepingCurrent(() => repo.me());
    if (sessionEpoch.current !== epoch) return;
    if (loaded.kind === 'person' && !loaded.person) {
      if (startedId && personRef.current?.auth_user_id === startedId) {
        await clearOwnedQueues(startedId);
        if (sessionEpoch.current !== epoch) return;
        await bindCache(null);
        if (sessionEpoch.current !== epoch) return;
        setPerson(null);
      }
      return;
    }
    if (loaded.kind === 'person' && loaded.person?.auth_user_id) {
      writeRemembered(loaded.person);
      await bindCache(loaded.person.auth_user_id);
    }
    if (sessionEpoch.current !== epoch) return;
    setPerson((current) => {
      if (sessionEpoch.current !== epoch) return current;
      const next = personAfterRefresh(current, loaded);
      return samePerson(current, next) ? current : next;
    });
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refreshPerson();
    });
    return () => sub.remove();
  }, [refreshPerson]);

  useEffect(() => {
    if (!person?.auth_user_id) return;
    return subscribeDeviceOnline({
      onOnline: () => {
        void refreshPerson();
      },
      onOffline: () => undefined,
    });
  }, [person?.auth_user_id, refreshPerson]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      person,
      needsPassword,
      linkError,
      usingFixtures: useFixtures,
      signIn: async (email, password) => {
        setLinkError(null);
        const result = await repo.signIn(email, password);
        writeRemembered(result.person);
        await bindCache(result.person.auth_user_id);
        setPerson(result.person);
        setNeedsPassword(result.needsPassword || readPending());
      },
      signInWithUsername: async (username, password) => {
        setLinkError(null);
        const result = await repo.signInWithUsername(username, password);
        writeRemembered(result.person);
        await bindCache(result.person.auth_user_id);
        setPerson(result.person);
        setNeedsPassword(false);
      },
      joinWithCode: async (input) => {
        setLinkError(null);
        const result = await repo.joinWithCode(input);
        writeRemembered(result.person);
        await bindCache(result.person.auth_user_id);
        setPerson(result.person);
        setNeedsPassword(false);
        return result.siteId;
      },
      redeemPasswordReset: async (code, password) => {
        await repo.redeemPasswordReset(code, password);
      },
      acknowledgePasswordReset: async () => {
        await repo.acknowledgePasswordReset();
        const loaded = await loadPersonKeepingCurrent(() => repo.me());
        if (loaded.kind === 'person' && loaded.person?.auth_user_id) {
          writeRemembered(loaded.person);
          await bindCache(loaded.person.auth_user_id);
        }
        setPerson((current) => {
          const next = personAfterRefresh(current, loaded);
          return samePerson(current, next) ? current : next;
        });
      },
      signOut: async () => {
        const ownerId = person?.auth_user_id ?? null;
        sessionEpoch.current += 1;
        const href = await performSignOut({
          signOutLocal: () => repo.signOut(),
          clearStoredSession: () => removeStoredAuthSession(),
          clearAppCache: async () => {
            await clearOwnedQueues(ownerId);
            await bindCache(null);
          },
        });
        writePending(false);
        setLinkError(null);
        setNeedsPassword(false);
        setPerson(null);
        router.replace(href);
      },
      setPassword: async (password) => {
        await repo.setPassword(password);
        writePending(false);
        setNeedsPassword(false);
        const loaded = await loadPersonKeepingCurrent(() => repo.me());
        if (loaded.kind === 'person' && loaded.person?.auth_user_id) {
          writeRemembered(loaded.person);
          await bindCache(loaded.person.auth_user_id);
        }
        setPerson((current) => {
          const next = personAfterRefresh(current, loaded);
          return samePerson(current, next) ? current : next;
        });
      },
      refresh: refreshPerson,
    }),
    [ready, person, needsPassword, linkError, refreshPerson]
  );

  return (
    <AuthContext.Provider value={value}>
      {confirmAccounts ? (
        <AuthLinkConfirm
          currentAccount={confirmAccounts.currentAccount}
          linkAccount={confirmAccounts.linkAccount}
          onStay={() => chooseConfirm(false)}
          onUseLink={() => chooseConfirm(true)}
        />
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
