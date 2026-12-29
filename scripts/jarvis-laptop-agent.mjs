#!/usr/bin/env node
/**
 * J.A.R.V.I.S. Local Laptop Automation Agent
 * ------------------------------------------
 * Features:
 *   1. Native OS Cursor/Keyboard/Window/Screen Automation:
 *      - Windows 10/11: Built-in PowerShell + user32.dll/.NET via temp .ps1 file (no ENAMETOOLONG, zero C++ addons)
 *      - macOS: Built-in osascript JXA + CoreGraphics + screencapture
 *      - Linux: xdotool + scrot/import + xdg-open
 *   2. Dual-Path Connectivity (works even behind Cloud Run / AI Studio 302 auth proxies):
 *      - Built-in Local Browser Relay on ws://127.0.0.1:47821 (zero extra dependencies!)
 *      - Direct outbound WebSocket to --server wss://.../laptop-ws when reachable
 *
 * Usage:
 *   node jarvis-laptop-agent.mjs --token YOUR_PAIRING_TOKEN [--server wss://HOST/laptop-ws] [--local-port 47821]
 */

import os from 'os';
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import { spawn, execFile } from 'child_process';

const args = process.argv.slice(2);
function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1].trim() : '';
}

const SERVER_URL = (getArg('--server') || process.env.JARVIS_SERVER_URL || '').trim();
const PAIRING_TOKEN = (getArg('--token') || process.env.JARVIS_PAIRING_TOKEN || '').trim();
const LOCAL_PORT = Math.max(1024, Math.min(65535, Number(getArg('--local-port') || process.env.JARVIS_LOCAL_PORT || 47821)));
const PLATFORM = os.platform(); // 'win32' | 'darwin' | 'linux'
const HOSTNAME = os.hostname();

if (!PAIRING_TOKEN || PAIRING_TOKEN.length < 16) {
  console.error('[J.A.R.V.I.S. Agent] Missing or invalid pairing token. Pass --token <TOKEN> or use the 1-Click Launcher from J.A.R.V.I.S.');
  process.exit(1);
}

const TOKEN_DIGEST = crypto.createHash('sha256').update(PAIRING_TOKEN).digest();
function isTokenValid(candidate) {
  const clean = String(candidate || '').trim();
  if (!clean || clean.length < 16) return false;
  const candDigest = crypto.createHash('sha256').update(clean).digest();
  return crypto.timingSafeEqual(candDigest, TOKEN_DIGEST);
}

const SAFE_APP_ALIASES = {
  chrome: { win32: 'chrome', darwin: 'Google Chrome', linux: 'google-chrome' },
  'google chrome': { win32: 'chrome', darwin: 'Google Chrome', linux: 'google-chrome' },
  edge: { win32: 'msedge', darwin: 'Microsoft Edge', linux: 'microsoft-edge' },
  'microsoft edge': { win32: 'msedge', darwin: 'Microsoft Edge', linux: 'microsoft-edge' },
  brave: { win32: 'brave', darwin: 'Brave Browser', linux: 'brave-browser' },
  firefox: { win32: 'firefox', darwin: 'Firefox', linux: 'firefox' },
  browser: { win32: 'https://www.google.com', darwin: 'Safari', linux: 'xdg-open' },
  notepad: { win32: 'notepad', darwin: 'TextEdit', linux: 'gedit' },
  calculator: { win32: 'calc', darwin: 'Calculator', linux: 'gnome-calculator' },
  calc: { win32: 'calc', darwin: 'Calculator', linux: 'gnome-calculator' },
  explorer: { win32: 'explorer', darwin: 'Finder', linux: 'nautilus' },
  'file explorer': { win32: 'explorer', darwin: 'Finder', linux: 'nautilus' },
  files: { win32: 'explorer', darwin: 'Finder', linux: 'nautilus' },
  finder: { win32: 'explorer', darwin: 'Finder', linux: 'nautilus' },
  terminal: { win32: 'wt', darwin: 'Terminal', linux: 'x-terminal-emulator' },
  cmd: { win32: 'cmd', darwin: 'Terminal', linux: 'x-terminal-emulator' },
  'command prompt': { win32: 'cmd', darwin: 'Terminal', linux: 'x-terminal-emulator' },
  powershell: { win32: 'powershell', darwin: 'Terminal', linux: 'x-terminal-emulator' },
  vscode: { win32: 'code', darwin: 'Visual Studio Code', linux: 'code' },
  'vs code': { win32: 'code', darwin: 'Visual Studio Code', linux: 'code' },
  'visual studio code': { win32: 'code', darwin: 'Visual Studio Code', linux: 'code' },
  code: { win32: 'code', darwin: 'Visual Studio Code', linux: 'code' },
  spotify: { win32: 'spotify:', darwin: 'Spotify', linux: 'spotify' },
  whatsapp: { win32: 'whatsapp:', darwin: 'WhatsApp', linux: 'whatsapp' },
  youtube: { win32: 'https://www.youtube.com', darwin: 'https://www.youtube.com', linux: 'https://www.youtube.com' },
  gmail: { win32: 'https://mail.google.com', darwin: 'https://mail.google.com', linux: 'https://mail.google.com' },
  settings: { win32: 'ms-settings:', darwin: 'System Settings', linux: 'gnome-control-center' },
  store: { win32: 'ms-windows-store:', darwin: 'App Store', linux: 'snap-store' },
  'microsoft store': { win32: 'ms-windows-store:', darwin: 'App Store', linux: 'snap-store' },
  camera: { win32: 'microsoft.windows.camera:', darwin: 'Photo Booth', linux: 'cheese' },
  clock: { win32: 'ms-clock:', darwin: 'Clock', linux: 'gnome-clocks' },
  photos: { win32: 'ms-photos:', darwin: 'Photos', linux: 'eog' },
  snipping: { win32: 'snippingtool', darwin: 'Screenshot', linux: 'gnome-screenshot' },
  'snipping tool': { win32: 'snippingtool', darwin: 'Screenshot', linux: 'gnome-screenshot' },
  taskmgr: { win32: 'taskmgr', darwin: 'Activity Monitor', linux: 'gnome-system-monitor' },
  'task manager': { win32: 'taskmgr', darwin: 'Activity Monitor', linux: 'gnome-system-monitor' },
  'control panel': { win32: 'control', darwin: 'System Settings', linux: 'gnome-control-center' },
  control: { win32: 'control', darwin: 'System Settings', linux: 'gnome-control-center' },
  paint: { win32: 'mspaint', darwin: 'Preview', linux: 'gimp' },
  word: { win32: 'winword', darwin: 'Microsoft Word', linux: 'libreoffice' },
  excel: { win32: 'excel', darwin: 'Microsoft Excel', linux: 'libreoffice' },
  powerpoint: { win32: 'powerpnt', darwin: 'Microsoft PowerPoint', linux: 'libreoffice' },
  outlook: { win32: 'outlook', darwin: 'Microsoft Outlook', linux: 'thunderbird' },
  onenote: { win32: 'onenote:', darwin: 'Microsoft OneNote', linux: 'onenote' },
  teams: { win32: 'msteams:', darwin: 'Microsoft Teams', linux: 'teams' },
  discord: { win32: 'discord', darwin: 'Discord', linux: 'discord' },
  telegram: { win32: 'telegram', darwin: 'Telegram', linux: 'telegram-desktop' },
  vlc: { win32: 'vlc', darwin: 'VLC', linux: 'vlc' },
  zoom: { win32: 'zoom', darwin: 'zoom.us', linux: 'zoom' },
  slack: { win32: 'slack', darwin: 'Slack', linux: 'slack' },
  steam: { win32: 'steam', darwin: 'Steam', linux: 'steam' },
  obs: { win32: 'obs64', darwin: 'OBS', linux: 'obs' },
  wordpad: { win32: 'write', darwin: 'TextEdit', linux: 'gedit' },
  'device manager': { win32: 'devmgmt.msc', darwin: 'System Information', linux: 'hardinfo' },
  'registry editor': { win32: 'regedit', darwin: 'Terminal', linux: 'dconf-editor' },
  magnifier: { win32: 'magnify', darwin: 'Zoom', linux: 'kmag' },
};

function isValidHttpUrl(str) {
  try {
    const u = new URL(String(str || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function execFileAsync(cmd, cmdArgs, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, cmdArgs, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
      } else {
        resolve({ stdout: stdout || '', stderr: stderr || '' });
      }
    });
  });
}

// =========================================================================
// WINDOWS PERSISTENT POWER-SHELL BRIDGE (Writes .ps1 file -> zero ENAMETOOLONG)
// =========================================================================
class WindowsDriver {
  constructor() {
    this.proc = null;
    this.readyPromise = null;
    this.pending = [];
    this.lineBuffer = '';
  }

