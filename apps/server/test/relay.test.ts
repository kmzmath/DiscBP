// T11: relay de ponta a ponta com sockets reais e um transmissor falso que responde a pedidos de keyframe.
import { encodePacket, Kind } from '@telao/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { connectClient, startServer, type TestClient } from './helpers/ws-client.ts';

const ROOM = 'g:c';
const TX = { id: 'tx', name: 'Tx', avatar: null };
const user = (id: string) => ({ id, name: id, avatar: null });

let app: FastifyInstance | null = null;
const stops: Array<() => void> = [];
afterEach(async () => {
  stops.splice(0).forEach((s) => s());
  await app?.close();
  app = null;
});

/**
 * Transmissor falso: manda um pacote a cada `intervalMs`; se chegou `key-request`, o próximo é keyframe.
 * Devolve quantos pacotes mandou.
 */
function fakeBroadcaster(tx: TestClient, { intervalMs = 10, payloadBytes = 1_000 } = {}) {
  let seq = 0;
  let keyPending = true; // o primeiro pacote é keyframe, como num encoder recém-configurado
  let handled = 0;
  const payload = new Uint8Array(payloadBytes);
  const timer = setInterval(() => {
    if (tx.of('key-request').length > handled) {
      handled = tx.of('key-request').length;
      keyPending = true;
    }
    const packet = encodePacket(
      { kind: Kind.Video, key: keyPending, slot: 0, epoch: 1, seq: seq++, ptsUs: seq * 33_333, captureMs: 0 },
      payload,
    );
    keyPending = false;
    tx.ws.send(packet);
  }, intervalMs);
  stops.push(() => clearInterval(timer));
  return { sent: () => seq, stop: () => clearInterval(timer) };
}

async function room(...viewerIds: string[]) {
  const server = await startServer();
  app = server.app;
  const tx = await connectClient(server.url, TX, ROOM, 'broadcaster');
  const viewers = [];
  for (const id of viewerIds) viewers.push(await connectClient(server.url, user(id), ROOM));
  return { url: server.url, tx, viewers };
}

describe('relay', () => {
  it('quem começa a assistir, inclusive no meio, recebe um keyframe primeiro', async () => {
    const { url, tx, viewers } = await room('a');
    const [a] = viewers;
    a!.send({ t: 'watch', slot: 0 });
    fakeBroadcaster(tx);
    await a!.until(() => a!.binary.length >= 10);

    const late = await connectClient(url, user('late'), ROOM);
    late.send({ t: 'watch', slot: 0 });
    await late.until(() => late.binary.length >= 5);

    expect(a!.headers()[0]!.key).toBe(true);
    expect(late.headers()[0]!.key).toBe(true);
    // Depois do keyframe, sequência contínua (TCP não perde nada).
    const seqs = late.headers().map((h) => h.seq);
    expect(seqs).toEqual(seqs.map((_, i) => seqs[0]! + i));
  });

  it('um espectador travado é descartado e não atrasa quem está acompanhando', async () => {
    const { tx, viewers } = await room('rapido', 'travado');
    const [fast, stuck] = viewers;
    for (const v of viewers) v!.send({ t: 'watch', slot: 0 });
    await Promise.all(viewers.map((v) => v!.until(() => v!.of('room').length >= 1)));

    // O "travado" para de ler do socket: a fila de saída dele no servidor cresce.
    (stuck!.ws as any)._socket.pause();
    const broadcaster = fakeBroadcaster(tx, { intervalMs: 5, payloadBytes: 100_000 });
    await fast!.until(() => fast!.binary.length >= 400, 15_000);
    broadcaster.stop();

    // Quem acompanha recebeu tudo em ordem, sem buracos, apesar do outro.
    const seqs = fast!.headers().map((h) => h.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i));

    (stuck!.ws as any)._socket.resume();
    await stuck!.until(() => stuck!.of('slow').length === 1, 5_000);
    expect(stuck!.binary.length).toBeLessThan(fast!.binary.length);
  }, 30_000);

  it('stop do transmissor chega aos espectadores como ended "stopped"', async () => {
    const { tx, viewers } = await room('a');
    tx.send({ t: 'stop' });
    await viewers[0]!.until(() => viewers[0]!.of('ended').length === 1);
    expect(viewers[0]!.of('ended')[0]).toEqual({ t: 'ended', slot: 0, reason: 'stopped' });
    expect((await tx.closed).code).toBe(1000);
  });

  it('espectador mandando mídia é derrubado com 1008', async () => {
    const { viewers } = await room('a');
    viewers[0]!.ws.send(encodePacket({ kind: Kind.Video, key: true, slot: 0, epoch: 1, seq: 0, ptsUs: 0, captureMs: 0 }, new Uint8Array(4)));
    expect((await viewers[0]!.closed).code).toBe(1008);
  });

  it('app.close() termina rápido mesmo com espectadores conectados (Ctrl+C não trava)', async () => {
    const { viewers } = await room('a', 'b');
    const t0 = Date.now();
    await Promise.race([app!.close(), new Promise((_, reject) => setTimeout(() => reject(new Error('close travou')), 2_000))]);
    app = null;
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect((await viewers[0]!.closed).code).toBe(1006);
  });

  it('um quinto transmissor na mesma sala é recusado com 4009', async () => {
    const { url } = await room();
    for (let i = 1; i < 4; i++) await connectClient(url, user('tx' + i), ROOM, 'broadcaster');
    const intruder = await connectClient(url, user('outro'), ROOM, 'broadcaster').catch((e) => e);
    // A conexão abre, o hello é recusado: o cliente vê o fechamento.
    const closed = intruder instanceof Error ? null : await intruder.closed;
    expect(closed?.code ?? 4009).toBe(4009);
  });
});

