# Telão

Compartilhamento de tela privado para um servidor do Discord. Quem assiste usa uma Activity; quem transmite usa uma aba do Chrome/Edge/Brave. Um servidor Node no PC do dono repassa H.264 por WebSocket, sem gravar nem decodificar a mídia. O Cloudflare Quick Tunnel permite acessar esse PC mesmo atrás de CGNAT.

A implementação da v0.2 acrescenta **áudio opcional de aba ou sistema**, com ativação e volume no espectador. A v0.3 permite até quatro transmissores por call, com uma transmissão selecionada por espectador, troca de qualidade e reconexão. A v0.3.1 deixa cada espectador assistir várias ao mesmo tempo, em grade com foco e com som por quadro. Escolha imagem e ativação do áudio diretamente no seletor do navegador: guia com seu som, janela com pedido de áudio do aplicativo e tela inteira com áudio do sistema, incluindo a call. Captura de janela/jogo e isolamento contra Spotify e Discord confirmados no ambiente do dono; suporte depende do navegador. Não há captura de microfone. Celular está fora do escopo. T1–T16 estão concluídas; T17 foi adiada pelo dono e T18 aguarda seus resultados e a validação do guia. Áudio de aba, sincronismo e correções foram confirmados em reteste de 15 minutos. Áudio de tela inteira ainda aguarda validação.

- [Correções após os testes com amigos](docs/correcoes-teste-amigos.md)
- [Guia rápido para os amigos](docs/guia-amigos.md)
- [Áudio da v0.2 e roteiro de validação curta](docs/audio-v02.md)
- [Roteiro e ficha do teste de uma hora](docs/teste-t17.md)
- [Estado do projeto](docs/estado-do-projeto.md)
- [Medições e decisões](docs/medicoes.md) · [Protocolo](docs/protocolo.md)
- [Plano original, mantido como histórico](docs/plano-original.md)

## Requisitos para hospedar

- Windows com Node 24+ e npm: confira com `node --version` e `npm --version`.
- cloudflared no PATH. Instalação: `winget install --id Cloudflare.cloudflared`; depois reabra o terminal.
- App no Discord Developer Portal, Activity habilitada e bot convidado ao servidor desejado.
- PC ligado, conectado à internet e com o terminal de `npm start` aberto enquanto o grupo usa o Telão.

Nos testes de 23/09/2026, dono e App Tester abriram a Activity num servidor com cerca de 53 membros; outra conta entrou numa instância já aberta sem ser tester. Isso é um resultado medido, não uma garantia para todos os servidores. Confirme o acesso ao migrar para outro servidor (D11/D12).

## Instalação e configuração

Na raiz do projeto, no PowerShell:

```powershell
npm ci
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
```

Preencha o `.env` local. Quem já tem o arquivo deve preservar os valores existentes.

| Variável | Valor ou finalidade |
|---|---|
| `DISCORD_CLIENT_ID` | Application ID do app |
| `VITE_DISCORD_CLIENT_ID` | O mesmo Application ID, usado pela Activity |
| `DISCORD_CLIENT_SECRET` | Client Secret da seção OAuth2 do Portal |
| `DISCORD_BOT_TOKEN` | Token da seção Bot do Portal |
| `SESSION_SECRET` | Segredo aleatório e persistente para assinar sessões e passes |
| `ALLOWED_GUILD_IDS` | IDs dos servidores autorizados, separados por vírgula |
| `PORT` | `8787` para o servidor principal |
| `PUBLIC_URL` | Vazio: `npm start` descobre a URL do túnel |
| `REQUIRE_VOICE` | `1` para exigir presença na call ao transmitir; padrão quando ausente |
| `DEV_AUTH` | `0` no uso normal; `1` somente para testes locais |
| `LAB` | `0` no uso normal; `1` somente durante diagnóstico de laboratório |
| `TUNNEL_METRICS_PORT` | Opcional, padrão `20241` |

