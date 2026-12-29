import { getSessionAuthToken, safeFetchJson } from './safeFetch';

export interface LaptopAgentInfo {
  connected: boolean;
  deviceType?: 'laptop' | 'android';
  hostname: string | null;
  platform: string | null;
  screenWidth: number;
  screenHeight: number;
  cursorX: number;
  cursorY: number;
  activeWindow: string;
  openWindows: string[];
  connectedAt: number | null;
  lastSeenAt: number | null;
  adbConnected?: boolean;
  adbSerial?: string;
  deviceModel?: string;
  androidVersion?: string;
  installedAppCount?: number;
}

export interface LaptopActionLog {
  id: string;
  timestamp: number;
  action: string;
  detail: string;
  ok: boolean;
  cursorX?: number;
  cursorY?: number;
  screenshotDataUrl?: string;
}

export interface LaptopBridgeSnapshot {
  wsStatus: 'disconnected' | 'connecting' | 'connected';
  localRelayStatus: 'disconnected' | 'connecting' | 'connected';
  localTransport: 'none' | 'ws' | 'http' | 'window';
  relayError: string | null;
  tokenMismatch: boolean;
  diagnosticLog: string[];
  info: LaptopAgentInfo;
  logs: LaptopActionLog[];
  lastScreenshotDataUrl: string | null;
}

const DEFAULT_INFO: LaptopAgentInfo = {
  connected: false,
  hostname: null,
  platform: null,
  screenWidth: 1920,
  screenHeight: 1080,
  cursorX: 0,
  cursorY: 0,
  activeWindow: '',
  openWindows: [],
  connectedAt: null,
  lastSeenAt: null,
};

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
const LOCAL_PORT = 47821;
const ALLOWED_LOCAL_ORIGINS = new Set([
  `http://127.0.0.1:${LOCAL_PORT}`,
  `http://localhost:${LOCAL_PORT}`,
]);

export function getLaptopWsBaseUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/laptop-ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/laptop-ws`;
}

export function getLocalRelayWsUrl(token: string, host = '127.0.0.1', port = LOCAL_PORT): string {
  return `ws://${host}:${port}/?token=${encodeURIComponent(token)}`;
}

export function getLocalWindowBridgeUrl(token: string, host = '127.0.0.1', port = LOCAL_PORT): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const params = new URLSearchParams({
    token,
    origin,
  });
  return `http://${host}:${port}/bridge?${params.toString()}`;
}

async function fetchLoopbackJson(url: string, init?: RequestInit): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const pnaInit = {
      ...init,
      signal: controller.signal,
      targetAddressSpace: 'loopback',
    } as RequestInit;
    try {
      const resp = await fetch(url, pnaInit);
      return await resp.json();
    } catch {
      const resp = await fetch(url, { ...init, signal: controller.signal });
      return await resp.json();
    }
  } finally {
    clearTimeout(timer);
  }
}

