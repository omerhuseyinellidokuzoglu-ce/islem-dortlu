(function (global) {
  'use strict';

  const PREFS_KEY = 'islem_dortlu_prefs_v1';
  let prefs = { sound: true, haptics: true };
  let hapticsSuppressed = false;
  let ctx = null;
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

  function tone(freq, durSec, type, gainVal, delaySec, endFreq) {
    if (!prefs.sound || !gestureUnlocked) return;
    if (!audioUnlocked) unlockAudio();
    const ac = ensureContext();
    if (!ac) return;
    try {
      const d = delaySec || 0;
      const now = ac.currentTime + d;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq > 0) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + durSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainVal, now + Math.min(0.012, durSec * 0.25));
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
        tone(560, 0.08, 'triangle', 0.07, 0, 740);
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

    cardTap: () => {
      tone(520, 0.055, 'triangle', 0.07, 0, 400);
      vibrate(8);
    },
    parenTap: () => {
      tone(740, 0.065, 'sine', 0.065, 0, 880);
      vibrate(8);
    },
    deleteTap: () => {
      tone(300, 0.05, 'triangle', 0.055, 0, 210);
    },
    error: () => {
      tone(190, 0.09, 'sawtooth', 0.05, 0, 150);
      tone(160, 0.11, 'sawtooth', 0.045, 0.09, 130);
      vibrate([18, 30, 18]);
    },
    claim: () => {
      tone(440, 0.09, 'triangle', 0.09, 0, 523);
      tone(659, 0.14, 'triangle', 0.09, 0.065, 740);
      vibrate(18);
    },
    seal: () => {
      tone(523, 0.11, 'triangle', 0.085, 0);
      tone(659, 0.12, 'triangle', 0.085, 0.06);
      tone(784, 0.18, 'sine', 0.09, 0.12);
      vibrate(24);
    },
    steal: () => {
      tone(294, 0.08, 'sawtooth', 0.06, 0, 440);
      tone(587, 0.11, 'triangle', 0.095, 0.055);
      tone(880, 0.19, 'sine', 0.095, 0.11);
      vibrate([20, 25, 35]);
    },
    earnParen: () => {
      tone(784, 0.08, 'sine', 0.08, 0.12);
      tone(1046, 0.11, 'sine', 0.08, 0.19);
      tone(1318, 0.17, 'sine', 0.075, 0.26);
    },
    swap: () => {
      tone(340, 0.09, 'sine', 0.06, 0, 520);
      tone(420, 0.09, 'sine', 0.05, 0.07, 290);
      vibrate(12);
    },
    tick: (urgent) => {
      tone(urgent ? 880 : 660, 0.045, 'square', urgent ? 0.04 : 0.025, 0);
      if (urgent) vibrate(10);
    },
    timeout: () => {
      tone(392, 0.14, 'sawtooth', 0.06, 0, 311);
      tone(262, 0.24, 'sawtooth', 0.065, 0.15, 196);
      vibrate([40, 40, 40]);
    },
    win: () => {
      tone(523, 0.12, 'triangle', 0.1, 0);
      tone(659, 0.12, 'triangle', 0.1, 0.1);
      tone(784, 0.14, 'triangle', 0.1, 0.2);
      tone(1046, 0.34, 'sine', 0.11, 0.31);
      vibrate([30, 40, 30, 40, 60]);
    },
    draw: () => {
      tone(440, 0.14, 'triangle', 0.08, 0);
      tone(392, 0.2, 'triangle', 0.08, 0.14);
      vibrate(25);
    },
    yourTurn: () => {
      tone(587, 0.08, 'sine', 0.075, 0, 659);
      tone(880, 0.14, 'sine', 0.08, 0.085);
      vibrate(14);
    }
  };

  global.MathGameAudio = AudioApi;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
