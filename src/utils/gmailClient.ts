import firebaseConfig from '../../firebase-applet-config.json';

let cachedAccessToken: string | null = null;

export const setGmailAccessToken = (token: string) => {
  cachedAccessToken = token;
  try {
    localStorage.setItem('jarvis_gmail_token', token);
  } catch (_) {}
};

export const getGmailAccessToken = async (): Promise<string | null> => {
  if (cachedAccessToken) return cachedAccessToken;
  try {
    const stored = localStorage.getItem('jarvis_gmail_token');
    if (stored) {
      cachedAccessToken = stored;
      return stored;
    }
  } catch (_) {}
  return null;
};

export const authenticateGmail = (): Promise<string> => {
  return new Promise((resolve, reject) => {
    const clientId = (firebaseConfig as any).oAuthClientId || '766183896526-rr85t5r6bpgc89um66o3a5loj6auv4rj.apps.googleusercontent.com';

    const loadGsiAndPrompt = () => {
      try {
        if (!(window as any).google?.accounts?.oauth2) {
          reject(new Error('Google Identity Services script failed to load.'));
          return;
        }
        const client = (window as any).google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.modify',
          callback: (response: any) => {
            if (response.error) {
              reject(new Error(response.error_description || response.error));
              return;
            }
            if (response.access_token) {
              setGmailAccessToken(response.access_token);
              resolve(response.access_token);
            } else {
              reject(new Error('No access token returned from Google OAuth'));
            }
          },
        });
        client.requestAccessToken();
      } catch (err) {
        reject(err);
      }
    };

    if (!(window as any).google?.accounts?.oauth2) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = loadGsiAndPrompt;
      script.onerror = () => reject(new Error('Failed to load Google Identity Services SDK'));
      document.head.appendChild(script);
    } else {
      loadGsiAndPrompt();
    }
  });
};

export interface GmailMessageItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
}

export async function fetchUserGmailMessages(query?: string, maxResults = 30): Promise<GmailMessageItem[]> {
  let token = await getGmailAccessToken();
  if (!token) {
    try {
      token = await authenticateGmail();
    } catch (e: any) {
      throw new Error('Gmail authorization required. Please authorize Google Workspace access to view your emails.');
    }
  }

  const url = query
    ? `/api/gmail/messages?maxResults=${maxResults}&q=${encodeURIComponent(query)}`
    : `/api/gmail/messages?maxResults=${maxResults}`;

  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 401) {
      // Clear invalid token and retry once or throw
      localStorage.removeItem('jarvis_gmail_token');
      cachedAccessToken = null;
      try {
        token = await authenticateGmail();
        const retryRes = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (retryRes.ok) {
          const retryData = await retryRes.json();
          return retryData.messages || [];
        }
      } catch (_) {}
    }
    throw new Error(err.error || 'Failed to fetch Gmail messages. Please ensure Google Workspace OAuth is connected.');
  }

  const data = await res.json();
  return data.messages || [];
}

export async function sendUserGmailMessage(to: string, subject: string, body: string): Promise<{ id: string; threadId: string }> {
  let recipient = (to || '').trim();
  const lowerTo = recipient.toLowerCase();

  if (lowerTo === 'mom' || lowerTo.includes('mom') || lowerTo === 'mother') {
    recipient = 'ishamadaan43@gmail.com';
  } else if (lowerTo === 'grandpa' || lowerTo.includes('grandpa') || lowerTo === 'grandfather') {
    recipient = 'lavinmobilezone@gmail.com';
  } else if (lowerTo === 'grandma' || lowerTo.includes('grandma') || lowerTo === 'grandmother') {
    recipient = 'darshanamadaan64@gmail.com';
  } else if (lowerTo === 'vivaan' || lowerTo.includes('vivaan')) {
    recipient = 'vivaaa044@gmail.com';
  } else if (!recipient.includes('@')) {
    try {
      const pastMsgs = await fetchUserGmailMessages(recipient, 5);
      for (const m of pastMsgs) {
        const match = m.from.match(/<([^>]+)>/) || m.to.match(/<([^>]+)>/);
        if (match && match[1]) {
          recipient = match[1];
          break;
        } else if (m.from.toLowerCase().includes(recipient.toLowerCase())) {
          const parts = m.from.split(' ');
          const lastPart = parts[parts.length - 1];
          if (lastPart.includes('@')) {
            recipient = lastPart.replace(/[<>]/g, '');
            break;
          }
        }
      }
    } catch (_) {}
    if (!recipient.includes('@')) {
      recipient = `${recipient.toLowerCase().replace(/[^a-z0-9]/g, '')}@gmail.com`;
    }
  }

  let token = await getGmailAccessToken();
  if (!token) {
    try {
      token = await authenticateGmail();
    } catch (e: any) {
      throw new Error('Gmail authorization required to send emails. Please click Connect Gmail.');
    }
  }

  const utf8Subject = `=?utf-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`;
  const messageParts = [
    `To: ${recipient}`,
    `Subject: ${utf8Subject}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    ``,
    body
  ];
  const rawMessage = btoa(unescape(encodeURIComponent(messageParts.join('\r\n'))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('/api/gmail/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ raw: rawMessage })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 401) {
      localStorage.removeItem('jarvis_gmail_token');
      cachedAccessToken = null;
      token = await authenticateGmail();
      const retryRes = await fetch('/api/gmail/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ raw: rawMessage })
      });
      if (retryRes.ok) {
        return await retryRes.json();
      }
    }
    throw new Error(err.error || 'Failed to send Gmail message.');
  }

  return await res.json();
}

export async function unsendUserGmailMessage(messageId?: string): Promise<{ success: boolean; message: string }> {
  let token = await getGmailAccessToken();
  if (!token) {
    try {
      token = await authenticateGmail();
    } catch (e: any) {
      throw new Error('Gmail authorization required to unsend emails.');
    }
  }

  const res = await fetch('/api/gmail/unsend', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ messageId })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      localStorage.removeItem('jarvis_gmail_token');
      cachedAccessToken = null;
      token = await authenticateGmail();
      const retryRes = await fetch('/api/gmail/unsend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ messageId })
      });
      if (retryRes.ok) {
        return await retryRes.json();
      }
    }
    throw new Error(err.error || 'Failed to unsend Gmail message.');
  }

  return await res.json();
}