Para gerar `SESSION_SECRET` sem exibi-lo no terminal, copie um novo valor para a área de transferência e cole no `.env` (somente na configuração inicial; trocar esse valor invalida sessões existentes):

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))" | Set-Clipboard
```

Segredos ficam apenas no `.env`, fora do Git. O `.env.example` contém placeholders e IDs públicos.

## Configurar o Discord Developer Portal

Se o app já está configurado, basta conferir o mapping na próxima inicialização.

1. Abra o [Developer Portal](https://discord.com/developers/applications), crie ou selecione o app e copie o **Application ID** de General Information para os dois campos de ID no `.env`.
2. Em **OAuth2**, copie o Client Secret para o `.env`. Na configuração usada pelo projeto, o redirect é `https://127.0.0.1` (placeholder do fluxo da Activity).
3. Em **Installation**, habilite Guild Install e User Install; deixe Install Link como None.
4. Em **Bot**, configure o token no `.env`. Mantenha Public Bot e Requires OAuth2 Code Grant desligados; nenhuma Privileged Gateway Intent é necessária, pois o projeto usa REST, sem processo de bot conectado.
5. Em **OAuth2 → URL Generator**, gere o convite com os escopos `bot` e `applications.commands` e as permissões **View Channels** e **Connect**. Convide o bot ao servidor e confira essas permissões também no canal de voz.
6. Coloque o ID desse servidor em `ALLOWED_GUILD_IDS`.
7. Rode `npm start`. Em **Activities → URL Mappings**, configure PREFIX `/` e TARGET com o hostname impresso pelo terminal, sem `https://` e sem caminho. O script também copia o hostname para a área de transferência.
8. Em **Activities → Settings**, habilite Activities. **Web** é a plataforma usada nos testes desktop e web. O app existente também tem iOS/Android marcados, mas celular não faz parte do aceite da v0.1. A configuração atual usa Maximum Participants `25`, Age Gate desligado e Proxy Authentication desligado.
9. Adicione como **App Testers** os amigos que vão abrir novas instâncias. Eles precisam aceitar o convite e configurar o Application Test Mode conforme o [guia dos amigos](docs/guia-amigos.md).
10. Entre na call, abra o Telão e confirme que outro participante consegue entrar pelo seu perfil.

O servidor de testes configurado no exemplo é `1151943113036812308`. Para migrar ao servidor futuro `1029895435223040020`, convide o bot, atualize `ALLOWED_GUILD_IDS`, reinicie o serviço e teste abrir, entrar e transmitir lá antes de retirar o servidor de testes da lista.

## Hospedagem fora do PC

Para deixar o Telão sempre no ar numa VM grátis da Oracle, com domínio fixo e sem túnel, siga [docs/hospedagem-vm.md](docs/hospedagem-vm.md).

## Rotina de uso

```powershell
npm start
```

O comando faz o build, abre o túnel e inicia o servidor. **A cada nova execução, atualize o URL Mapping** com o hostname impresso. Mantenha esse terminal aberto.

- Para aplicar mudanças de código mantendo a URL, digite **`r` + Enter** nesse terminal. Ele refaz o build e reinicia o servidor; clientes tentam reconectar. Uma queda inesperada do servidor também dispara reinício.
- Para encerrar servidor e túnel, use **Ctrl+C** no terminal que os iniciou.
- Para aplicar mudanças no `.env`, encerre e execute `npm start` novamente, atualizando o mapping. O script do túnel carrega o `.env` ao iniciar e repassa os valores ao servidor; apenas `r` não atualiza valores já herdados.
- Depois de iniciar, `http://localhost:8787/healthz` deve responder `ok`. A raiz pública do túnel não substitui a Activity: os espectadores entram pelo Discord.

O roteiro da [T17](docs/teste-t17.md) usa essa mesma instalação, com `LAB=0` e `DEV_AUTH=0`.

## Comandos de desenvolvimento

