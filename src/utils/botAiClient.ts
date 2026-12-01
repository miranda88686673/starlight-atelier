import { resolveCoreStaffRole } from '../core/security/RoleGuard';
import type {
  RoomChatMessage,
  RoomReportEntry,
  ServerRegion,
  StaffRoleTier,
  SupportChatMessage,
  SupportTicket,
  UserAccount,
} from '../types/game';
import { updateTicketInFirestore } from '../firebase';
import { notifyRemoteSupportTickets } from '../core/state/socketBridge';
import { appendAiLog } from './aiBots';
import { loadAccounts, loadPlayerProgress } from './storage';

export type BotAiTaskType =
  | 'ticket_reply'
  | 'moderate_room'
  | 'assist_support'
  | 'reception_welcome'
  | 'staff_coordination'
  | 'designer_concept';

export interface GeminiBotTaskResult {
  replyText: string;
  roomMessage?: string;
  summary: string;
  moderationAction: 'none' | 'warn' | 'mute' | 'ban';
  targetUsername?: string;
  moderationReason?: string;
  newsTitle?: string;
  newsSummary?: string;
}

export function mapRoleTierToDefaultBotTask(tier?: StaffRoleTier): BotAiTaskType {
  if (!tier) return 'staff_coordination';
  if (tier === 'cm_br' || tier === 'cm_es' || tier === 'cm_en') return 'ticket_reply';
  if (tier === 'mod_br' || tier === 'mod_es' || tier === 'mod_en' || tier === 'moderation') {
    return 'moderate_room';
  }
  if (tier === 'support') return 'assist_support';
  if (tier === 'reception') return 'reception_welcome';
  if (tier === 'designer_global') return 'designer_concept';
  return 'staff_coordination';
}

export function formatBotTicketSignOff(botDisplayName: string, bodyText: string): string {
  const cleaned = bodyText.trim();
  const marker = 'atenciosamente community manager do nocturne vale';
  if (cleaned.toLowerCase().includes(marker)) {
    return cleaned;
  }
  return `${cleaned}\n\n${botDisplayName}\nAtenciosamente Community Manager do Nocturne Vale`;
}

export async function executeGeminiBotTask(params: {
  bot: UserAccount;
  taskType: BotAiTaskType;
  actor?: UserAccount | null;
  context?: {
    customInstruction?: string;
    roomName?: string;
    recentMessages?: Array<Pick<RoomChatMessage, 'senderUsername' | 'text'>>;
    reports?: Array<Pick<RoomReportEntry, 'target' | 'reason' | 'reporter'>>;
    ticket?: SupportTicket;
  };
}): Promise<{ ok: true; result: GeminiBotTaskResult } | { ok: false; error: string }> {
  const { bot, taskType, actor, context } = params;
  const botProgress = loadPlayerProgress(bot.id, bot.avatarGender);
  const actorRole = actor ? resolveCoreStaffRole(actor) : 'cm';

  try {
    const res = await fetch('/api/ai/bot-execute-task', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(actor
          ? {
              'x-actor-id': actor.id,
              'x-staff-role': actorRole || 'admin',
              'x-actor-email': actor.email,
            }
          : {}),
      },
      body: JSON.stringify({
        actorId: actor?.id ?? bot.id,
        adminEmail: actor?.email,
        role: actorRole ?? 'cm',
        taskType,
        botProfile: {
          id: bot.id,
          displayName: bot.displayName,
          username: bot.username,
          staffRoleTier: bot.staffRoleTier,
          staffRoleTitle: bot.staffRoleTitle,
          serverRegion: bot.serverRegion,
          botAiSpecialty: bot.botAiSpecialty,
          botAiPrompt: bot.botAiPrompt,
          bio: botProgress.bio,
        },
        context: context
          ? {
              customInstruction: context.customInstruction,
              roomName: context.roomName,
              recentMessages: context.recentMessages?.map((m) => ({
                senderUsername: m.senderUsername,
                text: m.text,
              })),
              reports: context.reports?.map((r) => ({
                target: r.target,
                reason: r.reason,
                reporter: r.reporter,
              })),
              ticket: context.ticket
                ? {
                    id: context.ticket.id,
                    subject: context.ticket.subject,
                    category: context.ticket.category,
                    serverRegion: context.ticket.serverRegion,
                    requesterUsername: context.ticket.requesterUsername,
                    messages: context.ticket.messages.map((m) => ({
                      senderName: m.senderName,
                      senderRole: m.senderRole,
                      text: m.text,
                    })),
                  }
                : undefined,
            }
          : undefined,
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      result?: GeminiBotTaskResult;
    };

    if (!res.ok || !data.ok || !data.result) {
      return {
        ok: false,
        error: data.error || 'Falha ao executar inteligência artificial do integrante.',
      };
    }

    appendAiLog({
      botId: bot.id,
      botName: bot.displayName,
      botUsername: bot.username,
      serverRegion: bot.serverRegion,
      category:
        taskType === 'moderate_room'
          ? 'moderation'
          : taskType === 'designer_concept'
            ? 'design'
            : 'maintenance',
      issueDetected: `Tarefa Gemini (${taskType})`,
      actionTaken: data.result.summary,
      status:
        data.result.moderationAction === 'ban'
          ? 'banned'
          : data.result.moderationAction === 'mute'
            ? 'muted'
            : data.result.moderationAction === 'warn'
              ? 'warning'
              : 'healthy',
    });

    return { ok: true, result: data.result };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Erro de conexão com o motor Gemini do servidor.',
    };
  }
}

