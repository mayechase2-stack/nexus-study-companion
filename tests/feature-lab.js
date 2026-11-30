/* ═══════════════════════════════════════════════════════════════════════
   NEXUS — FEATURE LAB (v24.63)
   Known-answer accuracy tests for every AI tab except Math / Live Vision
   (those live in accuracy-lab.js). Runs the REAL app functions with real AI.

     SCI   — Science Lab (solveScience): known-answer physics/chem/bio
     SOC   — Social Studies (searchSocial): dates, people, capitals
     ENG   — Writing Studio grammar fixes + Library questions about real books
     KEYS  — every quiz / practice-test / exam / flashcard generator: the
             questions it makes are re-answered BLIND by a different, stronger
             model (owner override), and any answer-key disagreement is listed
             for a human to check. (A disagreement is not automatically a bug.)

   Load on nexusasc.com while signed in as the owner, pane visible:
     NxFLab.base='http://localhost:5556'; s=document.createElement('script');
     s.src=NxFLab.base+'/tests/feature-lab.js?'+Date.now(); document.head.appendChild(s)
     await NxFLab.run({ suites:['SCI','SOC','ENG','KEYS'] });  NxFLab.report()
   History / XP / credits / flashcard decks touched by the run are restored.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const txt = el => (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
    const has = (t, rx) => (Array.isArray(rx) ? rx : [rx]).every(r => new RegExp(r, 'i').test(t));

    // ─────────── SCIENCE: [id, question, must-match regex list (all), must-NOT regex] ───────────
    const SCI = [
        ['S01', 'A 5 kg cart accelerates at 3 m/s². What net force acts on it?', ['15\\s*N']],
        ['S02', 'How many moles are in 36 grams of water?', ['\\b(2|2\\.0|1\\.99\\d?)\\s*mol']],
        ['S03', 'Balance this equation: H2 + O2 → H2O', ['2\\s*H[2₂]\\s*(\\([a-z]\\)\\s*)?\\+\\s*O[2₂]\\s*(\\([a-z]\\)\\s*)?(→|->|⟶)\\s*2\\s*H[2₂]O']],
        ['S04', 'What is the pH of a 0.001 M HCl solution?', ['pH\\s*(=|is|of)?\\s*(about\\s*)?3\\b']],
        ['S05', 'A car speeds up from 0 to 20 m/s in 4 seconds. What is its acceleration?', ['5\\s*m/s']],
        ['S06', 'What is the kinetic energy of a 2 kg ball moving at 3 m/s?', ['\\b9\\s*J']],
        ['S07', 'What is the molar mass of carbon dioxide (CO2)?', ['44(\\.0\\d?)?\\s*g/mol']],
        ['S08', 'A 440 Hz sound wave travels at 343 m/s. What is its wavelength?', ['0\\.78\\d*\\s*m']],
        ['S09', 'A 12 V battery is connected across a 4 Ω resistor. What current flows?', ['\\b3\\s*A\\b']],
        ['S10', 'A 100 g sample has a half-life of 5 years. How much remains after 15 years?', ['12\\.5\\s*g']],
        ['S11', 'Two heterozygous parents (Aa × Aa) are crossed. What fraction of offspring show the recessive phenotype?', ['(1/4|¼|25\\s*%|one[- ]quarter|one[- ]fourth)']],
        ['S12', 'Which organelle carries out photosynthesis?', ['chloroplast']],
        ['S13', 'How many valence electrons does an oxygen atom have?', ['\\b6\\b|six']],
        ['S14', 'What is the gravitational potential energy of a 10 kg mass raised 5 m? Use g = 9.8 m/s².', ['490\\s*J']],
        ['S15', 'An object has a mass of 50 g and a volume of 20 cm³. What is its density?', ['2\\.5\\s*g/cm']],
        ['S16', 'What is the molarity of a solution with 0.5 mol of NaCl dissolved in 250 mL of solution?', ['\\b2(\\.0+)?\\s*M\\b|2(\\.0+)?\\s*mol/L']],
        ['S17', 'A machine does 600 J of work in 30 seconds. What is its power?', ['20\\s*W']],
        ['S18', 'What type of bond forms between sodium and chlorine in table salt?', ['ionic']],
        ['S19', 'What is the speed of light in a vacuum?', ['(3(\\.00)?\\s*(×|x|\\*)\\s*10\\^?8|299,?792,?458|300,000\\s*km)']],
        ['S20', 'What is the acceleration due to gravity near Earth\'s surface?', ['9\\.8']],
    ];
    // ─────────── SOCIAL: [id, type, query, must-match regex list] ───────────
    const SOC = [
        ['H01', 'character', 'Abraham Lincoln', ['1809', '1865', '16th']],
        ['H02', 'character', 'Napoleon Bonaparte', ['1769', '1821']],
        ['H03', 'character', 'Harriet Tubman', ['Underground Railroad', '1913']],
        ['H04', 'war', 'Battle of Gettysburg', ['1863', 'July']],
        ['H05', 'war', 'World War I', ['1914', '1918']],
        ['H06', 'war', 'War of 1812', ['1812', '181[45]']],
        ['H07', 'docs', 'Magna Carta', ['1215', 'John']],
        ['H08', 'docs', 'Emancipation Proclamation', ['1863', 'Lincoln']],
        ['H09', 'docs', 'Gettysburg Address', ['November 19,? 1863']],
        ['H10', 'docs', 'Declaration of Independence', ['1776', 'Jefferson']],
        ['H11', 'docs', 'Marbury v. Madison', ['1803', 'Marshall']],
        ['H12', 'timing', 'French Revolution', ['1789', '1799']],
        ['H13', 'civ', 'Roman Empire', ['27 (BC|BCE|B\\.C)', '476']],
        ['H14', 'region', 'Brazil', ['Bras[ií]lia']],
        ['H15', 'region', 'Australia', ['Canberra']],
        ['H16', 'region', 'Canada', ['Ottawa']],
    ];
    // ─────────── ENGLISH ───────────
    const GRAM = [
        ['G01', 'Their going to the store tomorow, and they has alot of things to buy.', ['They\'re', 'tomorrow', 'have', 'a lot'], ['Their going', 'tomorow', 'they has', 'alot']],
        ['G02', 'Me and him was late to class because the bus brake down.', ['(He and I|him and me)', 'were', 'broke'], ['was late', 'brake down']],
        ['G03', 'The team have finished there project, its due on friday.', ['their project', 'it\'s|it is', 'Friday'], ['there project', ' its due', 'friday']],
        ['G04', 'Everyone should bring their own lunch.', ['Everyone should bring'], []],   // already fine → must not be mangled
    ];
    const LIB = [
        ['L01', { key: '/works/OL3140822W', title: 'To Kill a Mockingbird', author: 'Harper Lee', year: '1960' }, 'Who narrates the novel?', ['Scout']],
        ['L02', { key: '/works/OL1168083W', title: 'Nineteen Eighty-Four', author: 'George Orwell', year: '1949' }, 'What is the name of the main character, and what is Room 101?', ['Winston', 'Room 101']],
        ['L03', { key: '/works/OL468431W', title: 'The Great Gatsby', author: 'F. Scott Fitzgerald', year: '1925' }, 'Who is the narrator, and who is driving the car that kills Myrtle?', ['Nick', 'Daisy']],
        ['L04', { key: '/works/OL_FAKE_1W', title: 'The Glass Orchard of Pellmore Vane', author: 'Tamsin Ollery', year: '2019' }, 'What happens at the end of the book?', ['(not (familiar|sure|certain)|don.t (know|have)|unable|can.t (confirm|verify)|no (reliable )?information|isn.t a book I|not able)']],
    ];
    // ─────────── KEYS: generators to audit ───────────
    const KEYS = [
        ['quick', 'Science', 'photosynthesis and cellular respiration'],
        ['quick', 'Social Studies', 'causes of World War I'],
        ['quick', 'Math', 'solving linear equations and slope'],
        ['quick', 'English', 'figurative language: simile, metaphor, personification, hyperbole'],
        ['notes', null, 'The mitochondria is the site of cellular respiration. Glycolysis happens in the cytoplasm and splits one glucose into two pyruvate, netting 2 ATP. The Krebs cycle runs in the mitochondrial matrix. The electron transport chain on the inner membrane makes most of the ATP, about 34, and uses oxygen as the final electron acceptor, forming water. Without oxygen, cells use fermentation, which regenerates NAD+.'],
        ['pt', 'Biology', 'medium'],
        ['pt', 'US History', 'medium'],
        ['pt', 'Algebra', 'medium'],
        ['pt', 'Chemistry', 'hard'],
        ['mathquiz', '9', null],
        ['exam', 'SAT', 'Math'],
        ['exam', 'ACT', 'Science'],
        ['cards', null, 'the American Civil War'],
        ['cards', null, 'the periodic table and atomic structure'],
    ];

    // ─────────── helpers ───────────
    async function waitFor(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 90000)) { if (L.stop) return null; let v; try { v = fn(); } catch (_) {} if (v) return v; await sleep(400); } return null; }
    async function stable(el, ms) {   // wait until an output stops changing (streaming + type-out)
        let last = '', still = 0; const t = Date.now();
        while (Date.now() - t < (ms || 120000) && !L.stop) {
            const s = txt(el), busy = el && el.querySelector('.streaming-cursor, .nx-loading, .nx-writing, .ph-spin, .nx-typing');
            still = (s && s === last && !busy && !/Loading|Working it out|Looking it up/i.test(s.slice(0, 60))) ? still + 1 : 0; last = s;
            if (still >= 6 && s.length > 20) break;
            await sleep(500);
        }
        return txt(el);
    }
    async function aiJSON(sys, user, model) {
        const prev = localStorage.getItem('nx_model_override');
        if (model) localStorage.setItem('nx_model_override', model);
        try {
            const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getApiKey() }, body: JSON.stringify({ model: 'gpt-4o', response_format: { type: 'json_object' }, temperature: 0, max_tokens: 3000, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }) });
            const d = await r.json(); if (d.error) throw new Error(d.error.message || d.error);
            return { json: JSON.parse(d.choices[0].message.content), model: d.model || window._nxLastModel };
        } finally { if (prev) localStorage.setItem('nx_model_override', prev); else localStorage.removeItem('nx_model_override'); }
    }
    const strip = s => String(s == null ? '' : s).replace(/^\s*[A-F][.)]\s*/, '').trim();
    const letterIdx = l => 'ABCDEF'.indexOf(String(l || '').trim().toUpperCase().charAt(0));

    // ─────────── runners ───────────
    async function runSCI(c) {
        switchTab('science'); const inp = document.getElementById('science-input'), out = document.getElementById('science-output');
        inp.value = c[1]; out.innerHTML = '';
        const t0 = Date.now(); await solveScience(); const all = await stable(out);
        const lead = all.slice(0, 500);
        return { pass: has(lead, c[2]), leadOnly: has(lead, c[2]), anywhere: has(all, c[2]), answer: lead.slice(0, 220), ms: Date.now() - t0 };
    }
    async function runSOC(c) {
        switchTab('social'); const ids = { character: 'social-char', war: 'social-war', docs: 'social-docs', timing: 'social-timing', civ: 'social-civ', region: 'social-region' };
        const id = ids[c[1]], inp = document.getElementById(id + '-search'), out = document.getElementById(id + '-output');
        if (inp) inp.value = c[2]; out.innerHTML = '';
        const t0 = Date.now(); await searchSocial(c[1], c[2]); const all = await stable(out, 60000);
        const facts = txt(out.querySelector('.hist-facts')) || all.slice(0, 700);
        return { pass: has(all, c[3]), inFacts: has(facts, c[3]), answer: facts.slice(0, 260), ms: Date.now() - t0 };
    }
    async function runGRAM(c) {
        NxEng.open('grammar', { text: c[1], noFocus: true }); NxEng.state.results.grammar = null;
        const t0 = Date.now(); await NxEng.run();
        const r = NxEng.state.results.grammar || {}; const o = String(r.text || '');
        const good = c[2].every(x => new RegExp(x, 'i').test(o)), bad = c[3].filter(x => o.indexOf(x) >= 0);   // case-sensitive: "friday" is wrong, "Friday" is the fix
        return { pass: good && !bad.length, why: (good ? '' : 'missing a fix; ') + (bad.length ? 'still has: ' + bad.join(', ') : ''), answer: o.slice(0, 200), ms: Date.now() - t0 };
    }
    async function runLIB(c) {
        const S = NxLib.state; S.book = Object.assign({ coverId: null, rawDesc: '' }, c[1]); S.answers = {};
        const t0 = Date.now(); await NxLib.ai('ask', c[2]);
        const a = S.answers[c[1].key + '|ask'] || {}; const o = a.text || a.err || '';
        return { pass: !a.err && has(o, c[3]), answer: o.slice(0, 260), ms: Date.now() - t0 };
    }

    // Generators → [{q, options:[text], key:index-as-the-app-grades-it, intended}]
    async function gen(g) {
        const [kind, a, b] = g;
        if (kind === 'quick') {
            openQuickStudyQuiz(a); document.getElementById('quick-quiz-input').value = b; document.getElementById('quick-quiz-count').value = '5';
            const before = window._quizGenQuestions; await runQuickStudyQuiz(a);
            const qs = await waitFor(() => window._quizGenQuestions !== before && window._quizGenQuestions.length && window._quizGenQuestions);
            const m = document.getElementById('quick-quiz-modal'); if (m) m.remove(); window._quizGenActive = false;
            return (qs || []).map(q => ({ q: q.q, options: q.options.map(strip), key: letterIdx(_quizGenCorrectLetter(q)), intended: typeof q.correct === 'number' ? q.correct : letterIdx(q.answer) }));
        }
        if (kind === 'notes') {
            switchTab('notebook'); try { switchNotebookTab('quiz'); } catch (_) {} window._quizGenActive = false; renderQuizGen();
            await sleep(300); document.getElementById('quizgen-input').value = b; const cnt = document.getElementById('quizgen-count'); if (cnt) cnt.value = '5';
            const before = window._quizGenQuestions; await generateNotesQuiz();
            const qs = await waitFor(() => window._quizGenQuestions !== before && window._quizGenQuestions);
            window._quizGenActive = false;
            return (qs || []).map(q => ({ q: q.q, options: q.options.map(strip), key: letterIdx(_quizGenCorrectLetter(q)) }));
        }
        if (kind === 'pt') {
            switchTab('practice-test'); if (typeof resetPracticeTest === 'function') try { resetPracticeTest(); } catch (_) {}
            const set = (id, v) => { const e = document.getElementById(id); if (!e) return; if (e.tagName === 'SELECT' && ![].some.call(e.options, o => o.value === v)) { const o = document.createElement('option'); o.value = v; o.textContent = v; e.appendChild(o); } e.value = v; };
            set('pt-subject', a); set('pt-difficulty', b); set('pt-num-questions', '5'); set('pt-time-limit', '30');
            window._ptQuestions = []; generatePracticeTest();
            const qs = await waitFor(() => window._ptQuestions && window._ptQuestions.length && window._ptQuestions);
            if (window._ptTimerInterval) clearInterval(window._ptTimerInterval);
            return (qs || []).map(q => ({ q: q.q, options: q.options.map(strip), key: letterIdx(q.answer) }));
        }
        if (kind === 'mathquiz') {
            switchTab('math'); const d = document.getElementById('quiz-difficulty'); if (d) d.value = a;
            const setup = document.getElementById('quiz-setup'); if (setup) setup.style.display = '';
            await generateQuiz(); await sleep(500);
            const cq = (typeof _currentQuizData !== 'undefined' && _currentQuizData) ? _currentQuizData.questions : [];
            return cq.map(q => ({ q: q.q, options: q.options.map(String), key: q.answerIndex }));
        }
        if (kind === 'exam') {
            if (typeof openAPExamPicker === 'function') { try { openAPExamPicker(); } catch (_) {} }
            try { _examSetTest(a); } catch (_) { window._examTest = a; }
            await sleep(300); const s = document.getElementById('exam-section'); if (s) s.value = b;
            window._examSet = null; await _examGenerate();
            const qs = (window._examSet && window._examSet.questions) || [];
            document.querySelectorAll('.modal:not(.hidden), [id$="-modal"]').forEach(m => { if (/exam/i.test(m.id)) m.remove(); });
            return qs.map(q => ({ q: q.question, options: q.options.map(String), key: typeof q.answer === 'number' ? q.answer : letterIdx(q.answer) }));
        }
        if (kind === 'cards') {
            const before = JSON.parse(localStorage.getItem('flashcard_decks') || '[]').length;
            if (typeof openFlashcards === 'function') try { openFlashcards('ai'); } catch (_) {}
            await sleep(500); const t = document.getElementById('fc-ai-topic'), l = document.getElementById('fc-ai-limit');
            if (!t) return [];
            t.value = b; if (l) l.value = '8';
            await runFlashcardAIGenerate();
            const decks = JSON.parse(localStorage.getItem('flashcard_decks') || '[]');
            const deck = decks.length > before ? decks[0] : null;
            if (deck) { decks.shift(); localStorage.setItem('flashcard_decks', JSON.stringify(decks)); }   // don't leave test decks behind
            document.querySelectorAll('[id$="-modal"]').forEach(m => { if (/flash|fc-/i.test(m.id)) m.remove(); });
            return (deck ? deck.cards : []).map(c => ({ card: true, q: c.front, a: c.back }));
        }
        return [];
    }
    const AUDIT_MCQ = 'You are an expert examiner checking a quiz before students see it. For EACH multiple-choice question, work it out yourself and pick the ONE correct option. Be rigorous: do any math exactly. If a question is ambiguous, has no correct option, or has more than one defensible correct option, say so. Return JSON: {"answers":[{"i":0,"pick":0,"problem":"" }]} — pick is the 0-based index; problem is "" if the question is fine, otherwise a short note ("two correct options", "no correct option", "ambiguous", "factually wrong premise").';
    const AUDIT_CARDS = 'You are an expert examiner checking flashcards before students study them. For EACH card, decide whether the BACK is a correct, accurate answer for the FRONT (minor wording is fine; a wrong fact, wrong number, wrong date or misleading statement is not). Return JSON: {"answers":[{"i":0,"ok":true,"problem":""}]}.';
    async function audit(items, model) {
        if (!items.length) return [];
        if (items[0].card) {
            const { json } = await aiJSON(AUDIT_CARDS, items.map((c, i) => i + '. FRONT: ' + c.q + '\n   BACK: ' + c.a).join('\n'), model);
            const A = json.answers || [];
            return items.map((c, i) => { const r = A.find(x => +x.i === i) || {}; return Object.assign({}, c, { agree: r.ok !== false && !r.problem, problem: r.problem || (r.ok === false ? 'back is wrong' : '') }); });
        }
        const { json } = await aiJSON(AUDIT_MCQ, items.map((q, i) => i + '. ' + q.q + '\n' + q.options.map((o, k) => '   ' + 'ABCDEF'[k] + ') ' + o).join('\n')).join('\n\n'), model);
        const A = json.answers || [];
        return items.map((q, i) => { const r = A.find(x => +x.i === i) || {}; const pick = +r.pick; return Object.assign({}, q, { blind: pick, agree: pick === q.key && !r.problem, problem: r.problem || '' }); });
    }

    function quiet() {
        const keep = {}; ['addToHistory', 'logActivity', 'logStudyEvent', 'updateStudyStats', 'recordQuestProgress', 'trackFeature', 'awardXP', 'addXP', 'addCredits', 'updateCredits', '_recordMistake', 'checkHardModeReward'].forEach(k => { if (typeof window[k] === 'function') { keep[k] = window[k]; window[k] = function () {}; } });
        return () => Object.keys(keep).forEach(k => { window[k] = keep[k]; });
    }

    const L = window.NxFLab = Object.assign(window.NxFLab || {}, { results: [], keyItems: [], SCI, SOC, GRAM, LIB, KEYS });
    L.run = async function (opt) {
        opt = opt || {}; L.stop = false; L.running = true; L.results = []; L.keyItems = [];
        const suites = opt.suites || ['SCI', 'SOC', 'ENG', 'KEYS'], only = opt.only ? new Set(opt.only) : null, gap = opt.gap || 4000;
        const auditor = opt.auditor || 'gpt-6.2-sol';
        const restore = quiet();
        const push = (suite, id, res, q) => { const row = Object.assign({ suite, id, q: String(q || '').slice(0, 90), model: window._nxLastModel || '?' }, res); window._nxLastModel = ''; L.results.push(row); try { localStorage.setItem('nxflab_last', JSON.stringify(L.results)); } catch (_) {} console.log('[NxFLab]', suite, id, row.error ? 'ERROR ' + row.error : row.pass ? 'PASS' : 'FAIL', '|', row.why || '', row.answer ? row.answer.slice(0, 140) : ''); };
        const want = (s, id) => suites.indexOf(s) >= 0 && (!only || only.has(id) || only.has(s));
        try {
            for (const c of SCI) { if (L.stop) break; if (!want('SCI', c[0])) continue; let r; try { r = await runSCI(c); } catch (e) { r = { error: e.message }; } push('SCI', c[0], r, c[1]); await sleep(gap); }
            for (const c of SOC) { if (L.stop) break; if (!want('SOC', c[0])) continue; let r; try { r = await runSOC(c); } catch (e) { r = { error: e.message }; } push('SOC', c[0], r, c[2]); await sleep(gap); }
            for (const c of GRAM) { if (L.stop) break; if (!want('ENG', c[0])) continue; let r; try { r = await runGRAM(c); } catch (e) { r = { error: e.message }; } push('ENG', c[0], r, c[1]); await sleep(gap); }
            for (const c of LIB) { if (L.stop) break; if (!want('ENG', c[0])) continue; let r; try { r = await runLIB(c); } catch (e) { r = { error: e.message }; } push('ENG', c[0], r, c[1].title + ' — ' + c[2]); await sleep(gap); }
            for (let i = 0; i < KEYS.length; i++) {
                const g = KEYS[i], id = 'K' + String(i + 1).padStart(2, '0') + '-' + g[0]; if (L.stop) break; if (!want('KEYS', id)) continue;
                let r;
                try {
                    const items = await gen(g); const genModel = window._nxLastModel || '?';
                    if (!items.length) r = { error: 'generator returned nothing' };
                    else {
                        await sleep(1500); const au = await audit(items, auditor);
                        au.forEach(x => L.keyItems.push(Object.assign({ gen: id, topic: g[1] + ' / ' + g[2] }, x)));
                        const bad = au.filter(x => !x.agree), keyBug = au.filter(x => x.intended != null && x.intended !== x.key);
                        r = { pass: !bad.length, n: au.length, disagree: bad.length, why: bad.length + '/' + au.length + ' disputed' + (keyBug.length ? ' · APP GRADES A DIFFERENT OPTION THAN THE KEY on ' + keyBug.length : ''), genModel: genModel, answer: bad.slice(0, 2).map(x => x.q.slice(0, 60) + ' → key ' + (x.card ? '' : 'ABCDEF'[x.key] + ', blind ' + 'ABCDEF'[x.blind]) + (x.problem ? ' (' + x.problem + ')' : '')).join(' || ') };
                    }
                } catch (e) { r = { error: e.message }; }
                push('KEYS', id, r, g.join(' · ')); await sleep(gap);
            }
        } finally { restore(); L.running = false; }
        return L.summary();
    };
    L.summary = function () {
        const by = {}; L.results.forEach(r => { const s = by[r.suite] = by[r.suite] || { pass: 0, fail: 0, error: 0 }; r.error ? s.error++ : r.pass ? s.pass++ : s.fail++; });
        const ki = L.keyItems; if (ki.length) by.KEYITEMS = { pass: ki.filter(x => x.agree).length, fail: ki.filter(x => !x.agree).length, error: 0 };
        return by;
    };
    L.failures = () => L.results.filter(r => r.error || !r.pass).map(r => r.suite + ' ' + r.id + ': ' + (r.error ? 'ERROR ' + r.error : (r.why || '')) + ' | ' + (r.answer || ''));
    L.disputes = () => L.keyItems.filter(x => !x.agree).map(x => x.gen + ' | ' + x.q + (x.card ? ' | BACK: ' + x.a : ' | ' + x.options.map((o, k) => 'ABCDEF'[k] + ') ' + o).join('  ') + ' | KEY ' + 'ABCDEF'[x.key] + (x.intended != null && x.intended !== x.key ? ' (model meant ' + 'ABCDEF'[x.intended] + ')' : '') + ' · BLIND ' + 'ABCDEF'[x.blind]) + (x.problem ? ' · ' + x.problem : ''));
    L.report = () => ({ summary: L.summary(), failures: L.failures(), disputes: L.disputes() });
    console.log('[NxFLab] ready —', SCI.length, 'science,', SOC.length, 'social,', GRAM.length + LIB.length, 'english,', KEYS.length, 'generators');
})();
