---
type: glossary
---
# Glossário

Termos que aparecem na interface, na documentação e no código do Dispeak. O glossário técnico anterior está em [docs/agent-index/glossary.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/glossary.md); onde os dois divergem, vale este (ver "Perguntas em aberto" no fim).

## Termos

| Termo | Significado | Onde aparece |
|---|---|---|
| Dispeak | Nome do produto. Antes se chamava Concord; o backend ainda usa o nome interno legado `Circulo.Api` e o cookie `circulo_session`, que não devem ser renomeados | README, `backend/`, `desktop/Concord.Desktop` |
| Conta pendente | Cadastro novo que ainda não pode entrar: fica `pending` até um administrador aprovar pelo painel ou pelo link no e-mail. A primeira conta do sistema pula a aprovação e vira administradora | tabela `users.status`, painel de administração |
| Administrador | Conta com papel `admin`: aprova cadastros e administra o sistema. As demais são `member` | `users.role` |
| Servidor (comunidade) | Espaço de um grupo, com dono, membros, canais e cargos. Na interface, "servidor"; no banco, `community_servers` | barra vertical de servidores |
| Canal | Sala dentro de um servidor. De texto (`text`) para chat ou de voz (`voice`) para chamada | `community_channels.kind` |
| Convite | Link que dá entrada num servidor. Vale 7 dias e pode ser usado mais de uma vez até expirar | `server_invites` |
| Cargo | Etiqueta de membro dentro de um servidor, com nome, cor e posição; "destacado" (hoist) separa os membros na lista | `server_roles`, `server_member_roles` |
| Conversa direta (DM) | Conversa privada entre duas pessoas, fora de servidor | `direct_conversations`, `direct_messages` |
| Chamada privada | Chamada de voz dentro de uma conversa direta: toca (`ringing`) e é aceita, recusada ou encerrada | `private_calls` |
| Menção | Citação de alguém numa mensagem; é o que alimenta as notificações | `chat_mentions` |
| Reação | Emoji ou figurinha colado a uma mensagem por um usuário; clicar de novo remove | `message_reactions` |
| Figurinha | Imagem própria que o usuário guarda para mandar no chat ou reagir | `user_stickers` |
| Anexo | Arquivo publicado no chat (imagem, GIF, figurinha, nota de voz, texto longo como `mensagem.txt`). É a única mídia que pode passar pelo backend, rumo ao R2 | mensagens de canal e diretas |
| Soundboard | Clipes curtos de som que alguém toca para todos na chamada | painel de sons da chamada |
| Chamada / sala de voz | Pessoas conectadas no mesmo canal de voz (ou chamada privada). A voz vai direto entre os participantes | tela da sala |
| Presença | Situação de uma pessoa: online, ausente, ocupado, não incomodar ou invisível (offline). Combina a preferência manual com a atividade recente | `users.presence_status`, view `effective_user_presence` |
| Presença de voz | Quem está em qual canal de voz, se está mudo ou com o som desligado e quem está falando | `voice_presence`, lista de membros |
| Transmissão | Tela ou webcam que alguém compartilha na chamada. Os outros escolhem assistir | grade da chamada |
| Assistir / Ao vivo | Abrir a transmissão de outra pessoa. Quem transmite vê o número e o nome de quem está assistindo | selo com olho na tela |
| Miniplayer | Janela pequena e arrastável que mantém a transmissão visível fora da sala | chamada |
| Sessão sincronizada | Vídeo (URL direta, YouTube ou catálogo) tocado no mesmo ponto para todos; cada um carrega da origem | player |
| Condutor / seguidor | Na sessão sincronizada, o condutor iniciou e controla; os seguidores acompanham e corrigem atraso | player |
| Votação de pausa | Pedido de pausa que o grupo vota durante uma sessão | chamada |
| FilmesJr | Catálogo privado de filmes e séries integrado ao player; o Dispeak guarda onde a sala parou | `filmesjr_progress` |
| Relatório de qualidade | E-mail automático ao dono com estatísticas técnicas quando uma transmissão trava, não abre ou a chamada fica presa reconectando. Tem aviso e pode ser desligado; nunca leva imagem, som ou IP | `stream_quality_reports`, [ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md) |
| Relato de bug | Botão "Reportar um bug", que manda um e-mail ao dono | `POST /api/bug-reports` |
| Supressão de ruído | Limpeza do microfone feita no navegador, com perfis leve, equilibrado e forte | Configurações → Voz e vídeo |
| App desktop | Programa instalado (Windows ou Linux) que abre a mesma página e acrescenta captura nativa e atualização automática | `desktop/`, `desktop-linux/` |
| Ingresso (ticket) | Senha de uso único e curta (45 s) que o backend entrega para o navegador abrir um canal de tempo real (a sinalização da chamada ou o canal do workspace) | [entrar na chamada](flows/entrar-na-chamada-de-voz.md), [canal do workspace](flows/canal-de-tempo-real-do-workspace.md) |
| Sinalização | Canal (WebSocket) pelo qual o backend apresenta os participantes de uma chamada e repassa as mensagens para eles se conectarem direto. Não carrega som nem imagem | [entrar na chamada](flows/entrar-na-chamada-de-voz.md) |
| Malha (mesh) P2P | Forma da chamada em que cada navegador se conecta direto com cada outro; usada na voz e como reserva da transmissão | [entrar na chamada](flows/entrar-na-chamada-de-voz.md) |
| Vaga adormecida (linger) | Lugar da pessoa na chamada guardado por até 75 s depois de uma queda, para ela voltar com a mesma sessão sem os outros perceberem | [reconexão](flows/reconexao-da-chamada.md) |
| Retomada | Volta à chamada com a mesma sessão de antes da queda | [reconexão](flows/reconexao-da-chamada.md) |
| Encerramento gracioso (draining) | Aviso `server_draining` que o backend manda antes de reiniciar, para as chamadas se reconectarem sozinhas | [reconexão](flows/reconexao-da-chamada.md) |
| Simulcast / camada | A transmissão sai em duas qualidades ao mesmo tempo (cheia e reserva leve); quem assiste recebe a que a rede aguenta | [transmissão](flows/compartilhar-e-assistir-transmissao.md) |
| Marcador de sessão | Cookie simples `dispeak-session` que o app grava ao confirmar o login, só para o frontend saber se mostra a página inicial; não dá acesso a nada | [abrir o app](flows/abrir-o-app.md) |
| Configuração de runtime | Endereço do backend lido a cada requisição e entregue na página (`<meta name="dispeak-config">`), em vez de gravado no código | [abrir o app](flows/abrir-o-app.md) |

