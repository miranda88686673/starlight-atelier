import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearRoomChatMessagesRtdb,
  getMultiplayerDiagnostics,
  normalizeRoomId,
  publishRoomChatMessage,
  publishRoomDjTrackRtdb,
  publishRoomPlayerPresence,
  removeRoomPlayerPresence,
  subscribeMultiplayerDiagnostics,
  subscribeRoomChatMessages,
  subscribeRoomDjTrackRtdb,
  subscribeRoomPlayers,
  type MultiplayerDiagnostics,
} from '../services/realtimeMultiplayer';
import type {
  DanceAnimationId,
  PlayerProgressState,
  RoomAvatarPresence,
  RoomChatMessage,
  RoomDjTrack,
  RoomId,
  UserAccount,
} from '../types/game';

export interface UseRealtimeRoomMultiplayerOptions {
  roomId: RoomId;
  clientId: string;
  currentUser: UserAccount;
  playerState: PlayerProgressState;
  pos: {
    x: number;
    y: number;
    rotY?: number;
    facing: 'left' | 'right';
  };
  isWalking: boolean;
  isSprinting: boolean;
  isSeated: boolean;
  activeDanceId?: DanceAnimationId;
  lastJumpAt?: number;
  hasExitedRoom?: boolean;
  onNewChatMessage?: (msg: RoomChatMessage) => void;
}

export interface UseRealtimeRoomMultiplayerReturn {
  onlinePlayers: RoomAvatarPresence[];
  chatMessages: RoomChatMessage[];
  djTrack: RoomDjTrack | null;
  diagnostics: MultiplayerDiagnostics;
  sendChatMessage: (text: string) => Promise<boolean>;
  broadcastDjTrack: (track: RoomDjTrack | null) => Promise<void>;
  clearRoomChat: () => Promise<void>;
  publishPresenceNow: () => Promise<boolean>;
}

