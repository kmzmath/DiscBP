# Diagnóstico de FPS da transmissão

Use quando a transmissão perde fluidez enquanto um jogo está aberto. O histórico mantém as últimas
60 amostras, normalmente cerca de um minuto. Os números são medidos no Worker, com o intervalo real
entre amostras, para não depender do instante em que você volta à página.

1. Com o código atualizado, abra a página de transmissão e compartilhe como de costume.
2. Jogue por aproximadamente 30 segundos durante a queda de FPS. Não precisa ficar alternando para o navegador.
3. Volte à página de transmissão e clique em **Copiar diagnóstico**, abaixo da prévia e das estatísticas.
4. Cole o texto na conversa junto com o FPS observado por quem assistia. Informe se o áudio continuou normal.

Se a cópia automática for recusada, a página mostra o texto selecionado para copiar com Ctrl+C.
O histórico continua disponível após **Parar transmissão**, enquanto a página ficar aberta.
Uma nova transmissão limpa o histórico anterior. Recarregar ou fechar a página também o apaga.
O relatório fica apenas na memória local e só vai para a área de transferência quando você clica.
Ele não contém imagem, som, nome da janela, IDs da sala, URL, sessão ou credenciais.

## Como ler

`source` registra as configurações iniciais de captura e a escolha de áudio. As dimensões e a taxa
informadas pelo navegador nesse bloco não são uma medição do desempenho real durante o jogo.
`samples` contém os contadores de cada intervalo:

| Campo | Significado |
|---|---|
| `elapsedMs`, `intervalMs` | Tempo desde o início do Worker e duração real da amostra, em milissegundos |
| `captureFps` | Quadros por segundo lidos do processor no Worker |
| `encodedFps` | Quadros por segundo que saíram do encoder |
| `fps`, `mbps` | Quadros e megabits por segundo aceitos pelo socket para envio |
| `droppedEncoder`, `droppedNetwork` | Quadros descartados antes do encode por fila do encoder ou fila de rede durante a amostra |
| `encodeQueue`, `bufferedKiB` | Fila do encoder e dados aguardando envio no momento da amostra |
| `lastCaptureAgeMs`, `lastOutputAgeMs` | Tempo desde o último quadro lido e a última saída do encoder; `null` antes do primeiro |
| `codec`, `width`, `height`, `targetFps` | Codec, tamanho do vídeo e FPS pretendido naquele momento |
| `encoderPreference` | Preferência solicitada; não comprova uso de hardware ou software |
| `connection`, `rttMs` | Estado do socket e estimativa de ida e volta até o servidor |
| `audioKbps` | Taxa de áudio enviada durante o intervalo |
| `overloaded`, `reconfiguring` | Descartes frequentes por encoder e troca de configuração em andamento |

Captura baixa pode apontar para a origem ou atraso na leitura/processamento; o loop espera o tratamento
de cada quadro, então esse contador sozinho não isola o navegador ou a GPU. Saída baixa com leitura
alta e descartes de encoder ajuda a localizar pressão na codificação. Fila de rede crescente e
descartes de rede ajudam a localizar pressão no envio. FPS normal no transmissor com imagem lenta
no espectador exige investigar também o recebimento e o player.

O envio aceito pelo socket não confirma recebimento nem desenho no espectador. Uma imagem estática
pode gerar poucos quadros normalmente. Use os números de um trecho com movimento, sem concluir a
causa apenas por uma amostra.

## Caso CS2, 24/09/2026

Relato de 1 ou 2 fps, mesmo alternando captura de janela/tela inteira, 720p/1080p e tela cheia
exclusiva/sem bordas. Esses comparativos já foram feitos. O primeiro relatório foi recebido, analisado e registrado em medicoes.md.
O relatório aponta queda na aquisição/entrega dos quadros, antes da codificação e do envio.
A causa específica e a correção do CS2 continuam pendentes.


## Quando a transmissão encerra

Nas versões novas, o relatório inclui endReason, mesmo se encerrar antes da primeira amostra:

