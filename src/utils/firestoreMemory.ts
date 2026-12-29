import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  limit,
} from 'firebase/firestore';
import { signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { Conversation, MemoryCategory, MemoryItem, Message } from '../types';

const VALID_CATEGORIES: MemoryCategory[] = [
  'preference',
  'fact',
  'contact',
  'project',
  'instruction',
  'conversation',
];

const writeQueues = new Map<string, Promise<unknown>>();
const knownMemoryDocIds = new Map<string, Set<string>>();
const knownConversationDocIds = new Map<string, Set<string>>();

function getKnownSet(map: Map<string, Set<string>>, uid: string): Set<string> {
  let set = map.get(uid);
  if (!set) {
    set = new Set<string>();
    map.set(uid, set);
  }
  return set;
}

function enqueueFirestoreWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const tracked = next.finally(() => {
    if (writeQueues.get(key) === tracked) {
      writeQueues.delete(key);
    }
  });
  writeQueues.set(key, tracked);
  return next;
}

function isActiveVerifiedUser(uid: string): boolean {
  return Boolean(
    uid &&
      auth.currentUser &&
      auth.currentUser.uid === uid &&
      auth.currentUser.emailVerified
  );
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

function toEpochMs(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (
    val &&
    typeof val === 'object' &&
    typeof (val as any).toMillis === 'function'
  ) {
    return (val as any).toMillis();
  }
  return fallback;
}

export async function signInWithFirebaseGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleAuthProvider);
  await ensureFirestoreUserProfile(result.user);
  return result.user;
}

export async function signOutFirebaseGoogle(): Promise<void> {
  await signOut(auth);
}

