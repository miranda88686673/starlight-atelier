import type { DanceAnimationDef, DanceAnimationId } from '../types/game';

/**
 * Catálogo oficial de Animações de Dança & Gestos 3D da Starplaza.
 * Cada animação possui coreografia procedural multiarticular própria no rig Three.js.
 */
export const DANCE_ANIMATIONS_CATALOG: DanceAnimationDef[] = [
  {
    id: 'anim_aceno_amigavel',
    name: 'Aceno & Charme Estelar',
    subtitle: 'Saudação calorosa com aceno rítmico e sorriso na pose para receber amigas na sala.',
    category: 'Social',
    bpm: 102,
    price: 0,
    starter: true,
    accentColor: '#EC4899',
    badgeLabel: 'Inicial',
  },
  {
    id: 'anim_groove_urbano',
    name: 'Groove Urbano Street',
    subtitle: 'Batida hip-hop descontraída com balanço de ombros, joelhos flexionados e passos marcantes.',
    category: 'Street & Pop',
    bpm: 108,
    price: 380,
    accentColor: '#3B82F6',
    badgeLabel: 'Street',
  },
  {
    id: 'anim_samba_latino',
    name: 'Salsa & Samba Tropical',
    subtitle: 'Quadris em oito, gingado fluido e braços abertos em sintonia com o clima das Ilhas.',
    category: 'Festa & Clube',
    bpm: 124,
    price: 490,
    accentColor: '#F59E0B',
    badgeLabel: 'Ritmo',
  },
  {
    id: 'anim_pop_kpop',
    name: 'Coreografia Pop Idol',
    subtitle: 'Sequência precisa estilo K-Pop com gestos sincronizados, inclinação de cabeça e bounce.',
    category: 'Street & Pop',
    bpm: 126,
    price: 620,
    accentColor: '#C8235D',
    badgeLabel: 'Pop Hit',
  },
  {
    id: 'anim_disco_fever',
    name: 'Disco Fever 70s',
    subtitle: 'O clássico passo diagonal apontando para o globo espelhado no ritmo da pista neon.',
    category: 'Festa & Clube',
    bpm: 118,
    price: 540,
    accentColor: '#A855F7',
    badgeLabel: 'Retrô',
  },
  {
    id: 'anim_moonwalk_retro',
    name: 'Moonwalk & Deslize',
    subtitle: 'Passos ilusórios para trás, inclinação estilosa e jogo de tornozelos de astro do pop.',
    category: 'Street & Pop',
    bpm: 114,
    price: 780,
    accentColor: '#0EA5E9',
    badgeLabel: 'Clássico',
  },
  {
    id: 'anim_breakdance_power',
    name: 'Breakdance Top-Rock',
    subtitle: 'Transição energética entre top-rock de pista, agachamento de impacto e freeze poderoso.',
    category: 'Street & Pop',
    bpm: 130,
    price: 920,
    accentColor: '#10B981',
    badgeLabel: 'Power',
  },
  {
    id: 'anim_passarela_diamante',
    name: 'Giro Passarela Diamante',
    subtitle: 'Giro completo 360° de alta costura com parada de modelo e mão na cintura.',
    category: 'VIP Passarela',
    bpm: 110,
    price: 1150,
    isVipOnly: true,
    accentColor: '#D97706',
    badgeLabel: 'VIP',
  },
  {
    id: 'anim_vogue_imperial',
    name: 'Vogue Editorial VIP',
    subtitle: 'Moldura de mãos dramática ao redor do rosto, ângulos de capa de revista e pose marcante.',
    category: 'VIP Passarela',
    bpm: 122,
    price: 1350,
    isVipOnly: true,
    accentColor: '#B45309',
    badgeLabel: 'VIP',
  },
  {
    id: 'anim_bale_real',
    name: 'Balé & Pirueta Real',
    subtitle: 'Port de bras elegante acima da cabeça, equilíbrio delicado e piruetas contínuas.',
    category: 'VIP Passarela',
    bpm: 96,
    price: 1480,
    isVipOnly: true,
    accentColor: '#E11D48',
    badgeLabel: 'VIP',
  },
  {
    id: 'anim_ascensao_celestial',
    name: 'Ascensão Celestial 3D',
    subtitle: 'Levitação luminosa no ar com braços abertos em majestade — brilha ainda mais com asas.',
    category: 'Lendária',
    bpm: 90,
    price: 2600,
    isLegendary: true,
    accentColor: '#8B5CF6',
    badgeLabel: 'Lendária',
  },
  {
    id: 'anim_ritual_sombrio',
    name: 'Eclipse Nocturne Sombrio',
    subtitle: 'Flutuação mística das trevas com erguer de cetro e aura imperial do clube noturno.',
    category: 'Lendária',
    bpm: 94,
    price: 2950,
    isLegendary: true,
    accentColor: '#DC2626',
    badgeLabel: 'Lendária',
  },
];

export const STARTER_ANIMATION_IDS: DanceAnimationId[] = DANCE_ANIMATIONS_CATALOG
  .filter((a) => a.starter)
  .map((a) => a.id);

export function getDanceAnimationById(id?: string): DanceAnimationDef | undefined {
  if (!id) return undefined;
  return DANCE_ANIMATIONS_CATALOG.find((a) => a.id === id);
}
