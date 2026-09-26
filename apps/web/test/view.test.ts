import { afterEach, expect, it, vi } from 'vitest';
import { render, type ViewState } from '../src/activity/view.ts';

afterEach(() => vi.unstubAllGlobals());
it('mostra diagnóstico e nova tentativa mesmo antes do primeiro quadro', () => {
  const elements = new Map<string, any>();
  const element=()=>({hidden:false,textContent:'',dataset:{},children:[] as any[],style:{setProperty(){}},append(...items:any[]){this.children.push(...items);},replaceChildren(...items:any[]){this.children=items;},setAttribute(name:string,value:string){(this as any)[name]=value;},querySelectorAll(){return this.children.map(c=>c.children[0]);}});
  vi.stubGlobal('document', { createElement: element, getElementById: (id: string) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  } });
  const state: ViewState = { me: { id: 'viewer', name: 'Ana', avatar: null }, roomId: 'g:c', status: 'open',
    rttMs: 18, viewers: [], broadcasters: [{ slot: 0, user: { id: 'tx', name: 'Tx', avatar: null }, config: null, since: 0 }],
    selectedSlot: 0, sharing: false, shareHint: null, videoReady: false, videoStats: 'erro no decoder: Unsupported configuration',
    videoError: 'Unsupported configuration' };
  render(state);
  expect(elements.get('video-stats').hidden).toBe(false);
  expect(elements.get('video-stats').textContent).toContain('Unsupported configuration');
  expect(elements.get('stage-live-sub').textContent).toContain('reproduzir');
  expect(elements.get('video-retry').hidden).toBe(false);
  expect(elements.get('share').hidden).toBe(false);
  state.broadcasters.push({slot:1,user:{id:'viewer',name:'Ana',avatar:null},config:null,since:1});
  render(state);
  expect(elements.get('video-stats').hidden).toBe(false);
  expect(elements.get('share').textContent).toBe('Reabrir página de transmissão');
  const own=elements.get('streams').children[1].children[0];expect(own.disabled).toBe(true);
  state.me={id:'other',name:'Outra',avatar:null};
  state.broadcasters.push({slot:2,user:{id:'c',name:'C',avatar:null},config:null,since:1},{slot:3,user:{id:'d',name:'D',avatar:null},config:null,since:1});
  render(state);expect(elements.get('share').disabled).toBe(true);expect(elements.get('share').textContent).toBe('Sala com 4 transmissões');
  state.broadcasters = [];
  render(state);
  expect(elements.get('video-stats').hidden).toBe(true);
  expect(elements.get('video-retry').hidden).toBe(true);
});
