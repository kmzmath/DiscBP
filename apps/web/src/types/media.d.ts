// APIs de mídia do Chrome que o lib.dom do TypeScript não declara na janela.

/**
 * A especificação só expõe no Worker, mas o Chrome também expõe na janela (desde a 94). A página cria o processor
 * aqui e transfere o `readable` para o Worker. Se um dia sair da janela, transferir o MediaStreamTrack em vez disso.
 */
declare class MediaStreamTrackProcessor<T = VideoFrame> {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number });
  readonly readable: ReadableStream<T>;
}

/** Opções de getDisplayMedia ainda fora do lib.dom (Chrome 107+). */
interface DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
  windowAudio?: 'system' | 'window' | 'exclude';
}
