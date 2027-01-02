/** Offline cold start must not wait on a token refresh. */
export function coldStartUsesStoredSession(online: boolean, storedUserId: string | null): boolean {
  return !online && Boolean(storedUserId);
}
