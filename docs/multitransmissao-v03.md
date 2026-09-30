# v0.3: várias transmissões na mesma call

Implementada em 25/09/2026. Aceite real no Discord adiado pelo dono.

A v0.3.1 (varias-telas-design.md) passou a permitir vários quadros por espectador; "um watch por espectador", abaixo, descreve a v0.3.

## Comportamento

- Até quatro pessoas transmitindo na mesma sala, uma transmissão por pessoa.
- Cada espectador recebe somente a transmissão escolhida. A primeira de outra pessoa é selecionada automaticamente.
- Lista Transmissões na lateral, com nome e indicação da seleção; a própria fonte aparece como VOCÊ.
- Quem transmite pode assistir outra pessoa na Activity, mantendo a prévia própria na página externa.
- Trocar encerra decoder, áudio agendado e quadros anteriores antes de configurar o novo player.
- Volume e intenção de ativar som são guardados por usuário enquanto a Activity estiver aberta. Novas pessoas começam sem som; o navegador pode exigir novo clique para retomar áudio.
- Entrada de mais alguém não muda a seleção. Se a fonte assistida terminar, seleciona a primeira outra fonte disponível.
- Na queda do transmissor, seu slot fica reservado por 10 segundos; reconectar não ocupa outra vaga.
- Reabrir a própria transmissão substitui somente a conexão daquele usuário, mesmo com a sala cheia.
- A quinta transmissão é recusada com mensagem; não fica em ciclo de reconexão.

## Implementação

Rooms mantém transmissões por slot e um watch por espectador. A API confere capacidade; o ingresso
WebSocket faz a conferência definitiva, cobrindo links emitidos antes de a sala encher.
O relay carimba o slot real e isola mídia, recuperação de quadros, modo compatível, estatísticas,
congestionamento e término. A conferência de voz percorre todos os transmissores conectados.

WatchSelection preserva a escolha, renova inscrição após reconexão e descarta pacotes de outros
slots. Uma conexão nova do transmissor atualiza since e zera sua config no retrato, obrigando a
limpeza do player mesmo quando epoch/codec coincidirem. Configs repetidas não reativam o áudio.
O protocolo binário e os schemas JSON permanecem compatíveis com a versão 1, mas os clientes
devem carregar juntos a nova implementação da Activity.

## Validação local

- 393 testes em 36 arquivos aprovados, incluindo isolamento de áudio/vídeo, quatro vagas, substituição na sala cheia, reutilização, desconexão, expulsão e congestionamento por slot.
- Integração com quatro sockets reais de transmissão e dois espectadores: seleção e troca entregam somente os slots esperados.
- Player e AudioPlayer testados para rejeitar pacotes de outro slot, inclusive com epoch igual.
- Mutação intencional removendo isolamento no relay foi detectada; outra removendo o filtro de slot do player também. Código restaurado e suíte completa aprovada depois.
- Typecheck e build de produção aprovados.
- Navegador local com quatro fontes sintéticas, H.264 e VP8, sem captura de conteúdo real: seleção, retorno ao volume salvo, ativação do áudio, capacidade cheia e encerramento de fonte selecionada/não selecionada conferidos.
- Transmissor também assistindo outro, parar/iniciar novamente e reutilização de slot conferidos no navegador.
- Layout conferido em viewport normal e 390x740; documento sem rolagem horizontal, palco dentro da altura disponível e painel com rolagem própria.
- Console dos espectadores sem avisos/erros nas consultas realizadas. Não houve escuta humana, captura nativa, teste pelo proxy do Discord, benchmark ou soak.

Durante a conferência, uma página de transmissão ainda carregada com o build anterior não
iniciou o Worker depois de um novo build remover seus arquivos antigos. Reabrir a página com
o build atual resolveu; parar/iniciar novamente no mesmo build funcionou. Carregar todas as
páginas novas faz parte da atualização.

## Carregar a atualização

No terminal do npm start, usar r e Enter para rebuild e reinício mantendo a URL do túnel.
Depois, todos devem reabrir a Activity e as páginas de transmissão. Nenhuma mudança de .env,
URL Mapping ou permissões do Discord é necessária para a v0.3.

Os testes reais com amigos, CS2 em janela, áudio de tela inteira e T17 continuam adiados.
Esta entrega não declara esses casos corrigidos ou validados.