function getSmartFallbackTicketReply(ticket: SupportTicket, region: ServerRegion): string {
  const messages = ticket.messages || [];
  const playerMsgs = messages.filter((m) => m.senderRole === 'player' || m.sender === 'user');
  const lastUserText = (playerMsgs[playerMsgs.length - 1]?.text || ticket.subject || '').trim();
  const lower = lastUserText.toLowerCase();

  const historySummary = playerMsgs.map((m) => m.text).join(' ');
  const lowerHistory = historySummary.toLowerCase();

  if (region === 'ES') {
    if (lower.includes('login') || lower.includes('contraseña') || lower.includes('entrar') || lower.includes('cuenta') || lower.includes('clave')) {
      return `Hola. Comprendo tu duda sobre el acceso. Para entrar al Nocturne Vale Club, puedes usar tu nombre de usuario en la pantalla de inicio o iniciar sesión con tu cuenta de Google. Si olvidaste tu contraseña, utiliza la opción de recuperación de cuenta. ¿Te puedo ayudar con algo más?`;
    }
    if (lower.includes('vip') || lower.includes('monedas') || lower.includes('starcoins') || lower.includes('pix') || lower.includes('tienda') || lower.includes('comprar')) {
      return `¡Hola! Sobre tu consulta de economía y compras: los paquetes de Starcoins AM y el estatus VIP se adquieren en la Tienda Premium con aprobación rápida de la Staff. ¿Necesitas verificar algún pago o detalle de la tienda?`;
    }
    if (lower.includes('bug') || lower.includes('error') || lower.includes('problema') || lower.includes('falla')) {
      return `Hola. Gracias por informarnos sobre este inconveniente ("${lastUserText}"). Ya he registrado el reporte para que nuestro equipo técnico revise los servidores y la estabilidad.`;
    }
    if (lower.includes('sala') || lower.includes('amigos') || lower.includes('dj') || lower.includes('música')) {
      return `¡Hola! Entendido. Para explorar las salas, puedes unirte a la Lounge Party Oficial, conectar con tus amigos en tiempo real o usar la cabina de DJ. ¿En qué sala te encuentras ahora mismo?`;
    }
    return `Hola. He leído detenidamente tu mensaje ("${lastUserText}") y todo el historial de nuestra conversación. Como Community Manager ES, estoy aquí para ayudarte directamente con esto. ¿Podrías darme un poco más de detalle para resolverlo de inmediato?`;
  }

  if (region === 'EN') {
    if (lower.includes('login') || lower.includes('password') || lower.includes('sign in') || lower.includes('account') || lower.includes('access')) {
      return `Hello! Regarding your login question: you can log into Nocturne Vale Club using your username on the start screen or sign in with Google. If you forgot your password, please use the account recovery option. Let me know if you need any further assistance!`;
    }
    if (lower.includes('vip') || lower.includes('coins') || lower.includes('starcoins') || lower.includes('pay') || lower.includes('store') || lower.includes('buy')) {
      return `Hello! Regarding store items and VIP status: Starcoins AM and VIP packages are available in the Premium Store with fast Staff verification. Is there anything specific about your order you'd like to check?`;
    }
    if (lower.includes('bug') || lower.includes('error') || lower.includes('issue') || lower.includes('problem')) {
      return `Hello! Thank you for reporting this issue ("${lastUserText}"). I've forwarded this detail to our technical team so we can optimize performance and stability.`;
    }
    if (lower.includes('room') || lower.includes('friend') || lower.includes('music') || lower.includes('dj')) {
      return `Hello! To enjoy rooms and hang out with friends, you can join the Official Lounge Party, visit community rooms, or test the DJ Booth. Which room are you currently exploring?`;
    }
    return `Hello! I've reviewed your message ("${lastUserText}") and our conversation history. As your Community Manager, I'm ready to help you with this right away. Could you share a bit more detail so I can assist you better?`;
  }

  // Português (BR)
  if (lower.includes('login') || lower.includes('senha') || lower.includes('entrar') || lower.includes('conta') || lower.includes('perdi')) {
    return `Olá! Analisei sua dúvida sobre o acesso. Para entrar no Nocturne Vale Club, basta digitar seu nome de usuário na tela inicial ou entrar com sua conta Google. Se esqueceu sua senha, utilize a opção de recuperação de conta na tela de login. Há algo mais em que posso ajudar?`;
  }
  if (lower.includes('vip') || lower.includes('moedas') || lower.includes('starcoins') || lower.includes('pix') || lower.includes('loja') || lower.includes('comprar')) {
    return `Olá! Entendi sua pergunta sobre a loja e economia. Os pacotes de Starcoins AM e o status VIP podem ser adquiridos na Loja Premium via PIX, com aprovação ágil pela nossa equipe. Você gostaria de verificar o status de algum pedido específico?`;
  }
  if (lower.includes('bug') || lower.includes('erro') || lower.includes('problema') || lower.includes('falha') || lower.includes('travou')) {
    return `Olá! Obrigado por relatar essa questão ("${lastUserText}"). Já registrei o ocorrido para que nossa equipe técnica analise os logs e otimize a estabilidade do clube.`;
  }
  if (lower.includes('sala') || lower.includes('amigos') || lower.includes('dj') || lower.includes('música') || lower.includes('festa')) {
    return `Olá! Perfeito. Para aproveitar ao máximo as salas, você pode entrar na Lounge Party Oficial, encontrar amigos em tempo real na nuvem ou curtir as músicas na cabina de DJ. Em qual sala você está agora?`;
  }
  if (lower.includes('staff') || lower.includes('admin') || lower.includes('moderador') || lower.includes('bot')) {
    return `Olá! Nossa equipe da Staff e os Community Managers estão sempre a postos para coordenar o clube, responder tickets e manter um ambiente acolhedor e seguro. Como posso te auxiliar melhor com isso?`;
  }

  return `Olá! Li com atenção sua mensagem ("${lastUserText}") e todo o histórico da nossa conversa. Como seu Community Manager, estou aqui para resolver qualquer dúvida sobre o Nocturne Vale Club de forma direta e natural. Poderia me dar um pouco mais de detalhes para que eu possa te ajudar ainda melhor?`;
}

