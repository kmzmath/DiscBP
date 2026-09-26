import { decodeHeader, encodePacket, Kind, type VideoConfig, type AudioConfig } from '@telao/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Rooms } from '../src/rooms.ts';
import { fakePeer } from './helpers/peers.ts';
const video: VideoConfig = { codec: 'avc1.4d001f', width: 1280, height: 720, fps: 30, bitrate: 2000000 };
const audio: AudioConfig = {codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:96000};
const packet=(seq:number,kind:Kind=Kind.Video,key=true)=>encodePacket({kind,key,slot:3,epoch:1,seq,ptsUs:0,captureMs:0},new Uint8Array([seq]));
beforeEach(()=>vi.useFakeTimers()); afterEach(()=>vi.useRealTimers());
function setup() {
 const rooms=new Rooms(); const tx=Array.from({length:4},(_,i)=>fakePeer('tx'+i,'Tx '+i,'broadcaster'));
 const a=fakePeer('a','Ana'), b=fakePeer('b','Bia');
 for(const peer of [...tx,a,b])rooms.join('r',peer);
 tx.forEach(peer=>rooms.onControl(peer,{t:'config',epoch:1,video,audio}));
 return {rooms,tx,a,b};
}
it('aceita quatro transmissores, recusa o quinto e permite substituir o próprio na sala cheia',()=>{
 const {rooms,tx}=setup();
 expect(rooms.snapshot('r')?.broadcasters.map(b=>b.slot)).toEqual([0,1,2,3]);
 const fifth=fakePeer('fifth','Quinto','broadcaster'); rooms.join('r',fifth);
 expect(fifth.closed[0]?.code).toBe(4009);
 const back=fakePeer('tx2','Tx 2','broadcaster'); rooms.join('r',back); rooms.leave(tx[2]!);
 expect(back.closed).toEqual([]); expect(tx[2]!.closed[0]?.code).toBe(4010);
 expect(rooms.activeBroadcasts()).toHaveLength(4);
 rooms.onControl(tx[0]!,{t:'stop'}); rooms.join('r',fifth);
 expect(rooms.snapshot('r')?.broadcasters.find(b=>b.user.id==='fifth')?.slot).toBe(0);
});
it('isola áudio/vídeo, troca atômica de watch e ignora unwatch antigo',()=>{
 const {rooms,tx,a,b}=setup();
 rooms.onControl(a,{t:'watch',slot:0}); rooms.onControl(b,{t:'watch',slot:2});
 tx.forEach((p,i)=>{rooms.onMedia(p,packet(i)); rooms.onMedia(p,packet(i+10,Kind.Audio));});
 expect(a.seqs()).toEqual([0,10]); expect(b.seqs()).toEqual([2,12]);
 expect(b.binary.map(p=>decodeHeader(p).slot)).toEqual([2,2]);
 rooms.onControl(a,{t:'watch',slot:2}); rooms.onControl(a,{t:'unwatch',slot:0});
 rooms.onMedia(tx[0]!,packet(20)); rooms.onMedia(tx[2]!,packet(21,Kind.Audio));
 rooms.onMedia(tx[2]!,packet(22,Kind.Video,false)); rooms.onMedia(tx[2]!,packet(23)); rooms.onMedia(tx[2]!,packet(24,Kind.Audio));
 expect(a.seqs()).toEqual([0,10,23,24]);
});
it('config, fallback, need-key e stats afetam somente a transmissão assistida',()=>{
 const {rooms,tx,a,b}=setup(); rooms.onControl(a,{t:'watch',slot:1}); rooms.onControl(b,{t:'watch',slot:2});
 rooms.onMedia(tx[2]!,packet(1));
 rooms.onControl(tx[1]!,{t:'config',epoch:2,video}); rooms.onMedia(tx[2]!,packet(2,Kind.Video,false));
 expect(b.seqs()).toEqual([1,2]);
 rooms.onControl(a,{t:'video-fallback',slot:2,epoch:1}); rooms.onControl(a,{t:'need-key',slot:2});
 rooms.onControl(a,{t:'video-fallback',slot:1,epoch:2});
 rooms.onControl(a,{t:'stats',fps:30,latencyMs:20,dropped:0});
 expect(tx[1]!.of('video-fallback')).toEqual([{t:'video-fallback',slot:1,epoch:2}]);
 expect(tx[1]!.of('stats')).toHaveLength(1); expect(tx[2]!.of('stats')).toHaveLength(0);
 vi.advanceTimersByTime(1000); expect(tx[2]!.of('key-request')).toHaveLength(1);
});
it('parar, expulsar e expirar reconexão preservam outras transmissões e espectadores',()=>{
 const {rooms,tx,a,b}=setup(); rooms.onControl(a,{t:'watch',slot:1}); rooms.onControl(b,{t:'watch',slot:2});
 rooms.onMedia(tx[2]!,packet(1)); rooms.leave(tx[1]!);
 vi.advanceTimersByTime(10000); rooms.onMedia(tx[2]!,packet(2,Kind.Video,false));
 expect(b.seqs()).toEqual([1,2]); expect(a.of('ended')).toEqual([{t:'ended',slot:1,reason:'disconnected'}]);
 rooms.kickBroadcaster('r','tx3','left-voice','Saiu da call');
 expect(rooms.activeBroadcasts().map(b=>b.userId)).toEqual(['tx0','tx2']);
 rooms.onControl(tx[0]!,{t:'stop'}); rooms.onMedia(tx[2]!,packet(3,Kind.Video,false)); expect(b.seqs()).toEqual([1,2,3]);
});
it('reconexão preserva o slot reservado sem resetar os outros espectadores',()=>{
 const {rooms,tx,a,b}=setup(); rooms.onControl(a,{t:'watch',slot:1}); rooms.onControl(b,{t:'watch',slot:2});
 rooms.onMedia(tx[2]!,packet(1)); rooms.leave(tx[1]!); vi.advanceTimersByTime(5000);
 const back=fakePeer('tx1','Tx 1','broadcaster'); rooms.join('r',back); vi.advanceTimersByTime(10000);
 expect(a.of('ended')).toEqual([]); expect(rooms.snapshot('r')?.broadcasters.find(b=>b.user.id==='tx1')?.slot).toBe(1);
 rooms.onMedia(tx[2]!,packet(2,Kind.Video,false)); expect(b.seqs()).toEqual([1,2]);
});
it('congestionamento em um slot não interrompe outro',()=>{
 const {rooms,tx,a,b}=setup(); rooms.onControl(a,{t:'watch',slot:1}); rooms.onControl(b,{t:'watch',slot:2});
 rooms.onMedia(tx[1]!,packet(1)); rooms.onMedia(tx[2]!,packet(1)); a.setBuffered(3000000);
 rooms.onMedia(tx[1]!,packet(2)); rooms.onMedia(tx[2]!,packet(2,Kind.Video,false));
 expect(a.of('slow')).toEqual([{t:'slow',slot:1}]); expect(b.seqs()).toEqual([1,2]);
});

