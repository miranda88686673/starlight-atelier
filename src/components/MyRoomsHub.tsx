import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Disc3,
  DoorOpen,
  Globe,
  Home,
  ImagePlus,
  Lock,
  Music,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { GLOBAL_ROOMS } from '../data/catalog';
import { subscribeRemoteSync } from '../core/state/socketBridge';
import { syncRoomDjStateToFirestore } from '../firebase';
import { suiteThemeToBackdrop } from '../three/roomScenes3d';
import {
  PlayerProgressState,
  PurchasableRoomItem,
  PurchasableWallpaperItem,
  RoomBackdropTheme,
  RoomDef,
  RoomDjQueuedTrack,
  RoomDjTrack,
  RoomId,
  ServerRegion,
  UserAccount,
} from '../types/game';
import {
  appendRoomMessage,
  clearRoomDjTrack,
  createCustomRoom,
  createRealtimeChannel,
  deleteCustomRoom,
  readRoomsSnapshot,
  ROOMS_STORAGE_KEY,
  setRoomDjTrack,
  SharedRoomsSnapshot,
} from '../utils/realtime';
import { soundEngine } from '../utils/sound';
import {
  getFullRoomCatalog,
  getFullWallpaperCatalog,
  inferServerRegionFromCountry,
  isPrimaryAdminAccount,
  normalizeUsername,
} from '../utils/storage';
import { DjBoothModal } from './DjBoothModal';
import { ThreeRoomThumbnail } from './three/ThreeItemThumbnail';

interface MyRoomsHubProps {
  currentUser: UserAccount;
  playerState: PlayerProgressState;
  roomCatalog?: PurchasableRoomItem[];
  wallpaperCatalog?: PurchasableWallpaperItem[];
  isAccountVip?: boolean;
  onOpenPersonalRoom: () => void;
  onEnterRoom: (roomId: RoomId) => void;
  onGoToShop: () => void;
  onGoToRoomsLobby: () => void;
}

const BACKDROP_META: Record<RoomBackdropTheme, { label: string; desc: string }> = {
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
    desc: 'Terraço de prédio de luxo com piso de madeira, paredes de vidro e aquários',
  },
  lounge_party_natal: {
    label: 'Lounge Natalino Oficial',
    desc: 'Noite festiva de Natal com árvore decorada e mobília natalina',
  },
  lounge_party_halloween: {
    label: 'Lounge de Halloween Oficial',
    desc: 'Noite de Halloween com lua mística, abóboras e mobília gótica',
  },
  ilha_tropical: {
    label: 'Ilha Tropical Oficial',
    desc: 'Ilha cercada pelo mar com cadeirinhas, coqueiros e 3 Cabines de DJ',
  },
  floresta_piquenique: {
    label: 'Floresta do Laguinho & Piquenique',
    desc: 'Floresta com laguinho de peixes, coelhos, árvores e Cabine de DJ',
  },
  ilha_coqueiro: {
    label: 'Ilha do Coqueiro & Mar',
    desc: 'Ilha cercada pelo mar com coqueiro, Cabine de DJ e peixes saltando',
  },
  chao_plano_custom: {
    label: 'Chão Plano (Fundo do PC)',
    desc: 'Piso plano livre com plano de fundo ajustável com imagem enviada do seu PC',
  },
};

