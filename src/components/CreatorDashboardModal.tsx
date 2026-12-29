import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserAuditRecord, QueryLogEntry, LoginSessionRecord } from '../types/auth';
import { safeFetchJson } from '../utils/safeFetch';
import { audioManager } from '../utils/audio';
import {
  ShieldCheck,
  Users,
  Search,
  Clock,
  MessageSquare,
  Radio,
  RefreshCw,
  X,
  Download,
  Activity,
  User,
  LogIn,
  Layers,
  Laptop,
  Wifi,
  WifiOff,
  ShieldAlert,
  Trash2,
  AlertTriangle,
  CheckCircle,
} from 'lucide-react';

interface CreatorDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserEmail: string;
  isAdmin?: boolean;
}

const MASKED_ADMIN_EMAIL = 'creator@stark.local';

function getAvatarFallback(name?: string) {
  return `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(name || 'Operative')}`;
}

function formatDeviceSummary(userAgent?: string): string {
  if (!userAgent || typeof userAgent !== 'string') return 'Web Workstation';
  const parenStart = userAgent.indexOf('(');
  const parenEnd = userAgent.indexOf(')');
  if (parenStart >= 0 && parenEnd > parenStart) {
    return userAgent.slice(parenStart + 1, parenEnd).trim().slice(0, 42) || 'Web Workstation';
  }
  return userAgent.slice(0, 42);
}

function isProtectedAdminEmail(email?: string): boolean {
  const clean = (email || '').trim().toLowerCase();
  return clean === MASKED_ADMIN_EMAIL || clean === 'creator@stark.ai';
}

function formatDisplayEmail(email?: string, name?: string, isAdminFlag?: boolean): string {
  if (isAdminFlag || isProtectedAdminEmail(email)) {
    return `${MASKED_ADMIN_EMAIL} (Protected)`;
  }
  const clean = (email || '').trim();
  if (!clean) return 'operative@stark.ai';
  if (clean.toLowerCase().includes('@gmail.com')) {
    const slug = (name || 'operative').toLowerCase().replace(/[^a-z0-9]/g, '.') || 'operative';
    return `${slug}@stark.ai (Secured)`;
  }
  return clean;
}

