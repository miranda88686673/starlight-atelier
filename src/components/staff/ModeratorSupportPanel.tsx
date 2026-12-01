import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Bot,
  Camera,
  CheckCircle2,
  Crown,
  Flag,
  MapPin,
  MapPinOff,
  MessageSquare,
  MessageSquareText,
  Pencil,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { GLOBAL_ROOMS, SKIN_TONES } from '../../data/catalog';
import type {
  AvatarGender,
  BanReviewRequest,
  ClothingCategory,
  MockUser,
  PresenceStatus,
  RoomChatMessage,
  RoomReportEntry,
  ServerRegion,
  StaffRoleTier,
  UserAccount,
} from '../../types/game';
import { useGlobalState } from '../../core/state/GlobalStateManager';
import { hasRolePermission, resolveCoreStaffRole } from '../../core/security/RoleGuard';
import { subscribeRemoteSync } from '../../core/state/socketBridge';
import { appendRoomMessage, readRoomsSnapshot } from '../../utils/realtime';
import { publishRoomChatMessage } from '../../services/realtimeMultiplayer';
import { resilientApiRequest } from '../../utils/apiClient';
import {
  getFullClothingCatalog,
  isHiredBotAccountId,
  isItemCompatibleWithGender,
  isPrimaryAdminAccount,
  loadAccounts,
  loadPlayerProgress,
  normalizeUsername,
  unequipIncompatibleClothes,
} from '../../utils/storage';
import { runBotAutonomousLifeTick } from '../../utils/aiBots';
import {
  type BotAiTaskType,
  detectTicketLanguageRegion,
  executeGeminiBotTask,
  mapRoleTierToDefaultBotTask,
  replyTicketWithHiredBot,
} from '../../utils/botAiClient';
import { ProfileAvatar } from '../ProfileAvatar';
import { Avatar3DViewport } from '../three/Avatar3DViewport';
import {
  ALL_STAFF_ROLE_TIERS,
  DEFAULT_BOT_DRAFT,
  resizeStaffPhoto,
  STAFF_ROLE_BADGE_META,
  type StaffBotEditorPayload,
  StaffRoleBadge,
  VipBadge,
} from '../StaffDirectory';

interface ModeratorSupportPanelProps {
  currentUser: UserAccount;
  users: MockUser[];
  reports?: RoomReportEntry[];
  deletedItemIds?: string[];
  onToggleBanUser: (userId: string, reason?: string) => void;
  onSimulateSentinelChatTest: (input: {
    targetUserId: string;
    server: ServerRegion;
    sampleText: string;
  }) => { ok: boolean; message: string };
  onCreateStaffBot?: (
    input: StaffBotEditorPayload,
  ) => { ok: true } | { ok: false; error: string };
  onUpdateStaffProfile?: (
    accountId: string,
    input: StaffBotEditorPayload,
  ) => { ok: true } | { ok: false; error: string };
  onRemoveStaffMember?: (accountId: string) => void;
  onToggleBotRoam?: (accountId: string) => void;
}

const TASK_LABELS: Record<BotAiTaskType, string> = {
  moderate_room: 'Moderar Sala & Vigiar Chat',
  assist_support: 'Atender & Tirar Dúvidas (Suporte)',
  reception_welcome: 'Recepcionar Jogadores no Lobby',
  staff_coordination: 'Atuação Geral de Staff',
  ticket_reply: 'Responder Tickets (CM)',
  designer_concept: 'Conceito de Moda & Estilo',
};

