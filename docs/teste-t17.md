# T17: teste contínuo de uma hora

**Estado: preparado, ainda não executado.** A execução depende de amigos disponíveis em outros PCs. Testes
automáticos ou espectadores simulados não substituem essa validação de captura, rede, decodificação e desenho.

Objetivo: verificar se a transmissão permanece estável durante o uso real, com jogo aberto e a página de
transmissão minimizada, sem crescimento persistente de memória nem aumento progressivo de latência.

Reteste preliminar: dono relatou aproximadamente 15 minutos sem travamentos nem
 desconexões, incluindo alternância de transmissor. Em jogo pesado, 720p30 manteve 30 fps e
latência baixa; 1080p60 oscilou entre 30–40 fps com aumento de latência. Não substitui a hora
contínua nem comprova o preset 1080p30 exigido no roteiro abaixo.

## Participantes e cenário

- Um transmissor em Chrome/Edge/Brave, no Windows, dentro da call do servidor de testes.
- **Três ou mais espectadores**, conforme o critério original da T17, em outros PCs. Com um ou dois amigos já
  é possível fazer um diagnóstico útil; registre como teste parcial e mantenha o aceite completo pendente.
- Espectadores com a Activity visível no Discord desktop ou web; se possível, incluir ambos os clientes.
- Preset **1080p30** e captura com movimento durante o teste. Em tela parada, poucos quadros/s são esperados.
- Servidor e túnel atuais, `LAB=0`, `DEV_AUTH=0`, presença na call exigida. Não reiniciar deliberadamente os
  serviços durante a hora; os testes de recuperação são separados (T16).

## Preparação

1. No PC do servidor, confira o `.env` sem compartilhar seus segredos. Se houver mudança, encerre o `npm start`
   anterior, execute-o novamente e atualize o URL Mapping. Para mudanças no `.env`, somente `r` não basta.
2. Confira `http://localhost:8787/healthz`: deve mostrar `ok`. Abra a Activity no servidor de testes e peça aos
   amigos para entrar conforme o [guia rápido](guia-amigos.md).
3. Registre data/hora com fuso, nomes ou apelidos dos participantes, navegador/versão, Discord desktop ou web,
   GPU do transmissor, jogo, qualidade gráfica, resolução capturada e tipo de rede de cada PC.
4. Prepare a medição de memória: use o Gerenciador de tarefas do navegador (Shift+Esc no Chrome) para a página
   de transmissão e o Worker, quando listado. No Discord desktop, use o Gerenciador de Tarefas do Windows.
   Anote qual processo e coluna observou; compare sempre a mesma medida. Registre CPU/GPU quando disponíveis.
5. Antes da hora oficial, transmita por cerca de cinco minutos com a página visível. Confira vídeo nos outros
   PCs e anote os valores de referência. Depois minimize a página, abra o jogo e marque **T+00**.

## Execução

1. Mantenha o jogo ativo e a página de transmissão minimizada por **60 minutos**, no mesmo preset.
2. Em T+00, T+15, T+30, T+45 e T+60, registre a linha de estatísticas de cada espectador e a memória observada.
   Se for necessário trazer a página de transmissão ao primeiro plano para ler números, anote a interrupção
   e minimize novamente; números obtidos depois de abrir a página não comprovam seu desempenho minimizada.
3. Diante de um travamento, o espectador anota a hora, a duração aproximada e a linha do vídeo; o transmissor
   registra, quando conseguir, a linha completa da página, aviso de sobrecarga e se o jogo também travou.
   Registre se o problema atingiu uma pessoa ou todas. Um print deve conter só a área relevante, sem tokens.
4. Anote qualquer erro de encoder/decoder, reconexão, encerramento inesperado ou aviso de `VideoFrame` coletado
   sem `close()` no console, quando houver acesso. Se o console não foi observado, marque **não verificado**.
5. Ao completar a hora, registre as medidas finais, pare pelo botão **Parar** e confirme que os espectadores
   receberam o encerramento. Confira a memória novamente após alguns minutos.

Se for preciso trocar para 720p30 para continuar, registre o horário e os resultados antes/depois. Isso é
diagnóstico da limitação encontrada; não declare uma hora aprovada em 1080p30. Faça outra sessão no preset
escolhido para validar seu uso contínuo. 1080p60 pode ser comparado depois, em sessão separada.

