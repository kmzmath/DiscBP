# Áudio de aba e de sistema — v0.2

Áudio de aba, volume e sincronismo confirmados pelo dono no Discord; reteste de 15 minutos sem congelamentos. **Janela / jogo validado pelo dono: som do jogo presente, Spotify e Discord ausentes na transmissão.** Tela inteira ainda aguarda validação de áudio. T17 de uma hora continua adiada.

## Interface atual: imagem e áudio no seletor nativo (24/09/2026)

Removidos Fonte do áudio e Compartilhar áudio da página. Começar a transmitir abre o seletor do
navegador, onde o usuário escolhe imagem e se deseja compartilhar som. Qualidade e modo compatível
continuam no Telão. Não há escolha automática de uma janela específica nem confirmação automática.

O pedido usa áudio habilitado, systemAudio: include e windowAudio: window. Isso oferece áudio de
sistema para monitor e pede áudio do aplicativo para janela; guias mantêm áudio da guia. O navegador
pode ignorar preferências e pode devolver apenas vídeo. Não pedimos outra fonte de som como fallback.
O áudio retornado é aceito para browser, window e monitor; superfície desconhecida encerra o áudio.
A escolha anterior de janela com áudio do computador inteiro saiu da interface junto com os modos.

368 testes em 33 arquivos, tipos e build aprovados. A matriz de testes perdeu as combinações dos dois
modos removidos, mantendo fontes permitidas, ausência de áudio e rejeição de fonte desconhecida.
Mutação trocando windowAudio para system foi detectada e restaurada. Interface e início com áudio
sintético conferidos localmente; falta retestar seletor real, áudio desmarcado, isolamento de janela
com as novas preferências e áudio de tela inteira. Nenhum teste sintético confirma isolamento real.

