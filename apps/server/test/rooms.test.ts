import type { ServerMessage } from '@telao/protocol';
import { describe, expect, it } from 'vitest';
import { Rooms } from '../src/rooms.ts';
import { fakePeer as peer } from './helpers/peers.ts';

const names = (msg: Extract<ServerMessage, { t: 'room' }> | undefined) => msg?.viewers.map((v) => v.name);

describe('Rooms: presença', () => {
  it('quem entra recebe o retrato da sala consigo dentro', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    rooms.join('g:c', ana);
    expect(ana.lastRoom()).toEqual({ t: 'room', broadcasters: [], viewers: [{ id: '1', name: 'Ana', avatar: null }] });
  });

  it('os outros da sala recebem o retrato atualizado, na ordem de chegada', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    const bia = peer('2', 'Bia');
    rooms.join('g:c', ana);
    rooms.join('g:c', bia);
    expect(names(ana.lastRoom())).toEqual(['Ana', 'Bia']);
    expect(names(bia.lastRoom())).toEqual(['Ana', 'Bia']);
  });

  it('salas diferentes não se enxergam', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    const bia = peer('2', 'Bia');
    rooms.join('g:c1', ana);
    rooms.join('g:c2', bia);
    expect(names(ana.lastRoom())).toEqual(['Ana']);
    expect(names(bia.lastRoom())).toEqual(['Bia']);
  });

  it('quem sai some do retrato dos que ficam e não recebe mais nada', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    const bia = peer('2', 'Bia');
    rooms.join('g:c', ana);
    rooms.join('g:c', bia);
    const anaBefore = ana.received.length;
    rooms.leave(ana);
    expect(names(bia.lastRoom())).toEqual(['Bia']);
    expect(ana.received.length).toBe(anaBefore);
  });

  it('sair duas vezes, ou sem ter entrado, não quebra nada', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    rooms.leave(ana);
    rooms.join('g:c', ana);
    rooms.leave(ana);
    rooms.leave(ana);
    expect(rooms.snapshot('g:c')).toBeNull();
  });

  it('a mesma pessoa conectando de novo substitui a conexão antiga (4010)', () => {
    const rooms = new Rooms();
    const old = peer('1', 'Ana');
    const bia = peer('2', 'Bia');
    rooms.join('g:c', old);
    rooms.join('g:c', bia);
    const again = peer('1', 'Ana');
    rooms.join('g:c', again);
    expect(old.closed).toEqual([{ code: 4010, reason: 'replaced' }]);
    expect(names(bia.lastRoom())).toEqual(['Bia', 'Ana']);
    // A conexão antiga, ao fechar, chama leave: isso não pode tirar a nova da sala.
    rooms.leave(old);
    expect(names(bia.lastRoom())).toEqual(['Bia', 'Ana']);
  });

  it('a sala some quando o último sai', () => {
    const rooms = new Rooms();
    const ana = peer('1', 'Ana');
    rooms.join('g:c', ana);
    expect(rooms.snapshot('g:c')).not.toBeNull();
    rooms.leave(ana);
    expect(rooms.snapshot('g:c')).toBeNull();
  });
});
