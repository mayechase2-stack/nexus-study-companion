/* NEXUS UI crawler — opens every view and clicks every SAFE control, recording
   JS errors / unhandled rejections / console.error per click.
   Load:  const s=document.createElement('script'); s.src='/tests/ui-crawler.js?'+Date.now(); document.head.appendChild(s);
   Run:   NxCrawl.run()   →  NxCrawl.report()
   Safety: never clicks anything that deletes, buys, pays, sends, signs out, submits,
   exports or uploads; AI calls are stubbed (no cost); window.open/confirm/prompt are stubbed. */
(function () {
    const DENY = /delete|remove|clear|reset|sign ?out|log ?out|buy|purchase|pay\b|payment|subscribe|cancel|upgrade|checkout|export|download|import|restore|backup|wipe|erase|unlink|disconnect|report|submit|send|post\b|publish|share|invite|redeem|claim|unlock|equip|apply code|stripe|billing|plan|close account|leave|kick|ban|block|mute|forget|logout|google|apple|microsoft|github|discord|email me|verify|resend|password|pin|owner|dev mode|admin|danger|factory|nuke|purge|refund/i;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const C = window.NxCrawl = { results: [], errors: [], running: false, stop: false };
    let cur = null;
    function rec(kind, msg) { const m = String(msg || '').slice(0, 300); if (/ResizeObserver|favicon|net::ERR|Failed to load resource|AbortError/i.test(m)) return; C.errors.push({ kind, msg: m, at: cur }); }
    if (!window._nxCrawlHooked) {
        window._nxCrawlHooked = true;
        window.addEventListener('error', e => rec('error', (e.message || '') + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno));
        window.addEventListener('unhandledrejection', e => rec('rejection', e.reason && (e.reason.stack || e.reason.message) || e.reason));
        const ce = console.error; console.error = function () { rec('console', Array.from(arguments).map(a => a && a.message || String(a)).join(' ')); return ce.apply(console, arguments); };
    }
    function stubs() {
        window.confirm = () => false; window.prompt = () => null; window.alert = () => {};
        window.open = () => null;
        const of = window._crawlFetch || (window._crawlFetch = window.fetch);
        window.fetch = async (u, o) => {
            const s = String(u);
            if (s.includes('api.openai.com') || s.includes('/functions/v1/')) {
                let json = false; try { json = !!(JSON.parse(o && o.body || '{}').response_format); } catch (_) {}
                const content = json ? '{"ok":true,"questions":[],"items":[],"cards":[]}' : '<p>Stub answer.</p>';
                if (o && o.body && /"stream":true/.test(o.body)) {
                    const sse = 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n';
                    return new Response(new Blob([sse]), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
                }
                return new Response(JSON.stringify({ choices: [{ message: { content } }], content }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (/supabase\.co/.test(s) && o && o.method && o.method !== 'GET') return new Response('{}', { status: 200 });
            return of(u, o);
        };
    }
    function visible(el) { if (!el || el.disabled) return false; const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none'; }
    function label(el) { return ((el.innerText || el.value || el.title || el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('onclick') || '')).replace(/\s+/g, ' ').trim().slice(0, 80); }
    function closeOverlays() {
        document.querySelectorAll('.modal:not(.hidden), [id$="-modal"]').forEach(m => { if (getComputedStyle(m).display !== 'none') { m.classList.add('hidden'); if (m.style.display === 'flex' || m.style.display === 'block') m.style.display = 'none'; } });
        ['quick-quiz-modal', 'nexus-verify-modal'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        ['auth-overlay', 'nexus-loading-screen'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = 'none'; });
    }
    C.run = async function (opt) {
        opt = opt || {}; stubs(); C.results = []; C.errors = []; C.running = true; C.stop = false;
        const views = opt.views || Array.from(document.querySelectorAll('.view')).map(v => v.id.replace(/^view-/, ''));
        try {
            for (const v of views) {
                if (C.stop) break;
                cur = v + ' (open)'; const e0 = C.errors.length;
                closeOverlays();
                try { switchTab(v); } catch (e) { rec('error', 'switchTab(' + v + '): ' + e.message); }
                await sleep(700);
                const view = document.getElementById('view-' + v);
                const row = { view: v, opened: !!(view && view.classList.contains('active')), clicked: 0, skipped: 0, errors: [] };
                const seen = new Set();
                for (let pass = 0; pass < 2 && !C.stop; pass++) {
                    const els = Array.from(view ? view.querySelectorAll('button, [onclick], a[href^="#"], .card, [role="tab"]') : []).filter(visible);
                    for (const el of els) {
                        if (C.stop) break;
                        const L = label(el); const key = L + '|' + (el.id || '');
                        if (seen.has(key)) continue; seen.add(key);
                        if (!L || DENY.test(L) || el.closest('form[action]') || el.type === 'file') { row.skipped++; continue; }
                        cur = v + ' → ' + L;
                        try { el.click(); } catch (e) { rec('error', e.message); }
                        row.clicked++;
                        await sleep(opt.wait || 450);
                        closeOverlays();
                        if (!document.getElementById('view-' + v).classList.contains('active')) { try { switchTab(v); } catch (_) {} await sleep(300); }
                        if (row.clicked >= (opt.max || 60)) break;
                    }
                }
                row.errors = C.errors.slice(e0).map(e => e.at + ' :: ' + e.kind + ' :: ' + e.msg);
                C.results.push(row);
                console.log('[NxCrawl]', v, row.opened ? 'opened' : 'NOT OPENED', row.clicked, 'clicks', row.errors.length, 'errors');
            }
        } finally { C.running = false; closeOverlays(); }
        return C.report();
    };
    C.report = function () { return C.results.map(r => ({ view: r.view, opened: r.opened, clicked: r.clicked, skipped: r.skipped, errors: r.errors.length, first: r.errors.slice(0, 4) })); };
    console.log('[NxCrawl] ready');
})();