export async function replyTicketWithHiredBot(params: {
  ticket: SupportTicket;
  bot?: UserAccount | null;
  actor?: UserAccount | null;
  customInstruction?: string;
}): Promise<
  | { ok: true; replyText: string; ticket?: SupportTicket; tickets?: SupportTicket[] }
  | { ok: false; error: string }
> {
  const { ticket, actor, customInstruction } = params;
  const region = detectTicketLanguageRegion(ticket);
  const bot = params.bot ?? {
    id: `acc_hired_bot_default_${region.toLowerCase()}`,
    username: `community_manager_${region.toLowerCase()}`,
    displayName:
      region === 'ES'
        ? 'Community Manager ES'
        : region === 'EN'
          ? 'Community Manager EN'
          : 'Community Manager BR',
    staffRoleTier: `cm_${region.toLowerCase()}` as any,
    staffRoleTitle: 'Community Manager Oficial',
    serverRegion: region,
    isBot: true,
    botActive: true,
  } as UserAccount;

  let rawReplyText = '';
  const aiRes = await executeGeminiBotTask({
    bot,
    taskType: 'ticket_reply',
    actor,
    context: {
      ticket,
      customInstruction,
    },
  });

  if (aiRes.ok && aiRes.result.replyText) {
    rawReplyText = aiRes.result.replyText;
  } else {
    rawReplyText = getSmartFallbackTicketReply(ticket, region);
  }

  const finalText = formatBotTicketSignOff(bot.displayName, rawReplyText);
  const botProgress = loadPlayerProgress(bot.id, bot.avatarGender);
  const botCoreRole = resolveCoreStaffRole(bot);
  const senderRole = botCoreRole === 'admin' ? 'admin' : 'cm';
  const avatarUrl =
    bot.profilePic || botProgress.profilePic || botProgress.customAvatarUrl;

  const newMsg: SupportChatMessage = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    senderRole,
    sender: 'staff',
    senderName: bot.displayName,
    senderAccountId: bot.id,
    senderUsername: bot.username,
    senderStaffTier: bot.staffRoleTier,
    senderAvatarUrl: avatarUrl,
    text: finalText,
    createdAt: Date.now(),
  };

  const updatedTicket: SupportTicket = {
    ...ticket,
    status: 'answered',
    assignedCmUsername: bot.displayName,
    messages: [...ticket.messages, newMsg],
    updatedAt: Date.now(),
  };

  try {
    await updateTicketInFirestore(updatedTicket);
  } catch {
    // Fallback silencioso para localStorage
  }

  try {
    const rawLocal = window.localStorage.getItem('starlight_guest_tickets_data_v1');
    const parsed = rawLocal ? JSON.parse(rawLocal) : [];
    const list: SupportTicket[] = Array.isArray(parsed) ? parsed : [];
    const idx = list.findIndex((t) => t.id === ticket.id);
    if (idx >= 0) {
      list[idx] = updatedTicket;
    } else {
      list.unshift(updatedTicket);
    }
    window.localStorage.setItem('starlight_guest_tickets_data_v1', JSON.stringify(list));
    notifyRemoteSupportTickets(list);
  } catch {
    // Silencioso
  }

  return {
    ok: true,
    replyText: finalText,
    ticket: updatedTicket,
  };
}