| Comando | O que faz |
|---|---|
| `npm ci` | Instala as dependências nas versões do lockfile |
| `npm run build` | Gera `apps/web/dist` |
| `npm start` | Build + túnel + servidor |
| `npm run dev` | Build contínuo do web + reinício automático do servidor, sem túnel |
| `npm test` | Testes com Vitest |
| `npm run typecheck` | Checagem de tipos de protocol, server e web |
| `npm run check` | Tipos, testes e build juntos; rode antes de dar uma tarefa por encerrada |

Para testar sem Discord, use outro terminal PowerShell e outra porta, preservando a 8787 do servidor principal:

```powershell
$env:PORT = '8788'
$env:DEV_AUTH = '1'
$env:LAB = '0'
npm run dev
```

Abra `http://localhost:8788` em duas abas e entre com **nomes diferentes**. Uma transmite; a outra assiste. O login de teste só é aceito em requisições locais, sem os cabeçalhos do proxy. Para a fonte sintética, adicione `?teste` ou `?teste=parado` antes do fragmento `#t=...` do link de transmissão, ainda dentro dos 60 s do ticket. Ao terminar, use Ctrl+C e feche esse terminal; as variáveis acima pertencem àquela sessão do PowerShell.

## Laboratório opcional

`lab.html`, `public/lab-samples/` e as rotas de diagnóstico foram mantidos para testar novos PCs. **O laboratório fica desligado por padrão.** Com `LAB=0`, as APIs `/lab/*` e o WebSocket `/lab/ws` não são registrados; a página e as amostras estáticas continuam no build. Isso não afeta assistir ou transmitir pela Activity.

Para diagnosticar outro PC, habilite `LAB=1` temporariamente, reinicie a instalação e abra `https://HOSTNAME-DO-TUNEL/lab.html` no Chrome/Edge/Brave desse PC, fora do Discord. Resultados são salvos em `lab-results/`, fora do Git. Para medir apenas o PC local, pode-se usar `http://localhost:8788/lab.html` num servidor de desenvolvimento com `LAB=1`. Volte a `LAB=0` e reinicie ao terminar; as rotas do laboratório não exigem login e não são necessárias para o teste da T17.

## Problemas comuns

| Sintoma | O que conferir |
|---|---|
| A Activity não carrega depois de iniciar o túnel | URL Mapping com o hostname da execução atual |
| O Telão não aparece no menu de Activities | App Tester, convite aceito e Application Test Mode; veja o guia |
| Login falha por Client Secret ou token ausente | Preenchimento dos segredos no `.env` e reinício completo |
| Servidor não liberado / bot não consegue consultar | `ALLOWED_GUILD_IDS`, convite do bot e permissões no canal |
| Link usado ou vencido | Clique novamente em Compartilhar tela; o link vale 60 s e só é resgatado uma vez |
| Travamentos ao jogar | Registre estatísticas dos dois PCs; experimente 720p30 e compare conforme a T17 |
| Vídeo não abre / erro H.264 | Atualize servidor e Activity; a transmissão tenta automaticamente VP8/720p30. A página de transmissão também tem Modo compatível |
| Sem som da tela compartilhada | Ative o áudio no seletor do navegador, quando disponível. Janela pede som do aplicativo; tela inteira pode incluir Discord. Veja o guia de áudio |

## Estrutura

| Pasta | Responsabilidade |
|---|---|
| `packages/protocol` | Cabeçalho binário, controle JSON, limites e presets compartilhados |
| `apps/server` | API, autenticação, Discord REST, salas e relay WebSocket |
| `apps/web` | Activity, página externa de transmissão, Worker, player e laboratório |
| `scripts` | Túnel, desenvolvimento e espectador de diagnóstico |
| `docs` | Guias, protocolo, medições, estado atual e plano histórico |

Vários transmissores (v0.3) estão implementados e validados localmente. Os testes reais da v0.3, áudio de tela inteira, CS2 em janela e T17 continuam adiados. Detalhes em [multitransmissao-v03.md](docs/multitransmissao-v03.md). A v0.4 por link continua opcional. Para carregar o código novo, use `r` + Enter no terminal de `npm start` e reabra a Activity e a página de transmissão.