const FREE_BASE_BACKDROPS: RoomBackdropTheme[] = ['chao_plano_custom'];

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
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export const MyRoomsHub: React.FC<MyRoomsHubProps> = ({
  currentUser,
  playerState,
  roomCatalog,
  wallpaperCatalog,
  onOpenPersonalRoom,
  onEnterRoom,
  onGoToShop,
  onGoToRoomsLobby,
}) => {
  const [snapshot, setSnapshot] = useState<SharedRoomsSnapshot>(() => readRoomsSnapshot());
  const channelRef = useRef<BroadcastChannel | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSubtitle, setNewRoomSubtitle] = useState('');
  const [newRoomNotice, setNewRoomNotice] = useState('');
  const [newRoomBackdrop, setNewRoomBackdrop] =
    useState<RoomBackdropTheme>('chao_plano_custom');
  const [newRoomWallpaperId, setNewRoomWallpaperId] = useState('');
  const [newRoomCustomBgUrl, setNewRoomCustomBgUrl] = useState('');
  const [bgUploadError, setBgUploadError] = useState<string | null>(null);
  const [newRoomVisibility, setNewRoomVisibility] = useState<'public' | 'private'>(
    'public',
  );
  const [newRoomPassword, setNewRoomPassword] = useState('');
  const [newRoomServer, setNewRoomServer] = useState<ServerRegion>(() =>
    inferServerRegionFromCountry(playerState.countryCode),
  );
  const [enterImmediatelyAfterCreate, setEnterImmediatelyAfterCreate] =
    useState(false);

  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);
  const [djEditingRoom, setDjEditingRoom] = useState<RoomDef | null>(null);
  const [djVolume, setDjVolume] = useState(75);
  const [djMuted, setDjMuted] = useState(false);
  const [serverFilter, setServerFilter] = useState<'ALL' | ServerRegion>('ALL');
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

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
        playerState.ownedRoomTemplateIds ??
          resolvedRoomCatalog.filter((r) => r.starter).map((r) => r.id),
      ),
    [playerState.ownedRoomTemplateIds, resolvedRoomCatalog],
  );
  const ownedWallpaperSet = useMemo(
    () =>
      new Set(
        playerState.ownedWallpaperIds ??
          resolvedWallpaperCatalog.filter((w) => w.starter).map((w) => w.id),
      ),
    [playerState.ownedWallpaperIds, resolvedWallpaperCatalog],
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

  const isAdminUser =
    currentUser.role === 'admin' || isPrimaryAdminAccount(currentUser);

  // Sincroniza alterações em tempo real de salas e músicas
  useEffect(() => {
    const channel = createRealtimeChannel();
    channelRef.current = channel;
    setSnapshot(readRoomsSnapshot());

    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === 'rooms:sync' && event.data.snapshot) {
          setSnapshot(event.data.snapshot as SharedRoomsSnapshot);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === ROOMS_STORAGE_KEY) {
        setSnapshot(readRoomsSnapshot());
      }
    };
    window.addEventListener('storage', onStorage);

    const unsubscribeRemote = subscribeRemoteSync({
      onRoomSnapshotSync: (next) => {
        setSnapshot(next);
      },
      onDjSynced: ({ roomId, track }) => {
        setSnapshot((prev) => {
          const nextTracks = { ...(prev.djTracksByRoom ?? {}) };
          if (track) nextTracks[roomId] = track;
          else delete nextTracks[roomId];
          return { ...prev, djTracksByRoom: nextTracks };
        });
      },
    });

    return () => {
      window.removeEventListener('storage', onStorage);
      unsubscribeRemote();
      channel?.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!feedbackToast) return;
    const t = window.setTimeout(() => setFeedbackToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [feedbackToast]);

  const myCreatedRooms = useMemo(() => {
    const me = normalizeUsername(currentUser.username);
    return snapshot.customRooms.filter((r) => {
      const ownerMatch = Boolean(r.ownerId && r.ownerId === currentUser.id);
      const creatorMatch = Boolean(
        r.creatorUsername && normalizeUsername(r.creatorUsername) === me,
      );
      if (!ownerMatch && !creatorMatch) return false;
      if (serverFilter !== 'ALL' && (r.serverRegion ?? 'BR') !== serverFilter) {
        return false;
      }
      return true;
    });
  }, [snapshot.customRooms, currentUser.id, currentUser.username, serverFilter]);

  const adminOfficialRooms = useMemo(() => {
    if (!isAdminUser) return [];
    return GLOBAL_ROOMS.map((g) => {
      const override = snapshot.officialOverrides?.[g.id];
      return override ? { ...g, ...override } : g;
    }).filter((r) =>
      serverFilter === 'ALL' ? true : (r.serverRegion ?? 'BR') === serverFilter,
    );
  }, [isAdminUser, snapshot.officialOverrides, serverFilter]);

  const presencesByRoom = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.values(snapshot.presences).forEach((p) => {
      if (!p || !p.roomId) return;
      counts[p.roomId] = (counts[p.roomId] ?? 0) + 1;
    });
    return counts;
  }, [snapshot.presences]);

  const personalRoomWallpaper = useMemo(
    () =>
      resolvedWallpaperCatalog.find(
        (w) => w.id === playerState.suite.wallpaperId,
      ),
    [resolvedWallpaperCatalog, playerState.suite.wallpaperId],
  );

  const handleUploadNewRoomBg = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBgUploadError(null);
    if (!file.type.startsWith('image/')) {
      setBgUploadError(
        'Selecione um arquivo de imagem válido (PNG, JPG ou WEBP).',
      );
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

  const handleOpenCreateWithBackdrop = (backdrop: RoomBackdropTheme) => {
    soundEngine.playEquip();
    setNewRoomBackdrop(backdrop);
    setShowCreateModal(true);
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
        newRoomSubtitle.trim() ||
        `Ambiente exclusivo criado por ${currentUser.username}`,
      backdropTheme: newRoomBackdrop,
      wallpaperId: newRoomWallpaperId || undefined,
      customBackgroundImageUrl: newRoomCustomBgUrl || undefined,
      walkMinY: 2,
      walkMaxY: 98,
      visibility: newRoomVisibility,
      serverRegion: newRoomServer,
      password:
        newRoomVisibility === 'private' ? newRoomPassword.trim() : undefined,
      inviteCode: newRoomVisibility === 'private' ? inviteCode : undefined,
      ownerId: currentUser.id,
      creatorUsername: currentUser.username,
      roomNotice: newRoomNotice.trim() || undefined,
      isCustom: true,
    };

    soundEngine.playPurchase();
    const nextSnap = createCustomRoom(created, channelRef.current);
    setSnapshot(nextSnap);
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

    if (enterImmediatelyAfterCreate) {
      onEnterRoom(created.id);
    } else {
      setFeedbackToast(`Sala "${created.name}" criada e salva em Minhas Salas.`);
    }
  };

  const handleDeleteRoom = (room: RoomDef) => {
    soundEngine.playModAction();
    const nextSnap = deleteCustomRoom(room.id, channelRef.current);
    setSnapshot(nextSnap);
    setConfirmDeleteRoomId(null);
    setFeedbackToast(`Sala "${room.name}" removida.`);
  };

  // Controle de música YouTube por sala diretamente de Minhas Salas
  const djEditingTrack = djEditingRoom
    ? snapshot.djTracksByRoom?.[djEditingRoom.id]
    : undefined;

  const handleSetDjTrackForRoom = (newTrack: RoomDjTrack) => {
    if (!djEditingRoom) return;
    soundEngine.playEquip();
    const nextSnap = setRoomDjTrack(
      djEditingRoom.id,
      newTrack,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void syncRoomDjStateToFirestore(djEditingRoom.id, newTrack).catch(
      () => undefined,
    );
    const noticeSnap = appendRoomMessage(
      djEditingRoom.id,
      {
        id: `msg_dj_${Date.now()}`,
        roomId: djEditingRoom.id,
        senderUsername: 'Cabine de DJ 🎧',
        senderRole: 'system',
        text: `🎶 Nova música tocando: "${newTrack.title}" (selecionada por ${newTrack.addedBy})`,
        createdAt: Date.now(),
      },
      null,
      channelRef.current,
    );
    setSnapshot(noticeSnap);
    setFeedbackToast(
      `Música do YouTube atualizada em "${djEditingRoom.name}".`,
    );
  };

  const handleAddDjQueueForRoom = (item: RoomDjQueuedTrack) => {
    if (!djEditingRoom) return;
    soundEngine.playEquip();
    if (!djEditingTrack) {
      handleSetDjTrackForRoom({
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
    const nextTrack: RoomDjTrack = {
      ...djEditingTrack,
      queue: [...(djEditingTrack.queue ?? []), item],
    };
    const nextSnap = setRoomDjTrack(
      djEditingRoom.id,
      nextTrack,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void syncRoomDjStateToFirestore(djEditingRoom.id, nextTrack).catch(
      () => undefined,
    );
  };

  const handleRemoveDjQueueForRoom = (queueItemId: string) => {
    if (!djEditingRoom || !djEditingTrack) return;
    const nextTrack: RoomDjTrack = {
      ...djEditingTrack,
      queue: (djEditingTrack.queue ?? []).filter((q) => q.id !== queueItemId),
    };
    const nextSnap = setRoomDjTrack(
      djEditingRoom.id,
      nextTrack,
      channelRef.current,
    );
    setSnapshot(nextSnap);
    void syncRoomDjStateToFirestore(djEditingRoom.id, nextTrack).catch(
      () => undefined,
    );
  };

  const handlePlayNextDjQueueForRoom = () => {
    if (!djEditingRoom || !djEditingTrack) return;
    const queue = djEditingTrack.queue ?? [];
    if (queue.length === 0) return;
    const [nextItem, ...rest] = queue;
    handleSetDjTrackForRoom({
      videoId: nextItem.videoId,
      youtubeUrl: nextItem.youtubeUrl,
      title: nextItem.title,
      addedBy: nextItem.addedBy,
      startedAt: Date.now(),
      isPlaying: true,
      queue: rest,
    });
  };

  const handleClearDjTrackForRoom = () => {
    if (!djEditingRoom) return;
    soundEngine.playModAction();
    const nextSnap = clearRoomDjTrack(djEditingRoom.id, channelRef.current);
    setSnapshot(nextSnap);
    void syncRoomDjStateToFirestore(djEditingRoom.id, null).catch(
      () => undefined,
    );
    setFeedbackToast(`Música encerrada em "${djEditingRoom.name}".`);
  };

  return (
    <div className="space-y-8">
      {/* Cabeçalho Editorial da Aba Minhas Salas */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#E6E0D8]">
        <div>
          <p className="text-xs font-semibold text-[#C8235D] uppercase tracking-wider">
            Patrimônio &amp; Ambientes de @{currentUser.username}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#1C1917] mt-1">
            Minhas Salas
          </h1>
          <p className="text-sm text-[#57534E] mt-1.5 max-w-2xl">
            Gerencie seu quarto pessoal 3D decorável e todas as suas salas criadas nos servidores BR, ES e EN — com música do YouTube conectada em cada ambiente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.playEquip();
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Criar Nova Sala
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playEquip();
              onOpenPersonalRoom();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] border border-[#DFD8CE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Home className="w-4 h-4 text-[#C8235D]" />
            Decorar Quarto Pessoal 3D
          </button>

          <button
            type="button"
            onClick={onGoToRoomsLobby}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#44403C] bg-white hover:bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            Ir para Lobby Público
          </button>
        </div>
      </section>

      {feedbackToast && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FDF2F5] border border-[#F3D0DC] text-xs text-[#1C1917]"
        >
          <span className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-[#C8235D] shrink-0" />
            {feedbackToast}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackToast(null)}
            className="p-1 text-[#6B645D] hover:text-[#1C1917] cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. Quarto Pessoal 3D (antiga Suíte) */}
      <section className="bg-white border border-[#E6E0D8] rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 h-56 lg:h-auto min-h-[220px] relative bg-[#1D162B] border-b lg:border-b-0 lg:border-r border-[#E6E0D8]">
            <ThreeRoomThumbnail
              theme={suiteThemeToBackdrop(playerState.suite.theme)}
              wallpaper={personalRoomWallpaper}
              alt="Quarto Pessoal 3D"
              className="w-full h-full object-cover"
            />
            <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#1C1917]/85 text-white">
              Quarto Pessoal 3D
            </span>
          </div>

          <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
            <div>
              <p className="text-xs font-medium text-[#6B645D]">
                Residência Privativa · {playerState.suite.items.length}{' '}
                {playerState.suite.items.length === 1
                  ? 'móvel posicionado'
                  : 'móveis posicionados'}
                {personalRoomWallpaper ? ` · ${personalRoomWallpaper.name}` : ''}
              </p>
              <h2 className="font-display text-2xl font-bold text-[#1C1917] mt-1">
                Apartamento de @{currentUser.username}
              </h2>
              <p className="text-sm text-[#57534E] mt-1.5 leading-relaxed">
                Posicione móveis, vitrolas, jukeboxes e cabines de DJ em 3D. Qualquer item musical colocado no quarto reproduz YouTube ao clicar.
              </p>

              <div className="mt-4 p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] flex items-center gap-3">
                <Disc3 className="w-5 h-5 text-[#C8235D] shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#6B645D] uppercase tracking-wider">
                    Player YouTube do Quarto Pessoal
                  </p>
                  <p className="text-xs font-semibold text-[#1C1917] truncate mt-0.5">
                    {playerState.suite.djTrack?.videoId
                      ? playerState.suite.djTrack.title
                      : 'Nenhuma música ativa — clique em um móvel musical ao entrar'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#EFEAE3]">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playEquip();
                  onOpenPersonalRoom();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Entrar e Decorar Quarto 3D
              </button>

              <button
                type="button"
                onClick={onGoToShop}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Comprar Móveis &amp; Caixas de Som
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Todas as Salas Criadas pelo Usuário */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1C1917]">
              Salas Criadas por Você ({myCreatedRooms.length})
            </h2>
            <p className="text-xs text-[#6B645D] mt-0.5">
              Todas as suas salas sociais públicas e privadas em todos os servidores.
            </p>
          </div>

          <div className="flex items-center gap-1.5 bg-white border border-[#E6E0D8] rounded-lg p-1 self-start">
            {(['ALL', 'BR', 'ES', 'EN'] as const).map((srv) => (
              <button
                key={srv}
                type="button"
                onClick={() => setServerFilter(srv)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  serverFilter === srv
                    ? 'bg-[#1C1917] text-white'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {srv === 'ALL' ? 'Todos' : srv}
              </button>
            ))}
          </div>
        </div>

        {myCreatedRooms.length === 0 ? (
          <div className="bg-white border border-dashed border-[#D6CEC2] rounded-2xl p-8 text-center">
            <DoorOpen className="w-8 h-8 text-[#9E9589] mx-auto" />
            <h3 className="font-display text-xl font-bold text-[#1C1917] mt-3">
              Você ainda não criou salas{serverFilter !== 'ALL' ? ` no servidor ${serverFilter}` : ''}
            </h3>
            <p className="text-xs text-[#57534E] mt-1.5 max-w-md mx-auto">
              Crie salas públicas ou privadas para receber amigos, mobiliar em 3D e sincronizar playlists do YouTube em tempo real.
            </p>
            <button
              type="button"
              onClick={() => {
                soundEngine.playEquip();
                setShowCreateModal(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Criar Minha Primeira Sala
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {myCreatedRooms.map((room) => {
              const onlineCount = presencesByRoom[room.id] ?? 0;
              const activeTrack = snapshot.djTracksByRoom?.[room.id];
              const roomWallpaper = resolvedWallpaperCatalog.find(
                (w) => w.id === room.wallpaperId,
              );
              const isConfirmingDelete = confirmDeleteRoomId === room.id;

              return (
                <article
                  key={room.id}
                  className="bg-white border border-[#E6E0D8] rounded-2xl overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="h-40 relative bg-[#1D162B] border-b border-[#EFEAE3] overflow-hidden">
                      {room.customBackgroundImageUrl ? (
                        <img
                          src={room.customBackgroundImageUrl}
                          alt={room.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ThreeRoomThumbnail
                          theme={room.backdropTheme}
                          wallpaper={roomWallpaper}
                          alt={room.name}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#1C1917]/85 text-white">
                        {BACKDROP_META[room.backdropTheme]?.label ?? room.backdropTheme}
                      </span>
                      {room.visibility === 'private' && (
                        <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[#1C1917]/85 text-amber-200">
                          <Lock className="w-3 h-3" />
                          Privada
                        </span>
                      )}
                    </div>

                    <div className="p-4 space-y-2">
                      <p className="text-[11px] font-medium text-[#6B645D]">
                        Servidor {room.serverRegion ?? 'BR'} ·{' '}
                        {room.visibility === 'private' ? 'Privada' : 'Pública'} ·{' '}
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Users className="w-3 h-3 inline" />
                          {onlineCount} online
                        </span>
                      </p>

                      <h3 className="font-display text-xl font-bold text-[#1C1917] leading-snug">
                        {room.name}
                      </h3>
                      <p className="text-xs text-[#57534E] line-clamp-2">
                        {room.subtitle}
                      </p>

                      {room.visibility === 'private' && room.inviteCode && (
                        <p className="text-[11px] font-mono-num text-[#6B645D]">
                          Código: <strong className="text-[#1C1917]">{room.inviteCode}</strong>
                          {room.password ? ` · Senha: ${room.password}` : ''}
                        </p>
                      )}

                      <div className="pt-2 border-t border-[#EFEAE3] flex items-center gap-2 text-xs">
                        <Music className="w-3.5 h-3.5 text-[#C8235D] shrink-0" />
                        <span className="truncate text-[#44403C]">
                          {activeTrack?.videoId
                            ? `Tocando: ${activeTrack.title}`
                            : 'Sem música do YouTube configurada'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-1 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEnterRoom(room.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <DoorOpen className="w-3.5 h-3.5" />
                      Entrar na Sala
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playEquip();
                        setDjEditingRoom(room);
                      }}
                      title="Configurar música do YouTube desta sala"
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Disc3 className="w-3.5 h-3.5 text-[#C8235D]" />
                      YouTube
                    </button>

                    {isConfirmingDelete ? (
                      <div className="w-full flex items-center justify-between gap-2 pt-2 border-t border-[#EFEAE3]">
                        <span className="text-[11px] font-semibold text-[#B91C1C]">
                          Excluir esta sala?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(room)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoomId(null)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#44403C] bg-[#F5F2EC] rounded cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRoomId(room.id)}
                        title="Excluir sala"
                        aria-label={`Excluir sala ${room.name}`}
                        className="p-2 text-[#6B645D] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Salas Oficiais (Visível para Administrador para gerenciamento rápido de YouTube e acesso) */}
      {isAdminUser && adminOfficialRooms.length > 0 && (
        <section className="space-y-4 pt-2 border-t border-[#E6E0D8]">
          <div>
            <p className="text-[11px] font-semibold text-[#C8235D] uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Gerenciamento Administrativo
            </p>
            <h2 className="font-display text-2xl font-bold text-[#1C1917] mt-0.5">
              Salas Oficiais &amp; Lobby Principal ({adminOfficialRooms.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {adminOfficialRooms.map((room) => {
              const onlineCount = presencesByRoom[room.id] ?? 0;
              const activeTrack = snapshot.djTracksByRoom?.[room.id];
              return (
                <article
                  key={room.id}
                  className="bg-white border border-[#E6E0D8] rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <p className="text-[11px] font-medium text-[#6B645D]">
                      Oficial · Servidor {room.serverRegion ?? 'BR'} ·{' '}
                      <span className="font-mono-num">{onlineCount} online</span>
                    </p>
                    <h3 className="text-base font-bold text-[#1C1917] mt-0.5">
                      {room.name}
                    </h3>
                    <p className="text-xs text-[#57534E] line-clamp-1 mt-0.5">
                      {room.subtitle}
                    </p>
                    <div className="mt-2.5 pt-2 border-t border-[#EFEAE3] flex items-center gap-1.5 text-xs text-[#44403C]">
                      <Music className="w-3.5 h-3.5 text-[#C8235D] shrink-0" />
                      <span className="truncate">
                        {activeTrack?.videoId
                          ? activeTrack.title
                          : 'Nenhuma música configurada'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEnterRoom(room.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <DoorOpen className="w-3.5 h-3.5" />
                      Entrar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playEquip();
                        setDjEditingRoom(room);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Disc3 className="w-3.5 h-3.5 text-[#C8235D]" />
                      Música YouTube
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Modelos de Salas Desbloqueados */}
      <section className="space-y-4 pt-2 border-t border-[#E6E0D8]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1C1917]">
              Modelos de Salas Desbloqueados ({unlockedCreateBackdrops.length})
            </h2>
            <p className="text-xs text-[#6B645D] mt-0.5">
              Escolha um cenário desbloqueado na Starplaza para abrir uma nova sala imediatamente.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToShop}
            className="text-xs font-semibold text-[#C8235D] hover:underline cursor-pointer"
          >
            Ver mais modelos na Starplaza
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {unlockedCreateBackdrops.map((themeKey) => {
            const meta = BACKDROP_META[themeKey];
            return (
              <div
                key={themeKey}
                className="bg-white border border-[#E6E0D8] rounded-xl p-3 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="h-24 rounded-lg overflow-hidden border border-[#EFEAE3] bg-[#1D162B] mb-2.5">
                    <ThreeRoomThumbnail
                      theme={themeKey}
                      alt={meta.label}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <h3 className="text-xs font-bold text-[#1C1917]">{meta.label}</h3>
                  <p className="text-[11px] text-[#6B645D] line-clamp-2 mt-0.5">
                    {meta.desc}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenCreateWithBackdrop(themeKey)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C8235D]" />
                  Criar com este modelo
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Modal Criar Nova Sala */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-[#1C1917]/55 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Criar nova sala"
        >
          <div className="bg-white border border-[#E6E0D8] rounded-2xl max-w-2xl w-full p-6 my-8 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#EFEAE3]">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#1C1917]">
                  Criar Nova Sala em Minhas Salas
                </h2>
                <p className="text-xs text-[#6B645D] mt-0.5">
                  Personalize o cenário, servidor, privacidade e sincronização de música do YouTube.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-[#6B645D] hover:text-[#1C1917] cursor-pointer"
                aria-label="Fechar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoomSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Nome da sala
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={38}
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="Ex: Lounge Privado da Bia"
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
                    placeholder="Ex: Deep House no DJ!"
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
                    placeholder="Ex: Encontro para curtir músicas e looks"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">
                    Servidor Regional da Sala
                  </span>
                  <select
                    value={newRoomServer}
                    onChange={(e) =>
                      setNewRoomServer(e.target.value as ServerRegion)
                    }
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  >
                    <option value="BR">Servidor Brasileiro (BR)</option>
                    <option value="ES">Servidor Español (ES)</option>
                    <option value="EN">English Server (EN)</option>
                  </select>
                </label>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#44403C] mb-1.5">
                  Modelos de Sala Desbloqueados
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
                          <ThreeRoomThumbnail
                            theme={themeKey}
                            alt={meta.label}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="text-xs font-semibold text-[#1C1917] leading-tight">
                          {meta.label}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {lockedStarplazaRooms.length > 0 && (
                  <p className="mt-2 text-[11px] text-[#6B645D]">
                    Há mais {lockedStarplazaRooms.length} modelos exclusivos disponíveis na{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateModal(false);
                        onGoToShop();
                      }}
                      className="font-semibold text-[#C8235D] hover:underline cursor-pointer"
                    >
                      Starplaza
                    </button>
                    .
                  </p>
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

              <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5 text-[#C8235D]" />
                      Imagem de Plano de Fundo do PC
                    </p>
                    <p className="text-[11px] text-[#6B645D]">
                      Ideal para o Chão Plano: escolha qualquer imagem do seu computador.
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
                  <p className="text-[11px] text-[#B91C1C] font-medium">
                    {bgUploadError}
                  </p>
                )}
                {newRoomCustomBgUrl && (
                  <div className="h-24 w-full rounded-lg overflow-hidden border border-[#DFD8CE]">
                    <img
                      src={newRoomCustomBgUrl}
                      alt="Prévia do plano de fundo"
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
                    Senha de entrada (mínimo 2 caracteres)
                  </span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={24}
                    value={newRoomPassword}
                    onChange={(e) => setNewRoomPassword(e.target.value)}
                    placeholder="Ex: 1234"
                    className="mt-1.5 w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  />
                </label>
              )}

              <label className="flex items-center gap-2 text-xs text-[#44403C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enterImmediatelyAfterCreate}
                  onChange={(e) =>
                    setEnterImmediatelyAfterCreate(e.target.checked)
                  }
                  className="rounded border-[#D6CEC2] text-[#C8235D] focus:ring-[#C8235D]"
                />
                Entrar na sala imediatamente após criar
              </label>

              <div className="pt-3 border-t border-[#EFEAE3] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#44403C] bg-[#F5F2EC] hover:bg-[#EAE4DA] rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Criar Sala
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal YouTube para Sala Selecionada */}
      {djEditingRoom && (
        <DjBoothModal
          roomId={djEditingRoom.id}
          roomName={djEditingRoom.name}
          currentTrack={djEditingTrack}
          currentUser={currentUser.username}
          isHostOrStaff={true}
          volume={djVolume}
          isMuted={djMuted}
          onChangeVolume={setDjVolume}
          onToggleMute={() => setDjMuted((prev) => !prev)}
          onSetTrack={handleSetDjTrackForRoom}
          onAddToQueue={handleAddDjQueueForRoom}
          onRemoveFromQueue={handleRemoveDjQueueForRoom}
          onPlayNextFromQueue={handlePlayNextDjQueueForRoom}
          onClearTrack={handleClearDjTrackForRoom}
          onClose={() => setDjEditingRoom(null)}
        />
      )}
    </div>
  );
};