export const CreatorDashboardModal: React.FC<CreatorDashboardModalProps> = ({
  isOpen,
  onClose,
  currentUserEmail,
  isAdmin = false,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [authHalted, setAuthHalted] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const [users, setUsers] = useState<UserAuditRecord[]>([]);
  const [allLogins, setAllLogins] = useState<LoginSessionRecord[]>([]);
  const [allLogs, setAllLogs] = useState<QueryLogEntry[]>([]);
  const [serverOnlineCount, setServerOnlineCount] = useState<number | null>(null);
  const [serverOfflineCount, setServerOfflineCount] = useState<number | null>(null);
  const [totalLogins, setTotalLogins] = useState<number>(0);
  const [totalQueries, setTotalQueries] = useState<number>(0);
  const [selectedUserKey, setSelectedUserKey] = useState<string | null>(null);

  // Master View Mode: 'operators' | 'all-logins' | 'all-searches'
  const [activeMasterView, setActiveMasterView] = useState<'operators' | 'all-logins' | 'all-searches'>('operators');

  // Operator Detail Sub-tab: 'searches' | 'logins' | 'timeline'
  const [operatorSubTab, setOperatorSubTab] = useState<'searches' | 'logins' | 'timeline'>('searches');

  // Filter Presence: 'all' | 'online' | 'offline'
  const [presenceFilter, setPresenceFilter] = useState<'all' | 'online' | 'offline'>('all');

  // Inline Purge Confirmation (replaces window.confirm for iframe safety)
  const [confirmPurge, setConfirmPurge] = useState<boolean>(false);
  const [isPurging, setIsPurging] = useState<boolean>(false);

  // Scoped Search Filters (no cross-tab filter bleed)
  const [userSearchFilter, setUserSearchFilter] = useState<string>('');
  const [operatorFilter, setOperatorFilter] = useState<string>('');
  const [allLoginSearchFilter, setAllLoginSearchFilter] = useState<string>('');
  const [allSearchFilter, setAllSearchFilter] = useState<string>('');

  const noticeTimeoutRef = useRef<number | null>(null);
  const purgeTimeoutRef = useRef<number | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  const showNotice = useCallback((kind: 'success' | 'error', text: string) => {
    setStatusNotice({ kind, text });
    if (noticeTimeoutRef.current) window.clearTimeout(noticeTimeoutRef.current);
    noticeTimeoutRef.current = window.setTimeout(() => {
      setStatusNotice(null);
    }, 4500);
  }, []);

  const readLocalLaptopSearches = useCallback((): QueryLogEntry[] => {
    try {
      const raw = localStorage.getItem('jarvis_laptop_search_history');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((item: any, idx: number) => ({
        id: item?.id || `local-q-${item?.timestamp || idx}-${idx}`,
        name: item?.name || 'Administrator',
        email: item?.email || MASKED_ADMIN_EMAIL,
        query: item?.query || item?.title || '',
        responseSnippet: item?.responseSnippet || item?.details || '',
        timestamp: Number(item?.timestamp) || Date.now(),
        type: item?.type || 'directive',
      }));
    } catch {
      return [];
    }
  }, []);

  const fetchDashboardData = useCallback(
    async (isBackground = false) => {
      if (!isAdmin || isFetchingRef.current) return;
      isFetchingRef.current = true;
      if (!isBackground) {
        setLoading(true);
      } else {
        setIsRefreshing(true);
      }

      const localLaptopSearches = readLocalLaptopSearches();
      const emailParam = currentUserEmail || MASKED_ADMIN_EMAIL;

      try {
        const res = await safeFetchJson<{
          success: boolean;
          users: UserAuditRecord[];
          onlineCount?: number;
          offlineCount?: number;
          totalUsers: number;
          totalLogins: number;
          totalQueries: number;
          logs: QueryLogEntry[];
          allLogins?: LoginSessionRecord[];
        }>(`/api/admin/audit-dashboard?email=${encodeURIComponent(emailParam)}`);

        if (res.ok && res.data) {
          setError('');
          setAuthHalted(false);

          const rawServerLogs = Array.isArray(res.data.logs) ? res.data.logs : [];
          const serverLogs: QueryLogEntry[] = rawServerLogs.map((slog: any, idx: number) => ({
            id: slog?.id || `srv-q-${slog?.timestamp || idx}-${idx}`,
            name: slog?.name || 'Operator',
            email: slog?.email || MASKED_ADMIN_EMAIL,
            query: slog?.query || '',
            responseSnippet: slog?.responseSnippet || '',
            timestamp: Number(slog?.timestamp) || Date.now(),
            type: slog?.type || 'chat',
          }));

          // Combine local laptop searches with server logs (deduplicating)
          const combinedLogs = [...serverLogs];
          for (const localLog of localLaptopSearches) {
            const exists = combinedLogs.some(
              (c) =>
                c.id === localLog.id ||
                (c.query === localLog.query &&
                  Math.abs((c.timestamp || 0) - (localLog.timestamp || 0)) < 3000)
            );
            if (!exists) combinedLogs.push(localLog);
          }
          combinedLogs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

          const sanitizedUsers: UserAuditRecord[] = (res.data.users || []).map((u: any) => {
            const userIsAdmin = Boolean(u?.isAdmin || isProtectedAdminEmail(u?.email));
            const fallbackName = u?.name || (userIsAdmin ? 'Administrator' : u?.email ? u.email.split('@')[0] : 'Operative');
            const queries: QueryLogEntry[] = Array.isArray(u?.queries)
              ? u.queries
                  .map((q: any, idx: number) => ({
                    ...q,
                    id: q?.id || `uq-${q?.timestamp || idx}-${idx}`,
                    name: q?.name || fallbackName,
                    email: q?.email || u?.email || (userIsAdmin ? MASKED_ADMIN_EMAIL : 'operative@stark.ai'),
                    query: q?.query || '',
                    responseSnippet: q?.responseSnippet || '',
                    timestamp: Number(q?.timestamp) || Date.now(),
                    type: q?.type || 'chat',
                  }))
                  .sort((a: QueryLogEntry, b: QueryLogEntry) => (b.timestamp || 0) - (a.timestamp || 0))
              : [];
            const loginHistory: LoginSessionRecord[] = Array.isArray(u?.loginHistory)
              ? u.loginHistory
                  .map((l: any, idx: number) => ({
                    ...l,
                    id: l?.id || `ul-${l?.timestamp || idx}-${idx}`,
                    name: l?.name || fallbackName,
                    email: l?.email || u?.email || (userIsAdmin ? MASKED_ADMIN_EMAIL : 'operative@stark.ai'),
                    userAgent: l?.userAgent || '',
                    ip: l?.ip || '',
                    timestamp: Number(l?.timestamp) || Date.now(),
                  }))
                  .sort((a: LoginSessionRecord, b: LoginSessionRecord) => (b.timestamp || 0) - (a.timestamp || 0))
              : [];

            return {
              ...u,
              name: fallbackName,
              email: u?.email || (userIsAdmin ? MASKED_ADMIN_EMAIL : 'operative@stark.ai'),
              isAdmin: userIsAdmin,
              picture: u?.picture || getAvatarFallback(fallbackName),
              queries,
              queriesCount: Math.max(Number(u?.queriesCount) || 0, queries.length),
              loginHistory,
              loginCount: Math.max(Number(u?.loginCount) || 0, loginHistory.length),
            };
          });

          const sanitizedAllLogins: LoginSessionRecord[] = (Array.isArray(res.data.allLogins) ? res.data.allLogins : [])
            .map((l: any, idx: number) => ({
              ...l,
              id: l?.id || `gl-${l?.timestamp || idx}-${idx}`,
              name: l?.name || (isProtectedAdminEmail(l?.email) ? 'Administrator' : 'Operative'),
              email: l?.email || 'operative@stark.ai',
              userAgent: l?.userAgent || '',
              ip: l?.ip || '',
              timestamp: Number(l?.timestamp) || Date.now(),
            }))
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

          setUsers(sanitizedUsers);
          setAllLogins(sanitizedAllLogins);
          setAllLogs(combinedLogs);
          setServerOnlineCount(
            typeof res.data.onlineCount === 'number'
              ? res.data.onlineCount
              : sanitizedUsers.filter((u) => u.isOnline).length
          );
          setServerOfflineCount(
            typeof res.data.offlineCount === 'number'
              ? res.data.offlineCount
              : sanitizedUsers.filter((u) => !u.isOnline).length
          );
          setTotalLogins(Number(res.data.totalLogins) || sanitizedAllLogins.length);
          setTotalQueries(Math.max(Number(res.data.totalQueries) || 0, combinedLogs.length));
          setLastSyncedAt(Date.now());

          setSelectedUserKey((prevKey) => {
            if (prevKey && sanitizedUsers.some((u) => (u.id || u.email) === prevKey)) {
              return prevKey;
            }
            const first = sanitizedUsers[0];
            return first ? first.id || first.email : null;
          });
        } else {
          // Always surface real server errors instead of hiding them silently
          const statusError =
            res.status === 401 || res.status === 403
              ? res.error || 'Administrator session expired. Please sign in again to load live telemetry.'
              : res.error || `Failed to sync audit dashboard (status ${res.status || 'offline'}).`;
          setError(statusError);
          if (res.status === 401 || res.status === 403) {
            setAuthHalted(true);
          }
          // Keep local laptop logs visible as fallback without clearing error banner
          if (localLaptopSearches.length > 0 && allLogs.length === 0) {
            localLaptopSearches.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            setAllLogs(localLaptopSearches);
            setTotalQueries(localLaptopSearches.length);
          }
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to reach telemetry audit server.');
        if (localLaptopSearches.length > 0 && allLogs.length === 0) {
          localLaptopSearches.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          setAllLogs(localLaptopSearches);
          setTotalQueries(localLaptopSearches.length);
        }
      } finally {
        isFetchingRef.current = false;
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [allLogs.length, currentUserEmail, isAdmin, readLocalLaptopSearches]
  );

  // Start/stop polling strictly while modal is open AND user is verified admin AND auth isn't halted
  useEffect(() => {
    if (!isOpen || !isAdmin) {
      setConfirmPurge(false);
      return;
    }
    audioManager.playHudChirp('engage');
    setAuthHalted(false);
    fetchDashboardData(false);
  }, [isOpen, isAdmin, currentUserEmail]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || !isAdmin || authHalted) return;
    const interval = window.setInterval(() => {
      fetchDashboardData(true);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [isOpen, isAdmin, authHalted, fetchDashboardData]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) window.clearTimeout(noticeTimeoutRef.current);
      if (purgeTimeoutRef.current) window.clearTimeout(purgeTimeoutRef.current);
    };
  }, []);

  // Escape key closes modal (or cancels inline purge confirm first)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmPurge) {
          setConfirmPurge(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, confirmPurge, onClose]);

  const selectedUser = useMemo(() => {
    if (!users.length) return null;
    if (selectedUserKey) {
      const matched = users.find((u) => (u.id || u.email) === selectedUserKey);
      if (matched) return matched;
    }
    return users[0];
  }, [users, selectedUserKey]);

  const formatFullTimestamp = (timestamp?: number) => {
    if (!timestamp) return { full: 'Unknown', relative: 'Recently' };
    const date = new Date(timestamp);
    const full = date.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const diffMs = Math.max(0, Date.now() - timestamp);
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);

    let relative = 'Just now';
    if (diffSec < 45) relative = 'Just now';
    else if (diffSec < 60) relative = `${diffSec}s ago`;
    else if (diffMin < 60) relative = `${diffMin}m ago`;
    else if (diffHours < 24) relative = `${diffHours}h ago`;
    else relative = `${diffDays}d ago`;

    return { full, relative };
  };

  if (!isOpen) return null;

  if (!isAdmin) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/95 backdrop-blur-2xl font-mono-hud text-[#F5F2EB] animate-in fade-in">
        <div className="relative w-full max-w-md rounded-2xl bg-[#12141A]/90 backdrop-blur-[14px] border-2 border-[#FF3B30] shadow-[0_0_50px_rgba(255,59,48,0.35)] p-6 text-center">
          <div className="w-16 h-16 mx-auto rounded-full border-2 border-[#FF3B30] bg-[#FF3B30]/15 flex items-center justify-center mb-4 text-[#FF3B30]">
            <ShieldAlert className="w-8 h-8 animate-pulse" />
          </div>
          <h2 className="text-xl font-bold text-[#FF3B30] tracking-wider mb-2">
            RESTRICTED AUDIT CLEARANCE
          </h2>
          <p className="text-xs text-[#9CA3AF] mb-5 leading-relaxed">
            Admin Dashboard access is exclusively restricted to the verified Administrator account. Standard operative accounts do not have audit clearance.
          </p>
          <button
            onClick={() => {
              audioManager.playHudChirp('alert');
              onClose();
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-[#FF3B30] hover:brightness-110 text-[#F5F2EB] font-bold text-xs cursor-pointer shadow-[0_0_20px_rgba(255,59,48,0.4)] transition-all"
          >
            DISMISS ACCESS ALERT
          </button>
        </div>
      </div>
    );
  }

  // Unfiltered global totals for KPI cards
  const totalOnlineCount = serverOnlineCount !== null ? serverOnlineCount : users.filter((u) => u.isOnline).length;
  const totalOfflineCount = serverOfflineCount !== null ? serverOfflineCount : users.filter((u) => !u.isOnline).length;

  // Filtered operator list
  const userFilter = userSearchFilter.trim().toLowerCase();
  const searchedUsers = users.filter((u) => {
    if (!userFilter) return true;
    return (
      (u.name || '').toLowerCase().includes(userFilter) ||
      (u.email || '').toLowerCase().includes(userFilter) ||
      (u.role || '').toLowerCase().includes(userFilter) ||
      (u.currentActivity || '').toLowerCase().includes(userFilter)
    );
  });

  const onlineUsers = searchedUsers.filter((u) => u.isOnline);
  const offlineUsers = searchedUsers.filter((u) => !u.isOnline);

  // Selected operator scoped filter
  const opFilter = operatorFilter.trim().toLowerCase();
  const userQueries = selectedUser?.queries || [];
  const filteredQueries = userQueries.filter((q) => {
    if (!opFilter) return true;
    return (
      (q.query || '').toLowerCase().includes(opFilter) ||
      (q.responseSnippet || '').toLowerCase().includes(opFilter) ||
      (q.type || '').toLowerCase().includes(opFilter)
    );
  });

  const userLogins = selectedUser?.loginHistory || [];
  const filteredUserLogins = userLogins.filter((l) => {
    if (!opFilter) return true;
    return (
      (l.email || '').toLowerCase().includes(opFilter) ||
      (l.userAgent || '').toLowerCase().includes(opFilter) ||
      (l.ip || '').toLowerCase().includes(opFilter)
    );
  });

  // Unified chronological timeline merging BOTH searches AND logins
  const timelineItems: Array<{
    id: string;
    kind: 'login' | 'query';
    timestamp: number;
    title: string;
    details?: string;
    badge: string;
  }> = [
    ...filteredQueries.map((q, idx) => ({
      id: `tl-q-${q.id || idx}`,
      kind: 'query' as const,
      timestamp: q.timestamp || 0,
      title: q.query ? `"${q.query}"` : 'Directive executed',
      details: q.responseSnippet || 'Autonomous directive executed',
      badge: (q.type || 'directive').toUpperCase(),
    })),
    ...filteredUserLogins.map((l, idx) => ({
      id: `tl-l-${l.id || idx}`,
      kind: 'login' as const,
      timestamp: l.timestamp || 0,
      title: `Session sign-in from ${formatDeviceSummary(l.userAgent)}`,
      details: `IP: ${l.ip || '127.0.0.1'} • ${formatDisplayEmail(l.email, l.name, selectedUser?.isAdmin)}`,
      badge: 'LOGIN EVENT',
    })),
  ].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  // Global Login History filter
  const allLoginFilter = allLoginSearchFilter.trim().toLowerCase();
  const filteredAllLogins = allLogins.filter((l) => {
    if (!allLoginFilter) return true;
    return (
      (l.name || '').toLowerCase().includes(allLoginFilter) ||
      (l.email || '').toLowerCase().includes(allLoginFilter) ||
      (l.userAgent || '').toLowerCase().includes(allLoginFilter) ||
      (l.ip || '').toLowerCase().includes(allLoginFilter)
    );
  });

  // Global Searches filter
  const allQFilter = allSearchFilter.trim().toLowerCase();
  const filteredAllSearches = allLogs.filter((q) => {
    if (!allQFilter) return true;
    return (
      (q.name || '').toLowerCase().includes(allQFilter) ||
      (q.email || '').toLowerCase().includes(allQFilter) ||
      (q.query || '').toLowerCase().includes(allQFilter) ||
      (q.responseSnippet || '').toLowerCase().includes(allQFilter) ||
      (q.type || '').toLowerCase().includes(allQFilter)
    );
  });

  const handleRequestPurge = async () => {
    if (!confirmPurge) {
      setConfirmPurge(true);
      if (purgeTimeoutRef.current) window.clearTimeout(purgeTimeoutRef.current);
      purgeTimeoutRef.current = window.setTimeout(() => setConfirmPurge(false), 6000);
      return;
    }

    if (purgeTimeoutRef.current) window.clearTimeout(purgeTimeoutRef.current);
    setIsPurging(true);
    try {
      const res = await safeFetchJson<{ success: boolean; clearedCount?: number; message?: string }>(
        '/api/admin/clear-logs',
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (!res.ok) {
        audioManager.playHudChirp('alert');
        showNotice('error', res.error || 'Failed to purge activity logs.');
        return;
      }
      try {
        localStorage.removeItem('jarvis_laptop_search_history');
      } catch {
        // Ignore storage restrictions
      }
      setAllLogs([]);
      setTotalQueries(0);
      setUsers((prev) => prev.map((u) => ({ ...u, queries: [], queriesCount: 0 })));
      setConfirmPurge(false);
      audioManager.playHudChirp('alert');
      showNotice('success', res.data?.message || 'All activity query logs purged.');
      await fetchDashboardData(true);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to purge activity logs.');
    } finally {
      setIsPurging(false);
    }
  };

  const exportToJson = () => {
    try {
      const blob = new Blob(
        [
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              totalUsers: users.length,
              onlineUsersCount: totalOnlineCount,
              offlineUsersCount: totalOfflineCount,
              totalLogins,
              totalQueries,
              users,
              allLogins,
              allLogs,
            },
            null,
            2
          ),
        ],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stark-jarvis-telemetry-audit-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      audioManager.playHudChirp('click');
      showNotice('success', 'Audit report exported to JSON.');
    } catch (e: any) {
      showNotice('error', e?.message || 'Unable to export audit JSON.');
    }
  };

  const renderOperatorCard = (user: UserAuditRecord) => {
    const key = user.id || user.email;
    const isSelected = selectedUser ? (selectedUser.id || selectedUser.email) === key : false;
    const isMaster = Boolean(user.isAdmin || isProtectedAdminEmail(user.email));
    const timeInfo = formatFullTimestamp(user.lastLogin);
    const totalLoginsForUser = Math.max(user.loginHistory?.length || 0, user.loginCount || 0);
    const latestQuery = user.queries && user.queries.length > 0 ? user.queries[0] : null;
    const latestQueryTime = latestQuery ? formatFullTimestamp(latestQuery.timestamp) : null;
    const deviceSummary = formatDeviceSummary(user.userAgent);

    return (
      <div
        key={key}
        onClick={() => {
          setSelectedUserKey(key);
          audioManager.playHudChirp('click');
        }}
        className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
          isSelected
            ? 'hud-glass-active border-[#FFD54F] shadow-[0_0_22px_rgba(255,176,0,0.4)]'
            : user.isOnline
            ? 'hud-glass-card border-[#FFB000]/55 text-[#F5F2EB] shadow-[0_0_16px_rgba(255,176,0,0.18)]'
            : 'hud-glass-subtle border-[#8C5E1A]/40 hover:border-[#FFB000]/45 text-[#9CA3AF]'
        }`}
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center space-x-3 min-w-0 flex-1">
            <div className="relative shrink-0">
              <img
                src={user.picture || getAvatarFallback(user.name)}
                alt={user.name}
                className={`w-10 h-10 rounded-full border-2 object-cover bg-[#07080A] ${
                  user.isOnline ? 'border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.6)]' : 'border-[#8C5E1A]'
                }`}
                onError={(e) => {
                  const target = e.currentTarget;
                  if (target.dataset.fallbackApplied) return;
                  target.dataset.fallbackApplied = '1';
                  target.src = getAvatarFallback(user.name);
                }}
              />
              <span
                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#07080A] ${
                  user.isOnline ? 'bg-[#FFB000] shadow-[0_0_8px_#FFB000] animate-pulse' : 'bg-[#8C5E1A]'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-1.5 flex-wrap gap-y-0.5">
                <span className="font-bold text-xs text-[#F5F2EB] truncate">{user.name}</span>
                {isMaster && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFD54F]/60 text-[#FFD54F] font-bold shrink-0">
                    ADMIN
                  </span>
                )}
                {user.isOnline ? (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFD54F]/65 text-[#FFD54F] font-bold flex items-center space-x-1 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FFD54F] animate-pulse" />
                    <span>ONLINE</span>
                  </span>
                ) : (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#12141A] border border-[#8C5E1A]/50 text-[#9CA3AF] font-bold shrink-0">
                    OFFLINE
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#FFB000]/80 block truncate">
                {formatDisplayEmail(user.email, user.name, isMaster)}
              </span>
            </div>
          </div>

          <div className="text-right shrink-0 flex flex-col items-end space-y-1">
            <span className="text-[10px] px-2 py-0.5 rounded bg-[#FFB000]/15 border border-[#FFB000]/40 text-[#FFD54F] font-bold block">
              {user.queriesCount || user.queries?.length || 0} searches
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-[#12141A]/80 border border-[#8C5E1A]/50 text-[#9CA3AF] font-bold block">
              {totalLoginsForUser} logins
            </span>
          </div>
        </div>

        <div className="space-y-1 text-[11px] bg-[#07080A]/65 rounded-lg p-2 border border-[#8C5E1A]/35 font-mono-hud">
          <div className="flex items-center justify-between text-[#F5F2EB] gap-2">
            <span className="text-[10px] text-[#FFB000]/75 shrink-0 font-bold">
              {user.isOnline ? 'SESSION:' : 'LAST LOGIN:'}
            </span>
            <span className="truncate font-semibold" title={timeInfo.full}>
              {timeInfo.full} <span className="text-[#9CA3AF] text-[10px]">({timeInfo.relative})</span>
            </span>
          </div>

          <div className="flex items-center justify-between text-[#F5F2EB] gap-2">
            <span className="text-[10px] text-[#FFB000]/75 shrink-0 font-bold">STATUS:</span>
            <span className={`truncate font-semibold ${user.isOnline ? 'text-[#FFD54F]' : 'text-[#9CA3AF]'}`}>
              {user.isOnline ? user.currentActivity || 'Active on Workstation' : `Inactive (${timeInfo.relative})`}
            </span>
          </div>

          <div className="flex items-center justify-between text-[#9CA3AF] gap-2 text-[10px]">
            <span className="shrink-0 font-bold">DEVICE / IP:</span>
            <span className="truncate text-[#F5F2EB]/85">
              {deviceSummary} • {user.ip || '127.0.0.1'}
            </span>
          </div>

          {latestQuery && (
            <div className="pt-1 border-t border-[#8C5E1A]/30">
              <div className="flex items-center justify-between text-[10px] text-[#FFB000] mb-0.5">
                <span className="font-bold">LATEST DIRECTIVE:</span>
                <span className="text-[#9CA3AF]">{latestQueryTime?.relative}</span>
              </div>
              <p className="text-[#F5F2EB] text-[10px] italic truncate bg-[#12141A]/80 px-2 py-1 rounded border border-[#FFB000]/25">
                &ldquo;{latestQuery.query}&rdquo;
              </p>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#07080A]/90 backdrop-blur-2xl animate-in fade-in duration-200 font-mono-hud text-[#F5F2EB]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          audioManager.playHudChirp('click');
          onClose();
        }
      }}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,176,0,0.08)_0%,transparent_65%)] pointer-events-none" />
      <div className="relative w-full max-w-7xl h-[94vh] max-h-[920px] flex flex-col rounded-2xl hud-glass-modal glass-sheen border border-[#FFB000]/45 shadow-[0_0_28px_rgba(255,176,0,0.32)] overflow-hidden">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-5 py-3 border-b border-[#FFB000]/30 bg-gradient-to-r from-[#12141A] via-[#07080A] to-[#12141A] gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2 rounded-xl bg-[#FFB000]/15 border border-[#FFD54F]/70 text-[#FFD54F] shadow-[0_0_16px_rgba(255,176,0,0.35)] shrink-0">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                <h2 className="text-sm sm:text-lg font-bold hud-title-glow tracking-wider truncate">
                  STARK ADMIN DASHBOARD
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFB000]/15 border border-[#FFD54F]/55 text-[#FFD54F] font-bold">
                  ADMINISTRATOR
                </span>
                <span
                  className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    authHalted || error
                      ? 'bg-[#FF3B30]/15 border-[#FF3B30]/55 text-[#FF3B30]'
                      : 'bg-[#FFB000]/20 border-[#FFB000]/60 text-[#FFD54F]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      authHalted || error ? 'bg-[#FF3B30]' : 'bg-[#FFD54F] animate-pulse'
                    }`}
                  />
                  <span>{authHalted ? 'AUTH PAUSED' : error ? 'SYNC ISSUE' : 'LIVE'}</span>
                </span>
              </div>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                {lastSyncedAt
                  ? `Last synced ${formatFullTimestamp(lastSyncedAt).full} (${formatFullTimestamp(lastSyncedAt).relative})`
                  : 'Syncing operator sessions, logins, and search directives...'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            {confirmPurge ? (
              <div className="flex items-center space-x-1.5 bg-[#FF3B30]/15 border border-[#FF3B30]/60 rounded-lg px-2 py-1">
                <span className="text-[10px] font-bold text-[#FF3B30] hidden sm:inline">PURGE ALL LOGS?</span>
                <button
                  onClick={handleRequestPurge}
                  disabled={isPurging}
                  className="px-2 py-1 rounded bg-[#FF3B30] text-[#F5F2EB] text-[10px] font-bold hover:brightness-110 cursor-pointer disabled:opacity-60"
                >
                  {isPurging ? 'PURGING...' : 'CONFIRM'}
                </button>
                <button
                  onClick={() => setConfirmPurge(false)}
                  disabled={isPurging}
                  className="px-2 py-1 rounded bg-[#12141A] border border-[#8C5E1A]/60 text-[#9CA3AF] text-[10px] font-bold hover:text-[#F5F2EB] cursor-pointer"
                >
                  CANCEL
                </button>
              </div>
            ) : (
              <button
                onClick={handleRequestPurge}
                className="px-2.5 py-1.5 rounded-lg bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 border border-[#FF3B30]/50 text-[#FF3B30] text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                title="Clear all activity query logs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">PURGE LOGS</span>
              </button>
            )}

            <button
              onClick={exportToJson}
              className="hud-glass-button px-3 py-1.5 rounded-lg text-[#FFD54F] text-xs flex items-center space-x-1.5 cursor-pointer"
              title="Export complete telemetry audit to JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">EXPORT</span>
            </button>
            <button
              onClick={() => {
                setAuthHalted(false);
                fetchDashboardData(false);
              }}
              disabled={loading || isRefreshing}
              className="hud-glass-button p-2 rounded-lg text-[#FFB000] hover:text-[#FFD54F] cursor-pointer disabled:opacity-60"
              title="Refresh dashboard now"
            >
              <RefreshCw className={`w-4 h-4 ${loading || isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onClose();
              }}
              className="p-2 rounded-lg bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 border border-[#FF3B30]/45 text-[#FF3B30] transition-colors cursor-pointer"
              title="Close Dashboard (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Error & Status Feedback Banners */}
        {error && (
          <div className="px-4 py-2 bg-[#FF3B30]/15 border-b border-[#FF3B30]/45 flex items-center justify-between gap-3 text-xs text-[#FFB4AE]">
            <div className="flex items-center space-x-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#FF3B30] shrink-0" />
              <span className="truncate">{error}</span>
            </div>
            <button
              onClick={() => {
                setAuthHalted(false);
                fetchDashboardData(false);
              }}
              className="px-2.5 py-1 rounded-md bg-[#FF3B30]/25 hover:bg-[#FF3B30]/40 border border-[#FF3B30]/60 text-[#F5F2EB] text-[10px] font-bold shrink-0 cursor-pointer"
            >
              RETRY
            </button>
          </div>
        )}

        {statusNotice && (
          <div
            className={`px-4 py-1.5 border-b flex items-center justify-between gap-2 text-xs ${
              statusNotice.kind === 'success'
                ? 'bg-[#FFB000]/15 border-[#FFB000]/45 text-[#FFD54F]'
                : 'bg-[#FF3B30]/15 border-[#FF3B30]/45 text-[#FFB4AE]'
            }`}
          >
            <div className="flex items-center space-x-2">
              {statusNotice.kind === 'success' ? (
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{statusNotice.text}</span>
            </div>
            <button
              onClick={() => setStatusNotice(null)}
              className="text-[10px] opacity-75 hover:opacity-100 cursor-pointer"
            >
              DISMISS
            </button>
          </div>
        )}

        {/* Telemetry Metric Summary Cards (Unfiltered Global Totals) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 p-3 border-b border-[#8C5E1A]/40 bg-[#07080A]/65 text-xs">
          <button
            onClick={() => {
              setActiveMasterView('operators');
              setPresenceFilter('online');
            }}
            className="p-2.5 rounded-xl hud-glass-card border border-[#FFD54F]/45 hover:border-[#FFD54F] flex items-center space-x-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="p-2 rounded-lg bg-[#FFB000]/20 text-[#FFD54F] shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#FFB000] font-bold truncate">ONLINE NOW</div>
              <div className="text-lg font-black text-[#FFD54F] leading-tight">{totalOnlineCount}</div>
            </div>
          </button>

          <button
            onClick={() => {
              setActiveMasterView('operators');
              setPresenceFilter('offline');
            }}
            className="p-2.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFB000]/50 flex items-center space-x-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="p-2 rounded-lg bg-[#12141A] border border-[#8C5E1A]/40 text-[#9CA3AF] shrink-0">
              <WifiOff className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#9CA3AF] font-bold truncate">OFFLINE</div>
              <div className="text-lg font-black text-[#F5F2EB] leading-tight">{totalOfflineCount}</div>
            </div>
          </button>

          <button
            onClick={() => {
              setActiveMasterView('operators');
              setPresenceFilter('all');
            }}
            className="p-2.5 rounded-xl hud-glass-card border border-[#FFB000]/30 hover:border-[#FFB000]/70 flex items-center space-x-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="p-2 rounded-lg bg-[#FFB000]/15 text-[#FFB000] shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#9CA3AF] font-bold truncate">OPERATORS</div>
              <div className="text-lg font-black text-[#F5F2EB] leading-tight">{users.length}</div>
            </div>
          </button>

          <button
            onClick={() => setActiveMasterView('all-logins')}
            className="p-2.5 rounded-xl hud-glass-card border border-[#FFB000]/30 hover:border-[#FFB000]/70 flex items-center space-x-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="p-2 rounded-lg bg-[#FFB000]/15 text-[#FFB000] shrink-0">
              <LogIn className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#9CA3AF] font-bold truncate">TOTAL LOGINS</div>
              <div className="text-lg font-black text-[#F5F2EB] leading-tight">{totalLogins}</div>
            </div>
          </button>

          <button
            onClick={() => setActiveMasterView('all-searches')}
            className="col-span-2 sm:col-span-1 p-2.5 rounded-xl hud-glass-card border border-[#FFB000]/30 hover:border-[#FFB000]/70 flex items-center space-x-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="p-2 rounded-lg bg-[#FFB000]/15 text-[#FFB000] shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#9CA3AF] font-bold truncate">DIRECTIVES</div>
              <div className="text-lg font-black text-[#F5F2EB] leading-tight">{totalQueries}</div>
            </div>
          </button>
        </div>

        {/* Global Master Navigation Bar */}
        <div className="flex items-center space-x-2 px-4 py-2 border-b border-[#8C5E1A]/40 bg-[#07080A]/80 text-xs overflow-x-auto">
          <button
            onClick={() => {
              setActiveMasterView('operators');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMasterView === 'operators'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)] font-black'
                : 'hud-glass-button text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>OPERATORS ({users.length})</span>
          </button>

          <button
            onClick={() => {
              setActiveMasterView('all-logins');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMasterView === 'all-logins'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)] font-black'
                : 'hud-glass-button text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>LOGIN HISTORY ({allLogins.length || totalLogins})</span>
          </button>

          <button
            onClick={() => {
              setActiveMasterView('all-searches');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMasterView === 'all-searches'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)] font-black'
                : 'hud-glass-button text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            <span>ALL SEARCHES ({allLogs.length || totalQueries})</span>
          </button>
        </div>

        {/* View 1: OPERATOR DIRECTORY */}
        {activeMasterView === 'operators' && (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
            {/* Left Pane: Operator List */}
            <div className="w-full md:w-5/12 max-h-[38vh] md:max-h-none border-b md:border-b-0 md:border-r border-[#8C5E1A]/40 flex flex-col bg-[#07080A]/50 min-h-0">
              <div className="p-3 border-b border-[#8C5E1A]/40 bg-[#12141A]/70 space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#FFB000]/70" />
                  <input
                    type="text"
                    placeholder="Search operators..."
                    value={userSearchFilter}
                    onChange={(e) => setUserSearchFilter(e.target.value)}
                    className="hud-glass-input w-full pl-9 pr-8 py-1.5 text-xs rounded-lg text-[#F5F2EB] placeholder-[#9CA3AF]/50 focus:outline-none font-mono-hud"
                  />
                  {userSearchFilter && (
                    <button
                      onClick={() => setUserSearchFilter('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                      aria-label="Clear operator search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center space-x-1 text-[11px]">
                  <button
                    onClick={() => setPresenceFilter('all')}
                    className={`px-2 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                      presenceFilter === 'all'
                        ? 'bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFD54F]/55'
                        : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                    }`}
                  >
                    ALL ({searchedUsers.length})
                  </button>
                  <button
                    onClick={() => setPresenceFilter('online')}
                    className={`px-2 py-0.5 rounded font-bold transition-colors flex items-center space-x-1 cursor-pointer ${
                      presenceFilter === 'online'
                        ? 'bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFD54F]/55'
                        : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FFB000]" />
                    <span>ONLINE ({onlineUsers.length})</span>
                  </button>
                  <button
                    onClick={() => setPresenceFilter('offline')}
                    className={`px-2 py-0.5 rounded font-bold transition-colors flex items-center space-x-1 cursor-pointer ${
                      presenceFilter === 'offline'
                        ? 'bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]'
                        : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#8C5E1A]" />
                    <span>OFFLINE ({offlineUsers.length})</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-4 min-h-0">
                {loading && users.length === 0 ? (
                  <div className="p-8 text-center text-[#FFB000] text-xs flex flex-col items-center justify-center space-y-2">
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>SCANNING OPERATOR PROTOCOLS...</span>
                  </div>
                ) : searchedUsers.length === 0 ? (
                  <div className="p-8 text-center text-[#9CA3AF] text-xs">
                    {error ? 'UNABLE TO LOAD OPERATORS WHILE OFFLINE.' : 'NO OPERATOR PROFILES MATCHING FILTER'}
                  </div>
                ) : (
                  <>
                    {(presenceFilter === 'all' || presenceFilter === 'online') && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#12141A]/85 border border-[#FFB000]/50 text-[#FFD54F] text-[11px] font-bold">
                          <div className="flex items-center space-x-2 min-w-0">
                            <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-pulse shrink-0" />
                            <span className="truncate">1. ONLINE &amp; ACTIVE</span>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-[#FFB000]/25 text-[#FFD54F] text-[10px] font-black shrink-0">
                            {onlineUsers.length}
                          </span>
                        </div>

                        {onlineUsers.length === 0 ? (
                          <div className="p-3.5 rounded-xl border border-dashed border-[#8C5E1A]/45 text-center text-[#9CA3AF] text-xs bg-[#12141A]/40">
                            No operators currently online.
                          </div>
                        ) : (
                          onlineUsers.map(renderOperatorCard)
                        )}
                      </div>
                    )}

                    {(presenceFilter === 'all' || presenceFilter === 'offline') && (
                      <div className="space-y-2 pt-2 border-t border-[#8C5E1A]/35">
                        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#12141A]/80 border border-[#8C5E1A]/50 text-[#9CA3AF] text-[11px] font-bold">
                          <div className="flex items-center space-x-2 min-w-0">
                            <span className="w-2 h-2 rounded-full bg-[#8C5E1A] shrink-0" />
                            <span className="truncate">2. OFFLINE / PAST OPERATORS</span>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-[#07080A] border border-[#8C5E1A]/40 text-[#9CA3AF] text-[10px] font-bold shrink-0">
                            {offlineUsers.length}
                          </span>
                        </div>

                        {offlineUsers.length === 0 ? (
                          <div className="p-3.5 rounded-xl border border-dashed border-[#8C5E1A]/35 text-center text-[#9CA3AF] text-xs bg-[#12141A]/30">
                            No offline operators recorded yet.
                          </div>
                        ) : (
                          offlineUsers.map(renderOperatorCard)
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Right Pane: Selected Operator Details */}
            <div className="flex-1 flex flex-col bg-[#07080A]/65 overflow-hidden min-h-0">
              {selectedUser ? (
                <>
                  <div
                    className={`p-4 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
                      selectedUser.isOnline
                        ? 'bg-gradient-to-r from-[#12141A] via-[#07080A] to-[#12141A] border-[#FFB000]/45'
                        : 'bg-gradient-to-r from-[#12141A]/80 via-[#07080A] to-[#07080A] border-[#8C5E1A]/40'
                    }`}
                  >
                    <div className="flex items-center space-x-3.5 min-w-0">
                      <div className="relative shrink-0">
                        <img
                          src={selectedUser.picture || getAvatarFallback(selectedUser.name)}
                          alt={selectedUser.name}
                          onError={(e) => {
                            const target = e.currentTarget;
                            if (target.dataset.fallbackApplied) return;
                            target.dataset.fallbackApplied = '1';
                            target.src = getAvatarFallback(selectedUser.name);
                          }}
                          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 object-cover bg-[#07080A] ${
                            selectedUser.isOnline
                              ? 'border-[#FFD54F] shadow-[0_0_20px_rgba(255,176,0,0.45)]'
                              : 'border-[#8C5E1A]'
                          }`}
                        />
                        <span
                          className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#07080A] ${
                            selectedUser.isOnline ? 'bg-[#FFB000] animate-pulse' : 'bg-[#8C5E1A]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          <span className="text-sm sm:text-base font-bold text-[#FFD54F] tracking-wider truncate">
                            {selectedUser.name}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#12141A] border border-[#FFB000]/40 text-[#F5F2EB]">
                            {selectedUser.role || (selectedUser.isAdmin ? 'Administrator' : 'Operative')}
                          </span>
                          {selectedUser.isOnline ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFB000]/20 border border-[#FFD54F]/60 text-[#FFD54F] font-bold">
                              ONLINE
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#12141A] border border-[#8C5E1A]/50 text-[#9CA3AF] font-bold">
                              OFFLINE
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#9CA3AF] truncate">
                          {formatDisplayEmail(selectedUser.email, selectedUser.name, selectedUser.isAdmin)}
                        </div>
                        {selectedUser.isOnline && selectedUser.currentActivity && (
                          <div className="text-[11px] text-[#FFB000] mt-0.5 flex items-center space-x-1 truncate">
                            <Activity className="w-3 h-3 shrink-0" />
                            <span className="truncate">{selectedUser.currentActivity}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center flex-wrap gap-4 text-xs text-[#9CA3AF]">
                      <div>
                        <span className="text-[10px] block text-[#9CA3AF]/80">
                          {selectedUser.isOnline ? 'SESSION STARTED:' : 'LAST SEEN:'}
                        </span>
                        <span className="font-bold text-[#F5F2EB]">
                          {formatFullTimestamp(selectedUser.lastLogin).full}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] block text-[#9CA3AF]/80">LOGINS:</span>
                        <span className="font-bold text-[#FFB000]">
                          {Math.max(selectedUser.loginHistory?.length || 0, selectedUser.loginCount || 0)} recorded
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] block text-[#9CA3AF]/80">SEARCHES:</span>
                        <span className="font-bold text-[#FFD54F]">
                          {selectedUser.queriesCount || userQueries.length} directives
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Operator Sub-tabs & Filter */}
                  <div className="px-4 py-2 border-b border-[#8C5E1A]/40 bg-[#12141A]/75 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center space-x-1.5 text-xs overflow-x-auto">
                      <button
                        onClick={() => {
                          setOperatorSubTab('searches');
                          audioManager.playHudChirp('click');
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          operatorSubTab === 'searches'
                            ? 'bg-[#FFB000]/25 border border-[#FFD54F] text-[#FFD54F]'
                            : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>SEARCHES ({userQueries.length})</span>
                      </button>

                      <button
                        onClick={() => {
                          setOperatorSubTab('logins');
                          audioManager.playHudChirp('click');
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          operatorSubTab === 'logins'
                            ? 'bg-[#FFB000]/25 border border-[#FFD54F] text-[#FFD54F]'
                            : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                        }`}
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>LOGINS ({userLogins.length})</span>
                      </button>

                      <button
                        onClick={() => {
                          setOperatorSubTab('timeline');
                          audioManager.playHudChirp('click');
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold flex items-center space-x-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          operatorSubTab === 'timeline'
                            ? 'bg-[#FFB000]/25 border border-[#FFD54F] text-[#FFD54F]'
                            : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>TIMELINE ({timelineItems.length})</span>
                      </button>
                    </div>

                    <div className="w-full sm:w-52 relative">
                      <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#FFB000]/60" />
                      <input
                        type="text"
                        placeholder="Filter this operator..."
                        value={operatorFilter}
                        onChange={(e) => setOperatorFilter(e.target.value)}
                        className="hud-glass-input w-full pl-8 pr-7 py-1 text-[11px] rounded-lg text-[#F5F2EB] placeholder-[#9CA3AF]/50 focus:outline-none font-mono-hud"
                      />
                      {operatorFilter && (
                        <button
                          onClick={() => setOperatorFilter('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                          aria-label="Clear operator detail filter"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Sub-tab 1: Searches */}
                  {operatorSubTab === 'searches' && (
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
                      {filteredQueries.length === 0 ? (
                        <div className="p-10 text-center text-[#9CA3AF] text-xs flex flex-col items-center justify-center space-y-2">
                          <MessageSquare className="w-8 h-8 opacity-40 text-[#FFB000]" />
                          <span>
                            {opFilter
                              ? 'NO SEARCHES MATCH THIS FILTER.'
                              : 'NO PROMPTS OR SEARCH QUERIES LOGGED FOR THIS OPERATOR.'}
                          </span>
                        </div>
                      ) : (
                        filteredQueries.map((log) => {
                          const isVoice = log.type === 'voice' || log.type === 'live';
                          const timeInfo = formatFullTimestamp(log.timestamp);
                          return (
                            <div
                              key={log.id}
                              className="p-3.5 rounded-xl hud-glass-card border border-[#FFB000]/30 hover:border-[#FFD54F]/60 transition-all font-mono-hud text-xs space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-[#8C5E1A]/35 pb-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center space-x-1 ${
                                    isVoice
                                      ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFD54F]/50'
                                      : 'bg-[#12141A] text-[#FFB000] border border-[#8C5E1A]'
                                  }`}
                                >
                                  {isVoice ? <Radio className="w-2.5 h-2.5" /> : <MessageSquare className="w-2.5 h-2.5" />}
                                  <span>{(log.type || 'directive').toUpperCase()}</span>
                                </span>

                                <div className="flex items-center space-x-1.5 text-[#FFB000] text-[11px]">
                                  <Clock className="w-3.5 h-3.5" />
                                  <span className="font-bold">{timeInfo.full}</span>
                                  <span className="text-[10px] text-[#9CA3AF]">({timeInfo.relative})</span>
                                </div>
                              </div>

                              <div>
                                <span className="text-[10px] text-[#9CA3AF] font-bold block mb-0.5">
                                  USER DIRECTIVE / PROMPT:
                                </span>
                                <p className="text-[#F5F2EB] font-semibold text-xs leading-relaxed bg-[#07080A]/70 p-2.5 rounded-lg border border-[#FFB000]/25 break-words">
                                  &ldquo;{log.query}&rdquo;
                                </p>
                              </div>

                              {log.responseSnippet && (
                                <div>
                                  <span className="text-[10px] text-[#FFB000]/80 font-bold block mb-0.5">
                                    RESPONSE SNIPPET:
                                  </span>
                                  <p className="text-[#9CA3AF] text-[11px] italic bg-[#12141A]/75 p-2.5 rounded-lg border border-[#8C5E1A]/40 line-clamp-3 break-words">
                                    {log.responseSnippet}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Sub-tab 2: Selected Operator Login Sessions */}
                  {operatorSubTab === 'logins' && (
                    <div className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-0">
                      {filteredUserLogins.length === 0 ? (
                        <div className="p-10 text-center text-[#9CA3AF] text-xs flex flex-col items-center justify-center space-y-2">
                          <LogIn className="w-8 h-8 opacity-40 text-[#FFB000]" />
                          <span>
                            {opFilter
                              ? 'NO LOGIN SESSIONS MATCH THIS FILTER.'
                              : 'NO LOGIN SESSIONS RECORDED FOR THIS OPERATOR.'}
                          </span>
                        </div>
                      ) : (
                        filteredUserLogins.map((login) => {
                          const timeInfo = formatFullTimestamp(login.timestamp);
                          return (
                            <div
                              key={login.id}
                              className="p-3 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFB000]/50 transition-all text-xs space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="px-2 py-0.5 rounded bg-[#FFB000]/15 border border-[#FFB000]/40 text-[#FFD54F] text-[10px] font-bold flex items-center space-x-1">
                                  <LogIn className="w-3 h-3" />
                                  <span>SIGNED IN</span>
                                </span>
                                <div className="flex items-center space-x-1.5 text-[#FFB000] text-[11px]">
                                  <Clock className="w-3 h-3" />
                                  <span className="font-bold">{timeInfo.full}</span>
                                  <span className="text-[10px] text-[#9CA3AF]">({timeInfo.relative})</span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                                <span className="text-[#F5F2EB] font-semibold truncate">
                                  {formatDeviceSummary(login.userAgent)}
                                </span>
                                <span>IP: {login.ip || '127.0.0.1'}</span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Sub-tab 3: Unified Chronological Timeline (Searches + Logins) */}
                  {operatorSubTab === 'timeline' && (
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
                      {timelineItems.length === 0 ? (
                        <div className="p-10 text-center text-[#9CA3AF] text-xs">
                          {opFilter ? 'NO TIMELINE EVENTS MATCH THIS FILTER.' : 'NO ACTIVITY RECORDED FOR THIS OPERATOR.'}
                        </div>
                      ) : (
                        timelineItems.map((item) => {
                          const timeInfo = formatFullTimestamp(item.timestamp);
                          const isLogin = item.kind === 'login';
                          return (
                            <div
                              key={item.id}
                              className={`p-3 rounded-xl border transition-all text-xs font-mono-hud space-y-1.5 ${
                                isLogin
                                  ? 'hud-glass-subtle border-[#8C5E1A]/50'
                                  : 'hud-glass-card border-[#FFB000]/35'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-[#8C5E1A]/35 pb-1">
                                {isLogin ? (
                                  <span className="px-1.5 py-0.5 rounded bg-[#12141A] border border-[#8C5E1A] text-[#9CA3AF] text-[10px] font-bold flex items-center space-x-1">
                                    <LogIn className="w-2.5 h-2.5" />
                                    <span>{item.badge}</span>
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FFB000]/20 text-[#FFD54F] text-[10px] font-bold flex items-center space-x-1">
                                    <MessageSquare className="w-2.5 h-2.5" />
                                    <span>{item.badge}</span>
                                  </span>
                                )}

                                <div className="flex items-center space-x-1.5 text-[#FFB000] text-[11px]">
                                  <Clock className="w-3 h-3 opacity-80" />
                                  <span className="font-bold">{timeInfo.full}</span>
                                  <span className="text-[10px] text-[#9CA3AF]">({timeInfo.relative})</span>
                                </div>
                              </div>

                              <div className="font-bold text-xs text-[#F5F2EB] break-words">{item.title}</div>
                              {item.details && (
                                <p className="text-[11px] text-[#9CA3AF] italic break-words">{item.details}</p>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-[#9CA3AF] text-xs text-center">
                  <User className="w-12 h-12 mb-3 opacity-40 text-[#FFB000]" />
                  <span>
                    {loading
                      ? 'LOADING OPERATOR TELEMETRY...'
                      : 'SELECT AN OPERATOR TO VIEW SEARCHES, LOGINS, AND TIMELINE'}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* View 2: GLOBAL LOGIN HISTORY */}
        {activeMasterView === 'all-logins' && (
          <div className="flex-1 flex flex-col p-4 overflow-hidden bg-[#07080A]/65 min-h-0">
            <div className="flex flex-wrap items-center justify-between mb-3 gap-3 shrink-0">
              <div className="flex items-center space-x-2 text-xs font-bold text-[#FFD54F]">
                <LogIn className="w-4 h-4 text-[#FFB000]" />
                <span>CHRONOLOGICAL LOGIN AUDIT STREAM</span>
                <span className="text-[#9CA3AF]">({filteredAllLogins.length} sessions)</span>
              </div>

              <div className="w-full sm:w-64 relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#FFB000]/60" />
                <input
                  type="text"
                  placeholder="Filter logins by user, device, IP..."
                  value={allLoginSearchFilter}
                  onChange={(e) => setAllLoginSearchFilter(e.target.value)}
                  className="hud-glass-input w-full pl-9 pr-8 py-1.5 text-xs rounded-lg text-[#F5F2EB] placeholder-[#9CA3AF]/50 focus:outline-none font-mono-hud"
                />
                {allLoginSearchFilter && (
                  <button
                    onClick={() => setAllLoginSearchFilter('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                    aria-label="Clear login filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-0">
              {filteredAllLogins.length === 0 ? (
                <div className="p-12 text-center text-[#9CA3AF] text-xs">
                  {allLoginFilter ? 'NO LOGIN SESSIONS MATCH THIS FILTER' : 'NO LOGIN SESSIONS RECORDED YET'}
                </div>
              ) : (
                filteredAllLogins.map((login) => {
                  const timeInfo = formatFullTimestamp(login.timestamp);
                  const isAdminEntry = isProtectedAdminEmail(login.email);
                  return (
                    <div
                      key={login.id}
                      className="p-3.5 rounded-xl hud-glass-card border border-[#FFB000]/25 hover:border-[#FFD54F]/55 transition-all text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFD54F] shrink-0">
                          <LogIn className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-0.5">
                            <span className="font-bold text-[#F5F2EB] truncate">
                              {login.name || (isAdminEntry ? 'Administrator' : 'Operative')}
                            </span>
                            {isAdminEntry && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFD54F]/55 text-[#FFD54F] font-bold">
                                ADMIN
                              </span>
                            )}
                            <span className="text-[11px] text-[#9CA3AF] truncate">
                              {formatDisplayEmail(login.email, login.name, isAdminEntry)}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                            {formatDeviceSummary(login.userAgent)} • IP: {login.ip || '127.0.0.1'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1.5 text-[#FFB000] text-[11px] shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        <span className="font-bold">{timeInfo.full}</span>
                        <span className="text-[10px] text-[#9CA3AF]">({timeInfo.relative})</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* View 3: ALL SYSTEM SEARCHES FEED */}
        {activeMasterView === 'all-searches' && (
          <div className="flex-1 flex flex-col p-4 overflow-hidden bg-[#07080A]/65 min-h-0">
            <div className="flex flex-wrap items-center justify-between mb-3 gap-3 shrink-0">
              <div className="flex items-center space-x-2 text-xs font-bold text-[#FFD54F]">
                <Laptop className="w-4 h-4 text-[#FFB000]" />
                <span>ALL SEARCHES &amp; DIRECTIVES</span>
                <span className="text-[#9CA3AF]">({filteredAllSearches.length} directives)</span>
              </div>

              <div className="w-full sm:w-64 relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#FFB000]/60" />
                <input
                  type="text"
                  placeholder="Filter searches by keyword or user..."
                  value={allSearchFilter}
                  onChange={(e) => setAllSearchFilter(e.target.value)}
                  className="hud-glass-input w-full pl-9 pr-8 py-1.5 text-xs rounded-lg text-[#F5F2EB] placeholder-[#9CA3AF]/50 focus:outline-none font-mono-hud"
                />
                {allSearchFilter && (
                  <button
                    onClick={() => setAllSearchFilter('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                    aria-label="Clear searches filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-0">
              {filteredAllSearches.length === 0 ? (
                <div className="p-12 text-center text-[#9CA3AF] text-xs">
                  {allQFilter ? 'NO SEARCH DIRECTIVES MATCHING FILTER' : 'NO SEARCH DIRECTIVES LOGGED YET'}
                </div>
              ) : (
                filteredAllSearches.map((log) => {
                  const timeInfo = formatFullTimestamp(log.timestamp);
                  const isVoice = log.type === 'voice' || log.type === 'live';
                  const isAdminEntry = isProtectedAdminEmail(log.email);
                  return (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-xl hud-glass-card border border-[#FFB000]/30 hover:border-[#FFD54F]/60 transition-all font-mono-hud text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-[#8C5E1A]/35 pb-1.5">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-0.5">
                          <span className="font-bold text-[#FFD54F]">
                            {log.name || (isAdminEntry ? 'Administrator' : 'Operative')}
                          </span>
                          <span className="text-[#9CA3AF]">
                            ({formatDisplayEmail(log.email, log.name, isAdminEntry)})
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              isVoice
                                ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFD54F]/50'
                                : 'bg-[#12141A] text-[#FFB000] border border-[#8C5E1A]'
                            }`}
                          >
                            {(log.type || 'directive').toUpperCase()}
                          </span>
                        </div>

                        <div className="flex items-center space-x-1.5 text-[#FFB000]">
                          <Clock className="w-3 h-3" />
                          <span className="font-bold">{timeInfo.full}</span>
                          <span className="text-[10px] text-[#9CA3AF]">({timeInfo.relative})</span>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-[#9CA3AF] font-bold block mb-0.5">
                          USER DIRECTIVE / PROMPT:
                        </span>
                        <p className="text-[#F5F2EB] font-semibold text-xs bg-[#07080A]/70 p-2.5 rounded-lg border border-[#FFB000]/25 break-words">
                          &ldquo;{log.query}&rdquo;
                        </p>
                      </div>

                      {log.responseSnippet && (
                        <div>
                          <span className="text-[10px] text-[#FFB000]/80 font-bold block mb-0.5">
                            RESPONSE SNIPPET:
                          </span>
                          <p className="text-[#9CA3AF] text-[11px] italic bg-[#12141A]/75 p-2 rounded-lg border border-[#8C5E1A]/40 line-clamp-2 break-words">
                            {log.responseSnippet}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
