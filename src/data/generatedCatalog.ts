import {
  ClothingCategory,
  ClothingItem,
  DesignPattern,
  Garment3DSilhouette,
  Hair3DSilhouette,
  LAYER_Z_INDEX,
  Material3DFinish,
} from '../types/game';

interface ColorPaletteEntry {
  label: string;
  primary: string;
  secondary: string;
  accent: string;
}

const FASHION_PALETTES: ColorPaletteEntry[] = [
  { label: 'Noite Ônix', primary: '#1C1D22', secondary: '#343844', accent: '#D4AF37' },
  { label: 'Marfim Clássico', primary: '#F3EFE6', secondary: '#D9CFC1', accent: '#B8894D' },
  { label: 'Azul Índigo', primary: '#253D5B', secondary: '#456896', accent: '#E2E8F0' },
  { label: 'Carmim Gala', primary: '#7F1D2C', secondary: '#4C101B', accent: '#FBBF24' },
  { label: 'Verde Oliva', primary: '#44543D', secondary: '#2A3625', accent: '#D9A760' },
  { label: 'Caramelo Milano', primary: '#965A38', secondary: '#5E341C', accent: '#F3D299' },
  { label: 'Lavanda Paris', primary: '#7C6FA6', secondary: '#54487A', accent: '#F8FAFC' },
  { label: 'Grafite Urbano', primary: '#4B505B', secondary: '#282C34', accent: '#94A3B8' },
  { label: 'Rosa Quartzo', primary: '#D8829D', secondary: '#9E4D68', accent: '#FCE7F3' },
  { label: 'Esmeralda Real', primary: '#1E5646', secondary: '#11362B', accent: '#EAB308' },
  { label: 'Bege Aveia', primary: '#D6C6AE', secondary: '#A59074', accent: '#443627' },
  { label: 'Cobalto Studio', primary: '#244A9B', secondary: '#162E66', accent: '#BAE6FD' },
  { label: 'Bordeaux Vinho', primary: '#5B1A2B', secondary: '#380E1A', accent: '#FDE68A' },
  { label: 'Terracota Atelier', primary: '#B4533C', secondary: '#7B3422', accent: '#FDE047' },
  { label: 'Pérola Champagne', primary: '#E8DEC8', secondary: '#BFAF90', accent: '#D4AF37' },
];

const HAIR_PALETTES: Array<{ label: string; primary: string; secondary: string; accent: string }> = [
  { label: 'Expresso Escuro', primary: '#231814', secondary: '#422D25', accent: '#160E0B' },
  { label: 'Castanho Mel', primary: '#5E3D29', secondary: '#8E6143', accent: '#3D2418' },
  { label: 'Loiro Dourado', primary: '#D8B26E', secondary: '#F2D89D', accent: '#B88D48' },
  { label: 'Preto Ônix', primary: '#141519', secondary: '#2D2F38', accent: '#0B0B0E' },
  { label: 'Ruivo Cobre', primary: '#9A3D22', secondary: '#CE6940', accent: '#6B2512' },
  { label: 'Platinado Gelo', primary: '#E2E4EA', secondary: '#F8FAFC', accent: '#94A3B8' },
  { label: 'Chocolate Avelã', primary: '#4A2C1D', secondary: '#724732', accent: '#2E1A11' },
  { label: 'Preto Azulado', primary: '#181D2B', secondary: '#2E3A54', accent: '#0D1018' },
];

const FINISH_PT_LABELS: Record<Material3DFinish, string> = {
  wool: 'Lã Tricotada',
  cotton: 'Algodão Puro',
  leather: 'Couro Legítimo',
  denim: 'Denim Estruturado',
  silk: 'Seda Fluida',
  velvet: 'Veludo Macio',
  sequin: 'Paetê Brilho',
  metallic: 'Acabamento Metálico',
  crystal: 'Cristal Translúcido',
  neon: 'Néons Luminosos',
};

interface GarmentBlueprint {
  category: ClothingCategory;
  styleName: string;
  brand: string;
  tag: string;
  silhouette: Garment3DSilhouette;
  finish: Material3DFinish;
  pattern: DesignPattern;
  basePrice: number;
  volumeScale?: number;
  lengthScale?: number;
  metallicTrim?: boolean;
}