function isEligibleLoginTicketBot(account: UserAccount): boolean {
  return Boolean(
    account.isBot &&
      account.id.startsWith('acc_hired_bot_') &&
      account.botActive !== false &&
      (account.staffRoleTier?.startsWith('cm_') || account.botAutoReplyTickets === true),
  );
}

function scoreTextByLanguage(text: string): { pt: number; es: number; en: number } {
  const raw = text.trim();
  if (!raw) return { pt: 0, es: 0, en: 0 };
  const lower = raw.toLowerCase();

  let pt = 0;
  let es = 0;
  let en = 0;

  // Sinais gráficos exclusivos entre PT, ES e EN
  const ptChars = lower.match(/[ãõçêâô]/g);
  if (ptChars) pt += ptChars.length * 5;

  const esChars = lower.match(/[ñ¿¡]/g);
  if (esChars) es += esChars.length * 6;

  // Palavras fortemente indicativas de Português
  const ptStrong = lower.match(
    /(?:^|[^\p{L}])(não|nao|você|voce|vocês|voces|olá|ola|oi|eae|opa|tudo bem|bom dia|boa tarde|boa noite|obrigado|obrigada|obg|valeu|preciso|faço|faco|quero|queria|meu|minha|meus|minhas|eu|estou|está|estão|estao|consigo|conseguir|ajuda|ajudar|dúvida|duvida|dúvidas|duvidas|então|entao|são|sao|muito|muita|muitos|muitas|isso|isto|esse|essa|gostaria|alguém|alguem|ninguém|ninguem|também|tambem|tbm|já|ainda|onde|quando|quanto|qual|quais|porque|por que|pq|senha|roupa|roupas|moedas|dinheiro|perdi|esqueci|comprei|paguei|pfv|pra|pro|pelo|pela|dos|das|nos|nas|com|sem|posso|pode|poderia|fazer|saber|criar|recuperar|mudar|trocar|comprar|pagar|loja|perfil|sala|salas|jogo|português|portugues|brasil)(?=[^\p{L}]|$)/gu,
  );
  if (ptStrong) pt += ptStrong.length * 3;

  // Palavras fortemente indicativas de Espanhol
  const esStrong = lower.match(
    /(?:^|[^\p{L}])(hola|buenas|buenos días|buenos dias|buenas tardes|buenas noches|gracias|necesito|cómo|quiero|quisiera|mi|mis|no puedo|tengo|estoy|está|están|puedo|puede|puedes|ayuda|ayudar|duda|dudas|pregunta|preguntas|qué|cuál|quién|cuándo|dónde|cuánto|entonces|muy|mucho|muchas|esto|eso|ese|esa|son|hacer|podría|podria|también|tambien|alguien|nadie|todavía|todavia|contraseña|contrasena|ropa|monedas|dinero|pero|sí|yo|tú|usted|ustedes|nosotros|español|espanol|perdí|perdi|olvidé|olvide|compré|compre|pagué|pague|porfa|cambiar|recuperar|tienda|perfil|habitación|juego|con|sin|del|los|las)(?=[^\p{L}]|$)/gu,
  );
  if (esStrong) es += esStrong.length * 3;

  // Palavras fortemente indicativas de Inglês
  const enStrong = lower.match(
    /(?:^|[^\p{L}])(hello|hi|hey|good morning|good afternoon|good evening|good night|thanks|thank you|please|pls|thx|need|want|help|how|what|why|when|where|who|which|can|could|would|should|will|won't|can't|cannot|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|my|your|our|their|his|her|account|password|username|login|sign in|game|clothes|outfit|coins|money|friends|room|rooms|profile|shop|store|the|and|with|without|from|for|about|into|this|that|these|those|is|are|was|were|be|been|have|has|had|do|does|did|not|yes|very|much|many|more|some|any|someone|anyone|everyone|nobody|issue|error|problem|bug|question|answer|explain|tell|write|make|know|understand|lost|forgot|bought|buy|pay|paid|change|recover|reset|english|i'm|you're)(?=[^\p{L}]|$)/gu,
  );
  if (enStrong) en += enStrong.length * 3;

  // Palavras compartilhadas entre PT e ES que desempata contra EN
  const romanceShared = lower.match(
    /(?:^|[^\p{L}])(por favor|conta|cuenta|entrar|amigos|como|para|sobre)(?=[^\p{L}]|$)/gu,
  );
  if (romanceShared && pt === 0 && es === 0 && en === 0) {
    pt += 1;
    es += 1;
  }

  return { pt, es, en };
}