class LaptopBridgeClient {
  private ws: WebSocket | null = null;
  private localWs: WebSocket | null = null;
  private localHttpBase: string | null = null;
  private localHttpTimer: ReturnType<typeof setInterval> | null = null;
  private localConnectPromise: Promise<boolean> | null = null;
  private windowBridgeSource: Window | null = null;
  private windowBridgeOrigin: string | null = null;
  private windowBridgeLastSeen = 0;
  private windowBridgeWatchdog: ReturnType<typeof setInterval> | null = null;
  private messageListenerBound = false;
  private pairingToken: string | null = null;
  private dedicatedRelayToken: string | null = null;
  private isDedicatedRelay = false;
  private relayEpoch = 0;
  private lastLocalHello: any = null;
  private listeners = new Set<(snap: LaptopBridgeSnapshot) => void>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private localPingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private localReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private localPending = new Map<
    string,
    {
      resolve: (res: { ok: boolean; result?: any; error?: string }) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private rapidScanUntil = 0;
  private currentEmail: string | undefined;
  private snapshot: LaptopBridgeSnapshot = {
    wsStatus: 'disconnected',
    localRelayStatus: 'disconnected',
    localTransport: 'none',
    relayError: null,
    tokenMismatch: false,
    diagnosticLog: [],
    info: { ...DEFAULT_INFO },
    logs: [],
    lastScreenshotDataUrl: null,
  };

  subscribe(listener: (snap: LaptopBridgeSnapshot) => void): () => void {
    this.ensureWindowBridgeListener();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): LaptopBridgeSnapshot {
    return {
      ...this.snapshot,
      diagnosticLog: [...this.snapshot.diagnosticLog],
      info: { ...this.snapshot.info },
      logs: [...this.snapshot.logs],
    };
  }

  private pushDiag(entry: string) {
    const stamped = `${new Date().toLocaleTimeString()} · ${entry}`;
    const next = [stamped, ...this.snapshot.diagnosticLog].slice(0, 12);
    this.emit({ diagnosticLog: next });
  }

  private emit(patch: Partial<LaptopBridgeSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private ensureWindowBridgeListener() {
    if (typeof window === 'undefined' || this.messageListenerBound) return;
    this.messageListenerBound = true;

    window.addEventListener('message', (evt) => {
      if (!ALLOWED_LOCAL_ORIGINS.has(evt.origin)) return;
      const msg = evt.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'jarvis_local_bridge_hello') {
        const expected = this.dedicatedRelayToken || this.pairingToken;
        if (expected && msg.token && msg.token !== expected) {
          this.emit({
            tokenMismatch: true,
            relayError:
              'Pairing token mismatch between Local Window Bridge and this tab. Re-download the 1-Click (.bat).',
          });
          this.pushDiag('Window Bridge token mismatch');
          return;
        }
        const wasConnected =
          this.snapshot.localRelayStatus === 'connected' &&
          this.snapshot.localTransport === 'window';
        this.windowBridgeSource = evt.source as Window;
        this.windowBridgeOrigin = evt.origin;
        this.windowBridgeLastSeen = Date.now();
        this.lastLocalHello = msg.info || { hostname: 'Laptop', platform: 'win32' };
        this.emit({
          localRelayStatus: 'connected',
          localTransport: 'window',
          relayError: null,
          tokenMismatch: false,
          ...(this.isDedicatedRelay
            ? {
                info: {
                  ...this.snapshot.info,
                  connected: true,
                  hostname: this.lastLocalHello.hostname || this.snapshot.info.hostname,
                  platform: this.lastLocalHello.platform || this.snapshot.info.platform,
                  screenWidth: Number(this.lastLocalHello.screenWidth) || 1920,
                  screenHeight: Number(this.lastLocalHello.screenHeight) || 1080,
                },
              }
            : {}),
        });
        if (!wasConnected) {
          this.pushDiag(`Connected via Same-Origin Window Bridge (${evt.origin})`);
        }
        if (this.isDedicatedRelay && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
          this.connectDedicatedCloudRelay();
        }
        this.sendHelloToCloud();
        if (!this.windowBridgeWatchdog) {
          this.windowBridgeWatchdog = setInterval(() => {
            if (
              this.windowBridgeSource &&
              Date.now() - this.windowBridgeLastSeen > 12000
            ) {
              this.clearWindowBridge();
              this.emit({
                localRelayStatus: 'disconnected',
                localTransport: 'none',
              });
              if (this.ws?.readyState === WebSocket.OPEN) {
                try {
                  if (this.isDedicatedRelay) this.ws.close();
                  else this.ws.send(JSON.stringify({ type: 'relay_agent_disconnected' }));
                } catch {}
              }
            }
          }, 4000);
        }
      } else if (msg.type === 'jarvis_local_bridge_error') {
        this.emit({
          tokenMismatch: true,
          relayError: msg.error || 'Local Window Bridge error.',
        });
        this.pushDiag(`Window Bridge error: ${msg.error || 'Unknown'}`);
      } else if (msg.type === 'jarvis_local_bridge_result' && msg.requestId) {
        const localReq = this.localPending.get(msg.requestId);
        if (localReq) {
          clearTimeout(localReq.timer);
          this.localPending.delete(msg.requestId);
          localReq.resolve({ ok: Boolean(msg.ok), result: msg.result, error: msg.error });
        } else {
          this.sendResultToCloud(msg.requestId, Boolean(msg.ok), msg.result, msg.error);
        }
      }
    });
  }

  private clearWindowBridge() {
    if (this.windowBridgeWatchdog) {
      clearInterval(this.windowBridgeWatchdog);
      this.windowBridgeWatchdog = null;
    }
    this.windowBridgeSource = null;
    this.windowBridgeOrigin = null;
    this.windowBridgeLastSeen = 0;
  }

  private async ensurePairingToken(): Promise<string | null> {
    if (this.dedicatedRelayToken) return this.dedicatedRelayToken;
    if (this.pairingToken) return this.pairingToken;
    const res = await this.getPairingToken(this.currentEmail);
    if (res.ok && res.data?.token) {
      this.pairingToken = res.data.token;
      return this.pairingToken;
    }
    return null;
  }

  private isLocalReady(): boolean {
    return (
      (this.localWs !== null && this.localWs.readyState === WebSocket.OPEN) ||
      Boolean(this.localHttpBase) ||
      Boolean(this.windowBridgeSource && this.windowBridgeOrigin)
    );
  }

  hasDirectLocalLink(): boolean {
    return this.isLocalReady();
  }

  private sendHelloToCloud() {
    if (this.ws?.readyState !== WebSocket.OPEN || !this.isLocalReady() || !this.lastLocalHello) {
      return;
    }
    try {
      if (this.isDedicatedRelay) {
        this.ws.send(
          JSON.stringify({
            type: 'agent_hello',
            ...this.lastLocalHello,
          })
        );
      } else if (this.pairingToken) {
        this.ws.send(
          JSON.stringify({
            type: 'relay_agent_hello',
            pairingToken: this.pairingToken,
            info: this.lastLocalHello,
          })
        );
      }
    } catch {}
  }

  private sendResultToCloud(requestId: string, ok: boolean, result?: any, error?: string) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(
        JSON.stringify({
          type: this.isDedicatedRelay ? 'execute_result' : 'relay_execute_result',
          requestId,
          ok,
          result,
          error,
        })
      );
    } catch {}
  }

  private async forwardExecuteToLocal(requestId: string, action: string, params: Record<string, any>) {
    if (this.localWs?.readyState === WebSocket.OPEN) {
      this.localWs.send(
        JSON.stringify({
          type: 'execute',
          requestId,
          action,
          params: params || {},
        })
      );
      return;
    }

    if (this.windowBridgeSource && this.windowBridgeOrigin) {
      try {
        this.windowBridgeSource.postMessage(
          {
            type: 'jarvis_local_bridge_execute',
            requestId,
            action,
            params: params || {},
          },
          this.windowBridgeOrigin
        );
        return;
      } catch (err: any) {
        this.sendResultToCloud(
          requestId,
          false,
          undefined,
          err?.message || 'Window Bridge unreachable.'
        );
        return;
      }
    }

    if (this.localHttpBase) {
      const token = await this.ensurePairingToken();
      if (!token) {
        this.sendResultToCloud(requestId, false, undefined, 'Missing pairing token.');
        return;
      }
      try {
        const res = await fetchLoopbackJson(
          `${this.localHttpBase}/execute?token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, params: params || {} }),
          }
        );
        if (res?.ok) {
          this.sendResultToCloud(requestId, true, res.result);
        } else {
          this.sendResultToCloud(requestId, false, undefined, res?.error || 'Local agent action failed.');
        }
      } catch (err: any) {
        this.sendResultToCloud(requestId, false, undefined, err?.message || 'Local HTTP bridge unreachable.');
      }
      return;
    }

    this.sendResultToCloud(
      requestId,
      false,
      undefined,
      'Local agent is not currently running on this laptop.'
    );
  }

  private clearLocalHttpMonitor() {
    if (this.localHttpTimer) {
      clearInterval(this.localHttpTimer);
      this.localHttpTimer = null;
    }
    this.localHttpBase = null;
  }

  private scheduleLocalReconnect(epoch: number) {
    if (this.localReconnectTimer) clearTimeout(this.localReconnectTimer);
    if (epoch !== this.relayEpoch) return;
    const inRapidWindow = this.isDedicatedRelay || Date.now() < this.rapidScanUntil;
    const delay = inRapidWindow ? 2500 : 10000;
    this.localReconnectTimer = setTimeout(() => {
      if (epoch === this.relayEpoch && (this.listeners.size > 0 || this.isDedicatedRelay)) {
        this.connectLocalAgent(false);
      }
    }, delay);
  }

  private tryLocalWsHost(host: string, token: string, epoch: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (epoch !== this.relayEpoch) {
        resolve(false);
        return;
      }
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(ok);
        }
      };

      try {
        const lws = new WebSocket(getLocalRelayWsUrl(token, host));
        timer = setTimeout(() => {
          try {
            lws.close();
          } catch {}
          done(false);
        }, 2000);

        lws.onopen = () => {
          if (epoch !== this.relayEpoch) {
            try {
              lws.close();
            } catch {}
            done(false);
            return;
          }
          this.clearLocalHttpMonitor();
          this.localWs = lws;
          this.emit({
            localRelayStatus: 'connected',
            localTransport: 'ws',
            relayError: null,
            tokenMismatch: false,
          });
          this.pushDiag(`Connected via local WebSocket (${host}:${LOCAL_PORT})`);
          if (this.localPingTimer) clearInterval(this.localPingTimer);
          this.localPingTimer = setInterval(() => {
            if (this.localWs?.readyState === WebSocket.OPEN) {
              try {
                this.localWs.send(JSON.stringify({ type: 'ping' }));
              } catch {}
            }
          }, 15000);
          if (this.isDedicatedRelay && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
            this.connectDedicatedCloudRelay();
          }
          done(true);
        };

        lws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'agent_hello') {
              this.lastLocalHello = {
                hostname: msg.hostname,
                platform: msg.platform,
                screenWidth: msg.screenWidth,
                screenHeight: msg.screenHeight,
                cursorX: msg.cursorX,
                cursorY: msg.cursorY,
                activeWindow: msg.activeWindow,
                openWindows: msg.openWindows,
              };
              if (this.isDedicatedRelay) {
                this.emit({
                  info: {
                    ...this.snapshot.info,
                    connected: true,
                    hostname: msg.hostname || this.snapshot.info.hostname,
                    platform: msg.platform || this.snapshot.info.platform,
                    screenWidth: Number(msg.screenWidth) || 1920,
                    screenHeight: Number(msg.screenHeight) || 1080,
                  },
                });
              }
              this.sendHelloToCloud();
            } else if (msg.type === 'execute_result' && msg.requestId) {
              const localReq = this.localPending.get(msg.requestId);
              if (localReq) {
                clearTimeout(localReq.timer);
                this.localPending.delete(msg.requestId);
                localReq.resolve({ ok: Boolean(msg.ok), result: msg.result, error: msg.error });
              } else {
                this.sendResultToCloud(msg.requestId, Boolean(msg.ok), msg.result, msg.error);
              }
            }
          } catch {}
        };

        lws.onclose = () => {
          if (this.localWs === lws) {
            if (this.localPingTimer) {
              clearInterval(this.localPingTimer);
              this.localPingTimer = null;
            }
            const wasConnected = this.snapshot.localRelayStatus === 'connected';
            this.localWs = null;
            this.lastLocalHello = null;
            if (!this.windowBridgeSource) {
              this.emit({
                localRelayStatus: 'disconnected',
                localTransport: 'none',
              });
            }

            if (wasConnected && this.ws?.readyState === WebSocket.OPEN && !this.windowBridgeSource) {
              try {
                if (this.isDedicatedRelay) {
                  this.ws.close();
                } else {
                  this.ws.send(JSON.stringify({ type: 'relay_agent_disconnected' }));
                }
              } catch {}
            }
            if (epoch === this.relayEpoch) {
              this.scheduleLocalReconnect(epoch);
            }
          }
          done(false);
        };

        lws.onerror = () => {
          done(false);
        };
      } catch {
        done(false);
      }
    });
  }

  private async tryLocalHttpHealth(token: string, epoch: number): Promise<boolean> {
    for (const host of LOCAL_HOSTS) {
      if (epoch !== this.relayEpoch) return false;
      const base = `http://${host}:${LOCAL_PORT}`;
      try {
        const res = await fetchLoopbackJson(`${base}/health?token=${encodeURIComponent(token)}`);
        if (res?.ok && res?.authorized === false) {
          this.emit({
            tokenMismatch: true,
            relayError:
              'Pairing token mismatch between this browser tab and running PowerShell script. Re-download & double-click "1-Click Windows (.bat)" once to sync.',
          });
          this.pushDiag(`HTTP ${host}:${LOCAL_PORT} reachable, but pairing token mismatched`);
          return false;
        }
        if (res?.ok && res?.authorized && res?.info) {
          if (epoch !== this.relayEpoch) return false;
          this.clearLocalHttpMonitor();
          this.localHttpBase = base;
          this.lastLocalHello = {
            hostname: res.hostname || res.info.hostname || 'Laptop',
            platform: res.platform || res.info.platform || 'win32',
            screenWidth: res.info.screenWidth || 1920,
            screenHeight: res.info.screenHeight || 1080,
            cursorX: res.info.cursorX || 0,
            cursorY: res.info.cursorY || 0,
            activeWindow: res.info.activeWindow || '',
            openWindows: res.info.openWindows || [],
          };
          this.emit({
            localRelayStatus: 'connected',
            localTransport: 'http',
            relayError: null,
            tokenMismatch: false,
            ...(this.isDedicatedRelay
              ? {
                  info: {
                    ...this.snapshot.info,
                    connected: true,
                    hostname: this.lastLocalHello.hostname,
                    platform: this.lastLocalHello.platform,
                    screenWidth: this.lastLocalHello.screenWidth,
                    screenHeight: this.lastLocalHello.screenHeight,
                  },
                }
              : {}),
          });
          this.pushDiag(`Connected via local HTTP (${host}:${LOCAL_PORT})`);

          if (this.isDedicatedRelay && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
            this.connectDedicatedCloudRelay();
          }
          this.sendHelloToCloud();

          this.localHttpTimer = setInterval(async () => {
            if (epoch !== this.relayEpoch) {
              this.clearLocalHttpMonitor();
              return;
            }
            try {
              const beat = await fetchLoopbackJson(
                `${base}/health?token=${encodeURIComponent(token)}`
              );
              if (!beat?.ok || !beat?.authorized) {
                throw new Error('Lost HTTP agent heartbeat');
              }
            } catch {
              this.clearLocalHttpMonitor();
              this.lastLocalHello = null;
              if (!this.windowBridgeSource) {
                this.emit({
                  localRelayStatus: 'disconnected',
                  localTransport: 'none',
                });
              }
              if (this.ws?.readyState === WebSocket.OPEN && !this.windowBridgeSource) {
                try {
                  if (this.isDedicatedRelay) {
                    this.ws.close();
                  } else {
                    this.ws.send(JSON.stringify({ type: 'relay_agent_disconnected' }));
                  }
                } catch {}
              }
              this.scheduleLocalReconnect(epoch);
            }
          }, 4000);

          return true;
        }
      } catch (err: any) {
        this.pushDiag(`Loopback ${host}:${LOCAL_PORT} blocked/offline (${err?.name || 'Error'})`);
      }
    }
    return false;
  }

  startRapidLocalScan(durationMs = 120000) {
    this.rapidScanUntil = Date.now() + durationMs;
    this.connectLocalAgent(true);
  }

  async connectLocalAgent(forceImmediate = false): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    this.ensureWindowBridgeListener();

    if (this.isLocalReady()) {
      this.sendHelloToCloud();
      return true;
    }
    if (this.localConnectPromise) {
      return this.localConnectPromise;
    }

    if (this.localReconnectTimer && forceImmediate) {
      clearTimeout(this.localReconnectTimer);
      this.localReconnectTimer = null;
    }

    const epoch = this.relayEpoch;

    const run = async (): Promise<boolean> => {
      const token = await this.ensurePairingToken();
      if (!token) {
        this.pushDiag('No pairing token available');
        return false;
      }

      this.emit({ localRelayStatus: 'connecting' });

      for (const host of LOCAL_HOSTS) {
        const wsOk = await this.tryLocalWsHost(host, token, epoch);
        if (wsOk) return true;
        if (epoch !== this.relayEpoch) return false;
      }

      const httpOk = await this.tryLocalHttpHealth(token, epoch);
      if (httpOk) return true;
      if (epoch !== this.relayEpoch) return false;

      this.emit({
        localRelayStatus: 'disconnected',
        localTransport: 'none',
      });
      this.scheduleLocalReconnect(epoch);
      return false;
    };

    this.localConnectPromise = run().finally(() => {
      this.localConnectPromise = null;
    });
    return this.localConnectPromise;
  }

  private connectDedicatedCloudRelay() {
    if (!this.isDedicatedRelay || !this.dedicatedRelayToken || !this.isLocalReady()) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const epoch = this.relayEpoch;
    const params = new URLSearchParams({
      role: 'relay',
      token: this.dedicatedRelayToken,
    });
    const url = `${getLaptopWsBaseUrl()}?${params.toString()}`;
    this.emit({ wsStatus: 'connecting' });
    this.pushDiag(`Connecting Cloud Relay (${window.location.host})...`);

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (epoch !== this.relayEpoch) {
          try {
            ws.close();
          } catch {}
          return;
        }
        this.emit({ wsStatus: 'connected', relayError: null });
        this.pushDiag('Cloud Neural Relay WebSocket connected');
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(JSON.stringify({ type: 'ping' }));
            } catch {}
          }
        }, 15000);
        this.sendHelloToCloud();
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'execute' && msg.requestId) {
            this.forwardExecuteToLocal(msg.requestId, msg.action, msg.params || {});
          } else if (msg.type === 'auth_error') {
            const errMsg = msg.error || 'Pairing token rejected by server.';
            this.emit({ relayError: errMsg, tokenMismatch: true });
            this.pushDiag(`Cloud WS rejected token: ${errMsg}`);
          } else if (msg.type === 'laptop_status' && msg.info) {
            this.emit({
              info: msg.info,
              logs: Array.isArray(msg.logs) ? msg.logs : this.snapshot.logs,
            });
          }
        } catch {}
      };

      ws.onclose = (evt) => {
        if (this.ws === ws) {
          if (this.pingTimer) {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
          }
          this.ws = null;
          this.emit({ wsStatus: 'disconnected' });
          this.pushDiag(`Cloud Relay closed (code ${evt.code})`);
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          if (epoch === this.relayEpoch && this.isDedicatedRelay && this.isLocalReady()) {
            this.reconnectTimer = setTimeout(() => {
              this.connectDedicatedCloudRelay();
            }, 2500);
          }
        }
      };

      ws.onerror = () => {
        this.pushDiag('Cloud Relay socket error');
      };
    } catch {
      this.emit({ wsStatus: 'disconnected' });
    }
  }

  async startDedicatedRelayMode(tokenFromUrl?: string) {
    if (typeof window === 'undefined') return false;
    this.ensureWindowBridgeListener();
    this.relayEpoch += 1;
    this.isDedicatedRelay = true;
    this.localConnectPromise = null;
    this.dedicatedRelayToken = tokenFromUrl?.trim() || (await this.ensurePairingToken()) || null;
    if (!this.dedicatedRelayToken) {
      this.emit({
        relayError: 'Missing pairing token in Bridge URL. Re-open Bridge Tab from J.A.R.V.I.S.',
      });
      return false;
    }
    this.pushDiag('Starting Dedicated Browser Bridge scan...');
    const ok = await this.connectLocalAgent(true);
    if (ok) {
      this.connectDedicatedCloudRelay();
    }
    return ok;
  }

  stopDedicatedRelayMode() {
    this.relayEpoch += 1;
    this.isDedicatedRelay = false;
    this.localConnectPromise = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.localReconnectTimer) clearTimeout(this.localReconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.localPingTimer) clearInterval(this.localPingTimer);
    this.clearLocalHttpMonitor();
    this.clearWindowBridge();
    try {
      this.ws?.close();
    } catch {}
    try {
      this.localWs?.close();
    } catch {}
    this.ws = null;
    this.localWs = null;
  }

  connect(email?: string) {
    if (typeof window === 'undefined' || this.isDedicatedRelay) return;
    this.ensureWindowBridgeListener();

    if (email !== undefined && email !== this.currentEmail) {
      this.pairingToken = null;
      this.currentEmail = email;
    } else if (email !== undefined) {
      this.currentEmail = email;
    }

    const sessionToken = getSessionAuthToken() || '';
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            type: 'auth',
            token: sessionToken || undefined,
            email: this.currentEmail,
          })
        );
      } catch {}
      this.connectLocalAgent(false);
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;

    const params = new URLSearchParams({ role: 'ui' });
    if (sessionToken) params.set('sessionToken', sessionToken);
    if (this.currentEmail) params.set('email', this.currentEmail);

    const url = `${getLaptopWsBaseUrl()}?${params.toString()}`;
    this.emit({ wsStatus: 'connecting' });

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.emit({ wsStatus: 'connected' });
        // Always sync latest session & email on open (handles auth completing while socket was CONNECTING)
        const latestSession = getSessionAuthToken() || '';
        try {
          ws.send(
            JSON.stringify({
              type: 'auth',
              token: latestSession || undefined,
              email: this.currentEmail,
            })
          );
        } catch {}
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(JSON.stringify({ type: 'ping' }));
            } catch {}
          }
        }, 15000);
        this.connectLocalAgent(true);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'laptop_status') {
            this.emit({
              info: msg.info || { ...DEFAULT_INFO },
              logs: Array.isArray(msg.logs) ? msg.logs : this.snapshot.logs,
              lastScreenshotDataUrl:
                msg.lastScreenshotDataUrl !== undefined
                  ? msg.lastScreenshotDataUrl
                  : this.snapshot.lastScreenshotDataUrl,
            });
          } else if (msg.type === 'laptop_action_log' && msg.log) {
            const nextLogs = [msg.log as LaptopActionLog, ...this.snapshot.logs].slice(0, 40);
            this.emit({
              logs: nextLogs,
              ...(msg.log.screenshotDataUrl
                ? { lastScreenshotDataUrl: msg.log.screenshotDataUrl }
                : {}),
            });
          } else if ((msg.type === 'relay_execute' || msg.type === 'execute') && msg.requestId) {
            this.forwardExecuteToLocal(msg.requestId, msg.action, msg.params || {});
          }
        } catch {}
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          if (this.pingTimer) {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
          }
          this.ws = null;
          this.emit({ wsStatus: 'disconnected' });
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            if (this.listeners.size > 0 && !this.isDedicatedRelay) {
              this.connect(this.currentEmail);
            }
          }, 4000);
        }
      };

      ws.onerror = () => {};
    } catch {
      this.emit({ wsStatus: 'disconnected' });
    }
  }

  async refreshStatus(email?: string) {
    const qs = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await safeFetchJson<{
      success: boolean;
      info: LaptopAgentInfo;
      logs: LaptopActionLog[];
      lastScreenshotDataUrl: string | null;
    }>(`/api/laptop/status${qs}`);
    if (res.ok && res.data?.success) {
      this.emit({
        info: res.data.info || { ...DEFAULT_INFO },
        logs: Array.isArray(res.data.logs) ? res.data.logs : [],
        lastScreenshotDataUrl: res.data.lastScreenshotDataUrl || null,
      });
    }
    return res;
  }

  async getPairingToken(email?: string) {
    const qs = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await safeFetchJson<{ success: boolean; token: string; email: string; error?: string }>(
      `/api/laptop/pairing${qs}`
    );
    if (res.ok && res.data?.token) {
      this.pairingToken = res.data.token;
    }
    return res;
  }

  async rotatePairingToken(email?: string) {
    const res = await safeFetchJson<{ success: boolean; token: string; email: string; error?: string }>(
      '/api/laptop/rotate-token',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
    if (res.ok && res.data?.token) {
      this.pairingToken = res.data.token;
      if (this.localWs) {
        try {
          this.localWs.close();
        } catch {}
      }
      this.clearLocalHttpMonitor();
    }
    return res;
  }

  async getAgentScript() {
    return safeFetchJson<{ success: boolean; filename: string; script: string; error?: string }>(
      '/api/laptop/script'
    );
  }

  async getOneClickLauncher(osTarget: 'windows' | 'unix', serverWsUrl: string, email?: string) {
    const params = new URLSearchParams({
      os: osTarget,
      server: serverWsUrl,
    });
    if (email) params.set('email', email);
    return safeFetchJson<{
      success: boolean;
      filename: string;
      content: string;
      token: string;
      relayUrl?: string;
      error?: string;
    }>(`/api/laptop/one-click?${params.toString()}`);
  }

  private async runLocalDirect(
    action: string,
    params: Record<string, any> = {}
  ): Promise<{ ok: boolean; result?: any; error?: string } | null> {
    if (!this.isLocalReady()) return null;

    if (this.localWs?.readyState === WebSocket.OPEN) {
      const requestId = `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.localPending.delete(requestId);
          resolve({ ok: false, error: `Local action "${action}" timed out.` });
        }, 8000);
        this.localPending.set(requestId, { resolve, timer });
        try {
          this.localWs!.send(JSON.stringify({ type: 'execute', requestId, action, params }));
        } catch (err: any) {
          clearTimeout(timer);
          this.localPending.delete(requestId);
          resolve({ ok: false, error: err?.message || 'Local WebSocket send failed.' });
        }
      });
    }

    if (this.windowBridgeSource && this.windowBridgeOrigin) {
      const requestId = `loc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.localPending.delete(requestId);
          resolve({ ok: false, error: `Local Window Bridge action "${action}" timed out.` });
        }, 8000);
        this.localPending.set(requestId, { resolve, timer });
        try {
          this.windowBridgeSource!.postMessage(
            { type: 'jarvis_local_bridge_execute', requestId, action, params },
            this.windowBridgeOrigin!
          );
        } catch (err: any) {
          clearTimeout(timer);
          this.localPending.delete(requestId);
          resolve({ ok: false, error: err?.message || 'Local Window Bridge postMessage failed.' });
        }
      });
    }

    if (this.localHttpBase) {
      const token = await this.ensurePairingToken();
      if (!token) return null;
      try {
        const res = await fetchLoopbackJson(
          `${this.localHttpBase}/execute?token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, params }),
          }
        );
        return res?.ok
          ? { ok: true, result: res.result }
          : { ok: false, error: res?.error || 'Local HTTP action failed.' };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Local HTTP bridge unreachable.' };
      }
    }

    return null;
  }

  async executeAction(action: string, params: Record<string, any> = {}, email?: string) {
    const direct = await this.runLocalDirect(action, params);
    if (direct !== null) {
      if (direct.ok) {
        const resObj = direct.result || {};
        const infoSrc = resObj.info || resObj;
        const nextInfo: LaptopAgentInfo = {
          ...this.snapshot.info,
          connected: true,
          ...(typeof infoSrc.screenWidth === 'number' ? { screenWidth: infoSrc.screenWidth } : {}),
          ...(typeof infoSrc.screenHeight === 'number' ? { screenHeight: infoSrc.screenHeight } : {}),
          ...(typeof infoSrc.cursorX === 'number' ? { cursorX: infoSrc.cursorX } : {}),
          ...(typeof infoSrc.cursorY === 'number' ? { cursorY: infoSrc.cursorY } : {}),
          ...(typeof infoSrc.activeWindow === 'string' ? { activeWindow: infoSrc.activeWindow } : {}),
        };
        const imgUrl =
          resObj.imageBase64 && resObj.mimeType
            ? `data:${resObj.mimeType};base64,${resObj.imageBase64}`
            : undefined;
        const isQuiet = action === 'capture_screen' && Boolean(params?.quiet);
        let nextLogs = this.snapshot.logs;
        if (!isQuiet && action !== 'get_info' && action !== 'get_fast_info' && action !== 'list_windows') {
          const detail =
            action === 'move_cursor'
              ? `Moved cursor to (${nextInfo.cursorX}, ${nextInfo.cursorY})`
              : action === 'mouse_click'
              ? `Clicked ${params.button || 'left'} at (${nextInfo.cursorX}, ${nextInfo.cursorY})`
              : action === 'mouse_scroll'
              ? `Scrolled ${params.direction || 'down'}`
              : action === 'type_text'
              ? `Typed "${String(params.text || '').slice(0, 45)}"`
              : action === 'press_key'
              ? `Pressed ${params.key}`
              : action;
          nextLogs = [
            {
              id: `loclog-${Date.now()}`,
              timestamp: Date.now(),
              action,
              detail,
              ok: true,
              cursorX: nextInfo.cursorX,
              cursorY: nextInfo.cursorY,
            },
            ...this.snapshot.logs,
          ].slice(0, 30);
        }
        this.emit({
          info: nextInfo,
          logs: nextLogs,
          ...(imgUrl ? { lastScreenshotDataUrl: imgUrl } : {}),
        });
        return {
          ok: true,
          status: 200,
          data: { success: true, result: direct.result, info: nextInfo },
        };
      }
      return {
        ok: false,
        status: 400,
        data: { success: false, error: direct.error || 'Local laptop action failed.' },
        error: direct.error || 'Local laptop action failed.',
      };
    }

    return safeFetchJson<{
      success: boolean;
      result?: any;
      info?: LaptopAgentInfo;
      error?: string;
    }>('/api/laptop/action', {
      method: 'POST',
      body: JSON.stringify({ action, params, email }),
    });
  }

  async captureScreenFast(quiet = true, email?: string) {
    const res = await this.executeAction('capture_screen', { fast: true, quiet }, email);
    const img = res.data?.result?.imageBase64;
    const mime = res.data?.result?.mimeType || 'image/jpeg';
    if (res.ok && img) {
      this.emit({
        lastScreenshotDataUrl: `data:${mime};base64,${img}`,
        ...(res.data?.info ? { info: res.data.info } : {}),
      });
    }
    return res;
  }

  async playYouTube(query: string, email?: string) {
    return safeFetchJson<{
      success: boolean;
      summary: string;
      videoUrl: string;
      steps: string[];
      error?: string;
    }>('/api/laptop/play-youtube', {
      method: 'POST',
      body: JSON.stringify({ query, email }),
    });
  }

  async saveNote(
    request: string,
    opts: { title?: string; content?: string; append?: boolean; useScreen?: boolean } = {},
    email?: string
  ) {
    return safeFetchJson<{
      success: boolean;
      summary: string;
      fileName: string;
      filePath: string;
      content: string;
      error?: string;
    }>('/api/laptop/note', {
      method: 'POST',
      body: JSON.stringify({ request, ...opts, email }),
    });
  }

  async automateTask(goal: string, maxSteps = 6, email?: string) {
    return safeFetchJson<{
      success: boolean;
      summary: string;
      steps: string[];
      error?: string;
    }>('/api/laptop/automate', {
      method: 'POST',
      body: JSON.stringify({ goal, maxSteps, email }),
    });
  }
}

export const laptopBridgeClient = new LaptopBridgeClient();