/** Acessórios clássicos preservados separadamente para não remover nenhum acessório do catálogo */
export const STANDARD_AM_ACCESSORIES: ClothingItem[] = [
  {
    id: 'acc_am_001',
    name: 'Óculos Aviador Solar',
    brand: 'Optica Sol',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'am',
    price: 120,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Editorial',
    swatchColor: '#1C1D22',
    secondaryColor: '#343844',
    accentColor: '#D4AF37',
    pattern: 'solid',
    description: 'Armação metálica aviador com lentes solares chanfradas.',
    threeSpec: { garmentSilhouette: 'acc_sunglasses', finish: 'metallic', metallicTrim: true },
  },
  {
    id: 'acc_am_002',
    name: 'Corrente Dog-Tag Prata',
    brand: 'Atelier Lux',
    category: 'acessorios',
    gender: 'masculino',
    genderStyle: 'masculino',
    itemClass: 'am',
    price: 135,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Urbano',
    swatchColor: '#CBD5E1',
    secondaryColor: '#64748B',
    accentColor: '#F8FAFC',
    pattern: 'solid',
    description: 'Colar urbano com pingente polido em metal escovado.',
    threeSpec: { garmentSilhouette: 'acc_necklace', finish: 'metallic', metallicTrim: true },
  },
  {
    id: 'acc_am_003',
    name: 'Relógio Cronógrafo & Pulseira',
    brand: 'Atelier Lux',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'am',
    price: 160,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Luxo',
    swatchColor: '#D4AF37',
    secondaryColor: '#1C1D22',
    accentColor: '#FDE68A',
    pattern: 'solid',
    description: 'Relógio cronógrafo 3D de pulso anatômico com elos metálicos.',
    threeSpec: { garmentSilhouette: 'acc_watch', finish: 'metallic', metallicTrim: true },
  },
  {
    id: 'acc_am_004',
    name: 'Gorro Knit Inverno Lã',
    brand: 'Urban Loft',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'am',
    price: 95,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Urbano',
    swatchColor: '#4B505B',
    secondaryColor: '#282C34',
    accentColor: '#CBD5E1',
    pattern: 'striped',
    description: 'Gorro canelado de lã macia ajustado à curvatura craniana.',
    threeSpec: { garmentSilhouette: 'acc_hat', finish: 'wool' },
  },
  {
    id: 'acc_am_005',
    name: 'Bolsa Matelassê Alça Dourada',
    brand: 'Maison Rosé',
    category: 'acessorios',
    gender: 'feminino',
    genderStyle: 'feminino',
    itemClass: 'am',
    price: 220,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Luxo',
    swatchColor: '#1C1D22',
    secondaryColor: '#343844',
    accentColor: '#D4AF37',
    pattern: 'solid',
    description: 'Bolsa couture em couro matelassê com fecho chanfrado dourado.',
    threeSpec: { garmentSilhouette: 'acc_bag', finish: 'leather', metallicTrim: true },
  },
  {
    id: 'acc_am_006',
    name: 'Óculos Gatinho Retrô',
    brand: 'Optica Sol',
    category: 'acessorios',
    gender: 'feminino',
    genderStyle: 'feminino',
    itemClass: 'am',
    price: 125,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Editorial',
    swatchColor: '#7F1D2C',
    secondaryColor: '#4C101B',
    accentColor: '#FBBF24',
    pattern: 'solid',
    description: 'Óculos retrô estilo gatinho com aro acetinado e hastes finas.',
    threeSpec: { garmentSilhouette: 'acc_sunglasses', finish: 'metallic', metallicTrim: true },
  },
  {
    id: 'acc_am_007',
    name: 'Brincos Gota Cristal',
    brand: 'Atelier Lux',
    category: 'acessorios',
    gender: 'feminino',
    genderStyle: 'feminino',
    itemClass: 'am',
    price: 140,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: false,
    collectionTag: 'Gala',
    swatchColor: '#E2E8F0',
    secondaryColor: '#94A3B8',
    accentColor: '#F8FAFC',
    pattern: 'solid',
    description: 'Par de brincos lapidados em cristal translúcido com aro prata.',
    threeSpec: { garmentSilhouette: 'acc_earrings', finish: 'crystal', metallicTrim: true },
  },
];

