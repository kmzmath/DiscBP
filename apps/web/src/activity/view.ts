// Renderização da Activity. Nomes vêm do Discord (texto livre): tudo entra via textContent, nunca como HTML.
// Os quadros do palco (#tiles) são do TileBoard/StreamTile; aqui só a lista, a mensagem do palco e a barra.
import { MAX_SLOTS, type BroadcasterInfo, type PublicUser } from '@telao/protocol';
import type { SocketStatus } from '../net/room-socket.ts';

export interface ViewState {
  me: PublicUser | null;
  roomId: string | null;
  status: SocketStatus | 'login' | 'error';
  detail?: string;
  rttMs: number | null;
  viewers: PublicUser[];
  broadcasters: BroadcasterInfo[];
  /** Slots com quadro aberto no palco, na ordem de abertura. */
  openSlots: number[];
  /** Pedindo o link de transmissão. */
  sharing: boolean;
  /** Retorno do botão "Compartilhar tela" (sucesso ou erro) ou falha ao abrir um quadro. */
  shareHint: string | null;
}

export interface StageMessage { title: string; sub: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function statusText(s: ViewState): string {
  switch (s.status) {
    case 'login':
      return s.detail ?? 'Entrando…';
    case 'connecting':
      return 'Conectando…';
    case 'open':
      return s.rttMs === null ? 'Conectado' : `Conectado · ${Math.round(s.rttMs)} ms`;
    case 'reconnecting':
      return 'Reconectando…';
    case 'stopped':
    case 'error':
      return s.detail ?? 'Desconectado';
  }
}

/** Cor estável por pessoa, derivada do id. */
function hue(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function personItem(user: PublicUser, isMe: boolean): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'person';
  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.style.setProperty('--hue', String(hue(user.id)));
  avatar.textContent = (user.name.trim()[0] ?? '?').toUpperCase();
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = user.name;
  li.append(avatar, name);
  if (isMe) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'você';
    li.append(tag);
  }
  return li;
}

/** Mensagem do palco quando não há quadro aberto, na ordem de prioridade da spec. */
export function stageMessage(s: ViewState): StageMessage | null {
  if (s.openSlots.length > 0) return null;
  if (s.status === 'connecting') return { title: 'Conectando…', sub: '' };
  if (s.status === 'reconnecting') return { title: 'Reconectando…', sub: '' };
  if (s.broadcasters.length === 0) return { title: 'Ninguém está transmitindo', sub: 'Quando alguém compartilhar a tela, ela aparece aqui.' };
  if (s.broadcasters.every((b) => b.user.id === s.me?.id)) return { title: 'Você está transmitindo pela aba do navegador.', sub: '' };
  return { title: 'Escolha uma transmissão na lista', sub: '' };
}

export function render(s: ViewState): void {
  const status = $('status');
  status.textContent = statusText(s);
  status.dataset.state = s.status;

  const problem = s.status === 'error' || (s.status === 'stopped' && s.detail);
  $('problem').hidden = !problem;
  $('problem-text').textContent = problem ? (s.detail ?? '') : '';

  const people = $('people');
  people.replaceChildren(...s.viewers.map((u) => personItem(u, u.id === s.me?.id)));
  $('count').textContent = s.viewers.length ? String(s.viewers.length) : '';
  $('people-empty').hidden = s.viewers.length > 0;

  renderStreams(s);
  const message = stageMessage(s);
  $('tiles').hidden = !!message;
  $('stage-message').hidden = !message;
  $('stage-message-title').textContent = message?.title ?? '';
  $('stage-message-sub').textContent = message?.sub ?? '';
  $('stage-message-sub').hidden = !message?.sub;

  const own = s.broadcasters.find((b) => b.user.id === s.me?.id);
  const share = $<HTMLButtonElement>('share');
  const full = !own && s.broadcasters.length >= MAX_SLOTS;
  share.hidden = s.status !== 'open';
  share.disabled = s.sharing || full;
  share.textContent = own ? 'Reabrir página de transmissão' : full ? 'Sala com 4 transmissões' : 'Compartilhar tela';
  $('share-hint').hidden = !s.shareHint;
  $('share-hint').textContent = s.shareHint ?? '';
}

const streamSignatures = new WeakMap<HTMLElement, string>();
function renderStreams(s: ViewState): void {
  const list = $('streams');
  $('streams-section').hidden = s.broadcasters.length === 0;
  $('stream-count').textContent = String(s.broadcasters.length);
  const signature = JSON.stringify([s.me?.id, s.broadcasters.map((b) => [b.slot, b.user.id, b.user.name])]);
  // Só recria a lista quando ela muda, para não perder o foco do teclado.
  if (streamSignatures.get(list) !== signature) {
    streamSignatures.set(list, signature);
    list.replaceChildren(...s.broadcasters.map((b) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stream-choice';
      button.dataset.slot = String(b.slot);
      const own = b.user.id === s.me?.id;
      button.disabled = own;
      // Rótulo fixo: aberto ou fechado vai só em aria-pressed.
      button.setAttribute('aria-label', own ? 'Sua transmissão' : 'Assistir ' + b.user.name);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = b.user.name;
      const tag = document.createElement('span');
      tag.className = 'stream-tag';
      tag.textContent = own ? 'VOCÊ' : 'AO VIVO';
      button.append(name, tag);
      item.append(button);
      return item;
    }));
  }
  for (const button of list.querySelectorAll<HTMLButtonElement>('button[data-slot]')) {
    button.setAttribute('aria-pressed', String(s.openSlots.includes(Number(button.dataset.slot))));
  }
}