  async ensureStarted() {
    if (this.proc && !this.proc.killed && this.readyPromise) {
      return this.readyPromise;
    }

    this.readyPromise = new Promise((resolve, reject) => {
      const psScript = `
$ErrorActionPreference = 'Stop'

$csharp = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

public class JarvisWinNative {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("shcore.dll")] public static extern int SetProcessDpiAwareness(int awareness);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public MOUSEINPUT mi;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx; public int dy; public int mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }

  public const uint INPUT_MOUSE = 0;
  public const uint INPUT_KEYBOARD = 1;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const uint KEYEVENTF_UNICODE = 0x0004;

  public const uint MOUSEEVENTF_MOVE = 0x0001;
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  public const uint MOUSEEVENTF_WHEEL = 0x0800;
  public const uint MOUSEEVENTF_HWHEEL = 0x01000;
  public const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
  public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

  public static void InitDpi() {
    try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch {}
    try { SetProcessDpiAwareness(2); } catch {}
    try { SetProcessDPIAware(); } catch {}
  }

  public static int ScreenWidth() { return Math.Max(1, GetSystemMetrics(0)); }
  public static int ScreenHeight() { return Math.Max(1, GetSystemMetrics(1)); }

  public static POINT CursorPos() {
    POINT p; GetCursorPos(out p); return p;
  }

  private static void SendMouseAbs(int x, int y, uint flags, int data = 0) {
    int vx = GetSystemMetrics(76);
    int vy = GetSystemMetrics(77);
    int vw = Math.Max(1, GetSystemMetrics(78));
    int vh = Math.Max(1, GetSystemMetrics(79));
    if (vw <= 1) vw = ScreenWidth();
    if (vh <= 1) vh = ScreenHeight();
    int ax = (int)Math.Round(((x - vx) * 65535.0) / Math.Max(1, vw - 1));
    int ay = (int)Math.Round(((y - vy) * 65535.0) / Math.Max(1, vh - 1));
    ax = Math.Max(0, Math.Min(65535, ax));
    ay = Math.Max(0, Math.Min(65535, ay));
    INPUT inp = new INPUT { type = INPUT_MOUSE };
    inp.U.mi.dx = ax;
    inp.U.mi.dy = ay;
    inp.U.mi.mouseData = data;
    inp.U.mi.dwFlags = flags | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
    SendInput(1, new INPUT[] { inp }, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void MoveTo(int targetX, int targetY) {
    int sw = ScreenWidth();
    int sh = ScreenHeight();
    int tx = Math.Max(0, Math.Min(sw - 1, targetX));
    int ty = Math.Max(0, Math.Min(sh - 1, targetY));
    POINT start;
    GetCursorPos(out start);
    int dist = Math.Abs(tx - start.X) + Math.Abs(ty - start.Y);
    if (dist > 24) {
      int steps = 3;
      for (int i = 1; i < steps; i++) {
        double t = (double)i / steps;
        int nx = (int)Math.Round(start.X + (tx - start.X) * t);
        int ny = (int)Math.Round(start.Y + (ty - start.Y) * t);
        SetCursorPos(nx, ny);
        SendMouseAbs(nx, ny, MOUSEEVENTF_MOVE);
        Thread.Sleep(5);
      }
    }
    SetCursorPos(tx, ty);
    SendMouseAbs(tx, ty, MOUSEEVENTF_MOVE);
  }

  public static void ClickButton(string button) {
    string b = (button ?? "left").ToLowerInvariant();
    POINT cur = CursorPos();
    if (b == "right") {
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_RIGHTDOWN);
      Thread.Sleep(8);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_RIGHTUP);
    } else if (b == "middle") {
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_MIDDLEDOWN);
      Thread.Sleep(8);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_MIDDLEUP);
    } else if (b == "double") {
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTDOWN);
      Thread.Sleep(8);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTUP);
      Thread.Sleep(25);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTDOWN);
      Thread.Sleep(8);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTUP);
    } else {
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTDOWN);
      Thread.Sleep(8);
      SendMouseAbs(cur.X, cur.Y, MOUSEEVENTF_LEFTUP);
    }
  }

  public static void Drag(int x1, int y1, int x2, int y2) {
    MoveTo(x1, y1);
    SendMouseAbs(x1, y1, MOUSEEVENTF_LEFTDOWN);
    Thread.Sleep(15);
    MoveTo(x2, y2);
    Thread.Sleep(15);
    SendMouseAbs(x2, y2, MOUSEEVENTF_LEFTUP);
  }

  public static void ScrollWheel(int delta, bool horizontal) {
    mouse_event(horizontal ? MOUSEEVENTF_HWHEEL : MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
  }

  public static void TypeUnicode(string text) {
    if (string.IsNullOrEmpty(text)) return;
    int sz = Marshal.SizeOf(typeof(INPUT));
    List<INPUT> batch = new List<INPUT>(text.Length * 2);
    foreach (char c in text) {
      if (c == '\\r') continue;
      if (c == '\\n') {
        INPUT retDown = new INPUT { type = INPUT_KEYBOARD };
        retDown.U.ki.wVk = 0x0D;
        INPUT retUp = new INPUT { type = INPUT_KEYBOARD };
        retUp.U.ki.wVk = 0x0D;
        retUp.U.ki.dwFlags = KEYEVENTF_KEYUP;
        batch.Add(retDown);
        batch.Add(retUp);
      } else {
        INPUT down = new INPUT { type = INPUT_KEYBOARD };
        down.U.ki.wVk = 0;
        down.U.ki.wScan = (ushort)c;
        down.U.ki.dwFlags = KEYEVENTF_UNICODE;
        INPUT up = new INPUT { type = INPUT_KEYBOARD };
        up.U.ki.wVk = 0;
        up.U.ki.wScan = (ushort)c;
        up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
        batch.Add(down);
        batch.Add(up);
      }
      if (batch.Count >= 120) {
        SendInput((uint)batch.Count, batch.ToArray(), sz);
        batch.Clear();
        Thread.Sleep(2);
      }
    }
    if (batch.Count > 0) {
      SendInput((uint)batch.Count, batch.ToArray(), sz);
    }
  }

  public static void PressVkList(byte[] vks) {
    if (vks == null || vks.Length == 0) return;
    foreach (byte vk in vks) {
      keybd_event(vk, 0, 0, UIntPtr.Zero);
      Thread.Sleep(10);
    }
    for (int i = vks.Length - 1; i >= 0; i--) {
      keybd_event(vks[i], 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
      Thread.Sleep(8);
    }
  }

  public static string ActiveWindowTitle() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "";
    StringBuilder sb = new StringBuilder(256);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  public static List<string> ListWindowTitles() {
    List<string> list = new List<string>();
    EnumWindows((h, lp) => {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(256);
      int len = GetWindowText(h, sb, sb.Capacity);
      if (len > 0) {
        string t = sb.ToString().Trim();
        if (!string.IsNullOrEmpty(t) && t != "Program Manager" && t != "Default IME" && t != "MSCTFIME UI") {
          list.Add(t);
        }
      }
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static string FocusByTitle(string query) {
    string q = (query ?? "").Trim().ToLowerInvariant();
    if (string.IsNullOrEmpty(q)) return "";
    IntPtr match = IntPtr.Zero;
    string matchTitle = "";
    EnumWindows((h, lp) => {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(256);
      int len = GetWindowText(h, sb, sb.Capacity);
      if (len > 0) {
        string t = sb.ToString().Trim();
        if (t.ToLowerInvariant().Contains(q)) {
          match = h;
          matchTitle = t;
          return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    if (match != IntPtr.Zero) {
      ShowWindowAsync(match, 9);
      Thread.Sleep(40);
      SetForegroundWindow(match);
      return matchTitle;
    }
    return "";
  }
}
'@
Add-Type -TypeDefinition $csharp
[JarvisWinNative]::InitDpi()
Add-Type -AssemblyName System.Drawing

$vkMap = @{
  'enter' = 0x0D; 'return' = 0x0D; 'tab' = 0x09; 'space' = 0x20; 'escape' = 0x1B; 'esc' = 0x1B;
  'backspace' = 0x08; 'delete' = 0x2E; 'del' = 0x2E; 'insert' = 0x2D;
  'up' = 0x26; 'down' = 0x28; 'left' = 0x25; 'right' = 0x27;
  'home' = 0x24; 'end' = 0x23; 'pageup' = 0x21; 'pagedown' = 0x22;
  'ctrl' = 0x11; 'control' = 0x11; 'alt' = 0x12; 'shift' = 0x10; 'win' = 0x5B; 'cmd' = 0x5B; 'meta' = 0x5B;
  'media_next' = 0xB0; 'media_prev' = 0xB1; 'media_stop' = 0xB2; 'media_play_pause' = 0xB3; 'play_pause' = 0xB3;
  'volume_mute' = 0xAD; 'mute' = 0xAD; 'volume_down' = 0xAE; 'volume_up' = 0xAF;
  'f1'=0x70;'f2'=0x71;'f3'=0x72;'f4'=0x73;'f5'=0x74;'f6'=0x75;'f7'=0x76;'f8'=0x77;'f9'=0x78;'f10'=0x79;'f11'=0x7A;'f12'=0x7B;
  '0'=0x30;'1'=0x31;'2'=0x32;'3'=0x33;'4'=0x34;'5'=0x35;'6'=0x36;'7'=0x37;'8'=0x38;'9'=0x39;
  'a'=0x41;'b'=0x42;'c'=0x43;'d'=0x44;'e'=0x45;'f'=0x46;'g'=0x47;'h'=0x48;'i'=0x49;'j'=0x4A;'k'=0x4B;'l'=0x4C;'m'=0x4D;
  'n'=0x4E;'o'=0x4F;'p'=0x50;'q'=0x51;'r'=0x52;'s'=0x53;'t'=0x54;'u'=0x55;'v'=0x56;'w'=0x57;'x'=0x58;'y'=0x59;'z'=0x5A
}

function Resolve-Vk([string]$k) {
  $n = $k.Trim().ToLowerInvariant()
  if ($vkMap.ContainsKey($n)) { return [byte]$vkMap[$n] }
  return $null
}

function Get-FastInfoObj {
  $sw = [JarvisWinNative]::ScreenWidth()
  $sh = [JarvisWinNative]::ScreenHeight()
  $cp = [JarvisWinNative]::CursorPos()
  $active = [JarvisWinNative]::ActiveWindowTitle()
  return @{
    platform = 'win32'
    screenWidth = $sw
    screenHeight = $sh
    cursorX = $cp.X
    cursorY = $cp.Y
    activeWindow = $active
  }
}

function Get-InfoObj {
  $base = Get-FastInfoObj
  $base.openWindows = @([JarvisWinNative]::ListWindowTitles() | Select-Object -First 25)
  return $base
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $trimmed = $line.Trim()
  if (-not $trimmed) { continue }
  $req = $null
  try {
    $json = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($trimmed))
    $req = $json | ConvertFrom-Json
    $cmd = [string]$req.cmd
    $out = @{ id = $req.id; ok = $true }

    $sw = [JarvisWinNative]::ScreenWidth()
    $sh = [JarvisWinNative]::ScreenHeight()

    switch ($cmd) {
      'get_fast_info' {
        $out.data = Get-FastInfoObj
      }
      'get_info' {
        $out.data = Get-InfoObj
      }
      'move_cursor' {
        $x = [int]$req.x; $y = [int]$req.y
        [JarvisWinNative]::MoveTo($x, $y)
        $out.data = @{ x = $x; y = $y; info = (Get-FastInfoObj) }
      }
      'mouse_click' {
        if ($null -ne $req.x -and $null -ne $req.y) {
          [JarvisWinNative]::MoveTo([int]$req.x, [int]$req.y)
          Start-Sleep -Milliseconds 6
        }
        $btn = if ($req.button) { [string]$req.button } else { 'left' }
        [JarvisWinNative]::ClickButton($btn)
        $out.data = @{ button = $btn; info = (Get-FastInfoObj) }
      }
      'mouse_drag' {
        [JarvisWinNative]::Drag([int]$req.fromX, [int]$req.fromY, [int]$req.toX, [int]$req.toY)
        $out.data = @{ info = (Get-FastInfoObj) }
      }
      'mouse_scroll' {
        if ($null -ne $req.x -and $null -ne $req.y) {
          [JarvisWinNative]::MoveTo([int]$req.x, [int]$req.y)
        }
        $amt = if ($req.amount) { [int]$req.amount } else { 420 }
        $dir = if ($req.direction) { ([string]$req.direction).ToLowerInvariant() } else { 'down' }
        $horiz = ($dir -eq 'left' -or $dir -eq 'right')
        $delta = if ($dir -eq 'down' -or $dir -eq 'left') { -$amt } else { $amt }
        [JarvisWinNative]::ScrollWheel($delta, $horiz)
        $out.data = @{ direction = $dir; info = (Get-FastInfoObj) }
      }
      'type_text' {
        $txt = [string]$req.text
        [JarvisWinNative]::TypeUnicode($txt)
        if ($req.pressEnter -eq $true) {
          Start-Sleep -Milliseconds 10
          [JarvisWinNative]::PressVkList(@([byte]0x0D))
        }
        $out.data = @{ typedLength = $txt.Length; info = (Get-FastInfoObj) }
      }
      'press_key' {
        $vk = Resolve-Vk ([string]$req.key)
        if ($null -eq $vk) { throw "Unsupported key: $($req.key)" }
        [JarvisWinNative]::PressVkList(@($vk))
        $out.data = @{ key = $req.key; info = (Get-FastInfoObj) }
      }
      'hotkey' {
        $vks = New-Object System.Collections.Generic.List[byte]
        foreach ($k in $req.keys) {
          $vk = Resolve-Vk ([string]$k)
          if ($null -ne $vk) { $vks.Add($vk) }
        }
        if ($vks.Count -eq 0) { throw "No valid keys in hotkey" }
        [JarvisWinNative]::PressVkList($vks.ToArray())
        $out.data = @{ keys = $req.keys; info = (Get-FastInfoObj) }
      }
      'list_windows' {
        $out.data = @{ openWindows = @([JarvisWinNative]::ListWindowTitles() | Select-Object -First 30); activeWindow = [JarvisWinNative]::ActiveWindowTitle() }
      }
      'focus_window' {
        $matched = [JarvisWinNative]::FocusByTitle([string]$req.titleQuery)
        $out.data = @{ matched = ($matched -ne ''); title = $matched; info = (Get-FastInfoObj) }
      }
      'index_apps' {
        $apps = @()
        try {
          foreach ($sa in (Get-StartApps)) {
            if ($sa.Name -and $sa.AppID) {
              $apps += @{ name = [string]$sa.Name; target = ("shell:AppsFolder\" + [string]$sa.AppID) }
            }
          }
        } catch {}
        $lnkDirs = @(
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs",
          "$env:AppData\Microsoft\Windows\Start Menu\Programs",
          "$env:UserProfile\Desktop"
        )
        foreach ($d in $lnkDirs) {
          if (Test-Path $d) {
            Get-ChildItem -Path $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
              $apps += @{ name = $_.BaseName; target = $_.FullName }
            }
          }
        }
        $regRoots = @(
          'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\*',
          'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\*'
        )
        foreach ($rp in $regRoots) {
          Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue | ForEach-Object {
            $exe = $_.'(default)'
            $nm = ($_.PSChildName -replace '\.exe$','')
            if ($exe -and $nm) { $apps += @{ name = $nm; target = [string]$exe } }
          }
        }
        $out.data = @{ apps = $apps }
      }
      'open_target' {
        $target = [string]$req.target
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $target
        if ($null -ne $req.args -and ([string]$req.args).Length -gt 0) {
          $psi.Arguments = [string]$req.args
        }
        $psi.UseShellExecute = $true
        [System.Diagnostics.Process]::Start($psi) | Out-Null
        $out.data = @{ launched = $target }
      }
      'capture_screen' {
        $bmp = New-Object System.Drawing.Bitmap($sw, $sh)
        $gfx = [System.Drawing.Graphics]::FromImage($bmp)
        $gfx.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
        $gfx.Dispose()

        $isFast = ($req.fast -eq $true)
        $maxDim = if ($req.maxDim) { [int]$req.maxDim } elseif ($isFast) { 840 } else { 1120 }
        $jpgQuality = if ($req.quality) { [long]$req.quality } elseif ($isFast) { [long]55 } else { [long]70 }
        $scale = [Math]::Min(1.0, $maxDim / [double][Math]::Max($sw, $sh))
        $iw = [Math]::Max(320, [int][Math]::Round($sw * $scale))
        $ih = [Math]::Max(180, [int][Math]::Round($sh * $scale))
        $scaled = if ($scale -lt 0.999) {
          $sBmp = New-Object System.Drawing.Bitmap($iw, $ih)
          $sGfx = [System.Drawing.Graphics]::FromImage($sBmp)
          $sGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
          $sGfx.DrawImage($bmp, 0, 0, $iw, $ih)
          $sGfx.Dispose()
          $bmp.Dispose()
          $sBmp
        } else { $bmp }

        $ms = New-Object System.IO.MemoryStream
        $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
        $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, $jpgQuality)
        $scaled.Save($ms, $jpegCodec, $encParams)
        $b64 = [Convert]::ToBase64String($ms.ToArray())
        $ms.Dispose()
        $scaled.Dispose()
        $info = Get-FastInfoObj
        $info.imageWidth = $iw
        $info.imageHeight = $ih
        $info.mimeType = 'image/jpeg'
        $info.imageBase64 = $b64
        $out.data = $info
      }
      default {
        throw "Unknown command: $cmd"
      }
    }

    [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 6))
    [Console]::Out.Flush()
  } catch {
    $errOut = @{ id = if ($req) { $req.id } else { '' }; ok = $false; error = $_.Exception.Message }
    [Console]::Out.WriteLine(($errOut | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}
`;
      const psPath = path.join(os.tmpdir(), 'jarvis-win-driver-v2.ps1');
      fs.writeFileSync(psPath, '\uFEFF' + psScript, 'utf8');

      const child = spawn(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psPath],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
      this.proc = child;

      let initSettled = false;
      const handleLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line) return;
        let parsed;
        try {
          parsed = JSON.parse(line);
        } catch {
          return;
        }
        if (!initSettled && parsed.ready) {
          initSettled = true;
          resolve(true);
          return;
        }
        const idx = parsed.id ? this.pending.findIndex((p) => p.id === parsed.id) : 0;
        const entry = idx >= 0 ? this.pending.splice(idx, 1)[0] : this.pending.shift();
        if (entry) {
          clearTimeout(entry.timer);
          if (parsed.ok) entry.resolve(parsed.data);
          else entry.reject(new Error(parsed.error || 'Windows driver error'));
        }
      };

      child.stdout.on('data', (chunk) => {
        this.lineBuffer += chunk.toString('utf8');
        const lines = this.lineBuffer.split(/\r?\n/);
        this.lineBuffer = lines.pop() || '';
        for (const l of lines) handleLine(l);
      });

      child.stderr.on('data', (d) => {
        const msg = d.toString('utf8').trim();
        if (msg) console.warn('[WinDriver]', msg);
      });

      child.on('error', (err) => {
        this.proc = null;
        this.readyPromise = null;
        if (!initSettled) {
          initSettled = true;
          reject(err);
        }
      });

      child.on('exit', (code) => {
        this.proc = null;
        this.readyPromise = null;
        while (this.pending.length > 0) {
          const item = this.pending.shift();
          clearTimeout(item.timer);
          item.reject(new Error(`PowerShell driver exited (${code})`));
        }
        if (!initSettled) {
          initSettled = true;
          reject(new Error(`PowerShell driver failed to start (${code})`));
        }
      });
    });

    return this.readyPromise;
  }

  async run(cmd, params = {}, timeoutMs = 15000) {
    await this.ensureStarted();
    return new Promise((resolve, reject) => {
      const id = 'w-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        const idx = this.pending.findIndex((p) => p.id === id);
        if (idx >= 0) this.pending.splice(idx, 1);
        reject(new Error(`Windows command ${cmd} timed out`));
      }, timeoutMs);
      this.pending.push({ id, resolve, reject, timer });
      const b64 = Buffer.from(JSON.stringify({ id, cmd, ...params }), 'utf8').toString('base64');
      this.proc.stdin.write(b64 + '\n');
    });
  }
}

