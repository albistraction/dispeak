# Glossário

| Termo | Significado no contexto do Concord |
|---|---|
| **Concord** | Nome do projeto/app (o `README.md` também usa "Concord Chat"). Namespace do backend é `Circulo.Api` (nome legado, não renomear). |
| **Mesh (malha)** | Topologia WebRTC atual: cada participante manda mídia diretamente a todos os demais, sem servidor de mídia central. Upload cresce linearmente com o número de participantes. |
| **SFU** | Servidor que recebe uma cópia WebRTC e encaminha aos espectadores sem recompor/transcodificar a mídia. No Concord, Cloudflare Realtime SFU atende tela/áudio de tela; voz e webcam permanecem mesh. |
| **SFU** | Selective Forwarding Unit — servidor de mídia que receberia 1 upload por participante e replicaria para os demais. **Não implementado** — existe só como plano em `.claude/plans/transmissao-unica-sfu.md`. |
| **Sinalização (signaling)** | Troca de SDP/ICE via WebSocket para negociar as conexões WebRTC. O backend só roteia essas mensagens, nunca vê mídia. |
| **Ticket** | Token de uso único (256 bits, 45s de validade) emitido por `POST /api/calls/{roomId}/signal-ticket`, necessário para abrir o WebSocket de sinalização. |
| **Presença "quente"** | Estado de quem está em voz agora, mantido em memória no backend (`VoiceSignalingRegistry`), atualizado via WebSocket. Diferente da presença "fria" no Postgres (`voice_presence`), que é o fallback entre reinícios. |
| **RoomClientHandle** | Contrato imperativo exposto por `frontend/app/room-client.tsx` via `useImperativeHandle`, usado por `workspace-client.tsx` para controlar microfone, tela, webcam, sync e presença sem re-renderizar. |
| **WireMessage** | Protocolo de mensagens do datachannel `"concord-control"` (votação, playback, anúncio de mídia, sincronia de player) — diferente do protocolo do WebSocket de sinalização (`SignalMessage`). |
| **messageScope** | Prop de `RoomClient` (`"channel"` \| `"direct"`) que decide se o chat renderizado é de uma sala de servidor ou de uma conversa direta — o componente e os endpoints chamados são os mesmos, só a rota muda. |
| **Condutor / seguidor** | Papéis da sessão de player sincronizado. Condutor é quem iniciou (`sync_start`), tem controles reais e emite `sync_state`; seguidores só recebem e corrigem deriva, nunca viram fonte. |
| **RNNoise** | Modelo de supressão de ruído baseado em rede neural, rodando via WebAssembly (`@sapphi-red/web-noise-suppressor`) dentro de um `AudioWorklet`, como parte do pipeline de processamento de microfone. |
| **Perfil de supressão** | `light` \| `balanced` \| `strong` — controla o supressor neural no cliente (nenhum / RNNoise / GTCRN), o filtro nativo do navegador (só `light`) e o gate de voz em AudioWorklet (`balanced` e `strong`). Definido em `frontend/app/voice-settings.ts`. |
| **TURN temporário** | Credenciais de relay TURN emitidas pela Cloudflare com validade curta (`CLOUDFLARE_TURN_TTL_SECONDS`), renovadas antes de expirar, usadas só quando STUN/P2P direto falha (NAT simétrico, CGNAT, firewall). |
| **R2** | Cloudflare R2 — armazenamento de objetos S3-compatível usado para avatares, banners, anexos de chat e figurinhas. Nunca guarda mídia de chamada. |
| **`PublicUser`** | Função que serializa um usuário para resposta de API, escondendo hash/salt/iterações de senha. É o único serializador de usuário usado no backend. |
| **Aprovação** | Fluxo em que um cadastro novo fica `pending` até um administrador aprovar (painel ou link por e-mail). A primeira conta do sistema pula esse fluxo e vira admin automaticamente. |
| **Watch Together** | Sessão sincronizada usando o player oficial (IFrame API) do YouTube, coexistindo com a sincronia de URL de vídeo direto sob o mesmo protocolo (`kind: "video" \| "youtube"`). |
| **vinext** | Framework usado pelo frontend (Vite + React Server Components), análogo em espírito ao Next.js mas mais leve — o app é publicado como Cloudflare Worker via este framework. |
| **Design retrô "Concord interface system"** | O tema visual do app (papel bege, molduras de janela 2000s, evoluindo com mais profundidade/hierarquia moderna). Ver `.claude/docs/design-system.md`. |
