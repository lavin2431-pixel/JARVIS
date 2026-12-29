import { getSessionAuthToken, safeFetchJson } from './safeFetch';
import type { LaptopAgentInfo, LaptopActionLog, LaptopBridgeSnapshot } from './laptopBridge';

export type AndroidAgentInfo = LaptopAgentInfo;
export type AndroidActionLog = LaptopActionLog;
export type AndroidBridgeSnapshot = LaptopBridgeSnapshot;

const DEFAULT_ANDROID_INFO: AndroidAgentInfo = {
  connected: false,
  deviceType: 'android',
  hostname: null,
  platform: 'android',
  screenWidth: 1080,
  screenHeight: 2400,
  cursorX: 540,
  cursorY: 1200,
  activeWindow: '',
  openWindows: [],
  connectedAt: null,
  lastSeenAt: null,
  adbConnected: false,
  adbSerial: '',
  deviceModel: '',
  androidVersion: '',
  installedAppCount: 0,
};

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
const ANDROID_LOCAL_PORT = 47822;
const ALLOWED_ANDROID_LOCAL_ORIGINS = new Set([
  `http://127.0.0.1:${ANDROID_LOCAL_PORT}`,
  `http://localhost:${ANDROID_LOCAL_PORT}`,
]);

export function getAndroidWsBaseUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/android-ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/android-ws`;
}

export function getAndroidLocalRelayWsUrl(
  token: string,
  host = '127.0.0.1',
  port = ANDROID_LOCAL_PORT
): string {
  return `ws://${host}:${port}/?token=${encodeURIComponent(token)}`;
}