// =========================================================================
// MACOS DRIVER (Built-in osascript JXA + CoreGraphics + screencapture)
// =========================================================================
class MacDriver {
  async runJxa(scriptBody) {
    const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', scriptBody], 12000);
    return stdout.trim();
  }

  async getInfo() {
    const out = await this.runJxa(`
      ObjC.import('AppKit');
      ObjC.import('CoreGraphics');
      var f = $.NSScreen.mainScreen.frame;
      var loc = $.NSEvent.mouseLocation;
      var se = Application('System Events');
      var procs = se.applicationProcesses.whose({ visible: true });
      var names = [];
      for (var i = 0; i < procs.length && i < 20; i++) {
        names.push(procs[i].name());
      }
      var front = se.applicationProcesses.whose({ frontmost: true })[0];
      JSON.stringify({
        platform: 'darwin',
        screenWidth: Math.round(f.size.width),
        screenHeight: Math.round(f.size.height),
        cursorX: Math.round(loc.x),
        cursorY: Math.round(f.size.height - loc.y),
        activeWindow: front ? front.name() : '',
        openWindows: names
      });
    `);
    return JSON.parse(out);
  }

  async run(cmd, params = {}) {
    switch (cmd) {
      case 'get_info':
        return this.getInfo();
      case 'move_cursor': {
        const x = Number(params.x || 0);
        const y = Number(params.y || 0);
        await this.runJxa(`
          ObjC.import('CoreGraphics');
          var ev = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, $.CGPointMake(${x}, ${y}), $.kCGMouseButtonLeft);
          $.CGEventPost($.kCGHIDEventTap, ev);
        `);
        return { x, y, info: await this.getInfo() };
      }
      case 'mouse_click': {
        const x = Number(params.x ?? -1);
        const y = Number(params.y ?? -1);
        const btn = String(params.button || 'left').toLowerCase();
        await this.runJxa(`
          ObjC.import('CoreGraphics');
          ObjC.import('AppKit');
          var pt = (${x} >= 0 && ${y} >= 0) ? $.CGPointMake(${x}, ${y}) : (function(){
            var f = $.NSScreen.mainScreen.frame; var loc = $.NSEvent.mouseLocation;
            return $.CGPointMake(loc.x, f.size.height - loc.y);
          })();
          var move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft);
          $.CGEventPost($.kCGHIDEventTap, move);
          delay(0.05);
          var isRight = ${btn === 'right' ? 'true' : 'false'};
          var downType = isRight ? $.kCGEventRightMouseDown : $.kCGEventLeftMouseDown;
          var upType = isRight ? $.kCGEventRightMouseUp : $.kCGEventLeftMouseUp;
          var cgBtn = isRight ? $.kCGMouseButtonRight : $.kCGMouseButtonLeft;
          var clicks = ${btn === 'double' ? 2 : 1};
          for (var c = 1; c <= clicks; c++) {
            var d = $.CGEventCreateMouseEvent(null, downType, pt, cgBtn);
            $.CGEventSetIntegerValueField(d, $.kCGMouseEventClickState, c);
            $.CGEventPost($.kCGHIDEventTap, d);
            var u = $.CGEventCreateMouseEvent(null, upType, pt, cgBtn);
            $.CGEventSetIntegerValueField(u, $.kCGMouseEventClickState, c);
            $.CGEventPost($.kCGHIDEventTap, u);
            delay(0.04);
          }
        `);
        return { button: btn, info: await this.getInfo() };
      }
      case 'mouse_scroll': {
        const dir = String(params.direction || 'down').toLowerCase();
        const delta = dir === 'down' ? -6 : 6;
        await this.runJxa(`
          ObjC.import('CoreGraphics');
          var ev = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitLine, 1, ${delta});
          $.CGEventPost($.kCGHIDEventTap, ev);
        `);
        return { direction: dir, info: await this.getInfo() };
      }
      case 'type_text': {
        const txt = JSON.stringify(String(params.text || ''));
        await this.runJxa(`
          var se = Application('System Events');
          se.keystroke(${txt});
          ${params.pressEnter ? 'delay(0.05); se.keyCode(36);' : ''}
        `);
        return { typedLength: String(params.text || '').length, info: await this.getInfo() };
      }
      case 'press_key': {
        const codeMap = {
          enter: 36, return: 36, tab: 48, space: 49, delete: 51, backspace: 51,
          escape: 53, esc: 53, left: 123, right: 124, down: 125, up: 126,
        };
        const k = String(params.key || '').toLowerCase();
        if (codeMap[k] !== undefined) {
          await this.runJxa(`Application('System Events').keyCode(${codeMap[k]});`);
        } else {
          await this.runJxa(`Application('System Events').keystroke(${JSON.stringify(k)});`);
        }
        return { key: k, info: await this.getInfo() };
      }
      case 'hotkey': {
        const keys = Array.isArray(params.keys) ? params.keys.map((x) => String(x).toLowerCase()) : [];
        const mods = [];
        let mainKey = '';
        for (const k of keys) {
          if (k === 'ctrl' || k === 'control') mods.push('control down');
          else if (k === 'cmd' || k === 'meta' || k === 'win') mods.push('command down');
          else if (k === 'alt' || k === 'option') mods.push('option down');
          else if (k === 'shift') mods.push('shift down');
          else mainKey = k;
        }
        if (mainKey) {
          await this.runJxa(`Application('System Events').keystroke(${JSON.stringify(mainKey)}, { using: ${JSON.stringify(mods)} });`);
        }
        return { keys, info: await this.getInfo() };
      }
      case 'list_windows':
        return this.getInfo();
      case 'focus_window': {
        const q = String(params.titleQuery || '').trim();
        const res = await this.runJxa(`
          var se = Application('System Events');
          var procs = se.applicationProcesses.whose({ visible: true });
          var matched = '';
          for (var i = 0; i < procs.length; i++) {
            var nm = procs[i].name();
            if (nm.toLowerCase().indexOf(${JSON.stringify(q.toLowerCase())}) >= 0) {
              Application(nm).activate();
              matched = nm;
              break;
            }
          }
          matched;
        `);
        return { matched: Boolean(res), title: res, info: await this.getInfo() };
      }
      case 'open_target': {
        const target = String(params.target || '').trim();
        if (isValidHttpUrl(target)) {
          await execFileAsync('open', [target]);
        } else {
          await execFileAsync('open', ['-a', target]);
        }
        await new Promise((r) => setTimeout(r, 600));
        return { launched: target, info: await this.getInfo() };
      }
      case 'capture_screen': {
        const tmpFile = path.join(os.tmpdir(), `jarvis-cap-${Date.now()}.jpg`);
        await execFileAsync('screencapture', ['-x', '-t', 'jpg', tmpFile], 8000);
        const buf = fs.readFileSync(tmpFile);
        try { fs.unlinkSync(tmpFile); } catch {}
        const info = await this.getInfo();
        return {
          ...info,
          imageWidth: info.screenWidth,
          imageHeight: info.screenHeight,
          mimeType: 'image/jpeg',
          imageBase64: buf.toString('base64'),
        };
      }
      default:
        throw new Error(`Unsupported command on macOS: ${cmd}`);
    }
  }
}

