(function (global) {
  'use strict';

  const PREFS_KEY = 'islem_dortlu_prefs_v1';
  let prefs = { sound: true, haptics: true };
  let hapticsSuppressed = false;
  let ctx = null;
  let noiseBuf = null;
  let gestureUnlocked = false;
  let audioUnlocked = false;
  let idleSuspendTimer = null;

  function loadPrefs() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.sound === 'boolean') prefs.sound = parsed.sound;
          if (typeof parsed.haptics === 'boolean') prefs.haptics = parsed.haptics;
        }
      }
    } catch (e) {
      // Restricted WebView / file:// storage fallback keeps in-memory defaults
    }
  }

  function savePrefs() {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      }
    } catch (e) {
      // Ignore storage quota / security errors
    }
  }

  function clearIdleSuspendTimer() {
    if (idleSuspendTimer !== null) {
      clearTimeout(idleSuspendTimer);
      idleSuspendTimer = null;
    }
  }

  function scheduleIdleSuspend(ms) {
    clearIdleSuspendTimer();
    idleSuspendTimer = setTimeout(() => {
      idleSuspendTimer = null;
      suspendContext();
    }, Math.max(500, ms));
  }

  function suspendContext() {
    clearIdleSuspendTimer();
    if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      try {
        const p = ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) {}
    }
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        ctx = new AudioCtx();
        noiseBuf = null;
      } catch (e) {
        return null;
      }
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) {}
    }
    return ctx;
  }

  function ensureNoiseBuffer(ac) {
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    try {
      const len = Math.max(1, Math.floor((ac.sampleRate || 44100) * 0.25));
      const buf = ac.createBuffer(1, len, ac.sampleRate || 44100);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      noiseBuf = buf;
      return buf;
    } catch (e) {
      return null;
    }
  }

  function unlockAudio() {
    if (audioUnlocked || !prefs.sound) return;
    audioUnlocked = true;
    const ac = ensureContext();
    if (!ac) return;
    try {
      const buf = ac.createBuffer(1, 1, ac.sampleRate || 22050);
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(ac.destination);
      src.start(0);
      scheduleIdleSuspend(2500);
    } catch (e) {}
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onFirstGesture = () => {
      gestureUnlocked = true;
      if (prefs.sound) unlockAudio();
      document.removeEventListener('pointerdown', onFirstGesture, true);
      document.removeEventListener('keydown', onFirstGesture, true);
    };
    document.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    document.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
  }

  function vibrate(pattern) {
    if (!prefs.haptics || hapticsSuppressed || !gestureUnlocked) return;
    try {
      const capHaptics = global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.Haptics;
      if (capHaptics && typeof capHaptics.impact === 'function') {
        const style = Array.isArray(pattern) ? 'MEDIUM' : 'LIGHT';
        const p = capHaptics.impact({ style });
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return;
      }
    } catch (e) {}
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate(pattern);
    } catch (e) {}
  }

  function warmTone(freq, durSec, type, gainVal, delaySec, endFreq, attackSec) {
    if (!prefs.sound || !gestureUnlocked) return;
    if (!audioUnlocked) unlockAudio();
    const ac = ensureContext();
    if (!ac) return;
    try {
      const d = delaySec || 0;
      const now = ac.currentTime + d;
      const atk = Math.min(attackSec || 0.008, durSec * 0.35);
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq > 0) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + durSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainVal, now + atk);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.onended = () => {
        try { osc.disconnect(); } catch (e) {}
        try { gain.disconnect(); } catch (e) {}
      };
      osc.start(now);
      osc.stop(now + durSec + 0.02);
      scheduleIdleSuspend(Math.ceil((d + durSec) * 1000) + 2500);
    } catch (e) {}
  }

  function noiseBurst(durSec, filterType, freqHz, q, gainVal, delaySec, endFreqHz) {
    if (!prefs.sound || !gestureUnlocked) return;
    if (!audioUnlocked) unlockAudio();
    const ac = ensureContext();
    if (!ac) return;
    const buf = ensureNoiseBuffer(ac);
    if (!buf) return;
    try {
      const d = delaySec || 0;
      const now = ac.currentTime + d;
      const src = ac.createBufferSource();
      src.buffer = buf;
      const filter = ac.createBiquadFilter();
      filter.type = filterType || 'bandpass';
      filter.frequency.setValueAtTime(freqHz, now);
      if (endFreqHz && endFreqHz > 0) {
        filter.frequency.exponentialRampToValueAtTime(endFreqHz, now + durSec);
      }
      filter.Q.setValueAtTime(q || 1.5, now);
      const gain = ac.createGain();
      const atk = Math.min(0.003, durSec * 0.25);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainVal, now + atk);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      src.onended = () => {
        try { src.disconnect(); } catch (e) {}
        try { filter.disconnect(); } catch (e) {}
        try { gain.disconnect(); } catch (e) {}
      };
      src.start(now);
      src.stop(now + Math.min(0.24, durSec + 0.015));
      scheduleIdleSuspend(Math.ceil((d + durSec) * 1000) + 2500);
    } catch (e) {}
  }

  loadPrefs();

  const AudioApi = {
    isSoundEnabled: () => prefs.sound,
    setSoundEnabled: (enabled) => {
      prefs.sound = Boolean(enabled);
      savePrefs();
      if (!prefs.sound) suspendContext();
      else if (gestureUnlocked) unlockAudio();
    },
    toggleSound: () => {
      prefs.sound = !prefs.sound;
      savePrefs();
      if (prefs.sound) {
        gestureUnlocked = true;
        unlockAudio();
        noiseBurst(0.016, 'bandpass', 2400, 2.2, 0.045, 0);
        warmTone(659, 0.09, 'sine', 0.06, 0, 880, 0.005);
      } else {
        suspendContext();
      }
      return prefs.sound;
    },
    isHapticsEnabled: () => prefs.haptics,
    setHapticsEnabled: (enabled) => {
      prefs.haptics = Boolean(enabled);
      savePrefs();
    },
    setHapticsSuppressed: (flag) => {
      hapticsSuppressed = Boolean(flag);
    },
    suspend: suspendContext,

    // Crisp linen card tap
    cardTap: () => {
      noiseBurst(0.018, 'highpass', 2600, 0.8, 0.06, 0);
      warmTone(210, 0.028, 'sine', 0.055, 0, 130, 0.003);
      vibrate(8);
    },
    // Delicate antique brass click
    parenTap: () => {
      noiseBurst(0.014, 'bandpass', 3400, 3.0, 0.045, 0);
      warmTone(1175, 0.065, 'sine', 0.045, 0, 0, 0.003);
      warmTone(1760, 0.055, 'sine', 0.02, 0, 0, 0.003);
      vibrate(8);
    },
    // Soft card slide-back
    deleteTap: () => {
      noiseBurst(0.024, 'bandpass', 1350, 1.2, 0.045, 0, 900);
      warmTone(260, 0.042, 'triangle', 0.045, 0, 170, 0.004);
    },
    // Tactile double muted wooden knock (locked tile)
    error: () => {
      noiseBurst(0.016, 'bandpass', 620, 1.8, 0.045, 0);
      warmTone(170, 0.055, 'sine', 0.08, 0, 115, 0.004);
      noiseBurst(0.016, 'bandpass', 540, 1.8, 0.04, 0.08);
      warmTone(135, 0.065, 'sine', 0.075, 0.08, 95, 0.004);
      vibrate([18, 30, 18]);
    },
    // Ceramic tile placed on walnut board
    claim: () => {
      noiseBurst(0.018, 'bandpass', 1850, 2.2, 0.09, 0);
      warmTone(235, 0.055, 'sine', 0.11, 0, 125, 0.003);
      warmTone(659, 0.11, 'sine', 0.05, 0.018, 0, 0.005);
      warmTone(988, 0.1, 'sine', 0.025, 0.018, 0, 0.005);
      vibrate(18);
    },
    // Ceramic clack + metallic brass lock resonance
    seal: () => {
      noiseBurst(0.018, 'bandpass', 1950, 2.4, 0.085, 0);
      warmTone(220, 0.058, 'sine', 0.1, 0, 118, 0.003);
      warmTone(523, 0.13, 'triangle', 0.055, 0, 0, 0.006);
      warmTone(784, 0.15, 'sine', 0.06, 0.045, 0, 0.006);
      warmTone(1046, 0.2, 'sine', 0.05, 0.095, 0, 0.006);
      vibrate(24);
    },
    // Crisp tile flip & brass capture triad
    steal: () => {
      noiseBurst(0.016, 'bandpass', 2100, 2.4, 0.095, 0);
      warmTone(180, 0.052, 'sine', 0.11, 0, 95, 0.003);
      noiseBurst(0.014, 'bandpass', 2600, 2.6, 0.065, 0.045);
      warmTone(392, 0.11, 'triangle', 0.06, 0.03, 0, 0.005);
      warmTone(784, 0.1, 'sine', 0.025, 0.03, 0, 0.005);
      warmTone(587, 0.13, 'triangle', 0.065, 0.085, 0, 0.005);
      warmTone(1174, 0.11, 'sine', 0.024, 0.085, 0, 0.005);
      warmTone(880, 0.21, 'sine', 0.075, 0.145, 0, 0.006);
      vibrate([20, 25, 35]);
    },
    // Joyful delicate brass bell arpeggio
    earnParen: () => {
      warmTone(784, 0.11, 'sine', 0.055, 0.12, 0, 0.005);
      warmTone(1046, 0.13, 'sine', 0.055, 0.175, 0, 0.005);
      warmTone(1318, 0.15, 'sine', 0.052, 0.23, 0, 0.005);
      warmTone(1568, 0.22, 'sine', 0.045, 0.285, 0, 0.006);
    },
    // Authentic 3-card riffle/slide
    swap: () => {
      noiseBurst(0.026, 'bandpass', 2400, 1.4, 0.055, 0, 1900);
      noiseBurst(0.026, 'bandpass', 3100, 1.5, 0.052, 0.042, 2300);
      noiseBurst(0.026, 'bandpass', 2700, 1.4, 0.05, 0.086, 1800);
      warmTone(175, 0.04, 'sine', 0.05, 0.09, 110, 0.004);
      vibrate(12);
    },
    // Mechanical pocket-watch click
    tick: (urgent) => {
      noiseBurst(0.01, 'bandpass', 2900, 4.0, urgent ? 0.07 : 0.045, 0);
      if (urgent) {
        warmTone(988, 0.035, 'sine', 0.035, 0, 0, 0.003);
        vibrate(10);
      }
    },
    // Warm descending wooden marimba
    timeout: () => {
      noiseBurst(0.016, 'bandpass', 900, 1.6, 0.045, 0);
      warmTone(392, 0.14, 'triangle', 0.075, 0, 330, 0.005);
      warmTone(262, 0.24, 'triangle', 0.08, 0.14, 196, 0.006);
      vibrate([40, 40, 40]);
    },
    // Warm tabletop marimba + brass celebratory chord
    win: () => {
      warmTone(523, 0.14, 'triangle', 0.075, 0, 0, 0.006);
      warmTone(1046, 0.12, 'sine', 0.025, 0, 0, 0.006);
      warmTone(659, 0.15, 'triangle', 0.075, 0.095, 0, 0.006);
      warmTone(1318, 0.13, 'sine', 0.024, 0.095, 0, 0.006);
      warmTone(784, 0.17, 'triangle', 0.08, 0.19, 0, 0.006);
      warmTone(1568, 0.15, 'sine', 0.024, 0.19, 0, 0.006);
      warmTone(1046, 0.38, 'sine', 0.09, 0.295, 0, 0.008);
      warmTone(784, 0.34, 'sine', 0.04, 0.295, 0, 0.008);
      vibrate([30, 40, 30, 40, 60]);
    },
    // Balanced gentle wooden two-note
    draw: () => {
      noiseBurst(0.014, 'bandpass', 1100, 1.8, 0.035, 0);
      warmTone(440, 0.15, 'triangle', 0.07, 0, 0, 0.006);
      warmTone(392, 0.22, 'triangle', 0.068, 0.14, 0, 0.006);
      vibrate(25);
    },
    // Soft double ceramic chime
    yourTurn: () => {
      noiseBurst(0.012, 'bandpass', 2200, 2.5, 0.03, 0);
      warmTone(659, 0.1, 'sine', 0.065, 0, 0, 0.005);
      warmTone(880, 0.17, 'sine', 0.07, 0.085, 0, 0.005);
      vibrate(14);
    }
  };

  global.MathGameAudio = AudioApi;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
