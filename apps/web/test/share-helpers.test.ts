import { describe, expect, it } from 'vitest';
import { missingBroadcastApis, ticketFromHash } from '../src/share/helpers.ts';

describe('ticketFromHash', () => {
  it.each([
    ['#t=wCzoAbc-_123', 'wCzoAbc-_123'],
    ['#t=', null],
    ['', null],
    ['#x=abc', null],
    ['#t=abc&outra=1', 'abc'],
    ['#t=com espaço', null],
  ])('%j → %j', (hash, expected) => {
    expect(ticketFromHash(hash)).toBe(expected);
  });
});

describe('missingBroadcastApis', () => {
  const full = {
    VideoEncoder: class {},
    MediaStreamTrackProcessor: class {},
    Worker: class {},
    navigator: { mediaDevices: { getDisplayMedia: () => {} } },
  };

  it('Chrome/Edge atuais: nada faltando', () => {
    expect(missingBroadcastApis(full)).toEqual([]);
  });

  it('Firefox (sem MediaStreamTrackProcessor): aponta o que falta', () => {
    const { MediaStreamTrackProcessor: _, ...firefox } = full;
    expect(missingBroadcastApis(firefox)).toEqual(['MediaStreamTrackProcessor']);
  });

  it('navegador sem nada disso', () => {
    expect(missingBroadcastApis({ navigator: {} })).toEqual([
      'VideoEncoder',
      'MediaStreamTrackProcessor',
      'Worker',
      'getDisplayMedia',
    ]);
  });
});