// =========================================================================
// LINUX DRIVER (xdotool + scrot/import + xdg-open)
// =========================================================================
class LinuxDriver {
  async getInfo() {
    let screenWidth = 1920;
    let screenHeight = 1080;
    try {
      const { stdout } = await execFileAsync('xdotool', ['getdisplaygeometry']);
      const [w, h] = stdout.trim().split(/\s+/).map(Number);
      if (w > 0 && h > 0) {
        screenWidth = w;
        screenHeight = h;
      }
    } catch {}
    let activeWindow = '';
    try {
      const { stdout } = await execFileAsync('xdotool', ['getactivewindow', 'getwindowname']);
      activeWindow = stdout.trim();
    } catch {}
    return { platform: 'linux', screenWidth, screenHeight, cursorX: 0, cursorY: 0, activeWindow, openWindows: activeWindow ? [activeWindow] : [] };
  }

  async run(cmd, params = {}) {
    switch (cmd) {
      case 'get_info':
        return this.getInfo();
      case 'move_cursor':
        await execFileAsync('xdotool', ['mousemove', String(Math.round(params.x || 0)), String(Math.round(params.y || 0))]);
        return { x: params.x, y: params.y, info: await this.getInfo() };
      case 'mouse_click': {
        if (params.x !== undefined && params.y !== undefined) {
          await execFileAsync('xdotool', ['mousemove', '--sync', String(Math.round(params.x)), String(Math.round(params.y))]);
        }
        const b = String(params.button || 'left').toLowerCase();
        if (b === 'double') await execFileAsync('xdotool', ['click', '--repeat', '2', '1']);
        else if (b === 'right') await execFileAsync('xdotool', ['click', '3']);
        else if (b === 'middle') await execFileAsync('xdotool', ['click', '2']);
        else await execFileAsync('xdotool', ['click', '1']);
        return { button: b, info: await this.getInfo() };
      }
      case 'mouse_scroll': {
        const dir = String(params.direction || 'down').toLowerCase();
        const btn = dir === 'up' ? '4' : '5';
        await execFileAsync('xdotool', ['click', '--repeat', '4', btn]);
        return { direction: dir, info: await this.getInfo() };
      }
      case 'type_text':
        await execFileAsync('xdotool', ['type', '--delay', '12', String(params.text || '')]);
        if (params.pressEnter) await execFileAsync('xdotool', ['key', 'Return']);
        return { typedLength: String(params.text || '').length, info: await this.getInfo() };
      case 'press_key':
        await execFileAsync('xdotool', ['key', String(params.key || 'Return')]);
        return { key: params.key, info: await this.getInfo() };
      case 'hotkey':
        await execFileAsync('xdotool', ['key', (params.keys || []).join('+')]);
        return { keys: params.keys, info: await this.getInfo() };
      case 'list_windows':
        return this.getInfo();
      case 'focus_window': {
        const { stdout } = await execFileAsync('xdotool', ['search', '--name', String(params.titleQuery || '')]);
        const winId = stdout.trim().split(/\r?\n/)[0];
        if (winId) await execFileAsync('xdotool', ['windowactivate', winId]);
        return { matched: Boolean(winId), title: winId || '', info: await this.getInfo() };
      }
      case 'open_target':
        await execFileAsync('xdg-open', [String(params.target || '')]);
        return { launched: params.target, info: await this.getInfo() };
      case 'capture_screen': {
        const tmpFile = path.join(os.tmpdir(), `jarvis-cap-${Date.now()}.jpg`);
        try {
          await execFileAsync('scrot', ['-q', '78', tmpFile], 8000);
        } catch {
          await execFileAsync('import', ['-window', 'root', tmpFile], 8000);
        }
        const buf = fs.readFileSync(tmpFile);
        try { fs.unlinkSync(tmpFile); } catch {}
        const info = await this.getInfo();
        return {
          ...info,
          imageWidth: info.screenWidth,
          imageHeight: info.screenHeight,
          mimeType: 'image/jpeg',
          imageBase64: buf.toString('base64'),
        };
      }
      default:
        throw new Error(`Unsupported command on Linux: ${cmd}`);
    }
  }
}