## Abreviações em nomes

<!-- kb:audience technical -->

Os nomes do banco e do código são em inglês e quase sem abreviação. As siglas e sufixos que aparecem:

| Abreviação | Significado |
|---|---|
| `_id` | identificador (chave) de outra tabela ou da própria |
| `_at` | data e hora do acontecimento (`created_at`, `expires_at`, `read_at`) |
| `_url` | endereço de arquivo ou imagem (normalmente no R2) |
| `_hash` | resumo criptográfico (SHA-256) de um token; o token em si nunca é gravado |
| `kind` | tipo do registro (canal `text`/`voice`, reação `emoji`/`sticker`, relatório `quality`/`watch_failed`) |
| DM / direct | conversa direta |
| WS | WebSocket, canal de tempo real entre navegador e backend |
| RTC / WebRTC | tecnologia do navegador para áudio e vídeo direto entre pessoas |
| SFU | Selective Forwarding Unit: servidor da Cloudflare que recebe a transmissão uma vez e repassa a quem assiste, sem decifrar |
| E2EE | criptografia ponta a ponta (end-to-end) dos quadros da transmissão |
| ICE / STUN / TURN | mecanismos para duas máquinas se acharem pela internet; TURN repassa o tráfego quando a conexão direta falha |
| SDP | descrição da sessão de mídia trocada na sinalização |
| R2 | armazenamento de arquivos da Cloudflare |
| CSP | Content Security Policy: lista de origens que a página pode acessar |
| hoist | cargo destacado em seção própria na lista de membros |

## Perguntas em aberto

- O glossário antigo ([docs/agent-index/glossary.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/glossary.md)) tem duas definições de SFU: uma diz que a tela vai pelo SFU, outra diz que o SFU "não está implementado". O código (`backend/Integrations/CloudflareSfuService.cs`, `frontend/app/cloudflare-sfu.ts`) e os ADRs 0003/0004 confirmam que está implementado; a segunda definição parece desatualizada.
- O mesmo glossário descreve um "design retrô" de papel bege; o CLAUDE.md diz que esse sistema foi substituído pelo Tailwind em 2026-09-10. Não confirmei se o visual retrô ainda existe na interface.