export async function ensureFirestoreUserProfile(
  user: FirebaseUser,
  memoryEnabled?: boolean
): Promise<void> {
  if (!user?.uid || !user.emailVerified) return;

  return enqueueFirestoreWrite(`user:${user.uid}`, async () => {
    if (!isActiveVerifiedUser(user.uid)) return;
    const userPath = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    const displayName =
      (user.displayName || user.email?.split('@')[0] || 'Operator')
        .trim()
        .slice(0, 120) || 'Operator';
    const email =
      (user.email || `${user.uid}@users.local`).trim().slice(0, 254) ||
      `${user.uid}@users.local`;

    if (!snap.exists()) {
      try {
        await setDoc(ref, {
          uid: user.uid,
          email,
          displayName,
          memoryEnabled: memoryEnabled === undefined ? true : Boolean(memoryEnabled),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, userPath);
      }
      return;
    }

    const existing = snap.data();
    const targetMemoryEnabled =
      memoryEnabled === undefined
        ? Boolean(existing?.memoryEnabled ?? true)
        : Boolean(memoryEnabled);

    if (
      existing?.memoryEnabled !== targetMemoryEnabled ||
      existing?.displayName !== displayName ||
      existing?.email !== email
    ) {
      try {
        await updateDoc(ref, {
          displayName,
          email,
          memoryEnabled: targetMemoryEnabled,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    }
  });
}

export async function updateFirestoreMemoryToggle(
  uid: string,
  memoryEnabled: boolean
): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;

  return enqueueFirestoreWrite(`user:${uid}`, async () => {
    if (!isActiveVerifiedUser(uid)) return;
    const userPath = `users/${uid}`;
    const ref = doc(db, 'users', uid);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    if (!snap.exists()) {
      const current = auth.currentUser;
      if (!current || current.uid !== uid || !current.emailVerified) return;
      const displayName =
        (current.displayName || current.email?.split('@')[0] || 'Operator')
          .trim()
          .slice(0, 120) || 'Operator';
      const email =
        (current.email || `${current.uid}@users.local`).trim().slice(0, 254) ||
        `${current.uid}@users.local`;
      try {
        await setDoc(ref, {
          uid,
          email,
          displayName,
          memoryEnabled: Boolean(memoryEnabled),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, userPath);
      }
      return;
    }

    try {
      await updateDoc(ref, {
        memoryEnabled: Boolean(memoryEnabled),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  });
}

export function subscribeFirestoreMemories(
  uid: string,
  onData: (memories: MemoryItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/memories`;
  const q = query(
    collection(db, 'users', uid, 'memories'),
    where('ownerId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: MemoryItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          userEmail: auth.currentUser?.email || 'guest.operative@stark.ai',
          content: String(data.content || ''),
          category: VALID_CATEGORIES.includes(data.category)
            ? (data.category as MemoryCategory)
            : 'fact',
          importance: data.importance === 'high' ? 'high' : 'normal',
          source:
            data.source === 'voice' ||
            data.source === 'chat' ||
            data.source === 'screen' ||
            data.source === 'manual' ||
            data.source === 'auto'
              ? data.source
              : 'auto',
          conversationId:
            typeof data.conversationId === 'string' && data.conversationId
              ? data.conversationId
              : undefined,
          createdAt: toEpochMs(data.createdAt),
          updatedAt: toEpochMs(data.updatedAt),
        };
      });
      const knownSet = getKnownSet(knownMemoryDocIds, uid);
      knownSet.clear();
      snapshot.docs.forEach((d) => knownSet.add(d.id));
      items.sort((a, b) => {
        if (a.importance === 'high' && b.importance !== 'high') return -1;
        if (a.importance !== 'high' && b.importance === 'high') return 1;
        return b.updatedAt - a.updatedAt;
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function upsertMemoryInFirestore(
  uid: string,
  memory: MemoryItem
): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;
  const memId = sanitizeFirestoreId(memory.id, 'mem');
  const safeContent = String(memory.content || '').trim().slice(0, 600);
  if (!safeContent) return;

  return enqueueFirestoreWrite(`mem:${uid}:${memId}`, async () => {
    if (!isActiveVerifiedUser(uid)) return;
    const docPath = `users/${uid}/memories/${memId}`;
    const safeCategory: MemoryCategory = VALID_CATEGORIES.includes(memory.category)
      ? memory.category
      : 'fact';
    const safeImportance = memory.importance === 'high' ? 'high' : 'normal';
    const safeSource =
      memory.source === 'voice' ||
      memory.source === 'chat' ||
      memory.source === 'screen' ||
      memory.source === 'manual' ||
      memory.source === 'auto'
        ? memory.source
        : 'auto';

    const ref = doc(db, 'users', uid, 'memories', memId);
    const knownSet = getKnownSet(knownMemoryDocIds, uid);
    let alreadyExists = knownSet.has(memId);

    if (!alreadyExists) {
      try {
        const snap = await getDoc(ref);
        alreadyExists = snap.exists();
        if (alreadyExists) knownSet.add(memId);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, docPath);
      }
    }

    if (!alreadyExists) {
      const payload: Record<string, any> = {
        id: memId,
        ownerId: uid,
        content: safeContent,
        category: safeCategory,
        importance: safeImportance,
        source: safeSource,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (memory.conversationId) {
        payload.conversationId = sanitizeFirestoreId(memory.conversationId, 'conv');
      }
      try {
        await setDoc(ref, payload);
        knownSet.add(memId);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
    } else {
      const updatePayload: Record<string, any> = {
        content: safeContent,
        category: safeCategory,
        importance: safeImportance,
        source: safeSource,
        updatedAt: serverTimestamp(),
      };
      if (memory.conversationId) {
        updatePayload.conversationId = sanitizeFirestoreId(
          memory.conversationId,
          'conv'
        );
      }
      try {
        await updateDoc(ref, updatePayload);
      } catch (error) {
        // Fallback if doc was removed concurrently
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (msg.includes('not-found') || msg.includes('no document')) {
          knownSet.delete(memId);
          try {
            await setDoc(ref, {
              id: memId,
              ownerId: uid,
              ...updatePayload,
              createdAt: serverTimestamp(),
            });
            knownSet.add(memId);
            return;
          } catch (retryErr) {
            handleFirestoreError(retryErr, OperationType.CREATE, docPath);
          }
        }
        handleFirestoreError(error, OperationType.UPDATE, docPath);
      }
    }
  });
}

export async function deleteMemoryFromFirestore(
  uid: string,
  memoryId: string
): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;
  const memId = sanitizeFirestoreId(memoryId, 'mem');
  return enqueueFirestoreWrite(`mem:${uid}:${memId}`, async () => {
    if (!isActiveVerifiedUser(uid)) return;
    const docPath = `users/${uid}/memories/${memId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'memories', memId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  });
}

export async function clearMemoriesFromFirestore(uid: string): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;
  const colPath = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, colPath);
  }
}

export function subscribeFirestoreConversations(
  uid: string,
  onData: (conversations: Conversation[]) => void,
  onError?: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/conversations`;
  const q = query(
    collection(db, 'users', uid, 'conversations'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Conversation[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          title: String(data.title || 'Conversation'),
          personaId: String(data.personaId || 'jarvis'),
          channel: data.channel === 'voice' ? 'voice' : 'chat',
          summary: typeof data.summary === 'string' ? data.summary : '',
          topics: Array.isArray(data.topics)
            ? data.topics.filter((t): t is string => typeof t === 'string').slice(0, 8)
            : [],
          messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
          createdAt: toEpochMs(data.createdAt),
          updatedAt: toEpochMs(data.updatedAt),
          messages: [],
        };
      });
      const knownConvSet = getKnownSet(knownConversationDocIds, uid);
      knownConvSet.clear();
      snapshot.docs.forEach((d) => knownConvSet.add(d.id));
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function fetchConversationMessagesFromFirestore(
  uid: string,
  conversationId: string
): Promise<Message[]> {
  if (!isActiveVerifiedUser(uid)) return [];
  const convId = sanitizeFirestoreId(conversationId, 'conv');
  const colPath = `users/${uid}/conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', convId, 'messages'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    const messages: Message[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        role: data.role === 'user' ? 'user' : 'model',
        text: String(data.text || ''),
        modelUsed: typeof data.modelUsed === 'string' ? data.modelUsed : undefined,
        timestamp:
          typeof data.clientTimestamp === 'number'
            ? data.clientTimestamp
            : toEpochMs(data.createdAt),
      };
    });
    messages.sort((a, b) => a.timestamp - b.timestamp);
    return messages;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function syncConversationToFirestore(
  uid: string,
  conversation: Conversation
): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;
  const convId = sanitizeFirestoreId(conversation.id, 'conv');

  return enqueueFirestoreWrite(`conv:${uid}:${convId}`, async () => {
    if (!isActiveVerifiedUser(uid)) return;
    const convPath = `users/${uid}/conversations/${convId}`;
    const safeTitle =
      String(conversation.title || 'Normal Conversation')
        .trim()
        .slice(0, 200) || 'Conversation';
    const safePersona =
      String(conversation.personaId || 'jarvis')
        .trim()
        .slice(0, 64) || 'jarvis';
    const safeChannel = conversation.channel === 'voice' ? 'voice' : 'chat';
    const safeSummary = String(conversation.summary || '')
      .trim()
      .slice(0, 1000);
    const safeTopics = (Array.isArray(conversation.topics) ? conversation.topics : [])
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim().slice(0, 60))
      .slice(0, 8);
    const safeMessageCount = Math.max(
      0,
      Math.min(10000, conversation.messages?.length ?? conversation.messageCount ?? 0)
    );

    const convRef = doc(db, 'users', uid, 'conversations', convId);
    const knownConvSet = getKnownSet(knownConversationDocIds, uid);
    let convExists = knownConvSet.has(convId);

    if (!convExists) {
      try {
        const snap = await getDoc(convRef);
        convExists = snap.exists();
        if (convExists) knownConvSet.add(convId);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, convPath);
      }
    }

    if (!convExists) {
      try {
        await setDoc(convRef, {
          id: convId,
          ownerId: uid,
          title: safeTitle,
          personaId: safePersona,
          channel: safeChannel,
          summary: safeSummary,
          topics: safeTopics,
          messageCount: safeMessageCount,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownConvSet.add(convId);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, convPath);
      }
    } else {
      try {
        await updateDoc(convRef, {
          title: safeTitle,
          personaId: safePersona,
          summary: safeSummary,
          topics: safeTopics,
          messageCount: safeMessageCount,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, convPath);
      }
    }

    // Persist individual text messages into subcollection (immutable once created)
    const recentMsgs = (conversation.messages || []).slice(-40);
    const seenMsgIds = new Set<string>();
    for (const msg of recentMsgs) {
      const msgText = String(msg.text || '').trim().slice(0, 20000);
      if (!msgText) continue;
      const msgId = sanitizeFirestoreId(msg.id, 'msg');
      if (seenMsgIds.has(msgId)) continue;
      seenMsgIds.add(msgId);

      const msgPath = `users/${uid}/conversations/${convId}/messages/${msgId}`;
      const msgRef = doc(db, 'users', uid, 'conversations', convId, 'messages', msgId);
      let msgSnap;
      try {
        msgSnap = await getDoc(msgRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, msgPath);
      }

      if (!msgSnap.exists()) {
        const msgPayload: Record<string, any> = {
          id: msgId,
          ownerId: uid,
          conversationId: convId,
          role: msg.role === 'user' ? 'user' : 'model',
          text: msgText,
          clientTimestamp: Math.max(
            0,
            Number.isFinite(msg.timestamp) ? msg.timestamp : Date.now()
          ),
          createdAt: serverTimestamp(),
        };
        if (typeof msg.modelUsed === 'string' && msg.modelUsed.trim()) {
          msgPayload.modelUsed = msg.modelUsed.trim().slice(0, 100);
        }
        try {
          await setDoc(msgRef, msgPayload);
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, msgPath);
        }
      }
    }
  });
}

export async function deleteConversationFromFirestore(
  uid: string,
  conversationId: string
): Promise<void> {
  if (!isActiveVerifiedUser(uid)) return;
  const convId = sanitizeFirestoreId(conversationId, 'conv');
  return enqueueFirestoreWrite(`conv:${uid}:${convId}`, async () => {
    if (!isActiveVerifiedUser(uid)) return;
    const convPath = `users/${uid}/conversations/${convId}`;
    try {
      const msgsQuery = query(
        collection(db, 'users', uid, 'conversations', convId, 'messages'),
        where('ownerId', '==', uid)
      );
      const msgsSnap = await getDocs(msgsQuery);
      if (!msgsSnap.empty) {
        const batch = writeBatch(db);
        msgsSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'users', uid, 'conversations', convId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, convPath);
    }
  });
}
