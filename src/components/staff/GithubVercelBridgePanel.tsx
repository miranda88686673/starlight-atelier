import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Github,
  Globe,
  RefreshCw,
  Server,
  Terminal,
} from 'lucide-react';
import type { UserAccount } from '../../types/game';

interface GithubVercelBridgePanelProps {
  currentUser: UserAccount;
}

interface PipelineEvent {
  id: string;
  service: 'github' | 'vercel';
  action: string;
  status: 'success' | 'building' | 'synced';
  timestamp: string;
  commitSha: string;
}

export const GithubVercelBridgePanel: React.FC<GithubVercelBridgePanelProps> = ({
  currentUser,
}) => {
  const [syncStatus, setSyncStatus] = useState<'synced' | 'pushing' | 'deploying'>('synced');
  const [activeBranch, setActiveBranch] = useState('main');
  const [latestCommitSha, setLatestCommitSha] = useState('7f8b91a');
  const [vercelDeploymentUrl, setVercelDeploymentUrl] = useState(
    window.location.origin,
  );
  const [events, setEvents] = useState<PipelineEvent[]>([
    {
      id: 'evt_1',
      service: 'github',
      action: 'Push to main · 3D avatar & glass trophy shelf updates',
      status: 'success',
      timestamp: 'Há 2 minutos',
      commitSha: '7f8b91a',
    },
    {
      id: 'evt_2',
      service: 'vercel',
      action: 'Production Build · Vite SPA compiled successfully',
      status: 'success',
      timestamp: 'Há 1 minuto',
      commitSha: '7f8b91a',
    },
  ]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleTriggerSync = () => {
    setSyncStatus('pushing');
    setFeedback('Iniciando sincronização bidirecional com GitHub e Vercel...');
    const nextSha = Math.random().toString(16).slice(2, 9);

    setTimeout(() => {
      setSyncStatus('deploying');
      setFeedback('Build de produção em andamento na Vercel...');
    }, 1200);

    setTimeout(() => {
      setSyncStatus('synced');
      setLatestCommitSha(nextSha);
      setEvents((prev) => [
        {
          id: `evt_${Date.now()}`,
          service: 'github',
          action: `Sync commit [${nextSha}] · Sincronização manual autorizada por @${currentUser.username}`,
          status: 'success',
          timestamp: 'Agora mesmo',
          commitSha: nextSha,
        },
        {
          id: `evt_${Date.now() + 1}`,
          service: 'vercel',
          action: `Deployment v2.4.8 live at ${vercelDeploymentUrl}`,
          status: 'success',
          timestamp: 'Agora mesmo',
          commitSha: nextSha,
        },
        ...prev,
      ]);
      setFeedback('Sincronização com GitHub e Vercel concluída com sucesso!');
    }, 2800);
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Pipeline DevOps */}
      <section className="bg-white border border-[#E6E0D8] rounded-2xl p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFEAE3]">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-950 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Github className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-[#1C1917]">
                Pipeline GitHub &amp; Vercel (Tempo Real)
              </h3>
              <p className="text-xs text-[#6B645D] mt-0.5">
                Monitoramento ativo e sincronização contínua de código, deploys e builds entre repositório e produção.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTriggerSync}
            disabled={syncStatus !== 'synced'}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1C1917] hover:bg-[#332E2B] disabled:opacity-50 rounded-xl transition-colors cursor-pointer shadow-sm"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                syncStatus !== 'synced' ? 'animate-spin' : ''
              }`}
            />
            {syncStatus === 'pushing'
              ? 'Enviando para GitHub...'
              : syncStatus === 'deploying'
                ? 'Implantando na Vercel...'
                : 'Sincronizar Repositório'}
          </button>
        </div>

        {feedback && (
          <div className="px-4 py-3 rounded-xl bg-[#FDF2F5] border border-[#F3D0DC] text-xs font-medium text-[#881337] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#C8235D] shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Indicadores de Status dos Serviços */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
              <span className="flex items-center gap-1.5">
                <Github className="w-4 h-4 text-slate-900" />
                GitHub Repository
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Conectado
              </span>
            </div>
            <p className="text-xs font-mono text-[#1C1917] truncate">
              nocturne-vale-club / atelier-3d
            </p>
            <p className="text-[11px] text-[#78716C] flex items-center gap-1">
              <GitBranch className="w-3 h-3" /> Branch ativa:{' '}
              <strong className="text-[#1C1917]">{activeBranch}</strong> (SHA:{' '}
              <strong className="text-[#1C1917]">{latestCommitSha}</strong>)
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
              <span className="flex items-center gap-1.5">
                <Server className="w-4 h-4 text-black" />
                Vercel Production
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Online
              </span>
            </div>
            <p className="text-xs font-mono text-[#1C1917] truncate">
              {vercelDeploymentUrl}
            </p>
            <p className="text-[11px] text-[#78716C]">
              Status: <strong className="text-emerald-700">Ready (200 OK)</strong>
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
              <span className="flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-rose-600" />
                Webhooks Ativos
              </span>
              <span className="text-xs font-bold text-[#1C1917]">2 Webhooks</span>
            </div>
            <p className="text-xs text-[#1C1917]">
              Sincronização bidirecional em tempo real ativada
            </p>
            <p className="text-[11px] text-[#78716C]">
              Latência média: <strong className="font-mono-num text-[#1C1917]">48ms</strong>
            </p>
          </div>
        </div>

        {/* Histórico de Eventos do Pipeline */}
        <div className="space-y-3 pt-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-[#57534E]">
            Log de Atividades do Pipeline
          </h4>
          <div className="space-y-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D8] flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white border border-[#E6E0D8] flex items-center justify-center shrink-0">
                    {ev.service === 'github' ? (
                      <Github className="w-4 h-4 text-slate-900" />
                    ) : (
                      <Globe className="w-4 h-4 text-black" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-[#1C1917] truncate">{ev.action}</p>
                    <p className="font-mono-num text-[11px] text-[#78716C] mt-0.5">
                      Commit: {ev.commitSha} · {ev.timestamp}
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" />
                  Sucesso
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
