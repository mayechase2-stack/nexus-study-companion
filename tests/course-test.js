/* NEXUS — Import → course test (stub AI, no cost). Load on localhost:5555:
     s=document.createElement('script'); s.src='/tests/course-test.js?'+Date.now(); document.head.appendChild(s)
     await NxCourseTest.run()   → report object
   Builds real .pptx/.docx files in the page, imports them, and walks the whole flow. */
(function () {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    function stub() {
        ['auth-overlay', 'nexus-loading-screen'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = 'none'; });
        window.hasPaid = () => true; window.getApiKey = () => 'sk-test'; window._gateFeature = () => true; window.showConfirm = (t, m, cb) => cb();
        window._calls = [];
        const of = window._of || (window._of = window.fetch);
        window.fetch = async (u, o) => {
            const s = String(u); if (!s.includes('api.openai.com')) return of(u, o);
            const b = JSON.parse(o.body), sys = String((b.messages[0] || {}).content || ''), all = b.messages.map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
            let c;
            if (/organize a student/.test(sys)) { const n = (all.match(/^\[\d+\]/mg) || []).length; c = JSON.stringify({ subject: 'Science', title: 'Cell energy', lessons: [{ title: 'ATP basics', summary: 'What ATP is.', chunks: [0, 1] }, { title: 'Glycolysis', summary: 'Splitting glucose.', chunks: [2] }, { title: 'Krebs cycle', summary: 'In the matrix.', chunks: [3, Math.max(0, n - 1)] }], tests: [n - 1], testStyle: '5 multiple choice, vocab-heavy' }); }
            else if (/transcribe/i.test(sys)) c = JSON.stringify({ text: 'Photo notes: mitochondria make ATP.' });
            else if (/study notes/.test(sys)) c = JSON.stringify({ html: '<h3>ATP</h3><ul><li><strong>ATP</strong> — energy currency (Slide 1)</li></ul><h3>Key terms</h3><ul><li>ATP</li></ul>' });
            else if (/flashcards/.test(sys)) c = JSON.stringify({ cards: [{ front: 'ATP', back: 'Energy currency of the cell.', where: 'Slide 1' }, { front: 'Glycolysis', back: 'Splits glucose into 2 pyruvate.', where: 'Slide 2' }] });
            else if (/expert examiner/.test(sys)) { const blocks = all.split(/\n(?=\d+\. )/).filter(x => /^\d+\. /.test(x)); c = JSON.stringify({ answers: blocks.map((bl, i) => { const opts = bl.split('\n').slice(1).map(l => l.replace(/^\s*[A-F]\)\s*/, '').trim()); const k = opts.findIndex(x => /^RIGHT/.test(x)); return { i, pick: k < 0 ? 0 : k, problem: '' }; }) }); }
            else if (/multiple-choice questions/.test(sys)) { const n = /unit test/.test(sys) ? 10 : 6; c = JSON.stringify({ questions: Array.from({ length: n }, (_, i) => ({ q: 'Question ' + (i + 1) + '?', options: ['RIGHT ' + i, 'wrong a', 'wrong b', 'wrong c'], answer: 0, why: 'Because.', where: 'Slide ' + (i + 1) })) }); }
            else c = '<p>Lesson text</p>';
            window._calls.push({ sys: sys.slice(0, 50), len: all.length, json: !!b.response_format, hasCourse: /THE STUDENT'S OWN CLASS MATERIAL/.test(all) });
            if (b.stream) return new Response(new Blob(['data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }) + '\n\ndata: [DONE]\n\n']), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
            return new Response(JSON.stringify({ choices: [{ message: { content: c } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
    }
    async function files() {
        if (!window.JSZip) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
        const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
        const slide = t => '<?xml version="1.0"?><p:sld ' + A + '><p:cSld><p:spTree><p:sp><p:txBody>' + t.map(x => '<a:p><a:r><a:t>' + x + '</a:t></a:r></a:p>').join('') + '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>';
        const pz = new JSZip();
        // file numbers deliberately out of order: the deck shows slide3.xml FIRST
        pz.file('ppt/slides/slide1.xml', slide(['Glycolysis', 'Glucose is split into 2 pyruvate in the cytoplasm.']));
        pz.file('ppt/slides/slide2.xml', slide(['Krebs cycle', 'Runs in the mitochondrial matrix.']));
        pz.file('ppt/slides/slide3.xml', slide(['ATP', 'ATP is the energy currency of the cell.']));
        pz.file('ppt/slides/_rels/slide1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="x" Target="../notesSlides/notesSlide7.xml"/></Relationships>');
        pz.file('ppt/notesSlides/notesSlide7.xml', slide(['Net gain is 2 ATP.', '2']));
        pz.file('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation ' + A + '><p:sldIdLst><p:sldId id="256" r:id="rId9"/><p:sldId id="257" r:id="rId7"/><p:sldId id="258" r:id="rId8"/></p:sldIdLst></p:presentation>');
        pz.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="x" Target="slides/slide1.xml"/><Relationship Id="rId8" Type="x" Target="slides/slide2.xml"/><Relationship Id="rId9" Type="x" Target="slides/slide3.xml"/></Relationships>');
        const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
        const dz = new JSZip(); dz.file('word/document.xml', '<?xml version="1.0"?><w:document ' + W + '><w:body><w:p><w:r><w:t>Unit 4 quiz</w:t></w:r></w:p><w:p><w:r><w:t>1. Where does glycolysis happen? </w:t></w:r><w:r><w:t>A cytoplasm B nucleus</w:t></w:r></w:p></w:body></w:document>');
        return [new File([await pz.generateAsync({ type: 'blob' })], 'Ch4_Cell_Energy.pptx'), new File([await dz.generateAsync({ type: 'blob' })], 'Unit4_quiz.docx'), new File(['The electron transport chain makes about 34 ATP and uses oxygen as the final electron acceptor.'], 'notes.txt', { type: 'text/plain' }), new File(['x'], 'old.ppt')];
    }
    window.NxCourseTest = {
        run: async function () {
            stub(); const R = {}; const fl = await files();
            switchTab('teach'); await sleep(400);
            NxCourse.openImport(); NxCourse.addFiles(fl); await sleep(1500);
            const it = NxCourse.state.imp.items;
            R.read = it.map(i => i.name + ': ' + i.status + (i.error ? ' (' + i.error + ')' : '') + ' → ' + i.chunks.map(c => c.label).join(', '));
            R.slideOrder = it[0].chunks.map(c => c.text.split('\n')[0]).join(' > ');
            R.speakerNotes = /Net gain is 2 ATP/.test((it[0].chunks.find(c => /Glycolysis/.test(c.text)) || {}).text || '');
            document.getElementById('nxcr-paste').value = 'Fermentation regenerates NAD+ when oxygen is missing.';
            await NxCourse.build(); await sleep(300);
            const c = NxCourse.state.open; R.course = c ? { title: c.title, subject: c.subject, lessons: c.lessons.map(l => l.title + ' [' + l.chunks.join(',') + ']'), files: c.files, testStyle: c.testStyle } : null;
            if (!c) return R;
            const L = c.lessons[0];
            await NxCourse.make('notes', L.id); R.notes = !!c.cache['notes:' + L.id] && /Key terms/.test(c.cache['notes:' + L.id]);
            R.notesShown = !!document.querySelector('.nxcr-notes');
            NxCourse.tab('cards'); await NxCourse.make('cards', L.id); R.cards = (c.cache['cards:' + L.id] || []).length;
            NxCourse.tab('quiz'); await NxCourse.make('quiz', L.id); const qs = c.cache['quiz:' + L.id] || []; R.quiz = qs.length; R.quizShuffled = qs.some(q => q.answer !== 0);
            qs.forEach((q, i) => NxCourse.answer('quiz:' + L.id, i, q.answer)); R.lessonDone = L.done; R.lessonBest = L.best;
            NxCourse.pick('test'); await NxCourse.make('quiz', 'test'); R.test = (c.cache['quiz:test'] || []).length;
            R.sourceLine = (document.querySelector('.nxcr-src') || {}).innerText || '(test view has none)';
            NxCourse.pick(L.id);
            R.persisted = (await (async () => { const s = NxCourse.state.list; await NxCourse.mount(); return NxCourse.state.list.length; })());
            window._calls = [];
            NxCourse.teach(L.id); await sleep(1800);
            R.teachSession = document.getElementById('teach-session').style.display;
            R.teachGotCourse = window._calls.some(x => x.hasCourse);
            R.backBar = !!document.querySelector('.nxcr-back');
            NxCourse.backToCourse(); await sleep(200); R.backToCourseView = !!document.querySelector('.nxcr-course');
            // a normal Teaching Board topic afterwards must NOT carry the course material
            NxCourse.close(); window._calls = []; startTeachingTopic('Photosynthesis'); await sleep(1500);
            R.plainTopicClean = !window._calls.some(x => x.hasCourse);
            return R;
        },
        cleanup: async function () { for (const c of NxCourse.state.list) { NxCourse.state.open = c; await new Promise(r => { window.showConfirm = (t, m, cb) => { cb(); setTimeout(r, 200); }; NxCourse.remove(); }); } }
    };
    console.log('[NxCourseTest] ready');
})();
