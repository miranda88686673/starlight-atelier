import React, { useMemo, useState } from 'react';
import {
  Award,
  Check,
  Crown,
  Gift,
  Lock,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import {
  ACHIEVEMENTS_CATALOG,
  ClothingItem,
  EventTrophyAward,
  EventTrophyVisualVariant,
  MarketListing,
  PlayerProgressState,
  UserAccount,
  WorldModerationState,
} from '../types/game';
import { GLOBAL_ROOMS } from '../data/catalog';
import { SharedRoomsSnapshot } from '../utils/realtime';
import { normalizeUsername } from '../utils/storage';

interface TrophyGlassShelfProps {
  account: UserAccount;
  playerState: PlayerProgressState;
  catalog: ClothingItem[];
  marketListings: MarketListing[];
  roomsSnapshot: SharedRoomsSnapshot;
  worldState?: WorldModerationState;
  onAwardEventTrophy?: (input: {
    targetUsername: string;
    title: string;
    eventName: string;
    description: string;
    visualVariant: EventTrophyVisualVariant;
  }) => { ok: true } | { ok: false; error: string };
}

type TrophyVisualKind =
  | 'diamond_cup'
  | 'number_5'
  | 'purple_diamond_cup'
  | 'crimson_stars_cup'
  | 'glowing_s'
  | 'ach_first_step'
  | 'ach_social'
  | 'ach_trader'
  | 'ach_vip'
  | 'ach_architect'
  | 'ach_legend'
  | 'event_emerald'
  | 'event_gold_crown'
  | 'event_neon_star';

interface ShelfTrophyItem {
  id: string;
  tier: 'honra' | 'conquista' | 'evento';
  title: string;
  subtitle: string;
  criteria: string;
  unlocked: boolean;
  progressText: string;
  accentHex: string;
  visualKind: TrophyVisualKind;
  awardMeta?: string;
}

/** Calcula idade real da conta em anos a partir de 'DD/MM/YYYY' ou ISO */
export function computeAccountAgeYears(createdAt?: string): number {
  if (!createdAt) return 0;
  const trimmed = createdAt.trim();
  let dateObj: Date | null = null;

  const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]) - 1;
    const year = Number(brMatch[3]);
    dateObj = new Date(year, month, day);
  } else {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      dateObj = parsed;
    }
  }

  if (!dateObj || Number.isNaN(dateObj.getTime())) return 0;
  const diffMs = Date.now() - dateObj.getTime();
  if (diffMs <= 0) return 0;
  return diffMs / (365.2425 * 24 * 60 * 60 * 1000);
}

const EVENT_PRESETS: Array<{
  id: string;
  title: string;
  eventName: string;
  description: string;
  visualVariant: EventTrophyVisualVariant;
}> = [
  {
    id: 'desfile_gala',
    title: 'Estrela da Passarela Oficial',
    eventName: 'Desfile Oficial de Gala',
    description: 'Conquistado ao brilhar no Desfile Oficial promovido pela Staff do Nocturne Vale Club.',
    visualVariant: 'gold_crown',
  },
  {
    id: 'festa_vip',
    title: 'Diamante da Noite VIP',
    eventName: 'Festa Oficial do Clube',
    description: 'Troféu comemorativo entregue pela Staff durante evento oficial nas salas.',
    visualVariant: 'diamond_cup',
  },
  {
    id: 'caca_tesouro',
    title: 'Cristal do Caçador Oficial',
    eventName: 'Caça ao Tesouro da Staff',
    description: 'Conquistado ao desvendar os desafios do evento oficial da comunidade.',
    visualVariant: 'emerald_crystal',
  },
  {
    id: 'fogueira_carmesim',
    title: 'Cálice Estelar do Evento',
    eventName: 'Torneio Estelar Oficial',
    description: 'Premiação máxima concedida pela equipe oficial do jogo em evento especial.',
    visualVariant: 'crimson_stars',
  },
];

