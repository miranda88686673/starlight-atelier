import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  Crown,
  Globe,
  Newspaper,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { NEWS_PHOTO_ASSETS } from '../data/catalog';
import {
  ClothingItem,
  FurnitureDef,
  NewsCategory,
  NewsPost,
  ServerRegion,
  UserAccount,
} from '../types/game';
import {
  getFullClothingCatalog,
  getFullFurnitureCatalog,
  isDesignerGlobalAccount,
  isPrimaryAdminAccount,
  loadWorldState,
  normalizeUsername,
} from '../utils/storage';
import { StaffRoleBadge } from './StaffDirectory';
import {
  ThreeClothingThumbnail,
  ThreeFurnitureThumbnail,
} from './three/ThreeItemThumbnail';

interface NewsFeedViewProps {
  posts: NewsPost[];
  currentUser: UserAccount;
  onPublishPost: (input: Omit<NewsPost, 'id' | 'createdAt'>) => void;
  onOpenPublicProfile: (username: string) => void;
  onGoToShop?: () => void;
  onGoToVipStore?: () => void;
}

const NEWS_CATEGORIES: Array<'todas' | NewsCategory> = [
  'todas',
  'Lançamentos',
  'Coleção VIP',
  'Comunidade & Conduta',
  'Atualizações',
];

const SERVER_FILTER_LABELS: Record<'todos' | ServerRegion, string> = {
  todos: 'Todos os Idiomas',
  BR: 'Português (BR)',
  ES: 'Español (ES)',
  EN: 'English (EN)',
};

type TierBadgeOption = 'auto' | 'VIP' | 'LENDÁRIO' | 'VIP · LENDÁRIO' | 'none';