export const ModeratorSupportPanel: React.FC<ModeratorSupportPanelProps> = ({
  currentUser,
  users,
  reports = [],
  deletedItemIds = [],
  onToggleBanUser,
  onSimulateSentinelChatTest,
  onCreateStaffBot,
  onUpdateStaffProfile,
  onRemoveStaffMember,
  onToggleBotRoam,
}) => {
  const {
    banReviews,
    supportModMessages,
    supportTickets,
    refreshBanReviews,
    refreshSupportModMessages,
    refreshSupportTickets,
  } = useGlobalState();

  const [selectedRoomId, setSelectedRoomId] = useState<string>('lounge_party');
  const [roomsSnap, setRoomsSnap] = useState(() => readRoomsSnapshot());
  const [banTargetIdOrUser, setBanTargetIdOrUser] = useState('');
  const [banReasonInput, setBanReasonInput] = useState('Violação das regras de convivência');
  const [sentinelInput, setSentinelInput] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Canal direto Suporte Oficial <-> Moderadores
  const [channelInput, setChannelInput] = useState('');
  const [channelBusy, setChannelBusy] = useState(false);

  // Abrir pedido manual de revisão de banimento
  const [appealTargetUser, setAppealTargetUser] = useState('');
  const [appealReason, setAppealReason] = useState('');

  // Contratação e IA Gemini dos Bots (Exclusivo Administrador Geral)
  const isOwnerAdmin = isPrimaryAdminAccount(currentUser);
  const [accountsTick, setAccountsTick] = useState(0);
  const [botEditorMode, setBotEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editingBotId, setEditingBotId] = useState<string | null>(null);
  const [botDraft, setBotDraft] = useState<StaffBotEditorPayload>(DEFAULT_BOT_DRAFT);
  const [botEditorError, setBotEditorError] = useState<string | null>(null);

  const [selectedTaskBotId, setSelectedTaskBotId] = useState<string>('');
  const [selectedTaskType, setSelectedTaskType] = useState<BotAiTaskType>('moderate_room');
  const [selectedTaskRoomId, setSelectedTaskRoomId] = useState<string>('lounge_party');
  const [taskCustomInstruction, setTaskCustomInstruction] = useState('');
  const [aiTaskBusy, setAiTaskBusy] = useState(false);

  const fullCatalog = useMemo(() => getFullClothingCatalog(), []);
  const activeCatalog = useMemo(
    () => fullCatalog.filter((item) => !deletedItemIds.includes(item.id)),
    [fullCatalog, deletedItemIds],
  );

  const hiredBots = useMemo(() => {
    void accountsTick;
    return loadAccounts().filter((a) => a.isBot && isHiredBotAccountId(a.id));
  }, [accountsTick]);

  useEffect(() => {
    if (hiredBots.length > 0 && !hiredBots.some((b) => b.id === selectedTaskBotId)) {
      const first = hiredBots[0];
      setSelectedTaskBotId(first.id);
      setSelectedTaskType(mapRoleTierToDefaultBotTask(first.staffRoleTier));
    }
  }, [hiredBots, selectedTaskBotId]);

  useEffect(() => {
    void refreshBanReviews();
    void refreshSupportModMessages();
    setRoomsSnap(readRoomsSnapshot());
    return subscribeRemoteSync({
      onInit: () => {
        setRoomsSnap(readRoomsSnapshot());
        setAccountsTick((t) => t + 1);
      },
      onRoomSnapshotSync: () => setRoomsSnap(readRoomsSnapshot()),
      onRoomChatBroadcast: () => setRoomsSnap(readRoomsSnapshot()),
      onPatch: (p) => {
        if (p.roomsSnapshot) setRoomsSnap(readRoomsSnapshot());
        if (p.accounts) setAccountsTick((t) => t + 1);
      },
    });
  }, [refreshBanReviews, refreshSupportModMessages]);

  const role = resolveCoreStaffRole(currentUser);
  const canModerate = hasRolePermission(currentUser, ['admin', 'moderator']);

  const staffHeaders = {
    'x-actor-id': currentUser.id,
    'x-staff-role': role || 'moderator',
    'x-actor-email': currentUser.email,
  };

  const allRooms = useMemo(
    () => [...GLOBAL_ROOMS, ...(roomsSnap.customRooms ?? [])],
    [roomsSnap.customRooms],
  );
  const roomMessages = roomsSnap.messagesByRoom?.[selectedRoomId] ?? [];

  // Lista destacada da equipe oficial de Suporte nas salas oficiais
  const officialSupportRoster = useMemo(() => {
    const byUser = new Map<string, { username: string; rooms: string[] }>();
    const overrides = roomsSnap.officialOverrides ?? {};
    for (const room of GLOBAL_ROOMS) {
      const list = overrides[room.id]?.supportStaff ?? room.supportStaff ?? [];
      for (const uname of list) {
        const norm = normalizeUsername(uname);
        if (!norm) continue;
        const existing = byUser.get(norm);
        if (existing) {
          if (!existing.rooms.includes(room.name)) {
            existing.rooms.push(room.name);
          }
        } else {
          byUser.set(norm, { username: uname.trim(), rooms: [room.name] });
        }
      }
    }
    return Array.from(byUser.values());
  }, [roomsSnap.officialOverrides]);

  const isViewerOfficialSupport = useMemo(() => {
    const norm = normalizeUsername(currentUser.username);
    return officialSupportRoster.some((m) => normalizeUsername(m.username) === norm);
  }, [currentUser.username, officialSupportRoster]);

  const handleSendDirectSupportModMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = channelInput.trim();
    if (!text || channelBusy) return;
    setChannelBusy(true);
    try {
      const payload = {
        senderAccountId: currentUser.id,
        senderUsername: currentUser.username,
        text,
      };
      const data = await resilientApiRequest<{ ok?: boolean; error?: string }>(
        '/api/support-mod/messages',
        {
          method: 'POST',
          body: payload,
          socketEvent: 'support_mod:send_message',
          socketPayload: payload,
        },
      );
      if (data.ok) {
        setChannelInput('');
        await refreshSupportModMessages();
      } else {
        setFeedback(data.error || 'Não foi possível enviar mensagem no canal direto.');
      }
    } finally {
      setChannelBusy(false);
    }
  };

  const handleBanReviewDecision = async (
    review: BanReviewRequest,
    status: 'approved_unban' | 'upheld',
  ) => {
    if (!canModerate) return;
    setBusy(true);
    try {
      const data = await resilientApiRequest<{ ok?: boolean; error?: string }>(
        `/api/ban-reviews/${encodeURIComponent(review.id)}`,
        {
          method: 'PATCH',
          headers: staffHeaders,
          body: {
            status,
            moderatorNote:
              status === 'approved_unban'
                ? 'Desbanimento aprovado pela Moderação após análise.'
                : 'Banimento mantido conforme histórico de regras.',
            reviewerUsername: currentUser.displayName || currentUser.username,
          },
        },
      );
      if (data.ok) {
        setFeedback(
          status === 'approved_unban'
            ? `Conta "${review.targetUsername}" desbanida e revisão concluída!`
            : `Banimento de "${review.targetUsername}" mantido.`,
        );
        await refreshBanReviews();
      } else {
        setFeedback(data.error || 'Erro ao decidir revisão.');
      }
    } catch {
      setFeedback('Falha de rede na revisão de banimento.');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectPunishById = (action: 'ban' | 'mute') => {
    if (!canModerate) return;
    const raw = banTargetIdOrUser.trim();
    if (!raw) return;
    const target = users.find(
      (u) =>
        u.id.toLowerCase() === raw.toLowerCase() ||
        u.username.toLowerCase() === raw.toLowerCase(),
    );
    if (!target) {
      setFeedback(`Usuário ou ID "${raw}" não encontrado na lista de jogadores.`);
      return;
    }
    if (action === 'ban') {
      onToggleBanUser(target.id, banReasonInput.trim() || 'Punição via Mesa de Moderação');
      setFeedback(
        target.status === 'banned'
          ? `Banimento de "${target.username}" (${target.id}) removido.`
          : `Usuário "${target.username}" (${target.id}) banido pela Moderação.`,
      );
    } else {
      const res = onSimulateSentinelChatTest({
        targetUserId: target.id,
        server: currentUser.serverRegion || 'BR',
        sampleText: sentinelInput.trim() || 'ofensa',
      });
      setFeedback(res.message);
    }
    setBanTargetIdOrUser('');
  };

  const handleCreateBanReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canModerate || !appealTargetUser.trim()) return;
    setBusy(true);
    try {
      const data = await resilientApiRequest<{ ok?: boolean; error?: string }>(
        '/api/ban-reviews',
        {
          method: 'POST',
          body: {
            targetUsername: appealTargetUser.trim(),
            reason: appealReason.trim() || 'Solicitação de revisão de banimento',
          },
        },
      );
      if (data.ok) {
        setAppealTargetUser('');
        setAppealReason('');
        setFeedback('Pedido de revisão de banimento adicionado à fila.');
        await refreshBanReviews();
      } else if (data.error) {
        setFeedback(data.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const pendingReviewsCount = banReviews.filter((r) => r.status === 'pending').length;

  const openHireBotModal = () => {
    if (!isOwnerAdmin) return;
    setBotEditorMode('create');
    setEditingBotId(null);
    setBotDraft({
      ...DEFAULT_BOT_DRAFT,
      isBot: true,
      botAutoReplyTickets: true,
      equipped: { ...DEFAULT_BOT_DRAFT.equipped },
    });
    setBotEditorError(null);
  };

  const openEditHiredBotModal = (bot: UserAccount) => {
    if (!isOwnerAdmin) return;
    const progress = loadPlayerProgress(bot.id, bot.avatarGender);
    const rawTier: StaffRoleTier = bot.staffRoleTier ?? 'support';
    const tier: StaffRoleTier =
      rawTier === 'staff' || rawTier === 'designer_global'
        ? 'support'
        : rawTier === 'moderation'
          ? 'mod_br'
          : rawTier;
    const existingPic = bot.profilePic || progress.profilePic || progress.customAvatarUrl;
    setBotEditorMode('edit');
    setEditingBotId(bot.id);
    setBotDraft({
      displayName: bot.displayName,
      username: bot.username,
      bio: progress.bio,
      staffRoleTier: tier,
      staffRoleTitle:
        rawTier === 'staff' || rawTier === 'moderation' || rawTier === 'designer_global'
          ? STAFF_ROLE_BADGE_META[tier].defaultTitle
          : bot.staffRoleTitle || STAFF_ROLE_BADGE_META[tier].defaultTitle,
      presenceStatus: progress.presenceStatus,
      avatarGender: progress.avatarGender,
      skinTone: progress.skinTone,
      equipped: { ...progress.equipped },
      customAvatarUrl: existingPic,
      profilePic: existingPic,
      avatarDisplayMode:
        progress.avatarDisplayMode === 'photo' || Boolean(existingPic) ? 'photo' : 'medoll',
      botAiSpecialty: bot.botAiSpecialty ?? 'hybrid',
      botActive: bot.botActive !== false,
      botRoamRooms: bot.botRoamRooms !== false,
      botAiPrompt: bot.botAiPrompt ?? '',
      botWelcomeMessage: bot.botWelcomeMessage ?? '',
      botStatusDescription: bot.botStatusDescription ?? progress.bio,
      botAutoReplyTickets: Boolean(bot.botAutoReplyTickets),
      isBot: true,
      isVip: Boolean(bot.isVip),
    });
    setBotEditorError(null);
  };

  const handleBotPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setBotEditorError('Selecione uma imagem válida (PNG, JPG ou WebP).');
      return;
    }
    try {
      const dataUrl = await resizeStaffPhoto(file, 280);
      setBotDraft((prev) => ({
        ...prev,
        profilePic: dataUrl,
        customAvatarUrl: dataUrl,
        avatarDisplayMode: 'photo',
      }));
      setBotEditorError(null);
    } catch {
      setBotEditorError('Não foi possível processar a foto enviada.');
    }
  };

  const handleBotGenderSwitch = (nextGender: AvatarGender) => {
    setBotDraft((prev) => {
      const { nextEquipped } = unequipIncompatibleClothes(
        prev.equipped,
        nextGender,
        fullCatalog,
      );
      return {
        ...prev,
        avatarGender: nextGender,
        equipped: nextEquipped,
      };
    });
  };

  const handleBotEquipChange = (category: ClothingCategory, itemId: string) => {
    setBotDraft((prev) => {
      const nextEquipped = { ...prev.equipped };
      if (!itemId) {
        delete nextEquipped[category];
      } else {
        nextEquipped[category] = itemId;
        if (category === 'vestidos') {
          delete nextEquipped.blusas;
          delete nextEquipped.calcas;
        } else if (category === 'blusas' || category === 'calcas') {
          delete nextEquipped.vestidos;
        }
      }
      return { ...prev, equipped: nextEquipped };
    });
  };

  const handleBotEditorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerAdmin) return;
    setBotEditorError(null);

    if (botEditorMode === 'create') {
      if (!onCreateStaffBot) return;
      const res = onCreateStaffBot({ ...botDraft, isBot: true });
      if (!res.ok) {
        setBotEditorError(res.error);
        return;
      }
      setBotEditorMode(null);
      setAccountsTick((t) => t + 1);
      runBotAutonomousLifeTick();
      setRoomsSnap(readRoomsSnapshot());
      setFeedback(
        `BOT "${botDraft.displayName}" contratado com IA Gemini (${STAFF_ROLE_BADGE_META[botDraft.staffRoleTier].label})! Para os jogadores aparece 100% como integrante humano da Staff.`,
      );
      return;
    }

    if (botEditorMode === 'edit' && editingBotId && onUpdateStaffProfile) {
      const res = onUpdateStaffProfile(editingBotId, { ...botDraft, isBot: true });
      if (!res.ok) {
        setBotEditorError(res.error);
        return;
      }
      setBotEditorMode(null);
      setAccountsTick((t) => t + 1);
      runBotAutonomousLifeTick();
      setRoomsSnap(readRoomsSnapshot());
      setFeedback(`Perfil e aparência 3D de "${botDraft.displayName}" atualizados!`);
    }
  };

  const handleExecuteGeminiBotTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerAdmin || aiTaskBusy) return;
    const targetBot = hiredBots.find((b) => b.id === selectedTaskBotId);
    if (!targetBot) {
      setFeedback('Contrate e selecione um BOT primeiro.');
      return;
    }

    const isCmBot = Boolean(targetBot.staffRoleTier?.startsWith('cm_'));
    if (isCmBot) {
      const botServer: ServerRegion =
        targetBot.staffRoleTier === 'cm_es'
          ? 'ES'
          : targetBot.staffRoleTier === 'cm_en'
            ? 'EN'
            : 'BR';
      const pendingTicket =
        supportTickets.find(
          (t) => t.status === 'open' && detectTicketLanguageRegion(t) === botServer,
        ) ??
        supportTickets.find((t) => t.status === 'open') ??
        supportTickets.find(
          (t) => t.status === 'answered' && detectTicketLanguageRegion(t) === botServer,
        ) ??
        supportTickets.find((t) => t.status === 'answered');
      if (!pendingTicket) {
        setFeedback(
          `${targetBot.displayName} (Community Manager) atua exclusivamente nos tickets enviados na aba de login. Não há tickets pendentes no momento.`,
        );
        return;
      }

      setAiTaskBusy(true);
      try {
        const ticketRes = await replyTicketWithHiredBot({
          ticket: pendingTicket,
          bot: targetBot,
          actor: currentUser,
          customInstruction: taskCustomInstruction.trim() || undefined,
        });
        if (!ticketRes.ok) {
          setFeedback(ticketRes.error);
          return;
        }
        setTaskCustomInstruction('');
        await refreshSupportTickets();
        setFeedback(
          `Community Manager (${targetBot.displayName}) respondeu ao Ticket #${pendingTicket.id.slice(-8)} da aba de login!`,
        );
      } finally {
        setAiTaskBusy(false);
      }
      return;
    }

    const targetRoom =
      allRooms.find((r) => r.id === selectedTaskRoomId) ?? allRooms[0];
    const recentRoomMsgs = (roomsSnap.messagesByRoom?.[targetRoom.id] ?? []).slice(-18);

    setAiTaskBusy(true);
    try {
      const res = await executeGeminiBotTask({
        bot: targetBot,
        taskType: selectedTaskType,
        actor: currentUser,
        context: {
          customInstruction: taskCustomInstruction.trim() || undefined,
          roomName: targetRoom.name,
          recentMessages: recentRoomMsgs,
          reports: reports.slice(0, 10),
        },
      });

      if (!res.ok) {
        setFeedback(res.error);
        return;
      }

      const { result } = res;
      const msgToPost = (result.roomMessage || result.replyText || '').trim();
      if (msgToPost) {
        const botProgress = loadPlayerProgress(targetBot.id, targetBot.avatarGender);
        const now = Date.now();
        const chatMsg: RoomChatMessage = {
          id: `msg_ai_${targetBot.id}_${now}`,
          roomId: targetRoom.id,
          senderUsername: targetBot.username,
          senderRole: 'admin',
          senderStaffTier: targetBot.staffRoleTier,
          senderIsVip: Boolean(targetBot.isVip),
          text: msgToPost,
          createdAt: now,
          senderAvatar: {
            equipped: botProgress.equipped,
            skinTone: botProgress.skinTone,
            avatarGender: botProgress.avatarGender,
            customAvatarUrl: botProgress.customAvatarUrl,
            avatarDisplayMode: botProgress.avatarDisplayMode,
          },
        };
        const updatedSnap = appendRoomMessage(targetRoom.id, chatMsg, `bot_live_${targetBot.id}`, null);
        setRoomsSnap(updatedSnap);
        void publishRoomChatMessage(targetRoom.id, chatMsg);
      }

      if (result.moderationAction === 'ban' && result.targetUsername) {
        const matched = users.find(
          (u) => normalizeUsername(u.username) === normalizeUsername(result.targetUsername || ''),
        );
        if (matched && matched.status !== 'banned') {
          onToggleBanUser(
            matched.id,
            result.moderationReason || `Punição recomendada pelo cargo (${targetBot.displayName})`,
          );
        }
      }

      setTaskCustomInstruction('');
      setFeedback(
        `IA Gemini (${targetBot.displayName} · ${STAFF_ROLE_BADGE_META[targetBot.staffRoleTier ?? 'support'].label}): ${result.summary}`,
      );
    } finally {
      setAiTaskBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Mesa da Moderação & Suporte Oficial */}
      <div className="bg-[#064E3B] text-white rounded-xl p-5 border border-[#34D399]/40 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-[#34D399]/50 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#34D399]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-bold text-white">
                {canModerate
                  ? 'Mesa da Moderação · Segurança & Conduta'
                  : 'Mesa de Suporte Oficial · Apoio aos Jogadores'}
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-[#34D399] text-[#06281E] rounded-md">
                {pendingReviewsCount} Revisão(ões) Pendente(s)
              </span>
              {isViewerOfficialSupport && !canModerate && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-black rounded-md bg-gradient-to-r from-amber-300 to-yellow-500 text-[#451A03] shadow-[0_0_10px_rgba(251,191,36,0.85)]">
                  <span className="w-3.5 h-3.5 rounded-full bg-[#451A03] text-amber-300 inline-flex items-center justify-center font-black text-[9px]">
                    S
                  </span>
                  Suporte Oficial (Sem Poder Punitivo)
                </span>
              )}
            </div>
            <p className="text-xs text-emerald-100 mt-0.5">
              {canModerate
                ? 'Monitoramento do chat das salas em tempo real, canal direto com a equipe de Suporte, denúncias /report e punição direta por User ID.'
                : 'Atendimento e tira-dúvidas nas salas oficiais com comunicação direta com a equipe de Moderadores (cargo informativo, sem poder de banimento/mute).'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void refreshBanReviews();
            void refreshSupportModMessages();
            setRoomsSnap(readRoomsSnapshot());
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Sincronizar Moderação
        </button>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 0. EXCLUSIVO ADMINISTRADOR: Contratar BOT com Foto, Avatar 3D Completo e Inteligência Gemini */}
      {isOwnerAdmin && (
        <section className="bg-gradient-to-br from-[#FFF7ED] via-white to-[#FDF2F5]/60 border-2 border-orange-300 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-200/80 pb-3.5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-[0_0_14px_rgba(249,115,22,0.55)]">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-display text-base font-bold text-[#1C1917]">
                    Contratar BOT Inteligente (Exclusivo Administrador)
                  </h4>
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-orange-100 text-orange-900 border border-orange-300">
                    Motor Gemini IA · 100% Disfarce Humano
                  </span>
                </div>
                <p className="text-[11px] text-[#57534E] mt-0.5">
                  Personalize foto de perfil do PC, corpo e roupas 3D completas, cargo na Staff e diretrizes da IA. Nenhum bot fantasma existe: apenas os contratados por você atuam no jogo.
                </p>
              </div>
            </div>

            {onCreateStaffBot && (
              <button
                type="button"
                onClick={openHireBotModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-[0_0_12px_rgba(249,115,22,0.45)] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Contratar BOT (Foto + Avatar 3D + IA)
              </button>
            )}
          </div>

          {hiredBots.length === 0 ? (
            <div className="p-4 rounded-xl bg-white/90 border border-orange-200 text-xs text-[#7C2D12]">
              Nenhum BOT contratado no momento. Clique em <strong>Contratar BOT</strong> acima para criar seu primeiro integrante com foto, personagem 3D e inteligência artificial de ponta para o cargo escolhido.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Lista de Bots Contratados */}
              <div className="lg:col-span-7 space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {hiredBots.map((bot) => {
                  const prog = loadPlayerProgress(bot.id, bot.avatarGender);
                  const tier = bot.staffRoleTier ?? 'support';
                  const isRoaming = bot.botRoamRooms !== false;
                  return (
                    <div
                      key={bot.id}
                      className="p-3 rounded-xl bg-white border border-[#E6E0D8] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ProfileAvatar
                          username={bot.username}
                          equipped={prog.equipped}
                          skinTone={prog.skinTone}
                          avatarGender={prog.avatarGender}
                          profilePic={bot.profilePic}
                          customAvatarUrl={prog.customAvatarUrl}
                          avatarDisplayMode={
                            bot.profilePic || prog.profilePic ? 'photo' : prog.avatarDisplayMode
                          }
                          deletedItemIds={deletedItemIds}
                          sizeClass="w-12 h-12"
                          roundedClass="rounded-xl"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#1C1917] truncate">
                              {bot.displayName}
                            </span>
                            <span className="text-[11px] font-mono-num text-[#6B645D]">
                              {bot.username}
                            </span>
                            <StaffRoleBadge tier={tier} compact />
                            {bot.isVip && <VipBadge compact />}
                          </div>
                          <p className="text-[11px] text-[#57534E] line-clamp-1 mt-0.5">
                            {bot.botAiPrompt
                              ? `IA: ${bot.botAiPrompt}`
                              : `Atuação inteligente conforme cargo (${STAFF_ROLE_BADGE_META[tier].label})`}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-[#78716C]">
                            {tier.startsWith('cm_') ? (
                              <span className="text-orange-800 font-semibold">
                                ✓ Exclusivo Tickets (Aba de Login)
                              </span>
                            ) : (
                              <>
                                <span>
                                  {bot.botAutoReplyTickets
                                    ? '✓ Responde Tickets (Login)'
                                    : 'Tickets manuais'}
                                </span>
                                <span>·</span>
                                <span>{isRoaming ? 'Circulando nas salas' : 'Pausado fora das salas'}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {onToggleBotRoam && !tier.startsWith('cm_') && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleBotRoam(bot.id);
                              setAccountsTick((t) => t + 1);
                              runBotAutonomousLifeTick();
                              setRoomsSnap(readRoomsSnapshot());
                            }}
                            title={isRoaming ? 'Retirar das salas' : 'Liberar nas salas'}
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                              isRoaming
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-[#FAF8F5] text-[#57534E] border-[#E6E0D8]'
                            }`}
                          >
                            {isRoaming ? (
                              <MapPin className="w-3 h-3" />
                            ) : (
                              <MapPinOff className="w-3 h-3" />
                            )}
                            {isRoaming ? 'Nas Salas' : 'Pausado'}
                          </button>
                        )}
                        {onUpdateStaffProfile && (
                          <button
                            type="button"
                            onClick={() => openEditHiredBotModal(bot)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] bg-[#FAF8F5] hover:bg-[#F2ECE3] border border-[#E6E0D8] rounded-md cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 text-[#C8235D]" />
                            Editar
                          </button>
                        )}
                        {onRemoveStaffMember && (
                          <button
                            type="button"
                            onClick={() => {
                              onRemoveStaffMember(bot.id);
                              setAccountsTick((t) => t + 1);
                              setRoomsSnap(readRoomsSnapshot());
                              setFeedback(`BOT "${bot.displayName}" removido da equipe.`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Executor de Tarefas Gemini IA */}
              <form
                onSubmit={(e) => void handleExecuteGeminiBotTask(e)}
                className="lg:col-span-5 bg-white border border-orange-200 rounded-xl p-4 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-orange-900">
                  <Sparkles className="w-4 h-4 text-orange-600" />
                  Executar Tarefa do Cargo com Gemini IA
                </div>
                {(() => {
                  const activeTaskBot = hiredBots.find((b) => b.id === selectedTaskBotId);
                  const isSelectedCmBot = Boolean(activeTaskBot?.staffRoleTier?.startsWith('cm_'));
                  if (isSelectedCmBot) {
                    return (
                      <>
                        <div className="grid grid-cols-1 gap-2">
                          <label className="block">
                            <span className="text-[11px] font-semibold text-[#44403C]">BOT / Integrante</span>
                            <select
                              value={selectedTaskBotId}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                setSelectedTaskBotId(nextId);
                                const b = hiredBots.find((item) => item.id === nextId);
                                if (b) setSelectedTaskType(mapRoleTierToDefaultBotTask(b.staffRoleTier));
                              }}
                              className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                            >
                              {hiredBots.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.displayName} ({STAFF_ROLE_BADGE_META[b.staffRoleTier ?? 'support'].label})
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <p className="text-[11px] font-medium text-orange-900 bg-orange-50 border border-orange-200 rounded-lg px-2.5 py-2">
                          Community Manager responde exclusivamente aos tickets criados na aba de login. Ao executar agora, ele responderá ao ticket aberto mais recente.
                        </p>
                      </>
                    );
                  }
                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-[11px] font-semibold text-[#44403C]">BOT / Integrante</span>
                          <select
                            value={selectedTaskBotId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedTaskBotId(nextId);
                              const b = hiredBots.find((item) => item.id === nextId);
                              if (b) setSelectedTaskType(mapRoleTierToDefaultBotTask(b.staffRoleTier));
                            }}
                            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                          >
                            {hiredBots.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.displayName} ({STAFF_ROLE_BADGE_META[b.staffRoleTier ?? 'support'].label})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-semibold text-[#44403C]">Sala Alvo</span>
                          <select
                            value={selectedTaskRoomId}
                            onChange={(e) => setSelectedTaskRoomId(e.target.value)}
                            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                          >
                            {allRooms.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="block">
                        <span className="text-[11px] font-semibold text-[#44403C]">Função / Tarefa</span>
                        <select
                          value={selectedTaskType}
                          onChange={(e) => setSelectedTaskType(e.target.value as BotAiTaskType)}
                          className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                        >
                          {(Object.keys(TASK_LABELS) as BotAiTaskType[])
                            .filter((t) => t !== 'designer_concept')
                            .map((t) => (
                              <option key={t} value={t}>
                                {TASK_LABELS[t]}
                              </option>
                            ))}
                        </select>
                      </label>
                    </>
                  );
                })()}

                <label className="block">
                  <span className="text-[11px] font-semibold text-[#44403C]">
                    Ordem ou contexto (opcional)
                  </span>
                  <input
                    type="text"
                    value={taskCustomInstruction}
                    onChange={(e) => setTaskCustomInstruction(e.target.value)}
                    placeholder="Ex: Dê boas-vindas, avalie o chat da sala e oriente os jogadores..."
                    className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                  />
                </label>

                <button
                  type="submit"
                  disabled={aiTaskBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1C1917] hover:bg-[#332E2B] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-orange-400" />
                  {aiTaskBusy ? 'Processando com Gemini IA...' : 'Executar Tarefa Agora'}
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {/* 1. DESTAQUE NA ABA MODERAÇÃO: Equipe Oficial de Suporte (S Dourado) + Canal Direto com Moderadores */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-gradient-to-br from-[#FFFBEB] via-white to-[#FEF3C7]/40 border-2 border-amber-300 rounded-xl p-5 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-base font-bold text-[#78350F] flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 text-[#451A03] font-black text-xs inline-flex items-center justify-center shadow-[0_0_12px_rgba(251,191,36,0.95)] ring-2 ring-yellow-200 animate-pulse">
                S
              </span>
              Equipe de Suporte Oficial
            </h4>
            <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-200/80 text-[#78350F]">
              {officialSupportRoster.length} membro(s)
            </span>
          </div>
          <p className="text-[11px] text-[#78350F]/90 leading-relaxed">
            Usuários nomeados pelo Administrador como <strong>Suporte</strong> nas salas oficiais exibem o emblema{' '}
            <strong>S dourado brilhante</strong>. Eles <strong>não possuem poderes de moderação</strong>: atuam tirando dúvidas da comunidade e reportando ocorrências diretamente aos Moderadores.
          </p>

          <div className="max-h-56 overflow-y-auto space-y-2 pt-1">
            {officialSupportRoster.length === 0 ? (
              <div className="p-3 rounded-lg bg-white/80 border border-amber-200 text-xs text-[#92400E]">
                Nenhum usuário com cargo <strong>Suporte</strong> ativo no momento. O Administrador pode atribuir esse cargo dentro das salas oficiais em <em>Gerenciar Cargo</em>.
              </div>
            ) : (
              officialSupportRoster.map((member) => (
                <div
                  key={member.username}
                  className="p-2.5 rounded-lg bg-white border border-amber-200/90 flex items-start justify-between gap-2 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 text-[#451A03] font-black text-xs inline-flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(251,191,36,0.9)] ring-1 ring-yellow-200 animate-pulse">
                      S
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#1C1917] truncate">
                          @{member.username}
                        </span>
                        <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase rounded bg-amber-100 text-[#92400E] border border-amber-300">
                          Suporte
                        </span>
                      </div>
                      <p className="text-[10px] text-[#78716C] truncate">
                        Salas: {member.rooms.join(', ')}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-[#E6E0D8] rounded-xl p-5 flex flex-col space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#EFEAE3] pb-2.5">
            <div>
              <h4 className="font-display text-base font-bold text-[#1C1917] flex items-center gap-2">
                <MessageSquareText className="w-4 h-4 text-[#059669]" />
                Canal Direto: Suporte Oficial ↔ Equipe de Moderadores
              </h4>
              <p className="text-[11px] text-[#6B645D]">
                Comunicação direta em tempo real para encaminhar dúvidas complexas, denúncias e solicitações urgentes.
              </p>
            </div>
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
          </div>

          <div className="max-h-56 min-h-[160px] overflow-y-auto space-y-2 p-3 rounded-xl bg-[#FAF8F5] border border-[#EFEAE3]">
            {supportModMessages.length === 0 ? (
              <p className="text-xs text-[#6B645D]">
                Nenhuma mensagem enviada no canal direto ainda. Envie um aviso para alinhar o atendimento entre Suporte e Moderadores.
              </p>
            ) : (
              supportModMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-2.5 rounded-lg border text-xs ${
                    msg.isSupport
                      ? 'bg-amber-50/70 border-amber-200'
                      : 'bg-white border-[#E6E0D8]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {msg.isSupport && (
                        <span className="w-4 h-4 rounded-full bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 text-[#451A03] font-black text-[9px] inline-flex items-center justify-center shadow-[0_0_8px_rgba(251,191,36,0.9)]">
                          S
                        </span>
                      )}
                      <span className="font-bold text-[#1C1917]">
                        @{msg.senderUsername}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-bold rounded ${
                          msg.isSupport
                            ? 'bg-amber-200 text-[#78350F]'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {msg.senderRoleLabel}
                      </span>
                    </div>
                    <span className="text-[10px] text-[#78716C] font-mono">
                      {new Date(msg.createdAt).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[#44403C] mt-1 break-words">{msg.text}</p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => void handleSendDirectSupportModMessage(e)}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value)}
              placeholder="Escreva para a equipe de Suporte / Moderadores..."
              className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#059669]"
            />
            <button
              type="submit"
              disabled={channelBusy || !channelInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#064E3B] hover:bg-[#065F46] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {channelBusy ? 'Enviando...' : 'Enviar'}
            </button>
          </form>
        </section>
      </div>

      {/* 2. Histórico de Chat em Tempo Real + Banir/Mutar por User ID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E6E0D8] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-base font-bold text-[#1C1917] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#059669]" />
              Histórico de Chat das Salas
            </h4>
            <select
              value={selectedRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
            >
              {allRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#EFEAE3]">
            {roomMessages.length === 0 ? (
              <p className="text-xs text-[#6B645D]">Nenhuma mensagem recente nesta sala.</p>
            ) : (
              roomMessages.slice(-25).map((msg) => {
                const matchedUser = users.find(
                  (u) => u.username.toLowerCase() === msg.senderUsername.toLowerCase(),
                );
                return (
                  <div
                    key={msg.id}
                    className="p-2 rounded-lg bg-white border border-[#EFEAE3] flex items-start justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#1C1917]">{msg.senderUsername}</span>{' '}
                      <span className="text-[10px] text-[#78716C] font-mono">
                        {new Date(msg.createdAt).toLocaleTimeString('pt-BR')}
                      </span>
                      <p className="text-[#44403C] break-words">{msg.text}</p>
                    </div>
                    {canModerate && matchedUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setBanTargetIdOrUser(matchedUser.id);
                          setFeedback(`Alvo selecionado: ${matchedUser.username} (${matchedUser.id})`);
                        }}
                        className="px-2 py-0.5 text-[10px] font-semibold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded shrink-0 cursor-pointer"
                      >
                        Selecionar ID
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {canModerate ? (
          <section className="bg-white border border-[#E6E0D8] rounded-xl p-5 space-y-3">
            <h4 className="font-display text-base font-bold text-[#1C1917] flex items-center gap-2">
              <UserX className="w-4 h-4 text-[#B91C1C]" />
              Banir ou Mutar Diretamente por User ID
            </h4>
            <label className="block">
              <span className="text-xs font-semibold text-[#44403C]">
                User ID ou @username
              </span>
              <input
                type="text"
                list="mod-user-ids"
                value={banTargetIdOrUser}
                onChange={(e) => setBanTargetIdOrUser(e.target.value)}
                placeholder="Ex: @nome_jogador ou ID"
                className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
              />
              <datalist id="mod-user-ids">
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-[#44403C]">Motivo registrado</span>
              <input
                type="text"
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[#6B645D]">
                Teste Sentinela (mensagem simulada opcional para aplicar advertência/mute)
              </span>
              <input
                type="text"
                value={sentinelInput}
                onChange={(e) => setSentinelInput(e.target.value)}
                placeholder="Ex: ofensa"
                className="mt-1 w-full px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
              />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleDirectPunishById('ban')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                Banir / Desbanir ID
              </button>
              <button
                type="button"
                onClick={() => handleDirectPunishById('mute')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#FAF8F5] border border-[#E6E0D8] hover:border-[#C8235D] text-[#1C1917] rounded-lg cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                Disparar Sentinela / Mute
              </button>
            </div>
          </section>
        ) : (
          <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 flex flex-col justify-center space-y-2.5">
            <div className="flex items-center gap-2 text-[#92400E]">
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 text-[#451A03] font-black text-xs inline-flex items-center justify-center shadow-[0_0_10px_rgba(251,191,36,0.9)]">
                S
              </span>
              <h4 className="font-display text-base font-bold">
                Atribuições do Cargo Suporte Oficial
              </h4>
            </div>
            <p className="text-xs text-[#78350F] leading-relaxed">
              Seu cargo é focado exclusivamente em acolher os jogadores nas salas oficiais, tirar dúvidas sobre regras, loja e mecânicas, e encaminhar casos graves diretamente aos Moderadores pelo canal acima.
            </p>
            <p className="text-[11px] font-semibold text-[#92400E]">
              Por segurança da comunidade, o cargo Suporte não possui comandos de banimento, mute ou expulsão.
            </p>
          </section>
        )}
      </div>

      {/* 3. Fila de Revisão de Banimentos & Denúncias /report */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E6E0D8] rounded-xl p-5 space-y-3">
          <h4 className="font-display text-base font-bold text-[#1C1917] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#059669]" />
            Fila de Revisão de Banimentos ({banReviews.length})
          </h4>
          {canModerate && (
            <form onSubmit={handleCreateBanReview} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={appealTargetUser}
                onChange={(e) => setAppealTargetUser(e.target.value)}
                placeholder="@usuário banido"
                className="px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
              />
              <input
                type="text"
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Justificativa do recurso"
                className="px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1C1917] rounded-lg cursor-pointer"
              >
                Registrar Revisão
              </button>
            </form>
          )}

          <div className="max-h-56 overflow-y-auto space-y-2">
            {banReviews.length === 0 ? (
              <p className="text-xs text-[#6B645D]">Nenhuma revisão de banimento na fila.</p>
            ) : (
              banReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-3 rounded-lg bg-[#FAF8F5] border border-[#EFEAE3] text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <strong>@{rev.targetUsername}</strong>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white border border-[#E6E0D8]">
                      {rev.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#57534E]">{rev.reason}</p>
                  {canModerate && rev.status === 'pending' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBanReviewDecision(rev, 'approved_unban')}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded cursor-pointer"
                      >
                        Aprovar Desbanimento
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBanReviewDecision(rev, 'upheld')}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-rose-600 text-white rounded cursor-pointer"
                      >
                        Manter Ban
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border border-[#E6E0D8] rounded-xl p-5 space-y-3">
          <h4 className="font-display text-base font-bold text-[#1C1917] flex items-center gap-2">
            <Flag className="w-4 h-4 text-[#C8235D]" />
            Denúncias de Jogadores `/report` ({reports.length})
          </h4>
          <div className="max-h-64 overflow-y-auto space-y-2">
            {reports.length === 0 ? (
              <p className="text-xs text-[#6B645D]">Nenhuma denúncia aberta pelos jogadores.</p>
            ) : (
              reports.slice(0, 25).map((rep) => (
                <div
                  key={rep.id}
                  className="p-2.5 rounded-lg bg-[#FAF8F5] border border-[#EFEAE3] text-xs"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      Alvo: <strong className="text-[#B91C1C]">@{rep.target}</strong>
                    </span>
                    <span className="text-[10px] text-[#78716C]">{rep.server}</span>
                  </div>
                  <p className="text-[11px] text-[#57534E] mt-0.5">
                    Motivo: {rep.reason} · Reportado por {rep.reporter}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Modal Completo de Contratação/Edição de BOT (Foto + Avatar 3D + IA Gemini) */}
      {isOwnerAdmin && botEditorMode && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={botEditorMode === 'create' ? 'Contratar BOT Inteligente' : 'Editar BOT'}
          onClick={() => setBotEditorMode(null)}
        >
          <div
            className="bg-white border border-[#E6E0D8] rounded-2xl max-w-4xl w-full p-6 shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EFEAE3]">
              <div>
                <h3 className="font-display text-2xl font-bold text-[#1C1917] flex items-center gap-2">
                  <Bot className="w-5 h-5 text-orange-600" />
                  {botEditorMode === 'create'
                    ? 'Contratar BOT com IA Gemini para a Staff'
                    : `Editar BOT · ${botDraft.displayName || botDraft.username}`}
                </h3>
                <p className="text-xs text-[#6B645D] mt-0.5">
                  Configure foto do PC, personagem 3D completo, cargo da Staff e instruções da IA. Para os jogadores parece 100% um membro humano real da Staff.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBotEditorMode(null)}
                aria-label="Fechar modal"
                className="p-1.5 text-[#6B645D] hover:text-[#1C1917] rounded-lg hover:bg-[#F5F2EC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBotEditorSubmit} className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Foto de Perfil + Prévia 3D */}
              <div className="lg:col-span-4 space-y-4">
                <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] p-4 flex flex-col items-center">
                  <div className="w-full flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[#44403C]">
                      Foto &amp; Avatar 3D
                    </span>
                    <ProfileAvatar
                      username={botDraft.username || 'staff'}
                      equipped={botDraft.equipped}
                      skinTone={botDraft.skinTone}
                      avatarGender={botDraft.avatarGender}
                      profilePic={botDraft.profilePic}
                      customAvatarUrl={botDraft.customAvatarUrl}
                      avatarDisplayMode={botDraft.avatarDisplayMode}
                      deletedItemIds={deletedItemIds}
                      sizeClass="w-12 h-12"
                      roundedClass="rounded-full"
                    />
                  </div>

                  <div className="w-full my-1">
                    <Avatar3DViewport
                      equipped={botDraft.equipped}
                      skinTone={botDraft.skinTone}
                      avatarGender={botDraft.avatarGender}
                      catalog={activeCatalog}
                      showControls={false}
                      heightClassName="h-[250px]"
                      backgroundHex="#FAF8F5"
                    />
                  </div>

                  <div className="w-full pt-3 border-t border-[#E6E0D8] space-y-2">
                    <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#F2ECE3] border border-[#E6E0D8] rounded-lg cursor-pointer">
                      <Camera className="w-3.5 h-3.5 text-[#C8235D]" />
                      {botDraft.profilePic ? 'Trocar Foto do PC' : 'Enviar Foto de Perfil do PC'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleBotPhotoSelected(e)}
                        className="hidden"
                      />
                    </label>

                    {(botDraft.profilePic || botDraft.customAvatarUrl) && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setBotDraft((prev) => ({ ...prev, avatarDisplayMode: 'medoll' }))
                          }
                          className={`flex-1 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                            botDraft.avatarDisplayMode === 'medoll'
                              ? 'bg-[#1C1917] text-white border-[#1C1917]'
                              : 'bg-white text-[#57534E] border-[#E6E0D8]'
                          }`}
                        >
                          Usar MeDoll
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBotDraft((prev) => ({ ...prev, avatarDisplayMode: 'photo' }))
                          }
                          className={`flex-1 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                            botDraft.avatarDisplayMode === 'photo'
                              ? 'bg-[#1C1917] text-white border-[#1C1917]'
                              : 'bg-white text-[#57534E] border-[#E6E0D8]'
                          }`}
                        >
                          Usar Foto
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBotDraft((prev) => ({
                              ...prev,
                              profilePic: undefined,
                              customAvatarUrl: undefined,
                              avatarDisplayMode: 'medoll',
                            }))
                          }
                          title="Remover foto"
                          className="p-1 text-[#B91C1C] bg-white border border-[#FECACA] rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Perfil, Cargo, IA Gemini & Guarda-roupa */}
              <div className="lg:col-span-8 space-y-4">
                {botEditorError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-lg"
                  >
                    {botEditorError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">
                      Nome de Exibição (Humano)
                    </span>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={40}
                      value={botDraft.displayName}
                      onChange={(e) =>
                        setBotDraft((prev) => ({ ...prev, displayName: e.target.value }))
                      }
                      placeholder="Ex: Clara Mendes"
                      className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">
                      Nome da Conta (@username)
                    </span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={botDraft.username}
                      onChange={(e) =>
                        setBotDraft((prev) => ({
                          ...prev,
                          username: e.target.value.replace(/^@+/, ''),
                        }))
                      }
                      placeholder="clara_staff"
                      className="mt-1 w-full px-3 py-2 text-xs font-mono-num bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">Cargo na Staff</span>
                    <select
                      value={botDraft.staffRoleTier}
                      onChange={(e) => {
                        const nextTier = e.target.value as StaffRoleTier;
                        const isNextCm = nextTier.startsWith('cm_');
                        setBotDraft((prev) => ({
                          ...prev,
                          staffRoleTier: nextTier,
                          staffRoleTitle: STAFF_ROLE_BADGE_META[nextTier].defaultTitle,
                          botRoamRooms: isNextCm ? false : prev.botRoamRooms,
                          botAutoReplyTickets: isNextCm ? true : prev.botAutoReplyTickets,
                          botAiSpecialty:
                            nextTier === 'designer_global'
                              ? 'designer'
                              : nextTier.startsWith('mod_') || nextTier === 'moderation'
                                ? 'moderation'
                                : 'hybrid',
                        }));
                      }}
                      className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                    >
                      {ALL_STAFF_ROLE_TIERS.map((tierOpt) => (
                        <option key={tierOpt} value={tierOpt}>
                          {STAFF_ROLE_BADGE_META[tierOpt].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">Título Exibido</span>
                    <input
                      type="text"
                      maxLength={48}
                      value={botDraft.staffRoleTitle ?? ''}
                      onChange={(e) =>
                        setBotDraft((prev) => ({ ...prev, staffRoleTitle: e.target.value }))
                      }
                      className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">Status</span>
                    <select
                      value={botDraft.presenceStatus}
                      onChange={(e) =>
                        setBotDraft((prev) => ({
                          ...prev,
                          presenceStatus: e.target.value as PresenceStatus,
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg"
                    >
                      <option value="online">Online</option>
                      <option value="ausente">Ausente</option>
                      <option value="offline">Offline</option>
                    </select>
                  </label>
                </div>

                {/* Bloco de Inteligência Artificial Gemini */}
                <div className="p-3.5 rounded-xl bg-[#FFF7ED] border border-orange-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-orange-900 inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-orange-600" />
                      Inteligência Artificial Gemini &amp; Comportamento
                    </span>
                    <div className="flex flex-wrap items-center gap-3">
                      {!botDraft.staffRoleTier.startsWith('cm_') && (
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={botDraft.botRoamRooms}
                            onChange={(e) =>
                              setBotDraft((prev) => ({ ...prev, botRoamRooms: e.target.checked }))
                            }
                            className="accent-[#059669] w-3.5 h-3.5"
                          />
                          Circular nas salas
                        </label>
                      )}
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={botDraft.botActive}
                          onChange={(e) =>
                            setBotDraft((prev) => ({ ...prev, botActive: e.target.checked }))
                          }
                          className="accent-[#C8235D] w-3.5 h-3.5"
                        />
                        IA Ativa
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={
                            botDraft.staffRoleTier.startsWith('cm_')
                              ? botDraft.botAutoReplyTickets !== false
                              : Boolean(botDraft.botAutoReplyTickets)
                          }
                          onChange={(e) =>
                            setBotDraft((prev) => ({
                              ...prev,
                              botAutoReplyTickets: e.target.checked,
                            }))
                          }
                          className="accent-orange-600 w-3.5 h-3.5"
                        />
                        Responder Tickets da Aba de Login
                      </label>
                    </div>
                  </div>

                  {botDraft.staffRoleTier.startsWith('cm_') && (
                    <p className="text-[11px] font-medium text-orange-900 bg-white/80 border border-orange-200 rounded-lg px-3 py-2">
                      Cargo Community Manager: atua exclusivamente respondendo aos tickets enviados na aba de login com clareza humana e nunca entra nas salas.
                    </p>
                  )}

                  <label className="block">
                    <span className="text-xs font-semibold text-[#44403C]">
                      Personalidade e Diretrizes da IA Gemini para este Cargo
                    </span>
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={botDraft.botAiPrompt ?? ''}
                      onChange={(e) =>
                        setBotDraft((prev) => ({ ...prev, botAiPrompt: e.target.value }))
                      }
                      placeholder="Ex: Responda qualquer pergunta com clareza humana, empatia e precisão nos tickets da aba de login."
                      className="mt-1 w-full px-3 py-2 text-xs bg-white border border-orange-200 rounded-lg resize-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  <label className="block sm:col-span-2">
                    <span className="text-xs font-semibold text-[#44403C]">Biografia Pública</span>
                    <textarea
                      rows={2}
                      maxLength={240}
                      value={botDraft.bio}
                      onChange={(e) =>
                        setBotDraft((prev) => ({ ...prev, bio: e.target.value }))
                      }
                      className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg resize-none"
                    />
                  </label>
                  <label className="mt-5 inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] text-xs font-semibold text-[#78350F] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(botDraft.isVip)}
                      onChange={(e) =>
                        setBotDraft((prev) => ({ ...prev, isVip: e.target.checked }))
                      }
                      className="accent-[#D97706] w-3.5 h-3.5"
                    />
                    <Crown className="w-3.5 h-3.5 text-[#D97706]" />
                    Assinante VIP
                  </label>
                </div>

                {/* Personalização Completa do Personagem 3D */}
                <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#1C1917] inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#C8235D]" />
                      Personagem 3D Completo
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['feminino', 'masculino', 'neutro'] as AvatarGender[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => handleBotGenderSwitch(g)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border capitalize cursor-pointer ${
                            botDraft.avatarGender === g
                              ? 'bg-[#1C1917] text-white border-[#1C1917]'
                              : 'bg-white text-[#57534E] border-[#E6E0D8]'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#57534E]">Tom de pele:</span>
                    {SKIN_TONES.map((tone) => (
                      <button
                        key={tone.id}
                        type="button"
                        onClick={() => setBotDraft((prev) => ({ ...prev, skinTone: tone.id }))}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                          botDraft.skinTone === tone.id
                            ? 'border-[#C8235D] bg-white text-[#1C1917]'
                            : 'border-[#E6E0D8] bg-white/60 text-[#57534E]'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-black/15"
                          style={{ backgroundColor: tone.base }}
                        />
                        {tone.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {(
                      [
                        { cat: 'cabelo', label: 'Cabelo' },
                        { cat: 'blusas', label: 'Blusa / Camisa' },
                        { cat: 'casacos', label: 'Casaco / Jaqueta' },
                        { cat: 'calcas', label: 'Calça / Saia' },
                        { cat: 'vestidos', label: 'Vestido (peça única)' },
                        { cat: 'sapatos', label: 'Calçado / Bota' },
                        { cat: 'acessorios', label: 'Acessório / Coroa' },
                      ] as const
                    ).map(({ cat, label }) => {
                      const options = activeCatalog.filter(
                        (item) =>
                          item.category === cat &&
                          isItemCompatibleWithGender(
                            item.gender ?? item.genderStyle,
                            botDraft.avatarGender,
                          ),
                      );
                      return (
                        <label key={cat} className="block">
                          <span className="text-[11px] font-semibold text-[#57534E]">
                            {label}
                          </span>
                          <select
                            value={botDraft.equipped[cat] ?? ''}
                            onChange={(e) => handleBotEquipChange(cat, e.target.value)}
                            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-[#E6E0D8] rounded-lg"
                          >
                            <option value="">Sem peça</option>
                            {options.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBotEditorMode(null)}
                    className="px-4 py-2 text-xs font-medium text-[#57534E] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer"
                  >
                    {botEditorMode === 'create' ? 'Contratar BOT na Staff' : 'Salvar Alterações'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