const driver = PLATFORM === 'win32' ? new WindowsDriver() : PLATFORM === 'darwin' ? new MacDriver() : new LinuxDriver();

let cachedScreenDims = { screenWidth: 1920, screenHeight: 1080, cursorX: 960, cursorY: 540, fetched: false };

function resolveNormalizedCoords(params, screenWidth, screenHeight) {
  let x = params.x !== undefined && params.x !== null && params.x !== '' ? Number(params.x) : undefined;
  let y = params.y !== undefined && params.y !== null && params.y !== '' ? Number(params.y) : undefined;
  if (Number.isNaN(x)) x = undefined;
  if (Number.isNaN(y)) y = undefined;

  const allowNorm = params.normalized !== false;
  if (allowNorm && x !== undefined && x >= 0 && x <= 1000) {
    x = Math.round((x / 1000) * screenWidth);
  }
  if (allowNorm && y !== undefined && y >= 0 && y <= 1000) {
    y = Math.round((y / 1000) * screenHeight);
  }
  if (x !== undefined) x = Math.max(0, Math.min(screenWidth - 1, Math.round(x)));
  if (y !== undefined) y = Math.max(0, Math.min(screenHeight - 1, Math.round(y)));
  return { x, y };
}

function updateCachedDimsFromResult(res) {
  const info = res?.info || res;
  if (info && typeof info.screenWidth === 'number' && info.screenWidth > 0) {
    cachedScreenDims = {
      screenWidth: info.screenWidth,
      screenHeight: info.screenHeight || 1080,
      cursorX: typeof info.cursorX === 'number' ? info.cursorX : cachedScreenDims.cursorX,
      cursorY: typeof info.cursorY === 'number' ? info.cursorY : cachedScreenDims.cursorY,
      fetched: true,
    };
  }
  return res;
}