const MALE_BLUEPRINTS: GarmentBlueprint[] = [
  // Blusas (Lã, Algodão, Couro)
  { category: 'blusas', styleName: 'Camisa Social Algodão Pima', brand: 'Monza Uomo', tag: 'Algodão', silhouette: 'silk_shirt', finish: 'cotton', pattern: 'solid', basePrice: 145, metallicTrim: true },
  { category: 'blusas', styleName: 'Camiseta Algodão Orgânico', brand: 'District Zero', tag: 'Algodão', silhouette: 'tshirt', finish: 'cotton', pattern: 'striped', basePrice: 95 },
  { category: 'blusas', styleName: 'Moletom Capuz Algodão Pesado', brand: 'Urban Loft', tag: 'Algodão', silhouette: 'hoodie', finish: 'cotton', pattern: 'solid', basePrice: 170, volumeScale: 1.04 },
  { category: 'blusas', styleName: 'Suéter Tricô Lã Merino', brand: 'Casa Vittorio', tag: 'Lã', silhouette: 'turtleneck', finish: 'wool', pattern: 'solid', basePrice: 185 },
  { category: 'blusas', styleName: 'Colete Alfaiataria Lã Fria', brand: 'Monza Uomo', tag: 'Lã', silhouette: 'vest_suit', finish: 'wool', pattern: 'plaid', basePrice: 195, metallicTrim: true },
  // Casacos (Lã, Couro, Algodão)
  { category: 'casacos', styleName: 'Jaqueta Biker Couro Legítimo', brand: 'District Zero', tag: 'Couro', silhouette: 'leather_jacket', finish: 'leather', pattern: 'solid', basePrice: 295, metallicTrim: true },
  { category: 'casacos', styleName: 'Jaqueta Bomber Couro & Ribana', brand: 'Urban Loft', tag: 'Couro', silhouette: 'bomber_jacket', finish: 'leather', pattern: 'solid', basePrice: 275, metallicTrim: true },
  { category: 'casacos', styleName: 'Cardigã Tricô Lã Canelado', brand: 'Atelier du Nord', tag: 'Lã', silhouette: 'cardigan_wool', finish: 'wool', pattern: 'solid', basePrice: 245, metallicTrim: true },
  { category: 'casacos', styleName: 'Blazer Estruturado Lã Fria', brand: 'Casa Vittorio', tag: 'Lã', silhouette: 'blazer', finish: 'wool', pattern: 'plaid', basePrice: 320, metallicTrim: true },
  { category: 'casacos', styleName: 'Sobretudo Trench Lã Batida', brand: 'Atelier du Nord', tag: 'Lã', silhouette: 'trench_coat', finish: 'wool', pattern: 'solid', basePrice: 360, metallicTrim: true },
  { category: 'casacos', styleName: 'Parka Bomber Algodão Sarja', brand: 'District Zero', tag: 'Algodão', silhouette: 'bomber_jacket', finish: 'cotton', pattern: 'solid', basePrice: 240, metallicTrim: true },
  // Calças (Lã, Algodão, Couro)
  { category: 'calcas', styleName: 'Calça Alfaiataria Lã Fria', brand: 'Monza Uomo', tag: 'Lã', silhouette: 'pants_tailored', finish: 'wool', pattern: 'solid', basePrice: 180, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Chino Algodão Sarja', brand: 'Casa Vittorio', tag: 'Algodão', silhouette: 'pants_tailored', finish: 'cotton', pattern: 'solid', basePrice: 160, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Cargo Bolsos Algodão', brand: 'District Zero', tag: 'Algodão', silhouette: 'pants_cargo', finish: 'cotton', pattern: 'solid', basePrice: 195, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Couro Slim Fit', brand: 'District Zero', tag: 'Couro', silhouette: 'pants_skinny', finish: 'leather', pattern: 'solid', basePrice: 230, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Wide Leg Lã Xadrez', brand: 'Atelier du Nord', tag: 'Lã', silhouette: 'pants_wide', finish: 'wool', pattern: 'plaid', basePrice: 190 },
  { category: 'calcas', styleName: 'Bermuda Resort Algodão Linho', brand: 'Casa Vittorio', tag: 'Algodão', silhouette: 'shorts', finish: 'cotton', pattern: 'striped', basePrice: 120 },
  // Sapatos (Couro, Algodão)
  { category: 'sapatos', styleName: 'Sapato Oxford Couro Clássico', brand: 'Monza Uomo', tag: 'Couro', silhouette: 'shoe_oxford', finish: 'leather', pattern: 'solid', basePrice: 215, metallicTrim: true },
  { category: 'sapatos', styleName: 'Mocassim Italiano Couro', brand: 'Casa Vittorio', tag: 'Couro', silhouette: 'shoe_loafers', finish: 'leather', pattern: 'solid', basePrice: 205, metallicTrim: true },
  { category: 'sapatos', styleName: 'Bota Coturno Couro Tratado', brand: 'Atelier du Nord', tag: 'Couro', silhouette: 'shoe_boots', finish: 'leather', pattern: 'solid', basePrice: 245, metallicTrim: true },
  { category: 'sapatos', styleName: 'Tênis Urbano Lona Algodão', brand: 'District Zero', tag: 'Algodão', silhouette: 'shoe_sneakers', finish: 'cotton', pattern: 'solid', basePrice: 165 },
];

const MALE_HAIR_BLUEPRINTS: Array<{ styleName: string; silhouette: Hair3DSilhouette; price: number }> = [
  { styleName: 'Topete Quiff Texturizado', silhouette: 'quiff_textured', price: 145 },
  { styleName: 'Pompadour Volumoso Clássico', silhouette: 'pompadour', price: 165 },
  { styleName: 'Executivo Risca Lateral', silhouette: 'executive_part', price: 135 },
  { styleName: 'Undercut Fade Degradê', silhouette: 'undercut_fade', price: 155 },
  { styleName: 'Cachos Fade Definidos', silhouette: 'curly_fade', price: 155 },
  { styleName: 'Slick Back Penteado Atrás', silhouette: 'slick_back', price: 160 },
  { styleName: 'Buzz Taper Navalhado', silhouette: 'buzz_taper', price: 125 },
  { styleName: 'Surfista Médio Repicado', silhouette: 'surfer_medium', price: 165 },
  { styleName: 'Dreads Curtos Texturizados', silhouette: 'dreads_short', price: 175 },
  { styleName: 'Wolf Cut Camadas Mullet', silhouette: 'wolf_cut', price: 180 },
];