const TrophySvgArtwork: React.FC<{
  kind: TrophyVisualKind;
  unlocked: boolean;
  accentHex: string;
}> = ({ kind, unlocked, accentHex }) => {
  const lockedOpacity = unlocked ? 1 : 0.42;

  return (
    <div
      className={`relative w-24 h-28 flex items-center justify-center select-none transition-transform duration-300 group-hover:-translate-y-1 ${
        unlocked ? '' : 'grayscale opacity-65'
      }`}
    >
      {/* Halo luminoso para troféus desbloqueados */}
      {unlocked && (
        <div
          className="absolute inset-2 rounded-full blur-md opacity-45 pointer-events-none"
          style={{ background: accentHex }}
        />
      )}

      {/* Estrelas subindo para a Taça Vermelha Carmesim da Staff */}
      {unlocked && kind === 'crimson_stars_cup' && (
        <div className="absolute inset-0 pointer-events-none overflow-visible">
          <span className="trophy-rising-star trophy-star-1">★</span>
          <span className="trophy-rising-star trophy-star-2">✦</span>
          <span className="trophy-rising-star trophy-star-3">★</span>
          <span className="trophy-rising-star trophy-star-4">✦</span>
        </div>
      )}

      {/* Brilho pulsante para S Brilhante e Taças de Diamante */}
      {unlocked &&
        (kind === 'diamond_cup' ||
          kind === 'purple_diamond_cup' ||
          kind === 'glowing_s') && (
          <div className="absolute inset-0 pointer-events-none">
            <span className="trophy-glint trophy-glint-1">✦</span>
            <span className="trophy-glint trophy-glint-2">✦</span>
          </div>
        )}

      <svg
        viewBox="0 0 96 112"
        className="relative z-10 w-full h-full drop-shadow-[0_6px_12px_rgba(15,23,42,0.28)]"
        style={{ opacity: lockedOpacity }}
      >
        <defs>
          <linearGradient id="diamondGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="35%" stopColor="#BAE6FD" />
            <stop offset="70%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#E0F2FE" />
          </linearGradient>
          <linearGradient id="purpleDiamondGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5D0FE" />
            <stop offset="35%" stopColor="#C084FC" />
            <stop offset="72%" stopColor="#7E22CE" />
            <stop offset="100%" stopColor="#E9D5FF" />
          </linearGradient>
          <linearGradient id="crimsonGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="40%" stopColor="#DC143C" />
            <stop offset="85%" stopColor="#881337" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
          <linearGradient id="goldGlowGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FEF9C3" />
            <stop offset="45%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
          <linearGradient id="emeraldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#D1FAE5" />
            <stop offset="50%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
          <linearGradient id="plinthGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
        </defs>

        {/* Base de vidro/pedestal comum */}
        <polygon points="24,96 72,96 78,106 18,106" fill="url(#plinthGrad)" stroke="#94A3B8" strokeWidth="1" />
        <rect x="28" y="90" width="40" height="6" rx="2" fill="#475569" stroke="#CBD5E1" strokeWidth="0.7" />
        <rect x="34" y="98" width="28" height="4" rx="1" fill={accentHex} opacity="0.7" />

        {kind === 'diamond_cup' && (
          <g>
            {/* Alças de cristal */}
            <path d="M27,26 C12,26 12,50 28,50" fill="none" stroke="#E0F2FE" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M69,26 C84,26 84,50 68,50" fill="none" stroke="#E0F2FE" strokeWidth="3.5" strokeLinecap="round" />
            {/* Haste */}
            <polygon points="44,64 52,64 55,90 41,90" fill="url(#diamondGrad)" stroke="#FFFFFF" strokeWidth="0.8" />
            {/* Copa facetada de diamante */}
            <polygon points="24,20 72,20 64,58 48,68 32,58" fill="url(#diamondGrad)" stroke="#FFFFFF" strokeWidth="1.2" />
            <polygon points="24,20 48,20 48,68 32,58" fill="#FFFFFF" opacity="0.24" />
            <polygon points="32,20 48,42 64,20" fill="#FFFFFF" opacity="0.48" />
            <polygon points="48,10 56,18 48,24 40,18" fill="#E0F2FE" stroke="#FFFFFF" strokeWidth="1" />
          </g>
        )}

        {kind === 'purple_diamond_cup' && (
          <g>
            <path d="M27,26 C11,26 11,50 28,50" fill="none" stroke="#E9D5FF" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M69,26 C85,26 85,50 68,50" fill="none" stroke="#E9D5FF" strokeWidth="3.5" strokeLinecap="round" />
            <polygon points="44,64 52,64 55,90 41,90" fill="url(#purpleDiamondGrad)" stroke="#F5D0FE" strokeWidth="0.8" />
            <polygon points="24,20 72,20 64,58 48,68 32,58" fill="url(#purpleDiamondGrad)" stroke="#F5D0FE" strokeWidth="1.2" />
            <polygon points="24,20 48,20 48,68 32,58" fill="#FFFFFF" opacity="0.18" />
            <polygon points="34,20 48,44 62,20" fill="#F5D0FE" opacity="0.42" />
            <polygon points="48,9 57,18 48,26 39,18" fill="#D946EF" stroke="#FAE8FF" strokeWidth="1" />
          </g>
        )}

        {kind === 'crimson_stars_cup' && (
          <g>
            <path d="M26,27 C11,27 11,51 28,51" fill="none" stroke="#FDA4AF" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M70,27 C85,27 85,51 68,51" fill="none" stroke="#FDA4AF" strokeWidth="3.5" strokeLinecap="round" />
            <polygon points="43,64 53,64 56,90 40,90" fill="url(#crimsonGrad)" stroke="#FDA4AF" strokeWidth="0.8" />
            <path d="M24,22 L72,22 L65,56 Q48,72 31,56 Z" fill="url(#crimsonGrad)" stroke="#FECDD3" strokeWidth="1.2" />
            <path d="M27,25 L48,25 L48,64 Q36,61 32,54 Z" fill="#FFFFFF" opacity="0.16" />
            <polygon points="48,32 51,39 59,39 53,44 55,51 48,47 41,51 43,44 37,39 45,39" fill="#FEF08A" stroke="#FFFBEB" strokeWidth="0.7" />
          </g>
        )}

        {kind === 'number_5' && (
          <g>
            {/* Coluna suporte do número 5 */}
            <rect x="42" y="74" width="12" height="16" rx="2" fill="url(#goldGlowGrad)" />
            {/* Escultura 3D do número 5 */}
            <text
              x="49"
              y="76"
              textAnchor="middle"
              fontFamily="Georgia, serif"
              fontWeight="900"
              fontSize="66"
              fill="#78350F"
            >
              5
            </text>
            <text
              x="47"
              y="74"
              textAnchor="middle"
              fontFamily="Georgia, serif"
              fontWeight="900"
              fontSize="66"
              fill="url(#goldGlowGrad)"
              stroke="#FEF9C3"
              strokeWidth="1.5"
            >
              5
            </text>
            <polygon points="48,10 52,16 48,22 44,16" fill="#FEF08A" />
          </g>
        )}

        {kind === 'glowing_s' && (
          <g>
            {/* Halo circular dourado atrás do S */}
            <circle cx="48" cy="48" r="28" fill="none" stroke="#FDE047" strokeWidth="1.8" strokeDasharray="4 4" opacity="0.8" />
            <circle cx="48" cy="48" r="22" fill="#FEF08A" opacity="0.18" />
            <rect x="44" y="74" width="8" height="16" fill="url(#goldGlowGrad)" />
            {/* Letra S brilhante */}
            <text
              x="49"
              y="69"
              textAnchor="middle"
              fontFamily="Georgia, serif"
              fontWeight="900"
              fontSize="58"
              fill="#92400E"
            >
              S
            </text>
            <text
              x="47"
              y="67"
              textAnchor="middle"
              fontFamily="Georgia, serif"
              fontWeight="900"
              fontSize="58"
              fill="url(#goldGlowGrad)"
              stroke="#FFFFFF"
              strokeWidth="1.4"
            >
              S
            </text>
          </g>
        )}

        {(kind === 'ach_first_step' ||
          kind === 'ach_social' ||
          kind === 'ach_trader' ||
          kind === 'ach_vip' ||
          kind === 'ach_architect' ||
          kind === 'ach_legend' ||
          kind === 'event_emerald' ||
          kind === 'event_gold_crown' ||
          kind === 'event_neon_star') && (
          <g>
            {/* Haste */}
            <rect x="44" y="66" width="8" height="24" rx="2" fill={accentHex} opacity="0.88" stroke="#FFFFFF" strokeWidth="0.7" />
            {kind === 'ach_vip' || kind === 'event_gold_crown' ? (
              <>
                <polygon points="24,62 28,28 40,44 48,20 56,44 68,28 72,62" fill="url(#goldGlowGrad)" stroke="#FEF9C3" strokeWidth="1.2" />
                <circle cx="48" cy="18" r="4" fill="#EF4444" stroke="#FEF9C3" strokeWidth="0.8" />
                <circle cx="28" cy="26" r="3" fill="#BAE6FD" />
                <circle cx="68" cy="26" r="3" fill="#BAE6FD" />
              </>
            ) : kind === 'ach_architect' || kind === 'event_emerald' ? (
              <>
                <polygon points="48,14 68,40 48,70 28,40" fill="url(#emeraldGrad)" stroke="#D1FAE5" strokeWidth="1.2" />
                <polygon points="48,14 48,70 28,40" fill="#FFFFFF" opacity="0.22" />
              </>
            ) : kind === 'ach_legend' || kind === 'event_neon_star' ? (
              <>
                <polygon
                  points="48,14 56,34 77,35 60,48 66,68 48,56 30,68 36,48 19,35 40,34"
                  fill={accentHex}
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
                <circle cx="48" cy="43" r="8" fill="#FFFFFF" opacity="0.35" />
              </>
            ) : (
              <>
                <path
                  d="M28,24 L68,24 L62,56 Q48,70 34,56 Z"
                  fill={accentHex}
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
                <path d="M30,27 L48,27 L48,62 Q38,60 34,54 Z" fill="#FFFFFF" opacity="0.25" />
                <circle cx="48" cy="42" r="8" fill="#FFFFFF" opacity="0.4" />
              </>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};

export const TrophyGlassShelf: React.FC<TrophyGlassShelfProps> = ({
  account,
  playerState,
  catalog,
  marketListings,
  roomsSnapshot,
  worldState,
  onAwardEventTrophy,
}) => {
  const normalizedUsername = normalizeUsername(account.username);

  // 1. Contagem de vendas reais no Mercado P2P
  const soldMarketCount = useMemo(() => {
    return marketListings.filter(
      (l) =>
        l.status === 'sold' &&
        (l.sellerAccountId === account.id ||
          normalizeUsername(l.sellerUsername) === normalizedUsername),
    ).length;
  }, [marketListings, account.id, normalizedUsername]);

  // 2. Idade real da conta em anos
  const accountAgeYears = useMemo(
    () => computeAccountAgeYears(account.createdAt),
    [account.createdAt],
  );

  // 3. Quantidade de itens Lendários possuídos
  const legendaryOwnedCount = useMemo(() => {
    const ownedSet = new Set(playerState.ownedItemIds ?? []);
    return catalog.filter(
      (item) =>
        ownedSet.has(item.id) &&
        (item.isLegendary || item.itemClass === 'legendary'),
    ).length;
  }, [catalog, playerState.ownedItemIds]);

  // 4. Staff Oficial atual ou histórica
  const isOfficialStaffNow = Boolean(
    account.role === 'admin' ||
      account.staffRoleTier ||
      account.isPrimaryOwner,
  );
  const isOfficialStaffTrophyUnlocked =
    isOfficialStaffNow || Boolean(playerState.hasBeenOfficialStaff);

  // 5. Suporte Oficial em salas oficiais (atual ou histórico)
  const officialRoomSupportNames = useMemo(() => {
    const matchedRooms: string[] = [];
    for (const room of GLOBAL_ROOMS) {
      const override = roomsSnapshot.officialOverrides?.[room.id];
      const supportList = override?.supportStaff ?? room.supportStaff ?? [];
      if (
        supportList.some(
          (uname) => normalizeUsername(uname) === normalizedUsername,
        )
      ) {
        matchedRooms.push(override?.name ?? room.name);
      }
    }
    return matchedRooms;
  }, [roomsSnapshot, normalizedUsername]);

  const isOfficialSupportUnlocked =
    officialRoomSupportNames.length > 0 || Boolean(playerState.hasBeenOfficialSupport);

  // Monta os Troféus de Honra / Carreira
  const honorTrophies: ShelfTrophyItem[] = useMemo(
    () => [
      {
        id: 'trophy_market_100',
        tier: 'honra',
        title: 'Melhor Vendedor do Mercado',
        subtitle: 'Taça Brilhante de Diamante',
        criteria: 'Venda mais de 100 itens no Mercado P2P do clube.',
        unlocked: soldMarketCount > 100,
        progressText: `${soldMarketCount} / 101 vendas`,
        accentHex: '#38BDF8',
        visualKind: 'diamond_cup',
      },
      {
        id: 'trophy_veteran_5_years',
        tier: 'honra',
        title: 'Veterano 5+ Anos de Jogo',
        subtitle: 'Troféu Número 5 Dourado',
        criteria: 'Concedido a jogadores com mais de 5 anos desde a criação da conta.',
        unlocked: accountAgeYears > 5,
        progressText: `${accountAgeYears.toFixed(1)} / 5.0 anos`,
        accentHex: '#FBBF24',
        visualKind: 'number_5',
      },
      {
        id: 'trophy_legendary_7',
        tier: 'honra',
        title: 'Colecionador de Relíquias',
        subtitle: 'Taça de Diamante Roxo Brilhante',
        criteria: 'Possua mais de 7 itens Lendários exclusivos no guarda-roupa.',
        unlocked: legendaryOwnedCount > 7,
        progressText: `${legendaryOwnedCount} / 8 lendários`,
        accentHex: '#A855F7',
        visualKind: 'purple_diamond_cup',
      },
      {
        id: 'trophy_official_staff',
        tier: 'honra',
        title: 'Staff Oficial do Clube',
        subtitle: 'Taça Vermelha Carmesim com Estrelas',
        criteria: 'Honraria especial para quem integrou a Staff oficial do jogo.',
        unlocked: isOfficialStaffTrophyUnlocked,
        progressText: isOfficialStaffTrophyUnlocked
          ? account.staffRoleTitle || 'Membro Oficial da Staff'
          : 'Exclusivo Staff Oficial',
        accentHex: '#E11D48',
        visualKind: 'crimson_stars_cup',
      },
      {
        id: 'trophy_official_support',
        tier: 'honra',
        title: 'Suporte Oficial das Salas',
        subtitle: 'Troféu S Brilhante',
        criteria: 'Concedido a jogadores que atuaram como Suporte nas salas oficiais.',
        unlocked: isOfficialSupportUnlocked,
        progressText:
          officialRoomSupportNames.length > 0
            ? `Ativo em: ${officialRoomSupportNames[0]}`
            : isOfficialSupportUnlocked
              ? 'Suporte Verificado'
              : 'Atuar como Suporte Oficial',
        accentHex: '#F59E0B',
        visualKind: 'glowing_s',
      },
    ],
    [
      soldMarketCount,
      accountAgeYears,
      legendaryOwnedCount,
      isOfficialStaffTrophyUnlocked,
      account.staffRoleTitle,
      isOfficialSupportUnlocked,
      officialRoomSupportNames,
    ],
  );

  // Monta os Troféus das Conquistas (ACHIEVEMENTS_CATALOG)
  const achievementTrophies: ShelfTrophyItem[] = useMemo(() => {
    const unlockedSet = new Set(playerState.achievementsUnlocked ?? []);
    const progressMap = playerState.achievementProgress ?? {};

    const visualMap: Record<string, TrophyVisualKind> = {
      first_step: 'ach_first_step',
      social_butterfly: 'ach_social',
      starplaza_trader: 'ach_trader',
      vip_collector: 'ach_vip',
      suite_decorator: 'ach_architect',
      citizen_model: 'ach_legend',
    };

    return ACHIEVEMENTS_CATALOG.map((ach) => {
      const currentCount = unlockedSet.has(ach.id)
        ? ach.targetCount
        : Math.min(ach.targetCount, progressMap[ach.id] ?? 0);
      const isUnlocked =
        unlockedSet.has(ach.id) || currentCount >= ach.targetCount;
      return {
        id: `trophy_ach_${ach.id}`,
        tier: 'conquista',
        title: ach.title,
        subtitle: `Insígnia: ${ach.rewardBadgeTitle}`,
        criteria: ach.description,
        unlocked: isUnlocked,
        progressText: `${currentCount} / ${ach.targetCount}`,
        accentHex: ach.rewardBadgeColor,
        visualKind: visualMap[ach.id] ?? 'ach_first_step',
      };
    });
  }, [playerState.achievementsUnlocked, playerState.achievementProgress]);

  // Monta Troféus de Eventos Oficiais da Staff
  const eventTrophies: ShelfTrophyItem[] = useMemo(() => {
    const rawList: EventTrophyAward[] =
      worldState?.awardedEventTrophies?.[normalizedUsername] ?? [];
    const variantToKind: Record<EventTrophyVisualVariant, TrophyVisualKind> = {
      diamond_cup: 'diamond_cup',
      crimson_stars: 'crimson_stars_cup',
      emerald_crystal: 'event_emerald',
      gold_crown: 'event_gold_crown',
      neon_star: 'event_neon_star',
    };
    const variantToColor: Record<EventTrophyVisualVariant, string> = {
      diamond_cup: '#38BDF8',
      crimson_stars: '#E11D48',
      emerald_crystal: '#10B981',
      gold_crown: '#F59E0B',
      neon_star: '#A855F7',
    };

    return rawList.map((ev) => ({
      id: ev.id,
      tier: 'evento',
      title: ev.title,
      subtitle: ev.eventName,
      criteria: ev.description,
      unlocked: true,
      progressText: `Por @${ev.awardedBy}`,
      accentHex: variantToColor[ev.visualVariant] ?? '#F59E0B',
      visualKind: variantToKind[ev.visualVariant] ?? 'event_gold_crown',
      awardMeta: new Date(ev.awardedAt).toLocaleDateString('pt-BR'),
    }));
  }, [worldState?.awardedEventTrophies, normalizedUsername]);

  const allTrophies = useMemo(
    () => [...honorTrophies, ...achievementTrophies, ...eventTrophies],
    [honorTrophies, achievementTrophies, eventTrophies],
  );

  const unlockedCount = useMemo(
    () => allTrophies.filter((t) => t.unlocked).length,
    [allTrophies],
  );

  const [selectedTrophy, setSelectedTrophy] = useState<ShelfTrophyItem | null>(
    () => honorTrophies[0],
  );

  // Controle de Staff para conceder Troféus de Eventos Oficiais
  const [targetUserInput, setTargetUserInput] = useState(account.username);
  const [selectedPresetId, setSelectedPresetId] = useState(EVENT_PRESETS[0].id);
  const [customTitle, setCustomTitle] = useState(EVENT_PRESETS[0].title);
  const [customEventName, setCustomEventName] = useState(EVENT_PRESETS[0].eventName);
  const [customVariant, setCustomVariant] = useState<EventTrophyVisualVariant>(
    EVENT_PRESETS[0].visualVariant,
  );
  const [awardFeedback, setAwardFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    const found = EVENT_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setCustomTitle(found.title);
      setCustomEventName(found.eventName);
      setCustomVariant(found.visualVariant);
    }
  };

  const handleAwardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAwardEventTrophy) return;
    const preset = EVENT_PRESETS.find((p) => p.id === selectedPresetId);
    const res = onAwardEventTrophy({
      targetUsername: targetUserInput.trim(),
      title: customTitle.trim() || 'Troféu de Evento Oficial',
      eventName: customEventName.trim() || 'Evento Oficial Nocturne Vale',
      description:
        preset?.description ??
        'Troféu exclusivo conquistado em evento oficial promovido pela Staff do clube.',
      visualVariant: customVariant,
    });
    if (res.ok) {
      setAwardFeedback({
        ok: true,
        message: `Troféu concedido na prateleira de @${targetUserInput.trim()}!`,
      });
    } else {
      setAwardFeedback({ ok: false, message: res.error });
    }
  };

  const renderGlassShelfRow = (
    heading: string,
    caption: string,
    items: ShelfTrophyItem[],
  ) => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h4 className="text-xs font-bold uppercase tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-300" />
          {heading}
        </h4>
        <span className="text-[11px] text-slate-400">{caption}</span>
      </div>

      {/* Prateleira de Vidro Translúcida */}
      <div className="relative rounded-2xl border border-white/20 bg-gradient-to-b from-slate-900/55 via-slate-900/75 to-slate-950/90 px-4 pt-5 pb-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_28px_rgba(2,6,23,0.45)] overflow-hidden">
        {/* Reflexo diagonal do vidro da vitrine */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/4 w-1/2 h-40 bg-gradient-to-b from-sky-200/15 to-transparent rotate-12 blur-md"
        />

        {items.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Nenhum troféu de evento oficial conquistado ainda. Participe dos eventos da Staff nas salas oficiais!
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 items-end relative z-10">
            {items.map((trophy) => {
              const isSelected = selectedTrophy?.id === trophy.id;
              return (
                <button
                  key={trophy.id}
                  type="button"
                  onClick={() => setSelectedTrophy(trophy)}
                  className={`group flex flex-col items-center text-center p-2.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-white/12 border-sky-300/70 shadow-[0_0_20px_rgba(56,189,248,0.2)]'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <TrophySvgArtwork
                    kind={trophy.visualKind}
                    unlocked={trophy.unlocked}
                    accentHex={trophy.accentHex}
                  />

                  <div className="mt-1.5 w-full space-y-0.5">
                    <div className="flex items-center justify-center gap-1">
                      {!trophy.unlocked && (
                        <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                      )}
                      <p className="text-[11px] font-bold text-white leading-tight line-clamp-2">
                        {trophy.title}
                      </p>
                    </div>
                    <p
                      className={`text-[10px] font-mono-num truncate ${
                        trophy.unlocked ? 'text-sky-300' : 'text-slate-400'
                      }`}
                    >
                      {trophy.progressText}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Borda chanfrada da placa de vidro */}
        <div className="relative z-10 mt-3 h-2.5 w-full rounded-full bg-gradient-to-r from-sky-200/20 via-white/45 to-sky-200/20 border-t border-white/60 shadow-[0_4px_12px_rgba(186,230,253,0.22)]" />
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <style>{`
        @keyframes trophyRiseStar {
          0% { transform: translateY(10px) scale(0.7); opacity: 0; }
          25% { opacity: 1; }
          85% { opacity: 0.9; }
          100% { transform: translateY(-28px) scale(1.15); opacity: 0; }
        }
        @keyframes trophyGlintPulse {
          0%, 100% { transform: scale(0.75) rotate(0deg); opacity: 0.35; }
          50% { transform: scale(1.25) rotate(25deg); opacity: 1; }
        }
        .trophy-rising-star {
          position: absolute;
          color: #FDE047;
          font-size: 11px;
          text-shadow: 0 0 8px rgba(244, 63, 94, 0.95);
          animation: trophyRiseStar 2.3s ease-in infinite;
        }
        .trophy-star-1 { left: 26%; top: 18%; animation-delay: 0s; }
        .trophy-star-2 { left: 48%; top: 12%; animation-delay: 0.6s; color: #FDA4AF; }
        .trophy-star-3 { left: 66%; top: 20%; animation-delay: 1.15s; }
        .trophy-star-4 { left: 38%; top: 24%; animation-delay: 1.7s; color: #FEF08A; }
        .trophy-glint {
          position: absolute;
          color: #FFFFFF;
          font-size: 12px;
          text-shadow: 0 0 8px rgba(255, 255, 255, 0.95);
          animation: trophyGlintPulse 2.1s ease-in-out infinite;
        }
        .trophy-glint-1 { left: 18%; top: 16%; animation-delay: 0.2s; }
        .trophy-glint-2 { right: 18%; top: 26%; animation-delay: 1.1s; }
      `}</style>

      {/* Gabinete Vitrine de Vidro Principal */}
      <section className="rounded-2xl border border-slate-700/60 bg-gradient-to-br from-[#0F172A] via-[#131C31] to-[#0B1120] p-6 text-white shadow-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/15">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-sky-400/15 border border-sky-300/35 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                Prateleira de Vidro · Troféus do Clube
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Troféus conquistados por marcos oficiais, conquistas do jogo e eventos promovidos pela Staff.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-5 text-right">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-400">
                Troféus Exibidos
              </p>
              <p className="font-mono-num text-lg font-bold text-sky-300">
                {unlockedCount} / {allTrophies.length}
              </p>
            </div>
          </div>
        </div>

        {/* Painel de Inspecção do Troféu Selecionado */}
        {selectedTrophy && (
          <div className="rounded-xl border border-white/15 bg-white/[0.05] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-16 h-18 shrink-0 flex items-center justify-center rounded-xl bg-slate-950/60 border border-white/15">
                <TrophySvgArtwork
                  kind={selectedTrophy.visualKind}
                  unlocked={selectedTrophy.unlocked}
                  accentHex={selectedTrophy.accentHex}
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    {selectedTrophy.title}
                  </span>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                      selectedTrophy.unlocked
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                        : 'bg-slate-700/60 text-slate-300 border border-slate-600'
                    }`}
                  >
                    {selectedTrophy.unlocked ? 'Conquistado' : 'Bloqueado'}
                  </span>
                </div>
                <p className="text-xs text-sky-200 font-medium mt-0.5">
                  {selectedTrophy.subtitle}
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  {selectedTrophy.criteria}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">
                Progresso Atual
              </p>
              <p className="font-mono-num text-sm font-bold text-white mt-0.5">
                {selectedTrophy.progressText}
              </p>
              {selectedTrophy.awardMeta && (
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Entregue em {selectedTrophy.awardMeta}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Prateleira 1: Honrarias Especiais */}
        {renderGlassShelfRow(
          'Prateleira de Honra & Mérito',
          'Mercado, Veterania, Relíquias, Staff & Suporte Oficial',
          honorTrophies,
        )}

        {/* Prateleira 2: Conquistas do Clube */}
        {renderGlassShelfRow(
          'Prateleira de Conquistas do Clube',
          'Marcos desbloqueados no sistema de conquistas',
          achievementTrophies,
        )}

        {/* Prateleira 3: Eventos Oficiais da Staff */}
        {renderGlassShelfRow(
          'Prateleira de Eventos Oficiais da Staff',
          'Troféus exclusivos entregues pela equipe oficial',
          eventTrophies,
        )}
      </section>

      {/* Painel Exclusivo da Staff Oficial para Conceder Troféus de Evento */}
      {isOfficialStaffNow && onAwardEventTrophy && (
        <section className="bg-white border border-[#E6E0D8] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFEAE3]">
            <div>
              <h4 className="font-display text-xl font-bold text-[#1C1917] flex items-center gap-2">
                <Award className="w-5 h-5 text-[#C8235D]" />
                Premiação de Eventos Oficiais (Staff)
              </h4>
              <p className="text-xs text-[#6B645D] mt-0.5">
                Entregue troféus oficiais diretamente na prateleira de vidro de qualquer vencedor de evento.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAwardSubmit}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                Usuário Vencedor
              </label>
              <input
                type="text"
                value={targetUserInput}
                onChange={(e) => setTargetUserInput(e.target.value)}
                placeholder="Ex: Vitor"
                className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#1C1917]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                Evento Oficial
              </label>
              <select
                value={selectedPresetId}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#1C1917]"
              >
                {EVENT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.eventName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                Nome do Troféu
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Nome exibido na placa"
                className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#1C1917]"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg transition-colors cursor-pointer"
            >
              <Gift className="w-3.5 h-3.5 text-amber-300" />
              Entregar Troféu
            </button>
          </form>

          {awardFeedback && (
            <div
              className={`flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg ${
                awardFeedback.ok
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {awardFeedback.ok ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <Star className="w-4 h-4 shrink-0" />
              )}
              <span>{awardFeedback.message}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
