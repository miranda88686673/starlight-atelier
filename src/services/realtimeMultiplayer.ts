import {
  limitToLast,
  onDisconnect,
  onValue,
  query,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
  type Database,
  type DatabaseReference,
  type Unsubscribe,
} from 'firebase/database';
import {
  getRealtimeDatabase,
  getRealtimeDatabaseUrl,
  sendRoomMessageToFirestore,
  subscribeRoomMessagesFromFirestore,
} from '../firebase';
import { roomPctToWorld, worldToRoomPct } from '../three/roomScenes3d';
import type {
  RoomAvatarPresence,
  RoomChatMessage,
  RoomDef,
  RoomDjTrack,
  RoomId,
} from '../types/game';

export const DEFAULT_GLOBAL_ROOM_ID: RoomId = 'sala-principal';

export function normalizeRoomId(roomId?: string): RoomId {
  const trimmed = String(roomId || '').trim();
  if (!trimmed || trimmed === 'lounge_party') {
    return 'sala-principal';
  }
  return trimmed;
}

export type MultiplayerMode = 'rtdb' | 'firestore' | 'local';

export interface MultiplayerDiagnostics {
  connected: boolean;
  mode: MultiplayerMode;
  modeLabel: string;
  roomId: RoomId;
  playerCount: number;
  rtdbUrl?: string;
  pingMs: number;
  lastSyncAt: number;
}

const PRESENCE_STALE_MS = 35_000;
const MAX_AVATAR_DATA_URL_LEN = 180_000;

let rtdbDisabledForSession = false;
let activePresenceRef: DatabaseReference | null = null;
let cachedServerTimeOffsetMs = 0;
let offsetListenerAttached = false;

let currentDiagnostics: MultiplayerDiagnostics = {
  connected: false,
  mode: 'local',
  modeLabel: 'Modo Local',
  roomId: DEFAULT_GLOBAL_ROOM_ID,
  playerCount: 1,
  rtdbUrl: getRealtimeDatabaseUrl(),
  pingMs: 24,
  lastSyncAt: Date.now(),
};

const diagnosticsListeners = new Set<(d: MultiplayerDiagnostics) => void>();

export function notifyDiagnostics(partial?: Partial<MultiplayerDiagnostics>): void {
  if (partial) {
    currentDiagnostics = {
      ...currentDiagnostics,
      ...partial,
      lastSyncAt: Date.now(),
    };
  }
  for (const listener of diagnosticsListeners) {
    try {
      listener(currentDiagnostics);
    } catch {
      // Silencioso
    }
  }
}

export function getMultiplayerDiagnostics(): MultiplayerDiagnostics {
  return currentDiagnostics;
}

export function subscribeMultiplayerDiagnostics(
  listener: (d: MultiplayerDiagnostics) => void,
): Unsubscribe {
  diagnosticsListeners.add(listener);
  listener(currentDiagnostics);
  return () => {
    diagnosticsListeners.delete(listener);
  };
}