const FEMALE_BLUEPRINTS: GarmentBlueprint[] = [
  // Blusas (Lã, Algodão, Couro)
  { category: 'blusas', styleName: 'Camisa Social Algodão Leve', brand: 'Maison Rosé', tag: 'Algodão', silhouette: 'silk_shirt', finish: 'cotton', pattern: 'solid', basePrice: 155, metallicTrim: true },
  { category: 'blusas', styleName: 'Corset Couro Estruturado', brand: 'Velours Paris', tag: 'Couro', silhouette: 'corset', finish: 'leather', pattern: 'solid', basePrice: 225, metallicTrim: true },
  { category: 'blusas', styleName: 'Blusa Ombro a Ombro Algodão', brand: 'Luna Bloom', tag: 'Algodão', silhouette: 'off_shoulder', finish: 'cotton', pattern: 'floral', basePrice: 135 },
  { category: 'blusas', styleName: 'Cropped Moletom Algodão Soft', brand: 'Urban Loft', tag: 'Algodão', silhouette: 'cropped', finish: 'cotton', pattern: 'solid', basePrice: 145 },
  { category: 'blusas', styleName: 'Suéter Gola Alta Lã Tricô', brand: 'Atelier du Nord', tag: 'Lã', silhouette: 'turtleneck', finish: 'wool', pattern: 'striped', basePrice: 175 },
  // Casacos (Lã, Couro, Algodão)
  { category: 'casacos', styleName: 'Cardigã Tricô Lã Botões', brand: 'Maison Rosé', tag: 'Lã', silhouette: 'cardigan_wool', finish: 'wool', pattern: 'solid', basePrice: 235, metallicTrim: true },
  { category: 'casacos', styleName: 'Blazer Tweed Lã Xadrez', brand: 'Maison Rosé', tag: 'Lã', silhouette: 'blazer', finish: 'wool', pattern: 'plaid', basePrice: 295, metallicTrim: true },
  { category: 'casacos', styleName: 'Jaqueta Biker Couro Chic', brand: 'District Zero', tag: 'Couro', silhouette: 'leather_jacket', finish: 'leather', pattern: 'solid', basePrice: 285, metallicTrim: true },
  { category: 'casacos', styleName: 'Jaqueta Bomber Couro Atelier', brand: 'Luna Bloom', tag: 'Couro', silhouette: 'bomber_jacket', finish: 'leather', pattern: 'solid', basePrice: 265, metallicTrim: true },
  { category: 'casacos', styleName: 'Sobretudo Trench Lã Parisien', brand: 'Velours Paris', tag: 'Lã', silhouette: 'trench_coat', finish: 'wool', pattern: 'solid', basePrice: 355, metallicTrim: true },
  // Vestidos (Lã, Algodão, Couro, Seda)
  { category: 'vestidos', styleName: 'Vestido Midi Algodão Orgânico', brand: 'Maison Rosé', tag: 'Algodão', silhouette: 'dress_aline', finish: 'cotton', pattern: 'floral', basePrice: 245, lengthScale: 1.0, metallicTrim: true },
  { category: 'vestidos', styleName: 'Vestido Mini Couro Festa', brand: 'Velours Paris', tag: 'Couro', silhouette: 'dress_mini_party', finish: 'leather', pattern: 'solid', basePrice: 290, lengthScale: 0.96, metallicTrim: true },
  { category: 'vestidos', styleName: 'Vestido Blazer Lã Alfaiataria', brand: 'Maison Rosé', tag: 'Lã', silhouette: 'dress_blazer', finish: 'wool', pattern: 'plaid', basePrice: 310, metallicTrim: true },
  { category: 'vestidos', styleName: 'Vestido Sereia Tricô Lã Fina', brand: 'Atelier Lux', tag: 'Lã', silhouette: 'dress_mermaid', finish: 'wool', pattern: 'solid', basePrice: 375, lengthScale: 1.06, metallicTrim: true },
  { category: 'vestidos', styleName: 'Vestido Baile Gala Veludo', brand: 'Atelier Lux', tag: 'Gala', silhouette: 'dress_ballgown', finish: 'velvet', pattern: 'solid', basePrice: 450, lengthScale: 1.04, metallicTrim: true },
  { category: 'vestidos', styleName: 'Slip Dress Seda Alças Finas', brand: 'Velours Paris', tag: 'Seda', silhouette: 'dress_slip', finish: 'silk', pattern: 'solid', basePrice: 270, metallicTrim: true },
  // Calças & Saias (Lã, Algodão, Couro)
  { category: 'calcas', styleName: 'Saia Plissada Lã Xadrez', brand: 'Luna Bloom', tag: 'Lã', silhouette: 'skirt_pleated', finish: 'wool', pattern: 'plaid', basePrice: 165 },
  { category: 'calcas', styleName: 'Saia Midi Algodão Fluida', brand: 'Maison Rosé', tag: 'Algodão', silhouette: 'skirt_midi', finish: 'cotton', pattern: 'floral', basePrice: 175 },
  { category: 'calcas', styleName: 'Minissaia Couro Cintura Alta', brand: 'District Zero', tag: 'Couro', silhouette: 'skirt_mini', finish: 'leather', pattern: 'solid', basePrice: 170, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Pantalona Lã Fria', brand: 'Maison Rosé', tag: 'Lã', silhouette: 'pants_wide', finish: 'wool', pattern: 'solid', basePrice: 195, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Skinny Couro Flex', brand: 'District Zero', tag: 'Couro', silhouette: 'pants_skinny', finish: 'leather', pattern: 'solid', basePrice: 215, metallicTrim: true },
  { category: 'calcas', styleName: 'Calça Cargo Algodão Sarja', brand: 'Luna Bloom', tag: 'Algodão', silhouette: 'pants_cargo', finish: 'cotton', pattern: 'solid', basePrice: 185, metallicTrim: true },
  // Sapatos (Couro, Algodão)
  { category: 'sapatos', styleName: 'Scarpin Couro Verniz Fino', brand: 'Velours Paris', tag: 'Couro', silhouette: 'shoe_heels', finish: 'leather', pattern: 'solid', basePrice: 205, metallicTrim: true },
  { category: 'sapatos', styleName: 'Bota Cano Alto Couro Macio', brand: 'Atelier du Nord', tag: 'Couro', silhouette: 'shoe_boots', finish: 'leather', pattern: 'solid', basePrice: 255, metallicTrim: true },
  { category: 'sapatos', styleName: 'Sandália Tiras Couro Gala', brand: 'Atelier Lux', tag: 'Couro', silhouette: 'shoe_sandals', finish: 'leather', pattern: 'solid', basePrice: 185, metallicTrim: true },
  { category: 'sapatos', styleName: 'Mocassim Couro Clássico', brand: 'Maison Rosé', tag: 'Couro', silhouette: 'shoe_loafers', finish: 'leather', pattern: 'solid', basePrice: 190, metallicTrim: true },
  { category: 'sapatos', styleName: 'Tênis Lona Algodão Plataforma', brand: 'Luna Bloom', tag: 'Algodão', silhouette: 'shoe_sneakers', finish: 'cotton', pattern: 'solid', basePrice: 165 },
];

