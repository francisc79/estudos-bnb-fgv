# Estudos BNB FGV

App instalável (PWA) de estudos para o concurso do **Banco do Nordeste (BNB)**, banca **FGV**, cargo **Analista Bancário** (nível médio).

## O que tem no app

- **Trilha em 7 fases** que desbloqueiam conforme o avanço (mínimo de 60% nas questões):
  1. SFN, BNB e FNE
  2. Operações de crédito e garantias
  3. Serviços bancários e Pix
  4. Atualidades, LGPD, ética e ASG
  5. Língua Portuguesa estilo FGV
  6. Matemática e Raciocínio Lógico
  7. TI e Competências Digitais
- Cada fase: **3 lições curtas** (resumo, macete e exemplo resolvido), **podcast gravado** com voz de professor e **10 questões inéditas no estilo FGV** (alternativas A–E) com gabarito comentado.
- **Caderno de erros**: questões erradas para refazer até acertar.
- **Simulado final**: 20 questões misturadas, cronometrado, com resultado por matéria.
- Progresso salvo no aparelho (localStorage) e funcionamento **offline** depois da primeira abertura (service worker guarda app e podcasts).

> As questões são inéditas, escritas no estilo e nível da FGV. Não são questões reais de provas passadas.

## Como usar

Abra o link do app no celular e toque em **Instalar app** (ou, no menu do navegador, "Adicionar à tela inicial"). Depois de instalado, funciona como aplicativo e offline.

## Rodar localmente

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

Service worker e instalação exigem HTTPS ou `localhost`.

## Publicar na Vercel

O projeto é estático, sem build. Importe o repositório na Vercel (framework: *Other*) ou rode `vercel --prod` na pasta. O `vercel.json` já cuida dos cabeçalhos do service worker e do manifest.

## Estrutura

- `index.html`, `styles.css`, `app.js` — interface e lógica
- `data.js` — conteúdo (lições e questões)
- `podcasts/` — episódios MP3 por fase
- `icons/` — ícones do app (192 e 512)
- `manifest.webmanifest`, `sw.js` — instalação e offline
