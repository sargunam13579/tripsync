import { TripMember } from '../types';

/**
 * Orders trip members strictly as:
 * 1) You (currentUserId)
 * 2) Current Admin (if not you)
 * 3) Next-in-line admins (future_admin, future_future_admin, ...) by joined_at ascending
 */
export function sortTripMembers(members: TripMember[], currentUserId?: string): TripMember[] {
  return [...members].sort((a, b) => {
    const aIsYou = currentUserId && a.id === currentUserId ? 0 : 1;
    const bIsYou = currentUserId && b.id === currentUserId ? 0 : 1;
    if (aIsYou !== bIsYou) return aIsYou - bIsYou;

    const aIsAdmin = a.role === 'admin' ? 0 : 1;
    const bIsAdmin = b.role === 'admin' ? 0 : 1;
    if (aIsAdmin !== bIsAdmin) return aIsAdmin - bIsAdmin;

    const aTime = a.joined_at ? Date.parse(a.joined_at) : NaN;
    const bTime = b.joined_at ? Date.parse(b.joined_at) : NaN;
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
      return aTime - bTime;
    }
    return 0; // preserve server ORDER BY joined_at ASC, rowid ASC
  });
}
