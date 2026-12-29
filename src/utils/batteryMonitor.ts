/**
 * Stark OS Low Battery Monitoring Service
 * Actively monitors hardware battery levels via Navigator.getBattery()
 * and triggers proactive Jarvis voice alerts when battery drops below 20%.
 */

import { audioManager } from './audio';
import { safeFetchJson } from './safeFetch';

export interface BatteryState {
  level: number; // 0 - 100
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
  supported: boolean;
}

type BatteryAlertCallback = (state: BatteryState, message: string) => void;

class BatteryMonitorService {
  private batteryObj: any = null;
  private currentLevel: number = 100;
  private isCharging: boolean = true;
  private isSupported: boolean = false;
  private isMuted: boolean = false;
  private isServiceActive: boolean = true;

  // Alert tracking & throttling
  private lastAlertTime: number = 0;
  private lastAlertLevel: number = -1;
  private alertThreshold: number = 20; // 20%
  private isAlertActive: boolean = false;
  private checkIntervalTimer: any = null;

  private listeners: Set<BatteryAlertCallback> = new Set();
  private stateChangeListeners: Set<(state: BatteryState) => void> = new Set();

  constructor() {
    this.init();
  }

  public async init() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;

    if ('getBattery' in navigator) {
      try {
        const b = await (navigator as any).getBattery();
        this.batteryObj = b;
        this.isSupported = true;
        this.updateFromBatteryObj(b);

        // Native hardware event listeners
        b.addEventListener('levelchange', () => {
          this.updateFromBatteryObj(b);
          this.evaluateBatteryState();
        });

        b.addEventListener('chargingchange', () => {
          const wasDischarging = !this.isCharging;
          this.updateFromBatteryObj(b);
          
          // If user plugged in power while low, acknowledge with Jarvis voice
          if (this.isCharging && wasDischarging && this.currentLevel <= this.alertThreshold) {
            this.speakPowerConnectedAlert();
          }
          this.evaluateBatteryState();
        });
      } catch (err) {
        console.warn('[BatteryMonitor] Battery API access warning:', err);
      }
    }

