(function (global) {
  'use strict';

  const E = global.MathGameEngine;
  const TUT_DONE_KEY = 'islem_dortlu_tut_done_v1';

  const SHIELD_SVG = '<svg class="seal-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z"/>' +
    '</svg>';

  const STEPS = [
    {
      title: '1. Temel Kare Alma',
      prompt: 'Kartlarına dokunarak <strong>4 × 6</strong> işlemini kur, sonra parlayan <strong>24</strong> karesine dokun!',
      hint: 'Sırayla 4, ×, 6 kartlarına dokun ve B2 (24) karesini seç.',
      successText: 'Harika! İlk kareni aldın. Boş kareler parantezsiz alınırsa açık (korumasız) kalır.',
      parensLeft: 0,
      targetR: 1,
      targetC: 1,
      targetVal: 24,
      requireSteal: false,
      requireSquareWin: false,
      nums: [4, 6, 3],
      ops: ['*', '+'],
      board: [
        [12, 18, 20, 10],
        [16, 24, 32, 14],
        [9,  12, 15, 28],
        [30, 21, 36, 40]
      ],
      preset: [] // { r, c, ownerTeam, sealLevel }
    },
    {
      title: '2. Parantezle Çal & Mühürle',
      prompt: 'Rakibin açık <strong>32</strong> karesini çalmak için <strong>gerekli parantez</strong> gerekir. <strong>(3 + 5) × 4</strong> kur ve altın parlayan 32 karesine dokun!',
      hint: 'Önce ( aç, sonra 3 + 5 yazıp ) kapa, ardından × 4 ekle ve C2 (32) karesine dokun.',
      successText: 'Mükemmel! Rakibin karesini çaldın ve 1 beyaz kalkanla mühürledin. Tek mührü kırmak için 2 parantez gerekir!',
      parensLeft: 1,
      targetR: 1,
      targetC: 2,
      targetVal: 32,
      requireSteal: true,
      requireSquareWin: false,
      nums: [3, 5, 4],
      ops: ['+', '*'],
      board: [
        [12, 18, 20, 10],
        [16, 24, 32, 14],
        [9,  12, 15, 28],
        [30, 21, 36, 40]
      ],
      preset: [
        { r: 1, c: 1, ownerTeam: 0, sealLevel: 0 },
        { r: 1, c: 2, ownerTeam: 1, sealLevel: 0 }
      ]
    },
    {
      title: '3. 2×2 Kare ile Kazan!',
      prompt: 'Yatay/dikey/çapraz 4\'lü <strong>VEYA 2×2 kare</strong> kazandırır! <strong>7 + 8</strong> (ya da <strong>3 × 5</strong>) kurup <strong>C3 (15)</strong> karesini al ve maçı bitir!',
      hint: '7 + 8 veya 3 × 5 işlemini kur, sonra C3 (15) karesine dokun.',
      successText: 'Tebrikler! 2×2 kareyi tamamlayıp kazandın. Artık gerçek maçlara hazırsın!',
      parensLeft: 0,
      targetR: 2,
      targetC: 2,
      targetVal: 15,
      requireSteal: false,
      requireSquareWin: true,
      nums: [7, 8, 3, 5],
      ops: ['+', '*'],
      board: [
        [12, 18, 20, 10],
        [16, 24, 32, 14],
        [9,  12, 15, 28],
        [30, 21, 36, 40]
      ],
      preset: [
        { r: 1, c: 1, ownerTeam: 0, sealLevel: 0 },
        { r: 1, c: 2, ownerTeam: 0, sealLevel: 1 },
        { r: 2, c: 1, ownerTeam: 0, sealLevel: 0 }
      ]
    }
  ];

  let active = false;
  let stepIdx = 0;
  let stepCompleted = false;
  let hintShown = false;
  let tutTokens = [];
  let tutBoard = [];
  let tutNums = [];
  let tutOps = [];
  let winCoords = [];
  let callbacks = { onOpen: null, onClose: null };

  function sfx(name) {
    const a = global.MathGameAudio;
    if (a && typeof a[name] === 'function') a[name]();
  }

  function isDone() {
    try {
      return Boolean(global.localStorage && global.localStorage.getItem(TUT_DONE_KEY) === '1');
    } catch (e) {
      return false;
    }
  }

  function markDone() {
    try {
      if (global.localStorage) global.localStorage.setItem(TUT_DONE_KEY, '1');
    } catch (e) {}
  }

  function loadStep(idx) {
    stepIdx = idx;
    stepCompleted = false;
    hintShown = false;
    tutTokens = [];
    winCoords = [];

    const spec = STEPS[idx];
    tutBoard = [];
    for (let r = 0; r < 4; r++) {
      const row = [];
      for (let c = 0; c < 4; c++) {
        row.push({ value: spec.board[r][c], owner: null, ownerTeam: null, sealLevel: 0 });
      }
      tutBoard.push(row);
    }
    for (let i = 0; i < spec.preset.length; i++) {
      const p = spec.preset[i];
      tutBoard[p.r][p.c].owner = p.ownerTeam;
      tutBoard[p.r][p.c].ownerTeam = p.ownerTeam;
      tutBoard[p.r][p.c].sealLevel = p.sealLevel;
    }

    tutNums = spec.nums.map((v, i) => ({ id: 'tn_' + i, type: 'num', value: v }));
    tutOps = spec.ops.map((v, i) => ({ id: 'to_' + i, type: 'op', value: v }));
    render();
  }

  function getUsedIds() {
    const s = new Set();
    for (let i = 0; i < tutTokens.length; i++) {
      if (tutTokens[i].cardId) s.add(tutTokens[i].cardId);
    }
    return s;
  }

  function getParenCounts() {
    let l = 0, r = 0, open = 0;
    for (let i = 0; i < tutTokens.length; i++) {
      if (tutTokens[i].type === 'lparen') { l++; open++; }
      else if (tutTokens[i].type === 'rparen') { r++; if (open > 0) open--; }
    }
    return { used: Math.max(l, r), open };
  }

  function render() {
    const body = document.getElementById('tutorial-body');
    const titleEl = document.getElementById('tutorial-title');
    const badgeEl = document.getElementById('tutorial-step-badge');
    if (!body) return;

    const spec = STEPS[stepIdx];
    const evalRes = E.evaluateExpression(tutTokens);
    const usedIds = getUsedIds();
    const pc = getParenCounts();
    const canClaim = !stepCompleted && evalRes.valid && evalRes.value === spec.targetVal &&
      (!spec.requireSteal || (evalRes.parenPairs >= 1 && evalRes.parenPairs <= spec.parensLeft));

    if (titleEl) titleEl.textContent = spec.title;
    if (badgeEl) badgeEl.textContent = (stepIdx + 1) + '/' + STEPS.length;

    const winSet = new Set(winCoords.map((w) => w.r + ',' + w.c));
    body.innerHTML = '';

    // Progress dots
    const prog = document.createElement('div');
    prog.className = 'tut-progress';
    for (let i = 0; i < STEPS.length; i++) {
      const dot = document.createElement('span');
      dot.className = 'tut-dot' + (i === stepIdx ? ' active' : (i < stepIdx ? ' done' : ''));
      dot.textContent = i < stepIdx ? '✓' : String(i + 1);
      prog.appendChild(dot);
    }
    body.appendChild(prog);

    // Prompt
    const promptEl = document.createElement('p');
    promptEl.className = 'tut-prompt';
    promptEl.innerHTML = stepCompleted ? spec.successText : spec.prompt;
    if (stepCompleted) promptEl.classList.add('success');
    body.appendChild(promptEl);

    if (hintShown && !stepCompleted) {
      const hintEl = document.createElement('div');
      hintEl.className = 'tut-hint-box';
      hintEl.textContent = '💡 ' + spec.hint;
      body.appendChild(hintEl);
    }

    // Mini 4x4 board
    const gridWrap = document.createElement('div');
    gridWrap.className = 'tut-board-wrap';
    const grid = document.createElement('div');
    grid.className = 'tut-board-grid';

    grid.appendChild(document.createElement('div'));
    for (let c = 0; c < 4; c++) {
      const ch = document.createElement('div');
      ch.className = 'board-coord';
      ch.textContent = String.fromCharCode(65 + c);
      grid.appendChild(ch);
    }

    for (let r = 0; r < 4; r++) {
      const rh = document.createElement('div');
      rh.className = 'board-coord';
      rh.textContent = String(r + 1);
      grid.appendChild(rh);

      for (let c = 0; c < 4; c++) {
        const cell = tutBoard[r][c];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'board-cell tut-cell';
        const isTarget = r === spec.targetR && c === spec.targetC;

        if (cell.owner === 0) {
          btn.classList.add('owned');
          btn.style.background = '#2563EB';
          btn.style.borderColor = '#1D4ED8';
          btn.style.color = '#ffffff';
          if (cell.sealLevel > 0) {
            btn.classList.add('sealed');
            btn.innerHTML = cell.value + '<span class="seal-badges">' + SHIELD_SVG + '</span>';
          } else {
            btn.textContent = String(cell.value);
          }
        } else if (cell.owner === 1) {
          btn.classList.add('owned');
          btn.style.background = '#DC2626';
          btn.style.borderColor = '#B91C1C';
          btn.style.color = '#ffffff';
          btn.textContent = String(cell.value);
        } else {
          btn.textContent = String(cell.value);
        }

        if (winSet.has(r + ',' + c)) {
          btn.classList.add('winning-cell');
        } else if (canClaim && isTarget) {
          btn.classList.add(spec.requireSteal ? 'eligible-steal' : 'eligible-claim');
        } else if (!stepCompleted && isTarget) {
          btn.classList.add('tut-target-pulse');
        }

        btn.addEventListener('click', () => handleCellClick(r, c, evalRes, canClaim));
        grid.appendChild(btn);
      }
    }
    gridWrap.appendChild(grid);
    body.appendChild(gridWrap);

    // Expression bar
    const expr = document.createElement('div');
    expr.className = 'expr-display tut-expr';
    if (evalRes.valid && (!spec.requireSteal || evalRes.parenPairs >= 1)) expr.classList.add('valid');
    else if (tutTokens.length > 0 && (evalRes.errorCode === 'redundant_paren' || evalRes.errorCode === 'syntax' || evalRes.errorCode === 'paren_unbalanced' || evalRes.errorCode === 'useless_term')) expr.classList.add('error');

    if (tutTokens.length === 0) {
      const ph = document.createElement('span');
      ph.className = 'expr-placeholder';
      ph.textContent = stepCompleted ? 'Adım tamamlandı ✓' : 'Aşağıdaki kartlarla işlemi kur…';
      expr.appendChild(ph);
    } else {
      const badSet = new Set();
      if (evalRes.redundantIndices) evalRes.redundantIndices.forEach((idx) => badSet.add(idx));
      if (evalRes.uselessIndices) evalRes.uselessIndices.forEach((idx) => badSet.add(idx));
      for (let i = 0; i < tutTokens.length; i++) {
        const t = tutTokens[i];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'expr-token';
        if (t.type === 'num') chip.textContent = String(t.value);
        else if (t.type === 'op') { chip.classList.add('op'); chip.textContent = E.displayOp(t.value); }
        else { chip.classList.add('paren'); chip.textContent = t.type === 'lparen' ? '(' : ')'; }
        if (badSet.has(i)) chip.classList.add('redundant');
        chip.disabled = stepCompleted;
        chip.addEventListener('click', () => {
          tutTokens.splice(i, 1);
          sfx('deleteTap');
          render();
        });
        expr.appendChild(chip);
      }
    }
    body.appendChild(expr);

    // Controls
    const ctrls = document.createElement('div');
    ctrls.className = 'expr-controls';
    const leftC = document.createElement('div');
    leftC.className = 'paren-btns';
    if (spec.parensLeft > 0) {
      const lp = document.createElement('button');
      lp.type = 'button';
      lp.className = 'btn btn-sm paren-btn';
      lp.textContent = '(';
      lp.disabled = stepCompleted || pc.used >= spec.parensLeft;
      lp.addEventListener('click', () => { tutTokens.push({ type: 'lparen' }); sfx('parenTap'); render(); });
      const rp = document.createElement('button');
      rp.type = 'button';
      rp.className = 'btn btn-sm paren-btn';
      rp.textContent = ')';
      rp.disabled = stepCompleted || pc.open <= 0;
      rp.addEventListener('click', () => { tutTokens.push({ type: 'rparen' }); sfx('parenTap'); render(); });
      leftC.appendChild(lp);
      leftC.appendChild(rp);
    }
    const rightC = document.createElement('div');
    rightC.className = 'tut-btn-group';
    const bs = document.createElement('button');
    bs.type = 'button';
    bs.className = 'btn btn-sm';
    bs.textContent = '← Sil';
    bs.disabled = stepCompleted || tutTokens.length === 0;
    bs.addEventListener('click', () => { tutTokens.pop(); sfx('deleteTap'); render(); });
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'btn btn-sm';
    clr.textContent = 'Temizle';
    clr.disabled = stepCompleted || tutTokens.length === 0;
    clr.addEventListener('click', () => { tutTokens = []; sfx('deleteTap'); render(); });
    rightC.appendChild(bs);
    rightC.appendChild(clr);
    ctrls.appendChild(leftC);
    ctrls.appendChild(rightC);
    body.appendChild(ctrls);

    // Status line
    const status = document.createElement('div');
    status.className = 'eval-status tut-status';
    if (stepCompleted) {
      status.classList.add('ok');
      status.textContent = stepIdx === STEPS.length - 1 ? '🏆 Öğretici tamamlandı!' : '✓ Doğru hamle! Devam etmek için Sonraki Adım\'a dokun.';
    } else if (tutTokens.length === 0) {
      status.textContent = 'Hedef kare: ' + E.coordLabel(spec.targetR, spec.targetC) + ' (' + spec.targetVal + ')';
    } else if (!evalRes.valid) {
      if (evalRes.errorCode === 'redundant_paren' || evalRes.errorCode === 'useless_term' || evalRes.errorCode === 'syntax' || evalRes.errorCode === 'paren_unbalanced') {
        status.classList.add('err');
      }
      status.textContent = evalRes.errorMessage;
    } else if (evalRes.value !== spec.targetVal) {
      status.classList.add('warn');
      status.textContent = 'Sonuç = ' + evalRes.value + ' — hedefimiz ' + spec.targetVal + '.';
    } else if (spec.requireSteal && evalRes.parenPairs < 1) {
      status.classList.add('warn');
      status.textContent = 'Rakip karesini çalmak için gerekli parantez kullanmalısın!';
    } else {
      status.classList.add(spec.requireSteal ? 'seal' : 'ok');
      status.textContent = '✓ Sonuç = ' + evalRes.value + ' — parlayan ' + E.coordLabel(spec.targetR, spec.targetC) + ' karesine dokun!';
    }
    body.appendChild(status);

    // Hand cards
    const handRow = document.createElement('div');
    handRow.className = 'card-row tut-hand';
    for (let i = 0; i < tutNums.length; i++) {
      const c = tutNums[i];
      const used = usedIds.has(c.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'game-card tut-card' + (used ? ' used' : '');
      b.textContent = String(c.value);
      b.disabled = stepCompleted || used;
      b.addEventListener('click', () => {
        tutTokens.push({ type: 'num', value: c.value, cardId: c.id });
        sfx('cardTap');
        render();
      });
      handRow.appendChild(b);
    }
    for (let i = 0; i < tutOps.length; i++) {
      const c = tutOps[i];
      const used = usedIds.has(c.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'game-card op-card tut-card' + (used ? ' used' : '');
      b.textContent = E.displayOp(c.value);
      b.disabled = stepCompleted || used;
      b.addEventListener('click', () => {
        tutTokens.push({ type: 'op', value: c.value, cardId: c.id });
        sfx('cardTap');
        render();
      });
      handRow.appendChild(b);
    }
    body.appendChild(handRow);

    // Footer actions
    const footer = document.createElement('div');
    footer.className = 'tut-footer';
    const leftBtns = document.createElement('div');
    leftBtns.className = 'tut-btn-group';
    if (!stepCompleted) {
      const hintBtn = document.createElement('button');
      hintBtn.type = 'button';
      hintBtn.className = 'btn btn-sm';
      hintBtn.textContent = '💡 İpucu';
      hintBtn.addEventListener('click', () => {
        hintShown = true;
        render();
      });
      leftBtns.appendChild(hintBtn);
    }
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'btn btn-sm btn-ghost';
    skipBtn.textContent = stepCompleted ? 'Kapat' : 'Atla';
    skipBtn.addEventListener('click', () => close());
    leftBtns.appendChild(skipBtn);
    footer.appendChild(leftBtns);

    if (stepCompleted) {
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-primary btn-sm';
      if (stepIdx < STEPS.length - 1) {
        nextBtn.textContent = 'Sonraki Adım →';
        nextBtn.addEventListener('click', () => loadStep(stepIdx + 1));
      } else {
        nextBtn.textContent = 'Oyuna Başla!';
        nextBtn.addEventListener('click', () => close());
      }
      footer.appendChild(nextBtn);
    }

    body.appendChild(footer);
  }

  function handleCellClick(r, c, evalRes, canClaim) {
    if (stepCompleted) return;
    const spec = STEPS[stepIdx];
    if (r !== spec.targetR || c !== spec.targetC || !canClaim) {
      sfx('error');
      return;
    }

    const cell = tutBoard[r][c];
    cell.owner = 0;
    cell.ownerTeam = 0;
    cell.sealLevel = spec.requireSteal ? Math.min(2, evalRes.parenPairs) : 0;
    stepCompleted = true;

    if (spec.requireSquareWin) {
      const win = E.checkWin(tutBoard, r, c, 0);
      if (win && win.cells) winCoords = win.cells;
      markDone();
      sfx('win');
    } else if (spec.requireSteal) {
      sfx('steal');
    } else {
      sfx('claim');
    }
    render();
  }

  function open(cb) {
    callbacks = cb || { onOpen: null, onClose: null };
    active = true;
    loadStep(0);
    if (typeof callbacks.onOpen === 'function') callbacks.onOpen();
  }

  function close(silent) {
    if (!active) return;
    active = false;
    if (!silent && typeof callbacks.onClose === 'function') callbacks.onClose();
  }

  global.MathGameTutorial = {
    open,
    close,
    isDone
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
