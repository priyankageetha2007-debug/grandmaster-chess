/**
 * Synthesized Web Audio sound effects for chess events (no external audio assets required).
 */
class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  _getContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _playTone(freq, duration, type = 'sine', gainPeak = 0.08, delay = 0) {
    const ctx = this._getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playMove() {
    this._playTone(260, 0.075, 'triangle', 0.09);
  }

  playCapture() {
    this._playTone(190, 0.09, 'sawtooth', 0.08);
    this._playTone(130, 0.08, 'triangle', 0.07, 0.02);
  }

  playCastle() {
    this._playTone(240, 0.06, 'triangle', 0.08);
    this._playTone(320, 0.07, 'triangle', 0.08, 0.07);
  }

  playCheck() {
    this._playTone(520, 0.12, 'sine', 0.1);
    this._playTone(660, 0.14, 'sine', 0.09, 0.06);
  }

  playPromote() {
    this._playTone(392, 0.08, 'sine', 0.08);
    this._playTone(523.25, 0.1, 'sine', 0.09, 0.07);
    this._playTone(659.25, 0.14, 'sine', 0.09, 0.14);
  }

  playGameOver() {
    this._playTone(440, 0.14, 'triangle', 0.09);
    this._playTone(349.23, 0.16, 'triangle', 0.09, 0.12);
    this._playTone(293.66, 0.24, 'triangle', 0.1, 0.24);
  }
}

export const soundFX = new SoundManager();
