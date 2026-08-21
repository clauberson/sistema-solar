# Sistema Solar em Three.js

Simulação visual inspirada no vídeo de referência enviado: planetas orbitam o Sol sobre uma malha deformada para sugerir, de forma conceitual, um “tecido do espaço-tempo”.

## O que está implementado

- Sol + 8 planetas.
- Órbitas elípticas calculadas com a equação de Kepler.
- Períodos orbitais e excentricidades aproximados dos corpos reais.
- Inclinação orbital aproximada.
- Escala orbital comprimida logaritmicamente para caber na visualização.
- Malha gravitacional dinâmica em shader GLSL.
- Poços gravitacionais móveis dos planetas e poço dominante do Sol.
- Controle de velocidade em dias simulados por segundo.
- Pausar/continuar e reiniciar.
- Vista superior.
- Clique em um planeta para focar a câmera.
- Seletor de foco.
- Alternância de malha, órbitas e nomes.
- Campo estelar procedural, sem imagens externas.
- Layout responsivo.

> A deformação da malha é uma visualização conceitual. Ela não é uma integração numérica da Relatividade Geral e as dimensões dos planetas não estão na mesma escala das distâncias orbitais.

## Executar

Requer Node.js 20+ (recomendado Node 22).

```bash
npm install
npm run dev
```

Abra o endereço exibido pelo Vite, normalmente `http://localhost:5173`.

## Build de produção

```bash
npm run build
npm run preview
```

O build é gerado em `dist/`.

## Arquivos principais

- `src/main.js`: cena Three.js, órbitas, shader da malha, câmera e interação.
- `src/style.css`: interface e responsividade.
- `index.html`: estrutura da aplicação.
