# Telão: guia para os amigos

O Telão mostra a tela de uma pessoa dentro da call do Discord. Funciona enquanto o PC e o servidor do dono
estão ligados. Até quatro pessoas podem transmitir ao mesmo tempo, com **áudio opcional de aba ou sistema**. Cada espectador pode assistir várias transmissões ao mesmo tempo, cada uma num quadro do palco. A voz continua pela call;
o Telão não captura microfone. Celular ainda está fora do escopo. Áudio de aba, volume e sincronismo foram confirmados no Discord instalado; janela/jogo também passou no teste de isolamento contra Spotify e Discord. Áudio de tela inteira ainda precisa de reteste real.

Após atualizar para a v0.3.1, todos devem reabrir a Activity e a página de transmissão para carregar a mesma versão.

## Entrar para assistir

1. Entre no mesmo canal de voz de quem abriu o Telão, pelo Discord no PC ou pelo Discord web no Chrome.
2. Clique no perfil dessa pessoa dentro do canal e escolha **Entrar na atividade**.
3. Autorize o app se o Discord pedir. A primeira transmissão de outra pessoa aparece automaticamente. Na lista **Transmissões**, clique em outra pessoa para abrir mais um quadro, ou clique de novo para fechá-lo; o **×** no quadro também fecha. Clique no vídeo de um quadro para colocá-lo em foco, grande, com os outros pequenos embaixo; clique num pequeno para trocar o foco, ou no grande para voltar à grade.
4. Se houver áudio, passe o mouse sobre o quadro e clique em **Ativar som**. Cada quadro tem seu volume e seu **Silenciar**, e dá para ouvir mais de um ao mesmo tempo. Os quadros pequenos do foco mostram só nome e vídeo: para mexer no som deles, ponha o quadro em foco ou volte à grade. O volume e a escolha de ativar som ficam guardados por pessoa enquanto a Activity estiver aberta.

Nos testes do grupo, quem entra numa Activity já aberta não precisa ser App Tester nem ativar modo de teste.
Se ninguém abriu a Activity ainda, uma pessoa com a configuração abaixo precisa abri-la primeiro.

## Compartilhar sua tela

1. Dentro do Telão, clique em **Compartilhar tela**. É preciso estar na call e haver uma vaga entre as quatro transmissões. Você pode transmitir e assistir outra pessoa ao mesmo tempo.
2. Aceite o aviso do Discord para abrir o navegador. Use **Chrome, Edge ou Brave**.
3. Na página que abriu, use **720p · 30 fps** para jogos pesados, ou **1080p · 30 fps** para começar em outros cenários. Clique em **Começar a transmitir** e escolha
   a aba, janela ou tela que quer mostrar.
   A imagem e a ativação do áudio são escolhidas nesse mesmo seletor do navegador.
   Para guia, use o som da guia; para janela/jogo, o Telão pede áudio do aplicativo, quando disponível.
   Tela inteira com áudio pode incluir todos os sons do computador, inclusive Discord.
   Para transmitir sem som, deixe o áudio desativado no seletor.
   O teste anterior confirmou isolamento de jogo contra Spotify e Discord no ambiente do dono;
   disponibilidade e isolamento continuam dependendo do navegador.
4. Deixe a página aberta. Você pode minimizá-la e voltar ao jogo. Se aparecer aviso de que o PC não acompanha
   a qualidade, experimente **720p · 30 fps**; a qualidade pode ser alterada durante a transmissão.
5. Para encerrar, clique em **Parar** na página ou em **Parar de compartilhar** na barra do navegador.

A prévia fica na página do navegador. Sua transmissão aparece identificada como **VOCÊ** na lista da Activity. A prévia própria continua apenas na página de transmissão. Sair da call também encerra a transmissão, mas a verificação pode levar cerca de 90 s.

Se o navegador aberto não tiver suporte, use **Copiar** para levar o link ao Chrome/Edge. O link vale 60 s e
só funciona uma vez; se vencer, volte à Activity e clique em Compartilhar tela novamente.

## Abrir uma nova Activity (só para App Testers)

O dono precisa adicioná-lo como App Tester no Portal, e você precisa aceitar o convite. Depois, em cada cliente
Discord que usar (desktop e web são configurações separadas):

1. Vá a **Configurações → Avançado** e ligue **Modo Desenvolvedor**.
2. Ligue **Application Test Mode**, cole `1552149581297488023` no Application ID e selecione **Discord Proxy**
   como URL Origin Type. Clique em **Activate**.
3. Recarregue o Discord com **Ctrl+R**, entre na call, abra o menu de Activities (🚀) e procure **Telão** ou **Tel**.

Se desaparecer do menu ao reabrir o Discord, repita o passo 2. Se o projeto usar outro app no futuro, peça ao
dono o novo Application ID.

## Se algo der errado

| Problema | Como tentar resolver |
|---|---|
| Não carrega ou fica desconectado | Avise o dono para conferir o servidor e o endereço do túnel |
| Sessão expirada | Feche e abra o Telão novamente |
| Link usado ou vencido | Gere outro pelo botão Compartilhar tela na Activity |
| Sala com 4 transmissões | Aguarde uma transmissão terminar. Quem já transmite pode reabrir sua página |
| Botão Compartilhar tela não aparece | Confira a conexão com o servidor |
| Vídeo trava ou fica preto | Use Tentar vídeo novamente no quadro afetado e anote o erro. H.264 recusado aciona modo compatível VP8/720p30; quem transmite também pode marcá-lo manualmente |
| PC ou vídeo fica lento com vários quadros | Feche alguns quadros pelo ×. Cada quadro recebe a transmissão inteira e usa um decodificador de vídeo |
| FPS cai durante um jogo | Quem transmite deve jogar cerca de 30 segundos durante a falha, voltar à página de transmissão e usar Copiar diagnóstico. Envie o texto ao dono junto com o FPS de quem assistia. [Roteiro](diagnostico-transmissao.md) |
| O vídeo ficou sem som | Clique em Ativar som e confira o volume. Quem transmite deve ativar áudio no seletor do navegador, quando disponível. Janela pede som do aplicativo e tela inteira oferece som do sistema |
| Aparece erro de áudio | Tente Ativar som novamente; se persistir, informe o texto ao dono. O vídeo pode continuar sem som |

Durante um teste, mantenha a Activity visível: minimizar o espectador pode reduzir o desenho dos quadros.