it('cada espectador escolhe vários slots, remover um preserva os demais', () => {
  const { rooms, tx, a, b } = setup();
  for (const slot of [0, 2]) rooms.onControl(a, { t: 'watch', slot, additive: true });
  rooms.onControl(b, { t: 'watch', slot: 1, additive: true });
  tx.forEach((peer, i) => { rooms.onMedia(peer, packet(i)); rooms.onMedia(peer, packet(i + 10, Kind.Audio)); });
  expect(a.seqs()).toEqual([0, 10, 2, 12]);
  expect(b.seqs()).toEqual([1, 11]);
  rooms.onControl(a, { t: 'unwatch', slot: 0 });
  rooms.onMedia(tx[0]!, packet(20)); rooms.onMedia(tx[2]!, packet(21, Kind.Video, false));
  expect(a.seqs()).toEqual([0, 10, 2, 12, 21]);
});
it('stats, fallback e término são isolados quando o mesmo espectador assiste vários slots', () => {
  const { rooms, tx, a } = setup();
  for (const slot of [0, 2]) rooms.onControl(a, { t: 'watch', slot, additive: true });
  rooms.onControl(a, { t: 'stats', slot: 2, fps: 29, latencyMs: 10, dropped: 0 });
  rooms.onControl(a, { t: 'stats', slot: 1, fps: 20, latencyMs: 10, dropped: 0 });
  rooms.onControl(a, { t: 'stats', fps: 20, latencyMs: 10, dropped: 0 });
  expect(tx[2]!.of('stats')).toHaveLength(1); expect(tx[0]!.of('stats')).toHaveLength(0); expect(tx[1]!.of('stats')).toHaveLength(0);
  rooms.onControl(a, { t: 'video-fallback', slot: 2, epoch: 1 });
  expect(tx[2]!.of('video-fallback')).toHaveLength(1); expect(tx[0]!.of('video-fallback')).toHaveLength(0);
  rooms.onMedia(tx[2]!, packet(1)); rooms.onControl(tx[0]!, { t: 'stop' });
  rooms.onMedia(tx[2]!, packet(2, Kind.Video, false)); expect(a.seqs()).toEqual([1, 2]);
});
it('config e reconexão de um slot não reiniciam outro slot do mesmo espectador', () => {
  const { rooms, tx, a } = setup();
  for (const slot of [0, 2]) rooms.onControl(a, { t: 'watch', slot, additive: true });
  rooms.onMedia(tx[2]!, packet(1)); rooms.onControl(tx[0]!, { t: 'config', epoch: 2, video });
  rooms.onMedia(tx[2]!, packet(2, Kind.Video, false));
  rooms.leave(tx[0]!); rooms.join('r', fakePeer('tx0', 'Tx 0', 'broadcaster'));
  rooms.onMedia(tx[2]!, packet(3, Kind.Video, false)); expect(a.seqs()).toEqual([1, 2, 3]);
});
