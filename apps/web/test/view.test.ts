import { afterEach, expect, it, vi } from 'vitest';
import type { BroadcasterInfo } from '@telao/protocol';
import { render, stageMessage, type ViewState } from '../src/activity/view.ts';

afterEach(() => vi.unstubAllGlobals());

const tx = (slot: number, id: string): BroadcasterInfo => ({ slot, user: { id, name: id.toUpperCase(), avatar: null }, config: null, since: 0 });
const state = (over: Partial<ViewState> = {}): ViewState => ({ me: { id: 'eu', name: 'Eu', avatar: null }, roomId: 'g:c',
  status: 'open', rttMs: 18, viewers: [], broadcasters: [], openSlots: [], sharing: false, shareHint: null, ...over });

it('mensagem do palco segue a prioridade da spec', () => {
  expect(stageMessage(state({ status: 'reconnecting', broadcasters: [tx(1, 'ana')] }))?.title).toBe('Reconectando…');
  expect(stageMessage(state({ status: 'connecting' }))?.title).toBe('Conectando…');
  expect(stageMessage(state())).toEqual({ title: 'Ninguém está transmitindo', sub: 'Quando alguém compartilhar a tela, ela aparece aqui.' });
  expect(stageMessage(state({ status: 'login' }))?.title).toBe('Ninguém está transmitindo');
  expect(stageMessage(state({ broadcasters: [tx(0, 'eu')] }))?.title).toBe('Você está transmitindo pela aba do navegador.');
  expect(stageMessage(state({ broadcasters: [tx(0, 'eu'), tx(1, 'ana')] }))?.title).toBe('Escolha uma transmissão na lista');
  expect(stageMessage(state({ broadcasters: [tx(1, 'ana')], openSlots: [1] }))).toBeNull();
});

it('lista marca várias abertas com rótulo fixo, e o palco alterna entre quadros e mensagem', () => {
  const elements = new Map<string, any>();
  const element = () => ({ hidden: false, disabled: false, textContent: '', dataset: {} as Record<string, string>,
    children: [] as any[], attributes: {} as Record<string, string>, style: { setProperty() {} },
    append(...items: any[]) { this.children.push(...items); },
    replaceChildren(...items: any[]) { this.children = items; },
    setAttribute(name: string, value: string) { this.attributes[name] = value; },
    querySelectorAll() { return this.children.map((child: any) => child.children[0]); } });
  vi.stubGlobal('document', { createElement: element, getElementById: (id: string) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  } });
  const s = state({ broadcasters: [tx(0, 'eu'), tx(1, 'ana'), tx(2, 'bia')], openSlots: [2, 1] });
  render(s);
  const buttons = elements.get('streams').children.map((li: any) => li.children[0]);
  expect(buttons.map((b: any) => b.attributes['aria-pressed'])).toEqual(['false', 'true', 'true']);
  expect(buttons.map((b: any) => b.attributes['aria-label'])).toEqual(['Sua transmissão', 'Assistir ANA', 'Assistir BIA']);
  expect(buttons[0].disabled).toBe(true);
  expect(elements.get('tiles').hidden).toBe(false);
  expect(elements.get('stage-message').hidden).toBe(true);
  expect(elements.get('share').textContent).toBe('Reabrir página de transmissão');
  render({ ...s, openSlots: [] });
  expect(buttons.map((b: any) => b.attributes['aria-pressed'])).toEqual(['false', 'false', 'false']);
  expect(elements.get('tiles').hidden).toBe(true);
  expect(elements.get('stage-message-title').textContent).toBe('Escolha uma transmissão na lista');
  render({ ...s, me: { id: 'outra', name: 'Outra', avatar: null }, broadcasters: [...s.broadcasters, tx(3, 'caio')] });
  expect(elements.get('share').disabled).toBe(true);
  expect(elements.get('share').textContent).toBe('Sala com 4 transmissões');
});
