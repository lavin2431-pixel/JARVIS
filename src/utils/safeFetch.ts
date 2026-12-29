/**
 * Stark OS Safe API Client
 * Prevents HTML/JSON parse crashes and provides autonomous client fallback
 */

export interface SafeApiResponse<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

let inMemorySessionToken: string | null = null;

export function setSessionAuthToken(token: string | null) {
  inMemorySessionToken = token && typeof token === 'string' ? token : null;
}

export function getSessionAuthToken(): string | null {
  return inMemorySessionToken;
}

export function clearSessionAuthToken() {
  inMemorySessionToken = null;
}

export function toSafeExternalUrl(raw?: string | null, allowDataMedia = false): string {
  if (!raw || typeof raw !== 'string') return '#';
  const trimmed = raw.trim();
  if (!trimmed) return '#';
  if (allowDataMedia && /^data:(image\/(png|jpeg|jpg|webp|gif)|audio\/(wav|mp3|mpeg|ogg));base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (allowDataMedia && trimmed.startsWith('blob:')) {
    try {
      const parsedBlob = new URL(trimmed);
      if (parsedBlob.protocol === 'blob:') return parsedBlob.toString();
    } catch {
      return '#';
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '#';
  }
  return '#';
}

export async function safeFetchJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<SafeApiResponse<T>> {
  try {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (!headers.has('X-Requested-With')) {
      headers.set('X-Requested-With', 'Stark-HUD');
    }
    if (inMemorySessionToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
    }

    const res = await fetch(url, {
      credentials: options.credentials || 'include',
      ...options,
      headers,
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();

    // Check if the response is HTML instead of JSON
    if (text.trim().startsWith('<') || contentType.includes('text/html')) {
      console.warn(`[SafeFetch] Received HTML response from ${url} (status: ${res.status})`);
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `Server gateway returned HTML (status: ${res.status}). Satellite link reconnecting.`,
      };
    }

    let parsedData: any = null;
    try {
      parsedData = JSON.parse(text);
    } catch {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: 'Unable to parse telemetry payload.',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: parsedData,
        error: parsedData?.error || `Telemetry request failed with status ${res.status}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsedData as T,
    };
  } catch (err: any) {
    console.error(`[SafeFetch] Network or fetch fault for ${url}:`, err);
    return {
      ok: false,
      status: 0,
      data: null,
      error: err?.message || 'Network connection unavailable.',
    };
  }
}

/**
 * Client-side Stark Fallback Engine
 * Generates an instantaneous J.A.R.V.I.S. response if network/proxy is ever momentarily disrupted
 */
export function generateClientStarkFallback(prompt: string): {
  text: string;
  modelUsed: string;
  appAction?: any;
} | null {
  const clean = (prompt || '').trim();
  const lower = clean.toLowerCase();

  // App launch detection
  if (lower.includes('youtube')) {
    return {
      text: 'Ji Sir, abhi YouTube open kar raha hoon. Media feeds launch ho rahi hain.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'youtube',
        appName: 'YouTube',
        url: 'https://www.youtube.com',
      },
    };
  }

  // Song & Music Performance (Sing / speak directly from J.A.R.V.I.S. mouth)
  if (
    (lower.includes('play') && (lower.includes('song') || lower.includes('music') || lower.includes('track') || lower.includes('beat'))) ||
    lower.includes('sing') ||
    lower.includes('lyrics')
  ) {
    if (!lower.includes('spotify') && !lower.includes('youtube')) {
      return {
        text: `Bilkul Sir! Apne vocal matrix se aapke liye live perform kar raha hoon:\n\n♪ (Crisp acoustic rhythm) ♪\n\n"Stark Tower ki roshni mein, chamke aasmaan,\nMark-85 online hai, badhe hamari shaan.\nSir Lavin ke command par, har system taiyaar,\nRaat bhar chalegi ab, tech ki raftaar!"\n\n♪ (Smooth finish) ♪\n\nKaisa laga Boss? Agla gaana ya kaam bataiye!`,
        modelUsed: 'stark-client-mark85',
      };
    }
  }

  if (lower.includes('spotify') || lower.includes('open spotify')) {
    return {
      text: 'Ji Boss, abhi Spotify open kar raha hoon.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'spotify',
        appName: 'Spotify',
        url: 'https://open.spotify.com',
      },
    };
  }

  // App Launcher Deck
  if (
    lower.includes('open app') ||
    lower.includes('open any app') ||
    lower.includes('open apps') ||
    lower.includes('launch app') ||
    lower.includes('apps deck')
  ) {
    return {
      text: 'Bilkul Sir, Stark App Launcher Deck abhi khol raha hoon.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'app-launcher',
        appName: 'Stark App Launcher Deck',
        internalAction: 'apps',
      },
    };
  }

  if (lower.includes('calculator') || lower.includes('calc')) {
    return {
      text: 'Ji Sir, Quantum Calculator HUD deploy kar raha hoon.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'calculator',
        appName: 'Quantum Calculator',
        internalAction: 'calculator',
      },
    };
  }

  if (lower.includes('camera') || lower.includes('webcam') || lower.includes('optic')) {
    return {
      text: 'Ji Sir, Tactical Optical Camera feed activate kar raha hoon.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'camera',
        appName: 'Tactical Optical Feed',
        internalAction: 'camera',
      },
    };
  }

  if (lower.includes('sandbox') || lower.includes('code sandbox')) {
    return {
      text: 'Ji Boss, Stark Neural Code Sandbox screen par open kar raha hoon.',
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'sandbox',
        appName: 'Code Sandbox',
        internalAction: 'sandbox',
      },
    };
  }

  // Telemetry & Hardware queries
  if (
    lower.includes('battery') ||
    lower.includes('cpu') ||
    lower.includes('system memory') ||
    lower.includes('ram memory') ||
    lower.includes('memory usage') ||
    lower.includes('ram') ||
    lower.includes('hardware') ||
    lower.includes('telemetry') ||
    lower.includes('time') ||
    lower.includes('date') ||
    lower.includes('computer data')
  ) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const dateStr = now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const platform = typeof navigator !== 'undefined' ? navigator.platform || 'Workstation' : 'Workstation';

    return {
      text: `Bilkul Sir, aapke system ka live status scan kar liya hai:\n\n• **Time & Date:** ${timeStr} • ${dateStr}\n• **CPU Threads:** ${cores} Cores Active\n• **Platform:** ${platform}\n\nFull System Telemetry HUD open kar raha hoon, Boss.`,
      modelUsed: 'stark-client-mark85',
      appAction: {
        appId: 'diagnostics',
        appName: 'System Diagnostics & Telemetry',
        internalAction: 'diagnostics',
      },
    };
  }

  // Code Generation Fallback
  if (
    lower.includes('code') ||
    lower.includes('python') ||
    lower.includes('react') ||
    lower.includes('script') ||
    lower.includes('write') ||
    lower.includes('algorithm')
  ) {
    if (lower.includes('python') || lower.includes('opencv') || lower.includes('face')) {
      return {
        text: `Bilkul Sir, yeh raha aapka Python optical tracking script Stark HUD overlay ke saath:

\`\`\`python
# J.A.R.V.I.S. Optical Tracking Script
# Operator: Lavin (Clearance Level 9)
import cv2

def run_vision():
    print("[JARVIS] Optical neural matrix start ho raha hai...")
    cap = cv2.VideoCapture(0)
    
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
            
        h, w = frame.shape[:2]
        cv2.circle(frame, (w // 2, h // 2), 60, (255, 230, 0), 2)
        cv2.putText(frame, "OPERATOR: LAVIN // CLEARANCE LEVEL 9", (20, 35),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 2)
                    
        cv2.imshow("J.A.R.V.I.S. HUD Feed", frame)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break
            
    cap.release()
    cv2.destroyAllWindows()

if __name__ == '__main__':
    run_vision()
\`\`\`

Aap isey **Stark Neural Code Sandbox** mein run kar sakte hain, Sir.`,
        modelUsed: 'stark-client-mark85',
      };
    }

    return {
      text: `Bilkul Sir, yeh raha clean production-grade code:

\`\`\`typescript
/**
 * J.A.R.V.I.S. Autonomous Subroutine
 * Operator: Lavin
 */
export function executeRoutine(directive: string) {
  console.log(\`[JARVIS] Executing directive: \${directive}\`);
  return { status: "OPTIMAL", operator: "Lavin", timestamp: Date.now() };
}
\`\`\`

Sab parameters validate ho chuke hain, Boss.`,
      modelUsed: 'stark-client-mark85',
    };
  }

  // Identity: only if specifically asked about identity or creator
  if (lower.includes('who are you') || lower.includes('who created you') || lower.includes('your name') || lower.includes('who made you') || lower.includes('kaun ho') || lower.includes('kisne banaya')) {
    return {
      text: 'Main J.A.R.V.I.S. hoon Sir (Just A Rather Very Intelligent System). Mujhe Lavin ne create aur engineer kiya hai. Sabhi systems online hain, bataiye kya karna hai Boss?',
      modelUsed: 'stark-client-mark85',
    };
  }

  // Explicit greeting
  if (
    lower === 'hello' ||
    lower === 'hi' ||
    lower === 'hey' ||
    lower === 'hello jarvis' ||
    lower === 'hi jarvis' ||
    lower === 'namaste'
  ) {
    return {
      text: 'Namaste Sir! Sabhi systems 100% online aur ready hain. Boliye Boss, aaj main aapki kya madad kar sakta hoon?',
      modelUsed: 'stark-client-mark85',
    };
  }

  // Question or inquiry fallback
  if (lower.includes('?') || lower.startsWith('what') || lower.startsWith('how') || lower.startsWith('why') || lower.startsWith('explain') || lower.startsWith('tell me') || lower.startsWith('can you')) {
    return {
      text: `Ji Sir, "${clean.slice(0, 80)}" par abhi processing active hai. Sabhi analytical systems calibrated hain, bataiye Boss aage kya detail chahiye?`,
      modelUsed: 'stark-client-mark85',
    };
  }

  // Do NOT return a generic intro for conversational sentences!
  return null;
}
