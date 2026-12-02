import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Briefcase,
  Check,
  Coins,
  Crown,
  Disc3,
  DoorOpen,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Music,
  Move,
  Palette,
  Play,
  Plus,
  RotateCw,
  ShieldCheck,
  Shirt,
  Sparkles,
  Square,
  Trash2,
  UserCog,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  FURNITURE_CATALOG,
  GLOBAL_ROOMS,
  LOUNGE_PARTY_HALLOWEEN_PROPS,
  LOUNGE_PARTY_NATAL_PROPS,
  LOUNGE_PARTY_PROPS,
} from '../data/catalog';
import { DANCE_ANIMATIONS_CATALOG, getDanceAnimationById } from '../data/animationsCatalog';
import {
  isMusicFurnitureDef,
  isMusicRoomProp,
  AvatarDisplayMode,
  AvatarGender,
  AvatarMoveMode,
  ClothingCategory,
  ClothingItem,
  DanceAnimationId,
  EquippedOutfit,
  FurnitureDef,
  MockUser,
  PlayerProgressState,
  PurchasableRoomItem,
  PurchasableWallpaperItem,
  RoomAvatarPresence,
  RoomBackdropTheme,
  RoomChatMessage,
  RoomDef,
  RoomDjQueuedTrack,
  RoomDjTrack,
  RoomId,
  RoomInteractiveProp,
  ServerRegion,
  SkinToneId,
  UserAccount,
  UserRole,
} from '../types/game';
import {
  appendRoomMessage,
  checkChatModeration,
  clearRoomDjTrack,
  clearRoomMessages,
  createCustomRoom,
  createRealtimeChannel,
  deleteCustomRoom,
  getSavedCurrentRoomId,
  getSavedExitedRoomsMode,
  getTabClientId,
  kickAvatarFromRoom,
  readRoomsSnapshot,
  removeAvatarPresence,
  saveCurrentRoomId,
  setRoomDjTrack,
  setSavedExitedRoomsMode,
  SharedRoomsSnapshot,
  updateCustomRoomBackground,
  updateCustomRoomEmployees,
  updateCustomRoomNotice,
  updateCustomRoomProps,
  updateOfficialRoomSettings,
  upsertAvatarPresence,
} from '../utils/realtime';
import { isBackendApiAvailable, resilientApiRequest } from '../utils/apiClient';
import {
  clearRoomMessagesInFirestore,
  sendRoomMessageToFirestore,
  subscribeRoomDjStateFromFirestore,
  syncRoomDjStateToFirestore,
} from '../firebase';
import {
  DEFAULT_GLOBAL_ROOM_ID,
  clearRoomChatMessagesRtdb,
  getMultiplayerDiagnostics,
  normalizeRoomId,
  publishCustomRoomRtdb,
  publishRoomChatMessage,
  publishRoomDjTrackRtdb,
  publishRoomPlayerPresence,
  removeCustomRoomRtdb,
  removeRoomPlayerPresence,
  subscribeCustomRoomsRtdb,
  subscribeMultiplayerDiagnostics,
  subscribeRoomChatMessages,
  subscribeRoomDjTrackRtdb,
  subscribeRoomPlayers,
  type MultiplayerDiagnostics,
} from '../services/realtimeMultiplayer';
import { useFirebase } from '../context/FirebaseContext';
import {
  evaluateMessageWithSentinelBot,
  getSentinelAiBotForServer,
  handleRoomReportWithModBot,
} from '../utils/aiBots';
import { soundEngine } from '../utils/sound';
import {
  DEFAULT_STAFF_ROLE_TITLES,
  SERVER_REGION_META,
  getAccountByIdOrUsername,
  getFullClothingCatalog,
  getFullRoomCatalog,
  getFullWallpaperCatalog,
  getModeratorServer,
  inferServerRegionFromCountry,
  isClothingItemEquipped,
  isPrimaryAdminAccount,
  isVipAccount,
  loadAccounts,
  loadPlayerProgress,
  normalizeUsername,
  savePlayerProgress,
} from '../utils/storage';
import { ChatBox, ChatModCapability } from './ChatBox';
import { ProfileAvatar } from './ProfileAvatar';
import { StaffRoleBadge, VipBadge } from './StaffDirectory';
import { MeDollSvg } from './svg/MeDollSvg';
import { RoomBackdropSvg } from './svg/RoomBackdropSvg';
import { DjBoothModal } from './DjBoothModal';
import {
  DJMediaSyncController,
  type DjPlaybackStatus,
} from '../core/media/DJMediaSyncController';
import { StarlightEngine } from '../core/engine';
import {
  emitRoomTelemetryPing,
  subscribeRemoteSync,
} from '../core/state/socketBridge';
import { resolveCoreStaffRole } from '../core/security/RoleGuard';
import { isInfiniteAdminAccount } from '../utils/levelSystem';
import {
  Room3DViewport,
  type ProjectedDjScreenRect,
} from './three/Room3DViewport';
import { ThreeRoomThumbnail } from './three/ThreeItemThumbnail';

export interface PublicProfileFallback {
  equipped?: EquippedOutfit;
  skinTone?: SkinToneId;
  avatarGender?: AvatarGender;
  customAvatarUrl?: string;
  avatarDisplayMode?: AvatarDisplayMode;
  role?: UserRole;
}

interface RoomViewProps {
  currentUser: UserAccount;
  playerState: PlayerProgressState;
  deletedItemIds: string[];
  bannedWords: string[];
  users: MockUser[];
  serverNotices?: Partial<Record<ServerRegion, string>>;
  mutedUsers?: Record<string, { until: number; reason: string; server: ServerRegion }>;
  warningCounts?: Record<string, number>;
  roomCatalog?: PurchasableRoomItem[];
  wallpaperCatalog?: PurchasableWallpaperItem[];
  ownedRoomTemplateIds?: string[];
  ownedWallpaperIds?: string[];
  onGoToShop?: () => void;
  onStaffNotice: (notice: string) => void;
  onUpdateServerNotice?: (server: ServerRegion, notice: string) => void;
  onStaffBanUsername: (
    username: string,
    reason?: string,
    targetServer?: ServerRegion,
  ) => { ok: boolean; error?: string };
  onSentinelModerationAction: (params: {
    bot: UserAccount;
    action: 'warning' | 'mute' | 'ban';
    targetUsername: string;
    reason: string;
    server: ServerRegion;
    muteUntil?: number;
    roomId: RoomId;
  }) => void;
  onReportFiled?: () => void;
  onOpenStaffDesk?: (tab: 'overview' | 'cm' | 'moderation' | 'designer') => void;
  clothingCatalog?: ClothingItem[];
  furnitureCatalog?: FurnitureDef[];
  onToggleEquip?: (item: ClothingItem) => void;
  onToggleActiveDance?: (danceId: DanceAnimationId) => void;
  onStopActiveDance?: () => void;
  onOpenPublicProfile: (
    username: string,
    fallbackAppearance?: PublicProfileFallback,
  ) => void;
}

const BACKDROP_META: Record<
  RoomBackdropTheme,
  { label: string; desc: string }
> = {
  quarto_cozy: {
    label: 'Quarto Cozy',
    desc: 'Luzes quentes, cama aconchegante e tapete macio',
  },
  lounge_principal: {
    label: 'Lounge Moderno',
    desc: 'Salão arquitetônico em mármore marfim e veludo',
  },
  festa_cobertura: {
    label: 'Festa na Cobertura',
    desc: 'Terraço panorâmico ao entardecer com pista iluminada',
  },
  cafe_starlight: {
    label: 'Cafeteria',
    desc: 'Bistrô parisiense com toldo listado e balcão',
  },
  atelier_rosa: {
    label: 'Atelier Rosé',
    desc: 'Estúdio editorial em tons pastéis e dourado',
  },
  boate_neon: {
    label: 'Boate Neon Club',
    desc: 'Pista noturna com holofotes, mesa de som e LEDs vibrantes',
  },
  hotel_royal_vip: {
    label: 'Hotel de Luxo VIP',
    desc: 'Lobby & suíte de hotel 5 estrelas em mármore e ouro',
  },
  bar_lounge: {
    label: 'Bar Lounge Coquetel',
    desc: 'Bistrô noturno com prateleiras iluminadas e madeira escura',
  },
  cobertura_diamante_vip: {
    label: 'Cobertura Diamante VIP',
    desc: 'Terraço VIP com skyline noturno e pista cristal',
  },
  casa_estar_moderna: {
    label: 'Casa Moderna Living',
    desc: 'Sala ampla residencial com janelão verde e piso carvalho',
  },
  estudio_3d_designer: {
    label: 'Estúdio 3D Designer',
    desc: 'Passarela 3D de alta moda com holofotes cênicos, piso reflexivo e cabine de som',
  },
  lounge_party: {
    label: 'Lounge Party (Oficial)',
    desc: 'Terraço de prédio de luxo com piso de madeira, paredes de vidro, aquários com peixes e vista urbana',
  },
  lounge_party_natal: {
    label: 'Lounge Natalino Oficial',
    desc: 'Noite festiva de Natal com Árvore decorada, estrela de Belém e mobília natalina',
  },
  lounge_party_halloween: {
    label: 'Lounge de Halloween Oficial',
    desc: 'Noite macabra de Halloween com lua mística, abóboras Jack-o\'-Lantern e mobília gótica',
  },
  ilha_tropical: {
    label: 'Ilha Tropical Oficial',
    desc: 'Ilha cercada pelo mar com cadeirinhas de madeira, coqueiros com cocos, peixes saltando e 3 Cabines de DJ',
  },
  floresta_piquenique: {
    label: 'Floresta do Laguinho & Piquenique',
    desc: 'Floresta com laguinho de peixes saltando, coelhos pelo gramado, árvores, toalhas de piquenique e 1 Cabine de DJ',
  },
  ilha_coqueiro: {
    label: 'Ilha do Coqueiro & Mar',
    desc: 'Ilha cercada pelo mar com 1 coqueiro, 1 Cabine de DJ funcional e peixes saltando na água',
  },
  chao_plano_custom: {
    label: 'Chão Plano (Fundo do PC)',
    desc: 'Piso plano livre com plano de fundo ajustável com imagem enviada do seu PC',
  },
};

const FREE_BASE_BACKDROPS: RoomBackdropTheme[] = [
  'chao_plano_custom',
];