function resizeNewsPhoto(file: File, maxWidth = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(maxWidth / img.width, maxWidth / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function resolvePostFeaturedItem(
  post: NewsPost,
  clothingMap: Map<string, ClothingItem>,
  furnitureMap: Map<string, FurnitureDef>,
  clothingList: ClothingItem[],
  furnitureList: FurnitureDef[],
): { kind: 'clothing'; item: ClothingItem } | { kind: 'furniture'; item: FurnitureDef } | null {
  const firstId = post.featuredItemIds?.[0];
  if (firstId) {
    if (post.featuredItemKind === 'furniture') {
      const f = furnitureMap.get(firstId);
      if (f) return { kind: 'furniture', item: f };
    }
    const c = clothingMap.get(firstId);
    if (c) return { kind: 'clothing', item: c };
    const f = furnitureMap.get(firstId);
    if (f) return { kind: 'furniture', item: f };
  }

  const nameHint = (post.featuredItemName || '').trim().toLowerCase();
  const titleLower = post.title.toLowerCase();
  for (const c of clothingList) {
    const cname = c.name.toLowerCase();
    if ((nameHint && cname === nameHint) || (cname.length >= 5 && titleLower.includes(cname))) {
      return { kind: 'clothing', item: c };
    }
  }
  for (const f of furnitureList) {
    const fname = f.name.toLowerCase();
    if ((nameHint && fname === nameHint) || (fname.length >= 5 && titleLower.includes(fname))) {
      return { kind: 'furniture', item: f };
    }
  }
  return null;
}

function resolvePostTierBadge(
  post: NewsPost,
  resolvedItem:
    | { kind: 'clothing'; item: ClothingItem }
    | { kind: 'furniture'; item: FurnitureDef }
    | null,
): 'VIP' | 'LENDÁRIO' | 'VIP · LENDÁRIO' | null {
  if (post.featuredItemTierBadge) return post.featuredItemTierBadge;
  if (resolvedItem) {
    const isVip = Boolean(resolvedItem.item.isVipOnly);
    const isLeg =
      resolvedItem.kind === 'clothing' && Boolean(resolvedItem.item.isLegendary);
    if (isVip && isLeg) return 'VIP · LENDÁRIO';
    if (isLeg) return 'LENDÁRIO';
    if (isVip) return 'VIP';
  }
  const combined = `${post.title} ${post.summary}`.toLowerCase();
  const hasLeg = combined.includes('lendário') || combined.includes('lendario') || combined.includes('legendary');
  const hasVip = post.category === 'Coleção VIP' || combined.includes(' vip');
  if (hasVip && hasLeg) return 'VIP · LENDÁRIO';
  if (hasLeg) return 'LENDÁRIO';
  if (hasVip) return 'VIP';
  return null;
}

const LaunchTierRibbon: React.FC<{ badge: 'VIP' | 'LENDÁRIO' | 'VIP · LENDÁRIO' }> = ({
  badge,
}) => {
  const isLegendary = badge.includes('LENDÁRIO');
  return (
    <div
      className={`w-full px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-black uppercase tracking-wider shadow-md ${
        isLegendary
          ? 'bg-gradient-to-r from-[#7C2D12] via-[#DC2626] to-[#D97706] text-amber-100 border-b border-amber-300/60'
          : 'bg-gradient-to-r from-[#78350F] via-[#D97706] to-[#F59E0B] text-white border-b border-amber-200/70'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {isLegendary ? (
          <Sparkles className="w-3.5 h-3.5 text-amber-200 shrink-0" />
        ) : (
          <Crown className="w-3.5 h-3.5 text-amber-100 shrink-0" />
        )}
        <span>FAIXA OFICIAL · {badge}</span>
      </span>
      <span className="px-2 py-0.5 rounded bg-black/25 text-[10px] font-extrabold tracking-widest">
        {badge}
      </span>
    </div>
  );
};

export const NewsFeedView: React.FC<NewsFeedViewProps> = ({
  posts,
  currentUser,
  onPublishPost,
  onOpenPublicProfile,
  onGoToShop,
  onGoToVipStore,
}) => {
  const [serverFilter, setServerFilter] = useState<'todos' | ServerRegion>('todos');
  const [categoryFilter, setCategoryFilter] = useState<'todas' | NewsCategory>('todas');
  const [composerOpen, setComposerOpen] = useState(false);

  const isOwner = isPrimaryAdminAccount(currentUser);
  const isDesigner = isDesignerGlobalAccount(currentUser);
  const canPublish =
    isOwner || isDesigner || currentUser.role === 'admin' || Boolean(currentUser.staffRoleTier);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftCategory, setDraftCategory] = useState<NewsCategory>('Lançamentos');
  const [draftServer, setDraftServer] = useState<ServerRegion>(
    currentUser.serverRegion ?? 'BR',
  );
  const [draftPhotoIdx, setDraftPhotoIdx] = useState(0);
  const [draftUploadedPhotoUrl, setDraftUploadedPhotoUrl] = useState<string | null>(null);
  const [draftUploadedPhotoName, setDraftUploadedPhotoName] = useState<string>('');
  const [draftFeaturedItemValue, setDraftFeaturedItemValue] = useState<string>('');
  const [draftTierOption, setDraftTierOption] = useState<TierBadgeOption>('auto');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  const world = useMemo(() => loadWorldState(), []);
  const clothingCatalog = useMemo(() => {
    const deleted = new Set(world.deletedItemIds ?? []);
    return getFullClothingCatalog(world).filter((c) => !deleted.has(c.id));
  }, [world]);
  const furnitureCatalog = useMemo(() => {
    const deleted = new Set(world.deletedItemIds ?? []);
    return getFullFurnitureCatalog(world).filter((f) => !deleted.has(f.id));
  }, [world]);

  const clothingMap = useMemo(
    () => new Map(clothingCatalog.map((c) => [c.id, c])),
    [clothingCatalog],
  );
  const furnitureMap = useMemo(
    () => new Map(furnitureCatalog.map((f) => [f.id, f])),
    [furnitureCatalog],
  );

  const handlePcPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Selecione uma imagem válida (PNG, JPG ou WebP).');
      return;
    }
    try {
      const dataUrl = await resizeNewsPhoto(file, 960);
      setDraftUploadedPhotoUrl(dataUrl);
      setDraftUploadedPhotoName(file.name);
      setUploadError(null);
    } catch {
      setUploadError('Não foi possível carregar a foto selecionada.');
    }
  };

  const filteredPosts = useMemo(() => {
    return [...posts]
      .filter((post) => {
        if (serverFilter !== 'todos' && post.serverRegion !== serverFilter) return false;
        if (categoryFilter !== 'todas' && post.category !== categoryFilter) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [posts, serverFilter, categoryFilter]);

  const handleSubmitPost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPublish || !draftTitle.trim() || !draftBody.trim()) return;
    const chosenAsset = NEWS_PHOTO_ASSETS[draftPhotoIdx] ?? NEWS_PHOTO_ASSETS[0];
    const finalImageUrl = draftUploadedPhotoUrl || chosenAsset.url;
    const finalCaption = draftUploadedPhotoUrl
      ? draftUploadedPhotoName || 'Foto enviada do computador'
      : chosenAsset.label;

    let featuredItemIds: string[] | undefined;
    let featuredItemKind: 'clothing' | 'furniture' | undefined;
    let featuredItemName: string | undefined;
    let inferredBadge: 'VIP' | 'LENDÁRIO' | 'VIP · LENDÁRIO' | undefined;

    if (draftFeaturedItemValue) {
      const [kind, id] = draftFeaturedItemValue.split(':');
      if (kind === 'clothing') {
        const item = clothingMap.get(id);
        if (item) {
          featuredItemIds = [item.id];
          featuredItemKind = 'clothing';
          featuredItemName = item.name;
          if (item.isVipOnly && item.isLegendary) inferredBadge = 'VIP · LENDÁRIO';
          else if (item.isLegendary) inferredBadge = 'LENDÁRIO';
          else if (item.isVipOnly) inferredBadge = 'VIP';
        }
      } else if (kind === 'furniture') {
        const furn = furnitureMap.get(id);
        if (furn) {
          featuredItemIds = [furn.id];
          featuredItemKind = 'furniture';
          featuredItemName = furn.name;
          if (furn.isVipOnly) inferredBadge = 'VIP';
        }
      }
    }

    const finalTierBadge =
      draftTierOption === 'none'
        ? undefined
        : draftTierOption === 'auto'
          ? inferredBadge
          : draftTierOption;

    onPublishPost({
      title: draftTitle.trim(),
      summary:
        draftSummary.trim() ||
        draftBody.trim().slice(0, 140) + (draftBody.trim().length > 140 ? '…' : ''),
      body: draftBody.trim(),
      imageUrl: finalImageUrl,
      imageCaption: finalCaption,
      category: draftCategory,
      serverRegion: draftServer,
      authorAccountId: currentUser.id,
      authorUsername: normalizeUsername(currentUser.username),
      authorDisplayName: currentUser.displayName,
      authorRoleTier: currentUser.staffRoleTier ?? 'admin',
      featuredItemIds,
      featuredItemKind,
      featuredItemName,
      featuredItemTierBadge: finalTierBadge,
    });
    setDraftTitle('');
    setDraftSummary('');
    setDraftBody('');
    setDraftUploadedPhotoUrl(null);
    setDraftUploadedPhotoName('');
    setDraftFeaturedItemValue('');
    setDraftTierOption('auto');
    setComposerOpen(false);
    setPublishNotice('Publicação editorial adicionada ao Jornal Starlight!');
    window.setTimeout(() => setPublishNotice(null), 4000);
  };

  const leadPost = filteredPosts[0];
  const secondaryPosts = filteredPosts.slice(1);

  const formatPostDate = (ts: number) =>
    new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  const renderItemShowcase = (
    resolved:
      | { kind: 'clothing'; item: ClothingItem }
      | { kind: 'furniture'; item: FurnitureDef }
      | null,
    compact = false,
  ) => {
    if (!resolved) return null;
    return (
      <div
        className={`flex items-center gap-2.5 rounded-xl bg-white/95 backdrop-blur-sm border border-[#E6E0D8] shadow-md ${
          compact ? 'p-2' : 'p-2.5'
        }`}
      >
        <div
          className={`rounded-lg bg-[#FAF8F5] border border-[#EFEAE3] flex items-center justify-center overflow-hidden shrink-0 ${
            compact ? 'w-12 h-12' : 'w-16 h-16'
          }`}
        >
          {resolved.kind === 'clothing' ? (
            <ThreeClothingThumbnail item={resolved.item} />
          ) : (
            <ThreeFurnitureThumbnail def={resolved.item} />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#C8235D]">
            {resolved.kind === 'clothing' ? 'Peça de Lançamento' : 'Móvel de Lançamento'}
          </p>
          <p className="text-xs font-bold text-[#1C1917] truncate">
            {resolved.item.name}
          </p>
          <p className="text-[10px] font-mono-num text-[#57534E]">
            {resolved.item.price.toLocaleString('pt-BR')} AM
          </p>
        </div>
      </div>
    );
  };

  const leadResolvedItem = leadPost
    ? resolvePostFeaturedItem(
        leadPost,
        clothingMap,
        furnitureMap,
        clothingCatalog,
        furnitureCatalog,
      )
    : null;
  const leadTierBadge = leadPost
    ? resolvePostTierBadge(leadPost, leadResolvedItem)
    : null;

  return (
    <div className="space-y-6">
      {/* Cabeçalho Editorial da Revista / Notícias */}
      <section className="bg-white border border-[#E6E0D8] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#FDF2F5] border border-[#F3D0DC] text-[#C8235D] flex items-center justify-center shrink-0">
            <Newspaper className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-3xl font-bold text-[#1C1917] tracking-tight">
              Starlight Magazine &amp; Notícias
            </h2>
            <p className="text-sm text-[#57534E] mt-0.5 max-w-2xl">
              Cobertura fotográfica dos lançamentos da Starplaza, edições Lendárias VIP, eventos da comunidade e boletins oficiais (BR · ES · EN).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onGoToVipStore && (
            <button
              type="button"
              onClick={onGoToVipStore}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#78350F] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#D97706] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Loja Premium
            </button>
          )}
          {onGoToShop && (
            <button
              type="button"
              onClick={onGoToShop}
              className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#F5F2EC] hover:bg-[#EAE4DA] border border-[#DFD8CE] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Visitar Starplaza
            </button>
          )}
          {canPublish && (
            <button
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#C8235D] hover:bg-[#A61B4B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Publicar Matéria
            </button>
          )}
        </div>
      </section>

      {publishNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#FDF2F5] border border-[#F3D0DC] text-xs font-medium text-[#9E1646]"
        >
          {publishNotice}
        </div>
      )}

      {/* Formulário Editorial para publicação com foto do PC e lançamento de item */}
      {canPublish && composerOpen && (
        <section className="bg-white border border-[#E6E0D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#EFEAE3]">
            <h3 className="text-base font-semibold text-[#1C1917] flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#C8235D]" />
              Nova Publicação Fotográfica da Equipe
            </h3>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label="Fechar editor"
              className="p-1 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitPost} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="block md:col-span-2">
                <span className="text-xs font-semibold text-[#44403C]">
                  Manchete da Notícia
                </span>
                <input
                  type="text"
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Ex: Novo Drop Y2K e Encontro na Cobertura!"
                  className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">Categoria</span>
                  <select
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value as NewsCategory)}
                    className="mt-1 w-full px-2.5 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  >
                    <option value="Lançamentos">Lançamentos</option>
                    <option value="Coleção VIP">Coleção VIP</option>
                    <option value="Comunidade & Conduta">Comunidade &amp; Conduta</option>
                    <option value="Atualizações">Atualizações</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[#44403C]">Servidor</span>
                  <select
                    value={draftServer}
                    onChange={(e) => setDraftServer(e.target.value as ServerRegion)}
                    className="mt-1 w-full px-2.5 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                  >
                    <option value="BR">BR (PT)</option>
                    <option value="ES">ES (ES)</option>
                    <option value="EN">EN (EN)</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8]">
              <label className="block">
                <span className="text-xs font-semibold text-[#44403C] inline-flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#C8235D]" />
                  Vincular Item Lançado (exibe foto do item na notícia)
                </span>
                <select
                  value={draftFeaturedItemValue}
                  onChange={(e) => setDraftFeaturedItemValue(e.target.value)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                >
                  <option value="">Nenhum item específico</option>
                  <optgroup label="Roupas &amp; Acessórios">
                    {clothingCatalog.map((item) => (
                      <option key={item.id} value={`clothing:${item.id}`}>
                        {item.name}
                        {item.isLegendary ? ' [LENDÁRIO]' : ''}
                        {item.isVipOnly ? ' [VIP]' : ''}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Móveis da Suíte">
                    {furnitureCatalog.map((furn) => (
                      <option key={furn.id} value={`furniture:${furn.id}`}>
                        {furn.name}
                        {furn.isVipOnly ? ' [VIP]' : ''}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[#44403C] inline-flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-[#D97706]" />
                  Faixa de Destaque do Lançamento
                </span>
                <select
                  value={draftTierOption}
                  onChange={(e) => setDraftTierOption(e.target.value as TierBadgeOption)}
                  className="mt-1 w-full px-2.5 py-2 text-xs bg-white border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
                >
                  <option value="auto">Automática conforme item selecionado</option>
                  <option value="VIP">Faixa VIP</option>
                  <option value="LENDÁRIO">Faixa LENDÁRIO</option>
                  <option value="VIP · LENDÁRIO">Faixa VIP · LENDÁRIO</option>
                  <option value="none">Sem faixa</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-[#44403C]">
                Linha fina / Resumo curto
              </span>
              <input
                type="text"
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
                placeholder="Resumo exibido abaixo da foto..."
                className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-[#44403C]">
                Texto completo da matéria
              </span>
              <textarea
                rows={3}
                required
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder="Escreva a novidade e orientações para a comunidade..."
                className="mt-1 w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D8] rounded-lg focus:outline-none focus:border-[#C8235D]"
              />
            </label>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#44403C]">
                  Foto Editorial da Capa (do PC / Arquivos ou Galeria)
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Enviar Foto do PC / Arquivos
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePcPhotoUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>

              {uploadError && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 rounded-lg">
                  {uploadError}
                </p>
              )}

              {draftUploadedPhotoUrl && (
                <div className="p-3 rounded-xl bg-[#FAF8F5] border-2 border-[#C8235D] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={draftUploadedPhotoUrl}
                      alt="Foto selecionada do computador"
                      className="w-24 h-16 object-cover rounded-lg border border-[#E6E0D8]"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1C1917] truncate">
                        Foto do computador selecionada
                      </p>
                      <p className="text-[11px] text-[#57534E] truncate">
                        {draftUploadedPhotoName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftUploadedPhotoUrl(null);
                      setDraftUploadedPhotoName('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C] bg-white border border-[#FECACA] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Usar Galeria
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {NEWS_PHOTO_ASSETS.map((asset, idx) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => {
                      setDraftUploadedPhotoUrl(null);
                      setDraftPhotoIdx(idx);
                    }}
                    className={`rounded-lg overflow-hidden border-2 text-left transition-all cursor-pointer ${
                      !draftUploadedPhotoUrl && draftPhotoIdx === idx
                        ? 'border-[#C8235D] ring-2 ring-[#C8235D]/20'
                        : 'border-[#E6E0D8] opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={asset.url}
                      alt={asset.label}
                      className="w-full h-20 object-cover"
                    />
                    <p className="p-1.5 text-[10px] font-medium text-[#1C1917] line-clamp-1 bg-[#FAF8F5]">
                      {asset.label}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#57534E] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] rounded-lg cursor-pointer"
              >
                Publicar no Jornal
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Barra de Filtros por Idioma / Servidor e Categoria */}
      <section className="bg-white border border-[#E6E0D8] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['todos', 'BR', 'ES', 'EN'] as const).map((srv) => (
            <button
              key={srv}
              type="button"
              onClick={() => setServerFilter(srv)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                serverFilter === srv
                  ? 'bg-[#C8235D] text-white'
                  : 'bg-[#FAF8F5] border border-[#E6E0D8] text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              {SERVER_FILTER_LABELS[srv]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {NEWS_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#F5F2EC] text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {cat === 'todas' ? 'Todas as Editorias' : cat}
            </button>
          ))}
        </div>
      </section>

      {filteredPosts.length === 0 ? (
        <div className="bg-white border border-[#E6E0D8] rounded-xl p-12 text-center text-sm text-[#57534E]">
          Nenhuma matéria publicada neste filtro ainda.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Matéria Principal em Destaque */}
          {leadPost && (
            <article className="bg-white border border-[#E6E0D8] rounded-xl overflow-hidden">
              {leadTierBadge && <LaunchTierRibbon badge={leadTierBadge} />}
              <div className="grid grid-cols-1 lg:grid-cols-12">
                <div className="lg:col-span-7 relative bg-[#F5F2EC]">
                  <img
                    src={leadPost.imageUrl}
                    alt={leadPost.title}
                    className="w-full h-72 lg:h-full max-h-[400px] object-cover"
                  />
                  {leadResolvedItem && (
                    <div className="absolute top-3 right-3 max-w-[240px]">
                      {renderItemShowcase(leadResolvedItem, false)}
                    </div>
                  )}
                  {leadPost.imageCaption && (
                    <p className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-[#1C1917]/80 text-white text-[11px] font-medium">
                      {leadPost.imageCaption}
                    </p>
                  )}
                </div>

                <div className="lg:col-span-5 p-6 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-[#FDF2F5] text-[#9E1646] border border-[#F4C4D5]">
                        {leadPost.category}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#F5F2EC] text-[#44403C] font-mono-num">
                        Servidor {leadPost.serverRegion}
                      </span>
                      {leadTierBadge && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-[#78350F] border border-amber-300 font-extrabold">
                          {leadTierBadge}
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#1C1917] mt-3 leading-snug">
                      {leadPost.title}
                    </h3>
                    <p className="text-sm font-medium text-[#44403C] mt-2 leading-relaxed">
                      {leadPost.summary}
                    </p>
                    <p className="text-xs text-[#57534E] mt-3 leading-relaxed">
                      {leadPost.body}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#EFEAE3] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPublicProfile(leadPost.authorUsername)}
                      className="inline-flex flex-wrap items-center gap-2 text-left hover:underline cursor-pointer"
                    >
                      <span className="text-xs font-bold text-[#1C1917]">
                        {leadPost.authorDisplayName}
                      </span>
                      <StaffRoleBadge tier={leadPost.authorRoleTier} compact />
                    </button>

                    <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[#78716C]">
                      <Calendar className="w-3 h-3" />
                      {formatPostDate(leadPost.createdAt)}
                    </span>
                  </div>
                </div>
              </div>
            </article>
          )}

          {/* Demais Matérias Fotográficas */}
          {secondaryPosts.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {secondaryPosts.map((post) => {
                const resolvedItem = resolvePostFeaturedItem(
                  post,
                  clothingMap,
                  furnitureMap,
                  clothingCatalog,
                  furnitureCatalog,
                );
                const tierBadge = resolvePostTierBadge(post, resolvedItem);
                return (
                  <article
                    key={post.id}
                    className="bg-white border border-[#E6E0D8] rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {tierBadge && <LaunchTierRibbon badge={tierBadge} />}
                      <div className="relative h-48 bg-[#F5F2EC]">
                        <img
                          src={post.imageUrl}
                          alt={post.title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#1C1917]/85 text-white text-[10px] font-semibold font-mono-num">
                          Servidor {post.serverRegion}
                        </span>
                        {resolvedItem && (
                          <div className="absolute bottom-2 right-2 max-w-[205px]">
                            {renderItemShowcase(resolvedItem, true)}
                          </div>
                        )}
                      </div>

                      <div className="p-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold text-[#C8235D]">
                            {post.category}
                          </span>
                          {tierBadge && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-[#78350F] border border-amber-300">
                              {tierBadge}
                            </span>
                          )}
                        </div>
                        <h4 className="font-display text-xl font-bold text-[#1C1917] mt-1 leading-snug">
                          {post.title}
                        </h4>
                        <p className="text-xs font-medium text-[#44403C] mt-2 leading-relaxed">
                          {post.summary}
                        </p>
                        <p className="text-xs text-[#6B645D] mt-2 leading-relaxed line-clamp-4">
                          {post.body}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-[#EFEAE3] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenPublicProfile(post.authorUsername)}
                        className="inline-flex flex-wrap items-center gap-1.5 text-left hover:underline cursor-pointer"
                      >
                        <span className="text-xs font-bold text-[#1C1917]">
                          {post.authorDisplayName}
                        </span>
                        <StaffRoleBadge tier={post.authorRoleTier} compact />
                      </button>

                      <span className="text-[11px] font-mono-num text-[#78716C]">
                        {formatPostDate(post.createdAt)}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
