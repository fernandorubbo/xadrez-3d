# Xadrez 3D Temático

Jogo de xadrez 3D para navegador feito em **Three.js + chess.js + Vite**, com temas intercambiáveis, câmera cinematográfica dinâmica nos ataques, som procedural via Web Audio API, 6 níveis de dificuldade graduados, treinador de estratégias e 8 mini-lições interativas.

## Como rodar

```bash
npm install
npm run dev
```

Depois abra `http://127.0.0.1:5173` no navegador.

Para gerar o build de produção:

```bash
npm run build
npm run preview
```

## Jogar no Windows com atualização automática (sem instalar nada)

Não precisa instalar Git, Node.js nem Python no computador do seu pai — só Windows 10/11 com Edge ou Chrome.

1. Baixe o arquivo [`windows/Jogar Xadrez 3D.bat`](windows/Jogar%20Xadrez%203D.bat) (ou a pasta `windows/` inteira) para o PC com Windows.
2. Clique **2 vezes** em **`Jogar Xadrez 3D.bat`**. Na primeira vez ele:
   - Copia os arquivos para `%LOCALAPPDATA%\Xadrez3D` e cria o atalho **Xadrez 3D** com ícone de coroa dourada na **Área de Trabalho**.
   - Verifica e baixa a última versão do jogo direto da release `latest` do GitHub (com barra de progresso).
   - Abre o jogo em janela própria (modo aplicativo do Edge/Chrome, sem barras do navegador).
3. Nas próximas vezes, basta clicar **2 vezes** no ícone **Xadrez 3D** na Área de Trabalho: ele checa se saiu atualização, baixa só se houver versão nova, funciona **até sem internet** (abrindo a última versão salva) e mantém todas as configurações intactas.
4. **Configurações persistentes:** todas as preferências (tema, variante da torre, dificuldade, modo de jogo, ajuda visual, qualidade gráfica, volumes e lições concluídas) são salvas automaticamente no navegador (`localStorage`) **e** espelhadas em `%LOCALAPPDATA%\Xadrez3D\config.json` (sobreviem até se o cache do navegador for limpo).

> **Dica:** você também pode jogar direto pelo navegador sem baixar nada em `https://fernandorubbo.github.io/xadrez-3d/` — a cada `git push` na branch `main`, o workflow `.github/workflows/deploy.yml` publica automaticamente tanto o GitHub Pages quanto o pacote `xadrez-3d-web.zip` na release `latest`.

## Modo Leve (PC antigo / sem GPU)

- **3D Completo (padrão):** usa estátuas volumétricas 360° em `.glb` pintadas à mão (geradas por IA via TRELLIS multi-view) e otimizadas no Blender (malhas decimadas respeitando costuras UV, geometrias/texturas compartilhadas entre peças iguais, rig esquelético de 3–6 ossos e texturas JPEG 1024x1024 — ~5,4–5,6 MB por tema).
- **2.5D Ultraleve (opcional):** em **Configurações → Estilo das peças**, você pode alternar para recortes frente e verso em WebP (~740–776 KB por tema inteiro) caso o computador seja muito antigo e sem GPU.
- **Cenário ao redor (`Completo` / `Só o tabuleiro`):** em **Configurações → Cenário ao redor**, esconde velas, braseiros, colunas, partículas e o fundo panorâmico 360° (sem nem carregar as texturas do cenário) para máxima fluidez em PCs antigos.
- **Resolução 3D (`Auto` / `100%` / `75%` / `55%`):** reduz a resolução interna do canvas 3D para aliviar GPUs integradas ou renderização por software. Em **Auto**, reduz automaticamente no modo **Leve** e mantém nitidez máxima (até 2x) no modo **Alta**.
- **Qualidade gráfica (`Automática` / `Leve` / `Alta`):** detecta automaticamente renderização por software, GPUs integradas antigas ou queda sustentada de FPS e ativa o modo **Leve** (sem sombras dinâmicas, sem luzes pontuais extras, sem `backdrop-filter` na interface e limite suave de ~30 FPS). Todas as opções ficam salvas apenas no computador local, permitindo manter **Alta** em PCs mais potentes.

## Temas incluídos (v2.4)

- **Harry Potter — Xadrez de Bruxo** (*Ordem de Hogwarts* vs. *Legião das Trevas*): Dumbledore, Hermione, Harry, Rony no Bicuço, Torre do Grifo *(ou Rúbeo Hagrid, alternável por tema em Configurações)* e Armadura de Hogwarts vs. Voldemort, Bellatrix, Lúcio Malfoy, Testrálio, Torre de Azkaban e Dementador, em salão gótico 360° com vitrais, estandartes, braseiros e trilha de celesta/cordas.
- **Os Anéis de Poder — Segunda Era** (*Povos Livres* vs. *Forças de Sauron*): Alto-Rei Gil-galad, Galadriel, Celebrimbor, Elendil · Guarda do Mar, Torre-Farol de Númenor e Guarda-Escudo vs. Sauron, A Sacerdotisa das Cinzas, Adar, Cavaleiro de Warg, Barad-dûr e Guerreiro Uruk, em altar panorâmico 360° entre Eregion e Mordor com anel rúnico iluminado e trilha de trompas/coral.
- **O Senhor dos Anéis — A Sociedade do Anel** (*Sociedade do Anel* vs. *Sombras de Mordor*): Gandalf, o Branco, Arwen Undómiel, Aragorn, Frodo no Asfaloth, Minas Tirith *(ou Barbárvore)* e Guarda de Gondor *(ou Samwise com frigideira)* vs. Rei-Bruxo de Angmar, Balrog de Moria, Boca de Sauron, Nazgûl a Cavalo, Torre de Orthanc e Orc de Mordor *(ou Sméagol/Gollum)*, em altar panorâmico 360° entre Minas Tirith/Pelennor e Orthanc sob tempestade, com trilha de flauta pastoral, trompa e coral.

- **Xadrez Clássico — Madeira & Marfim (Ultraleve):** peças Staunton tradicionais em baixa contagem de polígonos (~5.500 triângulos e ~45 draw calls no tabuleiro inteiro, zero texturas pesadas, zero cenário ao redor), capturas diretas sem partículas e cliques suaves de madeira — ideal para PCs antigos sem GPU.
- **Liberação automática de memória:** ao trocar de tema, todas as geometrias, materiais, texturas 1024px, esqueletos e panoramas do tema anterior são descartados da GPU/RAM (`dispose`).

> **Nota:** As imagens conceituais, os panoramas 360° e os modelos 3D `.glb` dos temas de filmes/séries foram gerados com auxílio de IA.

Veja os conceitos completos (30 imagens, matrizes de destruição 6x6 e direção de som) em `concepts/README.md`.
