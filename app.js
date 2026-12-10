// 폰용 OKF 지식위키 — 구글 드라이브(본인 계정)의 색인·본문 묶음을 읽어 검색·열람·AI 질문·등록 (2026-11-30).
// 데이터는 PC 배치(_tools/mobile_sync.py push)가 올린다. 색인 행 구조는 _tools/test_mobile_sync.py 참고:
// [id, 제목, 분야번호, 요약, 스니펫, 태그, 글자수, 작성일, 종류, 묶음번호, 관련(행 번호)]
(function () {
  'use strict';
  const CFG = window.OKF_MOBILE_CONFIG || {};
  const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3';
  // 로컬 시험: localhost 에서 ?local=1 이면 드라이브 대신 ./_local/(mobile_pack 사본)을 읽는다. 배포본에는 _local 이 없다.
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('local');
  const C = { id: 0, title: 1, cat: 2, sum: 3, snip: 4, tags: 5, chars: 6, date: 7, type: 8, shard: 9, rel: 10, nb: 12, book: 13 };
  const CATEGORIES = ['전자무역 & 비즈니스', '관세행정 & 컨설팅', '경영 & 전략 기획', '일반 지식 & 도구',
    'AI & 테크놀로지', '인문·신앙 & 라이프', '글로벌 어학 & 영어', '생산성 & 도구'];

  const S = { token: null, tokenExp: 0, index: null, lex: null, cat: '', nb: '', shardMem: new Map(), inboxId: null, last: null };
  const $view = document.getElementById('view');
  const $status = document.getElementById('status');

  // ── 공통 ──────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
  const setStatus = t => { $status.textContent = t || ''; };
  const ls = { get: k => localStorage.getItem('okfm_' + k) || '', set: (k, v) => localStorage.setItem('okfm_' + k, v) };
  function md(text) {
    const body = String(text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');  // wiki_md 머리글(frontmatter) 제거
    return DOMPurify.sanitize(marked.parse(unindent(body)));
  }
  // 폰은 폭이 좁아 들여쓰기를 없앤다(12-07 사용자 요청): 줄 앞 공백·탭·전각 공백을 지운다(``` 코드 블록 안은 그대로).
  //  공백 4칸으로 들여쓴 문단이 코드 상자(가로 스크롤)로 바뀌던 것도 이걸로 막는다. 하위 목록은 한 단계로 펴진다.
  function unindent(text) {
    let fence = false;
    return text.split('\n').map(l => {
      if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return l.replace(/^[ \t\u3000\u00a0]+/, ''); }
      return fence ? l : l.replace(/^[ \t\u3000\u00a0]+/, '');
    }).join('\n');
  }
  // ── 도식(12-08) ─────────────────────────────────────
  // 본문 ```mermaid 블록 · PC 포털 저장본(색인 diagrams: f 도식화, m 마인드맵, a archify SVG)을 폰에서 그린다.
  //  mindmap 은 Mermaid 대신 세로 접기 목록(폰 폭 390px 에 방사형·가로 트리는 안 읽힌다). 그 밖은 Mermaid 를 필요할 때만 받는다(약 3MB).
  const MERMAID_SRC = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js';
  let mermaidP = null, mermaidSeq = 0;
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (!mermaidP) mermaidP = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = MERMAID_SRC; s.async = true;
      s.onload = () => (window.mermaid ? ok(window.mermaid) : no(new Error('도식 라이브러리 없음')));
      s.onerror = () => { mermaidP = null; s.remove(); no(new Error('도식 라이브러리를 받지 못했습니다(인터넷 연결 확인)')); };
      document.head.appendChild(s);
    });
    return mermaidP;
  }
  const darkTheme = () => document.documentElement.getAttribute('data-theme') === 'dark';
  // 포털 app.js 와 같은 보정: 방향 없는 subgraph 안이 가로로 늘어지지 않게 바깥 방향을 물려준다
  function inheritSubgraphDirection(code) {
    const m = code.match(/^\s*(?:flowchart|graph)\b(?:[ \t]+(TD|TB|BT|LR|RL)\b)?/);
    if (!m) return code;
    const dir = !m[1] || m[1] === 'TD' ? 'TB' : m[1];
    return code.replace(/^([ \t]*)subgraph\b[^\n]*\n(?![ \t]*direction\b)/gm, (s, ind) => `${s}${ind}    direction ${dir}\n`);
  }
  // mindmap 줄(들여쓰기 = 깊이) → 나무. 모양 괄호 id((글)) · [글] · (글) · {{글}} 는 글만 남긴다.
  function mindmapTree(code) {
    const rows = code.split('\n').slice(1)
      .filter(l => l.trim() && !/^\s*(::|%%)/.test(l))
      .map(l => {
        let t = l.trim();
        const m = t.match(/^[^\s([{)]*?(\(\(|\)\)|\(-|\{\{|\[|\(|\))\s*(.*?)\s*(\)\)|\(\(|-\)|\}\}|\]|\)|\()$/);
        if (m) t = m[2];
        return { d: l.length - l.trimStart().length, t };
      });
    if (!rows.length) return null;
    const root = { t: rows[0].t, kids: [] }, stack = [{ d: rows[0].d, n: root }];
    for (const r of rows.slice(1)) {
      while (stack.length > 1 && stack[stack.length - 1].d >= r.d) stack.pop();
      const n = { t: r.t, kids: [] };
      stack[stack.length - 1].n.kids.push(n);
      stack.push({ d: r.d, n });
    }
    return root;
  }
  function mindmapNode(n, depth) {
    const lv = 'mm-d' + Math.min(depth, 3);
    if (!n.kids.length) return `<li><span class="mm-box ${lv}">${esc(n.t)}</span></li>`;
    return `<li><details${depth === 0 ? ' open' : ''}><summary class="mm-box ${lv}">${esc(n.t)}<small>${n.kids.length}</small></summary>
      <ul>${n.kids.map(k => mindmapNode(k, depth + 1)).join('')}</ul></details></li>`;
  }
  function mindmapFigure(code) {
    const root = mindmapTree(code);
    const fig = document.createElement('figure');
    fig.className = 'dg mm';
    if (!root) { fig.innerHTML = `<pre><code>${esc(code)}</code></pre>`; return fig; }
    fig.innerHTML = `<div class="dg-bar"><span>마인드맵</span><button type="button" data-mm="1">모두 펼치기</button><button type="button" data-mm="0">모두 접기</button></div>
      <ul class="mm-tree">${mindmapNode(root, 0)}</ul>`;
    fig.querySelector('.dg-bar').addEventListener('click', ev => {
      const v = ev.target.getAttribute('data-mm');
      if (v == null) return;
      fig.querySelectorAll('details').forEach((d, k) => { d.open = v === '1' || k === 0; });
    });
    return fig;
  }
  // 「크게 보기」 — 화면 전체에서 확대·축소·스크롤. 폰 「뒤로」는 이 창만 닫는다(history 한 칸).
  function openZoom(node, w, h) {
    const ov = document.createElement('div');
    ov.className = 'dg-zoom';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', '도식 크게 보기');
    ov.innerHTML = `<div class="dg-bar"><button type="button" data-z="fit">맞춤</button><button type="button" data-z="out" aria-label="축소">－</button>
      <span class="dg-pct"></span><button type="button" data-z="in" aria-label="확대">＋</button><button type="button" data-z="close">닫기</button></div>
      <div class="dg-stage"></div>`;
    const stage = ov.querySelector('.dg-stage');
    node.style.maxWidth = 'none';
    stage.appendChild(node);
    document.body.appendChild(ov);
    const fit = () => Math.min((stage.clientWidth - 16) / w, (stage.clientHeight - 16) / h);
    let scale = 1;
    const setScale = s => {
      scale = Math.max(0.2, Math.min(4, s));
      node.style.width = Math.round(w * scale) + 'px';
      node.style.height = Math.round(h * scale) + 'px';
      ov.querySelector('.dg-pct').textContent = Math.round(scale * 100) + '%';
    };
    // 처음 배율: 화면에 맞추되 글자가 읽히는 60% 밑으로는 줄이지 않는다(넘치면 스크롤)
    setScale(Math.min(1.5, Math.max(fit(), 0.6)));
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const remove = () => { ov.remove(); document.body.style.overflow = prev; window.removeEventListener('popstate', remove); };
    history.pushState({ dgZoom: 1 }, '');
    window.addEventListener('popstate', remove);
    ov.addEventListener('click', ev => {
      const z = ev.target.getAttribute('data-z');
      if (z === 'close') history.back();
      else if (z === 'fit') setScale(fit());
      else if (z === 'in') setScale(scale * 1.25);
      else if (z === 'out') setScale(scale / 1.25);
    });
  }
  function zoomBar(label) {
    return `<div class="dg-bar"><span>${esc(label)}</span><button type="button" data-act="zoom">크게 보기</button></div>`;
  }
  async function mermaidFigure(code, fig) {
    fig.className = 'dg';
    fig.innerHTML = zoomBar('도식') + '<div class="dg-svg"><p class="muted small">도식 그리는 중…</p></div>';
    const out = fig.querySelector('.dg-svg');
    try {
      const mm = await loadMermaid();
      const dark = darkTheme();
      mm.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: dark ? 'dark' : 'default' });
      const { svg } = await mm.render(`okfm-mmd-${++mermaidSeq}`, inheritSubgraphDirection(code));
      out.innerHTML = svg;
      fig.classList.toggle('dg-dark', dark);
      const el = out.querySelector('svg');
      const vb = el && el.viewBox && el.viewBox.baseVal;
      const open = () => { if (vb && vb.width) openZoom(el.cloneNode(true), vb.width, vb.height); };
      fig.querySelector('[data-act="zoom"]').onclick = open;
      out.onclick = open;
    } catch (e) {
      out.innerHTML = `<p class="warn small">도식을 그리지 못해 코드로 보입니다: ${esc(String(e.message || e).split('\n')[0])}</p><pre><code>${esc(code)}</code></pre>`;
      fig.querySelector('[data-act="zoom"]').remove();
    }
  }
  function svgFigure(svgText) {
    const fig = document.createElement('figure');
    fig.className = 'dg dg-img';
    const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));  // <img> 안 SVG 는 스크립트가 돌지 않는다
    const vb = (svgText.match(/viewBox="\s*[\d.-]+[ ,]+[\d.-]+[ ,]+([\d.]+)[ ,]+([\d.]+)/) || []).slice(1).map(Number);
    fig.innerHTML = zoomBar('아키파이') + `<div class="dg-svg"><img alt="아키파이 도식" src="${url}"></div>`;
    const open = () => {
      const img = new Image(); img.src = url; img.alt = '아키파이 도식';
      const w = vb[0] || fig.querySelector('img').naturalWidth || 800, h = vb[1] || fig.querySelector('img').naturalHeight || 600;
      openZoom(img, w, h);
    };
    fig.querySelector('[data-act="zoom"]').onclick = open;
    fig.querySelector('.dg-svg').onclick = open;
    return fig;
  }
  // 본문 안 ```mermaid 블록을 그림으로(mindmap 은 접기 목록)
  function renderDiagramsIn(box) {
    if (!box) return;
    box.querySelectorAll('pre > code.language-mermaid').forEach(codeEl => {
      const code = codeEl.textContent.trim();
      const pre = codeEl.parentElement;
      if (/^mindmap\b/.test(code)) { pre.replaceWith(mindmapFigure(code)); return; }
      const fig = document.createElement('figure');
      pre.replaceWith(fig);
      mermaidFigure(code, fig);
    });
  }
  // PC 저장본 단추(문서 화면): 있는 것만 보인다
  const DG_KINDS = [['m', '🧠 마인드맵'], ['f', '🔀 도식'], ['a', '🏛️ 아키파이']];
  function storedDiagrams(id) { return ((S.index && S.index.diagrams) || {})[id] || null; }
  function showStored(kind, dg, panel) {
    if (panel.dataset.kind === kind && !panel.hidden) { panel.hidden = true; panel.dataset.kind = ''; return; }
    panel.hidden = false;
    panel.dataset.kind = kind;
    panel.innerHTML = '<p class="small muted dg-note">PC 에서 AI 가 만든 저장본입니다 — 원문과 대조해 확인하세요.</p>';
    if (kind === 'a') panel.appendChild(svgFigure(dg.a));
    else if (/^mindmap\b/.test(dg[kind].trim())) panel.appendChild(mindmapFigure(dg[kind].trim()));
    else { const fig = document.createElement('figure'); panel.appendChild(fig); mermaidFigure(dg[kind].trim(), fig); }
  }

  async function gunzipJson(buf) {
    const u8 = new Uint8Array(buf);
    let text;
    if (u8[0] === 0x1f && u8[1] === 0x8b) {
      const ds = new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip')));
      text = await ds.text();
    } else {
      text = new TextDecoder().decode(u8);  // 전송 중에 이미 풀렸을 때
    }
    return JSON.parse(text);
  }

  // ── 폰 저장(IndexedDB) ─────────────────────────────
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((ok, no) => {
      const r = indexedDB.open('okf_mobile', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return dbp;
  }
  async function idb(mode, fn) {
    const d = await db();
    return new Promise((ok, no) => {
      const tx = d.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = () => no(tx.error);
    });
  }
  const cacheGet = k => idb('readonly', s => s.get(k)).catch(() => undefined);
  const cachePut = (k, v) => idb('readwrite', s => s.put(v, k)).catch(() => {});
  const cacheClear = () => idb('readwrite', s => s.clear()).catch(() => {});

  // ── 구글 로그인 ────────────────────────────────────
  let tokenClient = null;
  function ensureTokenClient() {
    if (tokenClient || !window.google || !google.accounts) return tokenClient;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CFG.clientId, scope: SCOPES, callback: () => {},
    });
    return tokenClient;
  }
  function login(prompt) {
    return new Promise((ok, no) => {
      const tc = ensureTokenClient();
      if (!tc) return no(new Error('구글 로그인 스크립트를 불러오지 못했습니다'));
      tc.callback = r => {
        if (r.error) return no(new Error(r.error));
        S.token = r.access_token;
        S.tokenExp = Date.now() + (r.expires_in - 60) * 1000;
        // 앱을 닫았다 열어도 1시간 안이면 다시 로그인하지 않게 localStorage(개인 폰 전제, 토큰 유효 1시간·드라이브 권한만)
        localStorage.setItem('okfm_tok', JSON.stringify([S.token, S.tokenExp]));
        ls.set('was_signed_in', '1');
        ok();
      };
      // prompt '' = 이미 동의한 권한이면 동의 화면(=「확인되지 않은 앱」 경고)을 건너뛴다. 처음 한 번은 구글이 알아서 띄운다.
      tc.requestAccessToken({ prompt: prompt || '' });
    });
  }
  function restoreToken() {
    try {
      const [t, e] = JSON.parse(localStorage.getItem('okfm_tok') || '[]');
      if (t && e > Date.now()) { S.token = t; S.tokenExp = e; }
    } catch (_) { /* 없음 */ }
  }
  const signedIn = () => LOCAL || (S.token && S.tokenExp > Date.now());

  // ── 드라이브 ───────────────────────────────────────
  class AuthError extends Error {}
  async function gapi(url, opt) {
    if (!signedIn()) throw new AuthError('로그인이 필요합니다');
    const r = await fetch(url, { ...(opt || {}), headers: { Authorization: 'Bearer ' + S.token, ...((opt || {}).headers || {}) } });
    if (r.status === 401) { S.token = null; localStorage.removeItem('okfm_tok'); throw new AuthError('로그인이 만료됐습니다'); }
    if (!r.ok) throw new Error(`드라이브 오류 ${r.status}`);
    return r;
  }
  async function findFiles(q, fields) {
    const u = `${API}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('files(' + (fields || 'id,name,md5Checksum,modifiedTime,mimeType') + ')')}&orderBy=modifiedTime desc&pageSize=200`;
    return (await (await gapi(u)).json()).files || [];
  }
  const download = id => gapi(`${API}/files/${id}?alt=media`).then(r => r.arrayBuffer());
  const downloadText = async id => new TextDecoder().decode(await download(id));
  const qstr = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const local = {  // 로컬 시험용 — 드라이브와 같은 모양으로 돌려준다
    index: () => fetch('_local/okf_index.json.gz').then(r => { if (!r.ok) throw new Error('없음'); return r.arrayBuffer(); }),
    shard: n => fetch(`_local/shards/s${String(n).padStart(4, '0')}.json.gz`).then(r => r.arrayBuffer()),
    inbox: () => JSON.parse(localStorage.getItem('okfm_local_inbox') || '[]'),
  };

  // ── 색인 ──────────────────────────────────────────
  async function loadIndex() {
    setStatus('색인 확인 중…');
    let meta = null;
    if (!LOCAL) {
      const files = await findFiles(`name='${qstr(CFG.indexName)}' and trashed=false`);
      if (!files.length) return null;
      meta = files[0];
      const cached = await cacheGet('index');
      if (cached && cached.md5 === meta.md5Checksum) return useIndex(cached.data);
      setStatus('색인 받는 중… (약 6MB)');
      const data = await gunzipJson(await download(meta.id));
      await cacheClear();  // 묶음 내용도 바뀌었을 수 있다
      await cachePut('index', { md5: meta.md5Checksum, data });
      return useIndex(data);
    }
    try { return useIndex(await gunzipJson(await local.index())); } catch (_) { return null; }
  }
  function useIndex(data) {
    S.index = data;
    S.books = null;
    S.lex = OKFMobileSearch.buildIndex(data.docs);
    setStatus('');  // 12-08 머리줄 글자가 잘려 보였다 — 건수·갱신 시각은 첫 화면 머리말로 옮겼다
    return data;
  }
  async function shardBodies(n) {
    if (S.shardMem.has(n)) return S.shardMem.get(n);
    let bodies = await cacheGet('s' + n);
    if (!bodies) {
      const buf = LOCAL ? await local.shard(n) : await download(S.index.shards[n]);
      bodies = await gunzipJson(buf);
      cachePut('s' + n, bodies);
    }
    S.shardMem.set(n, bodies);
    return bodies;
  }
  async function docBody(i) {
    const r = S.index.docs[i];
    return (await shardBodies(r[C.shard]))[r[C.id]] || '';
  }

  // ── 화면 ──────────────────────────────────────────
  const catName = r => S.index.cats[r[C.cat]] || '';
  // 12-08 제목이 파일명 그대로(「20261205_232501_권력의법칙_로버트그린_20261205.md」)인 문서가 많다 — 화면에서만
  //  앞의 날짜_시각 코드와 끝의 _날짜·.md 를 떼어 읽기 좋게 보인다(색인 값은 그대로, 검색에도 영향 없음)
  function niceTitle(t) {
    t = String(t || '');
    const s = t.replace(/^\d{8}_\d{6}_/, '').replace(/(_\d{8})?\.md$/i, '').trim();
    return s || t;
  }
  function docCard(i, extra) {
    const r = S.index.docs[i];
    return `<a class="card" href="#/doc/${i}">
      <div class="card-title">${esc(niceTitle(r[C.title]))}</div>
      <div class="card-meta">${esc(catName(r))}${r[C.date] ? ' · ' + esc(r[C.date]) : ''}${r[C.type] && r[C.type] !== '일반' ? ' · ' + esc(r[C.type]) : ''}${extra || ''}</div>
      <div class="card-sum">${esc((r[C.sum] || r[C.snip] || '').replace(/[*_`#>]+/g, ''))}</div></a>`;
  }
  // 같은 제목은 한 번만(포털 추천 화면과 같은 규칙 — 폴더만 다른 사본이 많다, 루트 CLAUDE.md §7 P2)
  function uniqTitle(idxs) {
    const seen = new Set();
    return idxs.filter(i => { const t = S.index.docs[i][C.title]; if (seen.has(t)) return false; seen.add(t); return true; });
  }
  function viewLogin(msg) {
    const noClient = !CFG.clientId && !LOCAL;
    $view.innerHTML = `<section class="center">
      <h2>OKF 지식위키</h2>
      <p class="muted">본인 구글 계정으로 로그인하면 구글 드라이브에 올라간 위키를 조회합니다.</p>
      ${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
      ${noClient ? '<p class="warn">config.js 에 OAuth 클라이언트 ID 가 비어 있습니다.</p>'
        : `<button id="btn-login" class="primary">${ls.get('was_signed_in') ? '계속하기 (구글 연결)' : '구글 로그인'}</button>`}
    </section>`;
    const b = document.getElementById('btn-login');
    // 구글 정책상 토큰 갱신은 버튼 누름(사용자 동작)이 있어야 창을 띄울 수 있다 — 1시간 지나면 이 버튼 한 번
    if (b) b.onclick = () => login('').then(route).catch(e => viewLogin('로그인 실패: ' + e.message));
  }
  function viewNoData() {
    $view.innerHTML = `<section class="center"><h2>아직 데이터가 없습니다</h2>
      <p class="muted">PC 에서 폰용 데이터를 아직 올리지 않았습니다.<br>회사 PC 의 일일 배치가 끝나면 생깁니다.<br>(수동: <code>python -X utf8 _tools/mobile_sync.py push</code>)</p>
      <button class="primary" onclick="location.reload()">다시 확인</button></section>`;
  }

  function viewHome(q) {
    q = q || '';
    // 분야 칩 앞에 포털 탭과 같은 묶음 두 개(12-01): 🧩 주제허브 · 📓 NotebookLM 노트북(소스분석)
    const label = c => ({ '': '전체', [HUB]: '주제허브', [NB]: 'NotebookLM 노트북' }[c] || c);
    const chips = ['', HUB, NB].concat(S.index.cats.filter(Boolean)).map(c =>
      `<button class="chip${S.cat === c ? ' on' : ''}" data-cat="${esc(c)}">${esc(label(c))}</button>`).join('');
    // 12-08 첫 화면은 위키형으로(포털 홈과 같은 원칙): 머리말 한 줄 통계 → 검색 → 분야 칸 → 최근 문서.
    //  분야 칸이 칩과 같은 일을 하므로 첫 화면에서는 칩 줄을 숨기고, 분야를 고르거나 검색하면 칩 줄이 나온다
    const home = !q && !S.cat && !S.nb;
    $view.innerHTML = `${home ? homeHead() : ''}<form id="f-search" class="searchbar">
        <input id="q" type="search" placeholder="단어나 제목으로 검색" value="${esc(q)}" autocomplete="off" enterkeyhint="search" aria-label="검색어">
        <button class="primary">검색</button></form>
      ${home ? homeTiles() : `<div class="chips">${chips}</div>`}
      <div id="results"></div>`;
    $view.querySelectorAll('[data-tile]').forEach(b => b.onclick = () => { location.hash = '#/cat/' + encodeURIComponent(b.dataset.tile); window.scrollTo(0, 0); });
    document.getElementById('f-search').onsubmit = e => {
      e.preventDefault();
      const v = document.getElementById('q').value.trim();
      if (S.nb) location.hash = '#/nb/' + encodeURIComponent(S.nb) + (v ? '/' + encodeURIComponent(v) : '');
      else location.hash = v ? '#/search/' + encodeURIComponent(v) : '#/';
    };
    $view.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      S.cat = b.dataset.cat; S.nb = '';
      if (location.hash.startsWith('#/nb/')) location.hash = q ? '#/search/' + encodeURIComponent(q) : '#/';
      else if (!q) location.hash = S.cat ? '#/cat/' + encodeURIComponent(S.cat) : '#/';  // 12-08 분야 보기도 주소로(뒤로 버튼)
      else viewHome(q);
    });
    const on = $view.querySelector('.chip.on');
    if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    renderResults(q);
  }
  function homeHead() {
    const I = S.index;
    return `<div class="home-head"><h2>무엇을 찾으세요?</h2>
      <p class="muted small num">정본 ${Number(I.count || I.docs.length).toLocaleString()}건${I.built ? ' · ' + esc(I.built) + ' 갱신' : ''}</p></div>`;
  }
  // 분야 칸 — 칸마다 문서 수(같은 제목 사본 포함, 색인 그대로). 주제허브·노트북은 맨 앞
  function homeTiles() {
    const D = S.index.docs, n = new Array(S.index.cats.length).fill(0);
    let hub = 0, nb = 0;
    D.forEach(r => { n[r[C.cat]]++; if (isHub(r)) hub++; if (r[C.nb]) nb++; });
    const tile = (key, name, cnt) => `<button type="button" class="tile" data-tile="${esc(key)}">
      <span class="tile-name">${esc(name)}</span><span class="tile-n num">${cnt.toLocaleString()}</span></button>`;
    const cats = S.index.cats.map((c, k) => [c, n[k]]).filter(([c, k]) => c && k).sort((a, b) => b[1] - a[1]);
    return `<h3 class="sec">분야별로 찾기</h3><div class="tiles">
      ${tile(HUB, '주제허브', hub)}${tile(NB, 'NotebookLM 노트북', nb)}
      ${cats.map(([c, k]) => tile(c, c, k)).join('')}</div>`;
  }
  const HUB = '@hub', NB = '@nb';
  const isHub = r => r[C.id].includes('_허브_재구성');
  function catFilter() {
    const D = S.index.docs;
    if (S.cat === HUB) return i => isHub(D[i]);
    if (S.cat === NB) return S.nb ? (i => D[i][C.nb] === S.nb) : (i => !!D[i][C.nb]);
    const catNo = S.cat ? S.index.cats.indexOf(S.cat) : -1;
    return catNo >= 0 ? (i => D[i][C.cat] === catNo) : null;
  }
  // 노트북 목록 — 노트북마다 소스 수·최근 날짜, 최근 것부터
  function renderNotebooks(box) {
    const m = new Map();
    S.index.docs.forEach(r => {
      const n = r[C.nb]; if (!n) return;
      const e = m.get(n) || { n, c: 0, d: '' };
      e.c++; if ((r[C.date] || '') > e.d) e.d = r[C.date] || '';
      m.set(n, e);
    });
    const list = [...m.values()].sort((a, b) => b.d.localeCompare(a.d) || a.n.localeCompare(b.n));
    box.innerHTML = `<h3 class="sec">NotebookLM 노트북 ${list.length.toLocaleString()}개</h3>` + (list.length
      ? list.map(e => `<a class="card" href="#/nb/${encodeURIComponent(e.n)}"><div class="card-title">${esc(e.n)}</div>
          <div class="card-meta">소스 ${e.c.toLocaleString()}건${e.d ? ' · 최근 ' + esc(e.d) : ''}</div></a>`).join('')
      : '<p class="muted center">노트북 정보가 아직 없습니다.<br>PC 가 새 색인을 올리면 보입니다.</p>');
  }
  function renderResults(q) {
    const box = document.getElementById('results');
    const filt = catFilter();
    if (!q && S.cat === NB && !S.nb) return renderNotebooks(box);
    if (!q && S.cat === BOOK_CAT && bookMap().size) return renderBooks(box);   // 12-10 도서분석은 책장으로
    const nbHead = S.nb ? `<p class="small"><a href="#/" data-nbback>← 노트북 목록</a></p><h2>${esc(S.nb)}</h2>` : '';
    if (!q && (S.cat === HUB || S.nb)) {
      // 주제허브·한 노트북은 전부(날짜 순) — 최근 30건으로 자르지 않는다
      const idx = uniqTitle(S.index.docs.map((r, i) => i).filter(filt)
        .sort((a, b) => (S.index.docs[b][C.date] || '').localeCompare(S.index.docs[a][C.date] || '')));
      box.innerHTML = nbHead + `<h3 class="sec">${S.nb ? '소스' : '주제허브'} ${idx.length.toLocaleString()}건</h3>` +
        (idx.length ? idx.map(i => docCard(i)).join('') : '<p class="muted center">아직 없습니다.</p>');
      bindNbBack(box);
      return;
    }
    if (!q) {
      // 검색어가 없으면 최근 문서 — 오늘보다 뒤 날짜(파일명 코드를 날짜로 잘못 읽은 2108-03-05 등)는 뺀다
      const today = new Date().toISOString().slice(0, 10);
      const idx = S.index.docs.map((r, i) => i).filter(i => (!filt || filt(i)) && (S.index.docs[i][C.date] || '') <= today)
        .sort((a, b) => (S.index.docs[b][C.date] || '').localeCompare(S.index.docs[a][C.date] || '')).slice(0, 30);
      box.innerHTML = `<h3 class="sec">${S.cat ? esc(S.cat) + ' — ' : ''}최근 문서</h3><div class="${S.cat ? '' : 'compact'}">` + idx.map(i => docCard(i)).join('') + '</div>';
      return;
    }
    const hits = uniqTitle(OKFMobileSearch.search(S.lex, q, filt).map(h => h.i));
    const bks = !S.nb && (!S.cat || S.cat === BOOK_CAT) ? booksMatching(q) : [];
    box.innerHTML = nbHead + (bks.length ? `<h3 class="sec">책 ${bks.length}권</h3>` + bks.map(bookCard).join('') : '') + `<h3 class="sec">검색 결과 ${hits.length.toLocaleString()}건</h3>` +
      (hits.length ? hits.slice(0, 50).map(i => docCard(i)).join('') : '<p class="muted center">결과가 없습니다. 다른 낱말로 찾아보세요.</p>');
    bindNbBack(box);
  }
  function bindNbBack(box) {
    const a = box.querySelector('[data-nbback]');
    if (a) a.onclick = e => { e.preventDefault(); S.nb = ''; S.cat = NB; location.hash = '#/'; };
  }

  // ── 책장 · 책 한 권 화면(12-10) ─────────────────────
  // 도서분석 분야는 문서 목록 대신 책 단위로 보인다. 색인 행 13 = 책 이름(_tools/mobile_sync.py book_names), index.books = {책: 저자}.
  //  한 책의 문서를 종류로 나눈다: sum 책 요약 · glance 한눈에 보기 · chap 장별 분석 · qa Q&A · raw 원문 · etc
  const BOOK_CAT = '도서분석';
  const BOOK_PAGE = 60;
  function bookKind(r) {
    const id = r[C.id];
    if (id.includes('_00_책요약_')) return 'sum';
    if (id.includes('_한눈에보기_')) return 'glance';
    if (/_\d{2,3}_.*_도서분석_재구성/.test(id)) return 'chap';
    if (/QA_/.test(id) || /^\[Q&A\]/.test(r[C.title])) return 'qa';
    return r[C.type] === '일반' ? 'raw' : 'etc';
  }
  function bookMap() {
    if (S.books) return S.books;
    const m = new Map(), D = S.index.docs;
    D.forEach((r, i) => {
      const name = r[C.book];
      if (!name) return;
      let b = m.get(name);
      if (!b) { b = { name, author: (S.index.books || {})[name] || '', sum: [], glance: [], chap: [], qa: [], raw: [], etc: [], date: '' }; m.set(name, b); }
      const k = bookKind(r);
      b[k].push(i);
      if (k !== 'raw' && (r[C.date] || '') > b.date) b.date = r[C.date] || '';
    });
    const newest = (a, b) => (D[b][C.date] || '').localeCompare(D[a][C.date] || '') || D[b][C.chars] - D[a][C.chars];
    m.forEach(b => {
      b.sum.sort(newest); b.glance.sort(newest);
      b.chap.sort((x, y) => D[x][C.id].localeCompare(D[y][C.id]));
      b.mm = b.sum.concat(b.glance).map(i => (storedDiagrams(D[i][C.id]) || {}).m).find(Boolean) || '';
      b.analyzed = b.sum.length + b.glance.length + b.chap.length > 0;
      b.line = [b.sum[0], b.glance[0], b.chap[0]].filter(i => i != null).map(i => D[i][C.sum] || D[i][C.snip] || '').find(Boolean) || '';
    });
    S.books = m;
    return m;
  }
  function bookBadges(b) {
    const out = [];
    if (b.sum.length) out.push('요약');
    if (b.glance.length) out.push('한눈에 보기');
    if (b.mm) out.push('마인드맵');
    if (b.chap.length) out.push('장별 ' + b.chap.length);
    if (b.qa.length) out.push('Q&A ' + b.qa.length);
    if (b.raw.length) out.push('원문');
    return out.map(t => `<span class="bk-badge">${esc(t)}</span>`).join('');
  }
  function bookCard(b) {
    return `<a class="card" href="#/book/${encodeURIComponent(b.name)}">
      <div class="card-title">${esc(b.name)}</div>
      ${b.author ? `<div class="card-meta">${esc(b.author)}</div>` : ''}
      ${b.line ? `<div class="card-sum">${esc(b.line.replace(/[*_\`#>]+/g, ''))}</div>` : ''}
      <div class="bk-badges">${bookBadges(b)}</div></a>`;
  }
  const BOOK_FILTERS = [['all', '분석된 책', b => b.analyzed], ['glance', '한눈에 보기 있음', b => b.glance.length > 0],
    ['chap', '장별 분석 있음', b => b.chap.length > 0], ['raw', '원문만 있는 책', b => !b.analyzed]];
  function renderBooks(box) {
    const f = BOOK_FILTERS.find(x => x[0] === S.bookFilter) || BOOK_FILTERS[0];
    const list = [...bookMap().values()].filter(f[2])
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'ko'));
    const shown = list.slice(0, S.bookShown || BOOK_PAGE);
    box.innerHTML = `<div class="chips bk-filters">${BOOK_FILTERS.map(x =>
        `<button type="button" class="chip${x[0] === f[0] ? ' on' : ''}" data-bf="${x[0]}">${esc(x[1])}</button>`).join('')}</div>
      <h3 class="sec">책 <span class="num">${list.length.toLocaleString()}</span>권</h3>
      ${shown.length ? shown.map(bookCard).join('') : '<p class="muted center">해당하는 책이 없습니다.</p>'}
      ${list.length > shown.length ? `<button type="button" id="bk-more" class="bk-more">더 보기 (${(list.length - shown.length).toLocaleString()}권 남음)</button>` : ''}`;
    box.querySelectorAll('[data-bf]').forEach(b => { b.onclick = () => { S.bookFilter = b.dataset.bf; S.bookShown = BOOK_PAGE; renderBooks(box); }; });
    const more = document.getElementById('bk-more');
    if (more) more.onclick = () => { S.bookShown = (S.bookShown || BOOK_PAGE) + BOOK_PAGE; renderBooks(box); };
  }
  // 검색어가 책 제목·저자에 들어 있는 책(띄어쓰기 무시)
  function booksMatching(q) {
    const sq = t => String(t).replace(/\s+/g, '').toLowerCase(), k = sq(q);
    if (!k) return [];
    return [...bookMap().values()].filter(b => sq(b.name).includes(k) || sq(b.author).includes(k)).slice(0, 10);
  }
  // 본문에서 「## 머리글」 아래 글만(다음 같은 단계 머리글 앞까지). 없으면 ''
  const stripFront = t => String(t || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  function mdSection(body, head) {
    const parts = stripFront(body).split(/^(?=## )/m);
    const hit = parts.find(p => p.startsWith('## ') && p.split('\n', 1)[0].includes(head));
    return hit ? hit.slice(hit.indexOf('\n') + 1).trim() : '';
  }
  const BOOK_TABS = [['over', '개요'], ['map', '구조'], ['chap', '장별'], ['deep', '깊이']];
  async function viewBook(name) {
    const b = bookMap().get(name);
    if (!b) { $view.innerHTML = '<p class="muted center">책을 찾을 수 없습니다.</p>'; return; }
    const D = S.index.docs;
    const has = { over: true, map: b.glance.length > 0 || !!b.mm, chap: b.sum.length > 0 || b.chap.length > 0, deep: true };
    const tabs = BOOK_TABS.filter(t => has[t[0]]);
    const askDoc = b.sum[0] != null ? b.sum[0] : (b.glance[0] != null ? b.glance[0] : b.chap[0]);
    $view.innerHTML = `<article class="doc book">
      <h1>${esc(b.name)}</h1>
      <div class="card-meta">${b.author ? esc(b.author) + ' · ' : ''}도서분석${b.date ? ' · ' + esc(b.date) : ''}</div>
      <div class="bk-badges">${bookBadges(b)}</div>
      ${askDoc != null ? `<div class="doc-acts"><a href="#/ask/${askDoc}">AI에게 묻기</a></div>` : ''}
      <div class="bk-tabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" data-bt="${t[0]}">${t[1]}</button>`).join('')}</div>
      <div id="bk-body" class="md"></div></article>`;
    window.scrollTo(0, 0);
    const box = document.getElementById('bk-body');
    const cards = (idxs, label) => idxs.length ? `<h3 class="sec">${esc(label)} <span class="num">${idxs.length}</span></h3>` + idxs.map(i => docCard(i)).join('') : '';
    const show = async tab => {
      S.bookTab = tab;
      $view.querySelectorAll('[data-bt]').forEach(x => { x.classList.toggle('on', x.dataset.bt === tab); x.setAttribute('aria-selected', x.dataset.bt === tab); });
      box.innerHTML = '<p class="muted">받는 중…</p>';
      try {
        const sum = b.sum.length ? await docBody(b.sum[0]) : '';
        const glance = b.glance.length && (tab === 'over' || tab === 'map') ? await docBody(b.glance[0]) : '';
        if (S.bookTab !== tab || !document.body.contains(box)) return;   // 받는 사이 다른 탭·다른 화면으로 갔다
        if (tab === 'over') {
          const whole = mdSection(sum, '전체 요약'), ideas = mdSection(glance, '핵심 아이디어').split(/^### /m)[0].trim();
          box.innerHTML = (b.line ? `<blockquote><p>${esc(b.line)}</p></blockquote>` : '') +
            (whole ? '<h2>전체 요약</h2>' + md(whole) : '') + (ideas ? '<h2>핵심 아이디어</h2>' + md(ideas) : '') +
            (!whole && !ideas ? `<p class="muted">${b.analyzed ? '이 책은 요약과 한눈에 보기가 아직 없습니다. 「장별」·「깊이」에서 있는 자료를 보세요.' : '이 책은 아직 분석 자료가 없고 원문만 있습니다. 「깊이」에서 원문을 열 수 있습니다.'}</p>` : '');
        } else if (tab === 'map') {
          box.innerHTML = glance ? md(stripFront(glance).replace(/^# [^\n]*\n/, '')) : '';
          renderDiagramsIn(box);
          if (b.mm && !box.querySelector('.mm')) box.prepend(mindmapFigure(b.mm.trim()));
        } else if (tab === 'chap') {
          const chapNo = i => (D[i][C.id].match(/_(\d{2,3})_/) || [])[1];
          const units = mdSection(sum, '장별 요약').split(/^### /m).map(s => s.trim()).filter(Boolean).map(s => {
            const title = s.split('\n', 1)[0].trim(), no = (title.match(/^(\d{1,3})\./) || [])[1];
            const doc = no ? b.chap.find(i => Number(chapNo(i)) === Number(no)) : undefined;
            return `<details class="bk-chap"><summary>${esc(title)}</summary>${md(s.slice(s.indexOf('\n') + 1))}
              ${doc != null ? `<p><a href="#/doc/${doc}">이 장 분석 보기 (주장·근거·사례)</a></p>` : ''}</details>`;
          });
          box.innerHTML = units.length ? `<p class="small muted">장 제목을 누르면 요약이 펼쳐집니다.</p>` + units.join('') : cards(b.chap, '장별 분석');
        } else {
          box.innerHTML = cards(b.chap, '장별 분석') + cards(b.qa, 'Q&A') + cards(b.sum.concat(b.glance, b.etc), '요약·한눈에 보기 전문') + cards(b.raw, '원문') ||
            '<p class="muted">자료가 없습니다.</p>';
        }
      } catch (e) { onErr(e, '책 자료를 받지 못했습니다'); }
    };
    $view.querySelectorAll('[data-bt]').forEach(x => { x.onclick = () => show(x.dataset.bt); });
    show(tabs.some(t => t[0] === S.bookTab) && S.bookOpen === name ? S.bookTab : 'over');
    S.bookOpen = name;
  }

  async function viewDoc(i) {
    const r = S.index.docs[i];
    if (!r) { $view.innerHTML = '<p class="muted center">문서를 찾을 수 없습니다.</p>'; return; }
    const rel = (r[C.rel] || []).map(j => docCard(j)).join('');
    const dg = storedDiagrams(r[C.id]);
    const dgBtns = dg ? DG_KINDS.filter(([k]) => dg[k]).map(([k, l]) => `<button type="button" class="dg-btn" data-dg="${k}">${l}</button>`).join('') : '';
    $view.innerHTML = `<article class="doc">
      <h1>${esc(niceTitle(r[C.title]))}</h1>
      <div class="card-meta">${esc(catName(r))}${r[C.date] ? ' · ' + esc(r[C.date]) : ''} · ${Number(r[C.chars]).toLocaleString()}자</div>
      ${r[C.tags] ? `<div class="tags">${r[C.tags].split(' ').map(t => `<a href="#/search/${encodeURIComponent(t)}">#${esc(t)}</a>`).join(' ')}</div>` : ''}
      <div class="doc-acts"><a href="#/ask/${i}">AI에게 묻기</a>${r[C.book] ? `<a href="#/book/${encodeURIComponent(r[C.book])}">책 화면</a>` : ''}${dgBtns}</div>
      <div id="dg-panel" class="dg-panel" hidden></div>
      <div id="body" class="md"><p class="muted">본문 받는 중…</p></div>
      ${rel ? `<h3 class="sec">관련 문서</h3>${rel}` : ''}</article>`;
    window.scrollTo(0, 0);
    const panel = document.getElementById('dg-panel');
    $view.querySelectorAll('[data-dg]').forEach(b => { b.onclick = () => showStored(b.dataset.dg, dg, panel); });
    try {
      const body = await docBody(i);
      const box = document.getElementById('body');
      box.innerHTML = body ? md(body) : '<p class="muted">본문이 비어 있습니다.</p>';
      renderDiagramsIn(box);
    } catch (e) { onErr(e, '본문을 받지 못했습니다'); }
  }

  // ── AI 질문(Gemini) ───────────────────────────────
  async function gemini(prompt) {
    const model = ls.get('gemini_model') || CFG.geminiModel;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ls.get('gemini_key') },  // 키는 주소에 넣지 않는다
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('Gemini 오류 ' + r.status));
    const cand = (j.candidates || [])[0] || {};
    const text = ((cand.content || {}).parts || []).map(p => p.text || '').join('');
    if (!text) throw new Error('빈 답변 (finishReason: ' + (cand.finishReason || '없음') + ')');  // 예외 없음 ≠ 성공
    return { text, cand };
  }
  // 문서별 AI 질문(12-07): 포털 「AI 연계 분석」과 같은 3단 요청 + 이 문서 요약·본문 발췌(+관련 문서 요약)를 프롬프트로 미리 채운다.
  //  고친 뒤 Gemini 로 보내거나, 복사해 다른 LLM 서비스(ChatGPT·Claude 등)에 붙여 넣는다.
  const ASK_BODY_MAX = 6000;
  async function buildDocPrompt(i) {
    const r = S.index.docs[i];
    const t = r[C.title];
    const rel = (r[C.rel] || []).filter(j => S.index.docs[j] && !/^\[Q&A\]/.test(S.index.docs[j][C.title])).slice(0, 3);
    const relTitles = rel.map(j => `'${S.index.docs[j][C.title]}'`).join(', ');
    const head = rel.length
      ? `'${t}' 문서를 기반으로, 연관 지식(${relTitles})과의 종합 AI 연계 분석을 핵심 위주로 수행해줘.\n\n` +
        `1. [핵심 요약] '${t}' 지식의 주요 골자 및 실무 핵심 시사점\n` +
        `2. [연계 비교] 연관 지식들과의 상호 연결고리, 공통점 및 차이점 분석\n` +
        `3. [시너지 방안] 이 지식들을 실무 및 업무 체계에 융합 적용할 때의 구체적 실행 시너지 창출 방안`
      : `'${t}' 문서의 핵심 내용을 바탕으로 종합 AI 연계 분석을 수행해줘.\n\n` +
        `1. [핵심 요약] '${t}' 지식의 주요 골자 및 핵심 통찰 요약\n` +
        `2. [연계 고리] 관련 지식망 및 맥락과의 유기적 연결성 분석\n` +
        `3. [실무 적용] 현업 실행 관점에서의 핵심 시사점 및 실질적 활용 가이드`;
    let body = (await docBody(i)).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
    const cutNote = body.length > ASK_BODY_MAX ? `\n…(본문 ${body.length.toLocaleString()}자 중 앞 ${ASK_BODY_MAX.toLocaleString()}자)` : '';
    body = body.slice(0, ASK_BODY_MAX);
    const meta = r2 => `${catName(r2)}${r2[C.date] ? ' · ' + r2[C.date] : ''}`;
    const blocks = [`[1] 문서: ${t} (${meta(r)})\n요약: ${r[C.sum] || r[C.snip] || '없음'}\n본문 발췌:\n${body}${cutNote}`]
      .concat(rel.map((j, n) => { const d = S.index.docs[j]; return `[${n + 2}] 연관 문서: ${d[C.title]} (${meta(d)})\n요약: ${d[C.sum] || d[C.snip] || '없음'}`; }));
    return `${head}\n\n아래는 OKF 지식위키의 근거 문서 ${blocks.length}건이다. 이 근거만으로 한국어로 답하고, 근거에 없는 내용은 없다고 밝혀라. 문장 끝에 인용한 문서 번호 [n] 을 적어라.\n\n` +
      blocks.join('\n\n---\n\n');
  }
  async function viewAsk(arg) {
    const i = Number(arg);
    const r = arg !== '' && S.index.docs[i];
    if (!r) { location.replace('#/'); return; }
    const key = ls.get('gemini_key');
    $view.innerHTML = `<section>
      <h2>💬 AI 질문</h2>
      <p class="muted small">문서: <a href="#/doc/${i}">${esc(r[C.title])}</a></p>
      <p class="warn small">⚠ 외부 AI 전송: 아래 프롬프트(이 문서 본문 발췌 포함 — 내부문서일 수 있음)가 Gemini 나 복사해 붙여 넣는 서비스로 나갑니다.</p>
      <textarea id="ap" rows="12">프롬프트 만드는 중…</textarea>
      <div class="ask-btns">
        <button id="btn-gem" class="primary" ${key ? '' : 'disabled'}>Gemini에 보내기</button>
        <button id="btn-copy">📋 프롬프트 복사</button>
      </div>
      ${key ? '' : '<p class="muted small">Gemini 로 바로 받으려면 <a href="#/settings">설정</a>에서 API 키를 넣으세요. 복사는 키 없이 됩니다.</p>'}
      <div id="answer"></div></section>`;
    window.scrollTo(0, 0);
    const ta = document.getElementById('ap');
    try { ta.value = await buildDocPrompt(i); } catch (e) { onErr(e, '본문을 받지 못했습니다'); ta.value = ''; }
    document.getElementById('btn-copy').onclick = async ev => {
      const b = ev.currentTarget;
      try { await navigator.clipboard.writeText(ta.value); }
      catch (e) { ta.select(); document.execCommand('copy'); }  // 클립보드 API 가 막힌 브라우저
      b.textContent = `✅ 복사됨 (${ta.value.length.toLocaleString()}자)`;
      setTimeout(() => { b.textContent = '📋 프롬프트 복사'; }, 2500);
    };
    document.getElementById('btn-gem').onclick = async ev => {
      const b = ev.currentTarget, out = document.getElementById('answer'), prompt = ta.value.trim();
      if (!prompt) return;
      b.disabled = true; out.innerHTML = '<p class="muted">Gemini 답변 기다리는 중…</p>';
      try {
        const { text, cand } = await gemini(prompt);
        out.innerHTML = `<div class="md answer">${md(text)}</div>
          ${cand.finishReason && cand.finishReason !== 'STOP' ? `<p class="warn small">답변이 중간에 끊겼을 수 있습니다 (${esc(cand.finishReason)})</p>` : ''}
          <button id="btn-save-ans">이 답변을 새 지식으로 저장</button>`;
        out.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('btn-save-ans').onclick = () => {
          sessionStorage.setItem('okfm_draft', JSON.stringify({
            title: `${r[C.title]} — AI 연계 분석`, body: text + '\n\n## 근거 문서\n\n1. ' + r[C.title],
          }));
          location.hash = '#/new';
        };
      } catch (e) { onErr(e, 'AI 답변 실패'); out.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
      b.disabled = false;
    };
  }

  // ── 등록 · 내 등록 ─────────────────────────────────
  function viewNew() {
    const d = JSON.parse(sessionStorage.getItem('okfm_draft') || '{}');
    const opts = CATEGORIES.map(c => `<option${c === (d.cat || ls.get('last_cat')) ? ' selected' : ''}>${esc(c)}</option>`).join('');
    $view.innerHTML = `<section><h2>새 지식 등록</h2>
      <form id="f-new">
        <label>제목<input id="nt" required value="${esc(d.title || '')}"></label>
        <label>분야<select id="nc">${opts}</select></label>
        <label>내용 (마크다운)<textarea id="nb" rows="12" required>${esc(d.body || '')}</textarea></label>
        <button class="primary">저장</button></form>
      <p class="muted small">저장하면 「내 등록」에 바로 보이고, 회사 PC 다음 배치에서 위키 검색에 들어갑니다.</p></section>`;
    document.getElementById('f-new').onsubmit = async e => {
      e.preventDefault();
      const title = document.getElementById('nt').value.trim();
      const cat = document.getElementById('nc').value;
      const body = document.getElementById('nb').value.trim();
      if (!title || !body) return;
      const btn = e.submitter; if (btn) btn.disabled = true;
      try {
        await saveInbox(title, cat, body);
        ls.set('last_cat', cat);
        sessionStorage.removeItem('okfm_draft');
        location.hash = '#/mine';
      } catch (err) { if (btn) btn.disabled = false; onErr(err, '저장 실패'); }
    };
  }
  function inboxText(title, cat, body) {
    // 첫 줄 분야 표시 = _engine/import_wiki_questions.category_mark — PC 가 이 분야의 Q&A_ 폴더로 들여온다
    return `<!-- okf-category: ${cat} -->\n# ${title}\n\n${body}\n`;
  }
  function inboxName(title) {
    const day = new Date().toISOString().slice(0, 10);
    return `${day}-${title.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').slice(0, 80)}.md`;
  }
  async function inboxFolderId(create) {
    if (S.inboxId) return S.inboxId;
    const f = await findFiles(`name='${qstr(CFG.inboxFolder)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`);
    if (f.length) return (S.inboxId = f[0].id);
    if (!create) return null;
    const r = await gapi(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: CFG.inboxFolder, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] }) });
    return (S.inboxId = (await r.json()).id);
  }
  async function saveInbox(title, cat, body) {
    const name = inboxName(title), text = inboxText(title, cat, body);
    if (LOCAL) {
      const a = local.inbox(); a.unshift({ id: 'L' + Date.now(), name, text, done: false, modifiedTime: new Date().toISOString() });
      localStorage.setItem('okfm_local_inbox', JSON.stringify(a)); return;
    }
    const parent = await inboxFolderId(true);
    const boundary = 'okf' + Date.now();
    const meta = JSON.stringify({ name, parents: [parent], mimeType: 'text/markdown' });
    const payload = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--`;
    await gapi('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: payload });
  }
  async function viewMine() {
    $view.innerHTML = '<section><h2>내 등록</h2><div id="mine"><p class="muted">불러오는 중…</p></div></section>';
    const box = document.getElementById('mine');
    try {
      let items = [];
      if (LOCAL) items = local.inbox();
      else {
        const root = await inboxFolderId(false);
        if (root) {
          const pend = await findFiles(`'${root}' in parents and mimeType!='application/vnd.google-apps.folder' and trashed=false`);
          const dn = await findFiles(`'${root}' in parents and name='done' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
          const done = dn.length ? await findFiles(`'${dn[0].id}' in parents and trashed=false`) : [];
          items = pend.map(f => ({ ...f, done: false })).concat(done.map(f => ({ ...f, done: true })));
        }
      }
      if (!items.length) { box.innerHTML = '<p class="muted center">아직 등록한 지식이 없습니다.<br><a href="#/new">✏️ 새로 등록하기</a></p>'; return; }
      S.mine = items;
      box.innerHTML = items.map((f, k) => `<a class="card" href="#/mine/${k}">
        <div class="card-title">${esc(f.name.replace(/\.md$/, ''))}</div>
        <div class="card-meta">${f.done ? '✅ 위키 반영됨(PC 배치)' : '⏳ PC 반영 대기'} · ${esc((f.modifiedTime || '').slice(0, 10))}</div></a>`).join('');
    } catch (e) { onErr(e, '목록을 받지 못했습니다'); }
  }
  async function viewMineDoc(k) {
    const f = (S.mine || [])[k];
    if (!f) { location.hash = '#/mine'; return; }
    $view.innerHTML = `<article class="doc"><div class="card-meta">${f.done ? '✅ 위키 반영됨' : '⏳ PC 반영 대기'}</div><div id="body" class="md"><p class="muted">받는 중…</p></div></article>`;
    try {
      const text = LOCAL ? f.text : await downloadText(f.id);
      document.getElementById('body').innerHTML = md(text.replace(/^<!--[^\n]*-->\r?\n/, ''));
      renderDiagramsIn(document.getElementById('body'));
    } catch (e) { onErr(e, '본문을 받지 못했습니다'); }
  }

  // ── 설정 ──────────────────────────────────────────
  function viewSettings() {
    const THEMES = [['auto', '자동 (폰 설정 따름)', 'linear-gradient(135deg,#fbf9f4 50%,#262320 50%)'], ['light', '미색 종이', '#fbf9f4'],
      ['dark', '어둡게', '#262320'], ['sepia', '세피아', '#f4ecd8']];
    $view.innerHTML = `<section><h2>설정</h2>
      <h3 class="sec">화면색</h3>
      <div class="seg" id="theme-seg">${THEMES.map(([k, n, c]) =>
        `<button type="button" data-theme="${k}" class="${OKFTheme.get() === k ? 'on' : ''}"><span class="sw" style="background:${c}"></span>${n}</button>`).join('')}</div>
      <h3 class="sec">내 지식</h3>
      <button type="button" data-go="#/new">✏️ 새 지식 등록</button><button type="button" data-go="#/mine">📥 내 등록 보기</button>
      <h3 class="sec">AI</h3>
      <form id="f-set">
        <label>Gemini API 키 (이 폰 브라우저에만 저장)<input id="gk" type="password" autocomplete="off" value="${esc(ls.get('gemini_key'))}"></label>
        <label>Gemini 모델<input id="gm" value="${esc(ls.get('gemini_model') || CFG.geminiModel)}"></label>
        <button class="primary">저장</button></form>
      <h3 class="sec">데이터</h3>
      <p class="muted small">${S.index ? `${S.index.count.toLocaleString()}건 · PC 업로드 ${esc(S.index.built)}` : '색인 없음'}</p>
      <button id="btn-refresh">폰 저장 데이터 지우고 다시 받기</button>
      ${LOCAL ? '' : '<button id="btn-logout">로그아웃</button>'}</section>`;
    document.getElementById('f-set').onsubmit = e => {
      e.preventDefault();
      ls.set('gemini_key', document.getElementById('gk').value.trim());
      ls.set('gemini_model', document.getElementById('gm').value.trim());
      setStatus('설정 저장됨');
    };
    document.querySelectorAll('#theme-seg [data-theme]').forEach(b => {
      b.onclick = () => {
        OKFTheme.set(b.dataset.theme);
        document.querySelectorAll('#theme-seg [data-theme]').forEach(x => x.classList.toggle('on', x === b));
      };
    });
    document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => { location.hash = b.dataset.go; }; });
    document.getElementById('btn-refresh').onclick = async () => { await cacheClear(); location.reload(); };
    const lo = document.getElementById('btn-logout');
    if (lo) lo.onclick = () => {
      if (S.token && window.google) google.accounts.oauth2.revoke(S.token, () => {});
      S.token = null; localStorage.removeItem('okfm_tok'); cacheClear().then(() => location.replace('#/'));
      viewLogin('로그아웃했습니다.');
    };
  }

  // ── 라우팅(안드로이드 뒤로 버튼 = 해시 이동) ─────────
  function onErr(e, what) {
    console.error(e);
    if (e instanceof AuthError) { viewLogin(e.message); return; }
    setStatus(what + ': ' + e.message);
  }
  async function route() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const [page, arg] = [h.split('/')[0], h.split('/').slice(1).join('/')];
    document.getElementById('btn-back').hidden = !h;
    if (!signedIn()) { document.getElementById('tabs').hidden = true; viewLogin(); return; }
    document.getElementById('tabs').hidden = false;
    const tab = ({ '': 'home', search: 'home', nb: 'home', cat: 'home', book: 'home', settings: 'settings', new: 'settings', mine: 'settings' }[page] || '');
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
    $top.classList.remove('hide');
    try {
      if (!S.index && !(await loadIndex())) { viewNoData(); return; }
      if (page === 'doc') return viewDoc(Number(arg));
      if (page === 'book') return viewBook(decodeURIComponent(location.hash.replace(/^#\/book\//, '')));
      if (page === 'nb') {
        // #/nb/<노트북>[/<검색어>] — 노트북 이름에 / 가 있을 수 있어 디코드 전 주소로 나눈다
        const [n, nq] = location.hash.replace(/^#\/nb\//, '').split('/').map(decodeURIComponent);
        S.cat = NB; S.nb = n || '';
        return viewHome(nq || '');
      }
      S.nb = '';
      // 12-08 첫 화면 분야 칸 → #/cat/<분야> (안드로이드 뒤로 버튼으로 첫 화면에 돌아온다). 빈 주소 #/ 는 분야를 풀고 첫 화면
      if (page === 'cat') { S.cat = arg; return viewHome(''); }
      if (page === '') S.cat = '';
      if (page === 'search') return viewHome(arg);
      if (page === 'ask') return viewAsk(arg);
      if (page === 'new') return viewNew();
      if (page === 'mine') return arg ? viewMineDoc(Number(arg)) : viewMine();
      if (page === 'settings') return viewSettings();
      viewHome('');
    } catch (e) { onErr(e, '불러오기 실패'); if (!(e instanceof AuthError)) $view.innerHTML = `<p class="warn center">${esc(e.message)}</p>`; }
  }
  // 아래로 읽으면 머리줄을 숨겨 본문을 가리지 않고, 조금이라도 위로 올리면 다시 보인다
  const $top = document.getElementById('top');
  let lastY = 0;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y > lastY + 6 && y > 80) $top.classList.add('hide');
    else if (y < lastY - 6 || y < 80) $top.classList.remove('hide');
    lastY = y;
  }, { passive: true });
  document.getElementById('btn-back').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/');
  window.addEventListener('hashchange', route);
  restoreToken();
  if (LOCAL) setStatus('로컬 시험');
  // 홈 화면 설치(크롬 「앱 설치」)용 — sw.js 는 화면 파일만 다룬다
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // GIS 스크립트는 async — 로그인 버튼을 누를 때 준비돼 있으면 된다
  route();
})();