export function getAndroidLocalWindowBridgeUrl(
  token: string,
  host = '127.0.0.1',
  port = ANDROID_LOCAL_PORT
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const params = new URLSearchParams({ token, origin });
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

class AndroidBridgeClient {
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
  private listeners = new Set<(snap: AndroidBridgeSnapshot) => void>();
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
  private snapshot: AndroidBridgeSnapshot = {
    wsStatus: 'disconnected',
    localRelayStatus: 'disconnected',
    localTransport: 'none',
    relayError: null,
    tokenMismatch: false,
    diagnosticLog: [],
    info: { ...DEFAULT_ANDROID_INFO },
    logs: [],
    lastScreenshotDataUrl: null,
  };

  subscribe(listener: (snap: AndroidBridgeSnapshot) => void): () => void {
    this.ensureWindowBridgeListener();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AndroidBridgeSnapshot {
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

  private emit(patch: Partial<AndroidBridgeSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private ensureWindowBridgeListener() {
    if (typeof window === 'undefined' || this.messageListenerBound) return;
    this.messageListenerBound = true;

    window.addEventListener('message', (evt) => {
      if (!ALLOWED_ANDROID_LOCAL_ORIGINS.has(evt.origin)) return;
      const msg = evt.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'jarvis_android_bridge_hello') {
        const expected = this.dedicatedRelayToken || this.pairingToken;
        if (expected && msg.token && msg.token !== expected) {
          this.emit({
            tokenMismatch: true,
            relayError: 'Pairing token mismatch on Android Bridge. Re-copy the 1-line command.',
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
        this.lastLocalHello = msg.info || { hostname: 'Android', platform: 'android' };
        this.emit({
          localRelayStatus: 'connected',
          localTransport: 'window',
          relayError: null,
          tokenMismatch: false,
          ...(this.isDedicatedRelay
            ? {
                info: {
                  ...this.snapshot.info,
                  deviceType: 'android',
                  connected: Boolean(this.lastLocalHello.adbConnected),
                  adbConnected: Boolean(this.lastLocalHello.adbConnected),
                  adbSerial: this.lastLocalHello.adbSerial || '',
                  deviceModel: this.lastLocalHello.deviceModel || this.snapshot.info.deviceModel,
                  androidVersion: this.lastLocalHello.androidVersion || '',
                  installedAppCount: Number(this.lastLocalHello.installedAppCount) || 0,
                  hostname: this.lastLocalHello.deviceModel || this.lastLocalHello.hostname || 'Android',
                  screenWidth: Number(this.lastLocalHello.screenWidth) || 1080,
                  screenHeight: Number(this.lastLocalHello.screenHeight) || 2400,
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
                  else
                    this.ws.send(
                      JSON.stringify({ type: 'relay_agent_disconnected', deviceType: 'android' })
                    );
                } catch {}
              }
            }
          }, 4000);
        }
      } else if (msg.type === 'jarvis_android_bridge_error') {
        this.emit({
          tokenMismatch: true,
          relayError: msg.error || 'Android Window Bridge error.',
        });
        this.pushDiag(`Window Bridge error: ${msg.error || 'Unknown'}`);
      } else if (msg.type === 'jarvis_android_bridge_result' && msg.requestId) {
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
            deviceType: 'android',
            ...this.lastLocalHello,
          })
        );
      } else if (this.pairingToken) {
        this.ws.send(
          JSON.stringify({
            type: 'relay_agent_hello',
            deviceType: 'android',
            pairingToken: this.pairingToken,
            info: { ...this.lastLocalHello, deviceType: 'android' },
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
          deviceType: 'android',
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
            type: 'jarvis_android_bridge_execute',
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
          err?.message || 'Android Window Bridge unreachable.'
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
          this.sendResultToCloud(requestId, false, undefined, res?.error || 'Android action failed.');
        }
      } catch (err: any) {
        this.sendResultToCloud(requestId, false, undefined, err?.message || 'Local Android HTTP bridge unreachable.');
      }
      return;
    }

    this.sendResultToCloud(
      requestId,
      false,
      undefined,
      'Android ADB agent is not currently running on this host.'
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
        const lws = new WebSocket(getAndroidLocalRelayWsUrl(token, host));
        timer = setTimeout(() => {
          try {
            lws.close();
          } catch {}
          done(false);
        }, 1800);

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
          this.pushDiag(`Connected via local Android WS (${host}:${ANDROID_LOCAL_PORT})`);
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
                deviceType: 'android',
                hostname: msg.deviceModel || msg.hostname || 'Android',
                platform: 'android',
                screenWidth: msg.screenWidth || 1080,
                screenHeight: msg.screenHeight || 2400,
                cursorX: msg.cursorX || 0,
                cursorY: msg.cursorY || 0,
                activeWindow: msg.activeWindow || '',
                openWindows: msg.openWindows || [],
                adbConnected: Boolean(msg.adbConnected),
                adbSerial: msg.adbSerial || '',
                deviceModel: msg.deviceModel || '',
                androidVersion: msg.androidVersion || '',
                installedAppCount: msg.installedAppCount || 0,
              };
              if (this.isDedicatedRelay || msg.adbConnected !== undefined) {
                this.emit({
                  info: {
                    ...this.snapshot.info,
                    deviceType: 'android',
                    connected: Boolean(msg.adbConnected),
                    adbConnected: Boolean(msg.adbConnected),
                    adbSerial: msg.adbSerial || '',
                    deviceModel: msg.deviceModel || this.snapshot.info.deviceModel,
                    androidVersion: msg.androidVersion || '',
                    installedAppCount: Number(msg.installedAppCount) || 0,
                    hostname: msg.deviceModel || msg.hostname || this.snapshot.info.hostname,
                    screenWidth: Number(msg.screenWidth) || this.snapshot.info.screenWidth,
                    screenHeight: Number(msg.screenHeight) || this.snapshot.info.screenHeight,
                    activeWindow: msg.activeWindow || this.snapshot.info.activeWindow,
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
                  this.ws.send(
                    JSON.stringify({ type: 'relay_agent_disconnected', deviceType: 'android' })
                  );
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
      const base = `http://${host}:${ANDROID_LOCAL_PORT}`;
      try {
        const res = await fetchLoopbackJson(`${base}/health?token=${encodeURIComponent(token)}`);
        if (res?.ok && res?.authorized === false) {
          this.emit({
            tokenMismatch: true,
            relayError: 'Pairing token mismatch on Android Bridge. Refresh pairing command.',
          });
          this.pushDiag(`HTTP ${host}:${ANDROID_LOCAL_PORT} reachable, but token mismatched`);
          return false;
        }
        if (res?.ok && res?.authorized && res?.info) {
          if (epoch !== this.relayEpoch) return false;
          this.clearLocalHttpMonitor();
          this.localHttpBase = base;
          this.lastLocalHello = {
            deviceType: 'android',
            hostname: res.info.deviceModel || res.hostname || 'Android',
            platform: 'android',
            screenWidth: res.info.screenWidth || 1080,
            screenHeight: res.info.screenHeight || 2400,
            cursorX: res.info.cursorX || 0,
            cursorY: res.info.cursorY || 0,
            activeWindow: res.info.activeWindow || '',
            openWindows: res.info.openWindows || [],
            adbConnected: Boolean(res.info.adbConnected),
            adbSerial: res.info.adbSerial || '',
            deviceModel: res.info.deviceModel || '',
            androidVersion: res.info.androidVersion || '',
            installedAppCount: res.info.installedAppCount || 0,
          };
          this.emit({
            localRelayStatus: 'connected',
            localTransport: 'http',
            relayError: null,
            tokenMismatch: false,
            info: {
              ...this.snapshot.info,
              deviceType: 'android',
              connected: Boolean(res.info.adbConnected),
              adbConnected: Boolean(res.info.adbConnected),
              adbSerial: res.info.adbSerial || '',
              deviceModel: res.info.deviceModel || '',
              androidVersion: res.info.androidVersion || '',
              installedAppCount: Number(res.info.installedAppCount) || 0,
              hostname: this.lastLocalHello.hostname,
              screenWidth: this.lastLocalHello.screenWidth,
              screenHeight: this.lastLocalHello.screenHeight,
            },
          });
          this.pushDiag(`Connected via local HTTP (${host}:${ANDROID_LOCAL_PORT})`);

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
                throw new Error('Lost Android HTTP heartbeat');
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
                    this.ws.send(
                      JSON.stringify({ type: 'relay_agent_disconnected', deviceType: 'android' })
                    );
                  }
                } catch {}
              }
              this.scheduleLocalReconnect(epoch);
            }
          }, 4000);

          return true;
        }
      } catch (err: any) {
        this.pushDiag(`Loopback ${host}:${ANDROID_LOCAL_PORT} offline (${err?.name || 'Error'})`);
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
      device: 'android',
      token: this.dedicatedRelayToken,
    });
    const url = `${getAndroidWsBaseUrl()}?${params.toString()}`;
    this.emit({ wsStatus: 'connecting' });
    this.pushDiag(`Connecting Android Cloud Relay (${window.location.host})...`);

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
        this.pushDiag('Android Cloud Relay connected');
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
          } else if (msg.type === 'android_status' && msg.info) {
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
        relayError: 'Missing pairing token in Bridge URL. Re-open Android Bridge Tab from J.A.R.V.I.S.',
      });
      return false;
    }
    this.pushDiag('Starting Dedicated Android Bridge scan...');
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
            deviceType: 'android',
            token: sessionToken || undefined,
            email: this.currentEmail,
          })
        );
      } catch {}
      this.connectLocalAgent(false);
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;

    const params = new URLSearchParams({ role: 'ui', device: 'android' });
    if (sessionToken) params.set('sessionToken', sessionToken);
    if (this.currentEmail) params.set('email', this.currentEmail);

    const url = `${getAndroidWsBaseUrl()}?${params.toString()}`;
    this.emit({ wsStatus: 'connecting' });

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.emit({ wsStatus: 'connected' });
        const latestSession = getSessionAuthToken() || '';
        try {
          ws.send(
            JSON.stringify({
              type: 'auth',
              deviceType: 'android',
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
          if (msg.type === 'android_status') {
            this.emit({
              info: msg.info || { ...DEFAULT_ANDROID_INFO },
              logs: Array.isArray(msg.logs) ? msg.logs : this.snapshot.logs,
              lastScreenshotDataUrl:
                msg.lastScreenshotDataUrl !== undefined
                  ? msg.lastScreenshotDataUrl
                  : this.snapshot.lastScreenshotDataUrl,
            });
          } else if (msg.type === 'android_action_log' && msg.log) {
            const nextLogs = [msg.log as AndroidActionLog, ...this.snapshot.logs].slice(0, 40);
            this.emit({
              logs: nextLogs,
              ...(msg.log.screenshotDataUrl
                ? { lastScreenshotDataUrl: msg.log.screenshotDataUrl }
                : {}),
            });
          } else if (
            (msg.type === 'relay_execute' || msg.type === 'execute') &&
            msg.requestId &&
            (!msg.deviceType || msg.deviceType === 'android')
          ) {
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
      info: AndroidAgentInfo;
      logs: AndroidActionLog[];
      lastScreenshotDataUrl: string | null;
    }>(`/api/android/status${qs}`);
    if (res.ok && res.data?.success) {
      this.emit({
        info: res.data.info || { ...DEFAULT_ANDROID_INFO },
        logs: Array.isArray(res.data.logs) ? res.data.logs : [],
        lastScreenshotDataUrl: res.data.lastScreenshotDataUrl || null,
      });
    }
    return res;
  }

  async getPairingToken(email?: string) {
    const qs = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await safeFetchJson<{ success: boolean; token: string; email: string; error?: string }>(
      `/api/android/pairing${qs}`
    );
    if (res.ok && res.data?.token) {
      this.pairingToken = res.data.token;
    }
    return res;
  }

  async getAgentScript() {
    return safeFetchJson<{ success: boolean; filename: string; script: string; error?: string }>(
      '/api/android/script'
    );
  }

  async getOneClickLauncher(osTarget: 'windows' | 'unix' | 'termux', serverWsUrl: string, email?: string) {
    const params = new URLSearchParams({
      os: osTarget,
      server: serverWsUrl,
    });
    if (email) params.set('email', email);
    return safeFetchJson<{
      success: boolean;
      filename: string;
      content: string;
      command?: string;
      token: string;
      relayUrl?: string;
      error?: string;
    }>(`/api/android/one-click?${params.toString()}`);
  }

  private async runLocalDirect(
    action: string,
    params: Record<string, any> = {}
  ): Promise<{ ok: boolean; result?: any; error?: string } | null> {
    if (!this.isLocalReady()) return null;

    if (this.localWs?.readyState === WebSocket.OPEN) {
      const requestId = `andloc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.localPending.delete(requestId);
          resolve({ ok: false, error: `Local Android action "${action}" timed out.` });
        }, 12000);
        this.localPending.set(requestId, { resolve, timer });
        try {
          this.localWs!.send(JSON.stringify({ type: 'execute', requestId, action, params }));
        } catch (err: any) {
          clearTimeout(timer);
          this.localPending.delete(requestId);
          resolve({ ok: false, error: err?.message || 'Local Android WS send failed.' });
        }
      });
    }

    if (this.windowBridgeSource && this.windowBridgeOrigin) {
      const requestId = `andloc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.localPending.delete(requestId);
          resolve({ ok: false, error: `Local Android Window Bridge "${action}" timed out.` });
        }, 12000);
        this.localPending.set(requestId, { resolve, timer });
        try {
          this.windowBridgeSource!.postMessage(
            { type: 'jarvis_android_bridge_execute', requestId, action, params },
            this.windowBridgeOrigin!
          );
        } catch (err: any) {
          clearTimeout(timer);
          this.localPending.delete(requestId);
          resolve({ ok: false, error: err?.message || 'Android Window Bridge postMessage failed.' });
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
          : { ok: false, error: res?.error || 'Local Android HTTP action failed.' };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Local Android HTTP bridge unreachable.' };
      }
    }

    return null;
  }

  async pairAdb(hostPort: string, pairCode?: string, email?: string) {
    const action = pairCode?.trim() ? 'pair_adb' : 'connect_adb';
    const direct = await this.runLocalDirect(action, {
      hostPort: hostPort.trim(),
      ...(pairCode?.trim() ? { pairCode: pairCode.trim() } : {}),
    });
    if (direct !== null) {
      if (direct.ok) {
        const infoSrc = direct.result?.info || direct.result || {};
        this.emit({
          info: {
            ...this.snapshot.info,
            ...infoSrc,
            deviceType: 'android',
            connected: Boolean(infoSrc.adbConnected ?? true),
            adbConnected: Boolean(infoSrc.adbConnected ?? true),
            hostname: infoSrc.deviceModel || this.snapshot.info.hostname,
          },
        });
        this.sendHelloToCloud();
        return { ok: true, status: 200, data: { success: true, result: direct.result, info: this.snapshot.info } };
      }
      return {
        ok: false,
        status: 400,
        data: { success: false, error: direct.error || 'ADB connection failed.' },
        error: direct.error || 'ADB connection failed.',
      };
    }

    return safeFetchJson<{
      success: boolean;
      result?: any;
      info?: AndroidAgentInfo;
      error?: string;
    }>('/api/android/pair-adb', {
      method: 'POST',
      body: JSON.stringify({ hostPort: hostPort.trim(), pairCode: pairCode?.trim() || '', email }),
    });
  }

  async executeAction(action: string, params: Record<string, any> = {}, email?: string) {
    const direct = await this.runLocalDirect(action, params);
    if (direct !== null) {
      if (direct.ok) {
        const resObj = direct.result || {};
        const infoSrc = resObj.info || resObj;
        const nextInfo: AndroidAgentInfo = {
          ...this.snapshot.info,
          deviceType: 'android',
          connected: typeof infoSrc.adbConnected === 'boolean' ? infoSrc.adbConnected : this.snapshot.info.connected,
          ...(typeof infoSrc.adbConnected === 'boolean' ? { adbConnected: infoSrc.adbConnected } : {}),
          ...(typeof infoSrc.adbSerial === 'string' ? { adbSerial: infoSrc.adbSerial } : {}),
          ...(typeof infoSrc.deviceModel === 'string' ? { deviceModel: infoSrc.deviceModel, hostname: infoSrc.deviceModel } : {}),
          ...(typeof infoSrc.androidVersion === 'string' ? { androidVersion: infoSrc.androidVersion } : {}),
          ...(typeof infoSrc.installedAppCount === 'number' ? { installedAppCount: infoSrc.installedAppCount } : {}),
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
            action === 'tap' || action === 'mouse_click'
              ? `Tapped (${nextInfo.cursorX}, ${nextInfo.cursorY})`
              : action === 'swipe' || action === 'mouse_scroll' || action === 'scroll'
              ? `Swiped ${params.direction || 'down'}`
              : action === 'type_text'
              ? `Typed "${String(params.text || '').slice(0, 45)}"`
              : action === 'press_key'
              ? `Pressed ${params.key}`
              : action === 'open_app_or_url'
              ? `Opened ${resObj.displayName || params.target}`
              : action;
          nextLogs = [
            {
              id: `andlog-${Date.now()}`,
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
        data: { success: false, error: direct.error || 'Local Android action failed.' },
        error: direct.error || 'Local Android action failed.',
      };
    }

    return safeFetchJson<{
      success: boolean;
      result?: any;
      info?: AndroidAgentInfo;
      error?: string;
    }>('/api/android/action', {
      method: 'POST',
      body: JSON.stringify({ action, params, email }),
    });
  }

  async captureScreenFast(quiet = true, email?: string) {
    const res = await this.executeAction('capture_screen', { fast: true, quiet }, email);
    const img = res.data?.result?.imageBase64;
    const mime = res.data?.result?.mimeType || 'image/png';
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
    }>('/api/android/play-youtube', {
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
    }>('/api/android/note', {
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
    }>('/api/android/automate', {
      method: 'POST',
      body: JSON.stringify({ goal, maxSteps, email }),
    });
  }
}

export const androidBridgeClient = new AndroidBridgeClient();