function pickWinningLanguageRegion(s: {
  pt: number;
  es: number;
  en: number;
}): ServerRegion | null {
  const max = Math.max(s.pt, s.es, s.en);
  if (max <= 0) return null;
  const winners: ServerRegion[] = [];
  if (s.pt === max) winners.push('BR');
  if (s.es === max) winners.push('ES');
  if (s.en === max) winners.push('EN');
  return winners.length === 1 ? winners[0] : null;
}

/** Detecta o idioma diretamente de um texto avulso: PT -> BR, ES -> ES, EN -> EN. */
export function detectTextLanguageRegion(text: string): ServerRegion | null {
  return pickWinningLanguageRegion(scoreTextByLanguage(text));
}

/**
 * Detecta automaticamente o idioma escrito pelo jogador no Ticket:
 * Português -> BR (cm_br) | Espanhol -> ES (cm_es) | Inglês -> EN (cm_en).
 */
export function detectTicketLanguageRegion(ticket: SupportTicket): ServerRegion {
  const playerMsgs = ticket.messages
    .filter((m) => m.senderRole === 'player' || m.sender === 'user')
    .map((m) => m.text)
    .filter(Boolean);

  const latestText = playerMsgs[playerMsgs.length - 1] || ticket.subject || '';
  const latestWinner = detectTextLanguageRegion(latestText);
  if (latestWinner) return latestWinner;

  const combinedText = [ticket.subject, ...playerMsgs].filter(Boolean).join(' ');
  const combinedWinner = detectTextLanguageRegion(combinedText);
  if (combinedWinner) return combinedWinner;

  return ticket.serverRegion ?? 'BR';
}

