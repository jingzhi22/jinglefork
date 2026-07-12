// DVD-logo-style floating icons: each icon drifts at a constant velocity
// and reflects off the viewport edges. Positions are re-clamped on resize.

const ICON_SIZE = 64;
const MIN_SPEED = 0.014;
const MAX_SPEED = 0.036;

class FloatingBoard {
  constructor(stageEl) {
    this.stage = stageEl;
    this.icons = new Map(); // dishId -> { el, x, y, vx, vy }
    this.rafId = null;
    this.audioCtx = null;
    this._onResize = () => this._clampAll();
    window.addEventListener('resize', this._onResize);
  }

  // Lazily created so the AudioContext starts in a user-gesture-friendly state.
  _ensureAudio() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
    return this.audioCtx;
  }

  // A soft, calming "boik" — a short sine blip with a gentle downward pitch glide.
  _playBoik() {
    const ctx = this._ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.12);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.2);
  }

  start() {
    if (this.rafId) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 48); // clamp big jumps (tab backgrounded)
      last = now;
      this._step(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  addDish(dish, onClick) {
    if (this.icons.has(dish.id)) return;

    const el = document.createElement('div');
    el.className = 'float-icon';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', dish.name);

    el.appendChild(makeDishIconEl(dish));

    const label = document.createElement('div');
    label.className = 'dish-label';
    label.textContent = dish.name;
    el.appendChild(label);

    el.addEventListener('click', () => onClick(dish));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') onClick(dish);
    });

    this.stage.appendChild(el);

    const maxX = Math.max(0, window.innerWidth - ICON_SIZE);
    const maxY = Math.max(0, window.innerHeight - ICON_SIZE - 40);
    const x = Math.random() * maxX;
    const y = Math.random() * maxY;
    const angle = Math.random() * Math.PI * 2;
    const speed = MIN_SPEED + Math.random() * (MAX_SPEED - MIN_SPEED);

    const state = {
      el,
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    };
    this._applyTransform(state);
    this.icons.set(dish.id, state);
  }

  updateDishIcon(dish) {
    const state = this.icons.get(dish.id);
    if (!state) return;
    const oldVisual = state.el.querySelector('.dish-icon');
    const newVisual = makeDishIconEl(dish);
    if (oldVisual) state.el.replaceChild(newVisual, oldVisual);
    else state.el.insertBefore(newVisual, state.el.firstChild);
  }

  updateDishLabel(dish) {
    const state = this.icons.get(dish.id);
    if (!state) return;
    const label = state.el.querySelector('.dish-label');
    if (label) label.textContent = dish.name;
    state.el.setAttribute('aria-label', dish.name);
  }

  removeDish(dishId) {
    const state = this.icons.get(dishId);
    if (state) {
      state.el.remove();
      this.icons.delete(dishId);
    }
  }

  clear() {
    for (const state of this.icons.values()) state.el.remove();
    this.icons.clear();
  }

  _step(dt) {
    const maxX = Math.max(0, window.innerWidth - ICON_SIZE);
    const maxY = Math.max(0, window.innerHeight - ICON_SIZE - 40);

    for (const state of this.icons.values()) {
      state.x += state.vx * dt;
      state.y += state.vy * dt;

      let bounced = false;
      if (state.x <= 0) { state.x = 0; state.vx = Math.abs(state.vx); bounced = true; }
      else if (state.x >= maxX) { state.x = maxX; state.vx = -Math.abs(state.vx); bounced = true; }

      if (state.y <= 0) { state.y = 0; state.vy = Math.abs(state.vy); bounced = true; }
      else if (state.y >= maxY) { state.y = maxY; state.vy = -Math.abs(state.vy); bounced = true; }

      if (bounced && !state.atEdge) this._playBoik();
      state.atEdge = bounced;

      this._applyTransform(state);
    }
  }

  _clampAll() {
    const maxX = Math.max(0, window.innerWidth - ICON_SIZE);
    const maxY = Math.max(0, window.innerHeight - ICON_SIZE - 40);
    for (const state of this.icons.values()) {
      state.x = Math.min(state.x, maxX);
      state.y = Math.min(state.y, maxY);
      this._applyTransform(state);
    }
  }

  _applyTransform(state) {
    state.el.style.transform = `translate(${state.x}px, ${state.y}px)`;
  }
}