async function compressRoomBgImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Falha ao ler arquivo'));
    };
    reader.onerror = () => reject(new Error('Erro ao carregar imagem'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1280;
      const scale = img.width > maxW ? maxW / img.width : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Módulo 5: Salas Globais Multiplayer em Tempo Real (RoomView.tsx).
 * - Seletor de Salas com contagem ao vivo e criação de salas Públicas ou Privadas.
 * - Suporte a Modelos de Sala (Comuns & VIP) e Papéis de Parede comprados na Starplaza.
 */
export const RoomView: React.FC<RoomViewProps> = ({
  currentUser,
  playerState,
  deletedItemIds,
  bannedWords,
  users,
  serverNotices,
  mutedUsers,
  warningCounts,
  roomCatalog,
  wallpaperCatalog,
  ownedRoomTemplateIds,
  ownedWallpaperIds,
  clothingCatalog,
  furnitureCatalog,
  onToggleEquip,
  onToggleActiveDance,
  onStopActiveDance,
  onGoToShop,
  onStaffNotice,
  onUpdateServerNotice,
  onStaffBanUsername,
  onSentinelModerationAction,
  onReportFiled,
  onOpenStaffDesk,
  onOpenPublicProfile,
}) => {
  const clientId = useMemo(() => getTabClientId(), []);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const isPrimaryAdmin = isPrimaryAdminAccount(currentUser);
  const modServer = getModeratorServer(currentUser);
  const initialServer: ServerRegion =
    currentUser.serverRegion ??
    modServer ??
    inferServerRegionFromCountry(playerState.countryCode) ??
    'BR';

  const [snapshot, setSnapshot] = useState<SharedRoomsSnapshot>(() =>
    readRoomsSnapshot(),
  );

  const initialPendingPrivateRoom = useMemo(() => {
    const savedId = getSavedCurrentRoomId(currentUser.id);
    if (!savedId) return null;
    const found = snapshot.customRooms.find((r) => r.id === savedId);
    if (!found || found.visibility !== 'private') return null;
    const isCreator =
      Boolean(found.creatorUsername) &&
      normalizeUsername(found.creatorUsername ?? '') ===
        normalizeUsername(currentUser.username);
    if (isCreator || isPrimaryAdmin) return null;
    return found;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resolvedInitialRoom = useMemo(() => {
    const savedId = getSavedCurrentRoomId(currentUser.id);
    const normalizedSavedId = savedId ? normalizeRoomId(savedId) : null;
    const mergedGlobals = GLOBAL_ROOMS.map((g) => {
      const override = snapshot.officialOverrides?.[g.id];
      return override ? { ...g, ...override } : g;
    });
    const availableRooms = [...mergedGlobals, ...snapshot.customRooms];
    if (normalizedSavedId) {
      const found = availableRooms.find((r) => r.id === normalizedSavedId);
      if (found) {
        const isCreator =
          (Boolean(found.creatorUsername) &&
            normalizeUsername(found.creatorUsername ?? '') ===
              normalizeUsername(currentUser.username)) ||
          found.ownerId === currentUser.id;
        if (found.visibility !== 'private' || isCreator || isPrimaryAdmin) {
          return found;
        }
      }
    }
    // Sala Global Única Compartilhada por Padrão para todos os PCs
    return (
      mergedGlobals.find((r) => r.id === DEFAULT_GLOBAL_ROOM_ID) ??
      mergedGlobals[0]
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const myStaffCoreRole = useMemo(
    () => resolveCoreStaffRole(currentUser),
    [currentUser],
  );

  const [hasExitedRoom, setHasExitedRoom] = useState<boolean>(() =>
    getSavedExitedRoomsMode(currentUser.id),
  );
  const hasExitedRoomRef = useRef<boolean>(hasExitedRoom);
  hasExitedRoomRef.current = hasExitedRoom;

  const [activeServer, setActiveServer] = useState<ServerRegion>(
    () => resolvedInitialRoom.serverRegion ?? initialServer,
  );
  const [activeRoomId, setActiveRoomId] = useState<RoomId>(
    () => resolvedInitialRoom.id,
  );

  useEffect(() => {
    if (hasExitedRoom) return;
    emitRoomTelemetryPing(activeRoomId, 24);
    const t = window.setInterval(() => {
      emitRoomTelemetryPing(activeRoomId, Math.round(20 + Math.random() * 14));
    }, 15_000);
    return () => window.clearInterval(t);
  }, [activeRoomId, hasExitedRoom]);
  const [myPos, setMyPos] = useState<{
    x: number;
    y: number;
    facing: 'left' | 'right';
    rotY: number;
  }>(() => ({
    x: 48,
    y: Math.round((resolvedInitialRoom.walkMinY + resolvedInitialRoom.walkMaxY) / 2),
    facing: 'right',
    rotY: 0.47,
  }));
  const [isMyWalking, setIsMyWalking] = useState(false);
  const [isMySprinting, setIsMySprinting] = useState(false);
  const [sprintToggleMode, setSprintToggleMode] = useState(false);
  const [myLastJumpAt, setMyLastJumpAt] = useState(0);
  const [isMySeated, setIsMySeated] = useState(false);
  const isMyWalkingRef = useRef(isMyWalking);
  isMyWalkingRef.current = isMyWalking;
  const isMySprintingRef = useRef(isMySprinting);
  isMySprintingRef.current = isMySprinting;
  const sprintToggleRef = useRef(sprintToggleMode);
  sprintToggleRef.current = sprintToggleMode;
  const myLastJumpAtRef = useRef(myLastJumpAt);
  myLastJumpAtRef.current = myLastJumpAt;
  const isMySeatedRef = useRef(isMySeated);
  isMySeatedRef.current = isMySeated;
  const myPosRef = useRef(myPos);
  myPosRef.current = myPos;
  const walkRafRef = useRef<number | null>(null);
  const keysPressedRef = useRef<Set<string>>(new Set());
  const virtualDirRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const keyWalkRafRef = useRef<number | null>(null);
  const lastBroadcastPosAtRef = useRef<number>(0);
  const lastRtdbPosAtRef = useRef<number>(0);

  // Estado sincronizado em tempo real via Firebase Realtime Database (compatível com Vercel estático)
  const [rtdbPlayersByRoom, setRtdbPlayersByRoom] = useState<
    Record<string, RoomAvatarPresence[]>
  >({});
  const [rtdbMessagesByRoom, setRtdbMessagesByRoom] = useState<
    Record<string, RoomChatMessage[]>
  >({});
  const [rtdbCustomRooms, setRtdbCustomRooms] = useState<RoomDef[]>([]);
  const [multiplayerDiag, setMultiplayerDiag] = useState<MultiplayerDiagnostics>(
    getMultiplayerDiagnostics,
  );

  useEffect(() => {
    return subscribeMultiplayerDiagnostics((diag) => {
      setMultiplayerDiag({ ...diag });
    });
  }, []);

  const [clickMarker, setClickMarker] = useState<{ x: number; y: number } | null>(null);
  const clickMarkerTimerRef = useRef<number | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [roomAlert, setRoomAlert] = useState<string | null>(null);
  const [banFeedback, setBanFeedback] = useState<string | null>(null);
  const [stageViewMode, setStageViewMode] = useState<'3d' | '2d'>('3d');
  const myLastSpeechRef = useRef<{ text: string; at: number } | null>(null);

  // Estado da Cabine de DJ e Áudio/Vídeo da Sala (sincronizado via YouTube IFrame API)
  const [showDjModal, setShowDjModal] = useState(false);
  const [isDjAudioMuted, setIsDjAudioMuted] = useState(false);
  const [djVolume, setDjVolume] = useState(80);
  const [djPlaybackStatus, setDjPlaybackStatus] = useState<DjPlaybackStatus>({
    state: 'idle',
    needsAudioUnlock: false,
  });
  const [djScreenDockMode, setDjScreenDockMode] = useState<'booth' | 'corner'>('booth');
  const djAudioHostRef = useRef<HTMLDivElement | null>(null);
  const djScreenFrameRef = useRef<HTMLDivElement | null>(null);
  const djProjectedRectRef = useRef<ProjectedDjScreenRect | null>(null);
  const djControllerRef = useRef<DJMediaSyncController | null>(null);
  const starlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const starlightEngineRef = useRef<StarlightEngine | null>(null);

  // Estado do Modal / Formulário de Criação de Nova Sala
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSubtitle, setNewRoomSubtitle] = useState('');
  const [newRoomNotice, setNewRoomNotice] = useState('');
  const [newRoomBackdrop, setNewRoomBackdrop] =
    useState<RoomBackdropTheme>('chao_plano_custom');
  const [newRoomWallpaperId, setNewRoomWallpaperId] = useState<string>('');
  const [newRoomCustomBgUrl, setNewRoomCustomBgUrl] = useState<string>('');
  const [bgUploadError, setBgUploadError] = useState<string | null>(null);
  const [newRoomVisibility, setNewRoomVisibility] = useState<'public' | 'private'>(
    'public',
  );
  const [newRoomServer, setNewRoomServer] = useState<ServerRegion>(initialServer);
  const [newRoomPassword, setNewRoomPassword] = useState('');
  const [lobbyFilter, setLobbyFilter] = useState<'todas' | 'public' | 'private' | 'minhas'>(
    'todas',
  );

  // Estado de Administração das Salas Oficiais (Temáticas)
  const [showAdminThemeModal, setShowAdminThemeModal] = useState(false);
  const [adminThemeScope, setAdminThemeScope] = useState<'all' | 'current'>('all');
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);

  // Estado dos Modais de Empregos & Cargos na Sala ("Empregos nesta sala" e "Gerenciar Cargo")
  const [showRoomJobsModal, setShowRoomJobsModal] = useState(false);
  const [showManageJobsModal, setShowManageJobsModal] = useState(false);
  const [jobTargetUsername, setJobTargetUsername] = useState('');
  const [jobTitleInput, setJobTitleInput] = useState('');
  const [jobWageInput, setJobWageInput] = useState('50');
  const [jobPeriodInput, setJobPeriodInput] = useState<'hora' | 'semana' | 'mes'>('hora');
  const [jobFormError, setJobFormError] = useState<string | null>(null);
  const [jobPayFeedback, setJobPayFeedback] = useState<string | null>(null);
  const [payingEmployeeKey, setPayingEmployeeKey] = useState<string | null>(null);
  const [officialSupportInput, setOfficialSupportInput] = useState('');
  const [officialSupportScope, setOfficialSupportScope] = useState<'current' | 'all'>('current');

  // Estado da Barra Inferior (Dock): Roupas, Móveis e Animações Adquiridas
  const [showWardrobeDrawer, setShowWardrobeDrawer] = useState(false);
  const [showFurnitureDrawer, setShowFurnitureDrawer] = useState(false);
  const [showDanceDrawer, setShowDanceDrawer] = useState(false);
  const [localActiveDanceId, setLocalActiveDanceId] = useState<DanceAnimationId | undefined>(
    playerState.activeDanceId,
  );
  useEffect(() => {
    setLocalActiveDanceId(playerState.activeDanceId);
  }, [playerState.activeDanceId]);
  const activeDanceId = onToggleActiveDance ? playerState.activeDanceId : localActiveDanceId;
  const activeDanceIdRef = useRef<DanceAnimationId | undefined>(activeDanceId);
  activeDanceIdRef.current = activeDanceId;
  const [wardrobeCategoryFilter, setWardrobeCategoryFilter] =
    useState<'todos' | ClothingCategory>('todos');
  const [furnitureCategoryFilter, setFurnitureCategoryFilter] =
    useState<'todos' | 'Assentos' | 'Superfícies' | 'Decoração'>('todos');

  const resolvedClothingCatalog = useMemo(() => {
    return clothingCatalog && clothingCatalog.length > 0
      ? clothingCatalog
      : getFullClothingCatalog();
  }, [clothingCatalog]);

  const resolvedFurnitureCatalog = useMemo(() => {
    return furnitureCatalog && furnitureCatalog.length > 0
      ? furnitureCatalog
      : FURNITURE_CATALOG;
  }, [furnitureCatalog]);

  const ownedClothes = useMemo(() => {
    const ownedIds = new Set(playerState.ownedItemIds ?? []);
    const deletedIds = new Set(deletedItemIds ?? []);
    return resolvedClothingCatalog.filter(
      (item) => ownedIds.has(item.id) && !deletedIds.has(item.id),
    );
  }, [resolvedClothingCatalog, playerState.ownedItemIds, deletedItemIds]);

  const filteredOwnedClothes = useMemo(() => {
    if (wardrobeCategoryFilter === 'todos') return ownedClothes;
    return ownedClothes.filter((item) => item.category === wardrobeCategoryFilter);
  }, [ownedClothes, wardrobeCategoryFilter]);

  const ownedFurniture = useMemo(() => {
    const ownedIds = new Set(playerState.ownedFurnitureIds ?? []);
    return resolvedFurnitureCatalog.filter((f) => ownedIds.has(f.id));
  }, [resolvedFurnitureCatalog, playerState.ownedFurnitureIds]);

  const filteredOwnedFurniture = useMemo(() => {
    if (furnitureCategoryFilter === 'todos') return ownedFurniture;
    return ownedFurniture.filter((f) => f.category === furnitureCategoryFilter);
  }, [ownedFurniture, furnitureCategoryFilter]);

  const ownedDances = useMemo(() => {
    const ownedSet = new Set(playerState.ownedAnimationIds ?? ['anim_aceno_amigavel']);
    return DANCE_ANIMATIONS_CATALOG.filter((a) => a.starter || ownedSet.has(a.id));
  }, [playerState.ownedAnimationIds]);

  const handleToggleDanceLocalOrGlobal = (danceId: DanceAnimationId) => {
    soundEngine.playEquip();
    setIsMySeated(false);
    if (onToggleActiveDance) {
      onToggleActiveDance(danceId);
    } else {
      setLocalActiveDanceId((prev) => (prev === danceId ? undefined : danceId));
    }
  };

  const handleClearDance = () => {
    if (!activeDanceIdRef.current) return;
    if (onStopActiveDance) {
      onStopActiveDance();
    } else if (onToggleActiveDance && activeDanceIdRef.current) {
      onToggleActiveDance(activeDanceIdRef.current);
    } else {
      setLocalActiveDanceId(undefined);
    }
  };

  const resolvedRoomCatalog = useMemo(
    () => roomCatalog ?? getFullRoomCatalog(),
    [roomCatalog],
  );
  const resolvedWallpaperCatalog = useMemo(
    () => wallpaperCatalog ?? getFullWallpaperCatalog(),
    [wallpaperCatalog],
  );
  const ownedRoomSet = useMemo(
    () =>
      new Set(
        ownedRoomTemplateIds ??
          playerState.ownedRoomTemplateIds ??
          resolvedRoomCatalog.filter((r) => r.starter).map((r) => r.id),
      ),
    [ownedRoomTemplateIds, playerState.ownedRoomTemplateIds, resolvedRoomCatalog],
  );
  const ownedWallpaperSet = useMemo(
    () =>
      new Set(
        ownedWallpaperIds ??
          playerState.ownedWallpaperIds ??
          resolvedWallpaperCatalog.filter((w) => w.starter).map((w) => w.id),
      ),
    [ownedWallpaperIds, playerState.ownedWallpaperIds, resolvedWallpaperCatalog],
  );
  const unlockedCreateBackdrops = useMemo(() => {
    const ownedThemes = resolvedRoomCatalog
      .filter((r) => ownedRoomSet.has(r.id))
      .map((r) => r.backdropTheme);
    return Array.from(
      new Set<RoomBackdropTheme>([...FREE_BASE_BACKDROPS, ...ownedThemes]),
    ).filter(
      (theme) =>
        theme !== 'lounge_party' &&
        theme !== 'lounge_party_natal' &&
        theme !== 'lounge_party_halloween' &&
        theme !== 'ilha_tropical',
    );
  }, [resolvedRoomCatalog, ownedRoomSet]);
  const lockedStarplazaRooms = useMemo(
    () =>
      resolvedRoomCatalog.filter(
        (r) =>
          !ownedRoomSet.has(r.id) &&
          r.backdropTheme !== 'lounge_party' &&
          r.backdropTheme !== 'lounge_party_natal' &&
          r.backdropTheme !== 'lounge_party_halloween' &&
          r.backdropTheme !== 'ilha_tropical',
      ),
    [resolvedRoomCatalog, ownedRoomSet],
  );
  const ownedWallpapersList = useMemo(
    () => resolvedWallpaperCatalog.filter((w) => ownedWallpaperSet.has(w.id)),
    [resolvedWallpaperCatalog, ownedWallpaperSet],
  );

  // Estado do Painel de Dono da Sala
  const [roomNoticeDraft, setRoomNoticeDraft] = useState('');
  const [confirmCloseRoom, setConfirmCloseRoom] = useState(false);

  // Estado do Portão de Senha para entrar em salas Privadas
  const [pendingPrivateRoom, setPendingPrivateRoom] = useState<RoomDef | null>(
    () => initialPendingPrivateRoom,
  );
  const [enteredPassword, setEnteredPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [unlockedRoomIds, setUnlockedRoomIds] = useState<string[]>([]);

  const allRooms = useMemo(() => {
    const mergedGlobals = GLOBAL_ROOMS.map((g) => {
      const override = snapshot.officialOverrides?.[g.id];
      return override ? { ...g, ...override } : g;
    });
    const customMap = new Map<string, RoomDef>();
    for (const r of rtdbCustomRooms) {
      if (r?.id) customMap.set(r.id, r);
    }
    for (const r of snapshot.customRooms) {
      if (r?.id) customMap.set(r.id, r);
    }
    return [...mergedGlobals, ...Array.from(customMap.values())];
  }, [snapshot.customRooms, snapshot.officialOverrides, rtdbCustomRooms]);

  const activeRoom =
    allRooms.find((r) => r.id === activeRoomId) ?? GLOBAL_ROOMS[0];
  const activeRoomServer: ServerRegion = activeRoom.serverRegion ?? 'BR';

  const canManageOfficialRooms =
    isPrimaryAdmin || currentUser.role === 'admin';
  const isCurrentRoomOfficial =
    Boolean(activeRoom.isOfficial) ||
    activeRoom.id === 'lounge_party' ||
    activeRoom.id === 'lounge_party_es' ||
    activeRoom.id === 'lounge_party_en' ||
    activeRoom.id === 'ilha_brasil' ||
    activeRoom.id === 'ilha_spanish' ||
    activeRoom.id === 'ilha_english';

  const hasRoomModJurisdiction =
    isPrimaryAdmin || (modServer !== null && modServer === activeRoomServer);
  const chatModCapability: ChatModCapability = isPrimaryAdmin
    ? 'admin'
    : hasRoomModJurisdiction
      ? 'ban_only'
      : 'none';
  const chatModLabel = isPrimaryAdmin
    ? 'Administrador Geral'
    : hasRoomModJurisdiction
      ? `Moderador (${activeRoomServer})`
      : undefined;

  const roomCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const seenIdsByRoom: Record<string, Set<string>> = {};
    allRooms.forEach((r) => {
      counts[r.id] = 0;
      seenIdsByRoom[r.id] = new Set<string>();
    });
    Object.values(snapshot.presences).forEach((p) => {
      if (!seenIdsByRoom[p.roomId]) seenIdsByRoom[p.roomId] = new Set<string>();
      seenIdsByRoom[p.roomId].add(p.clientId);
    });
    Object.entries(rtdbPlayersByRoom).forEach(([rid, list]) => {
      if (!seenIdsByRoom[rid]) seenIdsByRoom[rid] = new Set<string>();
      list.forEach((p) => {
        if (p?.clientId) seenIdsByRoom[rid].add(p.clientId);
      });
    });
    Object.entries(seenIdsByRoom).forEach(([rid, set]) => {
      counts[rid] = set.size;
    });
    return counts;
  }, [allRooms, snapshot.presences, rtdbPlayersByRoom]);

  const filteredLobbyRooms = useMemo(() => {
    const regionalRooms = allRooms.filter((room) => {
      if ((room.serverRegion ?? 'BR') !== activeServer) return false;
      if (lobbyFilter === 'public') return room.visibility === 'public';
      if (lobbyFilter === 'private') return room.visibility === 'private';
      if (lobbyFilter === 'minhas') {
        return (
          Boolean(room.creatorUsername) &&
          normalizeUsername(room.creatorUsername ?? '') ===
            normalizeUsername(currentUser.username)
        );
      }
      return true;
    });

    // Salas Oficiais (Lounge Party / Ilha BR/ES/EN / isOfficial) sempre fixadas no topo
    const isOfficialRoomId = (id: string) =>
      id === 'lounge_party' ||
      id === 'lounge_party_es' ||
      id === 'lounge_party_en' ||
      id === 'ilha_brasil' ||
      id === 'ilha_spanish' ||
      id === 'ilha_english';
    const officialRooms = regionalRooms.filter(
      (r) => Boolean(r.isOfficial) || isOfficialRoomId(r.id),
    );
    // Salas de jogadores ordenadas da mais cheia para a mais vazia
    const playerRooms = regionalRooms
      .filter((r) => !r.isOfficial && !isOfficialRoomId(r.id))
      .sort((a, b) => (roomCounts[b.id] ?? 0) - (roomCounts[a.id] ?? 0));

    return [...officialRooms, ...playerRooms];
  }, [allRooms, activeServer, lobbyFilter, currentUser.username, roomCounts]);

  // Sincroniza rascunho de aviso local ao trocar de sala
  useEffect(() => {
    setRoomNoticeDraft(activeRoom.roomNotice ?? '');
    setConfirmCloseRoom(false);
  }, [activeRoom.id, activeRoom.roomNotice]);

  // Verifica se o jogador atual é o criador local da sala ou o Admin Geral dono das salas oficiais
  const isOfficialOwner =
    Boolean(activeRoom.ownerId && activeRoom.ownerId === currentUser.id) ||
    (Boolean(activeRoom.isOfficial) && isPrimaryAdmin);
  const isRoomHost =
    isOfficialOwner ||
    (Boolean(activeRoom.creatorUsername) &&
      normalizeUsername(activeRoom.creatorUsername ?? '') ===
        normalizeUsername(currentUser.username));
  const canModerateRoomLocally =
    isRoomHost || (Boolean(activeRoom.isCustom) && isPrimaryAdmin);

  const activeRoomIdRef = useRef<RoomId>(activeRoomId);
  activeRoomIdRef.current = activeRoomId;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const playerStateRef = useRef(playerState);
  playerStateRef.current = playerState;

  // Lê sempre das refs mais recentes por padrão para evitar stale closures no heartbeat
  const buildMyPresence = (
    pos = myPosRef.current,
    roomId = activeRoomIdRef.current,
  ): RoomAvatarPresence => {
    const user = currentUserRef.current;
    const pState = playerStateRef.current;
    const activeSpeech =
      myLastSpeechRef.current && Date.now() - myLastSpeechRef.current.at < 8500
        ? myLastSpeechRef.current
        : null;
    const officialRoleLabel =
      user.staffRoleTitle?.trim() ||
      (user.staffRoleTier ? DEFAULT_STAFF_ROLE_TITLES[user.staffRoleTier as keyof typeof DEFAULT_STAFF_ROLE_TITLES] : undefined) ||
      (user.role === 'admin' ? 'Administrador Geral' : undefined);

    const isJumpActive = Date.now() - myLastJumpAtRef.current < 560;
    const computedMoveMode: AvatarMoveMode = isJumpActive
      ? 'jump'
      : isMySeatedRef.current
        ? 'sit'
        : isMyWalkingRef.current
          ? isMySprintingRef.current
            ? 'run'
            : 'walk'
          : activeDanceIdRef.current
            ? 'dance'
            : 'idle';

    return {
      clientId,
      accountId: user.id,
      username: user.username,
      role: user.role,
      staffRoleTier: user.staffRoleTier,
      officialRoleLabel,
      level: pState.level ?? 1,
      isVip: isVipAccount(user),
      roomId,
      x: pos.x,
      y: pos.y,
      facing: pos.facing,
      rotY: isMySeatedRef.current ? 0 : pos.rotY,
      isSeated: isMySeatedRef.current,
      moveMode: computedMoveMode,
      activeDanceId: activeDanceIdRef.current,
      lastJumpAt: myLastJumpAtRef.current || undefined,
      equipped: pState.equipped,
      skinTone: pState.skinTone,
      avatarGender: pState.avatarGender,
      faceCustomization: pState.faceCustomization,
      customAvatarUrl: pState.customAvatarUrl,
      avatarDisplayMode: pState.avatarDisplayMode,
      lastSeen: Date.now(),
      lastMessage: activeSpeech?.text,
      lastMessageAt: activeSpeech?.at,
    };
  };

  const buildMyPresenceRef = useRef(buildMyPresence);
  buildMyPresenceRef.current = buildMyPresence;

  // Garante retorno seguro ao Lounge apenas se a sala atual realmente deixou de existir ou se o avatar foi expulso
  useEffect(() => {
    const roomStillExists = allRooms.some((r) => r.id === activeRoomId);
    if (!roomStillExists) {
      activeRoomIdRef.current = DEFAULT_GLOBAL_ROOM_ID;
      saveCurrentRoomId(currentUser.id, DEFAULT_GLOBAL_ROOM_ID);
      setActiveRoomId(DEFAULT_GLOBAL_ROOM_ID);
      setRoomAlert('A sala anterior foi encerrada pelo anfitrião.');
      return;
    }

    const latestKick = snapshot.kicks.find(
      (k) =>
        k.targetClientId === clientId &&
        k.roomId === activeRoomId &&
        Date.now() - k.at < 15_000,
    );
    if (latestKick) {
      activeRoomIdRef.current = DEFAULT_GLOBAL_ROOM_ID;
      saveCurrentRoomId(currentUser.id, DEFAULT_GLOBAL_ROOM_ID);
      setActiveRoomId(DEFAULT_GLOBAL_ROOM_ID);
      setRoomAlert(
        `Você foi removida da sala pelo anfitrião ${latestKick.byUsername}.`,
      );
    }
  }, [allRooms, activeRoomId, snapshot.kicks, clientId, currentUser.id]);

  // Inicializa BroadcastChannel, ouvintes de storage e heartbeat
  useEffect(() => {
    const channel = createRealtimeChannel();
    channelRef.current = channel;

    const initialSnap = hasExitedRoomRef.current
      ? removeAvatarPresence(clientId, channel)
      : upsertAvatarPresence(buildMyPresence(), channel);
    setSnapshot(initialSnap);

    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === 'rooms:sync' && event.data.snapshot) {
          setSnapshot(event.data.snapshot as SharedRoomsSnapshot);
        }
      };
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'starlight_atelier_rooms_v1') {
        setSnapshot(readRoomsSnapshot());
      }
    };
    window.addEventListener('storage', handleStorage);

    const interval = window.setInterval(() => {
      setNowTs(Date.now());
      if (hasExitedRoomRef.current) {
        setSnapshot(readRoomsSnapshot());
        return;
      }
      const myPresence = buildMyPresence();
      const refreshed = upsertAvatarPresence(myPresence, channelRef.current);
      setSnapshot(refreshed);
      void publishRoomPlayerPresence(activeRoomIdRef.current, myPresence);
    }, 4000);

    const bubbleTicker = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);

    const handleBeforeUnload = () => {
      removeAvatarPresence(clientId, channelRef.current);
      void removeRoomPlayerPresence(activeRoomIdRef.current, clientId);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setNowTs(Date.now());
        if (hasExitedRoomRef.current) {
          setSnapshot(readRoomsSnapshot());
          return;
        }
        const refreshed = upsertAvatarPresence(buildMyPresence(), channelRef.current);
        setSnapshot(refreshed);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    const unsubscribeSocket = subscribeRemoteSync({
      onInit: () => {
        setSnapshot(readRoomsSnapshot());
      },
      onPatch: (patch) => {
        if (patch.roomsSnapshot || patch.djTrackUpdate) {
          setSnapshot(readRoomsSnapshot());
        }
      },
      onRoomPresenceDelta: (presence) => {
        setSnapshot((prev) => ({
          ...prev,
          presences: {
            ...prev.presences,
            [presence.clientId]: { ...presence, lastSeen: Date.now() },
          },
        }));
      },
      onRoomPresenceRemoved: (removedClientId) => {
        setSnapshot((prev) => {
          if (!prev.presences[removedClientId]) return prev;
          const nextPresences = { ...prev.presences };
          delete nextPresences[removedClientId];
          return { ...prev, presences: nextPresences };
        });
      },
      onRoomChatBroadcast: ({ roomId, message, senderClientId }) => {
        setSnapshot((prev) => {
          const prevMsgs = prev.messagesByRoom[roomId] ?? [];
          if (prevMsgs.some((m) => m.id === message.id)) return prev;
          const nextPresences = { ...prev.presences };
          if (senderClientId && nextPresences[senderClientId] && message.senderRole !== 'system') {
            nextPresences[senderClientId] = {
              ...nextPresences[senderClientId],
              lastMessage: message.text,
              lastMessageAt: message.createdAt,
              lastSeen: Date.now(),
            };
          }
          return {
            ...prev,
            presences: nextPresences,
            messagesByRoom: {
              ...prev.messagesByRoom,
              [roomId]: [...prevMsgs, message].slice(-80),
            },
          };
        });
      },
      onRoomSnapshotSync: (roomsSnapshot) => {
        setSnapshot(roomsSnapshot);
      },
      onDjSynced: ({ roomId, track }) => {
        setSnapshot((prev) => {
          const nextTracks = { ...(prev.djTracksByRoom ?? {}) };
          if (track) {
            nextTracks[roomId] = track;
          } else {
            delete nextTracks[roomId];
          }
          return { ...prev, djTracksByRoom: nextTracks };
        });
      },
      onRoomTerminated: (notice) => {
        if (activeRoomIdRef.current !== notice.roomId) return;
        const fallbackId = (notice.fallbackRoomId || 'lounge_principal') as RoomId;
        const fallbackRoom =
          GLOBAL_ROOMS.find((r) => r.id === fallbackId) ?? GLOBAL_ROOMS[0];
        const safePos = { x: 48, y: 72, facing: 'right' as const, rotY: 0.47 };
        activeRoomIdRef.current = fallbackRoom.id;
        myPosRef.current = safePos;
        saveCurrentRoomId(currentUserRef.current.id, fallbackRoom.id);
        setActiveRoomId(fallbackRoom.id);
        setActiveServer(fallbackRoom.serverRegion ?? 'BR');
        setMyPos(safePos);
        setIsMyWalking(false);
        const evacuated = upsertAvatarPresence(
          buildMyPresence(safePos, fallbackRoom.id),
          channelRef.current,
        );
        setSnapshot(evacuated);
        setRoomAlert(
          `Sala reiniciada por ${notice.terminatedBy} (${notice.reason}). Você foi transferido com segurança para o Lounge Principal.`,
        );
      },
    });

    const unsubscribeCustomRoomsRtdb = subscribeCustomRoomsRtdb((rooms) => {
      setRtdbCustomRooms(rooms);
    });

    return () => {
      unsubscribeSocket();
      unsubscribeCustomRoomsRtdb();
      if (walkRafRef.current !== null) {
        window.cancelAnimationFrame(walkRafRef.current);
        walkRafRef.current = null;
      }
      if (clickMarkerTimerRef.current !== null) {
        window.clearTimeout(clickMarkerTimerRef.current);
      }
      window.clearInterval(interval);
      window.clearInterval(bubbleTicker);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      channel?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // Assina em tempo real jogadores, chat e Cabine DJ da sala atual via Firebase RTDB
  useEffect(() => {
    if (hasExitedRoom || !activeRoomId) {
      return;
    }

    const myInitial = buildMyPresenceRef.current();
    void publishRoomPlayerPresence(activeRoomId, myInitial);

    const unsubPlayers = subscribeRoomPlayers(
      activeRoomId,
      clientId,
      () => (hasExitedRoomRef.current ? null : buildMyPresenceRef.current()),
      (players) => {
        setRtdbPlayersByRoom((prev) => ({
          ...prev,
          [activeRoomId]: players,
        }));
      },
    );

    const unsubMessages = subscribeRoomChatMessages(activeRoomId, (msgs) => {
      setRtdbMessagesByRoom((prev) => ({
        ...prev,
        [activeRoomId]: msgs,
      }));
    });

    const unsubDj = subscribeRoomDjTrackRtdb(activeRoomId, (rtdbTrack) => {
      if (rtdbTrack) {
        const nextSnap = setRoomDjTrack(activeRoomId, rtdbTrack, channelRef.current);
        setSnapshot(nextSnap);
      }
    });

    return () => {
      unsubPlayers();
      unsubMessages();
      unsubDj();
      void removeRoomPlayerPresence(activeRoomId, clientId);
    };
  }, [activeRoomId, hasExitedRoom, clientId]);

  // Sincroniza visual oficial (MeDoll ou Foto), posição e rotação 3D (rotY)
  useEffect(() => {
    if (hasExitedRoomRef.current) return;
    const now = Date.now();
    const myPresence = buildMyPresence();

    if (!isMyWalking || now - lastBroadcastPosAtRef.current >= 220) {
      lastBroadcastPosAtRef.current = now;
      const updated = upsertAvatarPresence(myPresence, channelRef.current);
      setSnapshot(updated);
    }

    if (!isMyWalking || now - lastRtdbPosAtRef.current >= 80) {
      lastRtdbPosAtRef.current = now;
      void publishRoomPlayerPresence(activeRoomId, myPresence);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeRoomId,
    myPos.x,
    myPos.y,
    myPos.facing,
    myPos.rotY,
    isMyWalking,
    isMySprinting,
    myLastJumpAt,
    activeDanceId,
    isMySeated,
    playerState.equipped,
    playerState.skinTone,
    playerState.avatarGender,
    playerState.faceCustomization,
    playerState.customAvatarUrl,
    playerState.avatarDisplayMode,
    currentUser.username,
    currentUser.role,
  ]);

  // Heartbeat periódico (10s) para manter o avatar presente e vivo na nuvem mesmo quando parado
  useEffect(() => {
    if (hasExitedRoom || !activeRoomId) return;
    const heartbeatTimer = window.setInterval(() => {
      if (!isMyWalkingRef.current && !hasExitedRoomRef.current) {
        void publishRoomPlayerPresence(activeRoomId, buildMyPresenceRef.current());
      }
    }, 10_000);
    return () => window.clearInterval(heartbeatTimer);
  }, [activeRoomId, hasExitedRoom]);

  const resolveWalkablePoint = (
    rawX: number,
    rawY: number,
    ignoreSeatCollision = false,
  ): { x: number; y: number } => {
    const minY = activeRoom.walkMinY ?? 40;
    const maxY = activeRoom.walkMaxY ?? 92;
    let x = Math.max(4, Math.min(96, Number(rawX.toFixed(1))));
    let y = Math.max(minY, Math.min(maxY, Number(rawY.toFixed(1))));
    if (!ignoreSeatCollision && Array.isArray(activeRoom.interactiveProps)) {
      for (const prop of activeRoom.interactiveProps) {
        if (!prop.collidable) continue;
        const radius = prop.collisionRadius ?? 6.5;
        const dx = x - prop.x;
        const dy = y - prop.y;
        const dist = Math.hypot(dx, dy);
        if (dist < radius) {
          const angle = dist > 0.01 ? Math.atan2(dy, dx) : Math.PI / 2;
          x = Math.max(4, Math.min(96, Number((prop.x + Math.cos(angle) * (radius + 0.8)).toFixed(1))));
          y = Math.max(minY, Math.min(maxY, Number((prop.y + Math.sin(angle) * (radius + 0.8)).toFixed(1))));
        }
      }
    }
    return { x, y };
  };

  const triggerJump = () => {
    const now = Date.now();
    if (now - myLastJumpAtRef.current < 520) return;
    setIsMySeated(false);
    setMyLastJumpAt(now);
    soundEngine.playEquip();
  };

  const ensureContinuousMoveLoop = () => {
    if (keyWalkRafRef.current !== null) return;
    let lastTime = performance.now();

    const stepLoop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const keys = keysPressedRef.current;
      let vx = virtualDirRef.current.x;
      let vy = virtualDirRef.current.y;
      if (keys.has('arrowleft') || keys.has('a')) vx -= 1;
      if (keys.has('arrowright') || keys.has('d')) vx += 1;
      if (keys.has('arrowup') || keys.has('w')) vy -= 1;
      if (keys.has('arrowdown') || keys.has('s')) vy += 1;

      const mag = Math.hypot(vx, vy);
      if (mag < 0.01) {
        keyWalkRafRef.current = null;
        if (walkRafRef.current === null) {
          setIsMyWalking(false);
          setIsMySprinting(false);
        }
        return;
      }

      cancelWalkAnimation();
      const sprinting = keys.has('shift') || sprintToggleRef.current;
      const speed = sprinting ? 41 : 23;
      const nx = vx / mag;
      const ny = vy / mag;

      setIsMySeated(false);
      setIsMyWalking(true);
      setIsMySprinting(sprinting);
      if (activeDanceIdRef.current) {
        handleClearDance();
      }

      setMyPos((prev) => {
        const safe = resolveWalkablePoint(
          prev.x + nx * speed * dt,
          prev.y + ny * speed * 0.72 * dt,
        );
        const dxWorld = nx * 7.55;
        const dzWorld = ny * 0.72 * 5.05;
        const nextRotY = Number(Math.atan2(dxWorld, dzWorld).toFixed(3));
        return {
          x: safe.x,
          y: safe.y,
          facing: nx < -0.15 ? 'left' : nx > 0.15 ? 'right' : prev.facing,
          rotY: nextRotY,
        };
      });

      keyWalkRafRef.current = window.requestAnimationFrame(stepLoop);
    };

    keyWalkRafRef.current = window.requestAnimationFrame(stepLoop);
  };

  // Sistema Ultra de Movimentação por Teclado (WASD / Setas contínuo + Shift Correr + Espaço Pular)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        triggerJump();
        return;
      }
      if (k === 'shift') {
        keysPressedRef.current.add('shift');
        return;
      }
      if (
        k === 'arrowleft' ||
        k === 'arrowright' ||
        k === 'arrowup' ||
        k === 'arrowdown' ||
        k === 'w' ||
        k === 'a' ||
        k === 's' ||
        k === 'd'
      ) {
        e.preventDefault();
        keysPressedRef.current.add(k);
        ensureContinuousMoveLoop();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysPressedRef.current.delete(k);
      if (k === 'shift') {
        keysPressedRef.current.delete('shift');
      }
    };

    const clearKeys = () => {
      keysPressedRef.current.clear();
      virtualDirRef.current = { x: 0, y: 0 };
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearKeys);
      if (keyWalkRafRef.current !== null) {
        window.cancelAnimationFrame(keyWalkRafRef.current);
        keyWalkRafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoom.walkMinY, activeRoom.walkMaxY, activeRoom.interactiveProps]);

  const avatarsInRoom = useMemo(() => {
    const byClient = new Map<string, RoomAvatarPresence>();
    for (const p of Object.values(snapshot.presences)) {
      if (p.roomId === activeRoomId) {
        byClient.set(p.clientId, p);
      }
    }
    for (const rp of rtdbPlayersByRoom[activeRoomId] ?? []) {
      if (rp?.clientId && rp.clientId !== clientId) {
        byClient.set(rp.clientId, { ...rp, roomId: activeRoomId });
      }
    }
    return Array.from(byClient.values()).sort((a, b) => a.y - b.y);
  }, [snapshot.presences, rtdbPlayersByRoom, activeRoomId, clientId]);

  // Enriquece avatares apenas com o cargo válido DENTRO desta sala (Suporte Oficial em sala oficial, ou emprego simples local em sala de usuário)
  const enrichedAvatarsInRoom = useMemo(() => {
    return avatarsInRoom.map((av) => {
      const avNorm = normalizeUsername(av.username);
      if (isCurrentRoomOfficial) {
        const isSup = (activeRoom.supportStaff ?? []).some(
          (uname) => normalizeUsername(uname) === avNorm,
        );
        return isSup
          ? { ...av, isRoomSupport: true, roomJobTitle: 'Suporte' }
          : { ...av, isRoomSupport: false, roomJobTitle: undefined };
      }
      const emp = (activeRoom.employees ?? []).find(
        (e) => normalizeUsername(e.username) === avNorm,
      );
      return emp
        ? { ...av, isRoomSupport: false, roomJobTitle: emp.jobTitle }
        : { ...av, isRoomSupport: false, roomJobTitle: undefined };
    });
  }, [avatarsInRoom, isCurrentRoomOfficial, activeRoom.supportStaff, activeRoom.employees]);

  const serverAvatarCounts = useMemo(() => {
    const counts: Record<ServerRegion, number> = { BR: 0, ES: 0, EN: 0 };
    const seen = new Set<string>();
    Object.values(snapshot.presences).forEach((p) => {
      if (!p?.clientId || seen.has(p.clientId)) return;
      seen.add(p.clientId);
      const room = allRooms.find((r) => r.id === p.roomId);
      const srv: ServerRegion = room?.serverRegion ?? 'BR';
      counts[srv] += 1;
    });
    Object.entries(rtdbPlayersByRoom).forEach(([rid, list]) => {
      const room = allRooms.find((r) => r.id === rid);
      const srv: ServerRegion = room?.serverRegion ?? 'BR';
      list.forEach((p) => {
        if (!p?.clientId || seen.has(p.clientId)) return;
        seen.add(p.clientId);
        counts[srv] += 1;
      });
    });
    return counts;
  }, [allRooms, snapshot.presences, rtdbPlayersByRoom]);

  const totalOnlineAvatars = useMemo(
    () => serverAvatarCounts.BR + serverAvatarCounts.ES + serverAvatarCounts.EN,
    [serverAvatarCounts],
  );

  const cancelWalkAnimation = () => {
    if (walkRafRef.current !== null) {
      window.cancelAnimationFrame(walkRafRef.current);
      walkRafRef.current = null;
    }
    setIsMyWalking(false);
  };

  const handleExitRoom = () => {
    const exitingRoomId = activeRoomIdRef.current;
    cancelWalkAnimation();
    setIsMySeated(false);
    setShowDjModal(false);
    setShowWardrobeDrawer(false);
    setShowFurnitureDrawer(false);
    hasExitedRoomRef.current = true;
    setHasExitedRoom(true);
    setSavedExitedRoomsMode(currentUser.id, true);
    soundEngine.playEquip();
    const updatedSnap = removeAvatarPresence(clientId, channelRef.current);
    setSnapshot(updatedSnap);
    void removeRoomPlayerPresence(exitingRoomId, clientId);
  };

  const enterRoomDirectly = (room: RoomDef) => {
    const prevRoomId = activeRoomIdRef.current;
    cancelWalkAnimation();
    setIsMySeated(false);
    hasExitedRoomRef.current = false;
    setHasExitedRoom(false);
    setSavedExitedRoomsMode(currentUser.id, false);
    soundEngine.playEquip();
    setRoomAlert(null);
    const nextPos: { x: number; y: number; facing: 'left' | 'right'; rotY: number } = {
      x: 48,
      y: Math.round((room.walkMinY + room.walkMaxY) / 2),
      facing: 'right',
      rotY: 0.47,
    };
    activeRoomIdRef.current = room.id;
    myPosRef.current = nextPos;
    saveCurrentRoomId(currentUser.id, room.id);
    setActiveServer(room.serverRegion ?? 'BR');
    setActiveRoomId(room.id);
    setMyPos(nextPos);
    const nextPresence = buildMyPresence(nextPos, room.id);
    const updatedSnap = upsertAvatarPresence(nextPresence, channelRef.current);
    setSnapshot(updatedSnap);
    if (prevRoomId && prevRoomId !== room.id) {
      void removeRoomPlayerPresence(prevRoomId, clientId);
    }
    void publishRoomPlayerPresence(room.id, nextPresence);
  };

  const handleSelectRoom = (room: RoomDef) => {
    if (room.id === activeRoomId && !hasExitedRoom) return;

    const isCreator =
      Boolean(room.creatorUsername) &&
      normalizeUsername(room.creatorUsername ?? '') ===
        normalizeUsername(currentUser.username);

    if (
      room.visibility === 'private' &&
      !isCreator &&
      !isPrimaryAdmin &&
      !unlockedRoomIds.includes(room.id)
    ) {
      setPendingPrivateRoom(room);
      setEnteredPassword('');
      setPasswordError(null);
      return;
    }

    enterRoomDirectly(room);
  };

  const handleConfirmPrivateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPrivateRoom) return;

    const secret = enteredPassword.trim();
    const matchesPassword =
      pendingPrivateRoom.password && secret === pendingPrivateRoom.password;
    const matchesInvite =
      pendingPrivateRoom.inviteCode &&
      secret.toUpperCase() === pendingPrivateRoom.inviteCode.toUpperCase();

    if (!matchesPassword && !matchesInvite) {
      setPasswordError('Senha ou código de convite incorreto.');
      soundEngine.playModAction();
      return;
    }

    setUnlockedRoomIds((prev) => [...prev, pendingPrivateRoom.id]);
    const target = pendingPrivateRoom;
    setPendingPrivateRoom(null);
    enterRoomDirectly(target);
  };

  const handleCreateRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    if (newRoomVisibility === 'private' && newRoomPassword.trim().length < 2) {
      return;
    }

    const inviteCode = `STAR-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const created: RoomDef = {
      id: `room_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: newRoomName.trim(),
      subtitle:
        newRoomSubtitle.trim() || `Ambiente exclusivo criado por ${currentUser.username}`,
      backdropTheme: newRoomBackdrop,
      wallpaperId: newRoomWallpaperId || undefined,
      customBackgroundImageUrl: newRoomCustomBgUrl || undefined,
      walkMinY: 2,
      walkMaxY: 98,
      visibility: newRoomVisibility,
      serverRegion: newRoomServer,
      password: newRoomVisibility === 'private' ? newRoomPassword.trim() : undefined,
      inviteCode: newRoomVisibility === 'private' ? inviteCode : undefined,
      creatorUsername: currentUser.username,
      roomNotice: newRoomNotice.trim() || undefined,
      isCustom: true,
    };

    soundEngine.playPurchase();
    const nextSnap = createCustomRoom(created, channelRef.current);
    setSnapshot(nextSnap);
    void publishCustomRoomRtdb(created);
    setShowCreateModal(false);
    setNewRoomName('');
    setNewRoomSubtitle('');
    setNewRoomNotice('');
    setNewRoomPassword('');
    setNewRoomWallpaperId('');
    setNewRoomCustomBgUrl('');
    setBgUploadError(null);
    setNewRoomBackdrop('chao_plano_custom');
    setNewRoomVisibility('public');
    enterRoomDirectly(created);
  };

  const handleUploadNewRoomBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBgUploadError(null);
    if (!file.type.startsWith('image/')) {
      setBgUploadError('Selecione um arquivo de imagem válido (PNG, JPG ou WEBP).');
      return;
    }
    try {
      const compressed = await compressRoomBgImageFile(file);
      setNewRoomCustomBgUrl(compressed);
    } catch {
      setBgUploadError('Não foi possível processar esta imagem do PC.');
    } finally {
      e.target.value = '';
    }
  };

  const handleUpdateActiveRoomBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeRoom.isCustom) return;
    if (!file.type.startsWith('image/')) return;
    try {
      const compressed = await compressRoomBgImageFile(file);
      const nextSnap = updateCustomRoomBackground(
        activeRoom.id,
        compressed,
        channelRef.current,
      );
      setSnapshot(nextSnap);
      const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
      if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
      soundEngine.playEquip();
    } catch {
      // ignore error
    } finally {
      e.target.value = '';
    }
  };

  const handleClearActiveRoomBg = () => {
    if (!activeRoom.isCustom) return;
    const nextSnap = updateCustomRoomBackground(
      activeRoom.id,
      undefined,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
    if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
    soundEngine.playModAction();
  };

  const handleSaveRoomNotice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom.isCustom) return;
    soundEngine.playModAction();
    const nextSnap = updateCustomRoomNotice(
      activeRoom.id,
      roomNoticeDraft,
      currentUser.username,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
    if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
  };

  const handleKickFromMyRoom = (guest: RoomAvatarPresence) => {
    soundEngine.playModAction();
    const nextSnap = kickAvatarFromRoom(
      activeRoom.id,
      guest.clientId,
      guest.username,
      currentUser.username,
      channelRef.current,
    );
    setSnapshot(nextSnap);
  };

  const handleDeleteMyRoom = () => {
    if (!activeRoom.isCustom) return;
    const deletedRoomId = activeRoom.id;
    soundEngine.playModAction();
    const nextSnap = deleteCustomRoom(deletedRoomId, channelRef.current);
    void removeCustomRoomRtdb(deletedRoomId);
    setConfirmCloseRoom(false);
    activeRoomIdRef.current = DEFAULT_GLOBAL_ROOM_ID;
    saveCurrentRoomId(currentUser.id, DEFAULT_GLOBAL_ROOM_ID);
    const updatedSnap = upsertAvatarPresence(
      buildMyPresence(myPosRef.current, DEFAULT_GLOBAL_ROOM_ID),
      channelRef.current,
    );
    setSnapshot({ ...nextSnap, presences: updatedSnap.presences });
  };

  // Permissões e Handlers de Movimentação e Rotação de Objetos via Cursor do Mouse
  const isCustomOwner = Boolean(
    activeRoom.isCustom &&
      ((activeRoom.ownerId && activeRoom.ownerId === currentUser.id) ||
        (activeRoom.creatorUsername &&
          normalizeUsername(activeRoom.creatorUsername) === normalizeUsername(currentUser.username))),
  );
  const canEditCurrentRoomProps = Boolean(
    (canManageOfficialRooms && isCurrentRoomOfficial) ||
      isCustomOwner ||
      currentUser.role === 'admin',
  );

  // Handlers de Empregos na Sala (Dono em salas de usuário | Admin em salas oficiais)
  const handleAddOrUpdateCustomJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom.isCustom || !isCustomOwner) return;
    setJobFormError(null);
    setJobPayFeedback(null);

    const cleanTarget = normalizeUsername(jobTargetUsername);
    const cleanTitle = jobTitleInput.trim().slice(0, 32);
    const numericWage = Math.max(0, Math.round(Number(jobWageInput || 0)));

    if (!cleanTarget) {
      setJobFormError('Informe o nome do personagem para atribuir o cargo.');
      return;
    }
    if (!cleanTitle) {
      setJobFormError('Informe o nome do cargo (ex: DJ Residente, Recepcionista).');
      return;
    }

    const matchedAcc =
      loadAccounts().find((a) => normalizeUsername(a.username) === cleanTarget) ??
      getAccountByIdOrUsername(undefined, cleanTarget);
    const matchedUser = users.find((u) => normalizeUsername(u.username) === cleanTarget);
    const resolvedUserId = matchedAcc?.id ?? matchedUser?.id ?? cleanTarget;
    const resolvedUsername = matchedAcc?.username ?? matchedUser?.username ?? jobTargetUsername.trim().replace(/^@+/, '');

    const currentList = [...(activeRoom.employees ?? [])];
    const existingIdx = currentList.findIndex(
      (emp) => normalizeUsername(emp.username) === cleanTarget,
    );
    const nextEntry = {
      userId: resolvedUserId,
      username: resolvedUsername,
      jobTitle: cleanTitle,
      wage: numericWage,
      period: jobPeriodInput,
      lastPaidAt: existingIdx >= 0 ? currentList[existingIdx].lastPaidAt : undefined,
    };

    if (existingIdx >= 0) {
      currentList[existingIdx] = nextEntry;
    } else {
      currentList.push(nextEntry);
    }

    const nextSnap = updateCustomRoomEmployees(activeRoom.id, currentList, channelRef.current);
    setSnapshot(nextSnap);
    setJobTargetUsername('');
    setJobTitleInput('');
    setJobPayFeedback(`Cargo "${cleanTitle}" atribuído a ${resolvedUsername} nesta sala.`);
    soundEngine.playPurchase();
  };

  const handleRemoveCustomJob = (empUsername: string) => {
    if (!activeRoom.isCustom || !isCustomOwner) return;
    const cleanTarget = normalizeUsername(empUsername);
    const nextList = (activeRoom.employees ?? []).filter(
      (emp) => normalizeUsername(emp.username) !== cleanTarget,
    );
    const nextSnap = updateCustomRoomEmployees(activeRoom.id, nextList, channelRef.current);
    setSnapshot(nextSnap);
    setJobPayFeedback(`Cargo de ${empUsername} removido desta sala.`);
    soundEngine.playModAction();
  };

  const handlePayEmployeeSalary = async (emp: NonNullable<RoomDef['employees']>[number]) => {
    if (!activeRoom.isCustom || !isCustomOwner) return;
    setJobFormError(null);
    setJobPayFeedback(null);

    if (emp.wage <= 0) {
      setJobFormError('Defina uma taxa de AM maior que 0 para realizar o pagamento.');
      return;
    }
    if (!isInfiniteAdminAccount(currentUser) && playerState.starcoins < emp.wage) {
      setJobFormError(`Saldo insuficiente (${playerState.starcoins.toLocaleString('pt-BR')} AM) para pagar ${emp.wage.toLocaleString('pt-BR')} AM.`);
      return;
    }

    if (!isBackendApiAvailable()) {
      const currentProg = loadPlayerProgress(currentUser.id, currentUser.avatarGender);
      const nextProg = {
        ...currentProg,
        starcoins: Math.max(0, currentProg.starcoins - emp.wage),
      };
      savePlayerProgress(currentUser.id, nextProg);
      const updatedEmployees = (activeRoom.employees || []).map((e) =>
        e.username === emp.username ? { ...e, lastPaidAt: Date.now() } : e,
      );
      const updatedSnap = updateCustomRoomEmployees(activeRoom.id, updatedEmployees, channelRef.current);
      setSnapshot(updatedSnap);
      setJobPayFeedback(
        `Salário de ${emp.wage.toLocaleString('pt-BR')} AM pago com sucesso para ${emp.username}!`,
      );
      soundEngine.playPurchase();
      return;
    }

    setPayingEmployeeKey(emp.username);
    const res = await resilientApiRequest<{
      ok?: boolean;
      error?: string;
      amountPaid?: number;
      employeeUsername?: string;
      roomsSnapshot?: SharedRoomsSnapshot;
    }>('/api/rooms/pay-employee', {
      method: 'POST',
      headers: { 'x-actor-id': currentUser.id },
      body: {
        roomId: activeRoom.id,
        ownerAccountId: currentUser.id,
        employeeUserId: emp.userId || emp.username,
        amount: emp.wage,
      },
      socketEvent: 'room:pay_employee',
      socketPayload: {
        roomId: activeRoom.id,
        ownerAccountId: currentUser.id,
        employeeUserId: emp.userId || emp.username,
        amount: emp.wage,
      },
    });
    setPayingEmployeeKey(null);

    if (!res.ok) {
      setJobFormError(res.error || 'Não foi possível pagar o salário em AM.');
      soundEngine.playModAction();
      return;
    }

    if (res.roomsSnapshot) {
      setSnapshot(res.roomsSnapshot);
    }
    setJobPayFeedback(
      `Salário de ${emp.wage.toLocaleString('pt-BR')} AM pago com sucesso para ${emp.username}!`,
    );
    soundEngine.playPurchase();
  };

  const handleAddOfficialSupport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCurrentRoomOfficial || !canManageOfficialRooms) return;
    setJobFormError(null);
    setJobPayFeedback(null);

    const cleanTarget = normalizeUsername(officialSupportInput);
    if (!cleanTarget) {
      setJobFormError('Informe o nome do jogador para nomear como Suporte Oficial.');
      return;
    }

    const matchedAcc =
      loadAccounts().find((a) => normalizeUsername(a.username) === cleanTarget) ??
      getAccountByIdOrUsername(undefined, cleanTarget);
    const matchedUser = users.find((u) => normalizeUsername(u.username) === cleanTarget);
    const resolvedUsername =
      matchedAcc?.username ??
      matchedUser?.username ??
      officialSupportInput.trim().replace(/^@+/, '');

    const targetRoomIds: RoomId[] =
      officialSupportScope === 'all'
        ? [
            'lounge_party',
            'lounge_party_es',
            'lounge_party_en',
            'ilha_brasil',
            'ilha_spanish',
            'ilha_english',
          ]
        : [activeRoom.id];

    for (const rid of targetRoomIds) {
      const targetRoom = allRooms.find((r) => r.id === rid);
      const prevSupport = targetRoom?.supportStaff ?? [];
      if (prevSupport.some((uname) => normalizeUsername(uname) === cleanTarget)) {
        continue;
      }
      const nextSupport = [...prevSupport, resolvedUsername];
      updateOfficialRoomSettings([rid], { supportStaff: nextSupport }, channelRef.current);
    }

    setSnapshot(readRoomsSnapshot());
    setOfficialSupportInput('');
    setJobPayFeedback(
      `${resolvedUsername} recebeu o cargo oficial Suporte (emblema S dourado brilhante).`,
    );
    soundEngine.playPurchase();
  };

  const handleRemoveOfficialSupport = (targetUsername: string) => {
    if (!isCurrentRoomOfficial || !canManageOfficialRooms) return;
    const cleanTarget = normalizeUsername(targetUsername);
    const targetRoomIds: RoomId[] =
      officialSupportScope === 'all'
        ? [
            'lounge_party',
            'lounge_party_es',
            'lounge_party_en',
            'ilha_brasil',
            'ilha_spanish',
            'ilha_english',
          ]
        : [activeRoom.id];

    for (const rid of targetRoomIds) {
      const targetRoom = allRooms.find((r) => r.id === rid);
      const nextSupport = (targetRoom?.supportStaff ?? []).filter(
        (uname) => normalizeUsername(uname) !== cleanTarget,
      );
      updateOfficialRoomSettings([rid], { supportStaff: nextSupport }, channelRef.current);
    }
    setSnapshot(readRoomsSnapshot());
    setJobPayFeedback(`Cargo Suporte removido de ${targetUsername}.`);
    soundEngine.playModAction();
  };

  const handlePropMoved = (propId: string, xPct: number, yPct: number) => {
    if (!canEditCurrentRoomProps) return;
    const currentProps = activeRoom.interactiveProps ? [...activeRoom.interactiveProps] : [];
    const idx = currentProps.findIndex((p) => p.id === propId);
    if (idx === -1) return;
    currentProps[idx] = {
      ...currentProps[idx],
      x: xPct,
      y: yPct,
      seatX: currentProps[idx].seatX !== undefined ? xPct : undefined,
      seatY: currentProps[idx].seatY !== undefined ? yPct : undefined,
    };

    if (isCurrentRoomOfficial && canManageOfficialRooms) {
      updateOfficialRoomSettings([activeRoom.id], { interactiveProps: currentProps }, channelRef.current);
    } else if (activeRoom.isCustom) {
      const nextSnap = updateCustomRoomProps(activeRoom.id, currentProps, channelRef.current);
      const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
      if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
    }
    setSnapshot(readRoomsSnapshot());
  };

  const handlePropRotated = (propId: string, rotationY: number) => {
    if (!canEditCurrentRoomProps) return;
    const currentProps = activeRoom.interactiveProps ? [...activeRoom.interactiveProps] : [];
    const idx = currentProps.findIndex((p) => p.id === propId);
    if (idx === -1) return;
    currentProps[idx] = {
      ...currentProps[idx],
      rotationY: ((rotationY % 360) + 360) % 360,
    };

    if (isCurrentRoomOfficial && canManageOfficialRooms) {
      updateOfficialRoomSettings([activeRoom.id], { interactiveProps: currentProps }, channelRef.current);
    } else if (activeRoom.isCustom) {
      const nextSnap = updateCustomRoomProps(activeRoom.id, currentProps, channelRef.current);
      const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
      if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
    }
    setSnapshot(readRoomsSnapshot());
  };

  const handlePropDeleted = (propId: string) => {
    if (!canEditCurrentRoomProps) return;
    const currentProps = (activeRoom.interactiveProps || []).filter((p) => p.id !== propId);
    if (isCurrentRoomOfficial && canManageOfficialRooms) {
      updateOfficialRoomSettings([activeRoom.id], { interactiveProps: currentProps }, channelRef.current);
    } else if (activeRoom.isCustom) {
      const nextSnap = updateCustomRoomProps(activeRoom.id, currentProps, channelRef.current);
      const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
      if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
    }
    setSnapshot(readRoomsSnapshot());
    if (selectedPropId === propId) {
      setSelectedPropId(null);
    }
    soundEngine.playModAction();
  };

  const handleSpawnFurnitureIntoRoom = (furniture: FurnitureDef) => {
    if (!canEditCurrentRoomProps) return;
    const newId = `prop_${furniture.id}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const isMusic = isMusicFurnitureDef(furniture);
    let kind: 'sofa' | 'table' | 'chair' | 'decor' = 'decor';
    const n = furniture.name.toLowerCase();
    if (!isMusic && furniture.category === 'Assentos') {
      kind = (n.includes('sofá') || n.includes('sofa') || n.includes('banco') || n.includes('poltrona')) ? 'sofa' : 'chair';
    } else if (furniture.category === 'Superfícies') {
      kind = 'table';
    }

    const spawnX = Math.round(Math.max(2, Math.min(98, myPos.x)));
    const spawnY = Math.round(Math.max(2, Math.min(98, myPos.y)));

    const newProp: RoomInteractiveProp = {
      id: newId,
      kind,
      label: furniture.name,
      furnitureId: furniture.id,
      templateId: furniture.templateId,
      isMusicPlayer: isMusic,
      x: spawnX,
      y: spawnY,
      rotationY: 0,
      seatX: kind === 'chair' || kind === 'sofa' ? spawnX : undefined,
      seatY: kind === 'chair' || kind === 'sofa' ? spawnY : undefined,
      primaryColor: furniture.swatchColor || '#8B5CF6',
      accentColor: furniture.accentColor || '#D4AF37',
      collisionRadius: kind === 'sofa' ? 7.5 : kind === 'table' ? 5.5 : 4.5,
    };

    const currentProps = activeRoom.interactiveProps ? [...activeRoom.interactiveProps] : [];
    currentProps.push(newProp);

    if (isCurrentRoomOfficial && canManageOfficialRooms) {
      updateOfficialRoomSettings([activeRoom.id], { interactiveProps: currentProps }, channelRef.current);
    } else if (activeRoom.isCustom) {
      const nextSnap = updateCustomRoomProps(activeRoom.id, currentProps, channelRef.current);
      const updatedRoom = nextSnap.customRooms.find((r) => r.id === activeRoom.id);
      if (updatedRoom) void publishCustomRoomRtdb(updatedRoom);
    }

    setSnapshot(readRoomsSnapshot());
    setSelectedPropId(newId);
    soundEngine.playPlaceFurniture();
  };

  const handleWardrobeToggleEquip = (item: ClothingItem) => {
    if (onToggleEquip) {
      onToggleEquip(item);
    }
    soundEngine.playEquip();
  };

  const handleApplyOfficialTheme = (
    theme: RoomBackdropTheme,
    thematicProps: RoomInteractiveProp[],
    applyProps: boolean = true,
  ) => {
    if (!canManageOfficialRooms) return;
    const targetRoomIds: RoomId[] =
      adminThemeScope === 'all'
        ? ['lounge_party', 'lounge_party_es', 'lounge_party_en']
        : [activeRoom.id];

    const patch: Partial<RoomDef> = {
      backdropTheme: theme,
      ...(applyProps ? { interactiveProps: thematicProps } : {}),
    };

    updateOfficialRoomSettings(targetRoomIds, patch, channelRef.current);
    setSnapshot(readRoomsSnapshot());
    setShowAdminThemeModal(false);
    soundEngine.playPurchase();
  };

  const handleResetOfficialProps = () => {
    if (!canManageOfficialRooms) return;
    const theme = activeRoom.backdropTheme;
    const defaultProps =
      theme === 'lounge_party_natal'
        ? LOUNGE_PARTY_NATAL_PROPS
        : theme === 'lounge_party_halloween'
          ? LOUNGE_PARTY_HALLOWEEN_PROPS
          : LOUNGE_PARTY_PROPS;

    updateOfficialRoomSettings([activeRoom.id], { interactiveProps: defaultProps }, channelRef.current);
    setSnapshot(readRoomsSnapshot());
    soundEngine.playPurchase();
  };

  const currentRoomDjTrack = snapshot.djTracksByRoom?.[activeRoomId];
  const hasActiveDjVideo = Boolean(currentRoomDjTrack?.videoId);
  const { firebaseUser } = useFirebase();

  useEffect(() => {
    if (hasExitedRoom || !firebaseUser || !activeRoomId) return;
    const unsub = subscribeRoomDjStateFromFirestore(activeRoomId, (firestoreTrack, meta) => {
      if (firestoreTrack) {
        const localTrack = snapshot.djTracksByRoom?.[activeRoomId];
        if (!localTrack || localTrack.videoId !== firestoreTrack.videoId || Math.abs(localTrack.startedAt - firestoreTrack.startedAt) > 4000) {
          const nextSnap = setRoomDjTrack(activeRoomId, firestoreTrack, channelRef.current);
          setSnapshot(nextSnap);
        }
      } else if (meta?.docExists) {
        const localTrack = snapshot.djTracksByRoom?.[activeRoomId];
        if (localTrack) {
          const nextSnap = clearRoomDjTrack(activeRoomId, channelRef.current);
          setSnapshot(nextSnap);
        }
      }
    });
    return () => {
      unsub();
    };
  }, [hasExitedRoom, firebaseUser, activeRoomId]);

  // Controlador oficial YouTube IFrame API (DJMediaSyncController) montado enquanto o usuário estiver dentro de uma sala
  useEffect(() => {
    if (hasExitedRoom) return;
    const host = djAudioHostRef.current;
    if (!host) return;
    const controller = new DJMediaSyncController();
    controller.setOnStatusChange((status) => {
      setDjPlaybackStatus(status);
    });
    djControllerRef.current = controller;
    void controller.mount(host).catch(() => undefined);

    return () => {
      controller.setOnStatusChange(undefined);
      controller.destroy();
      djControllerRef.current = null;
    };
  }, [hasExitedRoom]);

  // Atenuação sonora espacial suave baseada na distância do jogador até a Cabine de DJ
  useEffect(() => {
    const controller = djControllerRef.current;
    if (!controller || hasExitedRoom) return;
    const boothX = stageViewMode === '3d' ? 50 : 84;
    const boothY = stageViewMode === '3d' ? 28 : 64;
    const dist = Math.hypot(myPos.x - boothX, myPos.y - boothY);
    const spatialGain = Math.max(0.6, Math.min(1, 1.04 - dist / 165));
    controller.setSpatialGain(spatialGain);
  }, [myPos.x, myPos.y, stageViewMode, hasExitedRoom]);

  useEffect(() => {
    const controller = djControllerRef.current;
    if (!controller || hasExitedRoom) return;
    controller.setMuted(isDjAudioMuted);
    controller.setVolume(djVolume);
    if (currentRoomDjTrack?.videoId) {
      controller.syncTrack({
        video_id: currentRoomDjTrack.videoId,
        started_at: currentRoomDjTrack.startedAt,
        is_playing: currentRoomDjTrack.isPlaying,
      });
    } else {
      controller.syncTrack(null);
    }
  }, [
    currentRoomDjTrack?.videoId,
    currentRoomDjTrack?.startedAt,
    currentRoomDjTrack?.isPlaying,
    isDjAudioMuted,
    djVolume,
    hasExitedRoom,
  ]);

  const syncDjScreenBoxStyle = (
    rect: ProjectedDjScreenRect | null = djProjectedRectRef.current,
  ) => {
    const frameEl = djScreenFrameRef.current;
    if (!frameEl) return;

    if (!hasActiveDjVideo) {
      frameEl.style.left = '-9999px';
      frameEl.style.right = 'auto';
      frameEl.style.top = '0px';
      frameEl.style.width = '240px';
      frameEl.style.height = '135px';
      frameEl.style.opacity = '0';
      frameEl.style.pointerEvents = 'none';
      return;
    }

    frameEl.style.opacity = '1';
    frameEl.style.pointerEvents = 'auto';

    if (stageViewMode === '2d' || djScreenDockMode === 'corner') {
      frameEl.style.left = 'auto';
      frameEl.style.right = '14px';
      frameEl.style.top = '14px';
      frameEl.style.width = stageViewMode === '2d' ? '272px' : '256px';
      frameEl.style.height = stageViewMode === '2d' ? '153px' : '144px';
      return;
    }

    if (rect && rect.visible) {
      frameEl.style.left = `${Math.round(rect.left)}px`;
      frameEl.style.top = `${Math.round(rect.top)}px`;
      frameEl.style.right = 'auto';
      frameEl.style.width = `${Math.round(rect.width)}px`;
      frameEl.style.height = `${Math.round(rect.height)}px`;
    } else {
      frameEl.style.left = 'auto';
      frameEl.style.right = '12px';
      frameEl.style.top = '12px';
      frameEl.style.width = '240px';
      frameEl.style.height = '135px';
    }
  };

  useEffect(() => {
    syncDjScreenBoxStyle(djProjectedRectRef.current);
  }, [hasActiveDjVideo, stageViewMode, djScreenDockMode]);

  const applyProjectedDjScreen = (rect: ProjectedDjScreenRect | null) => {
    djProjectedRectRef.current = rect;
    if (!hasActiveDjVideo || stageViewMode !== '3d' || djScreenDockMode !== 'booth') {
      return;
    }
    syncDjScreenBoxStyle(rect);
  };

  // Motor Gráfico StarlightEngine (60 FPS FXPipeline: Iluminação Ambiente, Partículas & Pulsos DJ)
  useEffect(() => {
    if (hasExitedRoom) return;
    const canvas = starlightCanvasRef.current;
    if (!canvas) return;
    const engine = new StarlightEngine(canvas, {
      logicalWidth: 1000,
      logicalHeight: 625,
      mode: 'fx_overlay',
    });
    engine.setLocalPlayerId(clientId);
    engine.start();
    starlightEngineRef.current = engine;

    return () => {
      engine.destroy();
      starlightEngineRef.current = null;
    };
  }, [clientId, hasExitedRoom]);

  useEffect(() => {
    const engine = starlightEngineRef.current;
    if (!engine) return;
    engine.setRoomBackdropTheme(activeRoom.backdropTheme);
    engine.syncDjTrack(currentRoomDjTrack);
    engine.syncPresences(avatarsInRoom);
  }, [activeRoom.backdropTheme, currentRoomDjTrack, avatarsInRoom]);

  const handlePlayDjTrack = (newTrack: RoomDjTrack) => {
    soundEngine.playEquip();
    if (isDjAudioMuted) setIsDjAudioMuted(false);
    djControllerRef.current?.unlockAudio();
    const nextSnap = setRoomDjTrack(activeRoomId, newTrack, channelRef.current);
    setSnapshot(nextSnap);
    void publishRoomDjTrackRtdb(activeRoomId, newTrack);
    void syncRoomDjStateToFirestore(activeRoomId, newTrack).catch(() => undefined);

    const djMsg = {
      id: `msg_dj_${Date.now()}`,
      roomId: activeRoomId,
      senderUsername: 'Cabine de DJ 🎧',
      senderRole: 'system' as const,
      text: `🎶 Nova música tocando: "${newTrack.title}" (selecionada por ${newTrack.addedBy})`,
      createdAt: Date.now(),
    };
    const noticeSnap = appendRoomMessage(
      activeRoomId,
      djMsg,
      null,
      channelRef.current,
    );
    setSnapshot(noticeSnap);
    void publishRoomChatMessage(activeRoomId, djMsg);
  };

  const handleAddToDjQueue = (item: RoomDjQueuedTrack) => {
    soundEngine.playEquip();
    if (!currentRoomDjTrack) {
      handlePlayDjTrack({
        videoId: item.videoId,
        youtubeUrl: item.youtubeUrl,
        title: item.title,
        addedBy: item.addedBy,
        startedAt: Date.now(),
        isPlaying: true,
        queue: [],
      });
      return;
    }
    const nextQueue = [...(currentRoomDjTrack.queue ?? []), item];
    const nextTrack = { ...currentRoomDjTrack, queue: nextQueue };
    const nextSnap = setRoomDjTrack(
      activeRoomId,
      nextTrack,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void publishRoomDjTrackRtdb(activeRoomId, nextTrack);
    void syncRoomDjStateToFirestore(activeRoomId, nextTrack).catch(() => undefined);
  };

  const handleRemoveFromDjQueue = (queueItemId: string) => {
    if (!currentRoomDjTrack) return;
    const nextQueue = (currentRoomDjTrack.queue ?? []).filter(
      (q) => q.id !== queueItemId,
    );
    const nextTrack = { ...currentRoomDjTrack, queue: nextQueue };
    const nextSnap = setRoomDjTrack(
      activeRoomId,
      nextTrack,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void publishRoomDjTrackRtdb(activeRoomId, nextTrack);
    void syncRoomDjStateToFirestore(activeRoomId, nextTrack).catch(() => undefined);
  };

  const handlePlayNextFromDjQueue = () => {
    const queue = currentRoomDjTrack?.queue ?? [];
    if (queue.length === 0) return;
    const [nextItem, ...rest] = queue;
    handlePlayDjTrack({
      videoId: nextItem.videoId,
      youtubeUrl: nextItem.youtubeUrl,
      title: nextItem.title,
      addedBy: nextItem.addedBy,
      startedAt: Date.now(),
      isPlaying: true,
      queue: rest,
    });
  };

  useEffect(() => {
    const controller = djControllerRef.current;
    if (!controller) return;
    controller.setOnEnded(() => {
      const q = currentRoomDjTrack?.queue ?? [];
      if (q.length > 0) {
        const [nextItem, ...rest] = q;
        const nextTrack = {
          videoId: nextItem.videoId,
          youtubeUrl: nextItem.youtubeUrl,
          title: nextItem.title,
          addedBy: nextItem.addedBy,
          startedAt: Date.now(),
          isPlaying: true,
          queue: rest,
        };
        const nextSnap = setRoomDjTrack(
          activeRoomId,
          nextTrack,
          channelRef.current,
        );
        setSnapshot(nextSnap);
        void publishRoomDjTrackRtdb(activeRoomId, nextTrack);
        void syncRoomDjStateToFirestore(activeRoomId, nextTrack).catch(() => undefined);
      } else if (currentRoomDjTrack?.isPlaying) {
        controller.syncTrack({
          video_id: currentRoomDjTrack.videoId,
          started_at: Date.now(),
          is_playing: true,
        });
      }
    });
    return () => controller.setOnEnded(undefined);
  }, [activeRoomId, currentRoomDjTrack]);

  const handleStopDjTrack = () => {
    soundEngine.playModAction();
    const nextSnap = clearRoomDjTrack(activeRoomId, channelRef.current);
    setSnapshot(nextSnap);
    void publishRoomDjTrackRtdb(activeRoomId, null);
    void syncRoomDjStateToFirestore(activeRoomId, null).catch(() => undefined);

    const stopMsg = {
      id: `msg_dj_stop_${Date.now()}`,
      roomId: activeRoomId,
      senderUsername: 'Cabine de DJ 🎧',
      senderRole: 'system' as const,
      text: `⏹️ A música da sala foi pausada por ${currentUser.username}.`,
      createdAt: Date.now(),
    };
    const noticeSnap = appendRoomMessage(
      activeRoomId,
      stopMsg,
      null,
      channelRef.current,
    );
    setSnapshot(noticeSnap);
    void publishRoomChatMessage(activeRoomId, stopMsg);
  };

  const walkAvatarToTarget = (
    rawTargetX: number,
    rawTargetY: number,
    sitOnArrival: boolean,
    forceSprint = false,
  ) => {
    const { x: targetX, y: targetY } = resolveWalkablePoint(
      rawTargetX,
      rawTargetY,
      sitOnArrival,
    );

    setClickMarker({ x: targetX, y: targetY });
    starlightEngineRef.current?.emitSparkleAtPercent(targetX, targetY, 10);
    if (clickMarkerTimerRef.current !== null) {
      window.clearTimeout(clickMarkerTimerRef.current);
    }
    clickMarkerTimerRef.current = window.setTimeout(() => setClickMarker(null), 650);

    const startPos = myPosRef.current;
    const dx = targetX - startPos.x;
    const dy = targetY - startPos.y;
    const dist = Math.hypot(dx, dy);

    const nextFacing: 'left' | 'right' =
      Math.abs(dx) > 0.6 ? (dx < 0 ? 'left' : 'right') : startPos.facing;
    const dxWorld = (dx / 50) * 7.55;
    const dzWorld = (dy / 50) * 5.05;
    const targetRotY =
      Math.hypot(dxWorld, dzWorld) > 0.001
        ? Number(Math.atan2(dxWorld, dzWorld).toFixed(3))
        : startPos.rotY;

    cancelWalkAnimation();
    setIsMySeated(false);
    if (activeDanceIdRef.current) {
      handleClearDance();
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (dist < 0.8 || prefersReducedMotion) {
      setMyPos({
        x: targetX,
        y: targetY,
        facing: nextFacing,
        rotY: sitOnArrival ? 0 : targetRotY,
      });
      setIsMySeated(sitOnArrival);
      setIsMySprinting(false);
      return;
    }

    const useSprint = forceSprint || sprintToggleRef.current;
    const durationMs = useSprint
      ? Math.max(160, Math.min(1150, dist * 14))
      : Math.max(240, Math.min(1850, dist * 25));
    const startTime = performance.now();
    setIsMyWalking(true);
    setIsMySprinting(useSprint);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - t) * (1 - t);
      const curX = Number((startPos.x + dx * eased).toFixed(2));
      const curY = Number((startPos.y + dy * eased).toFixed(2));

      setMyPos({ x: curX, y: curY, facing: nextFacing, rotY: targetRotY });

      if (t < 1) {
        walkRafRef.current = window.requestAnimationFrame(step);
      } else {
        walkRafRef.current = null;
        setMyPos({
          x: targetX,
          y: targetY,
          facing: nextFacing,
          rotY: sitOnArrival ? 0 : targetRotY,
        });
        setIsMyWalking(false);
        setIsMySprinting(false);
        setIsMySeated(sitOnArrival);
      }
    };

    walkRafRef.current = window.requestAnimationFrame(step);
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * 100;
    const clickY = ((e.clientY - rect.top) / rect.height) * 100;
    walkAvatarToTarget(clickX, clickY, false, e.detail >= 2 || e.shiftKey);
  };

  const handlePropClick = (prop: RoomInteractiveProp, e: React.MouseEvent) => {
    e.stopPropagation();
    soundEngine.playEquip();
    if (isMusicRoomProp(prop)) {
      walkAvatarToTarget(prop.x, prop.y + (prop.collisionRadius ?? 6.5) + 1.5, false);
      setShowDjModal(true);
      return;
    }
    if (prop.kind === 'chair' || prop.kind === 'sofa') {
      walkAvatarToTarget(prop.seatX ?? prop.x, prop.seatY ?? prop.y, true);
    } else {
      walkAvatarToTarget(prop.x, prop.y + (prop.collisionRadius ?? 6.5) + 1.5, false);
    }
  };

  const activeSentinelBot = getSentinelAiBotForServer(activeRoomServer);
  const roomMessages = useMemo(() => {
    const byId = new Map<string, RoomChatMessage>();
    for (const m of snapshot.messagesByRoom[activeRoomId] ?? []) {
      if (m?.id) byId.set(m.id, m);
    }
    for (const m of rtdbMessagesByRoom[activeRoomId] ?? []) {
      if (m?.id) byId.set(m.id, m);
    }
    return Array.from(byId.values())
      .sort((a, b) => {
        if ((a.createdAt || 0) !== (b.createdAt || 0)) {
          return (a.createdAt || 0) - (b.createdAt || 0);
        }
        return a.id.localeCompare(b.id);
      })
      .slice(-80);
  }, [snapshot.messagesByRoom, rtdbMessagesByRoom, activeRoomId]);
  const myMuteEntry = mutedUsers?.[normalizeUsername(currentUser.username)];
  const myMutedUntil =
    myMuteEntry && myMuteEntry.until > nowTs ? myMuteEntry.until : null;

  const handleSendChatMessage = (
    text: string,
  ): { blocked: boolean; reason?: string; messageId?: string } => {
    if (myMutedUntil && myMutedUntil > Date.now()) {
      return {
        blocked: true,
        reason: `Você está silenciada temporariamente (${myMuteEntry?.reason ?? 'Reincidência no chat'}).`,
      };
    }

    const isSenderStaff =
      isPrimaryAdmin ||
      Boolean(currentUser.isPrimaryOwner) ||
      currentUser.role === 'admin' ||
      Boolean(currentUser.staffRoleTier);

    // Vigilância progressiva em tempo real do Bot Sentinela (Advertência -> Mute 5 min -> Ban)
    if (!isSenderStaff) {
      const priorWarnings =
        warningCounts?.[normalizeUsername(currentUser.username)] ?? 0;
      const sentinelCheck = evaluateMessageWithSentinelBot({
        text,
        roomServer: activeRoomServer,
        senderUsername: currentUser.username,
        bannedWords,
        recentRoomMessages: roomMessages,
        priorWarnings,
      });

      if (
        sentinelCheck.triggered &&
        sentinelCheck.bot &&
        sentinelCheck.publicChatNotice &&
        sentinelCheck.action !== 'none'
      ) {
        soundEngine.playModAction();
        const modNoticeMsg: RoomChatMessage = {
          id: `msg_bot_mod_${Date.now()}`,
          roomId: activeRoomId,
          senderUsername: sentinelCheck.bot.username,
          senderRole: 'admin',
          senderStaffTier: sentinelCheck.bot.staffRoleTier,
          senderIsVip: Boolean(sentinelCheck.bot.isVip),
          text: sentinelCheck.publicChatNotice,
          createdAt: Date.now(),
        };
        const noticeSnap = appendRoomMessage(
          activeRoomId,
          modNoticeMsg,
          null,
          channelRef.current,
        );
        setSnapshot(noticeSnap);
        void publishRoomChatMessage(activeRoomId, modNoticeMsg);

        onSentinelModerationAction({
          bot: sentinelCheck.bot,
          action: sentinelCheck.action,
          targetUsername: currentUser.username,
          reason:
            sentinelCheck.reason ??
            `Violação detectada automaticamente pelo Moderador (${activeRoomServer})`,
          server: activeRoomServer,
          muteUntil: sentinelCheck.muteUntil,
          roomId: activeRoomId,
        });

        return {
          blocked: true,
          reason: sentinelCheck.publicChatNotice,
        };
      }

      const wordCheck = checkChatModeration(text, bannedWords);
      if (wordCheck.blocked) {
        return {
          blocked: true,
          reason: `Mensagem bloqueada pelo filtro de moderação (termo não permitido: "${wordCheck.matchedWord}").`,
        };
      }
    }

    const nowTime = Date.now();
    const messageId = `msg_${nowTime}_${Math.random().toString(36).slice(2, 5)}`;
    myLastSpeechRef.current = { text, at: nowTime };

    const chatMessagePayload = {
      id: messageId,
      roomId: activeRoomId,
      senderUsername: currentUser.username,
      senderRole: currentUser.role,
      senderStaffTier: currentUser.staffRoleTier,
      senderIsVip: isVipAccount(currentUser),
      text,
      createdAt: nowTime,
      senderAvatar: {
        equipped: playerState.equipped,
        skinTone: playerState.skinTone,
        avatarGender: playerState.avatarGender,
        customAvatarUrl: playerState.customAvatarUrl,
        avatarDisplayMode: playerState.avatarDisplayMode,
      },
    };

    soundEngine.playEquip();
    let nextSnap = appendRoomMessage(
      activeRoomId,
      chatMessagePayload,
      clientId,
      channelRef.current,
    );

    if (nextSnap.presences[clientId]) {
      nextSnap = {
        ...nextSnap,
        presences: {
          ...nextSnap.presences,
          [clientId]: {
            ...nextSnap.presences[clientId],
            lastMessage: text,
            lastMessageAt: nowTime,
          },
        },
      };
    }

    setSnapshot(nextSnap);
    void publishRoomChatMessage(activeRoomId, chatMessagePayload);
    void publishRoomPlayerPresence(activeRoomId, buildMyPresence());
    return { blocked: false, messageId };
  };

  const applyRoomBanToTarget = (
    targetUsername: string,
    reason?: string,
  ): { ok: true } | { ok: false; error: string } => {
    const targetNormalized = normalizeUsername(targetUsername);
    if (targetNormalized === normalizeUsername(currentUser.username)) {
      return { ok: false, error: 'Você não pode banir a própria conta.' };
    }

    const targetAccount = getAccountByIdOrUsername(undefined, targetNormalized);
    const targetMockUser = users.find(
      (u) => normalizeUsername(u.username) === targetNormalized,
    );

    if (!targetMockUser && !targetAccount) {
      return {
        ok: false,
        error: `Usuário "${targetNormalized}" não encontrado na comunidade.`,
      };
    }

    const targetIsStaffOrOwner =
      Boolean(targetAccount?.isPrimaryOwner) ||
      Boolean(targetMockUser?.isPrimaryOwner) ||
      targetAccount?.role === 'admin' ||
      targetMockUser?.role === 'admin';

    if (targetIsStaffOrOwner && !isPrimaryAdmin) {
      return {
        ok: false,
        error: 'Moderadores não têm permissão para banir outros integrantes da Staff.',
      };
    }

    const targetServer: ServerRegion =
      targetMockUser?.serverRegion ??
      targetAccount?.serverRegion ??
      inferServerRegionFromCountry(targetMockUser?.countryCode);
    const isPresentInCurrentServerRoom = avatarsInRoom.some(
      (a) => normalizeUsername(a.username) === targetNormalized,
    );

    if (
      !isPrimaryAdmin &&
      modServer !== null &&
      targetServer !== modServer &&
      !(activeRoomServer === modServer && isPresentInCurrentServerRoom)
    ) {
      return {
        ok: false,
        error: `Jurisdição restrita: ${targetNormalized} pertence ao Servidor ${targetServer}, fora do seu Servidor ${modServer}.`,
      };
    }

    const banResult = onStaffBanUsername(
      targetNormalized,
      reason?.trim() || `Banimento aplicado no Servidor ${activeRoomServer}`,
      activeRoomServer,
    );
    if (!banResult.ok) {
      return { ok: false, error: banResult.error ?? 'Não foi possível aplicar o banimento.' };
    }

    const banNoticeMsg: RoomChatMessage = {
      id: `msg_ban_${Date.now()}`,
      roomId: activeRoomId,
      senderUsername: `Moderação (${activeRoomServer})`,
      senderRole: 'system',
      text: `${targetNormalized} foi suspensa no Servidor ${activeRoomServer} por ${currentUser.username}.`,
      createdAt: Date.now(),
    };
    const nextSnap = appendRoomMessage(
      activeRoomId,
      banNoticeMsg,
      null,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void publishRoomChatMessage(activeRoomId, banNoticeMsg);
    return { ok: true };
  };

  const handleStaffCommand = (commandText: string): string | null => {
    const parts = commandText.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();

    if (cmd === '/report') {
      const target = parts[1];
      if (!target) {
        return 'Uso correto: /report usuario [motivo]';
      }
      const reason = parts.slice(2).join(' ').trim() || 'Conduta imprópria reportada';
      soundEngine.playModAction();
      const res = handleRoomReportWithModBot({
        reporter: currentUser.username,
        target,
        reason,
        server: activeRoomServer,
        roomId: activeRoomId,
      });
      const reportNoticeMsg: RoomChatMessage = {
        id: `msg_rep_${Date.now()}`,
        roomId: activeRoomId,
        senderUsername: `Moderação (${activeRoomServer})`,
        senderRole: 'system',
        text: res.publicChatNotice,
        createdAt: Date.now(),
      };
      const nextSnap = appendRoomMessage(
        activeRoomId,
        reportNoticeMsg,
        null,
        channelRef.current,
      );
      setSnapshot(nextSnap);
      void publishRoomChatMessage(activeRoomId, reportNoticeMsg);
      onReportFiled?.();
      return null;
    }

    if (cmd === '/ajuda') {
      if (chatModCapability === 'admin') {
        return 'Comandos Administrador Geral: /aviso <texto>, /evento <texto>, /ban usuario [motivo], /limpar, /report usuario motivo';
      }
      if (chatModCapability === 'ban_only') {
        return `Comandos Moderador (${activeRoomServer}): /ban usuario [motivo], /report usuario motivo`;
      }
      return 'Comando disponível: /report usuario [motivo]';
    }

    if (!hasRoomModJurisdiction) {
      return `Sem permissão de moderação neste servidor (${activeRoomServer}). Use /report usuario motivo.`;
    }

    if (cmd === '/limpar') {
      if (chatModCapability !== 'admin') {
        return 'Permissão restrita: apenas o Administrador Geral pode limpar o histórico do chat.';
      }
      soundEngine.playModAction();
      const cleared = clearRoomMessages(activeRoomId, channelRef.current);
      setSnapshot(cleared);
      setRtdbMessagesByRoom((prev) => ({ ...prev, [activeRoomId]: [] }));
      void clearRoomChatMessagesRtdb(activeRoomId);
      void clearRoomMessagesInFirestore(activeRoomId).catch(() => {});
      return null;
    }

    if (cmd === '/aviso' || cmd === '/evento') {
      if (chatModCapability !== 'admin') {
        return 'Permissão restrita: apenas o Administrador Geral pode publicar avisos e eventos.';
      }
      const noticeText = parts.slice(1).join(' ').trim();
      if (!noticeText) {
        return `Uso correto: ${cmd} <mensagem>`;
      }
      if (cmd === '/aviso' && isPrimaryAdmin) {
        onStaffNotice(noticeText);
      }
      onUpdateServerNotice?.(activeRoomServer, noticeText);
      const sysId = `msg_sys_${Date.now()}`;
      const sysSender =
        cmd === '/evento'
          ? `Evento (${activeRoomServer})`
          : `Comunicado (${activeRoomServer})`;
      const sysText = `Publicado por ${currentUser.displayName || currentUser.username}: "${noticeText}"`.slice(
        0,
        180,
      );
      const sysMessage = {
        id: sysId,
        roomId: activeRoomId,
        senderUsername: sysSender,
        senderRole: 'system' as const,
        text: sysText,
        createdAt: Date.now(),
      };
      const nextSnap = appendRoomMessage(
        activeRoomId,
        sysMessage,
        null,
        channelRef.current,
      );
      setSnapshot(nextSnap);
      void publishRoomChatMessage(activeRoomId, sysMessage);
      void sendRoomMessageToFirestore({
        id: sysId,
        roomId: activeRoomId,
        senderUsername: sysSender,
        senderRole: 'system',
        isVip: false,
        text: sysText,
      }).catch(() => {});
      return null;
    }

    if (cmd === '/ban') {
      if (!hasRoomModJurisdiction) {
        return 'Permissão restrita: apenas Moderadores do servidor e Administrador Geral podem aplicar banimentos.';
      }
      const rawTarget = parts[1];
      if (!rawTarget) {
        return 'Uso correto: /ban usuario [motivo opcional]';
      }
      const reason =
        parts.slice(2).join(' ').trim() ||
        `Banimento aplicado no chat (${activeRoomServer})`;
      const res = applyRoomBanToTarget(rawTarget, reason);
      return res.ok ? null : res.error;
    }

    return `Comando desconhecido (${cmd}). Digite /ajuda para ver os comandos liberados.`;
  };

  return (
    <div className="space-y-6">
      {/* Alerta caso o usuário seja expulso ou a sala seja encerrada */}
      {roomAlert && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C] flex items-center justify-between gap-3"
        >
          <span>{roomAlert}</span>
          <button
            type="button"
            onClick={() => setRoomAlert(null)}
            className="text-[#B91C1C] hover:underline shrink-0 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 1. Seletor de Salas Globais (Lobby) + Botão Criar Nova Sala */}
      <section className="bg-white border border-[#E6E0D8] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFEAE3]">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1C1917] tracking-tight">
              Lobby de Salas Globais
            </h2>
            <p className="text-xs text-[#6B645D] mt-0.5">
              Entre em um ambiente existente ou crie sua própria sala pública ou privada com painel de dono
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#44403C] font-mono-num">
              <Users className="w-4 h-4 text-[#C8235D]" />
              {totalOnlineAvatars} avatares online
            </span>

            {!hasExitedRoom && (
              <button
                type="button"
                onClick={handleExitRoom}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Sair da sala pública atual e permanecer fora das salas"
              >
                <LogOut className="w-4 h-4" />
                Sair
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setNewRoomServer(activeServer);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Criar Nova Sala
            </button>
          </div>
        </div>

        {/* Seletor de Servidor Regional (BR, ES, EN) */}
        <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['BR', 'ES', 'EN'] as ServerRegion[]).map((srv) => {
              const srvMeta = SERVER_REGION_META[srv];
              const isSelectedServer = activeServer === srv;
              const isMyModServer = modServer === srv;
              return (
                <button
                  key={srv}
                  type="button"
                  onClick={() => setActiveServer(srv)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                    isSelectedServer
                      ? 'bg-[#1C1917] text-white border-[#1C1917]'
                      : 'bg-[#FAF8F5] text-[#44403C] border-[#E6E0D8] hover:bg-white hover:border-[#C7BEB2]'
                  }`}
                >
                  <span className="text-base leading-none">{srvMeta.flagEmoji}</span>
                  <span>{srvMeta.label}</span>
                  <span className="font-mono-num text-[11px] opacity-80">
                    ({serverAvatarCounts[srv]})
                  </span>
                  {isMyModServer && (
                    <span className="text-[10px] font-bold text-[#C8235D] bg-[#FCE8EF] px-1.5 py-0.5 rounded">
                      Seu Servidor
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-[#6B645D] flex items-center gap-1.5">
            <span className="text-sm">{SERVER_REGION_META[activeServer].flagEmoji}</span>
            <span>{SERVER_REGION_META[activeServer].description}</span>
          </span>
        </div>

        {/* Filtros rápidos do Lobby */}
        {snapshot.customRooms.some((r) => (r.serverRegion ?? 'BR') === activeServer) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-3">
            {(
              [
                { id: 'todas', label: 'Todas' },
                { id: 'public', label: 'Públicas' },
                { id: 'private', label: 'Privadas' },
                { id: 'minhas', label: 'Minhas Salas' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setLobbyFilter(f.id)}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  lobbyFilter === f.id
                    ? 'bg-[#1C1917] text-white'
                    : 'bg-[#F5F2EC] text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {filteredLobbyRooms.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#6B645D]">
            Nenhuma sala encontrada neste filtro. Clique em <strong>Criar Nova Sala</strong> para abrir seu próprio ambiente!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
            {filteredLobbyRooms.map((room) => {
              const isSelected = !hasExitedRoom && room.id === activeRoomId;
              const count = roomCounts[room.id] ?? 0;
              const roomSrv = room.serverRegion ?? 'BR';
              const srvMeta = SERVER_REGION_META[roomSrv];
              const isOfficial =
                Boolean(room.isOfficial) ||
                room.id === 'lounge_party' ||
                room.id === 'lounge_party_es' ||
                room.id === 'lounge_party_en' ||
                room.id === 'ilha_brasil' ||
                room.id === 'ilha_spanish' ||
                room.id === 'ilha_english';
              const creatorDisplayName = isOfficial
                ? 'Nocturne Vale Club'
                : room.creatorUsername || 'Avatar';

              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => handleSelectRoom(room)}
                  className={`text-left rounded-xl border p-4 transition-all cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'border-[#C8235D] bg-[#C8235D]/[0.04]'
                      : isOfficial
                        ? 'border-amber-400/80 bg-gradient-to-br from-amber-50/40 via-white to-amber-50/20 hover:border-amber-500'
                        : 'border-[#E6E0D8] bg-[#FAF8F5] hover:border-[#C7BEB2] hover:bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="text-base leading-none shrink-0"
                          title={`Servidor: ${srvMeta.countryName}`}
                        >
                          {srvMeta.flagEmoji}
                        </span>
                        <h3 className="text-sm font-bold text-[#1C1917] inline-flex items-center gap-1.5 truncate">
                          {room.visibility === 'private' ? (
                            <Lock className="w-3.5 h-3.5 text-[#C8235D] shrink-0" />
                          ) : (
                            <Globe className="w-3.5 h-3.5 text-[#6B645D] shrink-0" />
                          )}
                          <span className="truncate">{room.name}</span>
                        </h3>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isOfficial && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 border border-amber-500/40 text-[10px] font-bold shadow-2xs">
                            <Crown className="w-3 h-3 text-amber-600" />
                            Oficial
                          </span>
                        )}
                        <span className="font-mono-num text-xs font-semibold text-[#C8235D] shrink-0">
                          {count} {count === 1 ? 'avatar' : 'avatares'}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#6B645D] mt-1.5 leading-relaxed line-clamp-2">
                      {room.subtitle}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-[#EFEAE3] flex items-center justify-between text-xs gap-2">
                    <span
                      className={`font-semibold inline-flex items-center gap-1 ${
                        isSelected ? 'text-[#C8235D]' : 'text-[#44403C]'
                      }`}
                    >
                      <DoorOpen className="w-3.5 h-3.5" />
                      {isSelected
                        ? 'Você está aqui'
                        : room.visibility === 'private'
                          ? 'Privada · Senha'
                          : 'Entrar na sala'}
                    </span>
                    <span className="text-[11px] text-[#78716C] truncate inline-flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#E6E0D8] text-[10px] font-mono font-semibold text-[#44403C] inline-flex items-center gap-1">
                        <span>{srvMeta.flagEmoji}</span>
                        <span>{roomSrv}</span>
                      </span>
                      <span className="truncate font-medium text-[#44403C]">
                        Criada por {creatorDisplayName}
                      </span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Criar Nova Sala Própria */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Criar Nova Sala"
        >
          <div className="bg-white border border-[#E6E0D8] rounded-xl max-w-2xl w-full p-6 shadow-xl my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFEAE3]">
              <div>
                <h3 className="font-display text-2xl font-bold text-[#1C1917]">
                  Criar Nova Sala
                </h3>
                <p className="text-xs text-[#6B645D] mt-0.5">
                  Você receberá privilégios de Dono da Sala para moderar, definir avisos e fechar o ambiente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-[#6B645D] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoomSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">Nome da sala</span>
                  <input
                    type="text"
                    required
                    maxLength={38}
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="Ex: Quarto Cozy da Sofia"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Aviso inicial da sala (opcional)
                  </span>
                  <input
                    type="text"
                    maxLength={100}
                    value={newRoomNotice}
                    onChange={(e) => setNewRoomNotice(e.target.value)}
                    placeholder="Ex: Tema do desfile hoje: Vintage!"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Descrição / Tema
                  </span>
                  <input
                    type="text"
                    maxLength={90}
                    value={newRoomSubtitle}
                    onChange={(e) => setNewRoomSubtitle(e.target.value)}
                    placeholder="Ex: Encontro para montar looks e bater papo"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Servidor Regional da Sala
                  </span>
                  <select
                    value={newRoomServer}
                    onChange={(e) => setNewRoomServer(e.target.value as ServerRegion)}
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  >
                    <option value="BR">🇧🇷 Servidor Brasileiro (BR)</option>
                    <option value="ES">🇪🇸 Servidor Español (ES)</option>
                    <option value="EN">🇺🇸 English Server (EN)</option>
                  </select>
                </label>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#44403C] mb-1.5">
                  Modelos de Sala Desbloqueados (Comuns & Adquiridos)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {unlockedCreateBackdrops.map((themeKey) => {
                    const meta = BACKDROP_META[themeKey];
                    const selected = newRoomBackdrop === themeKey;
                    return (
                      <button
                        key={themeKey}
                        type="button"
                        onClick={() => setNewRoomBackdrop(themeKey)}
                        className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#C8235D] bg-[#C8235D]/[0.06] text-[#1C1917]'
                            : 'border-[#E6E0D8] bg-[#FAF8F5] text-[#57534E] hover:border-[#C7BEB2]'
                        }`}
                      >
                        <div className="h-14 relative rounded overflow-hidden border border-[#E6E0D8] mb-1.5 bg-[#1D162B]">
                          <ThreeRoomThumbnail theme={themeKey} alt={meta.label} className="w-full h-full object-cover" />
                        </div>
                        <p className="text-xs font-semibold text-[#1C1917] leading-tight">
                          {meta.label}
                        </p>
                        <p className="text-[10px] text-[#6B645D] mt-0.5 line-clamp-1">
                          {meta.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {lockedStarplazaRooms.length > 0 && (
                  <div className="mt-3 p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#57534E]">
                        Modelos Exclusivos na Starplaza ({lockedStarplazaRooms.length})
                      </span>
                      {onGoToShop && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowCreateModal(false);
                            onGoToShop();
                          }}
                          className="text-[11px] font-semibold text-[#C8235D] hover:underline cursor-pointer"
                        >
                          Desbloquear na Starplaza
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {lockedStarplazaRooms.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-[#EFEAE3] opacity-85"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-[#1C1917] truncate">
                              {r.name}
                            </p>
                            <p className="text-[10px] font-mono-num text-[#6B645D]">
                              {r.isVipOnly ? 'VIP · ' : ''}
                              {r.price} AM
                            </p>
                          </div>
                          <Lock className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-[#44403C]">
                  Papel de Parede / Plano de Fundo (Opcional)
                </span>
                <select
                  value={newRoomWallpaperId}
                  onChange={(e) => setNewRoomWallpaperId(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                >
                  <option value="">Padrão original do modelo escolhido</option>
                  {ownedWallpapersList.map((wp) => (
                    <option key={wp.id} value={wp.id}>
                      {wp.name}
                    </option>
                  ))}
                </select>
              </label>

              {/* Plano de fundo ajustável com imagem do PC */}
              <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5 text-[#C8235D]" />
                      Imagem de Plano de Fundo do PC
                    </p>
                    <p className="text-[11px] text-[#6B645D]">
                      Ideal para o Chão Plano: escolha qualquer imagem do seu computador para o cenário de fundo.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg bg-[#1C1917] hover:bg-[#332E2B] text-white text-[11px] font-semibold cursor-pointer transition-colors">
                      {newRoomCustomBgUrl ? 'Trocar Imagem' : 'Escolher do PC'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadNewRoomBg}
                        className="hidden"
                      />
                    </label>
                    {newRoomCustomBgUrl && (
                      <button
                        type="button"
                        onClick={() => setNewRoomCustomBgUrl('')}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E6E0D8] text-[11px] font-medium text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
                {bgUploadError && (
                  <p className="text-[11px] text-[#B91C1C] font-medium">{bgUploadError}</p>
                )}
                {newRoomCustomBgUrl && (
                  <div className="h-24 w-full rounded-lg overflow-hidden border border-[#DFD8CE] bg-black/10">
                    <img
                      src={newRoomCustomBgUrl}
                      alt="Prévia do plano de fundo da sala"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#44403C] mb-1.5">
                  Tipo de acesso
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewRoomVisibility('public')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      newRoomVisibility === 'public'
                        ? 'border-[#C8235D] bg-[#C8235D]/[0.06]'
                        : 'border-[#E6E0D8] bg-[#FAF8F5]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5" />
                      Pública
                    </p>
                    <p className="text-[11px] text-[#6B645D] mt-0.5">
                      Todos os jogadores podem entrar livremente
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewRoomVisibility('private')}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      newRoomVisibility === 'private'
                        ? 'border-[#C8235D] bg-[#C8235D]/[0.06]'
                        : 'border-[#E6E0D8] bg-[#FAF8F5]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Privada
                    </p>
                    <p className="text-[11px] text-[#6B645D] mt-0.5">
                      Protegida por senha e código de convite
                    </p>
                  </button>
                </div>
              </div>

              {newRoomVisibility === 'private' && (
                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Senha de acesso da sala
                  </span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newRoomPassword}
                    onChange={(e) => setNewRoomPassword(e.target.value)}
                    placeholder="Defina uma senha para suas convidadas"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors cursor-pointer"
                >
                  Publicar Sala no Lobby
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Senha / Convite para Sala Privada */}
      {pendingPrivateRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Entrar em sala privada"
        >
          <div className="bg-white border border-[#E6E0D8] rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFEAE3]">
              <h3 className="font-display text-xl font-bold text-[#1C1917] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#C8235D]" />
                {pendingPrivateRoom.name}
              </h3>
              <button
                type="button"
                onClick={() => setPendingPrivateRoom(null)}
                className="p-1 text-[#6B645D] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPrivateRoom} className="mt-4 space-y-3">
              <p className="text-xs text-[#57534E]">
                Esta sala privada pertence a{' '}
                <strong>{pendingPrivateRoom.creatorUsername}</strong>. Informe a senha
                ou o código de convite para entrar.
              </p>

              {passwordError && (
                <p className="text-xs text-[#B91C1C] font-medium">{passwordError}</p>
              )}

              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={enteredPassword}
                  onChange={(e) => setEnteredPassword(e.target.value)}
                  placeholder="Senha ou código STAR-XXXX"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingPrivateRoom(null)}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg transition-colors cursor-pointer"
                >
                  Entrar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Palco da Sala Multiplayer + 3. Chat Lateral (ou estado fora das salas) */}
      {hasExitedRoom ? (
        <section className="bg-white border border-[#E6E0D8] rounded-xl p-8 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D8] flex items-center justify-center text-[#C8235D]">
            <DoorOpen className="w-6 h-6" />
          </div>
          <h3 className="font-display text-xl font-bold text-[#1C1917]">
            Você saiu da sala
          </h3>
          <p className="text-xs text-[#6B645D] max-w-md leading-relaxed">
            Seu avatar está fora das salas públicas no momento e não aparece dentro de nenhum ambiente. Você pode permanecer fora das salas o tempo que quiser ou clicar em qualquer sala do Lobby acima para entrar novamente.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => enterRoomDirectly(activeRoom)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors cursor-pointer"
            >
              <DoorOpen className="w-4 h-4" />
              Entrar em {activeRoom.name}
            </button>
          </div>
        </section>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Palco da Sala (8 colunas) */}
        <section className="lg:col-span-8 bg-white border border-[#E6E0D8] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFEAE3]">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-[#C8235D] shrink-0" />
              <h3 className="text-base font-bold text-[#1C1917] truncate">
                {activeRoom.name}
              </h3>
              <span
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1C1917] bg-[#FAF8F5] border border-[#E6E0D8] px-2.5 py-0.5 rounded-lg shadow-2xs"
                title={`Servidor ${SERVER_REGION_META[activeRoomServer].label} (${SERVER_REGION_META[activeRoomServer].countryName})`}
              >
                <span className="text-sm leading-none">
                  {SERVER_REGION_META[activeRoomServer].flagEmoji}
                </span>
                <span>Servidor {activeRoomServer}</span>
              </span>
              {/* Indicador de Diagnóstico Multiplayer Global em Tempo Real (Cross-PC) */}
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-semibold border shadow-2xs ${
                  multiplayerDiag.connected
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-amber-50 text-amber-800 border-amber-300'
                }`}
                title={`Multiplayer Global: ${multiplayerDiag.modeLabel} · Sala ID: ${activeRoomId} · ${avatarsInRoom.length} jogador(es) sincronizado(s)`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    multiplayerDiag.connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                <span className="font-bold">
                  {multiplayerDiag.connected ? 'Conectado (Nuvem)' : 'Modo Local'}
                </span>
                <span className="text-stone-300 font-normal">·</span>
                <span className="font-mono text-[11px] font-bold text-stone-700">
                  {activeRoomId}
                </span>
                <span className="text-stone-300 font-normal">·</span>
                <span className="inline-flex items-center gap-1 font-bold text-stone-700">
                  <Users className="w-3 h-3 text-[#C8235D]" />
                  <span>{avatarsInRoom.length} online</span>
                </span>
              </div>
              {activeRoom.backdropTheme === 'estudio_3d_designer' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7C3AED] bg-[#F5F3FF] border border-[#DDD6FE] px-2 py-0.5 rounded-lg shadow-2xs">
                  <Sparkles className="w-3 h-3 text-[#8B5CF6]" />
                  3D Runway
                </span>
              )}
              {activeRoom.creatorUsername && (
                <span className="text-[11px] text-[#6B645D] truncate">
                  · Dono:{' '}
                  {isCurrentRoomOfficial ? (
                    <strong className="font-bold text-[#92400E]">
                      Nocturne Vale Club
                    </strong>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPublicProfile(activeRoom.creatorUsername ?? '')
                      }
                      className="font-bold text-[#1C1917] hover:text-[#C8235D] hover:underline cursor-pointer"
                    >
                      {activeRoom.creatorUsername}
                    </button>
                  )}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Botão visível para TODOS verem quem trabalha nesta sala */}
              <button
                type="button"
                onClick={() => setShowRoomJobsModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1C1917] bg-[#FAF8F5] hover:bg-[#EFEAE3] border border-[#D6CFC7] rounded-lg shadow-2xs transition-colors cursor-pointer"
                title="Ver quem possui emprego ou suporte oficial nesta sala"
              >
                <Briefcase className="w-3.5 h-3.5 text-[#C8235D]" />
                <span>Empregos nesta sala</span>
                {((isCurrentRoomOfficial
                  ? activeRoom.supportStaff?.length
                  : activeRoom.employees?.length) ?? 0) > 0 && (
                  <span className="font-mono-num text-[10px] px-1.5 py-0.2 bg-[#C8235D]/15 text-[#C8235D] rounded-md font-extrabold">
                    {isCurrentRoomOfficial
                      ? activeRoom.supportStaff?.length
                      : activeRoom.employees?.length}
                  </span>
                )}
              </button>

              {/* Botão Gerenciar Cargo: visível APENAS para o dono da sala criada pelo usuário OU Admin em salas oficiais */}
              {((activeRoom.isCustom && isCustomOwner) ||
                (isCurrentRoomOfficial && canManageOfficialRooms)) && (
                <button
                  type="button"
                  onClick={() => {
                    setJobFormError(null);
                    setJobPayFeedback(null);
                    setShowManageJobsModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#78350F] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#F59E0B]/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  title={
                    isCurrentRoomOfficial
                      ? 'Somente Administradores: Nomear usuários para o cargo Suporte (S dourado brilhante)'
                      : 'Somente Dono da Sala: Contratar, remover ou pagar salários em AM nesta sala'
                  }
                >
                  <UserCog className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>Gerenciar Cargo</span>
                </button>
              )}

              {/* Botões exclusivos do Administrador para gerenciar temática e mobília das Salas Oficiais */}
              {canManageOfficialRooms && (
                <button
                  type="button"
                  onClick={() => setShowAdminThemeModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#701A75] bg-[#FDF4FF] hover:bg-[#FAE8FF] border border-[#F0ABFC] rounded-lg shadow-2xs transition-colors cursor-pointer"
                  title="Somente Administradores: Mudar temática das salas oficiais (Padrão, Natal, Halloween)"
                >
                  <Palette className="w-3.5 h-3.5 text-[#A21CAF]" />
                  <span>Temática Oficial</span>
                  <span className="text-[10px] px-1.5 py-0.2 bg-[#F472B6]/25 text-[#86198F] rounded font-extrabold uppercase">
                    Admin
                  </span>
                </button>
              )}

              {activeRoom.isCustom && isCustomOwner && (
                <label
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1C1917] bg-[#FAF8F5] hover:bg-[#EFEAE3] border border-[#D6CFC7] rounded-lg shadow-2xs transition-colors cursor-pointer"
                  title="Ajustar imagem de plano de fundo da sala direto do seu PC"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#C8235D]" />
                  <span>{activeRoom.customBackgroundImageUrl ? 'Trocar Fundo (PC)' : 'Fundo do PC'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUpdateActiveRoomBg}
                    className="hidden"
                  />
                </label>
              )}

              <button
                type="button"
                onClick={() => setShowDjModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#92400E] bg-[#FEF3C7] hover:bg-[#FDE68A] border border-[#F59E0B]/50 rounded-lg shadow-2xs transition-colors cursor-pointer"
                title="Abrir Cabine de DJ da sala"
              >
                <Disc3 className={`w-3.5 h-3.5 text-[#B45309] ${currentRoomDjTrack?.isPlaying ? 'animate-spin' : ''}`} />
                <span>Cabine de DJ</span>
                {currentRoomDjTrack?.isPlaying && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                )}
              </button>
              <button
                type="button"
                onClick={handleExitRoom}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg shadow-2xs transition-colors cursor-pointer"
                title="Sair desta sala e permanecer fora das salas públicas"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
              <p className="text-xs text-[#6B645D] hidden sm:block">
                Clique no chão para caminhar livremente ou arraste com o botão direito para ajustar a câmera
              </p>
            </div>
          </div>

          {/* Aviso de Eventos do Servidor Regional (Admin) */}
          {serverNotices?.[activeRoomServer] && (
            <div className="mt-3 px-3.5 py-2 rounded-lg bg-[#FFFBEB] border border-[#FCD34D] flex items-center gap-2 text-xs text-[#78350F]">
              <Megaphone className="w-3.5 h-3.5 shrink-0 text-[#D97706]" />
              <span className="truncate">
                <strong className="font-semibold">Servidor {activeRoomServer}:</strong>{' '}
                {serverNotices[activeRoomServer]}
              </span>
            </div>
          )}

          {/* Aviso local definido pelo Dono da Sala */}
          {activeRoom.roomNotice && (
            <div className="mt-2 px-3.5 py-2 rounded-lg bg-[#FDF2F5] border border-[#F3D0DC] flex items-center gap-2 text-xs text-[#9E1646]">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                <strong className="font-semibold">Aviso da Sala:</strong>{' '}
                {activeRoom.roomNotice}
              </span>
            </div>
          )}

          {/* Barra Ao Vivo de Áudio e Vídeo da Cabine de DJ (visível em 3D e 2D quando há música) */}
          {hasActiveDjVideo && currentRoomDjTrack && (
            <div className="mt-3 px-3 py-2 rounded-xl bg-[#1C1917] border border-[#F59E0B]/45 text-white flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Disc3
                  className={`w-4 h-4 text-[#F59E0B] shrink-0 ${
                    currentRoomDjTrack.isPlaying ? 'animate-spin' : ''
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#FDE68A] truncate">
                    {currentRoomDjTrack.title}
                  </p>
                  <p className="text-[10px] text-[#D6D3D1] truncate">
                    Tocando da Cabine de DJ · escolhida por{' '}
                    <strong>{currentRoomDjTrack.addedBy}</strong>
                    {(currentRoomDjTrack.queue?.length ?? 0) > 0
                      ? ` · +${currentRoomDjTrack.queue?.length} na fila`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(djPlaybackStatus.needsAudioUnlock ||
                  djPlaybackStatus.state === 'blocked') &&
                  !isDjAudioMuted && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDjAudioMuted(false);
                        djControllerRef.current?.unlockAudio();
                      }}
                      className="px-2.5 py-1 text-[11px] font-bold text-[#1C1917] bg-[#F59E0B] hover:bg-[#FBBF24] rounded-lg animate-pulse cursor-pointer inline-flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Ativar Som da Cabine
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    const nextMuted = !isDjAudioMuted;
                    setIsDjAudioMuted(nextMuted);
                    if (!nextMuted) {
                      djControllerRef.current?.unlockAudio();
                    }
                  }}
                  className="p-1.5 text-[#FDE68A] hover:text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
                  title={isDjAudioMuted ? 'Desmutar som da Cabine de DJ' : 'Mutar som'}
                >
                  {isDjAudioMuted || djVolume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={isDjAudioMuted ? 0 : djVolume}
                  onChange={(e) => {
                    const nextVol = Number(e.target.value);
                    setDjVolume(nextVol);
                    if (nextVol > 0 && isDjAudioMuted) {
                      setIsDjAudioMuted(false);
                      djControllerRef.current?.unlockAudio();
                    }
                  }}
                  title={`Volume da Cabine de DJ: ${isDjAudioMuted ? 0 : djVolume}%`}
                  aria-label="Volume do som da Cabine de DJ"
                  className="w-20 accent-[#F59E0B] cursor-pointer"
                />

                {stageViewMode === '3d' && (
                  <button
                    type="button"
                    onClick={() =>
                      setDjScreenDockMode((m) => (m === 'booth' ? 'corner' : 'booth'))
                    }
                    className="px-2 py-1 text-[10px] font-semibold text-[#E2E8F0] bg-white/10 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
                    title="Alternar vídeo entre a tela 3D da cabine ou canto do palco"
                  >
                    {djScreenDockMode === 'booth' ? 'Fixar TV no Canto' : 'Tela na Cabine 3D'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowDjModal(true)}
                  className="px-2.5 py-1 text-[11px] font-bold bg-[#F59E0B] hover:bg-[#D97706] text-[#1C1917] rounded-lg transition-colors cursor-pointer"
                >
                  Trocar Música
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 relative w-full overflow-hidden rounded-xl border border-[#DFD8CE]">
            {/* HUD Multiplayer no canto superior do palco 3D */}
            <div className="absolute top-3 right-3 z-30 flex items-center gap-2 bg-black/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/15 text-xs font-medium text-white shadow-xl pointer-events-none select-none">
              <span className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    multiplayerDiag.connected
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse'
                      : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                  }`}
                />
                <span className="font-semibold text-[11px] sm:text-xs">
                  {multiplayerDiag.connected ? 'Online (Firebase)' : 'Offline (Local)'}
                </span>
              </span>
              <span className="text-white/20">|</span>
              <span className="text-purple-300 font-bold truncate max-w-[110px] sm:max-w-[190px] text-[11px] sm:text-xs">
                {activeRoom.name}
              </span>
              <span className="text-white/20">|</span>
              <span className="flex items-center gap-1 text-white/90 font-medium text-[11px] sm:text-xs">
                <Users className="w-3.5 h-3.5 text-pink-400" />
                <span>{enrichedAvatarsInRoom.length} {enrichedAvatarsInRoom.length === 1 ? 'online' : 'online'}</span>
              </span>
            </div>

            {stageViewMode === '3d' ? (
              <Room3DViewport
                room={activeRoom}
                wallpaper={
                  activeRoom.wallpaperId
                    ? resolvedWallpaperCatalog.find((w) => w.id === activeRoom.wallpaperId)
                    : undefined
                }
                presences={enrichedAvatarsInRoom}
                currentClientId={clientId}
                clothingCatalog={resolvedClothingCatalog}
                djPlaying={Boolean(currentRoomDjTrack?.isPlaying)}
                djHasTrack={hasActiveDjVideo}
                canEditProps={canEditCurrentRoomProps}
                onPropMoved={handlePropMoved}
                onPropRotated={handlePropRotated}
                onPropDeleted={handlePropDeleted}
                onProjectDjScreen={applyProjectedDjScreen}
                onWalkTo={(xPct, yPct, _facing, isSprint) => {
                  setIsMySeated(false);
                  walkAvatarToTarget(xPct, yPct, false, Boolean(isSprint));
                }}
                onClickProp={(prop) => {
                  soundEngine.playEquip();
                  if (canEditCurrentRoomProps) {
                    setSelectedPropId(prop.id);
                  }
                  if (isMusicRoomProp(prop)) {
                    walkAvatarToTarget(prop.x, prop.y + (prop.collisionRadius ?? 6.5) + 1.5, false);
                    setShowDjModal(true);
                    return;
                  }
                  if (prop.kind === 'chair' || prop.kind === 'sofa') {
                    walkAvatarToTarget(prop.seatX ?? prop.x, prop.seatY ?? prop.y, true);
                  } else {
                    walkAvatarToTarget(prop.x, prop.y + (prop.collisionRadius ?? 6.5) + 1.5, false);
                  }
                }}
                onClickDjBooth={() => setShowDjModal(true)}
                onClickAvatar={(av) => {
                  onOpenPublicProfile(av.username, {
                    equipped: av.equipped,
                    skinTone: av.skinTone,
                    avatarGender: av.avatarGender,
                    customAvatarUrl: av.customAvatarUrl,
                    avatarDisplayMode: av.avatarDisplayMode,
                    role: av.role,
                  });
                }}
              />
            ) : (
              <div
                ref={stageRef}
                onClick={handleStageClick}
                className="relative w-full aspect-[16/10] select-none cursor-pointer overflow-hidden"
              >
              <RoomBackdropSvg
                theme={activeRoom.backdropTheme}
                wallpaper={
                  activeRoom.wallpaperId
                    ? resolvedWallpaperCatalog.find(
                        (w) => w.id === activeRoom.wallpaperId,
                      )
                    : undefined
                }
              />

              {/* Camada de Atmosfera, Iluminação Ambiente e Partículas 60 FPS do StarlightEngine */}
              <canvas
                ref={starlightCanvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none z-15"
                aria-hidden="true"
              />

              {/* Objetos Interativos 2D (Cadeiras/Sofás clicáveis para sentar + Mesas com colisão) */}
              {(activeRoom.interactiveProps ?? []).map((prop) => {
                const isSeat = prop.kind === 'chair' || prop.kind === 'sofa';
                const isMusic = isMusicRoomProp(prop);
                return (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={(e) => handlePropClick(prop, e)}
                    style={{
                      left: `${prop.x}%`,
                      top: `${prop.y}%`,
                      zIndex: Math.round(prop.y) - 1,
                    }}
                    title={
                      isMusic
                        ? `${prop.label} — Clique para tocar música do YouTube`
                        : isSeat
                          ? `${prop.label} — Clique para sentar`
                          : `${prop.label} — Mesa sólida`
                    }
                    className={`absolute -translate-x-1/2 -translate-y-1/2 group select-none ${
                      isSeat || isMusic ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    {isMusic && (
                      <svg viewBox="0 0 84 62" className="w-16 sm:w-20 h-12 sm:h-14 drop-shadow-md transition-transform group-hover:scale-105">
                        <ellipse cx="42" cy="57" rx="34" ry="4" fill="#000" fillOpacity="0.26" />
                        <rect x="10" y="16" width="64" height="36" rx="6" fill={prop.primaryColor || '#1E1B2E'} stroke={prop.accentColor || '#EC4899'} strokeWidth="2" />
                        <rect x="14" y="20" width="56" height="6" rx="2" fill={prop.accentColor || '#EC4899'} fillOpacity="0.85" />
                        <circle cx="28" cy="39" r="8" fill="#0F172A" stroke="#F8FAFC" strokeWidth="1.5" />
                        <circle cx="56" cy="39" r="8" fill="#0F172A" stroke="#F8FAFC" strokeWidth="1.5" />
                        <rect x="38" y="33" width="8" height="12" rx="1.5" fill={prop.accentColor || '#EC4899'} />
                      </svg>
                    )}
                    {!isMusic && prop.kind === 'sofa' && (
                      <svg viewBox="0 0 88 46" className="w-16 sm:w-20 h-9 sm:h-11 drop-shadow-md transition-transform group-hover:scale-105">
                        <ellipse cx="44" cy="41" rx="38" ry="4" fill="#000" fillOpacity="0.22" />
                        <rect x="8" y="8" width="72" height="20" rx="6" fill="#9E1646" stroke="#D4A853" strokeWidth="1.2" />
                        <rect x="12" y="20" width="64" height="14" rx="4" fill="#C8235D" stroke="#F3E6C8" strokeWidth="0.9" />
                        <rect x="5" y="14" width="9" height="22" rx="4" fill="#7D1036" />
                        <rect x="74" y="14" width="9" height="22" rx="4" fill="#7D1036" />
                      </svg>
                    )}
                    {!isMusic && prop.kind === 'chair' && (
                      <svg viewBox="0 0 48 48" className="w-9 sm:w-11 h-9 sm:h-11 drop-shadow-md transition-transform group-hover:scale-105">
                        <ellipse cx="24" cy="43" rx="16" ry="3.5" fill="#000" fillOpacity="0.22" />
                        <rect x="11" y="10" width="26" height="16" rx="5" fill="#1C1917" stroke="#D4A853" strokeWidth="1.2" />
                        <rect x="10" y="23" width="28" height="10" rx="4" fill="#332E2B" stroke="#E5C78E" strokeWidth="0.9" />
                        <line x1="15" y1="33" x2="14" y2="42" stroke="#D4A853" strokeWidth="2.2" />
                        <line x1="33" y1="33" x2="34" y2="42" stroke="#D4A853" strokeWidth="2.2" />
                      </svg>
                    )}
                    {!isMusic && prop.kind === 'table' && (
                      <svg viewBox="0 0 72 48" className="w-14 sm:w-16 h-9 sm:h-11 drop-shadow-md">
                        <ellipse cx="36" cy="43" rx="22" ry="4" fill="#000" fillOpacity="0.24" />
                        <rect x="33" y="20" width="6" height="21" rx="2" fill="#B68A3E" />
                        <ellipse cx="36" cy="18" rx="30" ry="11" fill="#FAF6F0" stroke="#D4A853" strokeWidth="1.6" />
                        <ellipse cx="36" cy="17" rx="22" ry="6.5" fill="#FFFFFF" fillOpacity="0.7" />
                      </svg>
                    )}
                  </button>
                );
              })}

              {/* Mesas de Trabalho Interativas na Central da Staff */}
              {activeRoom.id === 'central_staff' &&
                (
                  [
                    {
                      id: 'admin_desk',
                      tab: 'overview' as const,
                      requiredRole: 'admin' as const,
                      title: 'Mesa do Administrador',
                      subtitle: 'RH & Chave Mestre',
                      x: '16%',
                      y: '66%',
                      accent: '#C8235D',
                      trim: '#F59E0B',
                    },
                    {
                      id: 'cm_control_desk',
                      tab: 'cm' as const,
                      requiredRole: 'cm' as const,
                      title: 'Central Community Manager',
                      subtitle: 'Tickets & Loja Premium',
                      x: '37%',
                      y: '62%',
                      accent: '#0284C7',
                      trim: '#38BDF8',
                    },
                    {
                      id: 'moderator_desk',
                      tab: 'moderation' as const,
                      requiredRole: 'moderator' as const,
                      title: 'Mesa da Moderação',
                      subtitle: 'Suporte & Denúncias',
                      x: '58%',
                      y: '64%',
                      accent: '#059669',
                      trim: '#34D399',
                    },
                    {
                      id: 'designer_workbench',
                      tab: 'designer' as const,
                      requiredRole: 'designer' as const,
                      title: 'Bancada Designer Global',
                      subtitle: 'Camadas PNG & Cron',
                      x: '76%',
                      y: '62%',
                      accent: '#7C3AED',
                      trim: '#C084FC',
                    },
                  ] as const
                ).map((desk) => {
                  const hasAccess =
                    myStaffCoreRole === 'admin' || myStaffCoreRole === desk.requiredRole;
                  return (
                    <div
                      key={desk.id}
                      style={{ left: desk.x, top: desk.y, zIndex: 72 }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 select-none group cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        soundEngine.playEquip();
                        if (!hasAccess) {
                          onStaffNotice(
                            `Acesso restrito na ${desk.title}: apenas ${desk.requiredRole.toUpperCase()} ou Administrador (Chave Mestre) pode operar esta mesa.`,
                          );
                          return;
                        }
                        if (onOpenStaffDesk) {
                          onOpenStaffDesk(desk.tab);
                        } else {
                          onStaffNotice(`Mesa "${desk.title}" conectada.`);
                        }
                      }}
                      title={`${desk.title} (${desk.subtitle})`}
                    >
                      <div className="mb-1 flex flex-col items-center">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shadow border whitespace-nowrap transition-transform group-hover:scale-105 ${
                            hasAccess
                              ? 'bg-[#1C1917]/90 text-white border-white/30'
                              : 'bg-white/90 text-[#57534E] border-[#D6CFC7]'
                          }`}
                        >
                          {desk.title}
                        </span>
                      </div>
                      <div className="w-20 sm:w-24 h-14 drop-shadow-lg transition-transform group-hover:scale-105">
                        <svg viewBox="0 0 110 70" className="w-full h-full">
                          <ellipse cx="55" cy="64" rx="45" ry="5" fill="#000" fillOpacity="0.32" />
                          <path
                            d="M12 24 L98 24 L104 58 L6 58 Z"
                            fill="#231F20"
                            stroke={desk.trim}
                            strokeWidth="1.8"
                          />
                          <polygon
                            points="12,24 98,24 90,12 20,12"
                            fill="#332E2B"
                            stroke={desk.accent}
                            strokeWidth="1.2"
                          />
                          {/* Monitor da Estação */}
                          <rect x="38" y="4" width="34" height="16" rx="2" fill="#0F172A" stroke={desk.trim} strokeWidth="1.3" />
                          <rect x="41" y="7" width="28" height="10" rx="1" fill={desk.accent} fillOpacity="0.85" />
                          <rect x="52" y="20" width="6" height="4" fill="#525252" />
                          {/* Placa frontal */}
                          <rect x="28" y="34" width="54" height="14" rx="2" fill="#171516" stroke={desk.accent} strokeWidth="1" />
                          <circle cx="36" cy="41" r="2.5" fill={hasAccess ? '#10B981' : '#EF4444'} />
                        </svg>
                      </div>
                    </div>
                  );
                })}

              {/* Cabine de DJ Interativa no Palco */}
              <div
                style={{
                  left: '84%',
                  top: '64%',
                  zIndex: 75,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 select-none group cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  soundEngine.playEquip();
                  setShowDjModal(true);
                }}
                title="Cabine de DJ da Sala · Clique para adicionar música do YouTube"
              >
                {/* Floating DJ Status Badge */}
                <div className="mb-1 flex flex-col items-center">
                  {currentRoomDjTrack?.isPlaying ? (
                    <div className="px-2.5 py-0.5 rounded-full bg-[#1C1917]/90 backdrop-blur-xs border border-[#F59E0B] shadow-lg flex items-center gap-1.5 animate-pulse">
                      <Disc3 className="w-3 h-3 text-[#F59E0B] animate-spin" />
                      <span className="text-[10px] font-bold text-[#FDE68A] max-w-[100px] truncate">
                        DJ Ao Vivo
                      </span>
                    </div>
                  ) : (
                    <div className="px-2 py-0.5 rounded-full bg-[#1C1917]/80 backdrop-blur-xs border border-[#D4AF37]/50 shadow text-[10px] font-bold text-[#FDF8E2] group-hover:bg-[#C8235D] group-hover:text-white transition-colors flex items-center gap-1">
                      <Music className="w-3 h-3 text-[#D4AF37] group-hover:text-white" />
                      Cabine de DJ
                    </div>
                  )}
                </div>

                {/* 3D Gold DJ Console Turntable SVG graphic */}
                <div className="w-24 sm:w-28 h-16 sm:h-20 drop-shadow-xl transition-transform group-hover:scale-105">
                  <svg viewBox="0 0 120 80" className="w-full h-full">
                    <defs>
                      <linearGradient id="djBodyGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#292524" />
                        <stop offset="50%" stopColor="#1C1917" />
                        <stop offset="100%" stopColor="#0C0A09" />
                      </linearGradient>
                      <linearGradient id="djGoldTrim" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#F59E0B" />
                        <stop offset="50%" stopColor="#FDE68A" />
                        <stop offset="100%" stopColor="#D97706" />
                      </linearGradient>
                    </defs>
                    {/* Shadow / Base */}
                    <ellipse cx="60" cy="74" rx="52" ry="6" fill="#000000" fillOpacity="0.45" />
                    {/* Main DJ Desk */}
                    <path
                      d="M12 28 L108 28 L114 68 L6 68 Z"
                      fill="url(#djBodyGrad)"
                      stroke="url(#djGoldTrim)"
                      strokeWidth="2"
                    />
                    {/* Top Desk Surface */}
                    <polygon
                      points="12,28 108,28 100,16 20,16"
                      fill="#262626"
                      stroke="#404040"
                      strokeWidth="1"
                    />
                    {/* Left Turntable Vinyl */}
                    <ellipse cx="38" cy="22" rx="14" ry="5.5" fill="#111" stroke="#333" strokeWidth="1" />
                    <ellipse cx="38" cy="22" rx="5" ry="2" fill="#D4AF37" />
                    {/* Right Turntable Vinyl */}
                    <ellipse cx="82" cy="22" rx="14" ry="5.5" fill="#111" stroke="#333" strokeWidth="1" />
                    <ellipse cx="82" cy="22" rx="5" ry="2" fill="#D4AF37" />
                    {/* Mixer Center Channel */}
                    <rect x="56" y="17" width="8" height="10" rx="1" fill="#1C1917" stroke="#525252" strokeWidth="0.5" />
                    {/* Neon / Equalizer LED bars on front panel */}
                    <g opacity="0.9">
                      <rect x="22" y="38" width="6" height={currentRoomDjTrack?.isPlaying ? '18' : '10'} rx="1" fill="#10B981" />
                      <rect x="32" y="34" width="6" height={currentRoomDjTrack?.isPlaying ? '22' : '12'} rx="1" fill="#3B82F6" />
                      <rect x="42" y="32" width="6" height={currentRoomDjTrack?.isPlaying ? '24' : '14'} rx="1" fill="#EC4899" />
                      <rect x="72" y="32" width="6" height={currentRoomDjTrack?.isPlaying ? '24' : '14'} rx="1" fill="#EC4899" />
                      <rect x="82" y="34" width="6" height={currentRoomDjTrack?.isPlaying ? '22' : '12'} rx="1" fill="#3B82F6" />
                      <rect x="92" y="38" width="6" height={currentRoomDjTrack?.isPlaying ? '18' : '10'} rx="1" fill="#10B981" />
                    </g>
                    {/* Golden Atelier Logo Plate in center */}
                    <rect x="52" y="38" width="16" height="16" rx="2" fill="#1C1917" stroke="#D4AF37" strokeWidth="1" />
                    <polygon points="60,42 63,48 57,48" fill="#F59E0B" />
                    <polygon points="60,50 63,44 57,44" fill="#FDE68A" />
                  </svg>
                </div>
              </div>

              {clickMarker && (
                <div
                  style={{
                    left: `${clickMarker.x}%`,
                    top: `${clickMarker.y}%`,
                  }}
                  className="target-ring-pulse absolute -translate-x-1/2 -translate-y-1/2 w-10 h-4 rounded-full border-2 border-[#C8235D]/80 pointer-events-none z-10"
                  aria-hidden="true"
                />
              )}

              {enrichedAvatarsInRoom.map((avatar) => {
                const isSelf = avatar.clientId === clientId;
                const displayX = isSelf ? myPos.x : avatar.x;
                const displayY = isSelf ? myPos.y : avatar.y;
                const displayFacing = isSelf ? myPos.facing : avatar.facing;
                const walkingThisAvatar = isSelf && isMyWalking;
                const isStaff =
                  avatar.role === 'admin' ||
                  (avatar.role as string) === 'moderator' ||
                  Boolean(avatar.staffRoleTier);
                const showBubble =
                  Boolean(avatar.lastMessage) &&
                  Boolean(avatar.lastMessageAt) &&
                  nowTs - (avatar.lastMessageAt ?? 0) < 8500;

                // 3D Depth Scaling: escala suave de 82% a 108% baseada na profundidade Y
                const minY = activeRoom.walkMinY;
                const maxY = activeRoom.walkMaxY;
                const yProgress = Math.max(0, Math.min(1, (displayY - minY) / Math.max(1, maxY - minY)));
                const depthScale = Number((0.82 + yProgress * 0.26).toFixed(3));

                const openAvatarProfile = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  onOpenPublicProfile(avatar.username, {
                    equipped: avatar.equipped,
                    skinTone: avatar.skinTone,
                    avatarGender: avatar.avatarGender,
                    customAvatarUrl: avatar.customAvatarUrl,
                    avatarDisplayMode: avatar.avatarDisplayMode,
                    role: avatar.role,
                  });
                };

                return (
                  <div
                    key={avatar.clientId}
                    style={{
                      left: `${displayX}%`,
                      top: `${displayY}%`,
                      zIndex: Math.round(displayY) + (isSelf ? 1 : 0),
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-[88%] pointer-events-none flex flex-col items-center ${
                      walkingThisAvatar
                        ? 'transition-none'
                        : 'transition-[left,top] duration-500 ease-out'
                    }`}
                  >
                    {showBubble && avatar.lastMessage && (
                      <div
                        className={`relative mb-2 max-w-[220px] sm:max-w-[260px] px-3.5 py-2 rounded-2xl bg-white shadow-xl text-xs font-medium text-[#1C1917] text-center leading-snug break-words pointer-events-auto select-text animate-in fade-in zoom-in-95 duration-200 z-30 ${
                          isStaff
                            ? 'border-2 border-orange-500 shadow-[0_4px_18px_rgba(249,115,22,0.35)] ring-1 ring-orange-400/40'
                            : 'border border-[#D6CFC7]'
                        }`}
                      >
                        {isStaff && (
                          <span className="block text-[10px] font-bold text-orange-600 uppercase tracking-wider mb-0.5">
                            Staff
                          </span>
                        )}
                        <span>{avatar.lastMessage}</span>
                        {/* Ponta do balão apontando para a cabeça */}
                        <div
                          className={`absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 bg-white rotate-45 ${
                            isStaff
                              ? 'border-r-2 border-b-2 border-orange-500'
                              : 'border-r border-b border-[#D6CFC7]'
                          }`}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={openAvatarProfile}
                      title={`Ver perfil de ${avatar.username}`}
                      className={`pointer-events-auto cursor-pointer mb-1 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap border shadow-2xs inline-flex items-center gap-1 transition-colors ${
                        isSelf
                          ? 'bg-[#1C1917] text-white border-[#1C1917] hover:bg-[#332E2B]'
                          : 'bg-white/95 text-[#1C1917] border-[#E6E0D8] hover:border-[#C8235D] hover:text-[#C8235D]'
                      }`}
                    >
                      {avatar.role === 'admin' && (
                        <ShieldCheck
                          className={`w-3 h-3 ${isSelf ? 'text-[#F59E0B]' : 'text-[#C8235D]'}`}
                        />
                      )}
                      {avatar.isRoomSupport && (
                        <span
                          className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-yellow-200 via-amber-400 to-yellow-600 text-[#451A03] font-black text-[8px] shadow-[0_0_8px_rgba(251,191,36,0.95)] ring-1 ring-yellow-200 animate-pulse inline-flex items-center justify-center shrink-0"
                          title="Suporte Oficial"
                        >
                          S
                        </span>
                      )}
                      <span>{avatar.username}</span>
                    </button>

                    {avatar.roomJobTitle && (
                      <span
                        className={`mb-1 px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                          avatar.isRoomSupport
                            ? 'bg-[#1C1917]/90 text-amber-300 border border-amber-400/50'
                            : 'bg-[#1C1917]/80 text-stone-200 border border-white/15'
                        }`}
                      >
                        {avatar.roomJobTitle}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={openAvatarProfile}
                      title={`Abrir perfil de ${avatar.username}`}
                      aria-label={`Abrir perfil de ${avatar.username}`}
                      className="pointer-events-auto cursor-pointer w-20 sm:w-24 h-36 sm:h-44 hover:drop-shadow-md transition-transform"
                      style={{
                        transform: `${displayFacing === 'left' ? 'scaleX(-1)' : ''} scale(${depthScale})${
                          (isSelf ? isMySeated : avatar.isSeated)
                            ? ' translateY(6px) scaleY(0.94)'
                            : ''
                        }`,
                        transformOrigin: 'bottom center',
                      }}
                    >
                      <MeDollSvg
                        equipped={avatar.equipped}
                        skinTone={avatar.skinTone}
                        avatarGender={avatar.avatarGender}
                        faceCustomization={avatar.faceCustomization}
                        deletedItemIds={deletedItemIds}
                        isWalking={walkingThisAvatar}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tela Persistente da Cabine de DJ (exibe vídeo real do YouTube em 3D e 2D sem recarregar) */}
          <div
            ref={djScreenFrameRef}
            onClick={(e) => e.stopPropagation()}
            className="absolute z-25 rounded-lg overflow-hidden border-2 border-[#F59E0B] bg-[#0B0F19] shadow-2xl"
          >
            <div ref={djAudioHostRef} className="w-full h-full bg-black" />
          </div>
        </div>

          {/* Barra Inferior da Tela (Dock de Roupas e Móveis Comprados para todos os usuários) */}
          <div className="mt-3 relative">
            {/* Gaveta de Roupas Adquiridas (Troca de look dentro da sala) */}
            {showWardrobeDrawer && (
              <div className="mb-3 p-4 rounded-xl bg-white border border-[#E6E0D8] shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EFEAE3]">
                  <div className="flex items-center gap-2">
                    <Shirt className="w-4 h-4 text-[#C8235D]" />
                    <h4 className="text-xs font-bold text-[#1C1917]">
                      Meu Guarda-Roupa na Sala ({ownedClothes.length} peças adquiridas)
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWardrobeDrawer(false)}
                    className="p-1 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 py-2.5">
                  {(
                    [
                      { id: 'todos', label: 'Tudo' },
                      { id: 'cabelo', label: 'Cabelo' },
                      { id: 'blusas', label: 'Blusas' },
                      { id: 'calcas', label: 'Calças' },
                      { id: 'vestidos', label: 'Vestidos' },
                      { id: 'sapatos', label: 'Sapatos' },
                      { id: 'acessorios', label: 'Acessórios' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setWardrobeCategoryFilter(cat.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        wardrobeCategoryFilter === cat.id
                          ? 'bg-[#1C1917] text-white border-[#1C1917]'
                          : 'bg-[#FAF8F5] text-[#57534E] border-[#E6E0D8] hover:border-[#C8235D]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {filteredOwnedClothes.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#78716C] bg-[#FAF8F5] rounded-lg border border-dashed border-[#DFD8CE]">
                    Você ainda não possui roupas nesta categoria. Visite a{' '}
                    {onGoToShop && (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="font-bold text-[#C8235D] hover:underline cursor-pointer"
                      >
                        Starplaza
                      </button>
                    )}{' '}
                    para adquirir peças!
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-56 overflow-y-auto pr-1">
                    {filteredOwnedClothes.map((item) => {
                      const isEquipped = isClothingItemEquipped(playerState.equipped, item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleWardrobeToggleEquip(item)}
                          className={`p-2 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                            isEquipped
                              ? 'border-[#C8235D] bg-[#FDF2F5] ring-1 ring-[#C8235D]/30'
                              : 'border-[#E6E0D8] bg-[#FAF8F5] hover:border-[#C7BEB2] hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                              style={{ backgroundColor: item.swatchColor }}
                            />
                            {isEquipped && (
                              <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[#C8235D] text-white">
                                Vestido
                              </span>
                            )}
                          </div>
                          <div>
                            <p className="text-[11px] font-bold text-[#1C1917] line-clamp-1">
                              {item.name}
                            </p>
                            <p className="text-[9px] text-[#78716C] capitalize">
                              {item.category}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Gaveta de Móveis Comprados (Para construir e decorar salas próprias) */}
            {showFurnitureDrawer && (
              <div className="mb-3 p-4 rounded-xl bg-white border border-[#E6E0D8] shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EFEAE3]">
                  <div className="flex items-center gap-2">
                    <Armchair className="w-4 h-4 text-[#B45309]" />
                    <h4 className="text-xs font-bold text-[#1C1917]">
                      Meus Móveis Adquiridos ({ownedFurniture.length} móveis)
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFurnitureDrawer(false)}
                    className="p-1 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {!canEditCurrentRoomProps && (
                  <div className="mt-2.5 p-2.5 rounded-lg bg-[#FEF3C7] border border-[#FCD34D] text-[11px] text-[#92400E] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Para posicionar e girar seus móveis com o mouse, entre em uma sala criada por você ou abra uma Nova Sala!
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowFurnitureDrawer(false);
                        setShowCreateModal(true);
                      }}
                      className="px-2.5 py-1 rounded bg-[#92400E] text-white font-bold text-[10px] hover:bg-[#78350F] cursor-pointer"
                    >
                      Criar Minha Sala
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 py-2.5">
                  {(['todos', 'Assentos', 'Superfícies', 'Decoração'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFurnitureCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        furnitureCategoryFilter === cat
                          ? 'bg-[#1C1917] text-white border-[#1C1917]'
                          : 'bg-[#FAF8F5] text-[#57534E] border-[#E6E0D8] hover:border-[#B45309]'
                      }`}
                    >
                      {cat === 'todos' ? 'Todos' : cat}
                    </button>
                  ))}
                </div>

                {filteredOwnedFurniture.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#78716C] bg-[#FAF8F5] rounded-lg border border-dashed border-[#DFD8CE]">
                    Você ainda não comprou móveis nesta categoria. Visite a{' '}
                    {onGoToShop && (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="font-bold text-[#C8235D] hover:underline cursor-pointer"
                      >
                        Starplaza
                      </button>
                    )}{' '}
                    para comprar móveis!
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-56 overflow-y-auto pr-1">
                    {filteredOwnedFurniture.map((furn) => (
                      <button
                        key={furn.id}
                        type="button"
                        disabled={!canEditCurrentRoomProps}
                        onClick={() => handleSpawnFurnitureIntoRoom(furn)}
                        className={`p-2 rounded-xl border text-left transition-all flex flex-col justify-between gap-1.5 ${
                          canEditCurrentRoomProps
                            ? 'border-[#E6E0D8] bg-[#FAF8F5] hover:border-[#B45309] hover:bg-amber-50/40 cursor-pointer'
                            : 'border-[#E6E0D8] bg-[#FAF8F5]/60 opacity-60 cursor-not-allowed'
                        }`}
                        title={
                          canEditCurrentRoomProps
                            ? 'Clique para colocar este móvel na sala e mova com o mouse'
                            : 'Entre na sua própria sala para posicionar móveis'
                        }
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                            style={{ backgroundColor: furn.swatchColor || '#8B5CF6' }}
                          />
                          {canEditCurrentRoomProps && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                              + Colocar
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-[11px] font-bold text-[#1C1917] line-clamp-1">
                            {furn.name}
                          </p>
                          <p className="text-[9px] text-[#78716C]">{furn.category}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Gaveta de Animações & Danças Adquiridas */}
            {showDanceDrawer && (
              <div className="mb-3 p-4 rounded-xl bg-white border border-[#E6E0D8] shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EFEAE3]">
                  <div className="flex items-center gap-2">
                    <Music className="w-4 h-4 text-[#C8235D]" />
                    <h4 className="text-xs font-bold text-[#1C1917]">
                      Minhas Animações &amp; Danças ({ownedDances.length} desbloqueadas)
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    {onGoToShop && (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="px-2.5 py-1 rounded-lg bg-[#FDF2F5] text-[#C8235D] border border-[#F4C4D5] text-[11px] font-bold hover:bg-[#FCE8EF] cursor-pointer"
                      >
                        Comprar Danças na Starplaza
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowDanceDrawer(false)}
                      className="p-1 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-56 overflow-y-auto pt-3 pr-1">
                  {ownedDances.map((dance) => {
                    const isDancingThis = activeDanceId === dance.id;
                    return (
                      <button
                        key={dance.id}
                        type="button"
                        onClick={() => handleToggleDanceLocalOrGlobal(dance.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                          isDancingThis
                            ? 'border-[#C8235D] bg-[#FDF2F5] ring-1 ring-[#C8235D]/35'
                            : 'border-[#E6E0D8] bg-[#FAF8F5] hover:border-[#C7BEB2] hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="w-6 h-6 rounded-md flex items-center justify-center text-white shrink-0"
                            style={{ backgroundColor: dance.accentColor }}
                          >
                            {isDancingThis ? (
                              <Square className="w-3 h-3" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                          </span>
                          <span className="text-[9px] font-mono-num px-1.5 py-0.5 rounded bg-white border border-[#E6E0D8] text-[#44403C]">
                            {dance.bpm} BPM
                          </span>
                        </div>
                        <div>
                          <p className="text-[11px] font-bold text-[#1C1917] line-clamp-1">
                            {dance.name}
                          </p>
                          <p className="text-[9px] text-[#78716C]">
                            {isDancingThis ? 'Dançando agora · Clique p/ parar' : dance.category}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Dock Fixo Inferior com Roupas, Móveis, Danças e Controle Ultra de Movimentação */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#1C1917] text-white border border-[#332E2B] shadow-lg">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowWardrobeDrawer((prev) => !prev);
                    setShowFurnitureDrawer(false);
                    setShowDanceDrawer(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    showWardrobeDrawer
                      ? 'bg-[#C8235D] text-white shadow-md'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                  title="Abrir roupas compradas e trocar de roupa na sala"
                >
                  <Shirt className="w-4 h-4" />
                  <span>Roupas ({ownedClothes.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowFurnitureDrawer((prev) => !prev);
                    setShowWardrobeDrawer(false);
                    setShowDanceDrawer(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    showFurnitureDrawer
                      ? 'bg-[#F59E0B] text-[#1C1917] shadow-md'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                  title="Abrir móveis comprados para decorar salas"
                >
                  <Armchair className="w-4 h-4" />
                  <span>Móveis ({ownedFurniture.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowDanceDrawer((prev) => !prev);
                    setShowWardrobeDrawer(false);
                    setShowFurnitureDrawer(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    showDanceDrawer || activeDanceId
                      ? 'bg-[#EC4899] text-white shadow-md'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                  title="Escolher coreografia de dança adquirida na Starplaza"
                >
                  <Music className="w-4 h-4" />
                  <span>
                    {activeDanceId
                      ? `Dançando: ${getDanceAnimationById(activeDanceId)?.badgeLabel ?? 'Ativo'}`
                      : `Dançar (${ownedDances.length})`}
                  </span>
                </button>

                {activeDanceId && (
                  <button
                    type="button"
                    onClick={handleClearDance}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white/15 hover:bg-white/25 text-amber-200 cursor-pointer whitespace-nowrap"
                    title="Parar dança atual"
                  >
                    <Square className="w-3 h-3" />
                    Parar
                  </button>
                )}
              </div>

              {/* Controle Ultra de Movimentação (D-Pad segurável + Sprint + Pular) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex items-center gap-0.5 bg-white/10 rounded-lg p-0.5"
                  role="group"
                  aria-label="Controle direcional do avatar"
                >
                  {(
                    [
                      { key: 'left', dx: -1, dy: 0, Icon: ArrowLeft, label: 'Mover esquerda (A)' },
                      { key: 'up', dx: 0, dy: -1, Icon: ArrowUp, label: 'Mover cima (W)' },
                      { key: 'down', dx: 0, dy: 1, Icon: ArrowDown, label: 'Mover baixo (S)' },
                      { key: 'right', dx: 1, dy: 0, Icon: ArrowRight, label: 'Mover direita (D)' },
                    ] as const
                  ).map(({ key, dx, dy, Icon, label }) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={label}
                      title={label}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        virtualDirRef.current = { x: dx, y: dy };
                        ensureContinuousMoveLoop();
                      }}
                      onPointerUp={() => {
                        virtualDirRef.current = { x: 0, y: 0 };
                      }}
                      onPointerLeave={() => {
                        virtualDirRef.current = { x: 0, y: 0 };
                      }}
                      onPointerCancel={() => {
                        virtualDirRef.current = { x: 0, y: 0 };
                      }}
                      className="p-1.5 rounded-md hover:bg-white/20 active:bg-[#C8235D] text-stone-100 cursor-pointer touch-none"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setSprintToggleMode((s) => !s)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    sprintToggleMode || isMySprinting
                      ? 'bg-amber-500 text-[#1C1917]'
                      : 'bg-white/10 hover:bg-white/20 text-stone-200'
                  }`}
                  title="Alternar modo Correr (ou segure Shift / clique duplo no chão)"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{sprintToggleMode || isMySprinting ? 'Correndo' : 'Correr'}</span>
                </button>

                <button
                  type="button"
                  onClick={triggerJump}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white/10 hover:bg-white/20 active:bg-amber-500 active:text-[#1C1917] text-stone-100 cursor-pointer whitespace-nowrap"
                  title="Pular (Espaço)"
                >
                  <span>Pular</span>
                </button>

                <span className="hidden xl:inline text-[10px] text-stone-400 pl-1">
                  WASD/Setas · Shift Correr · Espaço Pular
                </span>
              </div>
            </div>
          </div>

          {/* Lista clicável de jogadores presentes na sala */}
          <div className="mt-3.5 pt-3 border-t border-[#EFEAE3] flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-[#57534E] mr-1">
              Presentes na sala ({avatarsInRoom.length}):
            </span>
            {avatarsInRoom.map((avatar) => (
              <button
                key={`list-${avatar.clientId}`}
                type="button"
                onClick={() =>
                  onOpenPublicProfile(avatar.username, {
                    equipped: avatar.equipped,
                    skinTone: avatar.skinTone,
                    avatarGender: avatar.avatarGender,
                    customAvatarUrl: avatar.customAvatarUrl,
                    avatarDisplayMode: avatar.avatarDisplayMode,
                    role: avatar.role,
                  })
                }
                title={`Abrir perfil completo de ${avatar.username}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF8F5] hover:bg-white border border-[#E6E0D8] hover:border-[#C8235D] text-xs font-medium text-[#1C1917] transition-colors cursor-pointer"
              >
                <ProfileAvatar
                  username={avatar.username}
                  equipped={avatar.equipped}
                  skinTone={avatar.skinTone}
                  avatarGender={avatar.avatarGender}
                  customAvatarUrl={avatar.customAvatarUrl}
                  avatarDisplayMode={avatar.avatarDisplayMode}
                  deletedItemIds={deletedItemIds}
                  sizeClass="w-5 h-5"
                  roundedClass="rounded"
                />
                <span>{avatar.username}</span>
                {avatar.staffRoleTier ? (
                  <StaffRoleBadge tier={avatar.staffRoleTier} compact />
                ) : avatar.role === 'admin' ? (
                  <ShieldCheck className="w-3 h-3 text-[#C8235D]" />
                ) : null}
                {avatar.isVip && <VipBadge compact />}
              </button>
            ))}
          </div>

          {/* Ação rápida de Banimento para Staff autorizada neste servidor */}
          {hasRoomModJurisdiction && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#FDF2F5]/60 border border-[#F3D0DC] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-[#9E1646] inline-flex items-center gap-1">
                  <Ban className="w-3.5 h-3.5" />
                  Banimento rápido · Servidor {activeRoomServer}:
                </span>
                {avatarsInRoom.filter(
                  (a) =>
                    normalizeUsername(a.username) !==
                      normalizeUsername(currentUser.username) &&
                    a.role !== 'admin',
                ).length === 0 ? (
                  <span className="text-[11px] text-[#6B645D]">
                    Nenhum jogador comum presente nesta sala agora.
                  </span>
                ) : (
                  avatarsInRoom
                    .filter(
                      (a) =>
                        normalizeUsername(a.username) !==
                          normalizeUsername(currentUser.username) &&
                        a.role !== 'admin',
                    )
                    .map((guest) => (
                      <button
                        key={`ban-${guest.clientId}`}
                        type="button"
                        onClick={() => {
                          const res = applyRoomBanToTarget(
                            guest.username,
                            `Conduta inadequada na sala (${activeRoomServer})`,
                          );
                          setBanFeedback(
                            res.ok
                              ? `${guest.username} foi banida no Servidor ${activeRoomServer}.`
                              : res.error,
                          );
                          window.setTimeout(() => setBanFeedback(null), 2800);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C] bg-white hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg transition-colors cursor-pointer"
                      >
                        <Ban className="w-3 h-3" />
                        Banir {guest.username}
                      </button>
                    ))
                )}
              </div>

              {banFeedback && (
                <span className="text-[11px] font-semibold text-[#9E1646]">
                  {banFeedback}
                </span>
              )}
            </div>
          )}

          {/* Painel completo do Dono da Sala: aviso local, expulsão de convidados e fechar ambiente */}
          {canModerateRoomLocally && (
            <div className="mt-4 p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-[#C8235D]" />
                  <h4 className="text-xs font-bold text-[#1C1917]">
                    Painel de Dono da Sala
                  </h4>
                  {activeRoom.visibility === 'private' && activeRoom.inviteCode && (
                    <span className="text-[11px] font-mono-num text-[#57534E] bg-white border border-[#E6E0D8] px-2 py-0.5 rounded">
                      Senha: <strong>{activeRoom.password}</strong> · Convite:{' '}
                      <strong>{activeRoom.inviteCode}</strong>
                    </span>
                  )}
                </div>

                {activeRoom.isCustom && (
                  <div className="flex items-center gap-2">
                    {confirmCloseRoom ? (
                      <>
                        <button
                          type="button"
                          onClick={handleDeleteMyRoom}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Confirmar Fechamento
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCloseRoom(false)}
                          className="px-2.5 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCloseRoom(true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Fechar Ambiente
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Alterar aviso e plano de fundo da sala */}
              {activeRoom.isCustom && (
                <div className="space-y-2">
                  <form
                    onSubmit={handleSaveRoomNotice}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                  >
                    <input
                      type="text"
                      maxLength={100}
                      value={roomNoticeDraft}
                      onChange={(e) => setRoomNoticeDraft(e.target.value)}
                      placeholder="Alterar aviso fixo desta sala para visitantes..."
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Salvar Aviso da Sala
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-[#E6E0D8]">
                    <span className="text-[11px] font-semibold text-[#44403C] flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5 text-[#C8235D]" />
                      Plano de Fundo Personalizado (PC):
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="px-2.5 py-1 rounded bg-[#1C1917] hover:bg-[#332E2B] text-white text-[11px] font-semibold cursor-pointer">
                        {activeRoom.customBackgroundImageUrl ? 'Trocar Imagem' : 'Enviar Imagem'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleUpdateActiveRoomBg}
                          className="hidden"
                        />
                      </label>
                      {activeRoom.customBackgroundImageUrl && (
                        <button
                          type="button"
                          onClick={handleClearActiveRoomBg}
                          className="px-2.5 py-1 rounded bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-[11px] font-semibold cursor-pointer"
                        >
                          Remover Fundo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Expulsar jogadores indesejados presentes na sala */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-[#57534E]">
                  Moderação de visitantes:
                </span>
                {avatarsInRoom.filter(
                  (a) => a.clientId !== clientId && a.role !== 'admin' && !a.staffRoleTier,
                ).length === 0 ? (
                  <span className="text-[11px] text-[#78716C]">
                    Nenhum outro jogador na sala no momento.
                  </span>
                ) : (
                  avatarsInRoom
                    .filter((a) => a.clientId !== clientId && a.role !== 'admin' && !a.staffRoleTier)
                    .map((guest) => (
                      <button
                        key={guest.clientId}
                        type="button"
                        onClick={() => handleKickFromMyRoom(guest)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#B91C1C] bg-white hover:bg-[#FEF2F2] border border-[#FECACA] rounded-lg transition-colors cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        Expulsar {guest.username}
                      </button>
                    ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* Chat Lateral (4 colunas) */}
        <div className="lg:col-span-4">
          <ChatBox
            roomId={activeRoomId}
            roomName={activeRoom.name}
            messages={roomMessages}
            presencesInRoom={avatarsInRoom}
            currentUsername={currentUser.username}
            currentUserRole={currentUser.role}
            currentUserIsVip={isVipAccount(currentUser)}
            modCapability={chatModCapability}
            modLabel={chatModLabel}
            sentinelLabel={
              activeSentinelBot
                ? `Staff (${activeRoomServer}): ${activeSentinelBot.displayName}`
                : undefined
            }
            mutedUntil={myMutedUntil}
            onSendMessage={handleSendChatMessage}
            onStaffCommand={handleStaffCommand}
            onSelectProfile={(username, fallback) =>
              onOpenPublicProfile(username, fallback)
            }
          />
        </div>
      </div>
      )}

      {/* Modal Interativo da Cabine de DJ (YouTube, Fila Sincronizada e Volume Individual) */}
      {showDjModal && (
        <DjBoothModal
          roomId={activeRoomId}
          roomName={activeRoom.name}
          currentTrack={currentRoomDjTrack}
          currentUser={currentUser.username}
          isHostOrStaff={canModerateRoomLocally || hasRoomModJurisdiction}
          volume={djVolume}
          isMuted={isDjAudioMuted}
          onChangeVolume={(vol) => {
            setDjVolume(vol);
            if (vol > 0 && isDjAudioMuted) setIsDjAudioMuted(false);
          }}
          onToggleMute={() => setIsDjAudioMuted((m) => !m)}
          onClose={() => setShowDjModal(false)}
          onSetTrack={handlePlayDjTrack}
          onAddToQueue={handleAddToDjQueue}
          onRemoveFromQueue={handleRemoveFromDjQueue}
          onPlayNextFromQueue={handlePlayNextFromDjQueue}
          onClearTrack={handleStopDjTrack}
        />
      )}

      {/* Modal 1: Mudar Temática das Salas Oficiais (Apenas Administrador) */}
      {showAdminThemeModal && canManageOfficialRooms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-[#DFD8CE] overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 bg-gradient-to-r from-[#2A0845] to-[#6441A5] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Palette className="w-5 h-5 text-[#F59E0B]" />
                <div>
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <span>Temática das Salas Oficiais</span>
                    <span className="text-[10px] font-extrabold px-2 py-0.5 bg-[#F59E0B] text-[#1C1917] rounded-full uppercase tracking-wider">
                      Admin
                    </span>
                  </h3>
                  <p className="text-xs text-purple-200">
                    Alterne o cenário 3D e a mobília das salas oficiais em tempo real para todos os jogadores.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminThemeModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              {/* Seletor de Escopo de Aplicação */}
              <div className="p-3.5 bg-[#FAF8F5] rounded-xl border border-[#E6E0D8]">
                <label className="block text-xs font-bold text-[#1C1917] mb-2">
                  Escopo de Aplicação da Temática:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminThemeScope('all')}
                    className={`flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                      adminThemeScope === 'all'
                        ? 'bg-[#1C1917] text-white border-[#1C1917] shadow-xs'
                        : 'bg-white text-[#57534E] border-[#D6D3D1] hover:bg-[#F5F5F4]'
                    }`}
                  >
                    <Globe className="w-4 h-4 shrink-0 text-[#F59E0B]" />
                    <span className="text-left leading-tight">
                      Todas as Salas Oficiais
                      <span className="block text-[10px] opacity-75 font-normal">
                        Servidores BR, ES e EN
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdminThemeScope('current')}
                    className={`flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                      adminThemeScope === 'current'
                        ? 'bg-[#1C1917] text-white border-[#1C1917] shadow-xs'
                        : 'bg-white text-[#57534E] border-[#D6D3D1] hover:bg-[#F5F5F4]'
                    }`}
                  >
                    <MapPin className="w-4 h-4 shrink-0 text-[#38BDF8]" />
                    <span className="text-left leading-tight">
                      Apenas Sala Atual
                      <span className="block text-[10px] opacity-75 font-normal">
                        {activeRoom.name}
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {/* Lista dos 3 Temas Oficiais */}
              <div className="space-y-3.5">
                {/* 1. Padrão Diurno (Céu Azul Limpo) */}
                <div
                  className={`p-4 rounded-xl border-2 transition-all ${
                    activeRoom.backdropTheme === 'lounge_party'
                      ? 'border-[#0284C7] bg-[#F0F9FF]'
                      : 'border-[#E6E0D8] bg-white hover:border-[#BAE6FD]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl p-2 bg-[#E0F2FE] rounded-xl shrink-0">☀️</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-[#0369A1]">
                            Terraço de Luxo (Padrão Diurno)
                          </h4>
                          {activeRoom.backdropTheme === 'lounge_party' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#0284C7] text-white rounded-full">
                              Em Uso
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#0C4A6E] mt-0.5 leading-relaxed">
                          Céu azul límpido e ensolarado, horizonte com arranha-céus iluminados, aquários integrados com peixes tropicais, piso em deck de madeira nobre e mobília VIP padrão.
                        </p>
                      </div>
                    </div>
                    <div className="flex sm:flex-col gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party', LOUNGE_PARTY_PROPS, true)
                        }
                        className="flex-1 sm:flex-initial px-3.5 py-1.5 text-xs font-bold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-lg transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                      >
                        Aplicar Tema Completo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party', activeRoom.interactiveProps || [], false)
                        }
                        className="flex-1 sm:flex-initial px-2.5 py-1 text-[11px] font-semibold text-[#0369A1] bg-white hover:bg-[#E0F2FE] border border-[#BAE6FD] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Apenas Cenário
                      </button>
                    </div>
                  </div>
                </div>

                {/* 2. Lounge Natalino (Natal) */}
                <div
                  className={`p-4 rounded-xl border-2 transition-all ${
                    activeRoom.backdropTheme === 'lounge_party_natal'
                      ? 'border-[#16A34A] bg-[#F0FDF4]'
                      : 'border-[#E6E0D8] bg-white hover:border-[#BBF7D0]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl p-2 bg-[#DCFCE7] rounded-xl shrink-0">🎄</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-[#15803D]">
                            Lounge Festivo de Natal
                          </h4>
                          {activeRoom.backdropTheme === 'lounge_party_natal' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#16A34A] text-white rounded-full">
                              Em Uso
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#14532D] mt-0.5 leading-relaxed">
                          Noite estrelada com lua mágica, Árvore de Natal com estrela radiante de Belém, mobília temática com sofás reais aveludados vermelhos e verdes, banquetas douradas e caixas de presentes.
                        </p>
                      </div>
                    </div>
                    <div className="flex sm:flex-col gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party_natal', LOUNGE_PARTY_NATAL_PROPS, true)
                        }
                        className="flex-1 sm:flex-initial px-3.5 py-1.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                      >
                        Aplicar Tema de Natal
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party_natal', activeRoom.interactiveProps || [], false)
                        }
                        className="flex-1 sm:flex-initial px-2.5 py-1 text-[11px] font-semibold text-[#15803D] bg-white hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Apenas Cenário
                      </button>
                    </div>
                  </div>
                </div>

                {/* 3. Lounge das Bruxas (Halloween) */}
                <div
                  className={`p-4 rounded-xl border-2 transition-all ${
                    activeRoom.backdropTheme === 'lounge_party_halloween'
                      ? 'border-[#EA580C] bg-[#FFF7ED]'
                      : 'border-[#E6E0D8] bg-white hover:border-[#FED7AA]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl p-2 bg-[#FFEDD5] rounded-xl shrink-0">🎃</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-[#C2410C]">
                            Lounge das Bruxas (Halloween)
                          </h4>
                          {activeRoom.backdropTheme === 'lounge_party_halloween' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#EA580C] text-white rounded-full">
                              Em Uso
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#7C2D12] mt-0.5 leading-relaxed">
                          Lua macabra alaranjada com halo místico púrpura, abóboras Jack-o'-Lantern iluminadas, névoa noturna, sofás góticos e mesas de poções encantadas.
                        </p>
                      </div>
                    </div>
                    <div className="flex sm:flex-col gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party_halloween', LOUNGE_PARTY_HALLOWEEN_PROPS, true)
                        }
                        className="flex-1 sm:flex-initial px-3.5 py-1.5 text-xs font-bold text-white bg-[#EA580C] hover:bg-[#C2410C] rounded-lg transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                      >
                        Aplicar Tema Halloween
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyOfficialTheme('lounge_party_halloween', activeRoom.interactiveProps || [], false)
                        }
                        className="flex-1 sm:flex-initial px-2.5 py-1 text-[11px] font-semibold text-[#C2410C] bg-white hover:bg-[#FFEDD5] border border-[#FED7AA] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Apenas Cenário
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-[#F5F2EC] border-t border-[#E6E0D8] flex items-center justify-between shrink-0">
              <span className="text-xs text-[#78716C]">
                As alterações propagam-se para todos os clientes conectados.
              </span>
              <button
                type="button"
                onClick={() => setShowAdminThemeModal(false)}
                className="px-4 py-1.5 text-xs font-semibold text-[#44403C] hover:text-[#1C1917] bg-white hover:bg-[#E7E5E4] border border-[#D6D3D1] rounded-lg transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Empregos nesta sala (Visível para TODOS os usuários) */}
      {showRoomJobsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Empregos nesta sala"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-[#DFD8CE] overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 bg-[#1C1917] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Briefcase className="w-5 h-5 text-[#F59E0B]" />
                <div>
                  <h3 className="text-base font-bold">
                    Empregos nesta sala
                  </h3>
                  <p className="text-xs text-stone-300">
                    {activeRoom.name} ·{' '}
                    {isCurrentRoomOfficial
                      ? 'Equipe Oficial de Suporte'
                      : 'Cargos locais exibidos apenas dentro desta sala'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRoomJobsModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-stone-300 hover:text-white cursor-pointer"
                aria-label="Fechar modal de empregos"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {isCurrentRoomOfficial ? (
                (activeRoom.supportStaff ?? []).length === 0 ? (
                  <div className="p-6 text-center rounded-xl bg-[#FAF8F5] border border-dashed border-[#DFD8CE] text-xs text-[#6B645D]">
                    Nenhum membro com cargo de <strong>Suporte</strong> nomeado nesta sala oficial no momento.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(activeRoom.supportStaff ?? []).map((supName) => (
                      <div
                        key={supName}
                        className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FCD34D] flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-full bg-gradient-to-br from-yellow-200 via-amber-400 to-yellow-600 text-[#451A03] font-black text-sm shadow-[0_0_12px_rgba(251,191,36,0.9)] ring-2 ring-yellow-200 animate-pulse flex items-center justify-center shrink-0">
                            S
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#1C1917] truncate">
                              {supName}
                            </p>
                            <p className="text-xs font-semibold text-[#92400E]">
                              Cargo Oficial: Suporte · Tire dúvidas no chat ou moderação
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowRoomJobsModal(false);
                            onOpenPublicProfile(supName);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold bg-white border border-[#FCD34D] text-[#78350F] rounded-lg hover:bg-[#FEF3C7] shrink-0 cursor-pointer"
                        >
                          Ver Perfil
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : (activeRoom.employees ?? []).length === 0 ? (
                <div className="p-6 text-center rounded-xl bg-[#FAF8F5] border border-dashed border-[#DFD8CE] text-xs text-[#6B645D]">
                  Ainda não há pessoas contratadas nesta sala.
                  {isCustomOwner &&
                    ' Clique em "Gerenciar Cargo" para contratar ou pagar colaboradores.'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(activeRoom.employees ?? []).map((emp) => (
                    <div
                      key={emp.username}
                      className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1C1917] truncate">
                          {emp.username}
                        </p>
                        <p className="text-xs font-semibold text-[#C8235D]">
                          Cargo na sala: {emp.jobTitle}
                        </p>
                        <p className="text-[11px] text-[#6B645D] mt-0.5">
                          Taxa combinada:{' '}
                          <strong className="font-mono-num text-[#1C1917]">
                            {emp.wage.toLocaleString('pt-BR')} AM
                          </strong>{' '}
                          / {emp.period === 'hora' ? 'hora' : emp.period === 'semana' ? 'semana' : 'mês'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowRoomJobsModal(false);
                          onOpenPublicProfile(emp.username);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold bg-white border border-[#E6E0D8] text-[#1C1917] rounded-lg hover:border-[#C8235D] shrink-0 cursor-pointer"
                      >
                        Perfil
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-3 bg-[#F5F2EC] border-t border-[#E6E0D8] flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowRoomJobsModal(false)}
                className="px-4 py-1.5 text-xs font-semibold text-[#1C1917] bg-white border border-[#D6D3D1] rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Gerenciar Cargo (Apenas Dono da sala de usuário OU Admin em sala oficial) */}
      {showManageJobsModal &&
        ((activeRoom.isCustom && isCustomOwner) ||
          (isCurrentRoomOfficial && canManageOfficialRooms)) && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Gerenciar Cargo"
          >
            <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-[#DFD8CE] overflow-hidden flex flex-col max-h-[90vh]">
              <div className="px-6 py-4 bg-[#1C1917] text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <UserCog className="w-5 h-5 text-[#F59E0B]" />
                  <div>
                    <h3 className="text-base font-bold">
                      Gerenciar Cargo — {activeRoom.name}
                    </h3>
                    <p className="text-xs text-stone-300">
                      {isCurrentRoomOfficial
                        ? 'Administração: Nomear jogadores ao cargo Suporte com emblema S dourado brilhante (sem poderes punitivos).'
                        : 'Dono da Sala: Contrate jogadores, defina taxa em AM (hora/semana/mês) e pague salários diretamente.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowManageJobsModal(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-stone-300 hover:text-white cursor-pointer"
                  aria-label="Fechar gerenciador de cargos"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-5">
                {jobFormError && (
                  <p className="text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-lg">
                    {jobFormError}
                  </p>
                )}
                {jobPayFeedback && (
                  <p className="text-xs font-semibold text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 rounded-lg flex items-center gap-1.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{jobPayFeedback}</span>
                  </p>
                )}

                {isCurrentRoomOfficial ? (
                  <>
                    <form onSubmit={handleAddOfficialSupport} className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#78350F] flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-gradient-to-br from-yellow-200 via-amber-400 to-yellow-600 text-[#451A03] font-black text-[9px] inline-flex items-center justify-center">
                            S
                          </span>
                          Conceder Cargo Oficial: Suporte
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setOfficialSupportScope('current')}
                            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                              officialSupportScope === 'current'
                                ? 'bg-[#1C1917] text-white'
                                : 'bg-white text-[#78350F] border border-[#FCD34D]'
                            }`}
                          >
                            Apenas nesta sala
                          </button>
                          <button
                            type="button"
                            onClick={() => setOfficialSupportScope('all')}
                            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                              officialSupportScope === 'all'
                                ? 'bg-[#1C1917] text-white'
                                : 'bg-white text-[#78350F] border border-[#FCD34D]'
                            }`}
                          >
                            Todas Salas Oficiais
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={officialSupportInput}
                          onChange={(e) => setOfficialSupportInput(e.target.value)}
                          placeholder="Nome do personagem (ex: maria)"
                          className="flex-1 px-3 py-2 text-xs bg-white border border-[#FCD34D] rounded-lg focus:outline-none focus:border-[#B45309]"
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 text-xs font-bold text-white bg-[#B45309] hover:bg-[#92400E] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Nomear Suporte
                        </button>
                      </div>

                      {avatarsInRoom.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-semibold text-[#92400E]">
                            Na sala agora:
                          </span>
                          {avatarsInRoom.map((av) => (
                            <button
                              key={av.clientId}
                              type="button"
                              onClick={() => setOfficialSupportInput(av.username)}
                              className="px-2 py-0.5 text-[11px] font-semibold bg-white border border-[#FCD34D] text-[#78350F] rounded hover:bg-[#FEF3C7] cursor-pointer"
                            >
                              {av.username}
                            </button>
                          ))}
                        </div>
                      )}
                    </form>

                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                        Suportes Ativos em {activeRoom.name} ({(activeRoom.supportStaff ?? []).length})
                      </h4>
                      {(activeRoom.supportStaff ?? []).length === 0 ? (
                        <p className="text-xs text-[#6B645D] py-3">
                          Nenhum usuário atribuído como Suporte nesta sala oficial.
                        </p>
                      ) : (
                        (activeRoom.supportStaff ?? []).map((supName) => (
                          <div
                            key={supName}
                            className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-yellow-200 via-amber-400 to-yellow-600 text-[#451A03] font-black text-xs shadow-[0_0_10px_rgba(251,191,36,0.9)] ring-1 ring-yellow-200 animate-pulse flex items-center justify-center shrink-0">
                                S
                              </span>
                              <div>
                                <p className="text-xs font-bold text-[#1C1917]">{supName}</p>
                                <p className="text-[11px] text-[#92400E] font-semibold">
                                  Suporte Oficial · Destaque na aba Moderação
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveOfficialSupport(supName)}
                              className="px-2.5 py-1 text-[11px] font-bold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <form onSubmit={handleAddOrUpdateCustomJob} className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1C1917]">
                          Dar Emprego &amp; Definir Salário em AM
                        </span>
                        <span className="text-[11px] font-semibold text-[#6B645D]">
                          Seu saldo:{' '}
                          <strong className="font-mono-num text-[#B45309]">
                            {isInfiniteAdminAccount(currentUser)
                              ? '∞ AM (Infinito)'
                              : `${playerState.starcoins.toLocaleString('pt-BR')} AM`}
                          </strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={jobTargetUsername}
                          onChange={(e) => setJobTargetUsername(e.target.value)}
                          placeholder="Nome do avatar (ex: joao)"
                          className="px-3 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                        />
                        <input
                          type="text"
                          maxLength={32}
                          value={jobTitleInput}
                          onChange={(e) => setJobTitleInput(e.target.value)}
                          placeholder="Cargo (ex: Barista, Segurança, DJ)"
                          className="px-3 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                        />
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={jobWageInput}
                            onChange={(e) => setJobWageInput(e.target.value)}
                            placeholder="Taxa de AM"
                            className="w-full px-3 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                          />
                          <span className="text-xs font-bold text-[#B45309] shrink-0">AM</span>
                        </div>
                        <select
                          value={jobPeriodInput}
                          onChange={(e) =>
                            setJobPeriodInput(e.target.value as 'hora' | 'semana' | 'mes')
                          }
                          className="px-3 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                        >
                          <option value="hora">Por Hora</option>
                          <option value="semana">Por Semana</option>
                          <option value="mes">Por Mês</option>
                        </select>
                      </div>

                      {avatarsInRoom.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-[#6B645D]">
                            Selecionar avatar presente:
                          </span>
                          {avatarsInRoom
                            .filter(
                              (av) =>
                                normalizeUsername(av.username) !==
                                normalizeUsername(currentUser.username),
                            )
                            .map((av) => (
                              <button
                                key={av.clientId}
                                type="button"
                                onClick={() => setJobTargetUsername(av.username)}
                                className="px-2 py-0.5 text-[11px] font-semibold bg-white border border-[#E6E0D8] rounded hover:border-[#C8235D] cursor-pointer"
                              >
                                {av.username}
                              </button>
                            ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[10px] text-[#6B645D]">
                          Cargos de sala não recebem emblema especial e aparecem apenas dentro desta sala.
                        </span>
                        <button
                          type="submit"
                          className="px-4 py-2 text-xs font-bold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors cursor-pointer shrink-0"
                        >
                          Salvar Cargo
                        </button>
                      </div>
                    </form>

                    <div className="space-y-2.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                        Funcionários Contratados ({(activeRoom.employees ?? []).length})
                      </h4>
                      {(activeRoom.employees ?? []).length === 0 ? (
                        <p className="text-xs text-[#6B645D] py-2">
                          Nenhum colaborador contratado nesta sala ainda.
                        </p>
                      ) : (
                        (activeRoom.employees ?? []).map((emp) => (
                          <div
                            key={emp.username}
                            className="p-3.5 rounded-xl bg-white border border-[#E6E0D8] flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1C1917]">
                                {emp.username} ·{' '}
                                <span className="text-[#C8235D]">{emp.jobTitle}</span>
                              </p>
                              <p className="text-[11px] text-[#6B645D] mt-0.5">
                                Taxa:{' '}
                                <strong className="font-mono-num text-[#1C1917]">
                                  {emp.wage.toLocaleString('pt-BR')} AM
                                </strong>{' '}
                                / {emp.period === 'hora' ? 'hora' : emp.period === 'semana' ? 'semana' : 'mês'}
                                {emp.lastPaidAt &&
                                  ` · Último pagamento: ${new Date(emp.lastPaidAt).toLocaleString('pt-BR')}`}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={payingEmployeeKey === emp.username || emp.wage <= 0}
                                onClick={() => void handlePayEmployeeSalary(emp)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                              >
                                <Coins className="w-3.5 h-3.5" />
                                <span>
                                  {payingEmployeeKey === emp.username
                                    ? 'Pagando...'
                                    : `Pagar ${emp.wage.toLocaleString('pt-BR')} AM`}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomJob(emp.username)}
                                className="px-2.5 py-1.5 text-[11px] font-bold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="px-6 py-3 bg-[#F5F2EC] border-t border-[#E6E0D8] flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setShowManageJobsModal(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-[#1C1917] bg-white border border-[#D6D3D1] rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}

    </div>
  );
};