- user-stop: a página solicitou parar (botão ou fechamento).
- capture-ended: a trilha de vídeo ou o fluxo de captura terminou. Também pode ser Parar de compartilhar no navegador.
- capture-read-error: a leitura dos quadros falhou.
- connection-ended: a conexão foi encerrada definitivamente.
- null: nenhum encerramento registrado ainda. Relatórios antigos não têm esse campo.

Esse motivo identifica o caminho observado pelo Telão, sem provar por que o navegador perdeu
a fonte. Se a janela encerrar ao entrar no CS2, copie o diagnóstico antes de iniciar outra
transmissão. O relatório de uma sessão posterior de tela inteira não contém a falha da janela.

Segunda rodada real: monitor com CS2 limitado a 60 fps manteve média de 29,27 fps antes do Alt+Tab.
A captura de janela e a causa da diferença continuam em investigação. Veja medicoes.md.


Terceira rodada real: monitor com CS2 limitado a 120 fps também manteve média de 29,31 fps antes
do Alt+Tab. Porém usou H.264, enquanto a rodada de 60 fps usou VP8. Para comparar o limite de
FPS sem essa diferença, falta a rodada de monitor/120 com Modo compatível (VP8). Nenhuma das
duas rodadas de monitor continha áudio enviado. Os relatórios e a comparação estão em medicoes.md.


Quarta rodada concluída: monitor/120 com Modo compatível (VP8) manteve média de 29,25 fps,
sem descartes antes do Alt+Tab, semelhante aos 29,31 fps de monitor/120/H.264. Esse comparativo
não está mais pendente. A referência atual de vídeo é monitor, 720p30 e limite de 120 fps no CS2
nesse ambiente. Continuam pendentes áudio nessa combinação e o encerramento da captura de janela.


Quinta rodada: monitor/H.264 com CS2 sem limite, a 400 a 500 fps segundo o dono, manteve
média de 28,82 fps (26 a 30,1) antes do Alt+Tab, sem descartes. O dono prefere FPS ilimitado;
limitar a 60/120 foi somente um experimento, não uma exigência de uso. O cenário sem limite
é o alvo atual. Falta compará-lo com VP8; a captura de janela e o áudio continuam pendentes.


Sexta rodada concluiu o comparativo sem limite: monitor/VP8 manteve média de 28,51 fps, sem
descartes registrados antes do Alt+Tab, contra 28,82 fps em monitor/H.264 sem limite. FPS
ilimitado continua sendo o cenário desejado; não é necessário repetir essa matriz agora.
A investigação pendente é o encerramento/baixo FPS da janela, além de áudio nessa combinação
e estabilidade prolongada. O diagnóstico da tentativa de janela deve ser copiado antes de
iniciar outra transmissão.


Diagnóstico da janela recebido: `capture-ended` com `samples: []`, antes da primeira amostra
periódica. Isso não prova zero quadros: o relatório atual agrupa evento ended da trilha e fim
do readable do processor. A causa continua aberta. Não pedir novamente esse mesmo relatório
sem mudança no experimento. Próximo isolamento: outra janela comum no Brave e, se necessário,
a mesma janela do CS2 em outro navegador. Evidência e limites registrados em medicoes.md.

Retorno do dono: só observou esse encerramento no CS2. Não declarou um teste controlado
de outra janela. Próximo comparativo recomendado: a mesma janela do CS2 em Chrome/Edge,
com FPS ilimitado e demais configurações mantidas. Para uma sessão no outro navegador,
abrir um link novo da Activity; a URL já resgatada no Brave não transfere a sessão.


## Testes adiados em 25/09/2026

Por decisão do dono, os testes ficam para depois, incluindo o comparativo da janela do CS2
em Chrome/Edge. As orientações acima são um roteiro para a retomada, não uma solicitação
para executar agora. O encerramento de janela continua pendente e sem correção confirmada.
T17 de uma hora também permanece adiada. Nenhuma alteração no código nesta atualização.
