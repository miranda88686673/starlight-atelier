/**
 * Starlight Atelier — Protótipo de Jogo Web 2D inspirado no Stardoll.
 *
 * Arquitetura integrada:
 * - Autenticação (LoginModal): Login e Criação de Conta com persistência no localStorage.
 * - MeDollStudio: Boneca base + camadas (z-index) + guarda-roupa compatível por gênero e VIP.
 * - StarplazaShop: Loja virtual + Boutique VIP Exclusiva com compra em Starcoins.
 * - SuiteRoom: Decoração de quarto 2D com arraste livre e armário integrado.
 * - RoomView: Salas multiplayer em tempo real + Bots autônomos da Staff.
 * - ModPanel: Hierarquia Staff, Ferramentas do Administrador, Ateliê de Criação e IA Autônoma.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Coins, LogOut, Megaphone, Sparkles, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { isInfiniteAdminAccount, type LoginXpAwardResult } from './utils/levelSystem';
import { CountryFlag } from './components/CountryFlag';
import { AchievementsModal } from './components/AchievementsModal';
import { LoginModal } from './components/LoginModal';
import { MeDollStudio } from './components/MeDollStudio';
import { MercadoView } from './components/MercadoView';
import { ModPanel, type StaffPanelSubTab } from './components/ModPanel';
import { NewsFeedView } from './components/NewsFeedView';
import { PRESENCE_META, ProfileAccountView } from './components/ProfileAccountView';
import { ProfileAvatar } from './components/ProfileAvatar';
import { PublicProfileFallback, RoomView } from './components/RoomView';
import {
  StaffBotEditorPayload,
  StaffRoleBadge,
  VipBadge,
} from './components/StaffDirectory';
import { StarplazaShop } from './components/StarplazaShop';
import { MyRoomsHub } from './components/MyRoomsHub';
import { SuiteRoom } from './components/SuiteRoom';
import { VipCoinsStoreView } from './components/VipCoinsStoreView';
import { VisitorProfileModal } from './components/VisitorProfileModal';
import { ThreeSceneProvider } from './components/three/ThreeSceneProvider';
import { ThreeCharacterStudio } from './components/ThreeCharacterStudio';
import { useFirebase } from './context/FirebaseContext';
import { useGameRealtime } from './context/GameRealtimeContext';
import { getActiveSyncSocket } from './core/state/socketBridge';
import {
  AvatarDisplayMode,
  AvatarFaceCustomization,
  AvatarGender,
  ClothingCategory,
  ClothingItem,
  DanceAnimationDef,
  DanceAnimationId,
  DEFAULT_FACE_CUSTOMIZATION,
  FurnitureDef,
  GameTab,
  MockUser,
  PlayerProgressState,
  PublicProfileSummary,
  PurchasableRoomItem,
  PurchasableWallpaperItem,
  RoomId,
  ServerRegion,
  SkinToneId,
  StaffRoleTier,
  SuiteLayoutState,
  UserAccount,
} from './types/game';
import {
  appendAiLog,
  evaluateMessageWithSentinelBot,
  loadAiLogs,
  runBotAutonomousLifeTick,
} from './utils/aiBots';
import {
  appendRoomMessage,
  createRealtimeChannel,
  readRoomsSnapshot,
  saveCurrentRoomId,
  setSavedExitedRoomsMode,
} from './utils/realtime';
import { soundEngine } from './utils/sound';
import {
  addCustomClothingToWorld,
  addCustomFurnitureToWorld,
  addCustomRoomTemplateToWorld,
  addCustomWallpaperToWorld,
  canBanInServer,
  canManageCommunityInServer,
  createStaffAccount,
  ensureAccountForCommunityUser,
  getAccountByIdOrUsername,
  getModeratorServer,
  inferServerRegionFromCountry,
  isHiredBotAccountId,
  isItemCompatibleWithGender,
  isPrimaryAdminAccount,
  isVipAccount,
  loadAccounts,
  loadPlayerProgress,
  loadWorldState,
  logoutAccount,
  normalizeUsername,
  removeStaffMember,
  resetAccountAndWorld,
  resolvePublicProfileSummary,
  savePlayerProgress,
  toggleItemInEquippedOutfit,
  toggleUserVipStatus,
  unequipIncompatibleClothes,
  updateAccountIdentity,
  updateAccountStaffAssignment,
  updateStaffProfileByAdmin,
} from './utils/storage';
import { isBackendApiAvailable } from './utils/apiClient';
import { logStaffAction } from './core/security/AuditLogger';
import { hasRolePermission, resolveCoreStaffRole } from './core/security/RoleGuard';
import { resolveLegendarySaleStatus } from './data/catalog';

export default function App() {
  const {
    currentUser,
    setCurrentUser,
    playerState,
    setPlayerState,
    worldState,
    setWorldState,
    setAiLogs,
    fullClothingCatalog,
    fullFurnitureCatalog,
    fullRoomCatalog,
    fullWallpaperCatalog,
    accountIsVip,
    publishNewsPost,
  } = useGameRealtime();
  const { firebaseUser, signOutFirebase } = useFirebase();
  const isInfiniteAdmin = isInfiniteAdminAccount(currentUser);

  const [activeTab, setActiveTab] = useState<GameTab>('salas');
  const [staffSubTab, setStaffSubTab] = useState<StaffPanelSubTab | undefined>(undefined);
  const [isMuted, setIsMuted] = useState(false);
  const [genderNotice, setGenderNotice] = useState<string | null>(null);
  const genderNoticeTimerRef = useRef<number | null>(null);

  const [publicProfileTarget, setPublicProfileTarget] = useState<{
    username: string;
    fallbackAppearance?: PublicProfileFallback;
  } | null>(null);
  const [visitingSuiteProfile, setVisitingSuiteProfile] =
    useState<PublicProfileSummary | null>(null);
  const [showPersonalRoomInHub, setShowPersonalRoomInHub] = useState(false);
  const [sentinelLockoutReason, setSentinelLockoutReason] = useState<string | null>(
    null,
  );
  const [loginXpToast, setLoginXpToast] = useState<LoginXpAwardResult | null>(null);
  const [showAchievementsModal, setShowAchievementsModal] = useState(false);
  const loginXpTimerRef = useRef<number | null>(null);

  const navItems = useMemo<Array<{ id: GameTab; label: string }>>(
    () => [
      { id: 'perfil', label: 'Meu Perfil' },
      { id: 'minhas_salas', label: 'Minhas Salas' },
      { id: 'medoll', label: 'MeDoll' },
      { id: 'mercado', label: 'Mercado' },
      { id: 'starplaza', label: 'Starplaza' },
      { id: 'salas', label: 'Salas' },
      { id: 'noticias', label: 'Notícias' },
      { id: 'vip_loja', label: 'Loja Premium' },
      { id: 'modtools', label: 'Moderação' },
      { id: 'estudio_3d', label: 'Estúdio 3D' },
    ],
    [],
  );

  useEffect(() => {
    if (!currentUser) return;
    const runIfHiredBotsExist = () => {
      const hasHiredBot = loadAccounts().some(
        (a) => a.isBot && isHiredBotAccountId(a.id) && a.botActive !== false,
      );
      if (!hasHiredBot) return;
      const tick = runBotAutonomousLifeTick();
      if (tick.worldUpdated) {
        setWorldState(loadWorldState());
      }
      if (tick.logsUpdated) {
        setAiLogs(loadAiLogs());
      }
    };
    runIfHiredBotsExist();
    const timer = window.setInterval(runIfHiredBotsExist, 25_000);
    return () => window.clearInterval(timer);
  }, [currentUser, setAiLogs, setWorldState]);

  const handleAuthenticated = (
    account: UserAccount,
    loginXpAward?: LoginXpAwardResult,
  ) => {
    setSentinelLockoutReason(null);
    setCurrentUser(account);
    const loadedProgress = loadPlayerProgress(account.id, account.avatarGender);
    setPlayerState(
      loginXpAward
        ? {
            ...loadedProgress,
            level: loginXpAward.level,
            xp: loginXpAward.xp,
          }
        : loadedProgress,
    );
    setWorldState(loadWorldState());
    setActiveTab('salas');

    if (loginXpTimerRef.current) {
      window.clearTimeout(loginXpTimerRef.current);
      loginXpTimerRef.current = null;
    }
    if (loginXpAward && loginXpAward.xpGained > 0) {
      setLoginXpToast(loginXpAward);
      loginXpTimerRef.current = window.setTimeout(() => {
        setLoginXpToast(null);
      }, 7500);
    } else {
      setLoginXpToast(null);
    }
  };

  const handleLogout = () => {
    soundEngine.playEquip();
    logoutAccount();
    if (firebaseUser) {
      void signOutFirebase().catch(() => undefined);
    }
    setSentinelLockoutReason(null);
    setCurrentUser(null);
    setActiveTab('medoll');
  };

  const handleToggleSound = () => {
    const next = !isMuted;
    setIsMuted(next);
    soundEngine.setMuted(next);
  };

  // --- Handlers do Módulo 1: MeDoll ---
  const handleToggleEquip = (item: ClothingItem) => {
    const compatible = isItemCompatibleWithGender(
      item.gender ?? item.genderStyle,
      playerState.avatarGender,
    );
    if (!compatible) {
      setGenderNotice(
        `A peça "${item.name}" foi desenhada para corpo ${item.gender} e não veste no corpo ${playerState.avatarGender}.`,
      );
      return;
    }
    if (item.isVipOnly && !accountIsVip) {
      setGenderNotice(
        `A peça "${item.name}" é exclusiva da Boutique VIP.`,
      );
      return;
    }

    soundEngine.playEquip();
    setPlayerState((prev) => ({
      ...prev,
      equipped: toggleItemInEquippedOutfit(prev.equipped, item, fullClothingCatalog),
    }));
  };

  const handleUnequipCategory = (category: ClothingCategory) => {
    soundEngine.playEquip();
    setPlayerState((prev) => {
      const nextEquipped = { ...prev.equipped };
      delete nextEquipped[category];
      if (category === 'acessorios') {
        delete nextEquipped.acessoriosSlots;
      }
      return { ...prev, equipped: nextEquipped };
    });
  };

  const handleClearOutfit = () => {
    soundEngine.playEquip();
    setPlayerState((prev) => ({ ...prev, equipped: {} }));
  };

  const handleChangeSkinTone = (tone: SkinToneId) => {
    soundEngine.playEquip();
    setPlayerState((prev) => ({ ...prev, skinTone: tone }));
  };

  const handleUpdateFaceCustomization = (nextFc: AvatarFaceCustomization) => {
    soundEngine.playEquip();
    setPlayerState((prev) => ({ ...prev, faceCustomization: nextFc }));
  };

  const handleChangeAvatarGender = (gender: AvatarGender) => {
    soundEngine.playEquip();
    if (genderNoticeTimerRef.current) {
      window.clearTimeout(genderNoticeTimerRef.current);
    }

    let removedList: string[] = [];
    setPlayerState((prev) => {
      const { nextEquipped, removedNames } = unequipIncompatibleClothes(
        prev.equipped,
        gender,
        fullClothingCatalog,
      );
      removedList = removedNames;
      return {
        ...prev,
        avatarGender: gender,
        equipped: nextEquipped,
      };
    });

    if (removedList.length > 0) {
      setGenderNotice(
        `Modelo alterado para ${gender}. Peças incompatíveis desequipadas automaticamente: ${removedList.join(', ')}.`,
      );
      genderNoticeTimerRef.current = window.setTimeout(() => {
        setGenderNotice(null);
      }, 4500);
    } else {
      setGenderNotice(null);
    }
  };

  // --- Handlers do Módulo 2: Starplaza ---
  const handleBuyItem = (item: ClothingItem) => {
    const saleStatus = resolveLegendarySaleStatus(item, worldState, Date.now());
    if (saleStatus.isSoldOut) {
      return;
    }
    if (
      !isItemCompatibleWithGender(
        item.gender ?? item.genderStyle,
        playerState.avatarGender,
      )
    ) {
      return;
    }
    if (item.isVipOnly && !accountIsVip) {
      return;
    }

    setPlayerState((prev) => {
      if (prev.ownedItemIds.includes(item.id) || (!isInfiniteAdmin && prev.starcoins < item.price)) {
        return prev;
      }
      soundEngine.playPurchase();
      return {
        ...prev,
        starcoins: isInfiniteAdmin ? Math.max(99_999_999, prev.starcoins) : prev.starcoins - item.price,
        ownedItemIds: [...prev.ownedItemIds, item.id],
      };
    });
  };

  const handleBuyFurniture = (furn: FurnitureDef) => {
    if (furn.isVipOnly && !accountIsVip) return;
    setPlayerState((prev) => {
      const owned = prev.ownedFurnitureIds ?? [];
      if (owned.includes(furn.id) || (!isInfiniteAdmin && prev.starcoins < furn.price)) {
        return prev;
      }
      soundEngine.playPurchase();
      return {
        ...prev,
        starcoins: isInfiniteAdmin ? Math.max(99_999_999, prev.starcoins) : prev.starcoins - furn.price,
        ownedFurnitureIds: [...owned, furn.id],
      };
    });
  };

  const handleBuyRoomTemplate = (roomTpl: PurchasableRoomItem) => {
    if (roomTpl.isVipOnly && !accountIsVip) return;
    setPlayerState((prev) => {
      const owned = prev.ownedRoomTemplateIds ?? [];
      if (owned.includes(roomTpl.id) || (!isInfiniteAdmin && prev.starcoins < roomTpl.price)) {
        return prev;
      }
      soundEngine.playPurchase();
      return {
        ...prev,
        starcoins: isInfiniteAdmin ? Math.max(99_999_999, prev.starcoins) : prev.starcoins - roomTpl.price,
        ownedRoomTemplateIds: [...owned, roomTpl.id],
      };
    });
  };

  const handleBuyWallpaper = (wp: PurchasableWallpaperItem) => {
    if (wp.isVipOnly && !accountIsVip) return;
    setPlayerState((prev) => {
      const owned = prev.ownedWallpaperIds ?? [];
      if (owned.includes(wp.id) || (!isInfiniteAdmin && prev.starcoins < wp.price)) {
        return prev;
      }
      soundEngine.playPurchase();
      return {
        ...prev,
        starcoins: isInfiniteAdmin ? Math.max(99_999_999, prev.starcoins) : prev.starcoins - wp.price,
        ownedWallpaperIds: [...owned, wp.id],
      };
    });
  };

  const handleBuyAnimation = (anim: DanceAnimationDef) => {
    if (anim.isVipOnly && !accountIsVip) return;
    setPlayerState((prev) => {
      const owned = prev.ownedAnimationIds ?? ['anim_aceno_amigavel'];
      if (owned.includes(anim.id) || (!isInfiniteAdmin && prev.starcoins < anim.price)) {
        return prev;
      }
      soundEngine.playPurchase();
      return {
        ...prev,
        starcoins: isInfiniteAdmin ? Math.max(99_999_999, prev.starcoins) : prev.starcoins - anim.price,
        ownedAnimationIds: [...owned, anim.id],
        activeDanceId: anim.id,
      };
    });
  };

  const handleToggleActiveDance = (danceId: DanceAnimationId) => {
    setPlayerState((prev) => {
      const owned = new Set(prev.ownedAnimationIds ?? ['anim_aceno_amigavel']);
      if (danceId !== 'anim_aceno_amigavel' && !owned.has(danceId)) {
        return prev;
      }
      soundEngine.playEquip();
      return {
        ...prev,
        activeDanceId: prev.activeDanceId === danceId ? undefined : danceId,
      };
    });
  };

  const handleStopActiveDance = () => {
    setPlayerState((prev) => (prev.activeDanceId ? { ...prev, activeDanceId: undefined } : prev));
  };

  // --- Handlers do Módulo 3: Suíte 2D ---
  const handleUpdateSuite = (nextSuite: SuiteLayoutState, explicitSave?: boolean) => {
    if (explicitSave) {
      soundEngine.playPlaceFurniture();
    }
    setPlayerState((prev) => ({
      ...prev,
      suite: nextSuite,
    }));
  };

  // --- Handlers do Módulo 4: Mod Tools, Comunidade & Ateliê ---
  const handleUpdateNotice = (notice: string) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin'])) return;
    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      globalNotice: notice,
    }));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'admin',
      'UPDATE_GLOBAL_NOTICE',
      'world_global_notice',
      `Aviso global atualizado: "${notice.slice(0, 120)}"`,
      currentUser.username,
    );
  };

  const handleUpdateServerNotice = (server: ServerRegion, notice: string) => {
    if (!currentUser || !canManageCommunityInServer(currentUser, server)) return;
    if (!hasRolePermission(currentUser, ['admin', 'cm'])) return;
    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      serverNotices: {
        ...(prev.serverNotices ?? {}),
        [server]: notice,
      },
    }));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'cm',
      'UPDATE_SERVER_NOTICE',
      `server_${server}`,
      `Aviso regional (${server}) atualizado: "${notice.slice(0, 120)}"`,
      currentUser.username,
    );
  };

  const handleToggleBanUser = (userId: string, reason?: string) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin', 'moderator'])) return;
    const isAdminOwner = isPrimaryAdminAccount(currentUser);
    const modServer = getModeratorServer(currentUser);
    if (!isAdminOwner && !modServer) return;

    const target = worldState.users.find((u) => u.id === userId);
    if (!target) return;
    const targetAccount = getAccountByIdOrUsername(target.id, target.username);
    const isTargetOwnerOrStaff =
      Boolean(target.isPrimaryOwner) ||
      Boolean(targetAccount?.isPrimaryOwner) ||
      target.id === 'acc_admin_owner' ||
      target.role === 'admin' ||
      targetAccount?.role === 'admin';

    if (target.isPrimaryOwner || target.id === 'acc_admin_owner') return;
    if (!isAdminOwner && isTargetOwnerOrStaff) return;

    const targetServer: ServerRegion =
      target.serverRegion ??
      targetAccount?.serverRegion ??
      inferServerRegionFromCountry(target.countryCode);
    if (!isAdminOwner && !canBanInServer(currentUser, targetServer)) return;

    const willUnban = target.status === 'banned';
    const finalReason = reason?.trim() || `Violação das regras (${targetServer})`;

    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      users: prev.users.map((user) => {
        if (user.id !== userId) return user;
        if (user.status === 'banned') {
          return { ...user, status: 'active', banReason: undefined };
        }
        return {
          ...user,
          status: 'banned',
          banReason: finalReason,
        };
      }),
    }));

    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'moderator',
      willUnban ? 'UNBAN_USER' : 'BAN_USER',
      target.id,
      willUnban
        ? `Desbaniu @${target.username} no servidor ${targetServer}`
        : `Baniu @${target.username} (${targetServer}) · Motivo: ${finalReason}`,
      currentUser.username,
    );
  };

  const handleToggleUserVip = (userId: string) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin'])) return;
    if (!isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playPurchase();
    const nextWorld = toggleUserVipStatus(userId);
    setWorldState(nextWorld);
    const refreshedAcc = loadAccounts().find(
      (a) => a.id === currentUser?.id,
    );
    if (refreshedAcc) {
      setCurrentUser(refreshedAcc);
    }
    const targetUser = nextWorld.users.find((u) => u.id === userId);
    void logStaffAction(
      currentUser.id,
      'admin',
      'TOGGLE_VIP_STATUS',
      userId,
      `Alterou VIP de @${targetUser?.username ?? userId} para ${targetUser?.isVip ? 'ATIVO' : 'INATIVO'}`,
      currentUser.username,
    );
  };

  const handleCreateCustomClothing = (item: ClothingItem) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin', 'designer'])) return;
    soundEngine.playPurchase();
    setWorldState(addCustomClothingToWorld(item));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'designer',
      'CREATE_CATALOG_CLOTHING',
      item.id,
      `Publicou roupa "${item.name}" (${item.category}, ${item.price} AM${item.isVipOnly ? ', VIP' : ''})`,
      currentUser.username,
    );
  };

  const handleCreateCustomFurniture = (furn: FurnitureDef) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin', 'designer'])) return;
    soundEngine.playPurchase();
    setWorldState(addCustomFurnitureToWorld(furn));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'designer',
      'CREATE_CATALOG_FURNITURE',
      furn.id,
      `Publicou móvel "${furn.name}" (${furn.category}, ${furn.price} AM)`,
      currentUser.username,
    );
  };

  const handleCreateCustomRoomTemplate = (roomTpl: PurchasableRoomItem) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin', 'designer'])) return;
    soundEngine.playPurchase();
    setWorldState(addCustomRoomTemplateToWorld(roomTpl));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'designer',
      'CREATE_ROOM_TEMPLATE',
      roomTpl.id,
      `Publicou modelo de sala "${roomTpl.name}" (${roomTpl.price} AM)`,
      currentUser.username,
    );
  };

  const handleCreateCustomWallpaper = (wp: PurchasableWallpaperItem) => {
    if (!currentUser || !hasRolePermission(currentUser, ['admin', 'designer'])) return;
    soundEngine.playPurchase();
    setWorldState(addCustomWallpaperToWorld(wp));
    void logStaffAction(
      currentUser.id,
      resolveCoreStaffRole(currentUser) ?? 'designer',
      'CREATE_WALLPAPER',
      wp.id,
      `Publicou papel de parede "${wp.name}" (${wp.price} AM)`,
      currentUser.username,
    );
  };

  const handleDeleteCatalogItem = (itemId: string) => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    setPlayerState((prev) => {
      const nextEquipped = { ...prev.equipped };
      (Object.keys(nextEquipped) as ClothingCategory[]).forEach((cat) => {
        if (nextEquipped[cat] === itemId) {
          delete nextEquipped[cat];
        }
      });
      return { ...prev, equipped: nextEquipped };
    });

    setWorldState((prev) => ({
      ...prev,
      deletedItemIds: prev.deletedItemIds.includes(itemId)
        ? prev.deletedItemIds
        : [...prev.deletedItemIds, itemId],
    }));

    void logStaffAction(
      currentUser.id,
      'admin',
      'DELETE_CATALOG_ITEM',
      itemId,
      `Removeu item ${itemId} do catálogo ativo`,
      currentUser.username,
    );
  };

  const handleToggleSoldOutItem = (itemId: string) => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    const currentlySoldOut = (worldState.soldOutItemIds ?? []).includes(itemId);
    setWorldState((prev) => {
      const current = prev.soldOutItemIds ?? [];
      return {
        ...prev,
        soldOutItemIds: currentlySoldOut
          ? current.filter((id) => id !== itemId)
          : [...current, itemId],
      };
    });
    void logStaffAction(
      currentUser.id,
      'admin',
      currentlySoldOut ? 'RESTORE_ITEM_SALE' : 'MARK_ITEM_SOLD_OUT',
      itemId,
      currentlySoldOut
        ? `Reabriu vendas na loja para o item ${itemId}`
        : `Marcou o item ${itemId} como VENDIDO na loja Starplaza`,
      currentUser.username,
    );
  };

  const handleRelaunchLegendary24h = (itemId: string) => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playPurchase();
    const launchTs = Date.now();
    setWorldState((prev) => ({
      ...prev,
      soldOutItemIds: (prev.soldOutItemIds ?? []).filter((id) => id !== itemId),
      legendaryLaunchTimestamps: {
        ...(prev.legendaryLaunchTimestamps ?? {}),
        [itemId]: launchTs,
      },
    }));
    void logStaffAction(
      currentUser.id,
      'admin',
      'RELAUNCH_LEGENDARY_24H',
      itemId,
      `Iniciou/renovou janela de 24h reais na Starplaza para o item lendário ${itemId}`,
      currentUser.username,
    );
  };

  const handleAdminGrantItem = async (
    targetAccountIdOrUsername: string,
    itemId: string,
  ): Promise<{ ok: boolean; message: string }> => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) {
      return {
        ok: false,
        message: 'Apenas o Administrador Geral pode entregar itens diretamente.',
      };
    }
    if (!isBackendApiAvailable()) {
      const targetAcc = getAccountByIdOrUsername(undefined, targetAccountIdOrUsername);
      const targetId = targetAcc?.id || currentUser.id;
      const targetProg = loadPlayerProgress(targetId);
      const nextInv = Array.from(new Set([...targetProg.ownedItemIds, itemId]));
      const nextProg: PlayerProgressState = { ...targetProg, ownedItemIds: nextInv };
      savePlayerProgress(targetId, nextProg);
      if (targetId === currentUser.id) {
        setPlayerState(nextProg);
      }
      soundEngine.playPurchase();
      return {
        ok: true,
        message: `Relíquia/peça entregue com sucesso no guarda-roupa de @${targetAcc?.username ?? targetAccountIdOrUsername}.`,
      };
    }
    try {
      const response = await fetch('/api/admin/grant-item', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-actor-id': currentUser.id,
          'x-actor-email': currentUser.email,
          'x-staff-role': resolveCoreStaffRole(currentUser) ?? 'admin',
        },
        body: JSON.stringify({
          targetAccountIdOrUsername,
          itemId,
          actorUsername: currentUser.displayName || currentUser.username,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        targetAccountId?: string;
        targetUsername?: string;
        updatedProgress?: PlayerProgressState;
      };
      if (!response.ok || !data.ok) {
        soundEngine.playModAction();
        return {
          ok: false,
          message: data.error || 'Não foi possível entregar o item ao jogador.',
        };
      }
      soundEngine.playPurchase();
      if (data.targetAccountId === currentUser.id && data.updatedProgress) {
        setPlayerState(data.updatedProgress);
      }
      return {
        ok: true,
        message: `Relíquia/peça entregue com sucesso no guarda-roupa de @${data.targetUsername ?? targetAccountIdOrUsername}.`,
      };
    } catch {
      return {
        ok: false,
        message: 'Falha de comunicação com o servidor ao entregar o item.',
      };
    }
  };

  const handleRestoreAllItems = () => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      deletedItemIds: [],
    }));
    void logStaffAction(
      currentUser.id,
      'admin',
      'RESTORE_CATALOG_ITEMS',
      'catalog_all',
      'Restaurou todos os itens removidos do catálogo',
      currentUser.username,
    );
  };

  const handleResetAllDemoData = () => {
    if (!currentUser || !isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    const { player, world } = resetAccountAndWorld(currentUser);
    setPlayerState(player);
    setWorldState(world);
    void logStaffAction(
      currentUser.id,
      'admin',
      'RESET_WORLD_DATA',
      'world_state',
      'Restaurou dados base do mundo compartilhado',
      currentUser.username,
    );
  };

  const handleCreateStaffBot = (
    input: StaffBotEditorPayload,
  ): { ok: true } | { ok: false; error: string } => {
    if (!isPrimaryAdminAccount(currentUser)) {
      return { ok: false, error: 'Apenas o Administrador Geral pode criar membros na Staff.' };
    }
    const res = createStaffAccount(input);
    if (!res.ok) {
      soundEngine.playModAction();
      return res;
    }
    soundEngine.playPurchase();
    setWorldState(res.world);
    return { ok: true };
  };

  const handleUpdateStaffProfile = (
    accountId: string,
    input: StaffBotEditorPayload,
  ): { ok: true } | { ok: false; error: string } => {
    if (!isPrimaryAdminAccount(currentUser)) {
      return { ok: false, error: 'Apenas o Administrador Geral pode editar perfis da Staff.' };
    }
    const res = updateStaffProfileByAdmin(accountId, input);
    if (!res.ok) {
      soundEngine.playModAction();
      return res;
    }
    soundEngine.playPurchase();
    setWorldState(res.world);
    if (currentUser && res.account.id === currentUser.id) {
      setCurrentUser(res.account);
      setPlayerState(res.progress);
    }
    return { ok: true };
  };

  const handleRemoveStaffMember = (accountId: string) => {
    if (!isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    const res = removeStaffMember(accountId);
    if (res.removed) {
      setWorldState(res.world);
    }
  };

  const handleAssignAccountStaffRole = (
    accountId: string,
    roleTier: StaffRoleTier | null,
    staffRoleTitle?: string,
  ) => {
    if (!isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    const updated = updateAccountStaffAssignment(accountId, roleTier, staffRoleTitle);
    if (!updated) return;

    if (currentUser && updated.id === currentUser.id) {
      setCurrentUser(updated);
    }

    const cleanUsername = normalizeUsername(updated.username);
    setWorldState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === updated.id ||
        normalizeUsername(u.username) === cleanUsername
          ? {
              ...u,
              id: updated.id,
              username: cleanUsername,
              displayName: updated.displayName,
              role: updated.role,
              staffRoleTier: updated.staffRoleTier,
              serverRegion: updated.serverRegion,
              isVip: isVipAccount(updated),
              isPrimaryOwner: updated.isPrimaryOwner,
            }
          : u,
      ),
    }));
  };

  const handleAssignStaffRole = (user: MockUser, roleTier: StaffRoleTier | null) => {
    if (!isPrimaryAdminAccount(currentUser)) return;
    if (user.isPrimaryOwner || user.id === 'acc_admin_owner') return;
    soundEngine.playModAction();

    if (!roleTier) {
      const demoted = updateAccountStaffAssignment(
        user.id.startsWith('acc_') ? user.id : user.username,
        null,
      );
      if (demoted && currentUser && demoted.id === currentUser.id) {
        setCurrentUser(demoted);
      }

      setWorldState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === user.id ||
          normalizeUsername(u.username) === normalizeUsername(user.username)
            ? { ...u, role: 'player', staffRoleTier: undefined, serverRegion: u.serverRegion }
            : u,
        ),
      }));
      return;
    }

    const linkedAccount = ensureAccountForCommunityUser(user, roleTier);
    if (currentUser && linkedAccount.id === currentUser.id) {
      setCurrentUser(linkedAccount);
    }

    const cleanLinked = normalizeUsername(linkedAccount.username);
    setWorldState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === user.id ||
        normalizeUsername(u.username) === normalizeUsername(user.username)
          ? {
              ...u,
              id: linkedAccount.id,
              username: cleanLinked,
              displayName: linkedAccount.displayName,
              role: 'admin',
              staffRoleTier: roleTier,
              serverRegion: linkedAccount.serverRegion,
              isVip: isVipAccount(linkedAccount),
            }
          : u,
      ),
    }));
  };

  const handleAddBannedWord = (word: string) => {
    if (!isPrimaryAdminAccount(currentUser)) return;
    const cleaned = word.trim().toLowerCase();
    if (!cleaned) return;
    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      bannedWords: prev.bannedWords.includes(cleaned)
        ? prev.bannedWords
        : [...prev.bannedWords, cleaned],
    }));
  };

  const handleRemoveBannedWord = (word: string) => {
    if (!isPrimaryAdminAccount(currentUser)) return;
    soundEngine.playModAction();
    setWorldState((prev) => ({
      ...prev,
      bannedWords: prev.bannedWords.filter((w) => w !== word),
    }));
  };

  const handleStaffBanUsername = (
    username: string,
    reason?: string,
    targetServer: ServerRegion = 'BR',
  ): { ok: boolean; error?: string } => {
    if (!canBanInServer(currentUser, targetServer)) {
      return {
        ok: false,
        error: `Sem permissão de banimento no Servidor ${targetServer}.`,
      };
    }

    const target = normalizeUsername(username);
    const targetUser = worldState.users.find(
      (u) => normalizeUsername(u.username) === target,
    );
    const targetAccount = getAccountByIdOrUsername(targetUser?.id, target);

    if (!targetUser && !targetAccount) {
      return {
        ok: false,
        error: `Usuário "${target}" não encontrado.`,
      };
    }

    const isAdminOwner = isPrimaryAdminAccount(currentUser);
    const targetIsStaffOrOwner =
      Boolean(targetUser?.isPrimaryOwner) ||
      Boolean(targetAccount?.isPrimaryOwner) ||
      targetUser?.id === 'acc_admin_owner' ||
      targetUser?.role === 'admin' ||
      targetAccount?.role === 'admin';

    if (targetUser?.isPrimaryOwner || targetUser?.id === 'acc_admin_owner') {
      return { ok: false, error: 'A conta Fundadora não pode ser banida.' };
    }
    if (!isAdminOwner && targetIsStaffOrOwner) {
      return {
        ok: false,
        error: 'Moderadores regionais não podem banir membros da Staff.',
      };
    }

    soundEngine.playModAction();
    setWorldState((prev) => {
      const existsInWorld = prev.users.some(
        (u) => normalizeUsername(u.username) === target,
      );
      if (!existsInWorld && targetAccount) {
        const createdEntry: MockUser = {
          id: targetAccount.id,
          username: normalizeUsername(targetAccount.username),
          displayName: targetAccount.displayName,
          level: 1,
          starcoins: 1200,
          status: 'banned',
          banReason: reason?.trim() || `Banimento aplicado (${targetServer})`,
          joinedAt: targetAccount.createdAt,
          role: targetAccount.role,
          staffRoleTier: targetAccount.staffRoleTier,
          serverRegion: targetAccount.serverRegion ?? targetServer,
        };
        return { ...prev, users: [createdEntry, ...prev.users] };
      }

      return {
        ...prev,
        users: prev.users.map((u) =>
          normalizeUsername(u.username) === target
            ? {
                ...u,
                status: 'banned',
                banReason: reason?.trim() || `Banimento aplicado (${targetServer})`,
              }
            : u,
        ),
      };
    });

    if (currentUser) {
      void logStaffAction(
        currentUser.id,
        resolveCoreStaffRole(currentUser) ?? 'moderator',
        'CMD_BAN_USER',
        targetAccount?.id ?? target,
        `Baniu @${target} via comando/sala (${targetServer}) · Motivo: ${reason?.trim() || 'Violação'}`,
        currentUser.username,
      );
    }
    return { ok: true };
  };

  const handleSentinelModerationAction = (params: {
    bot: UserAccount;
    action: 'warning' | 'mute' | 'ban';
    targetUsername: string;
    reason: string;
    server: ServerRegion;
    muteUntil?: number;
    roomId: RoomId;
  }) => {
    const targetNorm = normalizeUsername(params.targetUsername);
    const targetAccount = getAccountByIdOrUsername(undefined, targetNorm);

    setWorldState((prev) => {
      const nextWarnings = {
        ...(prev.warningCounts ?? {}),
        [targetNorm]: ((prev.warningCounts ?? {})[targetNorm] ?? 0) + 1,
      };
      const nextMuted = { ...(prev.mutedUsers ?? {}) };
      let nextUsers = prev.users;

      if (params.action === 'mute') {
        nextMuted[targetNorm] = {
          until: params.muteUntil ?? Date.now() + 5 * 60_000,
          reason: params.reason,
          by: params.bot.displayName,
          server: params.server,
        };
      }

      if (params.action === 'ban') {
        const exists = prev.users.some((u) => normalizeUsername(u.username) === targetNorm);
        if (!exists && targetAccount) {
          const createdEntry: MockUser = {
            id: targetAccount.id,
            username: normalizeUsername(targetAccount.username),
            displayName: targetAccount.displayName,
            level: 1,
            starcoins: 1200,
            status: 'banned',
            banReason: params.reason,
            joinedAt: targetAccount.createdAt,
            role: targetAccount.role,
            staffRoleTier: targetAccount.staffRoleTier,
            serverRegion: targetAccount.serverRegion ?? params.server,
          };
          nextUsers = [createdEntry, ...prev.users];
        } else {
          nextUsers = prev.users.map((u) =>
            normalizeUsername(u.username) === targetNorm
              ? { ...u, status: 'banned', banReason: params.reason }
              : u,
          );
        }
      }

      return {
        ...prev,
        warningCounts: nextWarnings,
        mutedUsers: nextMuted,
        users: nextUsers,
      };
    });

    const logStatus =
      params.action === 'ban'
        ? 'banned'
        : params.action === 'mute'
          ? 'muted'
          : 'warning';
    const actionLabel =
      params.action === 'ban'
        ? `Mensagem bloqueada, conta ${targetNorm} banida no Servidor ${params.server}.`
        : params.action === 'mute'
          ? `Mensagem bloqueada e jogador ${targetNorm} silenciado por 5 minutos.`
          : `Mensagem bloqueada e advertência oficial aplicada a ${targetNorm}.`;

    const updatedLogs = appendAiLog({
      botId: params.bot.id,
      botName: params.bot.displayName,
      botUsername: params.bot.username,
      serverRegion: params.server,
      category: 'moderation',
      issueDetected: `Infração detectada no chat do Servidor ${params.server} por ${targetNorm}.`,
      actionTaken: `${actionLabel} (${params.reason})`,
      status: logStatus,
    });
    setAiLogs(updatedLogs);

    if (
      params.action === 'ban' &&
      currentUser &&
      normalizeUsername(currentUser.username) === targetNorm
    ) {
      setSentinelLockoutReason(params.reason);
    }
  };

  const handleSimulateSentinelChatTest = (input: {
    targetUserId: string;
    server: ServerRegion;
    sampleText: string;
  }): { ok: boolean; message: string } => {
    const targetUser = worldState.users.find((u) => u.id === input.targetUserId);
    if (!targetUser) {
      return { ok: false, message: 'Jogador alvo não encontrado.' };
    }

    const serverMainRoomId: RoomId =
      input.server === 'ES'
        ? 'salon_es'
        : input.server === 'EN'
          ? 'lounge_en'
          : 'lounge_party';

    const roomSnapshot = readRoomsSnapshot();
    const recentMsgs = roomSnapshot.messagesByRoom[serverMainRoomId] ?? [];
    const targetNorm = normalizeUsername(targetUser.username);
    const priorWarnings = (worldState.warningCounts ?? {})[targetNorm] ?? 0;

    const evalRes = evaluateMessageWithSentinelBot({
      text: input.sampleText,
      roomServer: input.server,
      senderUsername: targetNorm,
      bannedWords: worldState.bannedWords,
      recentRoomMessages: recentMsgs,
      priorWarnings,
    });

    if (
      !evalRes.triggered ||
      evalRes.action === 'none' ||
      !evalRes.bot ||
      !evalRes.publicChatNotice
    ) {
      return {
        ok: false,
        message: `Nenhuma infração detectada pelo Bot Sentinela (${input.server}) nesta mensagem, ou não há Bot Sentinela ativo para este servidor.`,
      };
    }

    soundEngine.playModAction();
    const ch = createRealtimeChannel();
    appendRoomMessage(
      serverMainRoomId,
      {
        id: `msg_bot_sim_${Date.now()}`,
        roomId: serverMainRoomId,
        senderUsername: evalRes.bot.displayName,
        senderRole: 'system',
        text: evalRes.publicChatNotice,
        createdAt: Date.now(),
      },
      null,
      ch,
    );
    ch?.close();

    handleSentinelModerationAction({
      bot: evalRes.bot,
      action: evalRes.action,
      targetUsername: targetNorm,
      reason: evalRes.reason ?? 'Infração detectada na simulação de chat',
      server: input.server,
      muteUntil: evalRes.muteUntil,
      roomId: serverMainRoomId,
    });

    return {
      ok: true,
      message: `${evalRes.publicChatNotice} Ação registrada no Log da IA.`,
    };
  };

  const handleReportFiled = () => {
    setWorldState(loadWorldState());
    setAiLogs(loadAiLogs());
  };

  const handleUploadProfilePhoto = (targetUid: string, dataUrl: string) => {
    if (!currentUser) return;
    const isOwner = currentUser.id === targetUid;
    const isAdminGeneral =
      currentUser.isPrimaryOwner ||
      currentUser.email === 'miranda88686673@gmail.com' ||
      (currentUser.role === 'admin' && currentUser.staffRoleTier === 'admin');
    if (!isOwner && !isAdminGeneral) {
      alert('Permissão negada para alterar a foto de perfil de outro usuário.');
      return;
    }
    soundEngine.playPurchase();
    const socket = getActiveSyncSocket();
    socket?.emit('user:update_profile_pic', {
      actorId: currentUser.id,
      targetUid,
      profilePic: dataUrl,
    });
    if (currentUser.id === targetUid) {
      setPlayerState((prev) => ({
        ...prev,
        profilePic: dataUrl,
        customAvatarUrl: dataUrl,
        avatarDisplayMode: 'photo',
      }));
    }
  };

  const handleRemoveProfilePhoto = (targetUid: string) => {
    if (!currentUser) return;
    const isOwner = currentUser.id === targetUid;
    const isAdminGeneral =
      currentUser.isPrimaryOwner ||
      currentUser.email === 'miranda88686673@gmail.com' ||
      (currentUser.role === 'admin' && currentUser.staffRoleTier === 'admin');
    if (!isOwner && !isAdminGeneral) {
      alert('Permissão negada para alterar a foto de perfil de outro usuário.');
      return;
    }
    soundEngine.playEquip();
    const socket = getActiveSyncSocket();
    socket?.emit('user:update_profile_pic', {
      actorId: currentUser.id,
      targetUid,
      profilePic: '',
    });
    if (currentUser.id === targetUid) {
      setPlayerState((prev) => ({
        ...prev,
        profilePic: undefined,
        customAvatarUrl: undefined,
        avatarDisplayMode: 'medoll',
      }));
    }
  };

  const handleChangeAvatarDisplayMode = (mode: AvatarDisplayMode) => {
    soundEngine.playEquip();
    setPlayerState((prev) => ({
      ...prev,
      avatarDisplayMode: mode,
    }));
  };

  const handleUpdateIdentity = (input: {
    username: string;
    displayName: string;
  }): { ok: true } | { ok: false; error: string } => {
    if (!currentUser) {
      return { ok: false, error: 'Nenhuma conta autenticada encontrada.' };
    }
    const result = updateAccountIdentity(currentUser.id, input);
    if (!result.ok) {
      soundEngine.playModAction();
      return result;
    }
    soundEngine.playPurchase();
    setCurrentUser(result.account);
    setPlayerState(result.progress);
    setWorldState(result.world);
    return { ok: true };
  };

  const handleUpdateProfileFields = (
    patch: Partial<
      Pick<
        PlayerProgressState,
        | 'bio'
        | 'presenceStatus'
        | 'countryCode'
        | 'timezone'
        | 'simulatedIp'
        | 'friendUsernames'
        | 'profileBanner'
        | 'profileAvatarBgUrl'
        | 'hasBeenOfficialSupport'
        | 'hasBeenOfficialStaff'
      >
    >,
  ) => {
    setPlayerState((prev) => ({
      ...prev,
      ...patch,
    }));

    if (!currentUser) return;

    if (patch.simulatedIp !== undefined || patch.countryCode !== undefined) {
      setWorldState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === currentUser.id ||
          normalizeUsername(u.username) === normalizeUsername(currentUser.username)
            ? {
                ...u,
                simulatedIp: patch.simulatedIp ?? u.simulatedIp,
                countryCode: patch.countryCode ?? u.countryCode,
              }
            : u,
        ),
      }));
    }
  };

  const handleAwardEventTrophy = (input: {
    targetUsername: string;
    title: string;
    eventName: string;
    description: string;
    visualVariant: 'diamond_cup' | 'crimson_stars' | 'emerald_crystal' | 'gold_crown' | 'neon_star';
  }): { ok: true } | { ok: false; error: string } => {
    if (!currentUser) {
      return { ok: false, error: 'Sessão inválida.' };
    }
    const isStaff = Boolean(
      currentUser.role === 'admin' ||
        currentUser.staffRoleTier ||
        currentUser.isPrimaryOwner,
    );
    if (!isStaff) {
      return { ok: false, error: 'Apenas membros da Staff Oficial podem conceder troféus de eventos.' };
    }
    const targetNorm = normalizeUsername(input.targetUsername);
    if (!targetNorm) {
      return { ok: false, error: 'Informe o nome de usuário do jogador vencedor.' };
    }
    soundEngine.playPurchase();
    const newAward = {
      id: `ev_trophy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: input.title,
      eventName: input.eventName,
      description: input.description,
      visualVariant: input.visualVariant,
      awardedBy: currentUser.username,
      awardedAt: Date.now(),
    };
    setWorldState((prev) => {
      const existingMap = prev.awardedEventTrophies ?? {};
      const currentList = existingMap[targetNorm] ?? [];
      return {
        ...prev,
        awardedEventTrophies: {
          ...existingMap,
          [targetNorm]: [newAward, ...currentList],
        },
      };
    });
    return { ok: true };
  };

  const handleOpenPublicProfile = (
    targetUsername: string,
    fallbackAppearance?: PublicProfileFallback,
  ) => {
    const cleaned = normalizeUsername(targetUsername);
    if (!cleaned) return;
    soundEngine.playEquip();
    setPublicProfileTarget({ username: cleaned, fallbackAppearance });
  };

  const handleToggleFriend = (targetUsername: string) => {
    const normalized = normalizeUsername(targetUsername);
    soundEngine.playPurchase();
    setPlayerState((prev) => {
      const currentFriends = prev.friendUsernames ?? [];
      const exists = currentFriends.includes(normalized);
      return {
        ...prev,
        friendUsernames: exists
          ? currentFriends.filter((f) => f !== normalized)
          : [...currentFriends, normalized],
      };
    });
  };

  const handleVisitSuiteFromProfile = (profile: PublicProfileSummary) => {
    soundEngine.playEquip();
    if (
      currentUser &&
      normalizeUsername(profile.username) === normalizeUsername(currentUser.username)
    ) {
      setVisitingSuiteProfile(null);
      setShowPersonalRoomInHub(true);
      setActiveTab('minhas_salas');
      return;
    }
    setVisitingSuiteProfile(profile);
    setShowPersonalRoomInHub(false);
    setActiveTab('minhas_salas');
  };

  const handleGoToRoomFromProfile = (roomId: RoomId) => {
    if (!currentUser) return;
    soundEngine.playEquip();
    saveCurrentRoomId(currentUser.id, roomId);
    setSavedExitedRoomsMode(currentUser.id, false);
    setVisitingSuiteProfile(null);
    setActiveTab('salas');
  };

  if (!currentUser) {
    return <LoginModal onAuthenticated={handleAuthenticated} />;
  }

  const resolvedVisitorProfile = publicProfileTarget
    ? resolvePublicProfileSummary({
        targetUsername: publicProfileTarget.username,
        currentUser,
        currentPlayerState: playerState,
        worldState,
        fallbackAppearance: publicProfileTarget.fallbackAppearance,
      })
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#1C1917]">
      {/* Cabeçalho Principal: 3 zonas (Marca | Navegação | Usuário + Insígnia + Sair) */}
      <header className="sticky top-0 z-40 bg-[#FAF8F5]/95 backdrop-blur-sm border-b border-[#E6E0D8]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setVisitingSuiteProfile(null);
              setActiveTab('medoll');
            }}
            className="font-display text-2xl font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            Nocturne Vale Club
          </a>

          <nav
            aria-label="Módulos do jogo"
            className="flex items-center gap-4 sm:gap-5 overflow-x-auto"
          >
            {navItems.map((nav) => {
              const isActive = activeTab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => {
                    if (nav.id === 'minhas_salas') {
                      setVisitingSuiteProfile(null);
                      setShowPersonalRoomInHub(false);
                    }
                    setActiveTab(nav.id);
                  }}
                  className={`py-1.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'border-[#C8235D] text-[#1C1917]'
                      : 'border-transparent text-[#6B645D] hover:text-[#1C1917]'
                  }`}
                >
                  {nav.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('perfil')}
              title="Abrir Meu Perfil / Conta"
              className="flex items-center gap-2 text-xs text-[#44403C] hover:text-[#1C1917] whitespace-nowrap cursor-pointer"
            >
              <div className="relative">
                <ProfileAvatar
                  username={currentUser.username}
                  equipped={playerState.equipped}
                  skinTone={playerState.skinTone}
                  avatarGender={playerState.avatarGender}
                  faceCustomization={playerState.faceCustomization}
                  customAvatarUrl={playerState.customAvatarUrl}
                  avatarDisplayMode={playerState.avatarDisplayMode}
                  deletedItemIds={worldState.deletedItemIds}
                  sizeClass="w-8 h-8"
                  roundedClass="rounded-lg"
                />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white ${PRESENCE_META[playerState.presenceStatus].dotClass}`}
                  title={`Presença: ${PRESENCE_META[playerState.presenceStatus].label}`}
                />
              </div>
              <span className="hidden md:inline font-semibold text-[#1C1917]">
                {currentUser.displayName || currentUser.username}
              </span>
              <CountryFlag
                countryCode={playerState.countryCode}
                size="sm"
                className="hidden sm:inline-flex"
              />
              {currentUser.staffRoleTier && (
                <StaffRoleBadge tier={currentUser.staffRoleTier} compact />
              )}
              {accountIsVip && <VipBadge compact />}
            </button>

            <button
              type="button"
              onClick={() => setShowAchievementsModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0 cursor-pointer"
              title="Abrir Conquistas e Marcos"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="hidden sm:inline">Conquistas</span>
            </button>

            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
                isInfiniteAdmin
                  ? 'bg-gradient-to-r from-[#FFFBEB] to-[#FAF5FF] border-amber-400/70 text-[#78350F]'
                  : 'bg-[#FAF8F5] border-[#E6E0D8] text-[#1C1917]'
              }`}
              title={
                isInfiniteAdmin
                  ? 'Moeda Premium Infinita (Conta Administradora)'
                  : 'Saldo disponível na conta'
              }
            >
              <Coins className="w-3.5 h-3.5 text-[#C6922B] shrink-0" />
              <span className="font-mono-num">
                {isInfiniteAdmin
                  ? '∞ AM (Infinito)'
                  : `${playerState.starcoins.toLocaleString('pt-BR')} AM`}
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] border border-[#DFD8CE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </header>

      {/* Barra de HUD da Sala */}
      <div className="border-b border-[#EFEAE3] bg-white">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {worldState.globalNotice ? (
              <>
                <Megaphone className="w-4 h-4 text-[#C8235D] shrink-0" />
                <p className="text-xs text-[#44403C] truncate">
                  <strong className="font-semibold text-[#1C1917]">Aviso da Sala:</strong>{' '}
                  {worldState.globalNotice}
                </p>
              </>
            ) : (
              <p className="text-xs text-[#78716C]">
                Sala aberta · Nenhum aviso global publicado no momento
              </p>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={isMuted ? 'Ativar efeitos sonoros' : 'Silenciar efeitos sonoros'}
              title={isMuted ? 'Ativar som' : 'Silenciar som'}
              className="inline-flex items-center gap-1 text-xs text-[#57534E] hover:text-[#1C1917] transition-colors cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
              <span className="hidden md:inline">{isMuted ? 'Sem som' : 'Som ativo'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Conteúdo Principal do Módulo Ativo */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6">
        {loginXpToast && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#F3D0DC] bg-[#FDF2F5] text-xs text-[#1C1917]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Sparkles className="w-4 h-4 text-[#C8235D] shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold text-[#1C1917]">
                  {loginXpToast.leveledUp
                    ? `Parabéns! Você subiu para o Nível ${loginXpToast.level}! (+${loginXpToast.xpGained} XP pelo login)`
                    : `Entrada na conta confirmada: +${loginXpToast.xpGained} XP adicionados à barra de nível.`}
                </p>
                <p className="font-mono-num text-[11px] text-[#6B645D] mt-0.5">
                  Nível {loginXpToast.level} / 1000
                  {loginXpToast.xpRequired > 0
                    ? ` · ${loginXpToast.xp} / ${loginXpToast.xpRequired} XP para o próximo nível`
                    : ' · Nível máximo atingido'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('perfil');
                  setLoginXpToast(null);
                }}
                className="px-3 py-1.5 font-semibold text-[#C8235D] hover:bg-white rounded-lg transition-colors cursor-pointer"
              >
                Ver Barra de Nível
              </button>
              <button
                type="button"
                onClick={() => setLoginXpToast(null)}
                aria-label="Fechar aviso de XP"
                className="p-1 text-[#6B645D] hover:text-[#1C1917] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {activeTab === 'perfil' && (
          <ProfileAccountView
            account={currentUser}
            playerState={playerState}
            deletedItemIds={worldState.deletedItemIds}
            catalog={fullClothingCatalog}
            worldState={worldState}
            onAwardEventTrophy={handleAwardEventTrophy}
            onUpdateIdentity={handleUpdateIdentity}
            onUpdateProfileFields={handleUpdateProfileFields}
            onUploadProfilePhoto={handleUploadProfilePhoto}
            onRemoveProfilePhoto={handleRemoveProfilePhoto}
            onChangeAvatarDisplayMode={handleChangeAvatarDisplayMode}
            onGoToMeDoll={() => setActiveTab('medoll')}
            onGoToSuite={() => {
              setVisitingSuiteProfile(null);
              setShowPersonalRoomInHub(false);
              setActiveTab('minhas_salas');
            }}
            onGoToRoom={handleGoToRoomFromProfile}
            onGoToRoomsLobby={() => setActiveTab('salas')}
          />
        )}

        {activeTab === 'medoll' && (
          <ThreeSceneProvider>
            <MeDollStudio
              catalog={fullClothingCatalog}
              ownedItemIds={playerState.ownedItemIds}
              equipped={playerState.equipped}
              skinTone={playerState.skinTone}
              avatarGender={playerState.avatarGender}
              faceCustomization={playerState.faceCustomization ?? DEFAULT_FACE_CUSTOMIZATION}
              deletedItemIds={worldState.deletedItemIds}
              isAccountVip={accountIsVip}
              genderNotice={genderNotice}
              onToggleEquip={handleToggleEquip}
              onUnequipCategory={handleUnequipCategory}
              onClearOutfit={handleClearOutfit}
              onChangeSkinTone={handleChangeSkinTone}
              onChangeAvatarGender={handleChangeAvatarGender}
              onChangeFaceCustomization={handleUpdateFaceCustomization}
              onGoToShop={() => setActiveTab('starplaza')}
              onGoToProfile={() => setActiveTab('perfil')}
              ownedAnimationIds={playerState.ownedAnimationIds ?? ['anim_aceno_amigavel']}
            />
          </ThreeSceneProvider>
        )}

        {activeTab === 'mercado' && (
          <MercadoView
            currentUser={currentUser}
            playerState={playerState}
            catalog={fullClothingCatalog}
            deletedItemIds={worldState.deletedItemIds}
            onUpdatePlayerState={setPlayerState}
            onOpenPublicProfile={(uname) => handleOpenPublicProfile(uname)}
            onEquipItem={(item) => {
              handleToggleEquip(item);
              setActiveTab('medoll');
            }}
          />
        )}

        {activeTab === 'starplaza' && (
          <StarplazaShop
            catalog={fullClothingCatalog}
            furnitureCatalog={fullFurnitureCatalog}
            roomCatalog={fullRoomCatalog}
            wallpaperCatalog={fullWallpaperCatalog}
            ownedItemIds={playerState.ownedItemIds}
            ownedFurnitureIds={playerState.ownedFurnitureIds ?? []}
            ownedRoomTemplateIds={playerState.ownedRoomTemplateIds ?? []}
            ownedWallpaperIds={playerState.ownedWallpaperIds ?? []}
            ownedAnimationIds={playerState.ownedAnimationIds ?? ['anim_aceno_amigavel']}
            activeDanceId={playerState.activeDanceId}
            equipped={playerState.equipped}
            deletedItemIds={worldState.deletedItemIds}
            soldOutItemIds={worldState.soldOutItemIds ?? []}
            legendaryLaunchTimestamps={worldState.legendaryLaunchTimestamps}
            starcoins={playerState.starcoins}
            isInfiniteAdmin={isInfiniteAdmin}
            isAccountVip={accountIsVip}
            bodyGender={playerState.avatarGender}
            onBuyItem={handleBuyItem}
            onBuyFurniture={handleBuyFurniture}
            onBuyRoomTemplate={handleBuyRoomTemplate}
            onBuyWallpaper={handleBuyWallpaper}
            onBuyAnimation={handleBuyAnimation}
            onToggleActiveDance={handleToggleActiveDance}
            onEquipFromShop={handleToggleEquip}
            onGoToVipStore={() => setActiveTab('vip_loja')}
            onGoToSuite={() => {
              setVisitingSuiteProfile(null);
              setShowPersonalRoomInHub(true);
              setActiveTab('minhas_salas');
            }}
            onGoToRooms={() => setActiveTab('salas')}
          />
        )}

        {activeTab === 'minhas_salas' &&
          (visitingSuiteProfile || showPersonalRoomInHub ? (
            <ThreeSceneProvider>
              <SuiteRoom
                username={currentUser.username}
                suite={playerState.suite}
                catalog={fullClothingCatalog}
                furnitureCatalog={fullFurnitureCatalog}
                wallpaperCatalog={fullWallpaperCatalog}
                ownedItemIds={playerState.ownedItemIds}
                ownedFurnitureIds={playerState.ownedFurnitureIds ?? []}
                ownedWallpaperIds={playerState.ownedWallpaperIds ?? []}
                equipped={playerState.equipped}
                skinTone={playerState.skinTone}
                avatarGender={playerState.avatarGender}
                faceCustomization={playerState.faceCustomization}
                deletedItemIds={worldState.deletedItemIds}
                isAccountVip={accountIsVip}
                visitingProfile={visitingSuiteProfile}
                activeDanceId={playerState.activeDanceId}
                onExitVisit={() => {
                  setVisitingSuiteProfile(null);
                  setShowPersonalRoomInHub(false);
                }}
                onBackToHub={() => {
                  setVisitingSuiteProfile(null);
                  setShowPersonalRoomInHub(false);
                }}
                onOpenHostProfile={(profile) =>
                  handleOpenPublicProfile(profile.username, {
                    equipped: profile.equipped,
                    skinTone: profile.skinTone,
                    avatarGender: profile.avatarGender,
                    customAvatarUrl: profile.customAvatarUrl,
                    avatarDisplayMode: profile.avatarDisplayMode,
                    role: profile.role,
                  })
                }
                onUpdateSuite={handleUpdateSuite}
                onToggleEquip={handleToggleEquip}
                onChangeSkinTone={handleChangeSkinTone}
                onClearOutfit={handleClearOutfit}
                onGoToShop={() => setActiveTab('starplaza')}
              />
            </ThreeSceneProvider>
          ) : (
            <MyRoomsHub
              currentUser={currentUser}
              playerState={playerState}
              roomCatalog={fullRoomCatalog}
              wallpaperCatalog={fullWallpaperCatalog}
              isAccountVip={accountIsVip}
              onOpenPersonalRoom={() => setShowPersonalRoomInHub(true)}
              onEnterRoom={handleGoToRoomFromProfile}
              onGoToShop={() => setActiveTab('starplaza')}
              onGoToRoomsLobby={() => setActiveTab('salas')}
            />
          ))}

        {activeTab === 'salas' && (
          <RoomView
            currentUser={currentUser}
            playerState={playerState}
            deletedItemIds={worldState.deletedItemIds}
            bannedWords={worldState.bannedWords}
            users={worldState.users}
            serverNotices={worldState.serverNotices}
            mutedUsers={worldState.mutedUsers}
            warningCounts={worldState.warningCounts}
            roomCatalog={fullRoomCatalog}
            wallpaperCatalog={fullWallpaperCatalog}
            ownedRoomTemplateIds={playerState.ownedRoomTemplateIds ?? []}
            ownedWallpaperIds={playerState.ownedWallpaperIds ?? []}
            clothingCatalog={fullClothingCatalog}
            furnitureCatalog={fullFurnitureCatalog}
            onToggleEquip={handleToggleEquip}
            onToggleActiveDance={handleToggleActiveDance}
            onStopActiveDance={handleStopActiveDance}
            onGoToShop={() => setActiveTab('starplaza')}
            onStaffNotice={handleUpdateNotice}
            onUpdateServerNotice={handleUpdateServerNotice}
            onStaffBanUsername={handleStaffBanUsername}
            onSentinelModerationAction={handleSentinelModerationAction}
            onReportFiled={handleReportFiled}
            onOpenStaffDesk={(deskTab) => {
              setStaffSubTab(deskTab);
              setActiveTab('modtools');
            }}
            onOpenPublicProfile={handleOpenPublicProfile}
          />
        )}

        {activeTab === 'noticias' && (
          <NewsFeedView
            posts={worldState.newsPosts ?? []}
            currentUser={currentUser}
            onPublishPost={publishNewsPost}
            onOpenPublicProfile={(uname) => handleOpenPublicProfile(uname)}
            onGoToShop={() => setActiveTab('starplaza')}
            onGoToVipStore={() => setActiveTab('vip_loja')}
          />
        )}

        {activeTab === 'vip_loja' && (
          <VipCoinsStoreView
            currentUser={currentUser}
            starcoins={playerState.starcoins}
            isAccountVip={accountIsVip}
            legendaryCatalog={fullClothingCatalog}
            onGoToStarplaza={() => setActiveTab('starplaza')}
          />
        )}

        {activeTab === 'estudio_3d' && (
          <ThreeCharacterStudio />
        )}

        {activeTab === 'modtools' && (
          <ModPanel
            currentUser={currentUser}
            initialSubTab={staffSubTab}
            liveUserProfile={{
              accountId: currentUser.id,
              username: currentUser.username,
              displayName: currentUser.displayName,
              playerState,
            }}
            globalNotice={worldState.globalNotice}
            users={worldState.users}
            deletedItemIds={worldState.deletedItemIds}
            soldOutItemIds={worldState.soldOutItemIds ?? []}
            legendaryLaunchTimestamps={worldState.legendaryLaunchTimestamps}
            bannedWords={worldState.bannedWords}
            reports={worldState.reports}
            customClothingCatalog={worldState.customClothingCatalog}
            customFurnitureCatalog={worldState.customFurnitureCatalog}
            onUpdateNotice={handleUpdateNotice}
            onToggleBanUser={handleToggleBanUser}
            onToggleUserVip={handleToggleUserVip}
            onAssignStaffRole={handleAssignStaffRole}
            onAssignAccountStaffRole={handleAssignAccountStaffRole}
            onCreateCustomClothing={handleCreateCustomClothing}
            onCreateCustomFurniture={handleCreateCustomFurniture}
            onCreateCustomRoomTemplate={handleCreateCustomRoomTemplate}
            onCreateCustomWallpaper={handleCreateCustomWallpaper}
            onCreateStaffBot={handleCreateStaffBot}
            onUpdateStaffProfile={handleUpdateStaffProfile}
            onRemoveStaffMember={handleRemoveStaffMember}
            onDeleteCatalogItem={handleDeleteCatalogItem}
            onToggleSoldOutItem={handleToggleSoldOutItem}
            onRelaunchLegendary24h={handleRelaunchLegendary24h}
            onAdminGrantItem={handleAdminGrantItem}
            onRestoreAllItems={handleRestoreAllItems}
            onResetAllDemoData={handleResetAllDemoData}
            onAddBannedWord={handleAddBannedWord}
            onRemoveBannedWord={handleRemoveBannedWord}
            onGoToMyProfile={() => setActiveTab('perfil')}
            onOpenPublicProfile={handleOpenPublicProfile}
            onUploadProfilePhoto={handleUploadProfilePhoto}
            onRemoveProfilePhoto={handleRemoveProfilePhoto}
            onSimulateSentinelChatTest={handleSimulateSentinelChatTest}
          />
        )}
      </main>

      {/* Bloqueio imediato caso a conta seja banida ao vivo pela moderação automática */}
      {sentinelLockoutReason && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Conta suspensa pela moderação automática"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-[#FECACA] rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="font-display text-2xl font-bold text-[#B91C1C]">
              Conta Suspensa pela Moderação Automática
            </h3>
            <p className="text-xs text-[#44403C] leading-relaxed">
              A moderação automática do chat interceptou sua mensagem, bloqueou o envio e aplicou suspensão na sua conta ({currentUser.username}).
            </p>
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
              <strong>Motivo registrado:</strong> {sentinelLockoutReason}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg transition-colors cursor-pointer"
              >
                Voltar para a Tela de Login
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Global de Perfil Público Visitante */}
      {resolvedVisitorProfile && (
        <VisitorProfileModal
          profile={resolvedVisitorProfile}
          currentUser={currentUser}
          deletedItemIds={worldState.deletedItemIds}
          isFriend={(playerState.friendUsernames ?? []).includes(
            normalizeUsername(resolvedVisitorProfile.username),
          )}
          onToggleFriend={handleToggleFriend}
          onVisitSuite={handleVisitSuiteFromProfile}
          onGoToRoom={handleGoToRoomFromProfile}
          onClose={() => setPublicProfileTarget(null)}
        />
      )}

      {/* Modal de Conquistas */}
      {showAchievementsModal && (
        <AchievementsModal
          player={playerState}
          onUpdatePlayer={setPlayerState}
          onClose={() => setShowAchievementsModal(false)}
        />
      )}
    </div>
  );
}
