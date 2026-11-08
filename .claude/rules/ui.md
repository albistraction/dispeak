---
paths:
  - "frontend/app/**/*.tsx"
  - "frontend/app/globals.css"
  - "frontend/app/ui/**"
---

# Interface

Fonte: `.claude/docs/design-system.md` (tokens, régua do shell e dos modais,
toast, ícones, checklist). Leia a seção da superfície que vai tocar, não o
arquivo inteiro.

- **UI-01** utilitários Tailwind com os tokens de `frontend/app/globals.css`; nada de cor stock (`emerald-400` etc.) onde há token; nada de CSS solto.
- **UI-02** botão, diálogo, campo, avatar, badge, toast e tooltip vêm de `frontend/app/ui/` (`frontend/app/ui/index.ts`).
- **UI-03** ícones só de `@remixicon/react`, variante `Ri*Fill` por padrão.
- **UI-04** claro **e** escuro, também no WebView2; nenhuma superfície fixa em um tema.
- **UI-05** cumpra a "Governança visual permanente" e o "Checklist para UI nova" do design system.
- **UI-06** texto em pt-BR acentuado.
- **UI-07** `jsx-a11y` limpo.
- **UI-08** estrutura de comunidade sim; código, assets, fonte ou cor de marca de outro produto não (o verificador barra a cor e a fonte conhecidas).

Animação ou efeito visual: baseie no assunto da funcionalidade, não em clichê
genérico (portal, anel girando, confete).
