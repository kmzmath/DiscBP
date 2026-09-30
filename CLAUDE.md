# Telão

Compartilhamento de tela privado para um servidor do Discord: espectadores numa Activity não verificada, transmissor
numa aba do Chrome/Edge/Brave, servidor Node no PC do dono (atrás de CGNAT, Cloudflare Quick Tunnel) fazendo relay
de H.264 (WebCodecs) por WebSocket. Sem WebRTC, sem processo de bot (token do bot só em REST).

**Leia primeiro `docs/estado-do-projeto.md`**: o que foi feito (T1–T16), o que falta (T17 soak de 1 h, T18
documentação final), decisões, ambiente e roteiro (v0.2 áudio implementado, v0.3 vários transmissores, v0.4 modo link).
Leia também `docs/correcoes-teste-amigos.md`: VP8, entrada, layout, avisos e áudio confirmados pelo dono no Discord. Novo travamento `0/30` tratado com limite da espera de sincronismo e recuperação de RAF; 356 testes aprovados e reteste real de 15 minutos sem travamentos/desconexões. Jogos pesados: 720p30 estável, 1080p60 observado em 30–40 fps com maior latência. T17 de uma hora pendente.
Áudio da v0.2: aba confirmada; imagem e ativação do som escolhidas somente no seletor nativo, sem controles duplicados na página; 368 testes em 33 arquivos aprovados. Janela/jogo validado em teste real: som do jogo presente, Spotify e Discord ausentes. Não generalizar para outros clientes ou janelas do mesmo aplicativo; áudio de tela inteira e estabilidade prolongada pendentes (`docs/audio-v02.md`).
O dono adiou explicitamente a T17. T17 já tem roteiro e ficha em `docs/teste-t17.md`, mas depende da sessão real com amigos; T18 está adiantada,
com README revisado, `docs/guia-amigos.md` e `LAB=0` no uso normal. Faltam os resultados e a validação do guia.
Números e decisões D1–D12 em `docs/medicoes.md`; protocolo em `docs/protocolo.md`.

CS2 (24/09): Diagnóstico da janela recebido: displaySurface window, 1280x720, frameRate configurado 30, endReason capture-ended e samples vazio. Isso registra fim da trilha ou do fluxo de captura antes da primeira amostra periódica, sem distinguir os dois caminhos nem informar a causa. Não prova ausência total de quadros, falha do encoder, problema de GPU, anti-cheat ou bug específico do Brave. audioTrackProvided false; não valida áudio. Evidência em lab-results/cs2-2026-09-24-window-capture-ended.json. A comparação de monitor sem limite já foi concluída: H.264 28,82 fps e VP8 28,51 fps antes do Alt+Tab, sem descartes; não repetir a matriz nem exigir limite de FPS no jogo. O dono só observou encerramento no CS2; isso não equivale a teste controlado de outras janelas. Em 25/09, o dono adiou explicitamente os testes. Comparar a janela do CS2 em Chrome/Edge fica para quando ele retomar; não solicitar novos testes agora. T17 continua adiada. Encerramento de janela ainda sem correção confirmada. Nenhuma mudança no código nesta análise; última suíte registrada: 375 testes em 34 arquivos, tipos e build aprovados.

**v0.3 implementada (25/09/2026):** até quatro transmissores por sala, uma transmissão assistida por espectador, lista compacta na Activity e volume/ativação de som guardados por pessoa enquanto a Activity estiver aberta. Troca limpa players e mídia anterior; quem transmite pode assistir outra pessoa. Slots, recuperação de quadros, fallback, reconexão e saída da call são independentes. 393 testes em 36 arquivos, tipos e build aprovados; validação em navegador com quatro fontes sintéticas; aceite real no Discord continua adiado pelo dono. Detalhes em docs/multitransmissao-v03.md.

**v0.3.1 implementada (29/09/2026):** cada espectador assiste até quatro transmissões ao mesmo tempo, em grade com foco como no Discord (na faixa do foco, miniaturas com nome e vídeo), com som independente por quadro. Corrige a Activity que o commit inicial de 26/09 deixou sem entrar na sala (integração pela metade), e o `RoomSocket` passou a isolar erros da interface. 417 testes em 39 arquivos; `npm run check` (tipos, testes e build) aprovado; validação no navegador com quatro fontes sintéticas; aceite real no Discord e banda com vários quadros pendentes. Detalhes em docs/varias-telas-design.md.

## Comandos

- `npm start`: build + túnel + servidor (`r` + Enter reinicia o servidor sem trocar a URL do túnel)
- `npm test` · `npm run typecheck` · `npm run build` · `npm run dev` · `npm run check` (tipos, testes e build juntos)
- Teste local sem Discord: `DEV_AUTH=1`, abrir `http://localhost:<porta>`; na página de transmissão, `?teste` ou `?teste=parado`

## Regras de trabalho

- Tudo em português do Brasil (conversa, UI, comentários, docs).
- Preferência do dono: visual compacto próximo do Discord, sem títulos decorativos ou cartões excessivos. Nunca usar travessão/em dash nos textos novos da interface ou nas respostas.
- TDD: teste antes, ver falhar, implementar; mutação de propósito para provar testes críticos.
- Commit só quando o dono pedir; perguntar antes de começar tarefa grande.
- Segredos só no `.env` (nunca imprimir valores). O `.env.example` vai para o git.
- Testes manuais em outra porta (8788/8789); o `npm start` do dono usa a 8787 e o cloudflared dele usa métricas na 20241.
