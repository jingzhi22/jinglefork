// Deterministic placeholder icon generator.
// Hashes a dish name into a seed, then draws a small mirrored pixel-art
// pattern on a canvas. Same name always produces the same icon.
// This module is the natural hook point for swapping in real
// Claude-generated icons later (keyed by dish_id).

const ICON_PALETTE = [
  ['#e0762f', '#b4551a'], // pumpkin
  ['#5b8c3a', '#3f6829'], // leaf
  ['#e0b23a', '#a8791c'], // wheat
  ['#c85a5a', '#8f3535'], // tomato
  ['#5a8fc8', '#33608f'], // blueberry
  ['#c85ab0', '#8f3579'], // beet
  ['#6bbf9a', '#3f8f6b'], // mint
];

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Simple seeded PRNG (mulberry32)
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRID = 8; // 8x8 grid, mirrored horizontally -> effectively 4x8 unique cells

function drawDishIcon(canvas, name) {
  const seed = hashString(name || 'dish');
  const rand = mulberry32(seed);
  const [fg, bg] = ICON_PALETTE[seed % ICON_PALETTE.length];

  const ctx = canvas.getContext('2d');
  canvas.width = GRID;
  canvas.height = GRID;
  ctx.imageSmoothingEnabled = false;

  // background
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, GRID, GRID);

  const half = GRID / 2;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < half; x++) {
      if (rand() > 0.55) {
        ctx.fillStyle = rand() > 0.25 ? fg : bg;
        ctx.fillRect(x, y, 1, 1);
        ctx.fillRect(GRID - 1 - x, y, 1, 1); // mirror
      }
    }
  }

  return canvas;
}

// eslint-disable-next-line no-unused-vars
function makeDishIconCanvas(name) {
  const canvas = document.createElement('canvas');
  drawDishIcon(canvas, name);
  return canvas;
}