Referências: [opções de áudio na especificação](https://w3c.github.io/mediacapture-screen-share/#dom-displaymediastreamoptions-windowaudio)
e [limites do seletor no Chrome](https://developer.chrome.com/docs/web-platform/screen-sharing-controls).

## Histórico anterior: escolher o som antes da imagem

A seleção duplicada de guia/janela/tela foi substituída por um controle de duas posições:
**Só o que eu escolher** (padrão) ou **Computador inteiro**, além de Compartilhar áudio para ligar/desligar.
O botão Começar a transmitir vem depois dessas opções. A imagem é escolhida apenas no seletor do navegador,
sem preferência de displaySurface enviada pelo Telão.

Só o que eu escolher pede áudio de guia/aplicativo (windowAudio: window), exclui som de sistema e aceita
guia ou janela. Se a imagem escolhida for tela inteira, mantém vídeo sem som e orienta mudar a opção.
Computador inteiro pede áudio de sistema com janela ou tela inteira (windowAudio: system). Uma guia não
fornece todo o áudio do computador: nessa combinação o som é descartado e a página explica como ajustar.
Não há substituição silenciosa entre os dois escopos. Isolamento de janela continua dependendo do navegador;
o teste anterior com jogo, Spotify e Discord passou, mas a interface nova ainda requer reteste real.

Validação: 368 testes em 32 arquivos, tipos e build aprovados. Contagem mudou porque a matriz cobre dois
escopos em vez de três fontes. Mutação pedindo áudio de sistema no modo selecionado detectada e restaurada.

## Histórico da interface anterior: guia, janela e tela inteira

Atualização posterior: a interface separa **Guia do navegador**, **Janela / jogo** e **Tela inteira**.
- Guia pede som de guia e aceita áudio apenas quando a superfície retornada é browser.
- Janela pede windowAudio: window e systemAudio: exclude; aceita áudio apenas para superfície window.
- Tela inteira pede áudio do sistema e aceita áudio apenas para superfície monitor. Discord não é excluído.
- Não há mais pedido de áudio do sistema associado a uma janela. Se o seletor devolver uma superfície
  diferente do modo escolhido, todas as trilhas de áudio são encerradas e o vídeo continua com aviso.
- Sem trilha de áudio, não há substituição automática por microfone nem por som do sistema.

**Limite:** windowAudio é uma preferência que o navegador pode ignorar. displaySurface descreve o vídeo,
não comprova isolamento do áudio. A API não fornece atestado de origem do áudio; portanto, esta mudança
não garante captura em todas as opções nem isolamento de janela em todos os navegadores. Uma captura
por aplicativo também pode incluir outras janelas do mesmo aplicativo. O código pede a fonte correta,
e o teste real confirmou isolamento de jogo contra Spotify e Discord nesse ambiente. Outros navegadores e isolamento entre janelas do mesmo aplicativo não foram validados.

**Validação:** 373 testes em 32 arquivos, tipos e build aprovados. Matriz das três fontes contra
browser/window/monitor/superfície desconhecida; som desmarcado/ausente; preferências de captura.
Mutações reintroduzindo windowAudio: system e retirando validação de superfície foram detectadas.

**Roteiro para ampliar a validação (720p30):** tocar áudio na fonte selecionada e, simultaneamente, em outro aplicativo.
Em guia e janela, o espectador deve ouvir apenas a fonte selecionada; interrompê-la e confirmar que
não resta áudio do outro aplicativo. Em tela inteira, verificar som do sistema (pode incluir a call).
Se o seletor de janela oferecer somente áudio do sistema, não marcá-lo como se fosse áudio isolado.
Registrar navegador/versão, fonte, opções exatas do seletor e resultado. Janela/jogo já passou contra Spotify e Discord; os demais cenários não foram confirmados nesta rodada.

Referências: [Screen Capture — preferências de áudio](https://www.w3.org/TR/screen-capture/#dom-displaymediastreamoptions-windowaudio),
[explicação do windowAudio](https://github.com/drkron/explainers/blob/main/windowAudio_Explainer.md).

## Usar

1. Atualize servidor e páginas: `r` + Enter no terminal de `npm start`, depois reabra a Activity e gere um
   novo link de transmissão. Servidor e páginas precisam carregar o código com suporte a `config.audio`.
2. Na página de transmissão, deixe **Compartilhar áudio** marcado e selecione **Guia do navegador**. Clique em **Começar a transmitir**,
   escolha uma aba com som e permita compartilhar áudio no seletor do navegador.
3. O espectador clica em **Ativar som** e ajusta **Volume**. **Silenciar** suspende a reprodução e limpa o buffer;
   ativar novamente retoma com áudio atual. Uma transmissão nova exige nova ativação.

Para jogos, selecione **Janela / jogo** e escolha áudio do aplicativo no seletor, quando disponível. Para som de todo o sistema, selecione **Tela inteira** e a fonte correspondente. Não há captura de microfone. Tela inteira pode incluir a call e causar eco. Sem áudio disponível, o vídeo continua sem som.
Falha ou falta de suporte ao áudio deixa o vídeo continuar e apresenta um aviso.

## Implementação

- `displayCaptureOptions` pede áudio sem processamento de voz. Modo aba exclui áudio de sistema/janela; modo janela usa `windowAudio: window`; modo tela inteira usa `systemAudio: include`. Nunca pede `windowAudio: system`. São sugestões: disponibilidade depende do navegador/SO e autorização no seletor. `keepDisplayAudio` exige a superfície correspondente ao modo selecionado; desmarcar som encerra trilhas em ambos. Fonte sintética explícita `?teste` continua apenas no localhost.
- `AudioWorklet` captura PCM planar estéreo de 48 kHz em blocos de 960 amostras (20 ms). A saída local é
  silenciosa; mono é duplicado. A porta vai diretamente ao Worker. Há no máximo três blocos em trânsito;
  sem crédito, descarta amostras e retoma com as atuais.
- `AudioEncoder` no Worker gera Opus cru a 96 kbps. Descarta PCM com mais de 320 ms, fila de encode acima
  de quatro ou WebSocket acima do limite de 1 MiB. `AudioData` é fechado inclusive quando encode falha.
- Áudio e vídeo usam o mesmo epoch e origem temporal, com `seq` independente por kind. Reconfiguração
  invalida os outputs pendentes de áudio. O servidor repassa apenas áudio anunciado no epoch atual e só
  para espectadores `live`, preservando os limites de congestionamento do relay.
- `AudioDecoder` só começa após clique. `AudioBufferSourceNode` agenda blocos no relógio do `AudioContext`,
  com buffer inicial de 80 ms e reset acima de 320 ms. Buraco de sequência, troca de config, desconexão,
  silenciar e encerramento limpam áudio agendado. Outputs antigos são fechados sem tocar.
- O desenho do vídeo segue esse relógio quando há áudio ativo, mantendo no máximo 24 frames. Sem som,
  volta ao quadro mais recente. A latência real da saída de áudio depende do cliente/dispositivo e ainda
  precisa ser avaliada ouvindo e observando uma aba real; o relógio compartilhado não comprova sincronismo perceptivo.

Arquivos em `apps/web/src/media/audio-*`, `video-render-queue.ts`, `broadcaster.worker.ts`, `player.ts`;
integração em `src/share/main.ts`, `src/activity/main.ts`, `packages/protocol/src/control.ts` e
`apps/server/src/rooms.ts`. O cabeçalho binário permanece na versão 1; o campo JSON `audio` é opcional.

## Validação realizada

- Testes automatizados de schema, relay, superfície permitida, timestamps, empacotamento, buffer, cancelamento,
  fila de vídeo, encoder, créditos do Worklet e fechamento de recursos. Contagem e comandos em `medicoes.md`.
- Quatro mutações intencionais foram detectadas pelos testes: retirar restrição de aba, retirar fechamento
  do PCM, ampliar limite de quadros retidos e ignorar créditos do Worklet. Código restaurado após cada uma.
- Navegador embutido local, servidor separado em 8788, login de desenvolvimento, imagem sintética e tom
  de 440 Hz: envio próximo de 106 kbps incluindo cabeçalhos; ativação, volume zero, silenciar/retomar,
  troca 1080p30 → 720p30, parar e reiniciar sem áudio. Nenhum erro/aviso nos consoles consultados.
- O teste observou pipeline e estados da interface; **não foi uma escuta humana**. Não usou captura real
  pelo seletor, túnel ou proxy do Discord. Com o espectador oculto, desenho/fps/latência não representam
  o aceite em primeiro plano. Não foi executado soak.

## Checklist curto pendente (quando conveniente)

Não exige uma hora. Pode começar com duas contas no mesmo PC e concluir em PCs diferentes depois.
O aceite completo de uso deve incluir os clientes Discord desktop e web do grupo.

- [ ] Compartilhar uma aba real com vídeo e voz/palmas; verificar aviso de áudio ativo no transmissor.
- [ ] No espectador, ativar som, ouvir, ajustar volume, silenciar e reativar sem tocar áudio atrasado.
- [ ] Observar boca/palmas e som por alguns minutos; registrar atraso percebido e cliente/dispositivo de saída.
- [ ] Trocar entre os três presets; som e imagem devem retomar juntos sem estalo ou fila crescente.
- [ ] Reiniciar o servidor com `r` durante a sessão; reconectar sem acumular áudio antigo.
- [ ] Parar pelo navegador, fechar a aba e iniciar nova transmissão: não deve sobrar som da anterior.
- [ ] Desmarcar áudio e compartilhar janela/tela inteira: apenas vídeo, sem som da call nem do sistema.
- [ ] Registrar no arquivo de medições navegador/Discord, computadores, duração e eventuais falhas.

## Referências técnicas

- [Screen Capture — W3C](https://www.w3.org/TR/screen-capture/): seleção e restrições de captura.
- [Controles de compartilhamento — Chrome](https://developer.chrome.com/docs/web-platform/screen-sharing-controls): sugestões do seletor.
- [Opus em WebCodecs — W3C](https://www.w3.org/TR/webcodecs-opus-codec-registration/): Opus cru e chunks key.
- [AudioWorklet — Chrome](https://developer.chrome.com/blog/audio-worklet): processamento e comunicação por MessagePort.


## Validação anterior do modo Jogo / sistema (antes da separação dos três modos)

- 361 testes em 32 arquivos, tipos e build aprovados. Regressões de tela/janela, ausência de áudio, opção desmarcada e preservação da restrição de aba. Mutações reintroduzindo o descarte de sistema e exclusão no seletor foram detectadas e restauradas.
- Não houve captura auditiva real de jogo/sistema nesta implementação. Testar no Windows em 720p30: jogo com Tela inteira e som marcado, janela quando oferecido, som desmarcado, cancelar seletor, parar/reiniciar e alternar transmissor. Conferir volume, sincronismo, ausência de retorno da call e estabilidade.
- Se não vier áudio, o vídeo continua e a página orienta tentar Tela inteira. Não há fallback para microfone nem componente nativo.
- Referências: [controles de captura do Chrome](https://developer.chrome.com/docs/web-platform/screen-sharing-controls), [opção windowAudio no Chromium](https://groups.google.com/a/chromium.org/g/feature-media-reviews/c/Ob8ttVJPE5g).


## Resultado real: isolamento do jogo

Dono confirmou teste real em **Janela / jogo · solicitar áudio do aplicativo**: áudio do jogo chegou normalmente; música tocando no aplicativo Spotify e áudio do Discord não foram transmitidos. Isolamento entre esses aplicativos aprovado no ambiente testado. Navegador/versão, jogo, duração e preset desta rodada não foram informados. Não comprova isolamento entre janelas do mesmo aplicativo nem suporte universal. Áudio de tela inteira e T17 de uma hora continuam pendentes.
