# Sistema Solar V3

Simulador 3D em Three.js para explorar o Sol, os oito planetas, 12 luas, o cinturão de asteroides e os cometas Halley, Hale-Bopp e NEOWISE. A simulação inclui viagens a eventos históricos e consulta de efemérides do JPL Horizons sob demanda.

## Demonstração

[![Assistir à demonstração em MP4. Saturno e suas luas no modo visual.](docs/media/demonstracao.jpg)](docs/media/demonstracao.mp4)

Clique na miniatura para assistir ao vídeo de 29 segundos. A gravação mostra a navegação pela cena, o foco em Saturno e suas luas, a troca para o modo científico e a sincronização de Júpiter com o JPL na data da Grande Conjunção de 2020.

## Executar localmente

O projeto requer Node.js 22.12 ou superior e um navegador com WebGL 2. Na raiz do projeto, instale as dependências e inicie o servidor de desenvolvimento.

```bash
npm ci
npm run dev
```

O comando inicia o Vite e o proxy do Horizons no mesmo servidor. Abra [http://127.0.0.1:5173](http://127.0.0.1:5173).

O endereço padrão é definido por `HOST=127.0.0.1` e `PORT=5173`. Para personalizá-lo, crie um arquivo `.env` com base no [exemplo de configuração](.env.example).

## Explorar o simulador

- **Visual do vídeo** comprime as distâncias ao Sol e usa uma malha gravitacional conceitual.
- **Científico** usa distâncias ao Sol em escala linear, em unidades astronômicas (UA), e uma grade na eclíptica J2000.

Arraste a cena para girar a câmera, use a roda do mouse para aplicar zoom ou clique em **Vista superior** para voltar à visão geral. Use **Focar em** para acompanhar um corpo e ler suas coordenadas e a fonte dos dados. As opções **Luas**, **Asteroides** e **Cometas** ativam essas camadas.

Ajuste **Data e hora local** (entre 1600 e 2500) e **Velocidade contínua**. Use **Pausar**, **Retroceder** e **Avançar** para controlar a passagem do tempo.

Selecione um evento como o pouso da Apollo 11 e clique em **Viajar para a data**. A cena pausa na data do evento e tenta sincronizar o corpo em foco.

Pressione **Esc** para ocultar ou exibir a interface e os nomes na cena.

## Efemérides do JPL Horizons

Selecione um corpo compatível e clique em **Sincronizar selecionado** para consultar a posição na data da simulação. A sincronização requer acesso à internet no servidor. Se a consulta falhar, a cena continua usando o modelo local.

O navegador chama `/api/horizons` no servidor da aplicação. O proxy envia uma consulta por vez ao JPL, aplica um intervalo mínimo, mantém um cache em memória e valida a versão principal da resposta. Os vetores heliocêntricos usam a eclíptica J2000 (ICRF), com posição em UA e velocidade em UA/dia. [Documentação da API Horizons](https://ssd-api.jpl.nasa.gov/doc/horizons.html)

### Limitações do modelo

- A malha gravitacional é ilustrativa. Os raios dos corpos e as separações entre planetas e luas são ampliados na cena, enquanto o painel mostra as coordenadas antes da ampliação.
- O cinturão de asteroides é gerado de forma procedural, com 2.200 pontos. Luas e cometas seguem órbitas simplificadas quando não há um vetor sincronizado para a data.
- O modelo planetário local usa os elementos de menor erro nominal entre 1800 e 2050 e a tabela de longo alcance nas demais datas. O cálculo usa a data juliana em UTC como aproximação da data juliana em Tempo Dinâmico Baricêntrico (TDB). [Tabelas e erros nominais do JPL](https://ssd.jpl.nasa.gov/planets/approx_pos.html)

## Produção

```bash
npm run build
npm start
```

O servidor entrega os arquivos de `dist/` e mantém `/api/horizons` disponível. O limite de requisições do proxy do Horizons é calculado pelo IP da conexão TCP. Atrás de um proxy reverso, as requisições encaminhadas compartilham o IP desse proxy.

## Testes e validação

```bash
npm run check                    # verifica a sintaxe dos scripts
npm test                         # roda os testes unitários
npx playwright install chromium  # instala o navegador de teste
npm run test:e2e
```

O teste de ponta a ponta gera o build de produção e verifica a renderização da cena, o cinturão de asteroides, a seleção de corpos, os modos, o controle de tempo, o atalho **Esc**, o redimensionamento e a recuperação do WebGL. O Chromium headless usa SwiftShader para renderizar por software. No Linux, `npx playwright install --with-deps chromium` também instala as bibliotecas de sistema necessárias.

## Arquivos principais

- Cena e interface em [src/main.js](src/main.js) e [src/hud.js](src/hud.js).
- Corpos e eventos históricos em [src/data.js](src/data.js).
- Posições locais em [src/astronomy.js](src/astronomy.js) e [src/local-ephemeris.js](src/local-ephemeris.js).
- Escalas, velocidade e aleatoriedade determinística em [src/sim-math.js](src/sim-math.js) e [src/prng.js](src/prng.js).
- Cliente e proxy do Horizons em [src/horizons-client.js](src/horizons-client.js) e [server.mjs](server.mjs).