## Como ler as estatísticas

| Onde | Medida | Interpretação |
|---|---|---|
| Página de transmissão | `fps`, `Mbps` | Quadros enviados e taxa do último intervalo, nominalmente de 1 s |
| Página de transmissão | `descartados: N PC, M rede` | Descartes antes do encode por fila do encoder ou fila do WebSocket; **zeram a cada intervalo**, não são o total da sessão |
| Página de transmissão | Último número em `ms` | RTT da conexão do transmissor, não latência do vídeo |
| Canto do vídeo na Activity | Número em `ms` | Mediana estimada do último intervalo, da captura ao desenho no espectador |
| Canto do vídeo na Activity | `A/B fps` | Quadros desenhados/decodificados; pode aparecer quando a renderização fica atrás da decodificação |
| Canto do vídeo na Activity | `N descartados` | Acumulado do player nesta transmissão, reiniciado quando o player é resetado |
| Estado `Conectado · N ms` da Activity | RTT | Tempo de ida e volta da conexão do espectador; separado da latência do vídeo |

Uma coleta pontual pode perder descartes ocorridos em segundos anteriores. A ausência da linha `descartados`
no transmissor significa zero naquele intervalo, não ausência de problemas durante toda a hora. No espectador,
esse contador também não representa todos os quadros que deixaram de ser desenhados.

A tela não exporta o histórico completo: os checkpoints são amostras, não um p95 da sessão. Guarde a linha
inteira e o horário. A latência é estimada pelos relógios sincronizados via ping; não é medição óptica.

## Critério de conclusão

- Uma hora no cenário e preset registrados, com a quantidade prevista de espectadores reais em outros PCs.
- Memória sem crescimento persistente após o aquecimento, comparando os mesmos processos e medidas.
- Sem aviso de `VideoFrame` não fechado, quando o console puder ser observado; lacunas de observação precisam
  constar no resultado, sem serem convertidas em evidência de ausência de erro.
- Latência sem crescimento progressivo; o alvo original é abaixo de 300 ms ponta a ponta. Registre picos e
  duração dos desvios. Uma amostra ruim isolada exige contexto, não uma conclusão automática.
- Sem congelamentos recorrentes, quedas de fps prolongadas sob movimento ou encerramentos não explicados.
  Descartes isolados não bastam para reprovar: relacione-os aos sintomas e à recuperação.

Se houver falha ou cobertura incompleta, registre-a e mantenha T17 pendente de investigação ou repetição.

## Ficha de registro

Copie esta seção para `lab-results/t17-AAAA-MM-DD.md`, fora do Git. Anexe os números e as observações reais;
depois, leve o resumo e a conclusão para [medicoes.md](medicoes.md) e atualize [estado-do-projeto.md](estado-do-projeto.md).

**Data/hora e fuso:** preencher  
**Início / fim / duração sob jogo com aba minimizada:** preencher  
**Servidor/canal:** preencher  
**Transmissor / navegador e versão / GPU / jogo / qualidade gráfica:** preencher  
**Preset / resolução real / fonte capturada:** preencher  
**Espectadores / PCs / cliente e versão / rede:** preencher  
**Serviços reiniciados ou preset alterado durante a sessão:** preencher  
**Processos e colunas usados para memória/CPU/GPU:** preencher  
**Console observado e cliente utilizado:** preencher ou não verificado

Use uma linha por participante em cada checkpoint:

| Hora / T+ | Participante / papel | Linha completa de estatísticas | Memória (MB) / processo | CPU / GPU, se disponível | Visível ou minimizada / observações |
|---|---|---|---|---|---|
| Referência, antes do jogo | | | | | |
| 00 min | | | | | |
| 15 min | | | | | |
| 30 min | | | | | |
| 45 min | | | | | |
| 60 min | | | | | |
| Após parar | | | | | |

| Hora da ocorrência | Quem foi afetado | Sintoma e duração | Descartes PC / rede e estatísticas do espectador | Recuperou sozinho? / ação tomada |
|---|---|---|---|---|
| | | | | |

**Resultado:** pendente / parcial / passou / falhou  
**Evidência de estabilidade ou falha:** preencher  
**Limitações e itens não observados:** preencher  
**Próxima ação:** preencher
