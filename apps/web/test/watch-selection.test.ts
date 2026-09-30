import { expect, it, vi } from 'vitest';
import { encodePacket, Kind, type BroadcasterInfo } from '@telao/protocol';
import { WatchSelection } from '../src/activity/watch-selection.ts';
const live = (slot: number, id = String(slot), since = 1): BroadcasterInfo => ({slot,user:{id,name:id,avatar:null},since,config:{epoch:1,video:{codec:'vp8',width:1280,height:720,fps:30,bitrate:2000000}}});
function setup() {
  const send=vi.fn(),added=vi.fn(),removed=vi.fn(),changed=vi.fn(),configure=vi.fn(),packet=vi.fn();
  return {send,added,removed,changed,configure,packet,watch:new WatchSelection('me',{send,added,removed,changed,configure,packet})};
}
it('seleciona primeira live de outra pessoa e adiciona outras sem reiniciar a anterior', () => {
  const t=setup(); t.watch.room([live(0,'me'),live(1),live(2)]); t.watch.toggle(2);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1,2]); expect(t.removed).not.toHaveBeenCalled();
  expect(t.send.mock.calls.map(([m])=>m)).toEqual([{t:'watch',slot:1,additive:true},{t:'watch',slot:2,additive:true}]);
  t.watch.toggle(0); expect(t.watch.current).toHaveLength(2);
});
it('remover uma live fecha só ela e seleção vazia explícita é respeitada', () => {
  const t=setup(); t.watch.room([live(0),live(1)]); t.watch.toggle(1); t.watch.toggle(0);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1]); expect(t.removed).toHaveBeenCalledWith(0);
  t.watch.toggle(1); t.watch.room([live(0),live(1),live(2)]);
  expect(t.watch.current).toEqual([]); expect(t.send).toHaveBeenCalledWith({t:'unwatch',slot:1});
});
it('direciona config e mídia ao player certo e descarta slots não selecionados', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.configure.mockClear();
  t.watch.config({t:'config',slot:2,...live(2).config!}); expect(t.configure).not.toHaveBeenCalled();
  for(const slot of [0,1,2]) t.watch.media(encodePacket({slot,kind:Kind.Audio,key:true,epoch:1,seq:0,ptsUs:0,captureMs:0},new Uint8Array([1])).buffer as ArrayBuffer);
  expect(t.packet.mock.calls.map(([slot])=>slot)).toEqual([0,1]);
  t.watch.toggle(1); t.watch.media(encodePacket({slot:1,kind:Kind.Video,key:true,epoch:1,seq:0,ptsUs:0,captureMs:0},new Uint8Array([1])).buffer as ArrayBuffer);
  expect(t.packet).toHaveBeenCalledTimes(2);
});
it('reconexão reinscreve escolhas e foco mesmo quando mudam de slot', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b')]); t.watch.toggle(1); t.watch.focus(1);
  expect(t.watch.focused).toBe(1);
  t.watch.reconnect(); expect(t.removed).toHaveBeenCalledWith(0); expect(t.removed).toHaveBeenCalledWith(1);
  expect(t.changed).toHaveBeenLastCalledWith([], null);
  t.send.mockClear(); t.watch.room([live(2,'a'),live(0,'b')]);
  expect(t.watch.current.map(b=>b.user.id)).toEqual(['a','b']);
  expect(t.send.mock.calls.map(([m])=>m)).toEqual([{t:'watch',slot:2,additive:true},{t:'watch',slot:0,additive:true}]);
  expect(t.watch.focused).toBe(0); expect(t.changed).toHaveBeenLastCalledWith(t.watch.current, 0);
});
it('escolhas manuais sobrevivem a retratos sem elas durante a reconexão', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b')]); t.watch.toggle(1);
  t.watch.reconnect(); t.watch.room([]); expect(t.watch.current).toEqual([]);
  t.watch.room([live(0,'b')]); expect(t.watch.current.map(b=>b.user.id)).toEqual(['b']);
  t.watch.room([live(0,'b'),live(1,'a')]); expect(t.watch.current.map(b=>b.user.id)).toEqual(['a','b']);
});
it('encerramento não desmarca outras lives nem seleciona ocupante novo de um slot', () => {
  const t=setup();t.watch.room([live(0),live(1)]);t.watch.toggle(1);t.watch.ended(0);
  t.watch.room([live(0,'nova',2),live(1)]);expect(t.watch.current.map(b=>b.slot)).toEqual([1]);
});
it('quando a última aberta termina, abre a primeira disponível; fechar tudo é respeitado', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.watch.toggle(0);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1]);
  t.send.mockClear(); t.watch.ended(1);
  expect(t.watch.current.map(b=>b.slot)).toEqual([0]); expect(t.send).toHaveBeenCalledWith({t:'watch',slot:0,additive:true});
  t.watch.toggle(0); t.watch.room([live(0),live(2)]); expect(t.watch.current).toEqual([]);
});
it('reconexão de um transmissor reinicia somente seu player e aplica config idêntica', () => {
  const t=setup();t.watch.room([live(0),live(1)]);t.watch.toggle(1);t.removed.mockClear();t.configure.mockClear();
  t.watch.room([live(0),live(1,'1',2)]);expect(t.removed.mock.calls).toEqual([[1]]);
  expect(t.configure).toHaveBeenCalledOnce();expect(t.configure).toHaveBeenCalledWith(1,live(1).config);
});
it('foco alterna e troca sem renovar inscrição nem decoder, e só existe com duas ou mais abertas', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]);
  t.watch.focus(0); expect(t.watch.focused).toBeNull();
  t.watch.toggle(1); expect(t.watch.focused).toBe(0);
  t.send.mockClear(); t.added.mockClear(); t.removed.mockClear();
  t.watch.focus(1); expect(t.changed).toHaveBeenLastCalledWith([live(0),live(1)], 1);
  t.watch.focus(1); expect(t.watch.focused).toBeNull();
  t.watch.focus(2); expect(t.watch.focused).toBeNull();
  expect(t.send).not.toHaveBeenCalled(); expect(t.added).not.toHaveBeenCalled(); expect(t.removed).not.toHaveBeenCalled();
});
it('foco sai com o × e com o fim da transmissão focada, e não volta sozinho', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.watch.toggle(2);
  t.watch.focus(1); t.watch.toggle(1); expect(t.watch.focused).toBeNull();
  t.watch.toggle(1); expect(t.watch.focused).toBeNull();
  t.watch.focus(2); expect(t.watch.focused).toBe(2);
  t.watch.ended(2); expect(t.watch.focused).toBeNull(); expect(t.watch.current.map(b=>b.slot)).toEqual([0,1]);
});
it('abertura automática não herda o foco de quem saiu da seleção', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b'),live(2,'c')]); t.watch.toggle(1); t.watch.focus(0);
  t.watch.reconnect(); t.watch.room([live(0,'b'),live(1,'c')]);
  t.watch.ended(0); expect(t.watch.current.map(b=>b.user.id)).toEqual(['c']);
  t.watch.room([live(1,'c'),live(2,'a')]); t.watch.toggle(2);
  expect(t.watch.current.map(b=>b.user.id)).toEqual(['c','a']); expect(t.watch.focused).toBeNull();
});
it('config duplicada não reativa áudio; novo slot é inscrito antes de configurar', () => {
  const t=setup();t.watch.room([live(0)]);t.configure.mockClear();
  t.watch.config({t:'config',slot:0,...live(0).config!});t.watch.room([live(0),live(1)]);
  expect(t.configure).not.toHaveBeenCalled();t.watch.toggle(1);
  expect(t.send.mock.invocationCallOrder.at(-1)).toBeLessThan(t.configure.mock.invocationCallOrder.at(-1)!);
});
it('duas pessoas podem selecionar conjuntos e ordens diferentes', () => {
  const a=setup(),b=setup();for(const t of [a,b])t.watch.room([live(0),live(1),live(2)]);
  a.watch.toggle(1);b.watch.toggle(2);b.watch.toggle(0);
  expect(a.watch.current.map(s=>s.slot)).toEqual([0,1]);expect(b.watch.current.map(s=>s.slot)).toEqual([2]);
});
