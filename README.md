# CÍRCULO_P2P

Sala privada para assistir a uma aba da Paramount+ com um amigo. A mídia, a chamada de voz e o chat usam WebRTC diretamente entre os dois navegadores; o app não recebe a senha da Paramount+ e não salva mensagens.

## O que funciona

- captura de tela em até 1920×1080 e 30 fps;
- opção explícita de incluir ou não o áudio da aba;
- chamada de voz P2P com cancelamento de eco e redução de ruído;
- silenciar/reativar o microfone;
- chat pelo `RTCDataChannel`;
- votação de duas pessoas para pausar;
- pareamento sem banco de sinalização, usando link de convite e código-resposta;
- modo internet com STUN ou modo de rede local sem STUN;
- sem analytics, pixels ou cookies de rastreamento;
- cabeçalhos de privacidade e segurança no Worker.

## Rodar localmente

Requer Node.js 22.13 ou superior.

```bash
npm install
npm run dev
```

Abra `http://localhost:3000`.

## Fluxo entre dois amigos

1. O anfitrião abre a Paramount+ pelo botão do app e faz login no site oficial.
2. Liga o microfone e compartilha a aba, escolhendo se quer incluir o áudio.
3. Gera o convite P2P e envia o link ao amigo.
4. O amigo abre o link, entra na chamada e envia o código-resposta ao anfitrião.
5. O anfitrião cola o código-resposta e conclui a conexão.

O código-resposta é necessário porque não existe um servidor central de sinalização. Assim que o pareamento termina, voz, tela e chat trafegam pelo WebRTC.

## Build e deploy

```bash
npm run build
npm run start
```

O projeto gera um Worker compatível com Cloudflare/Sites em `dist/`. O arquivo `.openai/hosting.json` já contém o projeto de Sites criado para esta aplicação.

Para compartilhar com amigos, publique com HTTPS. Microfone e compartilhamento de tela não funcionam em uma página HTTP remota; `localhost` é a exceção de desenvolvimento.

## Privacidade: limites reais

- WebRTC usa DTLS-SRTP para criptografar a mídia em trânsito.
- No modo internet, o STUN ajuda a atravessar roteadores e vê o endereço IP usado na consulta.
- Os dois participantes podem descobrir os endereços de rede um do outro.
- Sem servidor TURN, algumas redes corporativas, CGNATs ou firewalls podem impedir a conexão.
- DRM da Paramount+ pode produzir tela preta ou remover o áudio capturado. Este projeto não contorna DRM.
- Um endereço `.onion` exige executar o build atrás de um serviço oculto Tor administrado por você. Isso não torna o WebRTC anônimo; para evitar vazamento de IP, desative WebRTC e use outra arquitetura de mídia com relay próprio.

## Escopo atual

O pareamento é individual: um anfitrião e um amigo. Para grupos, é necessário adicionar uma topologia mesh/SFU e um serviço de sinalização. Não coloque credenciais, tokens ou senhas no código-fonte.
