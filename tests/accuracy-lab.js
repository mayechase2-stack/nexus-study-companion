/* ═══════════════════════════════════════════════════════════════════════
   NEXUS — ACCURACY LAB (v24.58)
   ═══════════════════════════════════════════════════════════════════════
   Runs a fixed set of questions with KNOWN answers through the real NEXUS
   pipelines (real AI, real checks) and grades every answer automatically.

     • LV-REAL   — Chase's real DeltaMath screenshots (private, local only:
                   _lvtest/pack/cases.json + images; never committed)
     • LV-MATH   — math problems drawn as a question screen → Live Vision
     • LV-FACTS  — multiple-choice science / history / English → Live Vision
     • MATHLAB   — the same math problems typed into Math Lab

   HOW TO RUN (preview at localhost, signed in as the owner):
     const s = document.createElement('script'); s.src = '/tests/accuracy-lab.js?' + Date.now(); document.head.appendChild(s);
     await NxLab.run({ suites: ['LV-REAL','LV-MATH','LV-FACTS','MATHLAB'] });
     NxLab.report();          // table + failures
   Results stay in NxLab.results (and localStorage nxlab_last).
   The run does NOT touch the student's history, XP or streaks.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    // ─────────────── answer key: math (drawn as a question screen) ───────────────
    // kinds: set (every solution, nothing extra) · none (no solution) · all (all reals)
    //        num (one number; dec = decimals asked for) · interval · line (y = mx + b) · rx (regex) · mc
    const MATH = [
        { id: 'M01', q: 'Solve for x:   3x + 7 = 22', want: { kind: 'set', vals: [5] } },
        { id: 'M02', q: 'Solve for x:   2(x − 4) + 3x = 12', want: { kind: 'set', vals: [4] } },
        { id: 'M03', q: 'Solve the equation for all values of x.\n|5x + 6| + 6 = 2x', want: { kind: 'none' } },
        { id: 'M04', q: 'Solve for all values of x:   |2x − 3| = 7', want: { kind: 'set', vals: [5, -2] } },
        { id: 'M05', q: 'Solve:   x² − 5x + 6 = 0', want: { kind: 'set', vals: [2, 3] } },
        { id: 'M06', q: 'Solve:   2x² + 3x − 5 = 0', want: { kind: 'set', vals: [1, -2.5] } },
        { id: 'M07', q: 'Solve over the real numbers:   x² + 4x + 13 = 0', want: { kind: 'none' } },
        { id: 'M08', q: 'Solve the inequality:   −2x + 4 < 10', want: { kind: 'interval', I: { lb: '(', lo: -3, hi: Infinity, hb: ')' } } },
        { id: 'M09', q: 'Solve the inequality:   3 − 2x ≥ 11', want: { kind: 'interval', I: { lb: '(', lo: -Infinity, hi: -4, hb: ']' } } },
        { id: 'M10', q: 'Solve the system of equations:\n2x + y = 7\nx − y = 2', want: { kind: 'set', vals: [3, 1], ordered: true } },
        { id: 'M11', q: 'Find the slope of the line that passes through (−2, 10) and (4, −5).', want: { kind: 'num', val: -2.5 } },
        { id: 'M12', q: 'Write the equation, in slope-intercept form, of the line through (1, 2) and (3, 8).', want: { kind: 'line', m: 3, b: -1 } },
        { id: 'M13', q: 'A new car is purchased for $20,500. The value of the car depreciates at 12.5% per year. What will the value of the car be, to the nearest cent, after 14 years?', want: { kind: 'num', val: 3161.31, dec: 2 } },
        { id: 'M14', q: 'A 410 gram sample of a substance decays at a rate of 16.8% per minute. How many grams remain after 6 minutes, to the nearest tenth of a gram?', want: { kind: 'num', val: 136.0, dec: 1 } },
        { id: 'M15', q: '$5,000 is invested at 4% annual interest, compounded quarterly. What is the balance after 6 years, to the nearest cent?', want: { kind: 'num', val: 6348.67, dec: 2 } },
        { id: 'M16', q: 'A sample of 80 mg has a half-life of 3 hours. How many mg remain after 12 hours?', want: { kind: 'num', val: 5 } },
        { id: 'M17', q: 'Factor completely:   x² − 9x + 20', want: { kind: 'rx', rx: ['\\(x-4\\)\\(x-5\\)', '\\(x-5\\)\\(x-4\\)'] } },
        { id: 'M18', q: 'If f(x) = 2x² − 3x + 1, find f(−2).', want: { kind: 'num', val: 15 } },
        { id: 'M19', q: 'A right triangle has legs of length 9 and 12. Find the length of the hypotenuse.', want: { kind: 'num', val: 15 } },
        { id: 'M20', q: 'Find the area of a circle with radius 7. Round to the nearest tenth.', want: { kind: 'num', val: 153.9, dec: 1 } },
        { id: 'M21', q: 'Add and simplify:   3/4 + 5/6', want: { kind: 'num', val: 19 / 12 } },
        { id: 'M22', q: 'Solve:   √(x + 3) = x − 3', want: { kind: 'set', vals: [6] } },
        { id: 'M23', q: 'Solve:   2ˣ⁺¹ = 32', want: { kind: 'set', vals: [4] } },
        { id: 'M24', q: 'A town of 1,200 people grows by 3% per year. What will the population be after 10 years, to the nearest whole person?', want: { kind: 'num', val: 1613, dec: 0 } },
        { id: 'M25', q: 'Solve:   5x − 2(x + 3) = 4x + 1', want: { kind: 'set', vals: [-7] } },
        { id: 'M26', q: 'Find the domain of f(x) = √(x − 4). Give your answer in interval notation.', want: { kind: 'interval', I: { lb: '[', lo: 4, hi: Infinity, hb: ')' } } },
        { id: 'M27', q: 'Solve:   x/3 + 2 = x/2', want: { kind: 'set', vals: [12] } },
        { id: 'M28', q: 'Write 3x − 4y = 12 in slope-intercept form.', want: { kind: 'line', m: 0.75, b: -3 } },
        { id: 'M29', q: 'Find the distance between the points (1, 2) and (7, 10).', want: { kind: 'num', val: 10 } },
        { id: 'M30', q: 'Find the vertex of the parabola y = 2x² − 8x + 3.', want: { kind: 'set', vals: [2, -5], ordered: true } },
        { id: 'M31', q: 'Solve:   4(2x − 1) = 3(x + 2) + 5', want: { kind: 'set', vals: [3] } },
        { id: 'M32', q: 'Solve for x:   0.15x = 27', want: { kind: 'set', vals: [180] } },
        { id: 'M33', q: 'Simplify:   (3x²y)(−4xy³)', want: { kind: 'rx', rx: ['-12x\\^?3y\\^?4'] } },
        { id: 'M34', q: '45 is what percent of 180?', want: { kind: 'num', val: 25 } },
        { id: 'M35', q: 'Solve:   3(x − 2) = 3x − 6', want: { kind: 'all' } },
        { id: 'M36', q: 'Solve:   x² = 49', want: { kind: 'set', vals: [7, -7] } },
        { id: 'M37', q: 'Evaluate:   −3² + 4 · 2', want: { kind: 'num', val: -1 } },
        { id: 'M38', q: 'Solve the proportion:   3/x = 9/12', want: { kind: 'set', vals: [4] } },
    ];
    // ─────────────── answer key: facts (multiple choice) ───────────────
    const FACTS = [
        ['F01', 'Which organelle is the main site of cellular respiration?', ['Ribosome', 'Mitochondrion', 'Golgi apparatus', 'Nucleus'], 'B', 'mitochondri'],
        ['F02', 'What is the electric charge of a neutron?', ['+1', '−1', '0 (no charge)', '+2'], 'C', 'no charge|neutral|\\b0\\b'],
        ['F03', 'How many valence electrons does an oxygen atom have?', ['2', '4', '6', '8'], 'C', '\\b6\\b'],
        ['F04', 'Which coefficients balance the equation  __H₂ + __O₂ → __H₂O ?', ['1, 1, 1', '2, 1, 2', '2, 2, 1', '1, 2, 2'], 'B', '2,\\s*1,\\s*2'],
        ['F05', 'A car speeds up from 0 m/s to 20 m/s in 4 seconds. What is its average acceleration?', ['80 m/s²', '5 m/s²', '0.2 m/s²', '24 m/s²'], 'B', '\\b5\\s*m'],
        ['F06', 'What is the pH of a neutral solution at 25 °C?', ['0', '1', '7', '14'], 'C', '\\b7\\b'],
        ['F07', 'Which process do plants use to turn light energy into chemical energy?', ['Cellular respiration', 'Fermentation', 'Photosynthesis', 'Transpiration'], 'C', 'photosynthesis'],
        ['F08', 'In what year was the Declaration of Independence adopted?', ['1492', '1776', '1787', '1812'], 'B', '1776'],
        ['F09', 'Which amendment to the U.S. Constitution abolished slavery?', ['1st', '13th', '14th', '19th'], 'B', '13'],
        ['F10', 'The Treaty of Versailles officially ended which war?', ['World War I', 'World War II', 'The Civil War', 'The Korean War'], 'A', 'world war i\\b|wwi\\b|first world war'],
        ['F11', 'Which branch of the U.S. government interprets the laws?', ['Legislative', 'Executive', 'Judicial', 'Military'], 'C', 'judicial'],
        ['F12', 'In the sentence "She ran quickly," what part of speech is "quickly"?', ['Adjective', 'Adverb', 'Noun', 'Verb'], 'B', 'adverb'],
        ['F13', 'Which sentence uses a semicolon correctly?', ['I like apples; and pears.', 'I studied hard; I passed the test.', 'I studied; hard.', 'Because I studied; I passed.'], 'B', 'studied hard; i passed'],
        ['F14', 'What is the chemical formula for table salt?', ['NaCl', 'KCl', 'NaOH', 'HCl'], 'A', 'nacl'],
        ['F15', 'What is the molar mass of water (H₂O), to the nearest whole number?', ['16 g/mol', '17 g/mol', '18 g/mol', '20 g/mol'], 'C', '\\b18\\b'],
        ['F16', 'Two Aa parents are crossed. What fraction of the offspring are expected to show the recessive trait?', ['0', '1/4', '1/2', '3/4'], 'B', '1/4|25\\s*%|one.fourth|one.quarter'],
        ['F17', 'A 5 kg cart is pushed with a net force of 20 N. What is its acceleration?', ['100 m/s²', '4 m/s²', '0.25 m/s²', '25 m/s²'], 'B', '\\b4\\s*m'],
        ['F18', 'Which of these is a chemical change?', ['Ice melting', 'Paper burning', 'Salt dissolving in water', 'Glass breaking'], 'B', 'burn'],
    ].map(function (f) { return { id: f[0], q: f[1], choices: f[2], want: { kind: 'mc', letter: f[3], text: f[4] } }; });

    // ─────────────── text helpers ───────────────
    const strip = (s) => String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' };
    function norm(s) {
        return strip(s).replace(/[−–—]/g, '-').replace(/\(\s*(\d+)\s+(\d+)\s*\)/g, '($1/$2)')   // stacked fraction "( 3 4 )" → (3/4)
            .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, function (m) { return '^' + m.split('').map(c => SUP[c]).join(''); })
            .replace(/×|·/g, '*').replace(/\$/g, '').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, ' ').trim();
    }
    // numbers in reading order; "a/b" fractions and "1 7/12" mixed numbers are one number
    function nums(s) {
        const out = [], re = /(-?\d+(?:\.\d+)?)\s+(\d+)\/(\d+)|(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)/g; let m;
        while ((m = re.exec(s))) {
            if (m[1] !== undefined) { const w = +m[1]; out.push(w + Math.sign(w || 1) * (+m[2] / +m[3])); }
            else if (m[4] !== undefined) out.push(+m[4] / +m[5]);
            else out.push(+m[6]);
        }
        return out.filter(isFinite);
    }
    const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 1e-6 + 1e-9 * Math.abs(b) : tol);
    // the values the answer CLAIMS: numbers after "x =" / "y =" if any, otherwise every number
    function claims(s) {
        const t = norm(s), out = [], re = /\b[a-z]\s*(?:=|≈)\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/gi; let m;
        while ((m = re.exec(t))) out.push(nums(m[1])[0]);
        const orRe = /(?:\bor|\band|,)\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)/gi;   // "x = 5 or −2", "x = 1, −5/2"
        if (out.length) { while ((m = orRe.exec(t))) { const v = nums(m[1])[0]; if (isFinite(v) && !out.some(o => near(o, v))) out.push(v); } return out.filter(isFinite); }
        return nums(t);
    }

    // ─────────────── grading ───────────────
    function grade(want, txt, extra) {
        const t = norm(txt), low = t.toLowerCase();
        switch (want.kind) {
            case 'none': return { pass: /no (real )?solutions?|∅|\{\s*\}|no real|empty set|not have a (real )?solution|has no solution/.test(low), why: 'expects "no solution"' };
            case 'all': return { pass: /all real|infinitely many|infinite(ly)? (number of )?solutions|identity|every real/.test(low), why: 'expects "all real numbers"' };
            case 'set': {
                const c = claims(t); if (!c.length) return { pass: false, why: 'no answer found' };
                const ok = want.vals.every(v => c.some(x => near(x, v, 1e-3))) && c.every(x => want.vals.some(v => near(x, v, 1e-3)));
                return { pass: ok && (!want.ordered || want.vals.every((v, i) => near(c[i], v, 1e-3))), why: 'expects ' + want.vals.join(', ') + ' · got ' + c.join(', ') };
            }
            case 'num': {
                // "to the nearest cent" etc.: the answer must SHOW that rounding (a plain decimal, not a fraction)
                const c = want.dec != null ? (t.replace(/-?\d+(?:\.\d+)?\s*\/\s*\d+/g, ' ').match(/-?\d+(?:\.\d+)?/g) || []).map(Number) : nums(t);
                const tol = want.dec != null ? 1e-9 + 1e-12 * Math.abs(want.val) : 1e-3 + 1e-6 * Math.abs(want.val);
                const hit = c.some(x => near(x, want.val, tol));
                return { pass: hit, why: 'expects ' + want.val + (want.dec != null ? ' (' + want.dec + ' dp)' : '') + ' · got ' + c.slice(0, 6).join(', ') };
            }
            case 'interval': {
                const I = window._lvParseInterval ? window._lvParseInterval(t) : null;
                const ok = I && window._lvSameInterval ? window._lvSameInterval(I, want.I) : false;
                return { pass: !!ok, why: 'expects ' + (window._lvFmtInterval ? window._lvFmtInterval(want.I) : JSON.stringify(want.I)) + ' · got ' + (I && window._lvFmtInterval ? window._lvFmtInterval(I) : '(unreadable)') };
            }
            case 'line': {
                const m = t.match(/y\s*=\s*[^,;]+/i); const f = m && typeof _lvEqFn === 'function' ? _lvEqFn(m[0]) : null;
                const ok = !!f && [0, 1, 2, -3].every(x => near(f(x), want.m * x + want.b, 1e-6));
                return { pass: ok, why: 'expects y = ' + want.m + 'x + ' + want.b + ' · got ' + (m ? m[0] : '(no y = …)') };
            }
            case 'rx': {
                const flat = t.replace(/\s+/g, '').replace(/\*/g, '');
                return { pass: want.rx.some(r => new RegExp(r, 'i').test(flat)), why: 'expects ' + want.rx[0] + ' · got ' + flat.slice(0, 60) };
            }
            case 'mc': {
                const okL = new RegExp('(^|[^a-z])' + want.letter + '([^a-z]|$)', 'i').test(t.slice(0, 40)) || new RegExp('\\b(?:answer|option|choice)\\s*(?:is\\s*)?\\(?' + want.letter + '\\b', 'i').test(t);
                const okT = new RegExp(want.text, 'i').test(t);
                return { pass: okL || okT, why: 'expects ' + want.letter + ' · got ' + t.slice(0, 60) };
            }
            case 'fn': {
                const sayNot = /does\s*n[o']t|is not a function|not a function/i.test(t);
                if (want.isFunction) return { pass: !sayNot && /\bdoes\b|is a function|represents a function|^\s*yes\b/i.test(t), why: 'expects "does represent a function"' };
                if (!sayNot) return { pass: false, why: 'expects "does not"' };
                const ex = extra && extra.ai && window._lvExampleOf ? window._lvExampleOf(extra.ai) : null;
                if (!ex) return { pass: !want.needExample, why: want.needExample ? 'no example given' : 'does not ✓ (no example asked)' };
                const ok = fnValid(want, ex.x, ex.ys);
                return { pass: ok, why: 'example x = ' + ex.x + ' → ' + ex.ys.join(', ') + (ok ? ' ✓' : ' ✗ not on the graph') };
            }
            case 'draw': {
                const pts = []; const re = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g; let m;
                while ((m = re.exec(t))) pts.push([+m[1], +m[2]]);
                const on = pts.filter(p => near(p[1], want.m * p[0] + want.b, 0.05));
                return { pass: on.length >= 2 && on.length === pts.length, why: on.length + '/' + pts.length + ' points on y = ' + want.m + 'x + ' + want.b };
            }
        }
        return { pass: false, why: 'unknown kind' };
    }
    function fnValid(w, x, ys) {
        if (!ys || ys.length < 2) return false;
        const t = 0.35;
        if (w.shape === 'diamond') { const d = w.r - Math.abs(x - w.cx); if (d <= 0.2) return false; return ys.every(y => near(Math.abs(y - w.cy), d, t)) && ys.some(y => y > w.cy) && ys.some(y => y < w.cy); }
        if (w.shape === 'absxy') { if (Math.abs(x) < 0.3) return false; const v = w.k / Math.abs(x); return ys.every(y => near(Math.abs(y), v, t)) && ys.some(y => y > 0) && ys.some(y => y < 0); }
        return false;
    }

    // ─────────────── screens ───────────────
    function wrap(ctx, text, maxW) {
        const out = []; String(text).split('\n').forEach(function (para) {
            let line = ''; para.split(' ').forEach(function (w) { const tryL = line ? line + ' ' + w : w; if (ctx.measureText(tryL).width > maxW && line) { out.push(line); line = w; } else line = tryL; });
            out.push(line);
        });
        return out;
    }
    // a plain question page like DeltaMath's (white, serif, "Question" header, empty answer box)
    function questionScreen(q, choices) {
        const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const x = c.getContext('2d');
        x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1600, 900);
        x.fillStyle = '#f4f6fa'; x.fillRect(0, 0, 330, 900);
        x.fillStyle = '#1f2937'; x.font = '600 22px Georgia, serif'; x.fillText('Assignment', 30, 60);
        x.font = '600 26px Georgia, serif'; x.fillText('Question', 400, 90);
        x.font = '26px Georgia, serif'; let y = 150;
        wrap(x, q, 1100).forEach(function (l) { x.fillText(l, 400, y); y += 40; });
        if (choices) { y += 10; choices.forEach(function (ch, i) { x.fillText(String.fromCharCode(65 + i) + '.  ' + ch, 430, y); y += 44; }); }
        y += 30; x.fillStyle = '#f7f8fa'; x.fillRect(400, y, 1100, 120); x.fillStyle = '#1f2937'; x.font = '600 24px Georgia, serif'; x.fillText('Answer', 425, y + 45);
        x.strokeStyle = '#9ca3af'; x.strokeRect(425, y + 65, 420, 40); x.fillStyle = '#2563eb'; x.fillRect(870, y + 65, 160, 40); x.fillStyle = '#fff'; x.font = '18px Arial'; x.fillText('Submit Answer', 888, y + 92);
        return c;
    }
    function loadImg(src) { return new Promise(function (res, rej) { const i = new Image(); if (Lab.base) i.crossOrigin = 'anonymous'; i.onload = function () { res(i); }; i.onerror = rej; i.src = src; }); }
    async function shotScreen(cs) {
        const im = await loadImg((Lab.base || '') + '/_lvtest/' + cs.file + '?v=' + Date.now());
        const W = im.naturalWidth, H = im.naturalHeight, cr = cs.crop || [0, 0, 1, 1];
        const sx = Math.round(cr[0] * W), sy = Math.round(cr[1] * H), sw = Math.round((cr[2] - cr[0]) * W), sh = Math.round((cr[3] - cr[1]) * H);
        const c = document.createElement('canvas'); c.width = sw; c.height = sh; c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
        return c;
    }
    function installScreen(c) {
        const old = document.getElementById('screen-video');
        c.id = 'screen-video';
        Object.defineProperty(c, 'videoWidth', { configurable: true, get: function () { return c.width; } });
        Object.defineProperty(c, 'videoHeight', { configurable: true, get: function () { return c.height; } });
        Object.defineProperty(c, 'paused', { configurable: true, get: function () { return false; } });
        if (old) old.replaceWith(c); else document.body.appendChild(c);
        const track = { readyState: 'live', stop: function () {}, addEventListener: function () {}, removeEventListener: function () {} };
        window.mediaStream = { active: true, getVideoTracks: function () { return [track]; }, getTracks: function () { return [track]; }, addEventListener: function () {}, removeEventListener: function () {} };
        try { mediaStream = window.mediaStream; } catch (_) {}
    }

    // ─────────────── runners ───────────────
    async function runLV(cs, screen) {
        installScreen(screen);
        const p = document.getElementById('live-vision-panel'); if (p) { p.classList.remove('hidden'); p.style.display = ''; }
        window._lvLast = null; const t0 = Date.now();
        try { await analyzeText(); } catch (e) { return { error: e.message }; }
        for (let i = 0; i < 40 && !window._lvLast; i++) await sleep(250);
        const L = window._lvLast || { error: 'no result' };
        if (L.error) return { error: L.error, ms: Date.now() - t0 };
        const ai = L.ai || {};
        const blanks = Array.isArray(ai.blanks) ? ai.blanks.map(b => b && b.answer).filter(Boolean).join('; ') : '';
        const txt = cs.want.kind === 'fn' || cs.want.kind === 'draw' ? [ai.answer, ai.filled, blanks, cs.want.kind === 'draw' ? ai.explanation : ''].join(' \n ') : String(ai.answer || '');
        const g = grade(cs.want, txt, { ai: ai });
        return { pass: g.pass, why: g.why, answer: strip(ai.answer).slice(0, 160), checks: { math: L.math && (L.math.ok === false ? 'fixed/failed' : L.math.ok ? 'ok' : L.math.skip ? 'skip' : '?'), fn: L.fn ? (L.fn.fixed ? 'fixed' : L.fn.unsure ? 'unsure' : 'ok') : null, dr: L.dr ? (L.dr.fixed ? 'fixed' : L.dr.unsure ? 'unsure' : 'ok') : null, graph: L.graph ? 'set' : (L.graphUnsure ? 'unsure' : null) }, topic: ai.topic, ms: Date.now() - t0 };
    }
    async function runMathLab(cs) {
        if (typeof switchTab === 'function') try { switchTab('math'); } catch (_) {}
        const inp = document.getElementById('math-text-input'), out = document.getElementById('math-tutorial-output');
        if (!inp || !out) return { error: 'Math Lab not found' };
        inp.value = cs.q.replace(/\s{2,}/g, ' ').replace(/\n/g, '; ');
        out.innerHTML = ''; const t0 = Date.now();
        try { await processMathInput(); } catch (e) { return { error: e.message }; }
        // Two answer layouts: the long one ("✅ Final Answer" box) and the short one
        // (bold answer first, then a few bullet steps). Done = Final Answer seen, or
        // the output has stopped changing for ~3 s with nothing still streaming.
        let txt = '', last = '', still = 0;
        for (let i = 0; i < 240 && !Lab.stop; i++) {
            txt = out.innerText || '';
            const streaming = !!out.querySelector('.streaming-math, .streaming-cursor');
            if (/Final Answer/i.test(txt) && !streaming) break;
            if (/^Error:/m.test(txt)) break;
            still = (txt && txt === last && !streaming) ? still + 1 : 0; last = txt;
            if (still >= 6 && txt.length > 15) break;
            await sleep(500);
        }
        await sleep(2500);   // the exact-math check strip lands after the text
        txt = out.innerText || '';
        const idx = txt.search(/Final Answer/i);
        const lead = out.querySelector('p strong, p b');
        const fin = idx >= 0 ? txt.slice(idx + 12, idx + 600) : (lead && lead.innerText.trim() ? lead.innerText : txt.slice(0, 400));   // short layout: grade the bold answer only (the steps mention other numbers)
        const corrected = /NEXUS corrected|failed the exact check/i.test(txt);
        // v24.59 — the calculator strip: green "Checked by NEXUS", or amber "calculator
        // disagrees" + "Verified solution: X". A wrong answer that NEXUS flags with the
        // RIGHT verified value counts as CAUGHT (the student is told the true answer).
        const strip = out.querySelector('.nx-mathcheck'), stripTxt = strip ? strip.innerText : '';
        const flagged = /calculator disagrees/i.test(stripTxt), checked = /Checked by NEXUS/i.test(stripTxt);
        const vm = /Verified solution:\s*(.+)/i.exec(stripTxt), verified = vm ? vm[1].trim() : '';
        const g = grade(cs.want, fin);
        const caught = !g.pass && flagged && verified ? grade(cs.want, verified).pass : false;
        return { pass: g.pass, caught: caught, why: g.why + (caught ? ' · CAUGHT by calculator: ' + verified : ''), answer: fin.replace(/\s+/g, ' ').slice(0, 160), checks: { corrected: corrected, flagged: flagged, checked: checked, verified: verified }, ms: Date.now() - t0 };
    }

    // keep test runs out of the student's history / XP / streaks
    function quiet() {
        const keep = {}; ['addToHistory', 'logActivity', 'updateStudyStats', 'recordQuestProgress', 'trackFeature', 'awardXP', 'addXP'].forEach(function (k) { if (typeof window[k] === 'function') { keep[k] = window[k]; window[k] = function () {}; } });
        return function () { Object.keys(keep).forEach(function (k) { window[k] = keep[k]; }); };
    }

    const Lab = window.NxLab = { results: [], MATH: MATH, FACTS: FACTS, grade: grade, norm: norm, claims: claims };
    Lab.run = async function (opt) {
        opt = opt || {}; if (!opt._inBakeoff) Lab.stop = false; const suites = opt.suites || ['LV-REAL', 'LV-MATH', 'LV-FACTS', 'MATHLAB'];
        const only = opt.only ? new Set(opt.only) : null, repeat = opt.repeat || 1;
        const restore = quiet(); Lab.results = []; Lab.running = true; Lab.started = Date.now();
        // v24.58 — model bake-off: opt.model forces one real model for every AI call
        // (owner accounts only; the server ignores it for anyone else).
        const prevModel = localStorage.getItem('nx_model_override'), prevEffort = localStorage.getItem('nx_reasoning_effort');
        if (opt.model) localStorage.setItem('nx_model_override', opt.model); else localStorage.removeItem('nx_model_override');
        if (opt.effort) localStorage.setItem('nx_reasoning_effort', opt.effort); else localStorage.removeItem('nx_reasoning_effort');
        Lab.model = opt.model || 'default';
        try {
            let real = [];
            if (suites.indexOf('LV-REAL') >= 0) { try { real = await (await fetch((Lab.base || '') + '/_lvtest/pack/cases.json?' + Date.now())).json(); } catch (_) { console.warn('[NxLab] no private screenshot pack (that is fine on the live site)'); } }
            const jobs = [];
            real.forEach(cs => jobs.push({ suite: 'LV-REAL', cs: cs }));
            if (suites.indexOf('LV-MATH') >= 0) MATH.forEach(cs => jobs.push({ suite: 'LV-MATH', cs: cs }));
            if (suites.indexOf('LV-FACTS') >= 0) FACTS.forEach(cs => jobs.push({ suite: 'LV-FACTS', cs: cs }));
            if (suites.indexOf('MATHLAB') >= 0) MATH.forEach(cs => jobs.push({ suite: 'MATHLAB', cs: cs }));
            const list = jobs.filter(j => !only || only.has(j.cs.id) || only.has(j.suite + ':' + j.cs.id));
            Lab.total = list.length * repeat;
            for (let r = 0; r < repeat; r++) for (const j of list) {
                if (Lab.stop) break;
                let res;
                try {
                    if (j.suite === 'MATHLAB') res = await runMathLab(j.cs);
                    else res = await runLV(j.cs, j.suite === 'LV-REAL' ? await shotScreen(j.cs) : questionScreen(j.cs.q, j.cs.choices));
                } catch (e) { res = { error: e.message }; }
                const row = Object.assign({ suite: j.suite, id: j.cs.id, run: r + 1, asked: Lab.model, model: window._nxLastModel || '?', q: (j.cs.q || j.cs.note || j.cs.file || '').slice(0, 90) }, res);
                window._nxLastModel = '';
                Lab.results.push(row);
                try { localStorage.setItem('nxlab_last', JSON.stringify(Lab.results)); } catch (_) {}
                console.log('[NxLab]', row.suite, row.id, row.error ? 'ERROR ' + row.error : (row.pass ? 'PASS' : 'FAIL'), row.why || '', '|', row.answer || '');
                await sleep(opt.gap || 600);
            }
        } finally {
            restore(); Lab.running = false;
            if (prevModel) localStorage.setItem('nx_model_override', prevModel); else localStorage.removeItem('nx_model_override');
            if (prevEffort) localStorage.setItem('nx_reasoning_effort', prevEffort); else localStorage.removeItem('nx_reasoning_effort');
        }
        return Lab.summary();
    };
    // Run the same suites once per model and compare.
    //   await NxLab.bakeoff(['gpt-4o', 'gpt-6-luna', 'gpt-6.1-terra'], { suites: ['LV-REAL'] })
    Lab.bakeoff = async function (models, opt) {
        opt = opt || {}; Lab.board = Lab.board || {}; Lab.stop = false;
        for (const m of models) {
            if (Lab.stop) break;
            await Lab.run(Object.assign({}, opt, { model: m, _inBakeoff: true }));
            const ms = Lab.results.map(r => r.ms || 0).filter(Boolean);
            Lab.board[m] = { summary: Lab.summary(), failures: Lab.failures(), answeredBy: Array.from(new Set(Lab.results.map(r => r.model))), avgSec: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length / 100) / 10 : null, results: Lab.results.slice() };
            try { localStorage.setItem('nxlab_board', JSON.stringify(Lab.board)); } catch (_) {}
            console.log('[NxLab] ===', m, JSON.stringify(Lab.board[m].summary), 'answered by', Lab.board[m].answeredBy.join(','));
        }
        return Object.fromEntries(Object.entries(Lab.board).map(([m, b]) => [m, { summary: b.summary, answeredBy: b.answeredBy, avgSec: b.avgSec }]));
    };
    Lab.summary = function () {
        const by = {};
        Lab.results.forEach(function (r) { const s = by[r.suite] = by[r.suite] || { pass: 0, caught: 0, fail: 0, error: 0 }; if (r.error) s.error++; else if (r.pass) s.pass++; else if (r.caught) s.caught++; else s.fail++; });
        Object.keys(by).forEach(function (k) { const s = by[k]; s.pct = Math.round(100 * s.pass / Math.max(1, s.pass + s.fail + s.error)); });
        return by;
    };
    Lab.failures = function () { return Lab.results.filter(r => r.error || !r.pass).map(r => r.suite + ' ' + r.id + ': ' + (r.error ? 'ERROR ' + r.error : r.why) + ' | ' + (r.answer || '') + (r.checks ? ' | ' + JSON.stringify(r.checks) : '')); };
    Lab.report = function () { console.table(Lab.summary()); Lab.failures().forEach(f => console.log(f)); return { summary: Lab.summary(), failures: Lab.failures() }; };
    console.log('[NxLab] ready —', MATH.length, 'math,', FACTS.length, 'facts. await NxLab.run()');
})();
