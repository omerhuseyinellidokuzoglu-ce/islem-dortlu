(function (global) {
  'use strict';

  // Simulation-verified board target sets (mixed composites + strategic primes)
  // 8×8: 32 numbers (6 primes + 26 composites) × 2 copies = 64 cells
  const BOARD_NUMBERS_8 = [
    6, 8, 9, 10, 11, 12, 13, 14,
    15, 16, 17, 18, 19, 20, 21, 23,
    24, 25, 27, 28, 29, 30, 32, 35,
    36, 40, 42, 45, 48, 54, 60, 72
  ];

  // 10×10: 50 numbers (8 primes + 42 composites) × 2 copies = 100 cells
  const BOARD_NUMBERS_10 = [
    4, 6, 8, 9, 10, 11, 12, 13, 14, 15,
    16, 17, 18, 19, 20, 21, 23, 24, 25, 27,
    28, 29, 30, 31, 32, 35, 36, 37, 40, 42,
    44, 45, 48, 49, 50, 54, 56, 60, 63, 64,
    66, 70, 72, 80, 81, 84, 90, 96, 100, 120
  ];

  const TARGET_SET_8 = new Set(BOARD_NUMBERS_8);
  const TARGET_SET_10 = new Set(BOARD_NUMBERS_10);

  function getBoardTargetSet(size) {
    return size === 8 ? TARGET_SET_8 : TARGET_SET_10;
  }

  const NUMBER_DECK_SPEC = {
    1: 3, 2: 7, 3: 7, 4: 7, 5: 7,
    6: 7, 7: 6, 8: 6, 9: 6, 10: 4
  };

  // Matched to the 8-prime board by simulation (+13, -10, ×12, ÷5 = 40 cards)
  const OPERATOR_DECK_SPEC = {
    '+': 13,
    '-': 10,
    '*': 12,
    '/': 5
  };

  const HAND_NUMBER_COUNT = 5;
  const HAND_OPERATOR_COUNT = 3;
  const INITIAL_PARENS = 3;
  const MAX_PARENS = 3;
  const INITIAL_FAST_SWAPS = 2;
  const MAX_FREE_REDRAWS_PER_TURN = 3;
  const INITIAL_TIME_BANK_MS = 30000;
  const MAX_CONSECUTIVE_TIMEOUTS = 3;
  const TURN_TIME_OPTIONS = [0, 30, 45, 60, 90];
  const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'];

  const OP_DISPLAY = {
    '+': '+',
    '-': '−',
    '*': '×',
    '/': '÷'
  };

  const PLAYER_COLORS = [
    { id: 'blue', name: 'Mavi', hex: '#2456A8', soft: '#DBEAFE', border: '#1A3F7D', ink: '#1A3668' },
    { id: 'red', name: 'Kırmızı', hex: '#C84630', soft: '#FEE2E2', border: '#9A3321', ink: '#7D2719' },
    { id: 'green', name: 'Yeşil', hex: '#0D7A58', soft: '#D1FAE5', border: '#095A40', ink: '#074732' },
    { id: 'purple', name: 'Mor', hex: '#6D3FA8', soft: '#EDE9FE', border: '#522E80', ink: '#3F2263' }
  ];

  const TEAM_COLORS = [
    PLAYER_COLORS[0], // Blue Team
    PLAYER_COLORS[1]  // Red Team
  ];

  const QUICK_EMOTES = [
    { id: 'nice', emoji: '👏', label: 'İyi hamle!' },
    { id: 'wow', emoji: '😲', label: 'Vay be!' },
    { id: 'thinking', emoji: '🤔', label: 'Düşünüyorum…' },
    { id: 'shield', emoji: '🛡️', label: 'Sağlam savunma!' },
    { id: 'oops', emoji: '😅', label: 'Eyvah!' },
    { id: 'hurry', emoji: '⏱️', label: 'Hadi!' },
    { id: 'thanks', emoji: '🙏', label: 'Teşekkürler!' },
    { id: 'gg', emoji: '🎉', label: 'Tebrikler!' }
  ];
  const QUICK_EMOTE_IDS = QUICK_EMOTES.map((e) => e.id);

  function isGameEnded(state) {
    return !state || state.winner !== null || state.winnerTeam !== null || state.isDraw;
  }

  function deductTurnClock(turnRemainingMs, timeBankMs, dt) {
    let turnMs = Math.max(0, turnRemainingMs || 0);
    let bankMs = Math.max(0, timeBankMs || 0);
    const delta = Math.max(0, dt || 0);
    if (turnMs > 0) {
      if (delta <= turnMs) {
        turnMs -= delta;
      } else {
        const overflow = delta - turnMs;
        turnMs = 0;
        bankMs = Math.max(0, bankMs - overflow);
      }
    } else {
      bankMs = Math.max(0, bankMs - delta);
    }
    return { turnRemainingMs: turnMs, timeBankMs: bankMs, totalLeftMs: turnMs + bankMs };
  }

  function resolveMoveSfx(res) {
    if (!res || !res.ok) return null;
    const primary = res.isSteal ? 'steal' : (res.sealed ? 'seal' : 'claim');
    return res.earnedParen ? [primary, 'earnParen'] : primary;
  }

  // Exact Fraction helpers
  function gcd(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
    a = Math.abs(a);
    b = Math.abs(b);
    while (b !== 0) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a === 0 ? 1 : a;
  }

  function frac(n, d) {
    if (d === undefined) d = 1;
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d) || d === 0) return null;
    if (d < 0) {
      n = -n;
      d = -d;
    }
    if (n === 0) return { n: 0, d: 1 };
    const g = gcd(n, d);
    return { n: n / g, d: d / g };
  }

  function fadd(a, b) {
    if (a.d === 1 && b.d === 1) {
      const n = a.n + b.n;
      return Number.isSafeInteger(n) ? { n, d: 1 } : null;
    }
    return frac(a.n * b.d + b.n * a.d, a.d * b.d);
  }

  function fsub(a, b) {
    if (a.d === 1 && b.d === 1) {
      const n = a.n - b.n;
      return Number.isSafeInteger(n) ? { n, d: 1 } : null;
    }
    return frac(a.n * b.d - b.n * a.d, a.d * b.d);
  }

  function fmul(a, b) {
    if (a.d === 1 && b.d === 1) {
      const n = a.n * b.n;
      return Number.isSafeInteger(n) ? { n, d: 1 } : null;
    }
    return frac(a.n * b.n, a.d * b.d);
  }

  function fdiv(a, b) {
    if (b.n === 0) return null;
    return frac(a.n * b.d, a.d * b.n);
  }

  function applyOp(op, a, b) {
    if (op === '+') return fadd(a, b);
    if (op === '-') return fsub(a, b);
    if (op === '*') return fmul(a, b);
    if (op === '/') return fdiv(a, b);
    return null;
  }

  function fracEqual(a, b) {
    return a !== null && b !== null && a.n === b.n && a.d === b.d;
  }

  function formatFraction(f) {
    if (!f) return '';
    if (f.d === 1) return String(f.n);
    const val = f.n / f.d;
    const rounded = Number.isInteger(val) ? String(val) : val.toFixed(2).replace('.', ',');
    return f.n + '/' + f.d + ' (≈ ' + rounded + ')';
  }

  function displayOp(op) {
    return OP_DISPLAY[op] || op;
  }

  function formatExpression(tokens) {
    if (!tokens || tokens.length === 0) return '';
    const parts = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const prev = i > 0 ? tokens[i - 1] : null;
      if (t.type === 'num') {
        if (prev && prev.type !== 'lparen') parts.push(' ');
        parts.push(String(t.value));
      } else if (t.type === 'op') {
        parts.push(' ' + displayOp(t.value));
      } else if (t.type === 'lparen') {
        if (prev && prev.type !== 'lparen') parts.push(' ');
        parts.push('(');
      } else if (t.type === 'rparen') {
        parts.push(')');
      }
    }
    return parts.join('');
  }

  function parseAst(tokens) {
    let pos = 0;
    let error = null;

    function parseExpr() {
      const first = parseTerm();
      if (!first || error) return null;
      if (pos >= tokens.length || tokens[pos].type !== 'op' || (tokens[pos].value !== '+' && tokens[pos].value !== '-')) {
        return first;
      }
      const items = [{ sign: 1, opIdx: -1, node: first }];
      let acc = first.val;
      while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '+' || tokens[pos].value === '-')) {
        const opIdx = pos;
        const op = tokens[pos].value;
        pos++;
        const nxt = parseTerm();
        if (!nxt || error) return null;
        items.push({ sign: op === '+' ? 1 : -1, opIdx, node: nxt });
        acc = applyOp(op, acc, nxt.val);
        if (!acc) {
          error = { code: 'div_zero', message: 'Sıfıra bölme yapılamaz.' };
          return null;
        }
      }
      return { kind: 'add', val: acc, start: first.start, end: items[items.length - 1].node.end, items };
    }

    function parseTerm() {
      const first = parseFactor();
      if (!first || error) return null;
      if (pos >= tokens.length || tokens[pos].type !== 'op' || (tokens[pos].value !== '*' && tokens[pos].value !== '/')) {
        return first;
      }
      const items = [{ op: '*', opIdx: -1, node: first }];
      let acc = first.val;
      while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '*' || tokens[pos].value === '/')) {
        const opIdx = pos;
        const op = tokens[pos].value;
        pos++;
        const nxt = parseFactor();
        if (!nxt || error) return null;
        items.push({ op, opIdx, node: nxt });
        acc = applyOp(op, acc, nxt.val);
        if (!acc) {
          error = { code: 'div_zero', message: 'Sıfıra bölme yapılamaz.' };
          return null;
        }
      }
      return { kind: 'mul', val: acc, start: first.start, end: items[items.length - 1].node.end, items };
    }

    function parseFactor() {
      if (pos >= tokens.length) {
        error = { code: 'incomplete', message: 'İfade eksik görünüyor.' };
        return null;
      }
      const t = tokens[pos];
      if (t.type === 'num') {
        const idx = pos++;
        return { kind: 'num', val: frac(t.value, 1), start: idx, end: idx };
      }
      if (t.type === 'lparen') {
        const openIdx = pos++;
        const inner = parseExpr();
        if (!inner || error) return null;
        if (pos >= tokens.length || tokens[pos].type !== 'rparen') {
          error = { code: 'paren_unbalanced', message: 'Parantezler dengeli değil.' };
          return null;
        }
        const closeIdx = pos++;
        return { kind: 'paren', inner, val: inner.val, start: openIdx, end: closeIdx };
      }
      error = { code: 'syntax', message: 'İfade dizilimi geçersiz.' };
      return null;
    }

    const root = parseExpr();
    if (error) return { ok: false, error };
    if (!root || pos !== tokens.length) {
      return { ok: false, error: { code: 'syntax', message: 'İfade dizilimi geçersiz.' } };
    }
    return { ok: true, ast: root, fraction: root.val };
  }

  function collectNodeSpan(node, opIdx) {
    const out = [];
    if (opIdx >= 0) out.push(opIdx);
    for (let i = node.start; i <= node.end; i++) out.push(i);
    return out;
  }

  function mergeSpans(a, b) {
    const set = new Set();
    for (let i = 0; i < a.length; i++) set.add(a[i]);
    for (let i = 0; i < b.length; i++) set.add(b[i]);
    return Array.from(set).sort((x, y) => x - y);
  }

  // Pure AST-based algebraic guard against zero-effect padding (called ONLY when opCount >= 2).
  // Separate AddGroups / MulGroups can NEVER falsely pair terms across precedence or paren boundaries.
  function findUselessTerm(astOrTokens) {
    let root = astOrTokens;
    if (Array.isArray(astOrTokens)) {
      const parsed = parseAst(astOrTokens);
      if (!parsed.ok) return null;
      root = parsed.ast;
    }
    if (!root) return null;

    function check(node) {
      if (!node) return null;
      if (node.kind === 'paren') {
        if (node.val.n === 0) return collectNodeSpan(node, -1);
        return check(node.inner);
      }
      if (node.kind === 'add') {
        const items = node.items;
        for (let i = 0; i < items.length; i++) {
          if (items[i].node.val.n === 0) return collectNodeSpan(items[i].node, items[i].opIdx);
          const sub = check(items[i].node);
          if (sub) return sub;
        }
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            if (items[i].sign !== items[j].sign && fracEqual(items[i].node.val, items[j].node.val)) {
              return mergeSpans(
                collectNodeSpan(items[i].node, items[i].opIdx),
                collectNodeSpan(items[j].node, items[j].opIdx)
              );
            }
          }
        }
        return null;
      }
      if (node.kind === 'mul') {
        const items = node.items;
        for (let i = 0; i < items.length; i++) {
          const sub = check(items[i].node);
          if (sub) return sub;
        }
        // Any *1, /1, *(1), /(1), or leading 1* / (1)* (never blocks leading 1 / x!)
        for (let i = 0; i < items.length; i++) {
          const v = items[i].node.val;
          if (v.n === 1 && v.d === 1) {
            if (i > 0) return collectNodeSpan(items[i].node, items[i].opIdx);
            if (items.length >= 2 && items[1].op === '*') {
              return collectNodeSpan(items[0].node, items[1].opIdx);
            }
          }
        }
        // Cancelling *v and /v inside this MulGroup (only with 3+ factors so standalone 2/2 stays legal)
        if (items.length >= 3) {
          for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
              if (items[i].op !== items[j].op && fracEqual(items[i].node.val, items[j].node.val)) {
                return mergeSpans(
                  collectNodeSpan(items[i].node, items[i].opIdx),
                  collectNodeSpan(items[j].node, items[j].opIdx)
                );
              }
            }
          }
        }
        return null;
      }
      return null;
    }

    return check(root);
  }

  // Computes an intermediate preview value when expression ends with an operator, '(' or unclosed '('
  function evaluatePartialPreview(tokens) {
    if (!tokens || tokens.length === 0) return null;
    let end = tokens.length;
    while (end > 0 && (tokens[end - 1].type === 'op' || tokens[end - 1].type === 'lparen')) {
      end--;
    }
    if (end === 0) return null;
    const prefix = tokens.slice(0, end);
    // Balance unclosed '(' so we can evaluate prefix cleanly if possible
    let open = 0;
    for (let i = 0; i < prefix.length; i++) {
      if (prefix[i].type === 'lparen') open++;
      else if (prefix[i].type === 'rparen') {
        open--;
        if (open < 0) return null;
      }
    }
    if (open === 0 && end === tokens.length) return null;
    if (open > 0) {
      // Try evaluating innermost valid chunk after the last unmatched '('
      let stack = [];
      for (let i = 0; i < prefix.length; i++) {
        if (prefix[i].type === 'lparen') stack.push(i);
        else if (prefix[i].type === 'rparen' && stack.length > 0) stack.pop();
      }
      const start = stack.length > 0 ? stack[stack.length - 1] + 1 : 0;
      const chunk = prefix.slice(start);
      if (chunk.length === 0) return null;
      const res = parseAst(chunk);
      return res.ok ? { ok: true, fraction: res.fraction } : null;
    }
    const res = parseAst(prefix);
    return res.ok ? { ok: true, fraction: res.fraction } : null;
  }

  const MAX_TOKEN_COUNT = 24;

  function evaluateExpression(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: 0,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'empty',
        errorMessage: 'Kartlara tıklayarak veya klavyeden yazarak işlem kur.'
      };
    }

    if (tokens.length > MAX_TOKEN_COUNT) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: 0,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'too_long',
        errorMessage: 'İfade çok uzun.'
      };
    }

    let numCount = 0;
    let opCount = 0;
    const stack = [];
    const pairs = [];
    let expectValue = true;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t || typeof t !== 'object') {
        return {
          valid: false,
          value: null,
          exactFraction: null,
          parenPairs: pairs.length,
          redundantIndices: [],
          uselessIndices: [],
          errorCode: 'syntax',
          errorMessage: 'İfade dizilimi geçersiz.'
        };
      }
      if (t.type === 'num' && !Number.isSafeInteger(t.value)) {
        return {
          valid: false,
          value: null,
          exactFraction: null,
          parenPairs: pairs.length,
          redundantIndices: [],
          uselessIndices: [],
          errorCode: 'syntax',
          errorMessage: 'Geçersiz sayı değeri.'
        };
      }
      if (t.type === 'op' && t.value !== '+' && t.value !== '-' && t.value !== '*' && t.value !== '/') {
        return {
          valid: false,
          value: null,
          exactFraction: null,
          parenPairs: pairs.length,
          redundantIndices: [],
          uselessIndices: [],
          errorCode: 'syntax',
          errorMessage: 'Geçersiz operatör.'
        };
      }
      if (expectValue) {
        if (t.type === 'num') {
          numCount++;
          expectValue = false;
        } else if (t.type === 'lparen') {
          if (stack.length >= MAX_PARENS + 2 || pairs.length >= MAX_PARENS + 2) {
            return {
              valid: false,
              value: null,
              exactFraction: null,
              parenPairs: pairs.length,
              redundantIndices: [],
              uselessIndices: [],
              errorCode: 'too_many_parens',
              errorMessage: 'Çok fazla parantez kullanıldı.'
            };
          }
          stack.push(i);
          expectValue = true;
        } else if (t.type === 'rparen') {
          return {
            valid: false,
            value: null,
            exactFraction: null,
            parenPairs: pairs.length,
            redundantIndices: [i],
            uselessIndices: [],
            errorCode: 'empty_paren',
            errorMessage: 'Boş veya hatalı kapanan parantez var.'
          };
        } else {
          return {
            valid: false,
            value: null,
            exactFraction: null,
            parenPairs: pairs.length,
            redundantIndices: [],
            uselessIndices: [],
            errorCode: 'syntax',
            errorMessage: 'İki operatör yan yana gelemez veya ifade operatörle başlayamaz.'
          };
        }
      } else {
        if (t.type === 'op') {
          opCount++;
          expectValue = true;
        } else if (t.type === 'rparen') {
          if (stack.length === 0) {
            return {
              valid: false,
              value: null,
              exactFraction: null,
              parenPairs: pairs.length,
              redundantIndices: [i],
              uselessIndices: [],
              errorCode: 'paren_unbalanced',
              errorMessage: 'Eşleşmeyen ")" parantezi var.'
            };
          }
          const openIdx = stack.pop();
          pairs.push({ openIdx, closeIdx: i });
          expectValue = false;
        } else {
          return {
            valid: false,
            value: null,
            exactFraction: null,
            parenPairs: pairs.length,
            redundantIndices: [],
            uselessIndices: [],
            errorCode: 'syntax',
            errorMessage: 'Sayılar veya parantezler arasına operatör koymalısın.'
          };
        }
      }
    }

    if (stack.length > 0) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'paren_unbalanced',
        errorMessage: 'Açılan parantezi ")" ile kapatmalısın.'
      };
    }

    if (expectValue) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'incomplete',
        errorMessage: 'İşlemi bir sayı ile tamamlamalısın.'
      };
    }

    if (numCount < 2 || opCount < 1) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'too_short',
        errorMessage: 'En az 2 sayı ve 1 operatör kullanmalısın.'
      };
    }

    const parsed = parseAst(tokens);
    if (!parsed.ok) {
      return {
        valid: false,
        value: null,
        exactFraction: null,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: parsed.error.code,
        errorMessage: parsed.error.message
      };
    }

    const resultFrac = parsed.fraction;
    const isInt = resultFrac.d === 1;
    const intVal = isInt ? resultFrac.n : null;

    // Strict redundant parenthesis check
    const redundantSet = new Set();
    for (let p = 0; p < pairs.length; p++) {
      const { openIdx, closeIdx } = pairs[p];
      if (closeIdx - openIdx === 2) {
        redundantSet.add(openIdx);
        redundantSet.add(closeIdx);
        continue;
      }
      if (openIdx === 0 && closeIdx === tokens.length - 1) {
        redundantSet.add(openIdx);
        redundantSet.add(closeIdx);
        continue;
      }
      const stripped = [];
      for (let i = 0; i < tokens.length; i++) {
        if (i !== openIdx && i !== closeIdx) stripped.push(tokens[i]);
      }
      const strippedParsed = parseAst(stripped);
      if (strippedParsed.ok && fracEqual(strippedParsed.fraction, resultFrac)) {
        redundantSet.add(openIdx);
        redundantSet.add(closeIdx);
      }
    }

    const redundantIndices = Array.from(redundantSet).sort((a, b) => a - b);

    if (redundantIndices.length > 0) {
      return {
        valid: false,
        value: intVal,
        exactFraction: resultFrac,
        parenPairs: pairs.length,
        redundantIndices,
        uselessIndices: [],
        isOuterWrapOnly: redundantIndices.length === 2 && redundantIndices[0] === 0 && redundantIndices[1] === tokens.length - 1,
        errorCode: 'redundant_paren',
        errorMessage: 'Gereksiz parantez! Bu parantez işlem önceliğini değiştirmiyor.'
      };
    }

    // Surgical AST-based useless-term guard (only when opCount >= 2; never blocks 6 × 1 or 6 ÷ 1)
    if (opCount >= 2) {
      const useless = findUselessTerm(parsed.ast);
      if (useless) {
        return {
          valid: false,
          value: intVal,
          exactFraction: resultFrac,
          parenPairs: pairs.length,
          redundantIndices: [],
          uselessIndices: useless,
          errorCode: 'useless_term',
          errorMessage: 'Etkisiz işlem kullanılamaz (×1, ÷1 veya birbirini sıfırlayan terim).'
        };
      }
    }

    if (!isInt) {
      return {
        valid: false,
        value: null,
        exactFraction: resultFrac,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'non_integer',
        errorMessage: 'Sonuç tam sayı olmalıdır: ' + formatFraction(resultFrac)
      };
    }

    if (intVal <= 0) {
      return {
        valid: false,
        value: intVal,
        exactFraction: resultFrac,
        parenPairs: pairs.length,
        redundantIndices: [],
        uselessIndices: [],
        errorCode: 'non_positive',
        errorMessage: 'Sonuç pozitif bir tam sayı olmalıdır (' + intVal + ').'
      };
    }

    return {
      valid: true,
      value: intVal,
      exactFraction: resultFrac,
      parenPairs: pairs.length,
      opCount,
      redundantIndices: [],
      uselessIndices: [],
      errorCode: null,
      errorMessage: null
    };
  }

  function shuffle(arr, rng) {
    const rand = typeof rng === 'function' ? rng : Math.random;
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function isPrime(n) {
    if (n < 2) return false;
    for (let i = 2; i * i <= n; i++) {
      if (n % i === 0) return false;
    }
    return true;
  }

  function generateBoard(size, rng) {
    const rand = typeof rng === 'function' ? rng : Math.random;
    const baseNums = size === 8 ? BOARD_NUMBERS_8 : BOARD_NUMBERS_10;
    const flat = [];
    for (let i = 0; i < baseNums.length; i++) {
      flat.push(baseNums[i]);
      flat.push(baseNums[i]);
    }
    shuffle(flat, rand);

    const minTwinDist = Math.max(3, Math.floor(size / 2));
    const positions = new Map();

    // Guarantee 2×2 center squares hold distinct composite numbers in [12, 48]
    const mid = size / 2 - 1;
    const centerIndices = [
      mid * size + mid,
      mid * size + mid + 1,
      (mid + 1) * size + mid,
      (mid + 1) * size + mid + 1
    ];
    const centerSet = new Set(centerIndices);

    function isGoodCenterVal(v) {
      return !isPrime(v) && v >= 12 && v <= 48;
    }

    const usedCenterVals = new Set();
    for (let k = 0; k < centerIndices.length; k++) {
      const ci = centerIndices[k];
      if (!isGoodCenterVal(flat[ci]) || usedCenterVals.has(flat[ci])) {
        for (let j = 0; j < flat.length; j++) {
          if (!centerSet.has(j) && isGoodCenterVal(flat[j]) && !usedCenterVals.has(flat[j])) {
            const tmp = flat[ci];
            flat[ci] = flat[j];
            flat[j] = tmp;
            break;
          }
        }
      }
      usedCenterVals.add(flat[ci]);
    }

    function centerPenalty(idx) {
      if (!centerSet.has(idx)) return 0;
      const v = flat[idx];
      if (!isGoodCenterVal(v)) return 500;
      for (let k = 0; k < centerIndices.length; k++) {
        const ci = centerIndices[k];
        if (ci !== idx && flat[ci] === v) return 500;
      }
      return 0;
    }

    function indexPositions() {
      positions.clear();
      for (let i = 0; i < flat.length; i++) {
        const v = flat[i];
        let list = positions.get(v);
        if (!list) {
          list = [];
          positions.set(v, list);
        }
        list.push(i);
      }
    }

    function dist(idxA, idxB) {
      const rA = Math.floor(idxA / size), cA = idxA % size;
      const rB = Math.floor(idxB / size), cB = idxB % size;
      return Math.abs(rA - rB) + Math.abs(cA - cB);
    }

    function clusterPenalty(idx) {
      const v = flat[idx];
      const vHigh = v >= 60;
      const vPrime = isPrime(v);
      const r = Math.floor(idx / size), c = idx % size;
      let pen = 0;
      const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
      for (let d = 0; d < dirs.length; d++) {
        const nr = r + dirs[d][0], nc = c + dirs[d][1];
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          const nv = flat[nr * size + nc];
          if (vHigh && nv >= 60) pen += 3;
          if (vPrime && isPrime(nv)) pen += 2;
        }
      }
      return pen;
    }

    function twinPenalty(v) {
      const pair = positions.get(v);
      if (!pair || pair.length !== 2) return 0;
      const d = dist(pair[0], pair[1]);
      if (d < 3) return (3 - d) * 20;
      if (d < minTwinDist) return (minTwinDist - d) * 4;
      return 0;
    }

    indexPositions();

    for (let iter = 0; iter < 1200; iter++) {
      const i = Math.floor(rand() * flat.length);
      const j = Math.floor(rand() * flat.length);
      if (i === j || flat[i] === flat[j]) continue;

      const vi = flat[i], vj = flat[j];
      const before = twinPenalty(vi) + twinPenalty(vj) + clusterPenalty(i) + clusterPenalty(j) + centerPenalty(i) + centerPenalty(j);

      const pi = positions.get(vi), pj = positions.get(vj);
      const piIdx = pi[0] === i ? 0 : 1;
      const pjIdx = pj[0] === j ? 0 : 1;
      flat[i] = vj; flat[j] = vi;
      pi[piIdx] = j; pj[pjIdx] = i;

      const after = twinPenalty(vi) + twinPenalty(vj) + clusterPenalty(i) + clusterPenalty(j) + centerPenalty(i) + centerPenalty(j);
      if (after > before) {
        flat[i] = vi; flat[j] = vj;
        pi[piIdx] = i; pj[pjIdx] = j;
      }
    }

    const board = [];
    for (let r = 0; r < size; r++) {
      const row = [];
      for (let c = 0; c < size; c++) {
        row.push({
          r,
          c,
          value: flat[r * size + c],
          owner: null,
          ownerTeam: null,
          sealLevel: 0
        });
      }
      board.push(row);
    }
    return board;
  }

  function buildNumberDeck(nextIdFn, rng) {
    const deck = [];
    const keys = Object.keys(NUMBER_DECK_SPEC);
    for (let i = 0; i < keys.length; i++) {
      const num = Number(keys[i]);
      const count = NUMBER_DECK_SPEC[num];
      for (let k = 0; k < count; k++) {
        deck.push({ id: 'n' + nextIdFn(), type: 'num', value: num });
      }
    }
    return shuffle(deck, rng);
  }

  function buildOperatorDeck(nextIdFn, rng) {
    const deck = [];
    const keys = Object.keys(OPERATOR_DECK_SPEC);
    for (let i = 0; i < keys.length; i++) {
      const op = keys[i];
      const count = OPERATOR_DECK_SPEC[op];
      for (let k = 0; k < count; k++) {
        deck.push({ id: 'o' + nextIdFn(), type: 'op', value: op });
      }
    }
    return shuffle(deck, rng);
  }

  function drawCard(drawPile, discardPile, onReshuffle, rng) {
    if (drawPile.length === 0) {
      if (discardPile.length === 0) return null;
      while (discardPile.length > 0) drawPile.push(discardPile.pop());
      shuffle(drawPile, rng);
      if (onReshuffle) onReshuffle();
    }
    return drawPile.pop();
  }

  function refillHand(state, player) {
    const rng = state._rng || Math.random;
    const flags = { numReshuffled: false, opReshuffled: false };
    while (player.handNums.length < HAND_NUMBER_COUNT) {
      const c = drawCard(state.numDraw, state.numDiscard, () => { flags.numReshuffled = true; }, rng);
      if (!c) break;
      player.handNums.push(c);
    }
    while (player.handOps.length < HAND_OPERATOR_COUNT) {
      const c = drawCard(state.opDraw, state.opDiscard, () => { flags.opReshuffled = true; }, rng);
      if (!c) break;
      player.handOps.push(c);
    }
    player.handNums.sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
    return flags;
  }

  function ensureNonEmptyDraw(state, flags) {
    const rng = state._rng || Math.random;
    if (state.numDraw.length === 0 && state.numDiscard.length > 0) {
      while (state.numDiscard.length > 0) state.numDraw.push(state.numDiscard.pop());
      shuffle(state.numDraw, rng);
      flags.numReshuffled = true;
    }
    if (state.opDraw.length === 0 && state.opDiscard.length > 0) {
      while (state.opDiscard.length > 0) state.opDraw.push(state.opDiscard.pop());
      shuffle(state.opDraw, rng);
      flags.opReshuffled = true;
    }
  }

  function pushMoveLog(state, entry) {
    state.moveLog.unshift(entry);
    while (state.moveLog.length > 40) state.moveLog.pop();
  }

  function pushReshuffleLog(state, flags) {
    if (!flags.numReshuffled && !flags.opReshuffled) return;
    pushMoveLog(state, {
      turn: state.turnNumber,
      type: 'reshuffle',
      num: flags.numReshuffled,
      op: flags.opReshuffled
    });
  }

  function coordLabel(r, c) {
    return String.fromCharCode(65 + c) + (r + 1);
  }

  function sanitizePlayerName(raw, fallback) {
    if (typeof raw !== 'string') return fallback;
    const cleaned = raw
      .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '')
      .trim()
      .slice(0, 18);
    return cleaned || fallback;
  }

  function isValidCoord(board, r, c) {
    return Boolean(
      Array.isArray(board) &&
      Number.isInteger(r) &&
      Number.isInteger(c) &&
      r >= 0 &&
      r < board.length &&
      c >= 0 &&
      c < board.length
    );
  }

  function createGame(config, rngOverride) {
    if (!config || !Array.isArray(config.players) || config.players.length < 2 || config.players.length > 4) {
      throw new Error('Invalid player configuration: expected 2 to 4 players.');
    }
    const size = config.size === 8 ? 8 : 10;
    const teamMode = config.players.length === 4 && Boolean(config.teamMode);
    const rng = typeof rngOverride === 'function'
      ? rngOverride
      : (typeof config.rng === 'function' ? config.rng : Math.random);
    let cardSeq = 1;
    const nextId = () => cardSeq++;

    const state = {
      size,
      teamMode,
      privacyCurtain: Boolean(config.privacyCurtain),
      initialParens: INITIAL_PARENS,
      maxParens: MAX_PARENS,
      initialFastSwaps: INITIAL_FAST_SWAPS,
      board: generateBoard(size, rng),
      numDraw: buildNumberDeck(nextId, rng),
      numDiscard: [],
      opDraw: buildOperatorDeck(nextId, rng),
      opDiscard: [],
      players: [],
      teams: teamMode
        ? [
            { id: 0, name: 'Mavi Takım', color: TEAM_COLORS[0], claimedCount: 0, sealedCount: 0 },
            { id: 1, name: 'Kırmızı Takım', color: TEAM_COLORS[1], claimedCount: 0, sealedCount: 0 }
          ]
        : [],
      currentPlayerIndex: 0,
      turnNumber: 1,
      consecutiveSwaps: 0,
      freeRedrawsThisTurn: 0,
      usedFastSwapThisTurn: false,
      turnTimeLimit: (typeof config.turnTimeLimit === 'number' && Number.isInteger(config.turnTimeLimit) && TURN_TIME_OPTIONS.indexOf(config.turnTimeLimit) !== -1)
        ? config.turnTimeLimit
        : 0,
      timeBankInitialMs: INITIAL_TIME_BANK_MS,
      winner: null,        // player index (individual) or null
      winnerTeam: null,    // team id (teamMode) or null
      winningCells: [],
      winPattern: null,    // 'line' | 'square' | null
      isDraw: false,
      endedByStalemate: false,
      endedByFullBoard: false,
      endedByForfeit: false,
      lastMoveCell: null,
      moveLog: []
    };

    Object.defineProperty(state, '_rng', { value: rng, enumerable: false, writable: true });

    for (let i = 0; i < config.players.length; i++) {
      const pConf = config.players[i] || {};
      const teamId = teamMode ? (i % 2) : i;
      // Derive colors strictly server-side from team/seat palette (ignore caller-supplied color)
      const color = teamMode ? TEAM_COLORS[teamId] : PLAYER_COLORS[i % PLAYER_COLORS.length];
      const diff = BOT_DIFFICULTIES.indexOf(pConf.botDifficulty) !== -1 ? pConf.botDifficulty : 'medium';
      const player = {
        index: i,
        teamId,
        name: sanitizePlayerName(pConf.name, 'Oyuncu ' + (i + 1)),
        color,
        isBot: Boolean(pConf.isBot),
        botDifficulty: diff,
        handNums: [],
        handOps: [],
        parensLeft: INITIAL_PARENS,
        parensSpent: 0,
        parensEarned: 0,
        fastSwapsLeft: INITIAL_FAST_SWAPS,
        claimedCount: 0,
        sealedCount: 0,
        timeBankMs: INITIAL_TIME_BANK_MS,
        consecutiveTimeouts: 0,
        wasDisqualified: false
      };
      refillHand(state, player);
      state.players.push(player);
    }

    return state;
  }

  function getCellClaimInfo(state, r, c, evalResult) {
    if (isGameEnded(state)) {
      return { allowed: false, kind: null };
    }
    if (!isValidCoord(state.board, r, c)) {
      return { allowed: false, kind: null, reason: 'invalid_coord' };
    }
    if (!evalResult || !evalResult.valid) return { allowed: false, kind: null };

    const cell = state.board[r][c];
    const player = state.players[state.currentPlayerIndex];

    if (evalResult.value !== cell.value) return { allowed: false, kind: null };
    if (evalResult.parenPairs > player.parensLeft) {
      return { allowed: false, kind: null, reason: 'no_paren_budget' };
    }

    if (cell.owner === null) {
      const newSealLevel = Math.min(2, evalResult.parenPairs);
      const willEarnParen = evalResult.parenPairs === 0 && (evalResult.opCount || 0) >= 3 && player.parensLeft < state.maxParens;
      return {
        allowed: true,
        kind: newSealLevel >= 1 ? 'seal' : 'claim',
        willSeal: newSealLevel > 0,
        newSealLevel,
        willEarnParen
      };
    }

    // Cannot steal own cell or teammate's cell
    if (cell.ownerTeam === player.teamId) {
      return { allowed: false, kind: null, reason: 'friendly' };
    }

    const currentSeal = cell.sealLevel || 0;
    if (currentSeal >= 2) return { allowed: false, kind: null, reason: 'max_seal' };
    if (evalResult.parenPairs <= currentSeal) {
      return {
        allowed: false,
        kind: null,
        reason: 'need_more_parens',
        requiredParens: currentSeal + 1
      };
    }

    const newSealLevel = Math.min(2, evalResult.parenPairs);
    return { allowed: true, kind: 'steal', willSeal: true, newSealLevel, willEarnParen: false };
  }

  const DIRS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1]
  ];

  function checkWin(board, r, c, teamId) {
    if (!isValidCoord(board, r, c)) return null;
    const size = board.length;
    for (let d = 0; d < DIRS.length; d++) {
      const dr = DIRS[d][0], dc = DIRS[d][1];
      const line = [{ r, c }];

      for (let s = 1; s < size; s++) {
        const nr = r + dr * s, nc = c + dc * s;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr][nc].ownerTeam === teamId) {
          line.push({ r: nr, c: nc });
        } else break;
      }
      for (let s = 1; s < size; s++) {
        const nr = r - dr * s, nc = c - dc * s;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr][nc].ownerTeam === teamId) {
          line.unshift({ r: nr, c: nc });
        } else break;
      }
      if (line.length >= 4) return { cells: line, pattern: 'line' };
    }

    // Also win by forming a 2×2 square of own/team cells
    for (let dr = -1; dr <= 0; dr++) {
      for (let dc = -1; dc <= 0; dc++) {
        const r0 = r + dr, c0 = c + dc;
        if (r0 < 0 || r0 + 1 >= size || c0 < 0 || c0 + 1 >= size) continue;
        if (
          board[r0][c0].ownerTeam === teamId &&
          board[r0][c0 + 1].ownerTeam === teamId &&
          board[r0 + 1][c0].ownerTeam === teamId &&
          board[r0 + 1][c0 + 1].ownerTeam === teamId
        ) {
          return {
            cells: [
              { r: r0, c: c0 },
              { r: r0, c: c0 + 1 },
              { r: r0 + 1, c: c0 },
              { r: r0 + 1, c: c0 + 1 }
            ],
            pattern: 'square'
          };
        }
      }
    }

    return null;
  }

  function recountCells(state) {
    for (let i = 0; i < state.players.length; i++) {
      state.players[i].claimedCount = 0;
      state.players[i].sealedCount = 0;
    }
    for (let t = 0; t < state.teams.length; t++) {
      state.teams[t].claimedCount = 0;
      state.teams[t].sealedCount = 0;
    }
    let filled = 0;
    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        const cell = state.board[r][c];
        if (cell.owner !== null) {
          filled++;
          const p = state.players[cell.owner];
          p.claimedCount++;
          if (cell.sealLevel > 0) p.sealedCount++;
          if (state.teamMode) {
            const tm = state.teams[cell.ownerTeam];
            tm.claimedCount++;
            if (cell.sealLevel > 0) tm.sealedCount++;
          }
        }
      }
    }
    return filled;
  }

  function anyStealPossible(state) {
    for (let pIdx = 0; pIdx < state.players.length; pIdx++) {
      const p = state.players[pIdx];
      if (p.parensLeft < 1) continue;
      const maxP = Math.min(2, p.parensLeft);
      for (let r = 0; r < state.size; r++) {
        for (let c = 0; c < state.size; c++) {
          const cell = state.board[r][c];
          if (cell.owner !== null && cell.ownerTeam !== p.teamId && (cell.sealLevel || 0) < maxP) {
            return true;
          }
        }
      }
    }
    return false;
  }

  function resolveStalemateWinner(state, byFullBoard) {
    state.endedByFullBoard = Boolean(byFullBoard);
    state.endedByStalemate = !byFullBoard;
    recountCells(state);

    if (state.teamMode) {
      const t0 = state.teams[0], t1 = state.teams[1];
      if (t0.claimedCount > t1.claimedCount) { state.winnerTeam = 0; return; }
      if (t1.claimedCount > t0.claimedCount) { state.winnerTeam = 1; return; }
      if (t0.sealedCount > t1.sealedCount) { state.winnerTeam = 0; return; }
      if (t1.sealedCount > t0.sealedCount) { state.winnerTeam = 1; return; }
      state.isDraw = true;
      return;
    }

    const sorted = state.players.slice().sort((a, b) => {
      if (b.claimedCount !== a.claimedCount) return b.claimedCount - a.claimedCount;
      return b.sealedCount - a.sealedCount;
    });
    const best = sorted[0], second = sorted[1];
    if (best.claimedCount === second.claimedCount && best.sealedCount === second.sealedCount) {
      state.isDraw = true;
    } else {
      state.winner = best.index;
    }
  }

  function applyClaimMove(state, r, c, tokens) {
    if (isGameEnded(state)) {
      return { ok: false };
    }
    if (!isValidCoord(state.board, r, c)) {
      return { ok: false, reason: 'invalid_coord' };
    }

    const player = state.players[state.currentPlayerIndex];

    // Strict engine-side cardId ownership, uniqueness & bounds validation before ANY evaluation or mutation
    if (!Array.isArray(tokens) || tokens.length === 0 || tokens.length > MAX_TOKEN_COUNT) {
      return { ok: false, reason: 'invalid_cards' };
    }
    const numHandMap = new Map();
    for (let i = 0; i < player.handNums.length; i++) {
      numHandMap.set(player.handNums[i].id, player.handNums[i]);
    }
    const opHandMap = new Map();
    for (let i = 0; i < player.handOps.length; i++) {
      opHandMap.set(player.handOps[i].id, player.handOps[i]);
    }
    const usedIds = new Set();
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t || typeof t !== 'object') return { ok: false, reason: 'invalid_cards' };
      if (t.type === 'num') {
        if (!t.cardId || !numHandMap.has(t.cardId) || usedIds.has(t.cardId) || numHandMap.get(t.cardId).value !== t.value) {
          return { ok: false, reason: 'invalid_cards' };
        }
        usedIds.add(t.cardId);
      } else if (t.type === 'op') {
        if (!t.cardId || !opHandMap.has(t.cardId) || usedIds.has(t.cardId) || opHandMap.get(t.cardId).value !== t.value) {
          return { ok: false, reason: 'invalid_cards' };
        }
        usedIds.add(t.cardId);
      } else if (t.type !== 'lparen' && t.type !== 'rparen') {
        return { ok: false, reason: 'invalid_cards' };
      }
    }

    // Always recompute evaluation authoritatively (never trust caller-supplied evalResult)
    const evalResult = evaluateExpression(tokens);
    const info = getCellClaimInfo(state, r, c, evalResult);
    if (!info.allowed) return { ok: false };

    const cell = state.board[r][c];
    const prevOwner = cell.owner !== null ? state.players[cell.owner] : null;
    const prevSealLevel = cell.sealLevel || 0;
    const isSteal = info.kind === 'steal';

    cell.owner = player.index;
    cell.ownerTeam = player.teamId;
    cell.sealLevel = info.newSealLevel;
    state.lastMoveCell = { r, c };
    state.consecutiveSwaps = 0;
    player.consecutiveTimeouts = 0;

    player.parensLeft -= evalResult.parenPairs;
    player.parensSpent += evalResult.parenPairs;
    const earnedParen = Boolean(info.willEarnParen);
    if (earnedParen) {
      player.parensLeft = Math.min(state.maxParens, player.parensLeft + 1);
      player.parensEarned += 1;
    }

    const usedNums = [];
    const keptNums = [];
    for (let i = 0; i < player.handNums.length; i++) {
      const card = player.handNums[i];
      if (usedIds.has(card.id)) usedNums.push(card);
      else keptNums.push(card);
    }
    player.handNums = keptNums;

    const usedOps = [];
    const keptOps = [];
    for (let i = 0; i < player.handOps.length; i++) {
      const card = player.handOps[i];
      if (usedIds.has(card.id)) usedOps.push(card);
      else keptOps.push(card);
    }
    player.handOps = keptOps;

    // Draw replacements FIRST so just-played cards cannot be redrawn or shuffled into mid-draw refill
    const flags = refillHand(state, player);

    for (let i = 0; i < usedNums.length; i++) state.numDiscard.push(usedNums[i]);
    for (let i = 0; i < usedOps.length; i++) state.opDiscard.push(usedOps[i]);
    ensureNonEmptyDraw(state, flags);

    const filled = recountCells(state);
    const exprStr = formatExpression(tokens);

    pushMoveLog(state, {
      turn: state.turnNumber,
      playerIndex: player.index,
      teamId: player.teamId,
      playerName: player.name,
      playerColor: player.color.hex,
      type: isSteal ? 'steal' : (info.willSeal ? 'seal' : 'claim'),
      coord: coordLabel(r, c),
      target: cell.value,
      expression: exprStr,
      parensUsed: evalResult.parenPairs,
      earnedParen,
      sealLevel: info.newSealLevel,
      prevSealLevel,
      prevOwnerName: prevOwner ? prevOwner.name : null
    });
    pushReshuffleLog(state, flags);

    const win = checkWin(state.board, r, c, player.teamId);
    if (win) {
      if (state.teamMode) state.winnerTeam = player.teamId;
      else state.winner = player.index;
      state.winningCells = win.cells;
      state.winPattern = win.pattern;
      return { ok: true, ended: true, winner: state.winner, winnerTeam: state.winnerTeam, winPattern: win.pattern, isSteal, sealed: info.willSeal, sealLevel: info.newSealLevel, earnedParen };
    }

    // Only end on full board if NO player can steal any remaining square
    if (filled >= state.size * state.size && !anyStealPossible(state)) {
      resolveStalemateWinner(state, true);
      return { ok: true, ended: true, isDraw: state.isDraw, isSteal, sealed: info.willSeal, sealLevel: info.newSealLevel, earnedParen };
    }

    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    state.turnNumber++;
    state.freeRedrawsThisTurn = 0;
    state.usedFastSwapThisTurn = false;
    return { ok: true, ended: false, isSteal, sealed: info.willSeal, sealLevel: info.newSealLevel, earnedParen };
  }

  function executeSwapCards(state, player, cardIds) {
    const maxCards = player.handNums.length + player.handOps.length;
    if (!Array.isArray(cardIds) || cardIds.length === 0 || cardIds.length > maxCards) {
      return { ok: false, reason: 'invalid_swap_cards' };
    }

    const ownedIds = new Set();
    for (let i = 0; i < player.handNums.length; i++) ownedIds.add(player.handNums[i].id);
    for (let i = 0; i < player.handOps.length; i++) ownedIds.add(player.handOps[i].id);

    const swapSet = new Set();
    for (let i = 0; i < cardIds.length; i++) {
      const id = cardIds[i];
      if (typeof id !== 'string' || !ownedIds.has(id) || swapSet.has(id)) {
        return { ok: false, reason: 'invalid_swap_cards' };
      }
      swapSet.add(id);
    }

    const removedNums = [];
    const keptNums = [];
    for (let i = 0; i < player.handNums.length; i++) {
      const c = player.handNums[i];
      if (swapSet.has(c.id)) removedNums.push(c);
      else keptNums.push(c);
    }

    const removedOps = [];
    const keptOps = [];
    for (let i = 0; i < player.handOps.length; i++) {
      const c = player.handOps[i];
      if (swapSet.has(c.id)) removedOps.push(c);
      else keptOps.push(c);
    }

    if (removedNums.length + removedOps.length === 0) return { ok: false, reason: 'invalid_swap_cards' };

    player.handNums = keptNums;
    player.handOps = keptOps;

    const flags = refillHand(state, player);

    // Scrabble-style: return swapped-out cards directly to draw pile and reshuffle (never to discard)
    const rng = state._rng || Math.random;
    if (removedNums.length > 0) {
      for (let i = 0; i < removedNums.length; i++) state.numDraw.push(removedNums[i]);
      shuffle(state.numDraw, rng);
    }
    if (removedOps.length > 0) {
      for (let i = 0; i < removedOps.length; i++) state.opDraw.push(removedOps[i]);
      shuffle(state.opDraw, rng);
    }
    ensureNonEmptyDraw(state, flags);

    return { ok: true, removedNums, removedOps, flags };
  }

  function applySwapMove(state, cardIds) {
    if (isGameEnded(state)) return { ok: false };
    const player = state.players[state.currentPlayerIndex];
    const ex = executeSwapCards(state, player, cardIds);
    if (!ex.ok) return ex;

    state.consecutiveSwaps++;
    player.consecutiveTimeouts = 0;

    pushMoveLog(state, {
      turn: state.turnNumber,
      playerIndex: player.index,
      teamId: player.teamId,
      playerName: player.name,
      playerColor: player.color.hex,
      type: 'swap',
      numCount: ex.removedNums.length,
      opCount: ex.removedOps.length
    });
    pushReshuffleLog(state, ex.flags);

    // 2 consecutive full rounds with no board moves -> end by cell/seal tiebreaker
    if (state.consecutiveSwaps >= state.players.length * 2) {
      resolveStalemateWinner(state, false);
      return { ok: true, ended: true, isDraw: state.isDraw, stalemate: true };
    }

    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    state.turnNumber++;
    state.freeRedrawsThisTurn = 0;
    state.usedFastSwapThisTurn = false;
    return { ok: true, ended: false };
  }

  function applyFastSwapMove(state, cardIds) {
    if (isGameEnded(state)) return { ok: false, reason: 'game_ended' };
    if (state.usedFastSwapThisTurn) return { ok: false, reason: 'already_used_this_turn' };
    const player = state.players[state.currentPlayerIndex];
    if ((player.fastSwapsLeft || 0) <= 0) return { ok: false, reason: 'no_fast_swaps' };

    const ex = executeSwapCards(state, player, cardIds);
    if (!ex.ok) return ex;

    player.fastSwapsLeft--;
    state.usedFastSwapThisTurn = true;
    player.consecutiveTimeouts = 0;

    pushMoveLog(state, {
      turn: state.turnNumber,
      playerIndex: player.index,
      teamId: player.teamId,
      playerName: player.name,
      playerColor: player.color.hex,
      type: 'fast_swap',
      numCount: ex.removedNums.length,
      opCount: ex.removedOps.length,
      fastSwapsLeft: player.fastSwapsLeft
    });
    pushReshuffleLog(state, ex.flags);

    const nextStatus = getDeadHandStatus(state);
    return { ok: true, fastSwap: true, fastSwapsLeft: player.fastSwapsLeft, nextStatus };
  }

  function getEffectiveTurnLimitSec(state, player) {
    if (!state || !state.turnTimeLimit || state.turnTimeLimit <= 0) return 0;
    const timeouts = (player && player.consecutiveTimeouts) || 0;
    if (timeouts === 0) return state.turnTimeLimit;
    if (timeouts === 1) return Math.max(15, Math.round(state.turnTimeLimit / 2));
    return 15;
  }

  function applyTimeoutMove(state, takeoverDifficulty) {
    if (isGameEnded(state)) return { ok: false };

    const player = state.players[state.currentPlayerIndex];
    const diff = (typeof takeoverDifficulty === 'string' && BOT_DIFFICULTIES.indexOf(takeoverDifficulty) !== -1)
      ? takeoverDifficulty
      : 'medium';
    player.consecutiveTimeouts = (player.consecutiveTimeouts || 0) + 1;
    player.timeBankMs = 0;

    if (player.consecutiveTimeouts >= MAX_CONSECUTIVE_TIMEOUTS) {
      player.wasDisqualified = true;

      if (state.players.length === 2) {
        state.endedByForfeit = true;
        state.winner = 1 - player.index;
        pushMoveLog(state, {
          turn: state.turnNumber,
          playerIndex: player.index,
          teamId: player.teamId,
          playerName: player.name,
          playerColor: player.color.hex,
          type: 'timeout_forfeit',
          count: player.consecutiveTimeouts
        });
        return { ok: true, ended: true, forfeit: true, winner: state.winner, timedOutPlayerIndex: player.index };
      }

      // 3-4 players: convert disqualified seat to takeover bot to preserve match integrity
      player.isBot = true;
      player.botDifficulty = diff;
      player.consecutiveTimeouts = 0;
      state.consecutiveSwaps++;

      pushMoveLog(state, {
        turn: state.turnNumber,
        playerIndex: player.index,
        teamId: player.teamId,
        playerName: player.name,
        playerColor: player.color.hex,
        type: 'timeout_bot_takeover',
        botDifficulty: diff,
        count: MAX_CONSECUTIVE_TIMEOUTS
      });

      if (state.consecutiveSwaps >= state.players.length * 2) {
        resolveStalemateWinner(state, false);
        return { ok: true, ended: true, botTakeover: true, stalemate: true, timedOutPlayerIndex: player.index };
      }

      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      state.turnNumber++;
      state.freeRedrawsThisTurn = 0;
      state.usedFastSwapThisTurn = false;
      return { ok: true, ended: false, botTakeover: true, timedOutPlayerIndex: player.index };
    }

    // 1st or 2nd consecutive timeout: pass without modifying hand; next turn limit halves / drops to 15s
    state.consecutiveSwaps++;
    const nextLimitSec = getEffectiveTurnLimitSec(state, player);

    pushMoveLog(state, {
      turn: state.turnNumber,
      playerIndex: player.index,
      teamId: player.teamId,
      playerName: player.name,
      playerColor: player.color.hex,
      type: 'timeout_pass',
      count: player.consecutiveTimeouts,
      nextLimitSec
    });

    if (state.consecutiveSwaps >= state.players.length * 2) {
      resolveStalemateWinner(state, false);
      return { ok: true, ended: true, stalemate: true, timedOutPlayerIndex: player.index };
    }

    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    state.turnNumber++;
    state.freeRedrawsThisTurn = 0;
    state.usedFastSwapThisTurn = false;
    return { ok: true, ended: false, timeoutCount: player.consecutiveTimeouts, nextLimitSec, timedOutPlayerIndex: player.index };
  }

  // ==================== DEAD-HAND DETECTOR & FREE FULL REDRAW ====================
  function collectPlayerTargetSets(state, player) {
    const maxP = Math.min(2, player.parensLeft);
    const wanted0 = new Set();
    const wanted1 = new Set();
    const wanted2 = new Set();

    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        const cell = state.board[r][c];
        if (cell.owner === null) {
          wanted0.add(cell.value);
          if (maxP >= 1) wanted1.add(cell.value);
          if (maxP >= 2) wanted2.add(cell.value);
        } else if (cell.ownerTeam !== player.teamId) {
          const sl = cell.sealLevel || 0;
          if (sl === 0 && maxP >= 1) {
            wanted1.add(cell.value);
            if (maxP >= 2) wanted2.add(cell.value);
          } else if (sl === 1 && maxP >= 2) {
            wanted2.add(cell.value);
          }
        }
      }
    }

    return {
      maxP,
      wanted0,
      wanted1,
      wanted2,
      hasTarget: wanted0.size + wanted1.size + wanted2.size > 0
    };
  }

  function uniquePerms(items, k, keyFn) {
    const sorted = items.slice().sort((a, b) => {
      const ka = keyFn(a), kb = keyFn(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const used = new Array(sorted.length).fill(false);
    const cur = new Array(k);
    const results = [];

    function bt(depth) {
      if (depth === k) {
        results.push(cur.slice());
        return;
      }
      for (let i = 0; i < sorted.length; i++) {
        if (used[i]) continue;
        if (i > 0 && keyFn(sorted[i]) === keyFn(sorted[i - 1]) && !used[i - 1]) continue;
        used[i] = true;
        cur[depth] = sorted[i];
        bt(depth + 1);
        used[i] = false;
      }
    }

    bt(0);
    return results;
  }

  function needsParenLeftExpr(parentOp, childOp) {
    if (!childOp) return false;
    return (parentOp === '*' || parentOp === '/') && (childOp === '+' || childOp === '-');
  }

  function needsParenRightExpr(parentOp, childOp) {
    if (!childOp) return false;
    if (parentOp === '*' && (childOp === '+' || childOp === '-')) return true;
    if (parentOp === '-' && (childOp === '+' || childOp === '-')) return true;
    if (parentOp === '/') return true;
    return false;
  }

  function buildExprTokens(node, out) {
    if (!node.op) {
      out.push({ type: 'num', value: node.card.value, cardId: node.card.id });
      return out;
    }
    const op = node.opCard.value;
    const pLeft = needsParenLeftExpr(op, node.left.op);
    const pRight = needsParenRightExpr(op, node.right.op);
    if (pLeft) out.push({ type: 'lparen' });
    buildExprTokens(node.left, out);
    if (pLeft) out.push({ type: 'rparen' });
    out.push({ type: 'op', value: op, cardId: node.opCard.id });
    if (pRight) out.push({ type: 'lparen' });
    buildExprTokens(node.right, out);
    if (pRight) out.push({ type: 'rparen' });
    return out;
  }

  function makeExprLeaf(card) {
    return { card, op: null, val: frac(card.value, 1), parens: 0 };
  }

  function combineExprNodes(left, opCard, right) {
    const op = opCard.value;
    const val = applyOp(op, left.val, right.val);
    if (!val) return null;
    const parens = left.parens + right.parens +
      (needsParenLeftExpr(op, left.op) ? 1 : 0) +
      (needsParenRightExpr(op, right.op) ? 1 : 0);
    return { left, right, op, opCard, val, parens };
  }

  // Shared expression tree enumerator (used by both dead-hand detector and Bot)
  function enumeratePlayerExpressions(player, visitor, maxOps) {
    const nums = player.handNums;
    const ops = player.handOps;
    const opLimit = (maxOps >= 1 && maxOps <= 3) ? maxOps : 3;
    const allLeaves = nums.map(makeExprLeaf);

    for (let k = 1; k <= opLimit; k++) {
      if (allLeaves.length < k + 1 || ops.length < k) continue;
      const nPerms = uniquePerms(allLeaves, k + 1, l => l.card.value);
      const oPerms = uniquePerms(ops, k, c => c.value);

      for (let ni = 0; ni < nPerms.length; ni++) {
        const leaves = nPerms[ni];
        for (let oi = 0; oi < oPerms.length; oi++) {
          const op = oPerms[oi];
          if (k === 1) {
            if ((op[0].value === '+' || op[0].value === '*') && leaves[0].card.value > leaves[1].card.value) {
              continue;
            }
            if (visitor(combineExprNodes(leaves[0], op[0], leaves[1]), 1)) return true;
          } else if (k === 2) {
            const skip01 = (op[0].value === '+' || op[0].value === '*') && leaves[0].card.value > leaves[1].card.value;
            if (!skip01) {
              const t1L = combineExprNodes(leaves[0], op[0], leaves[1]);
              if (t1L && visitor(combineExprNodes(t1L, op[1], leaves[2]), 2)) return true;
            }
            const skip12 = (op[1].value === '+' || op[1].value === '*') && leaves[1].card.value > leaves[2].card.value;
            if (!skip12) {
              const t2R = combineExprNodes(leaves[1], op[1], leaves[2]);
              if (t2R && visitor(combineExprNodes(leaves[0], op[0], t2R), 2)) return true;
            }
          } else {
            const skip01 = (op[0].value === '+' || op[0].value === '*') && leaves[0].card.value > leaves[1].card.value;
            const skip12 = (op[1].value === '+' || op[1].value === '*') && leaves[1].card.value > leaves[2].card.value;
            const skip23 = (op[2].value === '+' || op[2].value === '*') && leaves[2].card.value > leaves[3].card.value;
            const ab = skip01 ? null : combineExprNodes(leaves[0], op[0], leaves[1]);
            const bc = skip12 ? null : combineExprNodes(leaves[1], op[1], leaves[2]);
            const cd = skip23 ? null : combineExprNodes(leaves[2], op[2], leaves[3]);

            if (ab) {
              const abc = combineExprNodes(ab, op[1], leaves[2]);
              if (abc && visitor(combineExprNodes(abc, op[2], leaves[3]), 3)) return true;
              if (cd && visitor(combineExprNodes(ab, op[1], cd), 3)) return true;
            }
            if (bc) {
              const abc = combineExprNodes(leaves[0], op[0], bc);
              if (abc && visitor(combineExprNodes(abc, op[2], leaves[3]), 3)) return true;
              const bcd = combineExprNodes(bc, op[2], leaves[3]);
              if (bcd && visitor(combineExprNodes(leaves[0], op[0], bcd), 3)) return true;
            }
            if (cd) {
              const bcd = combineExprNodes(leaves[1], op[1], cd);
              if (bcd && visitor(combineExprNodes(leaves[0], op[0], bcd), 3)) return true;
            }
          }
        }
      }
    }

    return false;
  }

  function hasAnyLegalClaimMove(state, player) {
    const targets = collectPlayerTargetSets(state, player);
    if (!targets.hasTarget) return false;
    const { maxP, wanted0, wanted1, wanted2 } = targets;

    function matchesTarget(v, parens) {
      if (parens === 0) return wanted0.has(v);
      if (parens === 1) return wanted1.has(v);
      if (parens === 2) return wanted2.has(v);
      return false;
    }

    return enumeratePlayerExpressions(player, (node) => {
      if (!node || node.val.d !== 1 || node.val.n <= 0 || node.parens > maxP) return false;
      const v = node.val.n;
      if (!matchesTarget(v, node.parens)) return false;
      const toks = buildExprTokens(node, []);
      const ev = evaluateExpression(toks);
      return ev.valid && ev.value === v && ev.parenPairs <= maxP && matchesTarget(ev.value, ev.parenPairs);
    });
  }

  function getDeadHandStatus(state) {
    const used = state.freeRedrawsThisTurn || 0;
    if (isGameEnded(state)) {
      return {
        isDead: false,
        canFreeRedraw: false,
        noBoardTargets: false,
        redrawsUsed: used,
        maxRedraws: MAX_FREE_REDRAWS_PER_TURN
      };
    }

    const player = state.players[state.currentPlayerIndex];
    const targets = collectPlayerTargetSets(state, player);
    if (!targets.hasTarget) {
      return {
        isDead: true,
        canFreeRedraw: false,
        noBoardTargets: true,
        redrawsUsed: used,
        maxRedraws: MAX_FREE_REDRAWS_PER_TURN
      };
    }

    const hasMove = hasAnyLegalClaimMove(state, player);
    return {
      isDead: !hasMove,
      canFreeRedraw: !hasMove && used < MAX_FREE_REDRAWS_PER_TURN,
      noBoardTargets: false,
      redrawsUsed: used,
      maxRedraws: MAX_FREE_REDRAWS_PER_TURN
    };
  }

  function applyFreeDeadHandRedraw(state) {
    if (!state || (state.freeRedrawsThisTurn || 0) >= MAX_FREE_REDRAWS_PER_TURN) {
      return { ok: false, reason: 'redraw_limit_reached' };
    }
    const status = getDeadHandStatus(state);
    if (!status.canFreeRedraw) return { ok: false };

    const player = state.players[state.currentPlayerIndex];
    const oldNums = player.handNums.slice();
    const oldOps = player.handOps.slice();

    player.handNums = [];
    player.handOps = [];

    // Draw fresh full hand FIRST, then return old dead hand directly to draw piles (never to discard)
    const flags = refillHand(state, player);

    const rng = state._rng || Math.random;
    if (oldNums.length > 0) {
      for (let i = 0; i < oldNums.length; i++) state.numDraw.push(oldNums[i]);
      shuffle(state.numDraw, rng);
    }
    if (oldOps.length > 0) {
      for (let i = 0; i < oldOps.length; i++) state.opDraw.push(oldOps[i]);
      shuffle(state.opDraw, rng);
    }
    ensureNonEmptyDraw(state, flags);

    state.freeRedrawsThisTurn = (state.freeRedrawsThisTurn || 0) + 1;

    pushMoveLog(state, {
      turn: state.turnNumber,
      playerIndex: player.index,
      teamId: player.teamId,
      playerName: player.name,
      playerColor: player.color.hex,
      type: 'dead_redraw',
      attempt: state.freeRedrawsThisTurn,
      maxAttempts: MAX_FREE_REDRAWS_PER_TURN
    });
    pushReshuffleLog(state, flags);

    const nextStatus = getDeadHandStatus(state);
    return {
      ok: true,
      attempt: state.freeRedrawsThisTurn,
      maxAttempts: MAX_FREE_REDRAWS_PER_TURN,
      stillDead: nextStatus.isDead,
      canFreeRedrawAgain: nextStatus.canFreeRedraw,
      nextStatus
    };
  }

  function findTwinCell(state, r, c) {
    if (!state || !isValidCoord(state.board, r, c)) return null;
    const val = state.board[r][c].value;
    for (let rr = 0; rr < state.size; rr++) {
      for (let cc = 0; cc < state.size; cc++) {
        if ((rr !== r || cc !== c) && state.board[rr][cc].value === val) {
          return { r: rr, c: cc };
        }
      }
    }
    return null;
  }

  // Server-authority view serializer: strips draw-deck order and hides opponents' hands
  // Pass viewerPlayerIndex = -1 only for explicit open-hand spectator views.
  function serializeStateForPlayer(state, viewerPlayerIndex) {
    const openAll = viewerPlayerIndex === -1;
    return {
      size: state.size,
      teamMode: state.teamMode,
      privacyCurtain: state.privacyCurtain,
      initialParens: state.initialParens,
      maxParens: state.maxParens,
      initialFastSwaps: state.initialFastSwaps,
      board: state.board.map(row => row.map(cell => ({
        value: cell.value,
        owner: cell.owner,
        ownerTeam: cell.ownerTeam,
        sealLevel: cell.sealLevel || 0
      }))),
      numDrawCount: state.numDraw.length,
      opDrawCount: state.opDraw.length,
      numDiscard: state.numDiscard.map(c => ({ value: c.value })),
      opDiscard: state.opDiscard.map(c => ({ value: c.value })),
      players: state.players.map(p => {
        const base = {
          index: p.index,
          teamId: p.teamId,
          name: p.name,
          color: p.color,
          isBot: p.isBot,
          botDifficulty: p.botDifficulty,
          handNumCount: p.handNums.length,
          handOpCount: p.handOps.length,
          parensLeft: p.parensLeft,
          parensSpent: p.parensSpent,
          parensEarned: p.parensEarned,
          fastSwapsLeft: p.fastSwapsLeft,
          claimedCount: p.claimedCount,
          sealedCount: p.sealedCount,
          timeBankMs: p.timeBankMs,
          consecutiveTimeouts: p.consecutiveTimeouts,
          wasDisqualified: p.wasDisqualified
        };
        if (openAll || p.index === viewerPlayerIndex) {
          base.handNums = p.handNums.map(c => ({ id: c.id, type: c.type, value: c.value }));
          base.handOps = p.handOps.map(c => ({ id: c.id, type: c.type, value: c.value }));
        }
        return base;
      }),
      teams: state.teams.map(t => ({ ...t })),
      currentPlayerIndex: state.currentPlayerIndex,
      turnNumber: state.turnNumber,
      consecutiveSwaps: state.consecutiveSwaps,
      freeRedrawsThisTurn: state.freeRedrawsThisTurn,
      usedFastSwapThisTurn: Boolean(state.usedFastSwapThisTurn),
      turnTimeLimit: state.turnTimeLimit,
      timeBankInitialMs: state.timeBankInitialMs,
      winner: state.winner,
      winnerTeam: state.winnerTeam,
      winningCells: state.winningCells.map(c => ({ r: c.r, c: c.c })),
      winPattern: state.winPattern,
      isDraw: state.isDraw,
      endedByStalemate: state.endedByStalemate,
      endedByFullBoard: state.endedByFullBoard,
      endedByForfeit: state.endedByForfeit,
      lastMoveCell: state.lastMoveCell ? { r: state.lastMoveCell.r, c: state.lastMoveCell.c } : null,
      moveLog: state.moveLog.slice(0, 20).map(entry => ({ ...entry }))
    };
  }

  global.MathGameEngine = {
    BOARD_NUMBERS_8,
    BOARD_NUMBERS_10,
    getBoardTargetSet,
    NUMBER_DECK_SPEC,
    OPERATOR_DECK_SPEC,
    HAND_NUMBER_COUNT,
    HAND_OPERATOR_COUNT,
    INITIAL_PARENS,
    MAX_PARENS,
    INITIAL_FAST_SWAPS,
    MAX_FREE_REDRAWS_PER_TURN,
    INITIAL_TIME_BANK_MS,
    MAX_CONSECUTIVE_TIMEOUTS,
    TURN_TIME_OPTIONS,
    BOT_DIFFICULTIES,
    DIRS,
    PLAYER_COLORS,
    TEAM_COLORS,
    QUICK_EMOTES,
    QUICK_EMOTE_IDS,
    isGameEnded,
    sanitizePlayerName,
    deductTurnClock,
    resolveMoveSfx,
    frac,
    applyOp,
    displayOp,
    formatExpression,
    formatFraction,
    coordLabel,
    evaluateExpression,
    evaluatePartialPreview,
    generateBoard,
    createGame,
    getCellClaimInfo,
    applyClaimMove,
    applySwapMove,
    applyFastSwapMove,
    getEffectiveTurnLimitSec,
    applyTimeoutMove,
    collectPlayerTargetSets,
    buildExprTokens,
    enumeratePlayerExpressions,
    hasAnyLegalClaimMove,
    getDeadHandStatus,
    applyFreeDeadHandRedraw,
    checkWin,
    findTwinCell,
    serializeStateForPlayer
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.MathGameEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
