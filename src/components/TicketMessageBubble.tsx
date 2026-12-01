import React, { useMemo } from 'react';
import type { StaffRoleTier, SupportChatMessage } from '../types/game';
import { loadAccounts, loadPlayerProgress, normalizeUsername } from '../utils/storage';
import { ProfileAvatar } from './ProfileAvatar';
import { StaffRoleBadge } from './StaffDirectory';

interface TicketMessageBubbleProps {
  message: SupportChatMessage;
  /** Define qual lado o balão da Staff aparece (esquerda na tela do jogador, direita no painel CM) */
  staffAlign?: 'left' | 'right';
}

/**
 * Balão de fala unificado de Tickets (Tela Inicial, In-game e Central Community Manager).
 * - Respostas da Staff exibem foto de perfil, nome da conta e insígnia do cargo.
 * - Balão da Staff sempre possui borda laranja brilhante.
 * - Zero indicação de natureza automatizada (aparência 100% humana).
 */
export const TicketMessageBubble: React.FC<TicketMessageBubbleProps> = ({
  message,
  staffAlign = 'left',
}) => {
  const isPlayer = message.senderRole === 'player';

  const resolvedStaffMeta = useMemo(() => {
    if (isPlayer) return null;
    const accounts = loadAccounts();
    const matched = accounts.find(
      (a) =>
        (message.senderAccountId && a.id === message.senderAccountId) ||
        (message.senderUsername &&
          normalizeUsername(a.username) === normalizeUsername(message.senderUsername)) ||
        normalizeUsername(a.displayName) === normalizeUsername(message.senderName) ||
        normalizeUsername(a.username) === normalizeUsername(message.senderName),
    );
    const progress = matched ? loadPlayerProgress(matched.id, matched.avatarGender) : null;
    const tier: StaffRoleTier =
      message.senderStaffTier ??
      matched?.staffRoleTier ??
      (message.senderRole === 'admin'
        ? 'admin'
        : message.senderRole === 'moderator'
          ? 'moderation'
          : 'cm_br');

    const photoUrl =
      message.senderAvatarUrl ||
      matched?.profilePic ||
      progress?.profilePic ||
      progress?.customAvatarUrl;

    return {
      displayName: message.senderName || matched?.displayName || 'Staff Nocturne Vale',
      accountUsername: message.senderUsername || matched?.username || message.senderName,
      tier,
      photoUrl,
      equipped: progress?.equipped ?? {},
      skinTone: progress?.skinTone ?? 'pessego',
      avatarGender: matched?.avatarGender ?? progress?.avatarGender ?? 'feminino',
    };
  }, [isPlayer, message]);

  const timeLabel = new Date(message.createdAt).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isPlayer) {
    const alignClass = staffAlign === 'left' ? 'items-end' : 'items-start';
    return (
      <div className={`flex flex-col ${alignClass}`}>
        <span className="text-[10px] font-semibold text-[#5C5149] mb-0.5">
          {message.senderName} · {timeLabel}
        </span>
        <div
          className={`max-w-[85%] px-3 py-2 rounded-xl text-xs leading-relaxed whitespace-pre-line ${
            staffAlign === 'left'
              ? 'bg-[#761334] text-white'
              : 'bg-[#FAF8F5] border border-[#E6E0D8] text-[#1C1917]'
          }`}
        >
          {message.text}
        </div>
      </div>
    );
  }

  const staffIsRight = staffAlign === 'right';
  const meta = resolvedStaffMeta!;

  return (
    <div
      className={`flex items-start gap-2.5 ${staffIsRight ? 'flex-row-reverse text-right' : 'flex-row text-left'}`}
    >
      <ProfileAvatar
        username={meta.accountUsername}
        equipped={meta.equipped}
        skinTone={meta.skinTone}
        avatarGender={meta.avatarGender}
        profilePic={meta.photoUrl}
        customAvatarUrl={meta.photoUrl}
        avatarDisplayMode={meta.photoUrl ? 'photo' : 'medoll'}
        sizeClass="w-9 h-9"
        roundedClass="rounded-full"
      />

      <div className={`min-w-0 max-w-[82%] flex flex-col ${staffIsRight ? 'items-end' : 'items-start'}`}>
        <div
          className={`flex flex-wrap items-center gap-1.5 mb-1 ${
            staffIsRight ? 'justify-end' : 'justify-start'
          }`}
        >
          <span className="text-[11px] font-bold text-[#1C1917]">
            {meta.displayName}
          </span>
          {meta.accountUsername &&
            normalizeUsername(meta.accountUsername) !== normalizeUsername(meta.displayName) && (
              <span className="text-[10px] font-mono text-[#6B645D]">
                ({meta.accountUsername})
              </span>
            )}
          <StaffRoleBadge tier={meta.tier} compact />
          <span className="text-[10px] text-[#78716C]">· {timeLabel}</span>
        </div>

        {/* Balão de fala da Staff com borda laranja brilhante obrigatória */}
        <div className="px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-line bg-white text-[#1C1917] border-2 border-orange-500 shadow-[0_0_16px_rgba(249,115,22,0.75)] ring-1 ring-orange-400/50">
          {message.text}
        </div>
      </div>
    </div>
  );
};
