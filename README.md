# Sistema Solar V3 — Three.js + JPL Horizons

Simulador 3D do Sistema Solar com dois níveis complementares: uma experiência visual inspirada em uma malha gravitacional e um modo científico com coordenadas heliocêntricas eclípticas J2000.

## V3

- Integração **NASA/JPL Horizons** sob demanda para o corpo selecionado.
- Proxy Node no servidor para respeitar a política de CORS/fair use do JPL; o navegador não chama a API diretamente.
- Fila de chamadas ao JPL: uma requisição por vez, intervalo mínimo e cache em memória.
- Sol + 8 planetas.
- Lua.
- Luas galileanas de Júpiter: Io, Europa, Ganimedes e Calisto.
- Luas principais de Saturno: Mimas, Encélado, Tétis, Dione, Reia, Titã e Jápeto.
- Cinturão de asteroides procedural com 2.200 corpos visuais.
- Cometas 1P/Halley, Hale-Bopp e NEOWISE, com fallback orbital aproximado e sincronização JPL sob demanda.
- Modo **Viajar para uma data**, com eventos históricos predefinidos.
- Evento de Grande Conjunção Júpiter–Saturno de 2020 incluído como preset.
- Controle de data, velocidade, direção temporal, foco e camadas.
- Modo visual: escala radial comprimida + malha gravitacional conceitual.
- Modo científico: distâncias heliocêntricas lineares em UA e grade J2000.

## Como a integração JPL funciona

A API SSD/Horizons não deve ser embutida diretamente no navegador. Por isso, `server.mjs` expõe `/api/horizons` no mesmo domínio da aplicação e consulta o endpoint oficial do JPL no servidor.

A sincronização é deliberadamente **sob demanda**: selecione um planeta, lua ou cometa e clique em **Sincronizar selecionado**. Para eventos históricos, o simulador viaja para a data, pausa e sincroniza automaticamente o corpo em foco.

O vetor retornado é heliocêntrico, referência eclíptica J2000/ICRF, em UA e UA/dia. O simulador verifica a versão principal da resposta do Horizons antes de aceitar os dados.

> As posições planetárias locais continuam disponíveis como fallback para animação contínua. As luas usam órbitas locais simplificadas entre sincronizações e têm sua separação visual ampliada no modo científico para permanecerem visíveis na escala do Sistema Solar.

## Executar

Requer Node.js 22.12+ — o piso vem do Vite 7 (`^20.19.0 || >=22.12.0`); os scripts `dev`/`start` também dependem de `--env-file-if-exists`, adicionado no 22.9.0.

```bash
npm install
npm run dev
```

O servidor V3 inicia normalmente em `http://localhost:5173` e incorpora o Vite em modo middleware, incluindo o proxy JPL.

### Variáveis de ambiente

Veja `.env.example`. As principais são `PORT` (padrão `5173`) e `HOST` (padrão `127.0.0.1`; use `0.0.0.0` apenas se precisar expor o servidor na rede).

## Testes e validação

```bash
npm test        # testes unitários (Node test runner)
npm run check   # verificação de sintaxe de todos os arquivos-fonte
npm run build   # build de produção
```

### Smoke test da cena 3D

```bash
npx playwright install chromium   # uma vez
npm run test:e2e
```

Sobe o build de produção e dirige um Chromium headless contra a cena real. Cobre: a cena renderizar de fato (e não um canvas vazio), o cinturão de asteroides desenhar 2.200 corpos distribuídos, seleção de corpo, modo científico, redimensionamento, avanço/pausa do tempo, o atalho Esc e o ciclo de perda/restauração do contexto WebGL.

O WebGL roda por SwiftShader (rasterização por software), então os quadros são bem mais lentos que em hardware real — os timeouts da suíte são dimensionados para isso e não refletem a performance da aplicação.

## Produção

```bash
npm run build
npm start
```

`npm start` serve o conteúdo de `dist/` e mantém `/api/horizons` disponível. O servidor aplica rate limiting por IP em `/api/horizons` (identidade baseada na conexão TCP direta — se for colocado atrás de um proxy reverso, ajuste essa lógica antes de confiar em cabeçalhos como `X-Forwarded-For`).

## Atalhos

- **Esc**: oculta/mostra a interface (HUD), útil para capturas de tela limpas da cena 3D.

## Arquivos principais

- `src/astronomy.js`: posições planetárias locais aproximadas baseadas nos elementos publicados pelo JPL.
- `src/local-ephemeris.js`: fallback para satélites, cometas e cinturão de asteroides.
- `src/horizons-client.js`: cliente same-origin do frontend.
- `server.mjs`: proxy controlado para o JPL Horizons e servidor de produção/desenvolvimento.
- `src/data.js`: corpos, IDs do Horizons e eventos históricos.
- `src/sim-math.js`: funções puras de escala/velocidade/distância, testadas isoladamente.
- `src/prng.js`: gerador pseudoaleatório determinístico compartilhado (estrelas e cinturão de asteroides).
- `src/main.js`: cena Three.js e interação.

## Limitações científicas intencionais

- A malha gravitacional é conceitual e não é uma solução de Relatividade Geral.
- Raios de planetas e luas são ampliados para visualização.
- A separação visual das luas é ampliada localmente; o painel de dados mantém as coordenadas/dimensões físicas.
- O cinturão de asteroides é procedural e estatístico, não uma renderização de milhares de efemérides individuais do Horizons.
- Cometas e luas usam fallback aproximado durante animação contínua; a posição do corpo selecionado pode ser substituída por um vetor Horizons na data sincronizada.
- O modelo planetário local converte a data diretamente para Data Juliana em UTC, sem aplicar a correção ΔT (UTC → Terrestrial Time, atualmente ~69s e historicamente variável). O erro é pequeno frente às demais aproximações do modelo, mas existe; a sincronização com o JPL Horizons não tem essa limitação.
