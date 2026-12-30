# Sistema Solar V3

**English overview:** An interactive browser-based 3D solar system simulator with time travel, local orbital models and optional JPL Horizons synchronization. See the demo below, or run `npm ci && npm run dev` to explore it locally.

**Demo ao vivo:** https://sistema-solar-ruddy.vercel.app

![Node.js](https://img.shields.io/badge/Node.js-22.12%2B-339933?logo=node.js&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-179.1-000000?logo=three.js&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Testes](https://img.shields.io/badge/Testes-Node.js%20%7C%20Playwright-45ba4b)

Um simulador interativo do Sistema Solar em 3D, criado com Three.js e executado no navegador. Explore o Sol, os oito planetas, 12 luas, o cinturão de asteroides e três cometas em modos visual e científico, viaje no tempo e sincronize posições com as efemérides do JPL Horizons.

## Recursos

- Visualização 3D navegável com zoom, rotação e foco em corpos celestes.
- Escalas visual e científica, com distâncias em unidade astronômica no modo científico.
- Controle de data, velocidade contínua e pausa da simulação.
- Viagem rápida para eventos históricos, como o pouso da Apollo 11 e a Grande Conjunção de 2020.
- Camadas configuráveis para luas, asteroides e cometas.
- Consulta opcional ao JPL Horizons, com cache e fallback para o modelo local.
- Interface adaptada para desktop e dispositivos móveis.

## Demonstração

[![Assistir à demonstração em MP4. Saturno e suas luas no modo visual.](docs/media/demonstracao.jpg)](docs/media/demonstracao.mp4)

Clique na miniatura para assistir ao vídeo de 29 segundos. A gravação mostra a navegação pela cena, o foco em Saturno e suas luas, a troca para o modo científico e a sincronização de Júpiter com o JPL na data da Grande Conjunção de 2020.

## Executar localmente

O projeto requer Node.js 22.12 ou superior e um navegador com WebGL 2. Na raiz do projeto, instale as dependências e inicie o servidor de desenvolvimento.

```bash
npm ci
npm run dev
```

O comando inicia o servidor de desenvolvimento do Vite e o proxy do Horizons na mesma aplicação. Abra [http://127.0.0.1:5173](http://127.0.0.1:5173).

O endereço padrão é definido por `HOST=127.0.0.1` e `PORT=5173`. Para personalizá-lo, crie um arquivo `.env` com base no [exemplo de configuração](.env.example).

## Explorar o simulador

- **Visual** comprime as distâncias ao Sol e usa uma malha gravitacional conceitual.
- **Científico** apresenta distâncias em escala linear, em unidades astronômicas (UA), e uma grade na eclíptica J2000.

Arraste a cena para girar a câmera e use a roda do mouse para aplicar zoom. Clique em **Vista superior** para voltar à visão geral ou use **Focar em** para acompanhar um corpo, consultar suas coordenadas e identificar a fonte dos dados. As opções **Luas**, **Asteroides** e **Cometas** controlam as camadas correspondentes.

Ajuste **Data e hora local** (entre 1600 e 2500) e **Velocidade contínua**. Use **Pausar**, **Retroceder** e **Avançar** para controlar a passagem do tempo.

Selecione um evento histórico e clique em **Viajar para a data**. A cena pausa na data do evento e tenta sincronizar o corpo em foco.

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

O servidor entrega os arquivos gerados em `dist/` e mantém o endpoint `/api/horizons` disponível. O limite de requisições do proxy é calculado pelo IP da conexão TCP. Atrás de um proxy reverso, as requisições encaminhadas podem compartilhar o IP desse proxy.

### Vercel

O repositório também pode ser importado na Vercel como projeto Vite (configuração em `vercel.json`, sem variáveis de ambiente): o build publica `dist/` como site estático e `api/horizons.js` assume o endpoint `/api/horizons` como function serverless, com a mesma validação e o mesmo formato de resposta do `server.mjs`. Nesse modo, o cache de 24 horas é o cache de CDN da Vercel — as consultas são alinhadas ao minuto, a mesma precisão do cache local — e o limite de requisições e o espaçamento das consultas ao JPL são por instância da function, ou seja, aproximados. O plano Hobby da Vercel é restrito a uso pessoal e não comercial.

## Testes e validação

```bash
npm run check                    # verifica a sintaxe dos scripts
npm test                         # roda os testes unitários
npx playwright install chromium  # instala o navegador de teste
npm run test:e2e
```

O teste de ponta a ponta gera o build de produção e verifica a renderização da cena, o cinturão de asteroides, a seleção de corpos, os modos, o controle de tempo, o atalho **Esc**, o redimensionamento e a recuperação do WebGL. O Chromium headless usa SwiftShader para renderizar por software. No Linux, `npx playwright install --with-deps chromium` também instala as bibliotecas de sistema necessárias.

## Estrutura do projeto

- [src/main.js](src/main.js) — cena 3D, animação e interação.
- [src/hud.js](src/hud.js) — interface, controles e atalhos.
- [src/data.js](src/data.js) — corpos celestes e eventos históricos.
- [src/astronomy.js](src/astronomy.js) e [src/local-ephemeris.js](src/local-ephemeris.js) — cálculos e efemérides locais.
- [src/horizons-client.js](src/horizons-client.js) e [server.mjs](server.mjs) — integração com o JPL Horizons.
- [src/sim-math.js](src/sim-math.js) e [src/prng.js](src/prng.js) — escalas, velocidade e geração determinística.
- [tests/e2e/](tests/e2e/) — testes de ponta a ponta com Playwright.

## Arquitetura em alto nível / Architecture overview

```mermaid
flowchart LR
    A[Browser / HUD] --> B[Three.js scene]
    A --> C[Simulation and local ephemerides]
    C --> B
    A --> D[Horizons client]
    D --> E[Application server / cache]
    E --> F[JPL Horizons API]
    D --> C
```

A integração remota é opcional: a simulação mantém o modelo local como fallback. Consulte as limitações científicas descritas acima antes de usar os resultados para aplicações que exigem precisão astronômica.

## Colaboração / Contributing

Relate problemas com a data simulada, o corpo selecionado, o modo de visualização, o navegador e os passos de reprodução. Execute `npm run check`, `npm test` e, para mudanças de interface, `npm run test:e2e` antes de propor alterações. Consulte o licenciamento do repositório antes de redistribuir o código.
