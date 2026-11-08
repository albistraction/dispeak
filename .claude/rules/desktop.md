---
paths:
  - "desktop/**"
  - "frontend/app/concord-desktop.ts"
  - "frontend/app/desktop-capture-*.ts"
---

# Concord Desktop (WPF + WebView2, Windows)

Detalhes: `docs/agent-index/desktop.md` e `desktop/README.md`.

- **DSK-01** o desktop hospeda a web no WebView2; código nativo só faz captura (WASAPI process loopback, Windows Graphics Capture), ponte, bandeja e atualização (Velopack).
- **SEC-06** toda mensagem da página passa por `NativeMessageValidator`; só origens de `TrustedOriginPolicy` usam a ponte. Mensagem nova = validador + teste.
- Contrato da ponte: `desktop/Concord.Desktop/Bridge/NativeMessage.cs` ↔ `frontend/app/concord-desktop.ts`. Mudou um lado, mude o outro e os testes dos dois (`tests/desktop-capture-*.test.mjs`).
- Teste: `dotnet test desktop/Concord.Desktop.Tests` (só Windows; não está no CI).
