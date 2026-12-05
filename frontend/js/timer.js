/**
 * Dual-player chess clock manager supporting unlimited time or base + increment (in seconds).
 */
export class ChessTimer {
  constructor({ onTick, onTimeout }) {
    this.onTick = onTick;
    this.onTimeout = onTimeout;

    this.baseSeconds = 600;
    this.incrementSeconds = 0;
    this.times = { w: 600, b: 600 };
    this.activeColor = null;
    this.running = false;
    this._intervalId = null;
    this._lastTickMs = 0;
  }

  configure(controlValue) {
    const raw = String(controlValue || '0');
    const [basePart, incPart] = raw.split('+');
    this.baseSeconds = Math.max(0, Number(basePart) || 0);
    this.incrementSeconds = Math.max(0, Number(incPart) || 0);
    this.reset();
  }

  isUnlimited() {
    return this.baseSeconds <= 0;
  }

  reset() {
    this.stop();
    this.times = {
      w: this.baseSeconds,
      b: this.baseSeconds,
    };
    this.activeColor = null;
    this.onTick(this.times, null);
  }

  start(color = 'w') {
    this.activeColor = color;
    if (this.isUnlimited()) {
      this.onTick(this.times, this.activeColor);
      return;
    }
    this.running = true;
    this._lastTickMs = Date.now();
    this._clearInterval();
    this._intervalId = window.setInterval(() => this._tick(), 200);
    this.onTick(this.times, this.activeColor);
  }

  switchTurn(nextColor, applyIncrementToColor = null) {
    if (!this.isUnlimited() && applyIncrementToColor && this.running) {
      this.times[applyIncrementToColor] += this.incrementSeconds;
    }
    this.activeColor = nextColor;
    if (!this.running && !this.isUnlimited()) {
      this.start(nextColor);
      return;
    }
    this._lastTickMs = Date.now();
    this.onTick(this.times, this.activeColor);
  }

  stop() {
    this.running = false;
    this._clearInterval();
    this.onTick(this.times, this.activeColor);
  }

  _clearInterval() {
    if (this._intervalId !== null) {
      window.clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  _tick() {
    if (!this.running || !this.activeColor || this.isUnlimited()) return;

    const now = Date.now();
    const elapsedSec = (now - this._lastTickMs) / 1000;
    this._lastTickMs = now;

    this.times[this.activeColor] = Math.max(0, this.times[this.activeColor] - elapsedSec);
    this.onTick(this.times, this.activeColor);

    if (this.times[this.activeColor] <= 0) {
      const flaggedColor = this.activeColor;
      this.stop();
      this.onTimeout(flaggedColor);
    }
  }

  static formatTime(seconds, unlimited = false) {
    if (unlimited) return '∞';
    const clamped = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
