# Sistema Solar V2 — Simulador Astronômico em Three.js

A V2 transforma a visualização original em um pequeno simulador astronômico com **data real**, reprodução do tempo para frente/para trás e dois modos de visualização.

## Modos

### Visual do vídeo

- Mantém a estética da primeira versão.
- Distâncias heliocêntricas são comprimidas logaritmicamente para manter todos os planetas visíveis.
- Malha 3D deformável representa de forma **conceitual** o campo gravitacional.
- As posições angulares dos planetas continuam vindo do cálculo astronômico da data selecionada.

### Científico

- Posições heliocêntricas calculadas em coordenadas eclípticas J2000.
- Distâncias lineares: **1 UA = 5 unidades Three.js**.
- Grade: **1 quadrícula = 1 UA**.
- Órbitas reconstruídas a partir dos elementos keplerianos da época selecionada.
- Exibe distância ao Sol, coordenadas X/Y/Z em UA, semieixo maior, excentricidade e inclinação.
- Os raios dos planetas são propositalmente ampliados para visibilidade; portanto, tamanho do corpo e distância orbital não usam a mesma escala.

## Datas e precisão

A implementação segue as fórmulas e os elementos aproximados publicados pelo **JPL Solar System Dynamics**:

https://ssd.jpl.nasa.gov/planets/approx_pos.html

- **1800–2050:** usa a tabela JPL de curto intervalo, com menor erro nominal.
- Fora de 1800–2050: usa a tabela JPL de longo alcance, válida no material de referência para 3000 a.C.–3000 d.C.
- A interface limita a seleção direta a **1000–3000 d.C.** para manter um fluxo simples no `datetime-local`.
- O cálculo usa UTC como aproximação prática do instante de efeméride. Para alta precisão, observação profissional ou navegação espacial, use JPL Horizons/DE/NAIF SPICE.
- A entrada publicada pelo JPL para a Terra é o **baricentro Terra–Lua (EM Bary)**; nesta aplicação ele é exibido como Terra, diferença irrelevante para a escala visual do simulador, mas documentada aqui por rigor.

## Controles

- Escolher data/hora local.
- `−1 ano`, `−30 d`, `−1 d`, `+1 d`, `+30 d`, `+1 ano`.
- Executar continuamente para frente ou para trás.
- Pausar/continuar.
- Controle logarítmico de velocidade, de frações de dia por segundo até vários anos simulados por segundo.
- Voltar para `Agora`.
- Focar câmera em qualquer planeta.
- Vista superior.
- Mostrar/ocultar órbitas e nomes.
- Malha gravitacional disponível no modo visual.

## Matemática usada

Para cada data:

1. Converte o instante para data Juliana.
2. Calcula séculos julianos desde J2000.0.
3. Atualiza os seis elementos orbitais com as taxas seculares do JPL.
4. Calcula a anomalia média.
5. Resolve a equação de Kepler por Newton-Raphson.
6. Calcula a posição no plano orbital.
7. Rotaciona para coordenadas heliocêntricas eclípticas J2000.
8. Converte as coordenadas para a cena Three.js.

Os termos adicionais da tabela JPL 2b são aplicados a Júpiter, Saturno, Urano e Netuno quando a tabela de longo alcance é usada.

## Executar

Requer Node.js 20+ (Node 22 recomendado).

```bash
npm install
npm run dev
```

Abra o endereço exibido pelo Vite, normalmente `http://localhost:5173`.

## Testes

```bash
npm test
```

Os testes verificam conversão J2000, seleção da tabela de precisão, sanidade das distâncias heliocêntricas e valores finitos para os oito planetas.

## Build de produção

```bash
npm run build
npm run preview
```

## Arquivos principais

- `src/astronomy.js`: coeficientes JPL, data Juliana, equação de Kepler e transformação J2000.
- `src/astronomy.test.js`: testes do núcleo orbital.
- `src/data.js`: metadados visuais dos corpos.
- `src/main.js`: Three.js, modos, câmera, interação e linha do tempo.
- `src/style.css`: interface responsiva.
- `index.html`: estrutura da aplicação.