function sanitizeNoteFilename(rawName) {
  const clean = String(rawName || '')
    .trim()
    .replace(/\.txt$/i, '')
    .replace(/[^a-zA-Z0-9._\-\s]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  if (clean) return `${clean}.txt`;
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  return `Jarvis_Note_${stamp}.txt`;
}

async function handleSaveNote(params = {}) {
  const content = String(params.content || params.text || '').trim();
  if (!content) throw new Error('Note content cannot be empty.');
  const desktopDir = path.join(os.homedir(), 'Desktop');
  const saveDir = fs.existsSync(desktopDir) ? desktopDir : os.homedir();
  const fileName = sanitizeNoteFilename(params.filename || params.title);
  const fullPath = path.join(saveDir, fileName);

  if (params.append && fs.existsSync(fullPath)) {
    fs.appendFileSync(fullPath, `\r\n${content}`, 'utf8');
  } else {
    fs.writeFileSync(fullPath, content, 'utf8');
  }

  let opened = false;
  if (params.openInNotepad !== false) {
    try {
      if (PLATFORM === 'win32') {
        spawn('notepad.exe', [fullPath], { detached: true, stdio: 'ignore' }).unref();
        opened = true;
      } else if (PLATFORM === 'darwin') {
        spawn('open', ['-a', 'TextEdit', fullPath], { detached: true, stdio: 'ignore' }).unref();
        opened = true;
      } else {
        spawn('xdg-open', [fullPath], { detached: true, stdio: 'ignore' }).unref();
        opened = true;
      }
    } catch {}
  }

  const infoCmd = PLATFORM === 'win32' ? 'get_fast_info' : 'get_info';
  const info = await driver.run(infoCmd).catch(() => cachedScreenDims);
  return updateCachedDimsFromResult({
    saved: true,
    fileName,
    filePath: fullPath,
    openedInNotepad: opened,
    bytes: Buffer.byteLength(content, 'utf8'),
    info,
  });
}

// =========================================================================
// INSTANT OS INSTALLED-APP INDEXER (Zero-lag launch of ANY app on laptop)
// =========================================================================
const appIndexMap = new Map(); // normalized lowercase name -> { name, target }
let appIndexBuilt = false;
let appIndexBuilding = null;

function normalizeAppKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\.exe$|\.lnk$|\.app$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function refreshAppIndex() {
  if (appIndexBuilding) return appIndexBuilding;
  appIndexBuilding = (async () => {
    try {
      if (PLATFORM === 'win32') {
        const res = await driver.run('index_apps', {}, 15000);
        const list = Array.isArray(res?.apps) ? res.apps : [];
        for (const item of list) {
          if (!item?.name || !item?.target) continue;
          const k = normalizeAppKey(item.name);
          if (k && !appIndexMap.has(k)) {
            appIndexMap.set(k, { name: item.name, target: item.target });
          }
          const compact = k.replace(/\s+/g, '');
          if (compact && !appIndexMap.has(compact)) {
            appIndexMap.set(compact, { name: item.name, target: item.target });
          }
        }
        appIndexBuilt = true;
        console.log(`[J.A.R.V.I.S. Agent] Indexed ${appIndexMap.size} Windows app shortcuts (instant launch ready).`);
      } else if (PLATFORM === 'darwin') {
        for (const dir of ['/Applications', path.join(os.homedir(), 'Applications')]) {
          if (!fs.existsSync(dir)) continue;
          for (const entry of fs.readdirSync(dir)) {
            if (entry.endsWith('.app')) {
              const name = entry.replace(/\.app$/i, '');
              const k = normalizeAppKey(name);
              if (k) appIndexMap.set(k, { name, target: name });
            }
          }
        }
        appIndexBuilt = true;
      } else {
        for (const dir of ['/usr/share/applications', path.join(os.homedir(), '.local/share/applications')]) {
          if (!fs.existsSync(dir)) continue;
          for (const entry of fs.readdirSync(dir)) {
            if (entry.endsWith('.desktop')) {
              const name = entry.replace(/\.desktop$/i, '');
              const k = normalizeAppKey(name);
              if (k) appIndexMap.set(k, { name, target: name });
            }
          }
        }
        appIndexBuilt = true;
      }
    } catch (err) {
      console.warn('[J.A.R.V.I.S. Agent] App index notice:', err?.message);
    } finally {
      appIndexBuilding = null;
    }
  })();
  return appIndexBuilding;
}

function resolveAnyAppTarget(rawTarget) {
  const raw = String(rawTarget || '').trim();
  if (!raw) throw new Error('Missing app or URL target.');
  if (isValidHttpUrl(raw)) return { target: raw, display: raw };

  const clean = normalizeAppKey(raw);
  const compact = clean.replace(/\s+/g, '');

  // 1. Check installed Start Menu / Store / Registry App Index first for exact installed app
  if (appIndexMap.has(clean)) {
    const hit = appIndexMap.get(clean);
    return { target: hit.target, display: hit.name };
  }
  if (appIndexMap.has(compact)) {
    const hit = appIndexMap.get(compact);
    return { target: hit.target, display: hit.name };
  }

  // 2. Check built-in OS protocol & executable aliases
  const lower = raw.toLowerCase();
  const alias = SAFE_APP_ALIASES[lower]?.[PLATFORM] || SAFE_APP_ALIASES[clean]?.[PLATFORM];
  if (alias) return { target: alias, display: raw };

  // 3. Fuzzy match inside installed app index (word/prefix/substring match)
  if (clean.length >= 2 && appIndexMap.size > 0) {
    let best = null;
    let bestScore = 0;
    for (const [k, v] of appIndexMap.entries()) {
      if (k === clean) { best = v; break; }
      if (k.startsWith(clean)) {
        const sc = 90 - (k.length - clean.length);
        if (sc > bestScore) { bestScore = sc; best = v; }
      } else if (k.includes(clean)) {
        const sc = 65 - (k.length - clean.length);
        if (sc > bestScore) { bestScore = sc; best = v; }
      }
    }
    if (best) return { target: best.target, display: best.name };
  }

  // 4. Safe direct executable / protocol pass-through
  if (/^[a-zA-Z0-9._\-\s:\\/]+$/.test(raw) && !/[&|;$`<>]/.test(raw) && raw.length <= 120) {
    return { target: raw, display: raw };
  }
  throw new Error(`Could not resolve safe app target: ${raw}`);
}

function launchInstantLocal(target) {
  const cleanTarget = String(target || '').trim().replace(/^"(.*)"$/, '$1');
  if (PLATFORM === 'win32') {
    // Sub-millisecond direct exe spawn when full path exists on disk
    if (/\.exe$/i.test(cleanTarget) && fs.existsSync(cleanTarget)) {
      spawn(cleanTarget, [], { detached: true, stdio: 'ignore' }).unref();
      return { launched: cleanTarget, method: 'exe_instant', info: cachedScreenDims };
    }
    // Reliable Windows URL launch preserving query params (?v=...&autoplay=1) without cmd shell escaping bugs
    if (/^https?:\/\//i.test(cleanTarget)) {
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', cleanTarget], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
      return { launched: cleanTarget, method: 'url_protocol_instant', info: cachedScreenDims };
    }
    // Sub-millisecond non-blocking Win32 launch via explorer.exe for shell:AppsFolder, protocols & .lnk files
    if (/^(shell:|ms-|whatsapp:|spotify:|msteams:|onenote:|microsoft\.windows\.camera:)/i.test(cleanTarget) || /\.(lnk|msc)$/i.test(cleanTarget)) {
      spawn('explorer.exe', [cleanTarget], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return { launched: cleanTarget, method: 'explorer_instant', info: cachedScreenDims };
    }
  } else if (PLATFORM === 'darwin') {
    if (isValidHttpUrl(cleanTarget)) {
      spawn('open', [cleanTarget], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('open', ['-a', cleanTarget], { detached: true, stdio: 'ignore' }).unref();
    }
    return { launched: cleanTarget, method: 'open_instant', info: cachedScreenDims };
  } else {
    spawn('xdg-open', [cleanTarget], { detached: true, stdio: 'ignore' }).unref();
    return { launched: cleanTarget, method: 'xdg_instant', info: cachedScreenDims };
  }
  return null;
}

async function handleAction(action, params = {}) {
  const fastInfoCmd = PLATFORM === 'win32' ? 'get_fast_info' : 'get_info';
  if (action === 'get_fast_info') {
    return updateCachedDimsFromResult(await driver.run(fastInfoCmd));
  }

  if (!cachedScreenDims.fetched && (action === 'move_cursor' || action === 'mouse_click' || action === 'mouse_scroll' || action === 'mouse_drag' || action === 'click_and_type')) {
    const info = await driver.run(fastInfoCmd).catch(() => cachedScreenDims);
    updateCachedDimsFromResult(info);
  }
  const sw = cachedScreenDims.screenWidth || 1920;
  const sh = cachedScreenDims.screenHeight || 1080;

  if (action === 'save_note') {
    return handleSaveNote(params);
  }

  if (action === 'click_and_type') {
    const resolved = resolveNormalizedCoords(params, sw, sh);
    if (resolved.x !== undefined || resolved.y !== undefined) {
      const tx = resolved.x !== undefined ? resolved.x : cachedScreenDims.cursorX;
      const ty = resolved.y !== undefined ? resolved.y : cachedScreenDims.cursorY;
      await driver.run('mouse_click', { x: tx, y: ty, button: params.button || 'left' });
      await new Promise((r) => setTimeout(r, 30));
    }
    const res = await driver.run('type_text', {
      text: String(params.text || ''),
      pressEnter: Boolean(params.pressEnter),
    });
    return updateCachedDimsFromResult(res);
  }

  if (action === 'move_cursor') {
    const dir = String(params.direction || '').trim().toLowerCase();
    const stepPx = Math.max(20, Math.min(800, Number(params.step || params.amount) || 220));
    let { x, y } = resolveNormalizedCoords(params, sw, sh);

    if (typeof params.dx === 'number' || typeof params.dy === 'number') {
      const live = await driver.run(fastInfoCmd).catch(() => cachedScreenDims);
      const cx = typeof live?.cursorX === 'number' ? live.cursorX : cachedScreenDims.cursorX;
      const cy = typeof live?.cursorY === 'number' ? live.cursorY : cachedScreenDims.cursorY;
      x = Math.max(0, Math.min(sw - 1, Math.round(cx + (Number(params.dx) || 0))));
      y = Math.max(0, Math.min(sh - 1, Math.round(cy + (Number(params.dy) || 0))));
    } else if (dir) {
      const live = await driver.run(fastInfoCmd).catch(() => cachedScreenDims);
      const cx = typeof live?.cursorX === 'number' ? live.cursorX : cachedScreenDims.cursorX;
      const cy = typeof live?.cursorY === 'number' ? live.cursorY : cachedScreenDims.cursorY;
      if (dir === 'center') { x = Math.round(sw / 2); y = Math.round(sh / 2); }
      else if (dir === 'top_left') { x = 40; y = 40; }
      else if (dir === 'top_right') { x = sw - 40; y = 40; }
      else if (dir === 'bottom_left') { x = 40; y = sh - 40; }
      else if (dir === 'bottom_right') { x = sw - 40; y = sh - 40; }
      else if (dir === 'left') { x = Math.max(0, cx - stepPx); y = cy; }
      else if (dir === 'right') { x = Math.min(sw - 1, cx + stepPx); y = cy; }
      else if (dir === 'up') { x = cx; y = Math.max(0, cy - stepPx); }
      else if (dir === 'down') { x = cx; y = Math.min(sh - 1, cy + stepPx); }
    } else if (x !== undefined && y === undefined) {
      y = cachedScreenDims.cursorY;
    } else if (y !== undefined && x === undefined) {
      x = cachedScreenDims.cursorX;
    } else if (x === undefined && y === undefined) {
      x = Math.round(sw / 2);
      y = Math.round(sh / 2);
    }

    return updateCachedDimsFromResult(await driver.run('move_cursor', { x, y }));
  }

  if (action === 'mouse_click') {
    const resolved = resolveNormalizedCoords(params, sw, sh);
    const clickParams = { ...params };
    if (resolved.x !== undefined || resolved.y !== undefined) {
      clickParams.x = resolved.x !== undefined ? resolved.x : cachedScreenDims.cursorX;
      clickParams.y = resolved.y !== undefined ? resolved.y : cachedScreenDims.cursorY;
    }
    return updateCachedDimsFromResult(await driver.run('mouse_click', clickParams));
  }

  if (action === 'mouse_scroll') {
    const resolved = resolveNormalizedCoords(params, sw, sh);
    return updateCachedDimsFromResult(await driver.run('mouse_scroll', { ...params, ...resolved }));
  }

  if (action === 'mouse_drag') {
    const p1 = resolveNormalizedCoords({ x: params.fromX, y: params.fromY, normalized: params.normalized }, sw, sh);
    const p2 = resolveNormalizedCoords({ x: params.toX, y: params.toY, normalized: params.normalized }, sw, sh);
    return updateCachedDimsFromResult(await driver.run('mouse_drag', { fromX: p1.x, fromY: p1.y, toX: p2.x, toY: p2.y }));
  }

  if (action === 'list_apps') {
    if (!appIndexBuilt) await refreshAppIndex();
    const unique = [];
    const seen = new Set();
    for (const v of appIndexMap.values()) {
      if (!seen.has(v.name)) { seen.add(v.name); unique.push(v.name); }
    }
    return { apps: unique.slice(0, 120) };
  }

  if (action === 'open_app_or_url') {
    const raw = String(params.target || '').trim();
    if (!appIndexBuilt && !SAFE_APP_ALIASES[raw.toLowerCase()] && !isValidHttpUrl(raw)) {
      await refreshAppIndex().catch(() => {});
    }
    const resolvedApp = resolveAnyAppTarget(raw);
    // Attempt 0ms direct detached Node spawn first for URIs/shortcuts/macOS/Linux; fall back to UseShellExecute for bare exes
    const instant = launchInstantLocal(resolvedApp.target);
    if (instant) {
      return { ...instant, displayName: resolvedApp.display };
    }
    return await driver.run('open_target', { target: resolvedApp.target });
  }

  return updateCachedDimsFromResult(await driver.run(action, params));
}

// =========================================================================
// ZERO-DEPENDENCY BUILT-IN LOCAL WEBSOCKET RELAY SERVER (127.0.0.1:47821)
// Allows authenticated HTTPS J.A.R.V.I.S. browser tab to bridge commands
// directly without triggering AI Studio 302 auth proxy redirects!
// =========================================================================
function buildWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function buildWsControlFrame(opcode, payloadBuf = Buffer.alloc(0)) {
  const len = Math.min(125, payloadBuf.length);
  const header = Buffer.allocUnsafe(2);
  header[0] = 0x80 | (opcode & 0x0f);
  header[1] = len;
  return Buffer.concat([header, payloadBuf.subarray(0, len)]);
}

function attachWsFrameParser(socket, onTextMessage, onClose) {
  let buf = Buffer.alloc(0);

  const cleanup = () => {
    socket.removeAllListeners('data');
    onClose?.();
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const bigLen = buf.readBigUInt64BE(2);
        if (bigLen > 16n * 1024n * 1024n) {
          socket.destroy();
          return;
        }
        len = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const frameEnd = offset + maskLen + len;
      if (buf.length < frameEnd) return;

      let payload = Buffer.allocUnsafe(len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const dataOffset = offset + 4;
        for (let i = 0; i < len; i++) {
          payload[i] = buf[dataOffset + i] ^ mask[i % 4];
        }
      } else {
        buf.copy(payload, 0, offset, frameEnd);
      }
      buf = buf.subarray(frameEnd);

      if (opcode === 0x8) {
        try { socket.write(buildWsControlFrame(0x8)); } catch {}
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        try { socket.write(buildWsControlFrame(0xA, payload)); } catch {}
        continue;
      }
      if (opcode === 0xA) {
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        onTextMessage(payload.toString('utf8'));
      }
    }
  });
}

function buildLocalBridgeHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>J.A.R.V.I.S. Local Window Bridge</title>
  <style>
    body { margin:0; min-height:100vh; background:#07080A; color:#F5F2EB; font-family:system-ui,-apple-system,sans-serif; display:flex; align-items:center; justify-content:center; padding:20px; }
    .card { width:100%; max-width:460px; background:rgba(16,19,26,0.92); border:1px solid rgba(255,176,0,0.35); border-radius:20px; padding:24px; box-shadow:0 20px 60px rgba(0,0,0,0.6); }
    h1 { margin:0 0 8px; font-size:18px; color:#FFD54F; }
    p { margin:0 0 14px; font-size:13px; color:#9CA3AF; line-height:1.5; }
    .status { padding:12px 14px; border-radius:12px; font-size:13px; font-weight:600; background:rgba(255,176,0,0.12); border:1px solid rgba(255,176,0,0.35); color:#FFD54F; }
    .ok { background:rgba(16,185,129,0.12); border-color:rgba(52,211,153,0.45); color:#6EE7B7; }
    .err { background:rgba(239,68,68,0.14); border-color:rgba(248,113,113,0.45); color:#FCA5A5; }
    .log { margin-top:14px; font-family:ui-monospace,monospace; font-size:11px; color:#9CA3AF; background:#0B0D12; border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:10px; max-height:140px; overflow:auto; white-space:pre-wrap; }
  </style>
</head>
<body>
  <div class="card">
    <h1>J.A.R.V.I.S. Local Window Bridge</h1>
    <p>Keep this small window minimized — it securely links your desktop agent to your J.A.R.V.I.S. browser tab without Chrome Local Network blocks.</p>
    <div id="status" class="status">Initializing local handshake...</div>
    <div id="log" class="log"></div>
  </div>
  <script>
    (function () {
      var params = new URLSearchParams(window.location.search);
      var token = params.get('token') || '';
      var rawOrigin = params.get('origin') || '';
      var targetOrigin = '';
      try {
        var u = new URL(rawOrigin);
        if (u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) {
          targetOrigin = u.origin;
        }
      } catch (e) {}

      var statusEl = document.getElementById('status');
      var logEl = document.getElementById('log');
      function log(txt) {
        logEl.textContent = (new Date().toLocaleTimeString() + ' · ' + txt + '\\n' + logEl.textContent).slice(0, 1800);
      }
      function setStatus(txt, cls) {
        statusEl.textContent = txt;
        statusEl.className = 'status ' + (cls || '');
      }
      function postToOpener(payload) {
        if (window.opener && targetOrigin) {
          window.opener.postMessage(payload, targetOrigin);
          return true;
        }
        return false;
      }

      async function verifyAndHello() {
        if (!token) {
          setStatus('Missing pairing token in bridge URL.', 'err');
          return;
        }
        if (!window.opener || !targetOrigin) {
          setStatus('Open this page from J.A.R.V.I.S. "Local Window Bridge" button.', 'err');
          return;
        }
        try {
          var r = await fetch('/health?token=' + encodeURIComponent(token));
          var data = await r.json();
          if (!data.ok || !data.authorized) {
            setStatus('Token mismatch — please download the latest 1-Click (.bat) from J.A.R.V.I.S.', 'err');
            log('Token rejected by local agent (/health authorized=false)');
            postToOpener({ type: 'jarvis_local_bridge_error', error: 'Token mismatch between browser and script.' });
            return;
          }
          setStatus('Bridge Connected to ' + (data.hostname || 'Laptop') + ' (' + (data.info && data.info.screenWidth) + 'x' + (data.info && data.info.screenHeight) + ')', 'ok');
          log('Handshaking with opener: ' + targetOrigin);
          postToOpener({ type: 'jarvis_local_bridge_hello', token: token, info: Object.assign({ hostname: data.hostname, platform: data.platform }, data.info || {}) });
        } catch (err) {
          setStatus('Local health error: ' + (err && err.message ? err.message : err), 'err');
        }
      }

      window.addEventListener('message', async function (evt) {
        if (!targetOrigin || evt.origin !== targetOrigin) return;
        var msg = evt.data || {};
        if (msg.type === 'jarvis_local_bridge_ping') {
          verifyAndHello();
          return;
        }
        if (msg.type === 'jarvis_local_bridge_execute' && msg.requestId) {
          log('Exec -> ' + msg.action);
          try {
            var r = await fetch('/execute?token=' + encodeURIComponent(token), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: msg.action, params: msg.params || {} })
            });
            var data = await r.json();
            postToOpener({
              type: 'jarvis_local_bridge_result',
              requestId: msg.requestId,
              ok: Boolean(data.ok),
              result: data.result,
              error: data.error
            });
          } catch (err) {
            postToOpener({
              type: 'jarvis_local_bridge_result',
              requestId: msg.requestId,
              ok: false,
              error: err && err.message ? err.message : 'Local execution error'
            });
          }
        }
      });

      verifyAndHello();
      setInterval(verifyAndHello, 4000);
    })();
  </script>
</body>
</html>`;
}

function startLocalRelayServer(initialInfo) {
  const localClients = new Set();

  const sendJson = (socket, obj) => {
    if (!socket.destroyed && socket.writable) {
      try {
        socket.write(buildWsTextFrame(JSON.stringify(obj)));
      } catch {}
    }
  };

  const handleHttpRequest = async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${LOCAL_PORT}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Access-Control-Request-Private-Network');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === '/' || reqUrl.pathname === '/bridge') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildLocalBridgeHtml());
      return;
    }

    const token = reqUrl.searchParams.get('token') || '';
    const authorized = token ? isTokenValid(token) : false;

    if (reqUrl.pathname === '/health') {
      if (token && !authorized) {
        console.warn('[J.A.R.V.I.S. Agent] Browser /health check had a mismatched pairing token.');
      }
      let info = initialInfo;
      if (authorized) {
        const healthCmd = PLATFORM === 'win32' ? 'get_fast_info' : 'get_info';
        info = await driver.run(healthCmd).catch(() => initialInfo);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          agent: 'jarvis-laptop-agent',
          hostname: HOSTNAME,
          platform: PLATFORM,
          authorized,
          ...(authorized ? { info } : {}),
        })
      );
      return;
    }

    if (reqUrl.pathname === '/execute' && req.method === 'POST') {
      if (!authorized) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Unauthorized pairing token' }));
        return;
      }
      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += chunk.toString('utf8');
        if (rawBody.length > 2 * 1024 * 1024) {
          req.destroy();
        }
      });
      req.on('end', async () => {
        try {
          const parsed = rawBody ? JSON.parse(rawBody) : {};
          const action = String(parsed.action || '').trim();
          const params = parsed.params && typeof parsed.params === 'object' ? parsed.params : {};
          if (!action) throw new Error('Action is required.');
          console.log(`[J.A.R.V.I.S. Action/HTTP] ${action}`, JSON.stringify(params).slice(0, 120));
          const result = await handleAction(action, params);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, result }));
        } catch (err) {
          console.warn('[J.A.R.V.I.S. Action/HTTP Failed]:', err?.message);
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Action failed' }));
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  };

  const handleWsUpgrade = (req, socket) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${LOCAL_PORT}`);
      const token = reqUrl.searchParams.get('token') || '';
      const wsKey = req.headers['sec-websocket-key'];
      if (!wsKey) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!isTokenValid(token)) {
        console.warn('[J.A.R.V.I.S. Agent] Local WebSocket rejected (token mismatch).');
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const wsAccept = crypto
        .createHash('sha1')
        .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${wsAccept}`,
          '\r\n',
        ].join('\r\n')
      );

      localClients.add(socket);
      console.log(`[J.A.R.V.I.S. Agent] Browser Relay connected via localhost:${LOCAL_PORT}! Ready for commands.`);

      driver.run('get_info').catch(() => initialInfo).then((latestInfo) => {
        sendJson(socket, {
          type: 'agent_hello',
          hostname: HOSTNAME,
          platform: PLATFORM,
          ...latestInfo,
        });
      });

      attachWsFrameParser(
        socket,
        async (rawText) => {
          let msg;
          try {
            msg = JSON.parse(rawText);
          } catch {
            return;
          }
          if (msg.type === 'execute') {
            const { requestId, action, params } = msg;
            try {
              console.log(`[J.A.R.V.I.S. Action] ${action}`, params ? JSON.stringify(params).slice(0, 120) : '');
              const result = await handleAction(action, params || {});
              sendJson(socket, {
                type: 'execute_result',
                requestId,
                ok: true,
                result,
              });
            } catch (err) {
              console.warn(`[J.A.R.V.I.S. Action Failed] ${action}:`, err?.message);
              sendJson(socket, {
                type: 'execute_result',
                requestId,
                ok: false,
                error: err?.message || 'Action execution failed',
              });
            }
          } else if (msg.type === 'ping') {
            sendJson(socket, { type: 'pong', ts: Date.now() });
          }
        },
        () => {
          localClients.delete(socket);
        }
      );
    } catch {
      socket.destroy();
    }
  };

  const serverV4 = http.createServer(handleHttpRequest);
  serverV4.on('upgrade', handleWsUpgrade);
  serverV4.on('error', (err) => {
    console.warn(`[J.A.R.V.I.S. Agent] Local relay port ${LOCAL_PORT} notice: ${err?.message}`);
  });
  serverV4.listen(LOCAL_PORT, '127.0.0.1', () => {
    console.log(` Local Relay: http://127.0.0.1:${LOCAL_PORT} (Browser Auto-Connect Ready)`);
  });

  // Also bind IPv6 ::1 best-effort so Chrome resolving "localhost" to [::1] works immediately
  try {
    const serverV6 = http.createServer(handleHttpRequest);
    serverV6.on('upgrade', handleWsUpgrade);
    serverV6.on('error', () => {});
    serverV6.listen(LOCAL_PORT, '::1');
  } catch {}

  return serverV4;
}