const FEMALE_HAIR_BLUEPRINTS: Array<{ styleName: string; silhouette: Hair3DSilhouette; price: number }> = [
  { styleName: 'Ondas Longas Sereia', silhouette: 'waves_long', price: 180 },
  { styleName: 'Liso Espelhado Passarela', silhouette: 'straight_sleek', price: 175 },
  { styleName: 'Camadas Médias Repicadas', silhouette: 'layered_midi', price: 165 },
  { styleName: 'Cachos Volumosos Diva', silhouette: 'curly_voluminous', price: 185 },
  { styleName: 'Bob Francês Assimétrico', silhouette: 'bob_classic', price: 155 },
  { styleName: 'Pixie Cut Franja Chic', silhouette: 'pixie_chic', price: 145 },
  { styleName: 'Coque Alto Baile Real', silhouette: 'high_bun', price: 170 },
  { styleName: 'Rabo de Cavalo Alto', silhouette: 'ponytail_high', price: 165 },
  { styleName: 'Semi-Preso Ondulado Atelier', silhouette: 'half_up', price: 175 },
  { styleName: 'Tranças Duplas Estruturadas', silhouette: 'braids_twin', price: 185 },
];

function buildMaleAmCatalog100(): ClothingItem[] {
  const items: ClothingItem[] = [];
  let index = 0;

  // 20 Cabelos masculinos (10 estilos distintos x 2 tons cada)
  for (let i = 0; i < MALE_HAIR_BLUEPRINTS.length; i++) {
    const hb = MALE_HAIR_BLUEPRINTS[i];
    for (let c = 0; c < 2; c++) {
      const hp = HAIR_PALETTES[(i * 2 + c) % HAIR_PALETTES.length];
      index++;
      items.push({
        id: `am_m3d_${String(index).padStart(3, '0')}`,
        name: `${hb.styleName} · ${hp.label}`,
        brand: 'Salon Atelier',
        category: 'cabelo',
        gender: 'masculino',
        genderStyle: 'masculino',
        itemClass: 'am',
        price: hb.price + c * 15,
        zIndex: LAYER_Z_INDEX.cabelo,
        isVipOnly: false,
        isLegendary: false,
        collectionTag: 'Hair Studio 3D',
        swatchColor: hp.primary,
        secondaryColor: hp.secondary,
        accentColor: hp.accent,
        pattern: 'solid',
        description: `Penteado masculino 3D avançado ajustado ao crânio orgânico (${hp.label}).`,
        threeSpec: {
          hairSilhouette: hb.silhouette,
          finish: 'silk',
          highlightColor: hp.secondary,
          volumeScale: 1.0,
          lengthScale: 1.0,
        },
      });
    }
  }

  // 80 roupas anatômicas masculinas em Lã, Algodão e Couro (total = 100)
  let bpIdx = 0;
  let palIdx = 0;
  while (items.length < 100) {
    const bp = MALE_BLUEPRINTS[bpIdx % MALE_BLUEPRINTS.length];
    const pal = FASHION_PALETTES[palIdx % FASHION_PALETTES.length];
    const finishLabel = FINISH_PT_LABELS[bp.finish];
    const cycle = Math.floor(bpIdx / MALE_BLUEPRINTS.length);
    index++;
    items.push({
      id: `am_m3d_${String(index).padStart(3, '0')}`,
      name: cycle > 2 ? `${bp.styleName} ${pal.label} Ed. II` : `${bp.styleName} ${pal.label}`,
      brand: bp.brand,
      category: bp.category,
      gender: 'masculino',
      genderStyle: 'masculino',
      itemClass: 'am',
      price: bp.basePrice + ((palIdx % 4) * 15),
      zIndex: LAYER_Z_INDEX[bp.category],
      isVipOnly: false,
      isLegendary: false,
      collectionTag: bp.tag,
      swatchColor: pal.primary,
      secondaryColor: pal.secondary,
      accentColor: pal.accent,
      pattern: bp.pattern,
      description: `Modelagem 3D anatômica avançada em ${finishLabel} com trama PBR realista e encaixe orgânico (${pal.label}).`,
      threeSpec: {
        garmentSilhouette: bp.silhouette,
        finish: bp.finish,
        volumeScale: bp.volumeScale ?? 1.0,
        lengthScale: bp.lengthScale ?? 1.0,
        metallicTrim: bp.metallicTrim ?? false,
      },
    });
    bpIdx++;
    palIdx += (bpIdx % MALE_BLUEPRINTS.length === 0) ? 1 : 3;
  }

  return items;
}

