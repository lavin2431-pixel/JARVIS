/**
 * Tactical Alarms & Mission Timers Matrix for J.A.R.V.I.S.
 * Supports voice commands in Live Voice Mode and Communications,
 * live countdown timers, audio sirens, speech synthesis alerts,
 * snoozing, and local storage persistence.
 */

import { audioManager } from './audio';

export interface StarkAlarm {
  id: string;
  label: string;
  targetTime: number; // Unix timestamp ms
  durationSeconds: number;
  createdAt: number;
  isRinging: boolean;
  isDismissed: boolean;
  isSnoozed?: boolean;
  snoozeCount?: number;
}

const STORAGE_KEY = 'stark_tactical_alarms_v1';

class StarkAlarmManager {
  private alarms: StarkAlarm[] = [];
  private listeners: Set<(alarms: StarkAlarm[]) => void> = new Set();
  private checkInterval: any = null;
  private ringingSoundInterval: any = null;
  private currentRingingAlarmId: string | null = null;

  constructor() {
    this.loadFromStorage();
    this.startTicker();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data) as StarkAlarm[];
        // Filter out expired & dismissed alarms older than 24 hours
        const now = Date.now();
        this.alarms = parsed.filter(
          (a) => !a.isDismissed || now - a.targetTime < 24 * 60 * 60 * 1000
        );
      }
    } catch (e) {
      console.warn('Failed to load alarms from storage:', e);
      this.alarms = [];
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.alarms));
    } catch (_) {}
  }

  public subscribe(fn: (alarms: StarkAlarm[]) => void): () => void {
    this.listeners.add(fn);
    fn([...this.alarms]);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.saveToStorage();
    const copy = [...this.alarms];
    this.listeners.forEach((fn) => {
      try {
        fn(copy);
      } catch (err) {
        console.error('Error in alarm subscriber:', err);
      }
    });
  }

  public getAlarms(): StarkAlarm[] {
    return [...this.alarms];
  }

  public getActiveAlarms(): StarkAlarm[] {
    return this.alarms.filter((a) => !a.isDismissed);
  }

  public getRingingAlarm(): StarkAlarm | null {
    return this.alarms.find((a) => a.isRinging) || null;
  }

  public createAlarm(durationSeconds: number, label: string = 'Tactical Directive'): StarkAlarm {
    const now = Date.now();
    const duration = Math.max(1, Math.round(durationSeconds));
    const alarm: StarkAlarm = {
      id: 'alarm-' + now + '-' + Math.floor(Math.random() * 1000),
      label: label.trim() || 'Tactical Directive',
      targetTime: now + duration * 1000,
      durationSeconds: duration,
      createdAt: now,
      isRinging: false,
      isDismissed: false,
      isSnoozed: false,
      snoozeCount: 0,
    };

    this.alarms = [alarm, ...this.alarms];
    this.notify();
    audioManager.playHudChirp('engage');
    return alarm;
  }

  public createAlarmAt(targetTime: number, label: string = 'Tactical Directive'): StarkAlarm {
    const now = Date.now();
    let target = targetTime;
    if (target <= now) {
      // If time has passed today, schedule for tomorrow
      target += 24 * 60 * 60 * 1000;
    }
    const durationSeconds = Math.round((target - now) / 1000);

    const alarm: StarkAlarm = {
      id: 'alarm-' + now + '-' + Math.floor(Math.random() * 1000),
      label: label.trim() || 'Tactical Directive',
      targetTime: target,
      durationSeconds,
      createdAt: now,
      isRinging: false,
      isDismissed: false,
      isSnoozed: false,
      snoozeCount: 0,
    };

    this.alarms = [alarm, ...this.alarms];
    this.notify();
    audioManager.playHudChirp('engage');
    return alarm;
  }

  public dismissAlarm(alarmId?: string) {
    this.stopRingingSound();

    if (alarmId) {
      this.alarms = this.alarms.map((a) =>
        a.id === alarmId ? { ...a, isRinging: false, isDismissed: true } : a
      );
    } else {
      // Dismiss any currently ringing or active alarm
      this.alarms = this.alarms.map((a) =>
        a.isRinging ? { ...a, isRinging: false, isDismissed: true } : a
      );
    }

    this.currentRingingAlarmId = null;
    this.notify();
    audioManager.playHudChirp('response');
  }

  public snoozeAlarm(alarmId?: string, minutes: number = 5) {
    this.stopRingingSound();
    const idToSnooze = alarmId || this.currentRingingAlarmId || this.alarms.find((a) => a.isRinging)?.id;
    if (!idToSnooze) return;

    const snoozeMs = minutes * 60 * 1000;
    const now = Date.now();

    this.alarms = this.alarms.map((a) => {
      if (a.id === idToSnooze) {
        return {
          ...a,
          targetTime: now + snoozeMs,
          durationSeconds: minutes * 60,
          isRinging: false,
          isDismissed: false,
          isSnoozed: true,
          snoozeCount: (a.snoozeCount || 0) + 1,
        };
      }
      return a;
    });

    this.currentRingingAlarmId = null;
    this.notify();
    audioManager.playHudChirp('response');
  }

  public deleteAlarm(alarmId: string) {
    if (this.currentRingingAlarmId === alarmId) {
      this.stopRingingSound();
      this.currentRingingAlarmId = null;
    }
    this.alarms = this.alarms.filter((a) => a.id !== alarmId);
    this.notify();
    audioManager.playHudChirp('click');
  }

  public clearAllAlarms() {
    this.stopRingingSound();
    this.currentRingingAlarmId = null;
    this.alarms = [];
    this.notify();
  }

  private startTicker() {
    if (this.checkInterval) clearInterval(this.checkInterval);
    this.checkInterval = setInterval(() => {
      this.checkAlarms();
    }, 500);
  }

  private checkAlarms() {
    const now = Date.now();
    let hasChanged = false;

    for (const alarm of this.alarms) {
      if (!alarm.isDismissed && !alarm.isRinging && alarm.targetTime <= now) {
        alarm.isRinging = true;
        hasChanged = true;
        this.triggerAlarmRinging(alarm);
      }
    }

    if (hasChanged) {
      this.notify();
    }
  }

  private triggerAlarmRinging(alarm: StarkAlarm) {
    this.currentRingingAlarmId = alarm.id;

    // Start audible cybernetic siren loop
    this.startRingingSound();

    // Haptic vibration on supported devices
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([400, 200, 400, 200, 600]);
      } catch (_) {}
    }

    // Voice announcement
    this.vocalizeAlarmAlert(alarm.label);
  }

  private vocalizeAlarmAlert(label: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const text = `Attention Sir, your alarm for ${label} is sounding now!`;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.05;
      utterance.pitch = 1.0;
      // Prefer British or English voices
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find(
        (v) =>
          (v.name.includes('Daniel') || v.name.includes('George') || v.lang === 'en-GB' || v.lang === 'en-US') &&
          !v.name.includes('Google')
      ) || voices.find((v) => v.lang.startsWith('en'));
      if (preferred) utterance.voice = preferred;

      window.speechSynthesis.speak(utterance);
    } catch (_) {}
  }

  private startRingingSound() {
    if (this.ringingSoundInterval) clearInterval(this.ringingSoundInterval);

    // Initial alert burst
    audioManager.playHudChirp('alert');

    // Continuous pulsing siren every 1.2 seconds until dismissed
    this.ringingSoundInterval = setInterval(() => {
      audioManager.playHudChirp('alert');
    }, 1200);
  }

  public stopRingingSound() {
    if (this.ringingSoundInterval) {
      clearInterval(this.ringingSoundInterval);
      this.ringingSoundInterval = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  /**
   * Natural Language Alarm Intent Parser
   * Parses queries like:
   * "set alarm for 5 minutes"
   * "set the alarm for this time"
   * "alarm for 7:30 am"
   * "wake me up at 8 o'clock"
   * "set alarm at 7"
   * "timer for 15 seconds"
   */
  public parseAlarmIntent(text: string): { durationSeconds?: number; targetTime?: number; label?: string } | null {
    if (!text) return null;
    const clean = text.toLowerCase().trim();

    // Guard against dismiss/cancel commands
    if (this.isDismissAlarmIntent(clean) || this.isSnoozeAlarmIntent(clean)) {
      return null;
    }

    // Check if this text is an alarm creation request or model confirmation
    const isAlarmRequest =
      clean.includes('alarm') ||
      clean.includes('timer') ||
      clean.includes('wake me up') ||
      clean.includes('remind me') ||
      clean.includes('alert me') ||
      clean.includes('countdown');

    if (!isAlarmRequest) return null;

    let durationSeconds: number | undefined;
    let targetTime: number | undefined;
    let label = 'Tactical Directive';

    // 1. Extract label if specified: "for [something]" or "to [something]"
    // e.g. "set alarm for 5 minutes for tea" or "alarm for 10 seconds to check reactor"
    const labelMatch = clean.match(/(?:for|to|called|named)\s+([a-zA-Z0-9\s]{2,30})$/);
    if (labelMatch && !labelMatch[1].match(/^\d+\s*(?:sec|min|hour|hr|second|minute)/)) {
      const candidate = labelMatch[1].trim();
      if (!candidate.includes('this time') && !candidate.includes('now') && !candidate.includes('today')) {
        label = candidate;
      }
    }

    // 2. Relative time: "in X minutes", "for X seconds", "1.5 hours", etc.
    const relativeRegex =
      /(\d+(?:\.\d+)?)\s*(seconds?|secs?|s\b|minutes?|mins?|m\b|hours?|hrs?|h\b)/i;
    const relMatch = clean.match(relativeRegex);

    if (relMatch) {
      const val = parseFloat(relMatch[1]);
      const unit = relMatch[2].toLowerCase();

      if (unit.startsWith('s')) {
        durationSeconds = Math.round(val);
      } else if (unit.startsWith('m')) {
        durationSeconds = Math.round(val * 60);
      } else if (unit.startsWith('h')) {
        durationSeconds = Math.round(val * 3600);
      }
    } else if (clean.includes('half an hour') || clean.includes('half hour')) {
      durationSeconds = 1800;
    } else if (clean.includes('an hour') || clean.includes('one hour')) {
      durationSeconds = 3600;
    } else if (clean.includes('a minute') || clean.includes('one minute')) {
      durationSeconds = 60;
    }

    // 3. Absolute clock time: "7:30 am", "8 pm", "14:30", "at 9:00", "7:30", "8 o'clock", "at 7", "for 7"
    if (!durationSeconds) {
      // 3A: HH:MM format like 7:30, 07:30, 14:30, with optional am/pm
      const clockWithMinutes = /(\d{1,2}):(\d{2})\s*(am|pm)?/i;
      const cwmMatch = clean.match(clockWithMinutes);
      if (cwmMatch) {
        let hours = parseInt(cwmMatch[1], 10);
        const minutes = parseInt(cwmMatch[2], 10);
        const ampm = cwmMatch[3] ? cwmMatch[3].toLowerCase() : null;

        if (ampm === 'pm' && hours < 12) hours += 12;
        if (ampm === 'am' && hours === 12) hours = 0;

        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
          const now = new Date();
          const target = new Date();
          target.setHours(hours, minutes, 0, 0);

          if (target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
          }

          targetTime = target.getTime();
          durationSeconds = Math.round((targetTime - now.getTime()) / 1000);
        }
      }

      // 3B: Hour only with am/pm or o'clock, e.g. "7 am", "8 pm", "8 o'clock", "7 oclock"
      if (!durationSeconds) {
        const hourOnlyRegex = /(\d{1,2})\s*(?:o'?clock|\s*(am|pm))\b/i;
        const hoMatch = clean.match(hourOnlyRegex);
        if (hoMatch) {
          let hours = parseInt(hoMatch[1], 10);
          const ampm = hoMatch[2] ? hoMatch[2].toLowerCase() : null;

          if (ampm === 'pm' && hours < 12) hours += 12;
          if (ampm === 'am' && hours === 12) hours = 0;

          if (hours >= 0 && hours <= 23) {
            const now = new Date();
            const target = new Date();
            target.setHours(hours, 0, 0, 0);

            if (target.getTime() <= now.getTime()) {
              target.setDate(target.getDate() + 1);
            }

            targetTime = target.getTime();
            durationSeconds = Math.round((targetTime - now.getTime()) / 1000);
          }
        }
      }

      // 3C: "at 7" or "for 7"
      if (!durationSeconds) {
        const atNumberMatch = clean.match(/(?:at|for)\s+(\d{1,2})\b/);
        if (atNumberMatch) {
          const num = parseInt(atNumberMatch[1], 10);
          if (num >= 1 && num <= 12) {
            const now = new Date();
            const target = new Date();
            let h = num;
            if (now.getHours() >= 12 && h < 12) {
              h += 12;
            }
            target.setHours(h, 0, 0, 0);
            if (target.getTime() <= now.getTime()) {
              target.setHours(target.getHours() + 12);
              if (target.getTime() <= now.getTime()) {
                target.setDate(target.getDate() + 1);
              }
            }
            targetTime = target.getTime();
            durationSeconds = Math.round((targetTime - now.getTime()) / 1000);
          }
        }
      }
    }

    // 4. "this time" / "set the alarm for this time" / "alarm for this time"
    // When the user specifies "this time", schedule an alarm for 10 minutes or next milestone
    if (!durationSeconds) {
      if (
        clean.includes('this time') ||
        clean.includes('set the alarm') ||
        clean.includes('set an alarm') ||
        clean.includes('make an alarm') ||
        clean.includes('create an alarm') ||
        clean.includes('set alarm')
      ) {
        durationSeconds = 600; // 10 minutes calibrated directive
        const now = new Date();
        const target = new Date(now.getTime() + 600 * 1000);
        targetTime = target.getTime();
        label = 'Scheduled Directive // Calibrated Time';
      }
    }

    if (durationSeconds && durationSeconds > 0) {
      return {
        durationSeconds,
        targetTime,
        label,
      };
    }

    return null;
  }

  /**
   * Parses model verbal confirmation like:
   * "Alarm set for 5 minutes, Sir."
   * "Alarm scheduled for 7:30 AM, Sir."
   * "Setting an alarm for 10 minutes."
   * "I have set your alarm for 15 minutes."
   * "Alarm calibrated for this time, Sir."
   */
  public parseModelSpokenAlarm(text: string): { durationSeconds?: number; targetTime?: number; label?: string } | null {
    if (!text) return null;
    const clean = text.toLowerCase().trim();

    // Check if the model confirmed an alarm action
    const hasConfirmation =
      (clean.includes('alarm') || clean.includes('timer')) &&
      (clean.includes('set') ||
       clean.includes('calibrated') ||
       clean.includes('scheduled') ||
       clean.includes('created') ||
       clean.includes('activated') ||
       clean.includes('started') ||
       clean.includes('programmed') ||
       clean.includes('confirmed'));

    if (!hasConfirmation) return null;

    return this.parseAlarmIntent(clean);
  }

  public isDismissAlarmIntent(text: string): boolean {
    if (!text) return false;
    const clean = text.toLowerCase().trim();
    return (
      (clean.includes('dismiss') && (clean.includes('alarm') || clean.includes('timer') || clean.includes('alert') || clean.includes('it'))) ||
      (clean.includes('stop') && (clean.includes('alarm') || clean.includes('timer') || clean.includes('ringing') || clean.includes('beeping'))) ||
      (clean.includes('turn off') && (clean.includes('alarm') || clean.includes('timer'))) ||
      (clean.includes('shut off') && (clean.includes('alarm') || clean.includes('timer'))) ||
      (clean.includes('cancel') && (clean.includes('alarm') || clean.includes('timer') || clean.includes('alarms'))) ||
      (clean.includes('silence') && (clean.includes('alarm') || clean.includes('timer'))) ||
      clean === 'stop' ||
      clean === 'dismiss' ||
      clean === 'stop alarm' ||
      clean === 'silence'
    );
  }

  public isSnoozeAlarmIntent(text: string): boolean {
    if (!text) return false;
    const clean = text.toLowerCase().trim();
    return (
      clean.includes('snooze') ||
      clean.includes('remind me in 5 minutes') ||
      clean.includes('give me 5 minutes')
    );
  }
}

export const alarmManager = new StarkAlarmManager();