async function loadOutboundWebSocket() {
  try {
    const mod = await import('ws');
    return mod.WebSocket || mod.default;
  } catch {
    if (typeof globalThis.WebSocket === 'function') {
      return globalThis.WebSocket;
    }
    return null;
  }
}

async function startAgent() {
  const initialInfo = await driver.run('get_info').catch((err) => {
    console.warn('[J.A.R.V.I.S. Agent] OS driver notice:', err?.message);
    return { platform: PLATFORM, screenWidth: 1920, screenHeight: 1080, activeWindow: '', openWindows: [] };
  });

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(' J.A.R.V.I.S. LAPTOP AUTOMATION AGENT');
  console.log(` Host: ${HOSTNAME} (${PLATFORM}) · Screen: ${initialInfo.screenWidth}x${initialInfo.screenHeight}`);
  if (SERVER_URL) console.log(` Cloud Server: ${SERVER_URL}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  // 1. Always start zero-dependency Local Browser Relay (never affected by 302 login proxies!)
  startLocalRelayServer(initialInfo);

  // Build installed-app index quietly in the background so opening ANY app takes < 2ms
  setTimeout(() => { refreshAppIndex().catch(() => {}); }, 150);
  setInterval(() => { refreshAppIndex().catch(() => {}); }, 180000);

  // 2. Also attempt direct outbound WSS if --server provided (silently handles 302 auth proxies)
  if (!SERVER_URL) return;
  const WS = await loadOutboundWebSocket();
  if (!WS) return;

  let reconnectDelay = 2000;
  let sawAuthRedirectProxy = false;

  const connect = () => {
    const sep = SERVER_URL.includes('?') ? '&' : '?';
    const fullUrl = `${SERVER_URL}${sep}role=agent&token=${encodeURIComponent(PAIRING_TOKEN)}`;
    let ws;
    try {
      ws = new WS(fullUrl);
    } catch {
      return;
    }
    let pingTimer = null;

    const handleOpen = async () => {
      reconnectDelay = 2000;
      sawAuthRedirectProxy = false;
      const latestInfo = await driver.run('get_info').catch(() => initialInfo);
      console.log('[J.A.R.V.I.S. Agent] Direct Cloud WebSocket paired & online!');
      ws.send(JSON.stringify({
        type: 'agent_hello',
        token: PAIRING_TOKEN,
        hostname: HOSTNAME,
        platform: PLATFORM,
        ...latestInfo,
      }));
      pingTimer = setInterval(() => {
        if (ws.readyState === 1) {
          try { ws.send(JSON.stringify({ type: 'ping', ts: Date.now() })); } catch {}
        }
      }, 15000);
    };

    const handleMessage = async (raw) => {
      let msg;
      try {
        const txt = typeof raw === 'string' ? raw : raw?.data ? String(raw.data) : raw.toString('utf8');
        msg = JSON.parse(txt);
      } catch {
        return;
      }
      if (msg.type === 'execute') {
        const { requestId, action, params } = msg;
        try {
          console.log(`[J.A.R.V.I.S. Action] ${action}`, params ? JSON.stringify(params).slice(0, 120) : '');
          const result = await handleAction(action, params || {});
          ws.send(JSON.stringify({ type: 'execute_result', requestId, ok: true, result }));
        } catch (err) {
          console.warn(`[J.A.R.V.I.S. Action Failed] ${action}:`, err?.message);
          ws.send(JSON.stringify({ type: 'execute_result', requestId, ok: false, error: err?.message || 'Action failed' }));
        }
      } else if (msg.type === 'auth_error') {
        console.error(`[J.A.R.V.I.S. Agent] Authentication rejected: ${msg.error}`);
      }
    };

    const handleSocketError = (err) => {
      const msg = String(err?.message || err || '');
      if (msg.includes('302') || msg.includes('301') || msg.includes('401')) {
        if (!sawAuthRedirectProxy) {
          sawAuthRedirectProxy = true;
          console.log('[J.A.R.V.I.S. Agent] Cloud proxy uses browser login (302). Using Local Browser Relay on ws://127.0.0.1:' + LOCAL_PORT + ' instead — keep J.A.R.V.I.S. open in your browser!');
        }
      } else if (!sawAuthRedirectProxy) {
        console.warn('[J.A.R.V.I.S. Agent] Direct cloud socket:', msg);
      }
    };

    const handleClose = () => {
      if (pingTimer) clearInterval(pingTimer);
      if (sawAuthRedirectProxy) {
        // Check quietly once per minute when behind AI Studio 302 auth proxy; Browser Relay handles live control!
        setTimeout(connect, 60000);
        return;
      }
      console.log(`[J.A.R.V.I.S. Agent] Reconnecting direct cloud link in ${Math.round(reconnectDelay / 1000)}s...`);
      setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(15000, Math.round(reconnectDelay * 1.5));
    };

    if (typeof ws.on === 'function') {
      ws.on('open', handleOpen);
      ws.on('message', handleMessage);
      ws.on('close', handleClose);
      ws.on('error', handleSocketError);
    } else {
      ws.onopen = handleOpen;
      ws.onmessage = handleMessage;
      ws.onclose = handleClose;
      ws.onerror = handleSocketError;
    }
  };

  connect();
}

startAgent();