function buildFemaleAmCatalog100(): ClothingItem[] {
  const items: ClothingItem[] = [];
  let index = 0;

  // 20 Cabelos femininos (10 estilos distintos x 2 tons cada)
  for (let i = 0; i < FEMALE_HAIR_BLUEPRINTS.length; i++) {
    const hb = FEMALE_HAIR_BLUEPRINTS[i];
    for (let c = 0; c < 2; c++) {
      const hp = HAIR_PALETTES[(i * 2 + c + 1) % HAIR_PALETTES.length];
      index++;
      items.push({
        id: `am_f3d_${String(index).padStart(3, '0')}`,
        name: `${hb.styleName} · ${hp.label}`,
        brand: 'Salon Atelier',
        category: 'cabelo',
        gender: 'feminino',
        genderStyle: 'feminino',
        itemClass: 'am',
        price: hb.price + c * 15,
        zIndex: LAYER_Z_INDEX.cabelo,
        isVipOnly: false,
        isLegendary: false,
        collectionTag: 'Hair Studio 3D',
        swatchColor: hp.primary,
        secondaryColor: hp.secondary,
        accentColor: hp.accent,
        pattern: 'solid',
        description: `Penteado feminino 3D avançado com caimento natural e textura de fios (${hp.label}).`,
        threeSpec: {
          hairSilhouette: hb.silhouette,
          finish: 'silk',
          highlightColor: hp.secondary,
          volumeScale: 1.0,
          lengthScale: 1.0,
        },
      });
    }
  }

  // 80 roupas anatômicas femininas em Lã, Algodão e Couro (total = 100)
  let bpIdx = 0;
  let palIdx = 2;
  while (items.length < 100) {
    const bp = FEMALE_BLUEPRINTS[bpIdx % FEMALE_BLUEPRINTS.length];
    const pal = FASHION_PALETTES[palIdx % FASHION_PALETTES.length];
    const finishLabel = FINISH_PT_LABELS[bp.finish];
    const cycle = Math.floor(bpIdx / FEMALE_BLUEPRINTS.length);
    index++;
    items.push({
      id: `am_f3d_${String(index).padStart(3, '0')}`,
      name: cycle > 2 ? `${bp.styleName} ${pal.label} Ed. II` : `${bp.styleName} ${pal.label}`,
      brand: bp.brand,
      category: bp.category,
      gender: 'feminino',
      genderStyle: 'feminino',
      itemClass: 'am',
      price: bp.basePrice + ((palIdx % 4) * 15),
      zIndex: LAYER_Z_INDEX[bp.category],
      isVipOnly: false,
      isLegendary: false,
      collectionTag: bp.tag,
      swatchColor: pal.primary,
      secondaryColor: pal.secondary,
      accentColor: pal.accent,
      pattern: bp.pattern,
      description: `Peça 3D anatômica avançada em ${finishLabel} com pregas, costuras e textura tátil (${pal.label}).`,
      threeSpec: {
        garmentSilhouette: bp.silhouette,
        finish: bp.finish,
        volumeScale: bp.volumeScale ?? 1.0,
        lengthScale: bp.lengthScale ?? 1.0,
        metallicTrim: bp.metallicTrim ?? false,
      },
    });
    bpIdx++;
    palIdx += (bpIdx % FEMALE_BLUEPRINTS.length === 0) ? 1 : 3;
  }

  return items;
}

export const MALE_AM_CLOTHING_100: ClothingItem[] = buildMaleAmCatalog100();
export const FEMALE_AM_CLOTHING_100: ClothingItem[] = buildFemaleAmCatalog100();

export const LEGENDARY_CROWNS_4: ClothingItem[] = [
  {
    id: 'legendary_coroa_2023',
    name: 'Coroa 2023',
    brand: 'Casa Real Starlight',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 25000,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária 2023',
    swatchColor: '#E11D48',
    secondaryColor: '#581C2F',
    accentColor: '#F59E0B',
    pattern: 'solid',
    description:
      'Relíquia Lendária edição 2023 em ouro imperial e rubis lapidados. Edição limitada de 24h na Starplaza.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.42,
      highlightColor: '#FBBF24',
    },
  },
  {
    id: 'legendary_coroa_2024',
    name: 'Coroa 2024',
    brand: 'Casa Real Starlight',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 35000,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária 2024',
    swatchColor: '#2563EB',
    secondaryColor: '#1E293B',
    accentColor: '#E2E8F0',
    pattern: 'solid',
    description:
      'Relíquia Lendária edição 2024 em platina real, arcos cruzados e safiras imperiais.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.46,
      highlightColor: '#93C5FD',
    },
  },
  {
    id: 'legendary_coroa_2025',
    name: 'Coroa 2025',
    brand: 'Casa Real Starlight',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 45000,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária 2025',
    swatchColor: '#10B981',
    secondaryColor: '#14382E',
    accentColor: '#FDE047',
    pattern: 'solid',
    description:
      'Relíquia Lendária edição 2025 esculpida em ouro 24k e esmeraldas da coroa.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.5,
      highlightColor: '#6EE7B7',
    },
  },
  {
    id: 'legendary_coroa_2026',
    name: 'Coroa 2026',
    brand: 'Casa Real Starlight',
    category: 'acessorios',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 60000,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária 2026',
    swatchColor: '#A855F7',
    secondaryColor: '#3B0764',
    accentColor: '#FBBF24',
    pattern: 'solid',
    description:
      'Coroa Suprema 2026 com quatro arcos imperiais, orbe de ametista prismática e ouro astral.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.56,
      highlightColor: '#E9D5FF',
    },
  },
];

