# Correções após os testes com amigos — 23/09/2026

Implementação e verificação local concluídas. **Reteste nos PCs dos amigos ainda pendente.**
T17 continua adiada; não houve teste de uma hora nem medição nova com jogo pesado.

## Relato recebido

Arthie entrou na Activity já aberta no servidor `1151943113036812308`, sem cadastro como tester ou
configuração adicional. Ambos usavam Discord instalado. Dono assistiu à tela do amigo; no sentido inverso,
o vídeo não apareceu, tanto com tela inteira quanto com aba. Áudio de aba e volume funcionaram.
O diagnóstico posterior foi `OperationError: Unsupported configuration` para `avc1.4d0028`, 1920×872,
mesmo com `prefer-hardware`. Isso confirma a recusa dessa configuração no cliente; não identifica sozinho
se o motivo é driver, aceleração ou disponibilidade do codec.

Também foram relatados entrada travada, necessidade do mesmo perfil para áudio, FPS baixo com jogos
(aproximadamente 20 no alvo 30 e 30–35 no alvo 60), imagem exigindo rolagem e avisos persistentes.

## O que mudou

| Ponto | Alteração e limite |
|---|---|
| H.264 recusado | Player trata erros, mostra diagnóstico antes do primeiro quadro, permite nova tentativa e pede troca para VP8 após falha das duas preferências de decoder. Relay aceita pedido apenas de espectador assistindo, para o epoch atual, uma vez por transmissão. Worker muda para VP8/720p30 com novo epoch e quadro-chave. A mudança vale para todos os espectadores; pode exigir mais CPU. Também existe opção manual na página de transmissão. |
| Conectando indefinidamente | Prazos no carregamento do SDK, ready, autorização, autenticação, HTTP e abertura do WebSocket. Conexões sem resposta são refeitas; eventos de conexões antigas são ignorados. Ausência inicial na lista da Activity é repetida por até 30 s, mantendo a validação de acesso no servidor. Erros definitivos continuam recusados. |
| Áudio/perfil | Orientação explícita: página de transmissão e aba capturada no mesmo navegador/perfil, em abas separadas. Não foi implementada captura entre perfis nem áudio de sistema/janela. |
| Jogos pesados | Novo preset 720p60, redução no encoder para respeitar resolução/proporção do preset mesmo quando a captura não reduz, prévia pausada quando a aba está oculta, estatística de FPS de captura e avisos de FPS abaixo do alvo. Ganho com jogo pesado ainda não medido; FPS escolhido continua sendo alvo, não garantia. |
| Imagem cortada/rolagem | Grade e palco limitados à área disponível; canvas com `object-fit: contain`, preservando proporção. Lista de pessoas pode rolar dentro do próprio painel. |
| Avisos persistentes | Aviso normal expira em 6 s, erro em 10 s e congestionamento em 4 s. Aviso anterior é cancelado quando substituído; início de nova transmissão limpa o aviso. |

## Validação

- **350 testes em 31 arquivos aprovados**, `npm run typecheck` e `npm run build` aprovados.
- Regressões de erros do decoder, outputs antigos, recuperação, protocolo VP8, autorização/coalescência de
  fallback, escala, timeouts de conexão/SDK, entrada transitória e expiração de avisos.
- Teste real de navegador local: fonte sintética H.264 e pedido de compatibilidade por espectador de teste
  fizeram o Worker emitir `vp8 1280x720` com áudio. Interface confirmou modo compatível, aproximadamente
  29–30 fps e ativação do som (volume zerado durante automação). Sem validação auditiva nova.
- Imagem conferida visualmente e por geometria DOM em 1280×720 e iframe de 900×500: tamanho rolável
  igual à área disponível, canvas contido no palco. Override de viewport não alterou o navegador embutido;
  o segundo tamanho foi conferido usando iframe local real.
- No ciclo anterior, mutações de esconder erros antes do primeiro quadro, remover bloqueio de falha
  persistente e remover pedido imediato de quadro-chave foram detectadas e restauradas.

## Retorno real e proteção contra congelamento (2026-09-23)