function sanitizeRtdbKey(raw: string, fallback = 'default'): string {
  const norm = normalizeRoomId(raw);
  const cleaned = String(norm || '')
    .trim()
    .replace(/[.#$\[\]/]/g, '_')
    .slice(0, 128);
  return cleaned || fallback;
}

/**
 * Firebase RTDB rejeita qualquer propriedade com valor `undefined`.
 * Remove `undefined` recursivamente e evita payloads gigantes de imagem inline.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (
      k === 'customAvatarUrl' &&
      typeof v === 'string' &&
      v.length > MAX_AVATAR_DATA_URL_LEN
    ) {
      continue;
    }
    out[k] = stripUndefinedDeep(v);
  }
  return out as T;
}

function getSafeRtdb(): Database | null {
  if (rtdbDisabledForSession) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  const db = getRealtimeDatabase();
  if (!db) return null;

  if (!offsetListenerAttached) {
    offsetListenerAttached = true;
    try {
      const offsetRef = ref(db, '.info/serverTimeOffset');
      onValue(
        offsetRef,
        (snap) => {
          const val = snap.val();
          if (typeof val === 'number' && Number.isFinite(val)) {
            cachedServerTimeOffsetMs = val;
          }
        },
        () => {
          // Ignora silenciosamente se offline
        },
      );
    } catch {
      // Silencioso
    }
  }

  return db;
}

function handleRtdbError(scope: string, error: unknown): void {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('permission_denied') ||
    lower.includes('permission denied') ||
    lower.includes('invalid') ||
    lower.includes('firebaseio')
  ) {
    rtdbDisabledForSession = true;
    console.warn(
      `[Multiplayer] RTDB indisponível (${scope}). Alternando para modo local sem interrupções.`,
    );
  }
}

export function isRealtimeMultiplayerConfigured(): boolean {
  return Boolean(getRealtimeDatabaseUrl()) && !rtdbDisabledForSession;
}

export function getMultiplayerMode(): MultiplayerMode {
  return getSafeRtdb() ? 'rtdb' : 'local';
}

export function getEstimatedServerNow(): number {
  return Date.now() + cachedServerTimeOffsetMs;
}

/**
 * Publica ou atualiza a presença do jogador na sala no Firebase RTDB,
 * sincronizando ID/nome, posição X/Y/Z, rotação 3D (`yaw`/`rotY`), animação e avatarConfig completo.
 */
export async function publishRoomPlayerPresence(
  roomId: RoomId,
  presence: RoomAvatarPresence,
): Promise<boolean> {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();
  if (!normRoom || !presence.clientId) return false;

  if (db) {
    const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
    const safeClient = sanitizeRtdbKey(presence.clientId, 'cli');
    const playerRef = ref(db, `rooms/${safeRoom}/players/${safeClient}`);
    const userRef = ref(db, `users/${safeClient}`);

    try {
      if (activePresenceRef && activePresenceRef.toString() !== playerRef.toString()) {
        const prevRef = activePresenceRef;
        activePresenceRef = playerRef;
        void onDisconnect(prevRef).cancel().catch(() => undefined);
        void remove(prevRef).catch(() => undefined);
      } else {
        activePresenceRef = playerRef;
      }

      // Limpeza imediata ao desconectar: remove avatar para evitar fantasmas
      await onDisconnect(playerRef).remove().catch(() => undefined);
      void onDisconnect(userRef).update({
        status: 'offline',
        currentRoomId: '',
        updatedAt: getEstimatedServerNow(),
      }).catch(() => undefined);

      const world = roomPctToWorld(presence.x, presence.y);
      const resolvedRotY =
        typeof presence.rotY === 'number' && Number.isFinite(presence.rotY)
          ? Number(presence.rotY.toFixed(3))
          : presence.facing === 'left'
            ? -0.47
            : 0.47;

      const resolvedAnimation =
        presence.moveMode === 'run'
          ? 'run'
          : presence.moveMode === 'walk'
            ? 'walk'
            : presence.moveMode === 'dance'
              ? 'dance'
              : (presence.animation || 'idle');

      const avatarConfig = {
        gender: presence.avatarGender,
        skinTone: presence.skinTone,
        equipped: presence.equipped || {},
        faceCustomization: presence.faceCustomization,
        customAvatarUrl: presence.customAvatarUrl,
        avatarDisplayMode: presence.avatarDisplayMode,
      };

      const payload = stripUndefinedDeep({
        ...presence,
        clientId: safeClient,
        userId: presence.accountId || safeClient,
        username: presence.username,
        displayName: presence.displayName || presence.username,
        roomId: normRoom,
        currentRoomId: normRoom,
        status: 'online',
        rotY: resolvedRotY,
        position: {
          x: typeof presence.position?.x === 'number' ? presence.position.x : Number(world.x.toFixed(3)),
          y: typeof presence.position?.y === 'number' ? presence.position.y : 0,
          z: typeof presence.position?.z === 'number' ? presence.position.z : Number(world.z.toFixed(3)),
        },
        rotation: {
          yaw: resolvedRotY,
          x: 0,
          y: resolvedRotY,
          z: 0,
        },
        animation: resolvedAnimation,
        avatarConfig,
        lastSeen: getEstimatedServerNow(),
        serverUpdatedAt: serverTimestamp(),
      });

      await set(playerRef, payload);

      // Sincroniza também a coleção única users/{userId} na nuvem
      void set(userRef, stripUndefinedDeep({
        id: safeClient,
        userId: safeClient,
        username: presence.username,
        displayName: presence.displayName || presence.username,
        role: presence.role,
        staffRoleTier: presence.staffRoleTier,
        isVip: presence.isVip,
        level: presence.level ?? 1,
        avatarConfig,
        currentRoomId: normRoom,
        status: 'online',
        updatedAt: getEstimatedServerNow(),
        serverUpdatedAt: serverTimestamp(),
      })).catch(() => undefined);

      notifyDiagnostics({
        connected: true,
        mode: 'rtdb',
        modeLabel: 'Conectado (Nuvem RTDB)',
        roomId: normRoom,
      });
      return true;
    } catch (err) {
      handleRtdbError('publishRoomPlayerPresence', err);
      notifyDiagnostics({
        connected: false,
        mode: 'local',
        modeLabel: 'Modo Local',
        roomId: normRoom,
      });
      return false;
    }
  }

  notifyDiagnostics({
    connected: false,
    mode: 'local',
    modeLabel: 'Modo Local',
    roomId: normRoom,
  });
  return false;
}

/**
 * Remove imediatamente o avatar da sala no Firebase RTDB (ao trocar de sala ou sair).
 */
export async function removeRoomPlayerPresence(
  roomId: RoomId,
  clientId: string,
): Promise<void> {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();
  if (!db || !normRoom || !clientId) return;

  const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
  const safeClient = sanitizeRtdbKey(clientId, 'cli');
  const playerRef = ref(db, `rooms/${safeRoom}/players/${safeClient}`);
  const userRef = ref(db, `users/${safeClient}`);

  if (activePresenceRef && activePresenceRef.toString() === playerRef.toString()) {
    activePresenceRef = null;
  }

  try {
    await onDisconnect(playerRef).cancel().catch(() => undefined);
    await remove(playerRef);
    void update(userRef, {
      status: 'offline',
      currentRoomId: '',
      updatedAt: getEstimatedServerNow(),
    }).catch(() => undefined);
  } catch (err) {
    handleRtdbError('removeRoomPlayerPresence', err);
  }
}

/**
 * Assina em tempo real todos os avatares conectados na mesma sala.
 * Garante reconexão automática de `onDisconnect` quando `.info/connected` volta a ficar online.
 */
export function subscribeRoomPlayers(
  roomId: RoomId,
  localClientId: string,
  getLocalPresence: () => RoomAvatarPresence | null,
  onPlayersChanged: (players: RoomAvatarPresence[]) => void,
): Unsubscribe {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();

  if (!db || !normRoom) {
    notifyDiagnostics({
      connected: false,
      mode: 'local',
      modeLabel: 'Modo Local',
      roomId: normRoom,
    });
    onPlayersChanged([]);
    return () => undefined;
  }

  const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
  const safeClient = sanitizeRtdbKey(localClientId, 'cli');
  const playersRef = ref(db, `rooms/${safeRoom}/players`);
  const myPlayerRef = ref(db, `rooms/${safeRoom}/players/${safeClient}`);
  const connectedRef = ref(db, '.info/connected');

  let unsubPlayers: Unsubscribe = () => undefined;
  let unsubConnected: Unsubscribe = () => undefined;

  try {
    unsubConnected = onValue(
      connectedRef,
      (snap) => {
        const isOnline = snap.val() === true;
        notifyDiagnostics({
          connected: isOnline,
          mode: isOnline ? 'rtdb' : 'local',
          modeLabel: isOnline ? 'Conectado (Nuvem RTDB)' : 'Modo Local',
          roomId: normRoom,
        });

        if (isOnline) {
          const localPresence = getLocalPresence();
          if (localPresence && normalizeRoomId(localPresence.roomId) === normRoom) {
            void publishRoomPlayerPresence(normRoom, localPresence);
          } else {
            void onDisconnect(myPlayerRef).remove().catch(() => undefined);
          }
        }
      },
      () => {
        // Silencioso
      },
    );

    unsubPlayers = onValue(
      playersRef,
      (snap) => {
        const val = snap.val() as Record<string, RoomAvatarPresence & { serverUpdatedAt?: number; avatarConfig?: Record<string, unknown> }> | null;
        if (!val || typeof val !== 'object') {
          notifyDiagnostics({ playerCount: 1, roomId: normRoom });
          onPlayersChanged([]);
          return;
        }
        const serverNow = getEstimatedServerNow();
        const localNow = Date.now();
        const list: RoomAvatarPresence[] = [];

        for (const rawEntry of Object.values(val)) {
          if (!rawEntry || typeof rawEntry !== 'object' || !rawEntry.clientId || !rawEntry.username) {
            continue;
          }
          const remoteTs =
            typeof rawEntry.serverUpdatedAt === 'number'
              ? rawEntry.serverUpdatedAt
              : typeof rawEntry.lastSeen === 'number'
                ? rawEntry.lastSeen
                : serverNow;

          if (serverNow - remoteTs > PRESENCE_STALE_MS && rawEntry.clientId !== localClientId) {
            continue;
          }

          // Hidrata avatarConfig da nuvem se fornecido
          const cfg = rawEntry.avatarConfig;
          const resolvedGender = (cfg?.gender as RoomAvatarPresence['avatarGender']) || rawEntry.avatarGender || 'feminino';
          const resolvedSkinTone = (cfg?.skinTone as RoomAvatarPresence['skinTone']) || rawEntry.skinTone || 'pessego';
          const resolvedEquipped = (cfg?.equipped as RoomAvatarPresence['equipped']) || rawEntry.equipped || {};
          const resolvedFaceCustomization = (cfg?.faceCustomization as RoomAvatarPresence['faceCustomization']) || rawEntry.faceCustomization;
          const resolvedCustomAvatarUrl = (cfg?.customAvatarUrl as string) || rawEntry.customAvatarUrl;
          const resolvedDisplayMode = (cfg?.avatarDisplayMode as RoomAvatarPresence['avatarDisplayMode']) || rawEntry.avatarDisplayMode;

          // Hidrata coordenadas se apenas 3D foi enviado
          let rx = typeof rawEntry.x === 'number' ? rawEntry.x : 50;
          let ry = typeof rawEntry.y === 'number' ? rawEntry.y : 50;
          if (rawEntry.position && (typeof rawEntry.x !== 'number' || typeof rawEntry.y !== 'number')) {
            const pct = worldToRoomPct(rawEntry.position.x, rawEntry.position.z);
            rx = pct.x;
            ry = pct.y;
          }

          const resolvedRotY =
            typeof rawEntry.rotY === 'number'
              ? rawEntry.rotY
              : rawEntry.rotation?.yaw ?? (rawEntry.facing === 'left' ? -0.47 : 0.47);

          const resolvedMoveMode =
            rawEntry.animation === 'run'
              ? 'run'
              : rawEntry.animation === 'walk'
                ? 'walk'
                : rawEntry.animation === 'dance'
                  ? 'dance'
                  : rawEntry.moveMode || 'idle';

          list.push({
            ...rawEntry,
            roomId: normRoom,
            currentRoomId: normRoom,
            x: rx,
            y: ry,
            rotY: resolvedRotY,
            moveMode: resolvedMoveMode,
            avatarGender: resolvedGender,
            skinTone: resolvedSkinTone,
            equipped: resolvedEquipped,
            faceCustomization: resolvedFaceCustomization,
            customAvatarUrl: resolvedCustomAvatarUrl,
            avatarDisplayMode: resolvedDisplayMode,
            lastSeen: localNow,
          });
        }

        notifyDiagnostics({
          connected: true,
          mode: 'rtdb',
          modeLabel: 'Conectado (Nuvem RTDB)',
          roomId: normRoom,
          playerCount: Math.max(1, list.length),
        });

        onPlayersChanged(list);
      },
      (err) => {
        handleRtdbError('subscribeRoomPlayers', err);
        notifyDiagnostics({
          connected: false,
          mode: 'local',
          modeLabel: 'Modo Local',
          roomId: normRoom,
        });
        onPlayersChanged([]);
      },
    );
  } catch (err) {
    handleRtdbError('subscribeRoomPlayers_init', err);
    notifyDiagnostics({
      connected: false,
      mode: 'local',
      modeLabel: 'Modo Local',
      roomId: normRoom,
    });
    onPlayersChanged([]);
  }

  return () => {
    try {
      unsubConnected();
      unsubPlayers();
    } catch {
      // Silencioso
    }
  };
}

/**
 * Envia uma mensagem de chat para a sala no Firebase RTDB (com fallback automático para Firestore).
 */
export async function publishRoomChatMessage(
  roomId: RoomId,
  message: RoomChatMessage,
): Promise<boolean> {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();
  let sentToRtdb = false;

  if (db && message.id && message.text) {
    const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
    const safeMsgId = sanitizeRtdbKey(message.id, `msg_${Date.now()}`);
    const msgRef = ref(db, `rooms/${safeRoom}/messages/${safeMsgId}`);

    try {
      const payload = stripUndefinedDeep({
        ...message,
        roomId: normRoom,
        createdAt: message.createdAt || getEstimatedServerNow(),
      });
      await set(msgRef, payload);
      sentToRtdb = true;
    } catch (err) {
      handleRtdbError('publishRoomChatMessage', err);
    }
  }

  // Envia paralelamente para o Firestore para redundância máxima na nuvem
  try {
    await sendRoomMessageToFirestore({
      id: message.id,
      roomId: normRoom,
      senderUsername: message.senderUsername,
      senderRole: message.senderRole,
      isVip: message.senderIsVip,
      text: message.text,
    });
  } catch {
    // Silencioso se offline
  }

  return sentToRtdb;
}

/**
 * Limpa as mensagens da sala no Firebase RTDB (comando /limpar).
 */
export async function clearRoomChatMessagesRtdb(roomId: RoomId): Promise<void> {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();
  if (!db || !normRoom) return;
  const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
  try {
    await remove(ref(db, `rooms/${safeRoom}/messages`));
  } catch (err) {
    handleRtdbError('clearRoomChatMessagesRtdb', err);
  }
}

/**
 * Assina as últimas 80 mensagens de chat da sala em tempo real via Firebase RTDB (com fallback para Firestore).
 */
export function subscribeRoomChatMessages(
  roomId: RoomId,
  onMessagesChanged: (messages: RoomChatMessage[]) => void,
): Unsubscribe {
  const normRoom = normalizeRoomId(roomId);
  const db = getSafeRtdb();

  if (db) {
    const safeRoom = sanitizeRtdbKey(normRoom, 'sala-principal');
    const msgsQuery = query(
      ref(db, `rooms/${safeRoom}/messages`),
      limitToLast(80),
    );

    try {
      return onValue(
        msgsQuery,
        (snap) => {
          const val = snap.val() as Record<string, RoomChatMessage> | null;
          if (!val || typeof val !== 'object') {
            onMessagesChanged([]);
            return;
          }
          const list = Object.values(val)
            .filter(
              (m): m is RoomChatMessage =>
                Boolean(m && typeof m === 'object' && m.id && m.text && m.senderUsername),
            )
            .map((m) => ({
              ...m,
              roomId: normRoom,
              createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
            }))
            .sort((a, b) => {
              if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
              return a.id.localeCompare(b.id);
            });
          onMessagesChanged(list);
        },
        (err) => {
          handleRtdbError('subscribeRoomChatMessages', err);
          return subscribeRoomMessagesFromFirestore(normRoom, onMessagesChanged);
        },
      );
    } catch (err) {
      handleRtdbError('subscribeRoomChatMessages_init', err);
    }
  }

  // Fallback seguro para Firestore
  try {
    return subscribeRoomMessagesFromFirestore(normRoom, onMessagesChanged);
  } catch {
    onMessagesChanged([]);
    return () => undefined;
  }
}

/**
 * Sincroniza estado da Cabine de DJ da sala no Firebase RTDB.
 */
export async function publishRoomDjTrackRtdb(
  roomId: RoomId,
  track: RoomDjTrack | null,
): Promise<void> {
  const db = getSafeRtdb();
  if (!db || !roomId) return;
  const safeRoom = sanitizeRtdbKey(roomId, 'lounge_party');
  const djRef = ref(db, `rooms/${safeRoom}/djTrack`);
  try {
    if (!track) {
      await remove(djRef);
      return;
    }
    await set(djRef, stripUndefinedDeep(track));
  } catch (err) {
    handleRtdbError('publishRoomDjTrackRtdb', err);
  }
}

export function subscribeRoomDjTrackRtdb(
  roomId: RoomId,
  onTrackChanged: (track: RoomDjTrack | null) => void,
): Unsubscribe {
  const db = getSafeRtdb();
  if (!db || !roomId) return () => undefined;
  const safeRoom = sanitizeRtdbKey(roomId, 'lounge_party');
  const djRef = ref(db, `rooms/${safeRoom}/djTrack`);
  try {
    return onValue(
      djRef,
      (snap) => {
        const val = snap.val() as RoomDjTrack | null;
        if (!val || !val.videoId || val.isPlaying === false) {
          onTrackChanged(null);
          return;
        }
        onTrackChanged(val);
      },
      (err) => {
        handleRtdbError('subscribeRoomDjTrackRtdb', err);
      },
    );
  } catch {
    return () => undefined;
  }
}

/**
 * Sincroniza salas personalizadas criadas por jogadores no Firebase RTDB.
 */
export async function publishCustomRoomRtdb(room: RoomDef): Promise<void> {
  const db = getSafeRtdb();
  if (!db || !room?.id) return;
  const safeRoom = sanitizeRtdbKey(room.id, `room_${Date.now()}`);
  try {
    await set(ref(db, `custom_rooms/${safeRoom}`), stripUndefinedDeep(room));
  } catch (err) {
    handleRtdbError('publishCustomRoomRtdb', err);
  }
}

export async function removeCustomRoomRtdb(roomId: RoomId): Promise<void> {
  const db = getSafeRtdb();
  if (!db || !roomId) return;
  const safeRoom = sanitizeRtdbKey(roomId, 'room');
  try {
    await remove(ref(db, `custom_rooms/${safeRoom}`));
    await remove(ref(db, `rooms/${safeRoom}`));
  } catch (err) {
    handleRtdbError('removeCustomRoomRtdb', err);
  }
}

export function subscribeCustomRoomsRtdb(
  onRoomsChanged: (rooms: RoomDef[]) => void,
): Unsubscribe {
  const db = getSafeRtdb();
  if (!db) return () => undefined;
  try {
    return onValue(
      ref(db, 'custom_rooms'),
      (snap) => {
        const val = snap.val() as Record<string, RoomDef> | null;
        if (!val || typeof val !== 'object') {
          onRoomsChanged([]);
          return;
        }
        const list = Object.values(val).filter(
          (r): r is RoomDef => Boolean(r && typeof r === 'object' && r.id && r.name),
        );
        onRoomsChanged(list);
      },
      (err) => {
        handleRtdbError('subscribeCustomRoomsRtdb', err);
      },
    );
  } catch {
    return () => undefined;
  }
}

/**
 * Publica e sincroniza o perfil e avatar do usuário na nuvem (`users/{userId}`).
 */
export async function publishCloudUserProfile(
  userId: string,
  profile: Record<string, unknown>,
): Promise<boolean> {
  const db = getSafeRtdb();
  if (!db || !userId) return false;
  const safeId = sanitizeRtdbKey(userId, 'usr');
  const userRef = ref(db, `users/${safeId}`);
  try {
    const payload = stripUndefinedDeep({
      ...profile,
      id: safeId,
      updatedAt: getEstimatedServerNow(),
      serverUpdatedAt: serverTimestamp(),
    });
    await set(userRef, payload);
    void onDisconnect(userRef).update({
      status: 'offline',
      updatedAt: getEstimatedServerNow(),
    }).catch(() => undefined);
    return true;
  } catch (err) {
    handleRtdbError('publishCloudUserProfile', err);
    return false;
  }
}

/**
 * Assina em tempo real o perfil de um usuário na nuvem (`users/{userId}`).
 */
export function subscribeCloudUserProfile(
  userId: string,
  onProfile: (profile: Record<string, unknown> | null) => void,
): Unsubscribe {
  const db = getSafeRtdb();
  if (!db || !userId) {
    onProfile(null);
    return () => undefined;
  }
  const safeId = sanitizeRtdbKey(userId, 'usr');
  const userRef = ref(db, `users/${safeId}`);
  try {
    return onValue(
      userRef,
      (snap) => {
        const val = snap.val() as Record<string, unknown> | null;
        onProfile(val ?? null);
      },
      (err) => {
        handleRtdbError('subscribeCloudUserProfile', err);
        onProfile(null);
      },
    );
  } catch {
    onProfile(null);
    return () => undefined;
  }
}

/**
 * Gerencia amizades na nuvem (`friends/{userId}/{friendId}`).
 */
export async function publishCloudFriendRelation(
  userId: string,
  friendId: string,
  friendData: Record<string, unknown>,
): Promise<boolean> {
  const db = getSafeRtdb();
  if (!db || !userId || !friendId) return false;
  const safeUser = sanitizeRtdbKey(userId, 'usr');
  const safeFriend = sanitizeRtdbKey(friendId, 'friend');
  const friendRef = ref(db, `friends/${safeUser}/${safeFriend}`);
  try {
    await set(friendRef, stripUndefinedDeep({
      ...friendData,
      friendId: safeFriend,
      updatedAt: getEstimatedServerNow(),
    }));
    return true;
  } catch (err) {
    handleRtdbError('publishCloudFriendRelation', err);
    return false;
  }
}

export async function removeCloudFriendRelation(
  userId: string,
  friendId: string,
): Promise<boolean> {
  const db = getSafeRtdb();
  if (!db || !userId || !friendId) return false;
  const safeUser = sanitizeRtdbKey(userId, 'usr');
  const safeFriend = sanitizeRtdbKey(friendId, 'friend');
  const friendRef = ref(db, `friends/${safeUser}/${safeFriend}`);
  try {
    await remove(friendRef);
    return true;
  } catch (err) {
    handleRtdbError('removeCloudFriendRelation', err);
    return false;
  }
}

/**
 * Assina a lista de amigos e status em tempo real (`friends/{userId}`).
 */
export function subscribeCloudFriends(
  userId: string,
  onFriendsChanged: (friendsMap: Record<string, Record<string, unknown>>) => void,
): Unsubscribe {
  const db = getSafeRtdb();
  if (!db || !userId) {
    onFriendsChanged({});
    return () => undefined;
  }
  const safeUser = sanitizeRtdbKey(userId, 'usr');
  const friendsRef = ref(db, `friends/${safeUser}`);
  try {
    return onValue(
      friendsRef,
      (snap) => {
        const val = snap.val() as Record<string, Record<string, unknown>> | null;
        onFriendsChanged(val ?? {});
      },
      (err) => {
        handleRtdbError('subscribeCloudFriends', err);
        onFriendsChanged({});
      },
    );
  } catch {
    onFriendsChanged({});
    return () => undefined;
  }
}