export const SPECIAL_ACCESSORIES_NEW: ClothingItem[] = [
  {
    id: 'legendary_tapa_olho',
    name: 'Tapa-Olho Lendário',
    brand: 'Casa Real Starlight',
    category: 'acessorios',
    accessorySlot: 'face',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 18000,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária',
    swatchColor: '#18181B',
    secondaryColor: '#D4A853',
    accentColor: '#E11D48',
    pattern: 'solid',
    description:
      'Relíquia Lendária de couro escuro com moldura em ouro 24k, alça dupla e rubi central incrustado.',
    threeSpec: {
      garmentSilhouette: 'acc_eyepatch',
      finish: 'leather',
      metallicTrim: true,
      emissiveIntensity: 0.35,
      highlightColor: '#F59E0B',
    },
  },
  {
    id: 'acc_relogio_ouro_atelier',
    name: 'Relógio de Ouro',
    brand: 'Atelier Chronos',
    category: 'acessorios',
    accessorySlot: 'arm',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'am',
    price: 850,
    zIndex: LAYER_Z_INDEX.acessorios,
    isVipOnly: false,
    collectionTag: 'Joalheria Clássica',
    swatchColor: '#FBBF24',
    secondaryColor: '#B45309',
    accentColor: '#FEF3C7',
    pattern: 'solid',
    description:
      'Relógio de pulso em ouro maciço com elos polidos, caixa canelada e mostrador marfim de alta relojoaria.',
    threeSpec: {
      garmentSilhouette: 'acc_watch',
      finish: 'metallic',
      metallicTrim: true,
      emissiveIntensity: 0.12,
      highlightColor: '#FDE68A',
    },
  },
  {
    id: 'legendary_dragaozinho',
    name: 'Dragãozinho Lendário',
    brand: 'Santuário Místico Starlight',
    category: 'acessorios',
    accessorySlot: 'companion',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 50000,
    zIndex: LAYER_Z_INDEX.acessorios + 4,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Companheiro Lendário',
    swatchColor: '#DC2626',
    secondaryColor: '#F59E0B',
    accentColor: '#38BDF8',
    pattern: 'solid',
    description:
      'Companheiro Lendário vivo: dragãozinho encantado com escamas rubi, chifres dourados e asas móveis que voa ao lado do avatar.',
    threeSpec: {
      garmentSilhouette: 'acc_dragon',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.48,
      highlightColor: '#FDE047',
    },
  },
  {
    id: 'legendary_tigre_branco',
    name: 'Tigre Branco Listrado Lendário',
    brand: 'Santuário Místico Starlight',
    category: 'acessorios',
    accessorySlot: 'companion',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 55000,
    zIndex: LAYER_Z_INDEX.acessorios + 5,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Companheiro Lendário',
    swatchColor: '#F8FAFC',
    secondaryColor: '#18181B',
    accentColor: '#F59E0B',
    pattern: 'striped',
    description:
      'Companheiro Lendário vivo: tigre branco orgânico sentado sobre o pedestal ao lado do avatar, com pelagem listrada nítida, olhos âmbar-dourados expressivos e coleira luxuosa escura com ouro e rubi.',
    threeSpec: {
      garmentSilhouette: 'acc_white_tiger',
      finish: 'silk',
      metallicTrim: false,
      emissiveIntensity: 0.14,
      highlightColor: '#E2E8F0',
    },
  },
  {
    id: 'legendary_asas_anjo_negras',
    name: 'Asas Grandes de Anjo Negro Lendárias',
    brand: 'Santuário Eclipse Starlight',
    category: 'acessorios',
    accessorySlot: 'back',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 85000,
    zIndex: LAYER_Z_INDEX.acessorios + 6,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Eclipse',
    swatchColor: '#0E0E13',
    secondaryColor: '#1E1B24',
    accentColor: '#EF4444',
    pattern: 'solid',
    description:
      'Relíquia Lendária animada: asas gigantes de anjo em penas negras que se movem continuamente, com 1 olho vermelho brilhante incrustado em cada ponta.',
    threeSpec: {
      garmentSilhouette: 'acc_wings',
      finish: 'velvet',
      metallicTrim: true,
      emissiveIntensity: 0.65,
      highlightColor: '#DC2626',
    },
  },
  {
    id: 'legendary_coroa_negra_diamantes',
    name: 'Coroa Negra Diamantes Vermelhos Lendária',
    brand: 'Casa Real Eclipse',
    category: 'acessorios',
    accessorySlot: 'head',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 75000,
    zIndex: LAYER_Z_INDEX.acessorios + 2,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Eclipse',
    swatchColor: '#EF4444',
    secondaryColor: '#0B0B0E',
    accentColor: '#14141A',
    pattern: 'solid',
    description:
      'Coroa real forjada em obsidiana negra com arcos imperiais e diamantes vermelhos multifacetados de brilho carmesim.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.62,
      highlightColor: '#DC2626',
    },
  },
  {
    id: 'legendary_cetro_cristal_raios',
    name: 'Cetro Negro Cristal de Raios Lendário',
    brand: 'Casa Real Eclipse',
    category: 'acessorios',
    accessorySlot: 'hand',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 80000,
    zIndex: LAYER_Z_INDEX.acessorios + 3,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Eclipse',
    swatchColor: '#EF4444',
    secondaryColor: '#0D0D12',
    accentColor: '#18181F',
    pattern: 'neon',
    description:
      'Cetro imperial negro com garras de obsidiana segurando um cristal vermelho vivo na ponta que dispara raios elétricos carmesim.',
    threeSpec: {
      garmentSilhouette: 'acc_scepter',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.72,
      highlightColor: '#FF2E4C',
    },
  },
  {
    id: 'legendary_relogio_ouro_preto',
    name: 'Relógio Dourado e Preto Lendário',
    brand: 'Atelier Chronos Eclipse',
    category: 'acessorios',
    accessorySlot: 'arm',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 65000,
    zIndex: LAYER_Z_INDEX.acessorios + 1,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Eclipse',
    swatchColor: '#111116',
    secondaryColor: '#D4AF37',
    accentColor: '#F59E0B',
    pattern: 'solid',
    description:
      'Alta relojoaria lendária bicolor em ouro 24k e ônix preto com caixa canelada, mostrador escuro e ponteiros dourados.',
    threeSpec: {
      garmentSilhouette: 'acc_watch',
      finish: 'metallic',
      metallicTrim: true,
      emissiveIntensity: 0.28,
      highlightColor: '#FDE047',
    },
  },
  {
    id: 'legendary_dragao_negro_eclipse',
    name: 'Dragão Negro Eclipse Lendário',
    brand: 'Santuário Eclipse Starlight',
    category: 'acessorios',
    accessorySlot: 'companion',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 95000,
    zIndex: LAYER_Z_INDEX.acessorios + 7,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Eclipse',
    swatchColor: '#0B0B10',
    secondaryColor: '#171720',
    accentColor: '#EF4444',
    pattern: 'solid',
    description:
      'Companheiro Lendário vivo: dragão negro com olhos vermelhos brilhantes e asas dracônicas negras com diamantes vermelhos nas pontas que voa ao lado do avatar, pousa com as patas no chão, olha para os lados e levanta voo novamente.',
    threeSpec: {
      garmentSilhouette: 'acc_black_dragon',
      finish: 'leather',
      metallicTrim: true,
      emissiveIntensity: 0.72,
      highlightColor: '#FF2438',
    },
  },
  {
    id: 'legendary_coroa_cristal_azul',
    name: 'Coroa de Cristal Azul Lendária',
    brand: 'Santuário Glacial Starlight',
    category: 'acessorios',
    accessorySlot: 'head',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 88000,
    zIndex: LAYER_Z_INDEX.acessorios + 2,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Cristal Azul',
    swatchColor: '#1D4ED8',
    secondaryColor: '#0A1E5E',
    accentColor: '#BAE6FD',
    pattern: 'solid',
    description:
      'Coroa imponente lapidada em cristais azul-escuro e azul-gelo translúcidos em degradê, com pontas verticais intercaladas e grande gema em losango central.',
    threeSpec: {
      garmentSilhouette: 'acc_crown',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.58,
      highlightColor: '#7DD3FC',
    },
  },
  {
    id: 'legendary_asas_cristal_azul',
    name: 'Asas de Cristal Azul Lendárias',
    brand: 'Santuário Glacial Starlight',
    category: 'acessorios',
    accessorySlot: 'back',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 92000,
    zIndex: LAYER_Z_INDEX.acessorios + 6,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Cristal Azul',
    swatchColor: '#2563EB',
    secondaryColor: '#0A1E5E',
    accentColor: '#E0F2FE',
    pattern: 'solid',
    description:
      'Grandes asas angelicais translúcidas forjadas em cristais azul-safira e azul-claro pontiagudos com gemas brilhantes engastadas e movimento suave.',
    threeSpec: {
      garmentSilhouette: 'acc_wings',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.62,
      highlightColor: '#BAE6FD',
    },
  },
  {
    id: 'legendary_cetro_cristal_azul',
    name: 'Cetro de Cristal Azul Lendário',
    brand: 'Santuário Glacial Starlight',
    category: 'acessorios',
    accessorySlot: 'hand',
    gender: 'unissex',
    genderStyle: 'unissex',
    itemClass: 'legendary',
    price: 86000,
    zIndex: LAYER_Z_INDEX.acessorios + 3,
    isVipOnly: false,
    isLegendary: true,
    collectionTag: 'Relíquia Lendária Cristal Azul',
    swatchColor: '#1D4ED8',
    secondaryColor: '#0A1E5E',
    accentColor: '#BAE6FD',
    pattern: 'solid',
    description:
      'Cetro imperial em cristais azul-escuro e azul-gelo translúcidos idênticos aos da Coroa de Cristal Azul, com cálice cristalino e cristal giratório brilhante na ponta.',
    threeSpec: {
      garmentSilhouette: 'acc_scepter',
      finish: 'crystal',
      metallicTrim: true,
      emissiveIntensity: 0.6,
      highlightColor: '#7DD3FC',
    },
  },
];