export function useRealtimeRoomMultiplayer({
  roomId,
  clientId,
  currentUser,
  playerState,
  pos,
  isWalking,
  isSprinting,
  isSeated,
  activeDanceId,
  lastJumpAt,
  hasExitedRoom = false,
  onNewChatMessage,
}: UseRealtimeRoomMultiplayerOptions): UseRealtimeRoomMultiplayerReturn {
  const normRoom = normalizeRoomId(roomId);

  const [onlinePlayers, setOnlinePlayers] = useState<RoomAvatarPresence[]>([]);
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [djTrack, setDjTrack] = useState<RoomDjTrack | null>(null);
  const [diagnostics, setDiagnostics] = useState<MultiplayerDiagnostics>(
    getMultiplayerDiagnostics(),
  );

  const lastBroadcastPosAtRef = useRef<number>(0);
  const onNewChatMessageRef = useRef(onNewChatMessage);
  onNewChatMessageRef.current = onNewChatMessage;

  const optionsRef = useRef({
    normRoom,
    clientId,
    currentUser,
    playerState,
    pos,
    isWalking,
    isSprinting,
    isSeated,
    activeDanceId,
    lastJumpAt,
    hasExitedRoom,
  });
  optionsRef.current = {
    normRoom,
    clientId,
    currentUser,
    playerState,
    pos,
    isWalking,
    isSprinting,
    isSeated,
    activeDanceId,
    lastJumpAt,
    hasExitedRoom,
  };

  const buildMyPresence = useCallback((): RoomAvatarPresence => {
    const opt = optionsRef.current;
    const moveMode = opt.isWalking
      ? opt.isSprinting
        ? 'run'
        : 'walk'
      : opt.isSeated
        ? 'sit'
        : opt.activeDanceId
          ? 'dance'
          : 'idle';

    return {
      clientId: opt.clientId,
      accountId: opt.currentUser.id,
      userId: opt.currentUser.id,
      username: opt.currentUser.username,
      displayName: opt.currentUser.displayName || opt.currentUser.username,
      role: opt.currentUser.role,
      staffRoleTier: opt.currentUser.staffRoleTier,
      isVip: opt.currentUser.isVip,
      level: opt.playerState.level ?? 1,
      roomId: opt.normRoom,
      currentRoomId: opt.normRoom,
      status: 'online',
      x: opt.pos.x,
      y: opt.pos.y,
      rotY: opt.pos.rotY,
      facing: opt.pos.facing,
      isSeated: opt.isSeated,
      moveMode,
      activeDanceId: opt.activeDanceId,
      lastJumpAt: opt.lastJumpAt,
      equipped: opt.playerState.equipped || {},
      skinTone: opt.playerState.skinTone || 'pessego',
      avatarGender: opt.playerState.avatarGender || 'feminino',
      faceCustomization: opt.playerState.faceCustomization,
      customAvatarUrl: opt.playerState.customAvatarUrl,
      avatarDisplayMode: opt.playerState.avatarDisplayMode,
      lastSeen: Date.now(),
    };
  }, []);

  const buildMyPresenceRef = useRef(buildMyPresence);
  buildMyPresenceRef.current = buildMyPresence;

  // Assina diagnósticos globais da nuvem (RTDB/Firestore/Local)
  useEffect(() => {
    return subscribeMultiplayerDiagnostics((d) => {
      setDiagnostics({ ...d });
    });
  }, []);

  // Assina jogadores, mensagens e DJ da sala
  useEffect(() => {
    if (hasExitedRoom || !normRoom) {
      setOnlinePlayers([]);
      setChatMessages([]);
      return;
    }

    // Publica presença inicial ao entrar na sala
    const initialPresence = buildMyPresenceRef.current();
    void publishRoomPlayerPresence(normRoom, initialPresence);

    const unsubPlayers = subscribeRoomPlayers(
      normRoom,
      clientId,
      () => (optionsRef.current.hasExitedRoom ? null : buildMyPresenceRef.current()),
      (players) => {
        setOnlinePlayers(players);
      },
    );

    let prevCount = 0;
    const unsubMessages = subscribeRoomChatMessages(normRoom, (msgs) => {
      setChatMessages(msgs);
      if (msgs.length > prevCount && prevCount > 0) {
        const lastMsg = msgs[msgs.length - 1];
        if (lastMsg && onNewChatMessageRef.current) {
          onNewChatMessageRef.current(lastMsg);
        }
      }
      prevCount = msgs.length;
    });

    const unsubDj = subscribeRoomDjTrackRtdb(normRoom, (track) => {
      setDjTrack(track);
    });

    return () => {
      unsubPlayers();
      unsubMessages();
      unsubDj();
      void removeRoomPlayerPresence(normRoom, clientId);
    };
  }, [normRoom, hasExitedRoom, clientId]);

  // Sincronização contínua com throttling (~80ms no movimento, imediato em ações/troca de roupa)
  useEffect(() => {
    if (hasExitedRoom) return;
    const now = Date.now();
    const isMoving = isWalking;

    if (!isMoving || now - lastBroadcastPosAtRef.current >= 80) {
      lastBroadcastPosAtRef.current = now;
      const presence = buildMyPresence();
      void publishRoomPlayerPresence(normRoom, presence);
    }
  }, [
    normRoom,
    hasExitedRoom,
    isWalking,
    isSprinting,
    isSeated,
    pos.x,
    pos.y,
    pos.rotY,
    pos.facing,
    activeDanceId,
    lastJumpAt,
    playerState.equipped,
    playerState.skinTone,
    playerState.avatarGender,
    playerState.faceCustomization,
    playerState.customAvatarUrl,
    playerState.avatarDisplayMode,
    currentUser.username,
    currentUser.role,
    buildMyPresence,
  ]);

  // Heartbeat periódico (10s) para manter o avatar vivo na nuvem quando parado
  useEffect(() => {
    if (hasExitedRoom || !normRoom) return;
    const heartbeatTimer = window.setInterval(() => {
      if (!optionsRef.current.isWalking && !optionsRef.current.hasExitedRoom) {
        void publishRoomPlayerPresence(normRoom, buildMyPresenceRef.current());
      }
    }, 10_000);

    return () => window.clearInterval(heartbeatTimer);
  }, [normRoom, hasExitedRoom]);

  const sendChatMessage = useCallback(
    async (text: string): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed || !normRoom) return false;

      const myPres = buildMyPresenceRef.current();
      const newMsgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newMsg: RoomChatMessage = {
        id: newMsgId,
        roomId: normRoom,
        senderUsername: currentUser.username,
        senderRole: currentUser.role,
        senderStaffTier: currentUser.staffRoleTier,
        senderIsVip: currentUser.isVip,
        text: trimmed,
        createdAt: Date.now(),
        senderAvatar: {
          equipped: playerState.equipped || {},
          skinTone: playerState.skinTone || 'pessego',
          avatarGender: playerState.avatarGender || 'feminino',
          customAvatarUrl: playerState.customAvatarUrl,
          avatarDisplayMode: playerState.avatarDisplayMode,
        },
      };

      // Atualiza balão sobre a cabeça no 3D
      myPres.lastMessage = trimmed;
      myPres.lastMessageAt = Date.now();
      void publishRoomPlayerPresence(normRoom, myPres);

      return publishRoomChatMessage(normRoom, newMsg);
    },
    [normRoom, currentUser, playerState],
  );

  const broadcastDjTrack = useCallback(
    async (track: RoomDjTrack | null): Promise<void> => {
      if (!normRoom) return;
      await publishRoomDjTrackRtdb(normRoom, track);
    },
    [normRoom],
  );

  const clearRoomChat = useCallback(async (): Promise<void> => {
    if (!normRoom) return;
    await clearRoomChatMessagesRtdb(normRoom);
  }, [normRoom]);

  const publishPresenceNow = useCallback(async (): Promise<boolean> => {
    if (!normRoom) return false;
    return publishRoomPlayerPresence(normRoom, buildMyPresenceRef.current());
  }, [normRoom]);

  return {
    onlinePlayers,
    chatMessages,
    djTrack,
    diagnostics,
    sendChatMessage,
    broadcastDjTrack,
    clearRoomChat,
    publishPresenceNow,
  };
}