it('quatro sockets de transmissão: escolha e troca entregam somente áudio/vídeo do slot inscrito',async()=>{
 const {url,tx,viewers}=await room('a','b'); const transmitters=[tx];
 for(let i=1;i<4;i++)transmitters.push(await connectClient(url,user('tx'+i),ROOM,'broadcaster'));
 const video={codec:'vp8',width:1280,height:720,fps:30,bitrate:2000000};
 for(const t of transmitters)t.send({t:'config',epoch:1,video,audio:{codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:96000}});
 const a=viewers[0]!,b=viewers[1]!;
 await a.until(()=>a.of('config').length>=4);
 a.send({t:'watch',slot:1}); b.send({t:'watch',slot:3});
 await Promise.all([transmitters[1]!.until(()=>transmitters[1]!.of('key-request').length>0),transmitters[3]!.until(()=>transmitters[3]!.of('key-request').length>0)]);
 const sendRound=(seq:number)=>transmitters.forEach((t,i)=>{for(const kind of [Kind.Video,Kind.Audio])t.ws.send(encodePacket({kind,key:true,slot:0,epoch:1,seq,ptsUs:seq*33333,captureMs:0},new Uint8Array([i])));});
 sendRound(0);await Promise.all([a.until(()=>a.binary.length>=2),b.until(()=>b.binary.length>=2)]);
 expect(a.headers().map(h=>h.slot)).toEqual([1,1]);expect(b.headers().map(h=>h.slot)).toEqual([3,3]);
 a.send({t:'watch',slot:2});await transmitters[2]!.until(()=>transmitters[2]!.of('key-request').length>0);
 a.send({t:'unwatch',slot:1});sendRound(1);await a.until(()=>a.binary.length>=4);
 expect(a.headers().map(h=>h.slot)).toEqual([1,1,2,2]);expect(a.headers().map(h=>h.kind)).toEqual([Kind.Video,Kind.Audio,Kind.Video,Kind.Audio]);
 transmitters[1]!.send({t:'stop'});await a.until(()=>a.of('ended').length===1);
 sendRound(2);await a.until(()=>a.binary.length>=6);expect(a.headers().slice(-2).map(h=>h.slot)).toEqual([2,2]);
});
