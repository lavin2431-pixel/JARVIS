export interface UserProfile {
  id: string;
  email: string;
  name: string;
  picture: string;
  isAdmin: boolean;
  role?: string;
  loginTime: number;
}

export interface QueryLogEntry {
  id: string;
  email: string;
  name: string;
  query: string;
  type: 'chat' | 'voice' | 'live' | 'directive';
  responseSnippet?: string;
  timestamp: number;
}

export interface LoginSessionRecord {
  id: string;
  email: string;
  name: string;
  timestamp: number;
  userAgent?: string;
  ip?: string;
}

export interface UserAuditRecord {
  id: string;
  email: string;
  name: string;
  picture: string;
  isAdmin: boolean;
  role?: string;
  isOnline: boolean;
  lastHeartbeat?: number;
  currentActivity?: string;
  firstSeen: number;
  lastLogin: number;
  loginCount: number;
  userAgent?: string;
  ip?: string;
  loginHistory?: LoginSessionRecord[];
  queriesCount: number;
  queries: QueryLogEntry[];
}

export interface AuditDashboardData {
  users: UserAuditRecord[];
  totalUsers: number;
  totalLogins: number;
  totalQueries: number;
  logs: QueryLogEntry[];
  allLogins?: LoginSessionRecord[];
}