O dono confirmou que o amigo com erro H.264 consegue assistir após VP8; todos entram sem reabrir;
imagem inteira e avisos temporários funcionam; áudio, volume, sincronismo e troca/parada/reinício
do transmissor funcionam. Isso não substitui T17 nem comprova desempenho em jogos pesados.

Novo problema: imagem congela frequentemente, independentemente do transmissor, com indicador
`0/30`, Activity visível em primeiro plano e áudio tocando. Não foi testado silenciar durante a falha.
Esse indicador conta quadros desenhados/decodificados: há saída do decoder, mas não desenho.

- Reproduzida em teste uma fila que nunca libera vídeo quando o relógio do áudio continua adiando
  o quadro. Agora a espera contínua tem limite de 320 ms, independente da chegada de novos quadros
  ou descarte pelo limite da fila. Na recuperação, fecha os antigos e entrega o mais recente.
- Delay não finito ou acima de 320 ms deixa de bloquear a imagem. O sincronismo normal permanece;
  durante recuperação pode haver desvio temporário entre som e imagem.
- Player usa temporizador de 100 ms como alternativa ao RAF. Quem executar primeiro cancela o outro;
  callbacks atrasados, reset e troca de decoder não reutilizam agendamentos antigos. Isso não garante
  execução enquanto a thread inteira estiver bloqueada ou o cliente suspender todos os temporizadores.
- **356 testes em 31 arquivos**, tipos e build aprovados. Regressões cobrem relógio que adia sem parar,
  fluxo contínuo, delay inválido, RAF ausente, callback atrasado e limpeza. Mutações retirando limite
  de espera e atrasando a recuperação foram detectadas; fontes restauradas antes da validação completa.

Não houve reprodução instrumental da falha no PC do amigo: estas condições foram demonstradas em testes
automatizados. Aplicar o build e repetir a transmissão real com áudio, incluindo troca de transmissor.
Se congelar, registrar FPS completo, duração, se todos os espectadores congelam juntos e se Silenciar
recupera a imagem. O aceite desta correção permanece pendente; T17 continua adiada.

## Aplicar e retestar

1. Digitar `r` + Enter no terminal de `npm start` para atualizar servidor e build mantendo o túnel.
2. Todos devem sair e entrar novamente na Activity; transmissor deve fechar a página antiga e gerar novo link.
   O servidor e os navegadores precisam entender o novo controle `video-fallback` e o codec VP8.
3. Repetir com o amigo que recusou H.264: verificar mudança automática para modo compatível e chegada do vídeo.
4. Comparar entrada inicial, imagem inteira e desaparecimento do aviso. Para jogos, comparar 720p30/720p60,
   anotando FPS de captura, envio, exibição e descartes. Não há medição que comprove recuperação de 60 fps.

Referências: [WebCodecs — escala e configurações](https://www.w3.org/TR/webcodecs/),
[registro VP8](https://www.w3.org/TR/webcodecs-vp8-codec-registration/),
[seletor de compartilhamento do Chrome](https://developer.chrome.com/docs/web-platform/screen-sharing-controls).


## Reteste real aprovado: estabilidade e jogos

Relato do dono após aplicar as correções: sessão de aproximadamente 15 minutos com amigos,
vídeo com áudio, jogo e alternância de transmissor. Não houve recorrência de 0/30, travamentos
nem desconexões. O novo servidor 1552488816688758836 também funcionou após a orientação de
instalar o bot; a permissão local já estava configurada.

| Cenário relatado | Resultado |
|---|---|
| Jogo pesado em 1080p60 | FPS variando entre 30 e 40; latência aumentava, perceptível no uso |
| Jogo pesado em 720p30 | 30 fps constantes, latência baixa e sem travamentos |

Resultado informado pelo usuário, sem novos logs instrumentados. Jogo, hardware, codec efetivo,
número de espectadores e valores numéricos de latência não foram informados; não atribuir o
limite de 1080p60 a CPU, GPU ou rede sem medições. 720p30 é a referência prática para esse cenário,
sem alteração automática dos presets. O teste curto passou; T17 de uma hora permanece pendente.
Áudio confirmado continua sendo o de aba, não áudio de sistema/jogos.