    // Periodic safety poll every 20 seconds to catch state updates on all devices
    if (!this.checkIntervalTimer) {
      this.checkIntervalTimer = setInterval(() => {
        if (this.batteryObj) {
          this.updateFromBatteryObj(this.batteryObj);
        }
        this.evaluateBatteryState();
      }, 20000);
    }
  }

  private updateFromBatteryObj(b: any) {
    if (!b) return;
    this.currentLevel = Math.round(b.level * 100);
    this.isCharging = b.charging;
    this.notifyStateChange();
  }

  private notifyStateChange() {
    const state = this.getBatteryState();
    this.stateChangeListeners.forEach((fn) => {
      try {
        fn(state);
      } catch (_) {}
    });
  }

  /**
   * Main evaluation logic: checks if battery is below 20% and discharging
   */
  public evaluateBatteryState(forceCheck = false) {
    if (!this.isServiceActive) return;

    const isLow = this.currentLevel <= this.alertThreshold;
    const isDischarging = !this.isCharging;

    if (isLow && isDischarging) {
      this.isAlertActive = true;
      const now = Date.now();
      const timeSinceLastAlert = now - this.lastAlertTime;

      // Throttle: Alert once upon crossing threshold, or if battery drops significantly further (>=3%),
      // or at least 4 minutes have elapsed while still critically low
      const shouldTrigger =
        forceCheck ||
        this.lastAlertLevel === -1 ||
        this.currentLevel <= this.lastAlertLevel - 3 ||
        timeSinceLastAlert > 240000;

      if (shouldTrigger) {
        this.lastAlertTime = now;
        this.lastAlertLevel = this.currentLevel;
        this.triggerLowBatteryAlert(this.currentLevel);
      }
    } else {
      // Cleared low battery condition
      if (this.isAlertActive && (!isLow || this.isCharging)) {
        this.isAlertActive = false;
        this.lastAlertLevel = -1;
      }
    }
  }

  /**
   * Proactively triggers Jarvis Low Battery Voice Alert
   */
  public async triggerLowBatteryAlert(level: number = this.currentLevel) {
    if (this.isMuted) return;

    // Stark warning HUD sound
    audioManager.playHudChirp('alert');

    // Authentic J.A.R.V.I.S. voice alerts
    const alerts = [
      `Warning, Sir. Primary power reserves have dropped to ${level} percent. Please connect your power conduit immediately to prevent workstation shutdown.`,
      `Alert, Boss. Battery telemetry indicates ${level} percent remaining. Auxiliary power will not sustain the neural matrix for long. Power connection recommended.`,
      `Sir, reactor diagnostics warn that system battery is at ${level} percent. Conduits require immediate external power.`,
    ];

    const message = alerts[Math.floor(Math.random() * alerts.length)];

    // Broadcast to UI subscribers
    this.listeners.forEach((fn) => {
      try {
        fn(this.getBatteryState(), message);
      } catch (_) {}
    });

    // Speak using Jarvis voice
    await this.speakJarvisAlert(message);
  }

  /**
   * Voice acknowledgment when charger is plugged in
   */
  public async speakPowerConnectedAlert() {
    if (this.isMuted) return;
    audioManager.playHudChirp('engage');

    const msg = `Power conduit connected, Sir. Arc reactor re-energizing. Workstation battery charging at ${this.currentLevel} percent.`;
    this.isAlertActive = false;
    this.lastAlertLevel = -1;

    this.listeners.forEach((fn) => {
      try {
        fn(this.getBatteryState(), msg);
      } catch (_) {}
    });

    await this.speakJarvisAlert(msg);
  }

  /**
   * Speaks text using Jarvis server TTS (/api/tts) with fallback to local SpeechSynthesis
   */
  public async speakJarvisAlert(text: string) {
    try {
      const apiResult = await safeFetchJson<{ audio?: string }>('/api/tts', {
        method: 'POST',
        body: JSON.stringify({
          text,
          voiceName: 'Puck',
          speaker: 'Jarvis',
          style: 'Urgent yet composed, sharp British butler holographic alert',
        }),
      });

      if (apiResult.ok && apiResult.data?.audio) {
        audioManager.playPCM(apiResult.data.audio, 0.95);
        return;
      }
    } catch (err) {
      console.warn('[BatteryMonitor] Server TTS unavailable, using local speech synthesis:', err);
    }

    // High-fidelity Web Speech fallback
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        utterance.pitch = 0.95;
        window.speechSynthesis.speak(utterance);
      } catch (_) {}
    }
  }

  /**
   * Manual Test Simulation: Allows testing the low battery alert on any machine
   */
  public simulateLowBatteryTest(simulatedLevel: number = 18) {
    this.currentLevel = simulatedLevel;
    this.isCharging = false;
    this.isAlertActive = true;
    this.notifyStateChange();
    this.triggerLowBatteryAlert(simulatedLevel);
  }

  public resetSimulatedState() {
    if (this.batteryObj) {
      this.updateFromBatteryObj(this.batteryObj);
    } else {
      this.currentLevel = 100;
      this.isCharging = true;
    }
    this.isAlertActive = false;
    this.lastAlertLevel = -1;
    this.notifyStateChange();
  }

  public getBatteryState(): BatteryState {
    return {
      level: this.currentLevel,
      charging: this.isCharging,
      chargingTime: this.batteryObj?.chargingTime || 0,
      dischargingTime: this.batteryObj?.dischargingTime || 0,
      supported: this.isSupported,
    };
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
  }

  public isAlerting(): boolean {
    return this.isAlertActive;
  }

  public subscribe(fn: BatteryAlertCallback): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStateChange(fn: (state: BatteryState) => void): () => void {
    this.stateChangeListeners.add(fn);
    return () => this.stateChangeListeners.delete(fn);
  }

  public destroy() {
    if (this.checkIntervalTimer) {
      clearInterval(this.checkIntervalTimer);
      this.checkIntervalTimer = null;
    }
    this.listeners.clear();
    this.stateChangeListeners.clear();
  }
}

export const batteryMonitor = new BatteryMonitorService();
