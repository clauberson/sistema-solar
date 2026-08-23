// Park-Miller / Lehmer minimal-standard LCG. Deterministic and seedable so
// the star field and asteroid belt are reproducible across reloads.
export function seededRandom(seedStart = 71337) {
  let seed = seedStart;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
