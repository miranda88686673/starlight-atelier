import React, { useState } from 'react';
import { Trophy, Award, CheckCircle, Star, Sparkles, X, Gift } from 'lucide-react';
import type { PlayerProgressState, AchievementDef } from '../types/game';
import { ACHIEVEMENTS_CATALOG } from '../types/game';

interface AchievementsModalProps {
  player: PlayerProgressState;
  onUpdatePlayer: (updater: (prev: PlayerProgressState) => PlayerProgressState) => void;
  onClose: () => void;
}

export const AchievementsModal: React.FC<AchievementsModalProps> = ({
  player,
  onUpdatePlayer,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [claimEffect, setClaimEffect] = useState<string | null>(null);

  const unlockedIds = player.achievementsUnlocked || [];
  const progressMap = player.achievementProgress || {};

  const handleClaim = (ach: AchievementDef) => {
    if (unlockedIds.includes(ach.id)) return;

    onUpdatePlayer((prev) => {
      const updatedUnlocked = [...(prev.achievementsUnlocked || []), ach.id];
      const newStarcoins = prev.starcoins + ach.rewardAm;
      return {
        ...prev,
        achievementsUnlocked: updatedUnlocked,
        starcoins: newStarcoins,
      };
    });

    setClaimEffect(ach.id);
    setTimeout(() => setClaimEffect(null), 2000);
  };

  const filteredAchievements = ACHIEVEMENTS_CATALOG.filter((ach: AchievementDef) => {
    const isUnlocked = unlockedIds.includes(ach.id);
    const progress = progressMap[ach.id] || (isUnlocked ? ach.targetCount : 0);
    const isReadyToClaim = progress >= ach.targetCount && !isUnlocked;

    if (activeTab === 'unlocked') return isUnlocked || isReadyToClaim;
    if (activeTab === 'locked') return !isUnlocked && progress < ach.targetCount;
    return true;
  });

  const totalUnlocked = ACHIEVEMENTS_CATALOG.filter((ach: AchievementDef) => unlockedIds.includes(ach.id)).length;
  const totalCount = ACHIEVEMENTS_CATALOG.length;
  const completionPercentage = Math.round((totalUnlocked / totalCount) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fadeIn">
      <div className="bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-900 border border-amber-500/30 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl shadow-indigo-500/20 text-white flex flex-col max-h-[85vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/30">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Trophy className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-500">
                Sala de Conquistas & Marcos
              </h2>
              <p className="text-xs text-indigo-300">
                Complete marcos pelo hotel e ganhe Starcoins (AM) e insígnias exclusivas!
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-indigo-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Bar Overview */}
        <div className="px-6 py-4 bg-indigo-900/20 border-b border-indigo-500/20 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="w-full sm:w-2/3">
            <div className="flex justify-between text-xs text-indigo-200 mb-1 font-semibold">
              <span>Progresso Total do Jogador</span>
              <span className="text-amber-400">{totalUnlocked} de {totalCount} desbloqueadas ({completionPercentage}%)</span>
            </div>
            <div className="w-full h-3 bg-black/40 rounded-full overflow-hidden p-0.5 border border-indigo-500/30">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 rounded-full transition-all duration-500"
                style={{ width: `${completionPercentage}%` }}
              />
            </div>
          </div>

          <div className="flex items-center space-x-2 bg-black/40 px-3 py-1.5 rounded-xl border border-amber-500/30">
            <Sparkles className="w-4 h-4 text-amber-400 animate-spin" />
            <span className="text-xs font-bold text-amber-300">Insígnias no Perfil</span>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 bg-black/20 px-6 pt-3 space-x-3">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 rounded-t-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 border-t border-x border-indigo-400/40'
                : 'text-indigo-300 hover:bg-white/5'
            }`}
          >
            Todas ({ACHIEVEMENTS_CATALOG.length})
          </button>
          <button
            onClick={() => setActiveTab('unlocked')}
            className={`px-4 py-2 rounded-t-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'unlocked'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 border-t border-x border-indigo-400/40'
                : 'text-indigo-300 hover:bg-white/5'
            }`}
          >
            Desbloqueadas ({totalUnlocked})
          </button>
          <button
            onClick={() => setActiveTab('locked')}
            className={`px-4 py-2 rounded-t-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'locked'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 border-t border-x border-indigo-400/40'
                : 'text-indigo-300 hover:bg-white/5'
            }`}
          >
            Pendentes ({totalCount - totalUnlocked})
          </button>
        </div>

        {/* Achievements List */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {filteredAchievements.length === 0 ? (
            <div className="text-center py-12 text-indigo-400">
              <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30 text-amber-400" />
              <p className="text-sm font-medium">Nenhuma conquista encontrada nesta categoria.</p>
            </div>
          ) : (
            filteredAchievements.map((ach: AchievementDef) => {
              const isUnlocked = unlockedIds.includes(ach.id);
              const currentVal = progressMap[ach.id] || (isUnlocked ? ach.targetCount : 0);
              const progressPct = Math.min(100, Math.round((currentVal / ach.targetCount) * 100));
              const canClaim = currentVal >= ach.targetCount && !isUnlocked;

              return (
                <div
                  key={ach.id}
                  className={`relative p-4 rounded-xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                    isUnlocked
                      ? 'bg-emerald-950/20 border-emerald-500/30 shadow-lg shadow-emerald-500/5'
                      : canClaim
                      ? 'bg-amber-950/30 border-amber-500/50 shadow-lg shadow-amber-500/20 animate-pulse'
                      : 'bg-black/30 border-white/10 opacity-80'
                  }`}
                >
                  <div className="flex items-start space-x-3">
                    <div
                      className={`p-3 rounded-xl flex items-center justify-center border shadow-inner ${
                        isUnlocked
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                          : canClaim
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                          : 'bg-white/5 text-indigo-400 border-white/10'
                      }`}
                    >
                      {isUnlocked ? (
                        <CheckCircle className="w-6 h-6 text-emerald-400" />
                      ) : (
                        <Trophy className="w-6 h-6" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-sm font-bold text-white">{ach.title}</h3>
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border"
                          style={{
                            backgroundColor: `${ach.rewardBadgeColor}20`,
                            color: ach.rewardBadgeColor,
                            borderColor: `${ach.rewardBadgeColor}40`,
                          }}
                        >
                          {ach.rewardBadgeTitle}
                        </span>
                      </div>
                      <p className="text-xs text-indigo-200 mt-0.5">{ach.description}</p>

                      <div className="mt-2 flex items-center space-x-3">
                        <div className="w-36 h-2 bg-black/50 rounded-full overflow-hidden border border-white/10">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isUnlocked ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-indigo-300">
                          {Math.min(currentVal, ach.targetCount)} / {ach.targetCount}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 w-full sm:w-auto justify-end">
                    <div className="text-right">
                      <div className="text-xs text-indigo-300">Recompensa</div>
                      <div className="text-sm font-bold text-amber-400 flex items-center justify-end space-x-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        <span>+{ach.rewardAm} AM</span>
                      </div>
                    </div>

                    {isUnlocked ? (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center space-x-1">
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Resgatado</span>
                      </span>
                    ) : canClaim ? (
                      <button
                        onClick={() => handleClaim(ach)}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/30 hover:brightness-110 transition-all flex items-center space-x-1 cursor-pointer"
                      >
                        <Gift className="w-3.5 h-3.5" />
                        <span>Resgatar Recompensa</span>
                      </button>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-indigo-400 text-xs font-semibold">
                        Em Progresso
                      </span>
                    )}
                  </div>

                  {claimEffect === ach.id && (
                    <div className="absolute inset-0 bg-amber-500/20 backdrop-blur-xs rounded-xl flex items-center justify-center animate-fadeIn pointer-events-none">
                      <div className="bg-amber-500 text-slate-950 font-black text-sm px-4 py-2 rounded-xl shadow-2xl animate-bounce">
                        +{ach.rewardAm} Starcoins Resgatados com Sucesso!
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-black/40 border-t border-white/10 flex items-center justify-between">
          <span className="text-xs text-indigo-300 flex items-center space-x-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Insígnias desbloqueadas aparecem no seu perfil público e crachá.</span>
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
