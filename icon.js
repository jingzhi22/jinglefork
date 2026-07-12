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

// Keyword -> emoji lookup for common foods. Matched against the dish name
// (longest keyword wins) so e.g. "Grandma's Fried Rice" hits "fried rice"
// before the more generic "rice". Used to pick a recognizable icon before
// falling back to the abstract generated pixel pattern.
const FOOD_EMOJI = {
  'fried rice': '🍚', 'rice': '🍚', 'sushi': '🍣', 'sashimi': '🍣',
  'ramen': '🍜', 'noodle': '🍜', 'pho': '🍜', 'udon': '🍜',
  'spaghetti': '🍝', 'pasta': '🍝', 'lasagna': '🍝',
  'pizza': '🍕', 'burger': '🍔', 'hamburger': '🍔', 'cheeseburger': '🍔',
  'hot dog': '🌭', 'hotdog': '🌭', 'sandwich': '🥪', 'sub': '🥪',
  'taco': '🌮', 'burrito': '🌯', 'quesadilla': '🧀',
  'dumpling': '🥟', 'gyoza': '🥟', 'wonton': '🥟', 'bao': '🥟',
  'curry': '🍛', 'stew': '🍲', 'hot pot': '🍲', 'hotpot': '🍲', 'soup': '🍜',
  'salad': '🥗',
  'steak': '🥩', 'beef': '🥩', 'meat': '🥩', 'bacon': '🥓',
  'chicken': '🍗', 'drumstick': '🍗', 'wing': '🍗', 'turkey': '🦃',
  'fish': '🐟', 'salmon': '🐟', 'seafood': '🦐', 'shrimp': '🦐', 'prawn': '🦐',
  'crab': '🦀', 'lobster': '🦞', 'squid': '🦑', 'oyster': '🦪',
  'fried egg': '🍳', 'omelette': '🍳', 'omelet': '🍳', 'egg': '🥚',
  'bread': '🍞', 'toast': '🍞', 'baguette': '🥖', 'croissant': '🥐',
  'bagel': '🥯', 'pretzel': '🥨', 'pancake': '🥞', 'waffle': '🧇',
  'cheese': '🧀', 'butter': '🧈',
  'fries': '🍟', 'chips': '🍟', 'popcorn': '🍿',
  'birthday cake': '🎂', 'cake': '🍰', 'cupcake': '🧁',
  'pie': '🥧', 'donut': '🍩', 'doughnut': '🍩', 'cookie': '🍪',
  'chocolate': '🍫', 'candy': '🍬', 'lollipop': '🍭', 'honey': '🍯',
  'ice cream': '🍨', 'icecream': '🍨', 'gelato': '🍨', 'popsicle': '🍦',
  'apple': '🍎', 'pear': '🍐', 'orange': '🍊', 'tangerine': '🍊',
  'lemon': '🍋', 'banana': '🍌', 'watermelon': '🍉', 'grape': '🍇',
  'strawberry': '🍓', 'blueberry': '🫐', 'cherry': '🍒', 'peach': '🍑',
  'mango': '🥭', 'pineapple': '🍍', 'coconut': '🥥', 'kiwi': '🥝',
  'tomato': '🍅', 'avocado': '🥑', 'eggplant': '🍆', 'potato': '🥔',
  'carrot': '🥕', 'corn': '🌽', 'pepper': '🌶️', 'cucumber': '🥒',
  'broccoli': '🥦', 'garlic': '🧄', 'onion': '🧅', 'mushroom': '🍄',
  'peanut': '🥜', 'nut': '🌰', 'bean': '🫘', 'tofu': '🧊',
  'milk tea': '🧋', 'coffee': '☕', 'tea': '🍵', 'boba': '🧋',
  'juice': '🧃', 'milk': '🥛', 'beer': '🍺', 'wine': '🍷',
  'cocktail': '🍸', 'smoothie': '🥤', 'soda': '🥤',
  'meatball': '🍡', 'skewer': '🍢', 'kebab': '🍢', 'satay': '🍢',
  'onigiri': '🍙', 'bento': '🍱', 'tempura': '🍤',
};

// Longest keyword first so more specific phrases (e.g. "fried rice") beat
// shorter substrings (e.g. "rice") when both appear in the dish name.
const FOOD_EMOJI_KEYS = Object.keys(FOOD_EMOJI).sort((a, b) => b.length - a.length);

function matchFoodEmoji(name) {
  const lower = (name || '').toLowerCase();
  for (const key of FOOD_EMOJI_KEYS) {
    if (lower.includes(key)) return FOOD_EMOJI[key];
  }
  return null;
}

function drawEmojiIcon(canvas, emoji) {
  const SIZE = 64;
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas.classList.add('dish-icon-emoji');
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, SIZE, SIZE);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '40px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText(emoji, SIZE / 2, SIZE / 2 + 4);

  return canvas;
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

// Builds the visual element for a dish: an uploaded 64x64 photo if the dish
// has one, otherwise a matching food emoji icon if the name matches a known
// keyword, otherwise the deterministic generated pattern.
// eslint-disable-next-line no-unused-vars
function makeDishIconEl(dish) {
  let el;
  if (dish && dish.icon) {
    const img = document.createElement('img');
    img.className = 'dish-icon dish-icon-photo';
    img.src = dish.icon;
    img.alt = dish.name || '';
    el = img;
  } else {
    const canvas = document.createElement('canvas');
    canvas.className = 'dish-icon';
    const emoji = matchFoodEmoji(dish && dish.name);
    el = emoji ? drawEmojiIcon(canvas, emoji) : (drawDishIcon(canvas, dish && dish.name), canvas);
  }
  if (dish && !dish.cooked_before) el.classList.add('dish-icon-uncooked');
  return el;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function loadImageEl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

// Reads an image file, center-crops it to a square, and downscales it to
// a 64x64 JPEG data URL — the same "profile picture" pattern, but for dishes.
// eslint-disable-next-line no-unused-vars
async function fileToDishIcon(file) {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImageEl(dataUrl);

  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, 64, 64);

  return canvas.toDataURL('image/jpeg', 0.85);
}
