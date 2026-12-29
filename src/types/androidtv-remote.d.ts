declare module 'androidtv-remote' {
  import { EventEmitter } from 'events';

  export interface AndroidRemoteCertificate {
    key?: string;
    cert?: string;
  }

  export interface AndroidRemoteOptions {
    pairing_port?: number;
    remote_port?: number;
    service_name?: string;
    cert?: AndroidRemoteCertificate;
  }

  export interface AndroidTvVolumeInfo {
    level: number;
    maximum: number;
    muted: boolean;
  }

  export class AndroidRemote extends EventEmitter {
    constructor(host: string, options?: AndroidRemoteOptions);
    start(): Promise<boolean | void>;
    sendCode(code: string): boolean;
    sendPower(): void;
    sendAppLink(appLink: string): void;
    sendKey(key: number, direction: number): void;
    getCertificate(): AndroidRemoteCertificate;
    stop(): void;
  }

  export const RemoteKeyCode: Record<string, number>;
  export const RemoteDirection: {
    UNKNOWN_DIRECTION: number;
    START_LONG: number;
    END_LONG: number;
    SHORT: number;
    [key: string]: number;
  };
}