/** Seleciona o bot Community Manager correspondente ao idioma/região do Ticket. */
export function findBestBotForTicket(
  ticket: SupportTicket,
  eligible: UserAccount[],
): UserAccount | null {
  if (eligible.length === 0) return null;
  const targetServer = detectTicketLanguageRegion(ticket);
  return (
    eligible.find((b) => b.staffRoleTier === `cm_${targetServer.toLowerCase()}`) ??
    eligible.find(
      (b) => b.serverRegion === targetServer && b.staffRoleTier?.startsWith('cm_'),
    ) ??
    eligible.find((b) => b.serverRegion === targetServer) ??
    eligible.find((b) => b.staffRoleTier?.startsWith('cm_')) ??
    eligible.find((b) => b.staffRoleTier === 'support') ??
    eligible[0]
  );
}

/**
 * Somente executa se o Administrador tiver contratado um Bot ativo com cargo de
 * Community Manager (exclusivo para tickets na aba de login) ou com auto-resposta habilitada.
 * Roteia automaticamente pelo idioma escrito no ticket:
 * Português -> Community Manager BR | Espanhol -> Community Manager ES | Inglês -> Community Manager EN.
 */
export async function triggerAutoTicketReplyIfAdminBotEnabled(
  ticket: SupportTicket,
): Promise<{
  replied: boolean;
  botName?: string;
  ticket?: SupportTicket;
  tickets?: SupportTicket[];
}> {
  const lastMsg = ticket.messages[ticket.messages.length - 1];
  if (lastMsg && lastMsg.senderRole !== 'player' && lastMsg.sender !== 'user') {
    return { replied: false };
  }

  const targetServer = detectTicketLanguageRegion(ticket);
  const targetCmTier = `cm_${targetServer.toLowerCase()}`;

  const localEligible = loadAccounts().filter(isEligibleLoginTicketBot);
  let mergedById = new Map<string, UserAccount>();
  for (const bot of localEligible) {
    mergedById.set(bot.id, bot);
  }

  // Se o Community Manager exato daquele idioma/região ainda não estiver no cache local,
  // consulta o snapshot do servidor para garantir que bots de BR, ES e EN sejam localizados.
  const hasExactRegionalCmLocally = localEligible.some(
    (b) => b.staffRoleTier === targetCmTier,
  );
  if (!hasExactRegionalCmLocally) {
    try {
      const res = await fetch('/api/state/snapshot');
      if (res.ok) {
        const snapJson = (await res.json()) as {
          ok?: boolean;
          snapshot?: { accounts?: UserAccount[] };
        };
        if (Array.isArray(snapJson.snapshot?.accounts)) {
          for (const acc of snapJson.snapshot.accounts) {
            if (isEligibleLoginTicketBot(acc) && !mergedById.has(acc.id)) {
              mergedById.set(acc.id, acc);
            }
          }
        }
      }
    } catch {
      // Silencioso em modo offline
    }
  }

  const eligible = Array.from(mergedById.values());
  const chosen = findBestBotForTicket(ticket, eligible);
  if (!chosen) return { replied: false };

  const res = await replyTicketWithHiredBot({ ticket, bot: chosen });
  if (!res.ok) {
    return { replied: false };
  }

  return {
    replied: true,
    botName: chosen.displayName,
    ticket: res.ticket,
    tickets: res.tickets,
  };
}
