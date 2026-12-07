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
  const C = { id: 0, title: 1, cat: 2, sum: 3, snip: 4, tags: 5, chars: 6, date: 7, type: 8, shard: 9, rel: 10, nb: 12 };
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
    S.lex = OKFMobileSearch.buildIndex(data.docs);
    setStatus(`${data.count.toLocaleString()}건 · ${data.built}`);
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
  function docCard(i, extra) {
    const r = S.index.docs[i];
    return `<a class="card" href="#/doc/${i}">
      <div class="card-title">${esc(r[C.title])}</div>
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
    const label = c => ({ '': '전체', [HUB]: '🧩 주제허브', [NB]: '📓 NotebookLM 노트북' }[c] || c);
    const chips = ['', HUB, NB].concat(S.index.cats.filter(Boolean)).map(c =>
      `<button class="chip${S.cat === c ? ' on' : ''}" data-cat="${esc(c)}">${esc(label(c))}</button>`).join('');
    $view.innerHTML = `<form id="f-search" class="searchbar">
        <input id="q" type="search" placeholder="검색어 (제목·태그·요약)" value="${esc(q)}" autocomplete="off" enterkeyhint="search">
        <button class="primary">검색</button></form>
      <div class="chips">${chips}</div>
      <div id="results"></div>`;
    document.getElementById('f-search').onsubmit = e => {
      e.preventDefault();
      const v = document.getElementById('q').value.trim();
      if (S.nb) location.hash = '#/nb/' + encodeURIComponent(S.nb) + (v ? '/' + encodeURIComponent(v) : '');
      else location.hash = v ? '#/search/' + encodeURIComponent(v) : '#/';
    };
    $view.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      S.cat = b.dataset.cat; S.nb = '';
      if (location.hash.startsWith('#/nb/')) location.hash = q ? '#/search/' + encodeURIComponent(q) : '#/'; else viewHome(q);
    });
    const on = $view.querySelector('.chip.on');
    if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    renderResults(q);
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
      ? list.map(e => `<a class="card" href="#/nb/${encodeURIComponent(e.n)}"><div class="card-title">📓 ${esc(e.n)}</div>
          <div class="card-meta">소스 ${e.c.toLocaleString()}건${e.d ? ' · 최근 ' + esc(e.d) : ''}</div></a>`).join('')
      : '<p class="muted center">노트북 정보가 아직 없습니다.<br>PC 가 새 색인을 올리면 보입니다.</p>');
  }
  function renderResults(q) {
    const box = document.getElementById('results');
    const filt = catFilter();
    if (!q && S.cat === NB && !S.nb) return renderNotebooks(box);
    const nbHead = S.nb ? `<p class="small"><a href="#/" data-nbback>← 노트북 목록</a></p><h2>📓 ${esc(S.nb)}</h2>` : '';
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
      box.innerHTML = `<h3 class="sec">최근 문서</h3>` + idx.map(i => docCard(i)).join('');
      return;
    }
    const hits = uniqTitle(OKFMobileSearch.search(S.lex, q, filt).map(h => h.i));
    box.innerHTML = nbHead + `<h3 class="sec">검색 결과 ${hits.length.toLocaleString()}건</h3>` +
      (hits.length ? hits.slice(0, 50).map(i => docCard(i)).join('') : '<p class="muted center">결과가 없습니다. 다른 낱말로 찾아보세요.</p>');
    bindNbBack(box);
  }
  function bindNbBack(box) {
    const a = box.querySelector('[data-nbback]');
    if (a) a.onclick = e => { e.preventDefault(); S.nb = ''; S.cat = NB; location.hash = '#/'; };
  }

  async function viewDoc(i) {
    const r = S.index.docs[i];
    if (!r) { $view.innerHTML = '<p class="muted center">문서를 찾을 수 없습니다.</p>'; return; }
    const rel = (r[C.rel] || []).map(j => docCard(j)).join('');
    $view.innerHTML = `<article class="doc">
      <h1>${esc(r[C.title])}</h1>
      <div class="card-meta">${esc(catName(r))}${r[C.date] ? ' · ' + esc(r[C.date]) : ''} · ${Number(r[C.chars]).toLocaleString()}자</div>
      ${r[C.tags] ? `<div class="tags">${r[C.tags].split(' ').map(t => `<a href="#/search/${encodeURIComponent(t)}">#${esc(t)}</a>`).join(' ')}</div>` : ''}
      <div id="body" class="md"><p class="muted">본문 받는 중…</p></div>
      ${r[C.nb] ? aiBoxHtml() : ''}
      ${rel ? `<h3 class="sec">관련 문서</h3>${rel}` : ''}</article>`;
    window.scrollTo(0, 0);
    try {
      const body = await docBody(i);
      document.getElementById('body').innerHTML = body ? md(body) : '<p class="muted">본문이 비어 있습니다.</p>';
      if (r[C.nb] && body) bindAiBox(r, body);
    } catch (e) { onErr(e, '본문을 받지 못했습니다'); }
  }

  // 도서분석(NotebookLM 소스분석) 문서를 Gemini 로 다시 정리·질문(12-07). 내부문서(내부분석_*)는 notebook 이 비어 대상이 아니다.
  const AI_ACTS = {
    sum: ['📝 핵심 요약', '이 문서의 핵심을 5~7개 항목으로 요약하라. 각 항목은 한두 문장.'],
    map: ['🗺️ 한눈에 보기', '이 책(문서)을 한눈에 보이게 정리하라: ① 한 줄 주제 ② 장(또는 큰 덩어리)별 핵심 한 줄씩 ③ 핵심 개념 5개와 뜻 ④ 전체 흐름. 표나 목록을 써라.'],
    act: ['✅ 실천 포인트', '이 문서에서 독자가 바로 실천할 수 있는 행동을 5개 뽑고, 각각 근거가 된 본문 내용을 짧게 붙여라.'],
  };
  function aiBoxHtml() {
    const key = ls.get('gemini_key');
    return `<div class="ai-box" id="ai-box"><h3 class="sec">🤖 Gemini로 활용</h3>
      ${key ? `<p class="muted small">이 문서 본문이 Google Gemini 로 보내집니다.</p>
        <div class="acts">${Object.entries(AI_ACTS).map(([k, v]) => `<button data-ai="${k}">${v[0]}</button>`).join('')}</div>
        <form id="f-ai"><input id="ai-q" placeholder="이 책에 대해 묻기" autocomplete="off"><button class="primary">묻기</button></form>
        <div id="ai-out"></div>`
      : '<p class="warn small">Gemini API 키가 없습니다. <a href="#/settings">설정</a>에서 입력하면 이 문서를 요약·정리·질문할 수 있습니다.</p>'}</div>`;
  }
  function bindAiBox(r, body) {
    const box = document.getElementById('ai-box');
    if (!box || !ls.get('gemini_key')) return;
    const text = body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').slice(0, 60000);
    const out = document.getElementById('ai-out');
    let busy = false;
    const run = async (label, task) => {
      if (busy) return;
      busy = true; box.querySelectorAll('button').forEach(b => { b.disabled = true; });
      out.innerHTML = '<p class="muted">Gemini 답변 기다리는 중…</p>';
      try {
        const prompt = `다음은 사용자의 지식위키에 있는 도서 분석 문서 「${r[C.title]}」의 본문이다. 이 본문에 있는 내용으로만 한국어로 답하라. 본문에 없는 내용은 "문서에 없습니다"라고 말하라.\n\n요청: ${task}\n\n본문:\n${text}`;
        const { text: ans, cand } = await gemini(prompt);
        out.innerHTML = `<div class="md answer">${md(ans)}</div>
          ${cand.finishReason && cand.finishReason !== 'STOP' ? `<p class="warn small">답변이 중간에 끊겼을 수 있습니다 (${esc(cand.finishReason)})</p>` : ''}
          <button id="btn-save-ai">이 답변을 새 지식으로 저장</button>`;
        document.getElementById('btn-save-ai').onclick = () => {
          sessionStorage.setItem('okfm_draft', JSON.stringify({
            title: `${r[C.title]} — ${label}`, body: ans + '\n\n## 근거 문서\n\n1. ' + r[C.title],
          }));
          location.hash = '#/new';
        };
      } catch (e) { onErr(e, 'Gemini 실패'); out.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
      busy = false; box.querySelectorAll('button').forEach(b => { b.disabled = false; });
    };
    box.querySelectorAll('[data-ai]').forEach(b => { b.onclick = () => run(AI_ACTS[b.dataset.ai][0].replace(/^\S+\s/, ''), AI_ACTS[b.dataset.ai][1]); });
    document.getElementById('f-ai').onsubmit = e => {
      e.preventDefault();
      const q = document.getElementById('ai-q').value.trim();
      if (q) run(q, `질문에 답하라: ${q}`);
    };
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
  function viewAsk() {
    const key = ls.get('gemini_key');
    $view.innerHTML = `<section>
      <h2>AI 질문</h2>
      <p class="warn small">⚠ 외부 AI 전송: 질문과 검색 상위 문서(내부문서 포함) 발췌가 Google Gemini 로 보내집니다.</p>
      ${key ? '' : '<p class="warn">설정에서 Gemini API 키를 먼저 입력하세요.</p>'}
      <form id="f-ask"><textarea id="aq" rows="3" placeholder="예: 내국신용장과 구매확인서 차이"></textarea>
      <button class="primary" ${key ? '' : 'disabled'}>질문하기</button></form>
      <div id="answer"></div></section>`;
    document.getElementById('f-ask').onsubmit = e => { e.preventDefault(); ask(document.getElementById('aq').value.trim()); };
  }
  async function ask(q) {
    if (!q) return;
    const out = document.getElementById('answer');
    const hits = uniqTitle(OKFMobileSearch.search(S.lex, q).map(h => h.i)).slice(0, 6).map(i => ({ i }));
    if (!hits.length) { out.innerHTML = '<p class="muted">관련 문서를 찾지 못했습니다. 다른 낱말로 물어보세요.</p>'; return; }
    out.innerHTML = '<p class="muted">근거 문서 읽는 중…</p>';
    try {
      const ctx = [];
      for (const [n, h] of hits.entries()) {
        const r = S.index.docs[h.i];
        const body = (await docBody(h.i)).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').slice(0, 2500);
        ctx.push(`[${n + 1}] ${r[C.title]} (${catName(r)})\n${body}`);
      }
      out.innerHTML = '<p class="muted">Gemini 답변 기다리는 중…</p>';
      const prompt = `다음은 사용자의 개인 지식위키에서 찾은 근거 문서다. 근거에 있는 내용으로만 한국어로 답하고, 문장 끝에 근거 번호 [n] 을 붙여라. 근거에 없으면 "위키에 없습니다"라고 말하라.\n\n질문: ${q}\n\n${ctx.join('\n\n---\n\n')}`;
      const { text, cand } = await gemini(prompt);
      const srcs = hits.map((h, n) => `<li><a href="#/doc/${h.i}">[${n + 1}] ${esc(S.index.docs[h.i][C.title])}</a></li>`).join('');
      out.innerHTML = `<div class="md answer">${md(text)}</div>
        ${cand.finishReason && cand.finishReason !== 'STOP' ? `<p class="warn small">답변이 중간에 끊겼을 수 있습니다 (${esc(cand.finishReason)})</p>` : ''}
        <h3 class="sec">근거 문서</h3><ol class="srcs">${srcs}</ol>
        <button id="btn-save-ans">이 답변을 새 지식으로 저장</button>`;
      document.getElementById('btn-save-ans').onclick = () => {
        sessionStorage.setItem('okfm_draft', JSON.stringify({
          title: q, body: text + '\n\n## 근거 문서\n\n' + hits.map((h, n) => `${n + 1}. ${S.index.docs[h.i][C.title]}`).join('\n'),
        }));
        location.hash = '#/new';
      };
    } catch (e) { onErr(e, 'AI 답변 실패'); out.innerHTML = `<p class="warn">${esc(e.message)}</p>`; }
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
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === ({ '': 'home', search: 'home', doc: 'home', nb: 'home' }[page] || page)));
    try {
      if (!S.index && !(await loadIndex())) { viewNoData(); return; }
      if (page === 'doc') return viewDoc(Number(arg));
      if (page === 'nb') {
        // #/nb/<노트북>[/<검색어>] — 노트북 이름에 / 가 있을 수 있어 디코드 전 주소로 나눈다
        const [n, nq] = location.hash.replace(/^#\/nb\//, '').split('/').map(decodeURIComponent);
        S.cat = NB; S.nb = n || '';
        return viewHome(nq || '');
      }
      S.nb = '';
      if (page === 'search') return viewHome(arg);
      if (page === 'ask') return viewAsk();
      if (page === 'new') return viewNew();
      if (page === 'mine') return arg ? viewMineDoc(Number(arg)) : viewMine();
      if (page === 'settings') return viewSettings();
      viewHome('');
    } catch (e) { onErr(e, '불러오기 실패'); if (!(e instanceof AuthError)) $view.innerHTML = `<p class="warn center">${esc(e.message)}</p>`; }
  }
  document.getElementById('btn-back').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/');
  window.addEventListener('hashchange', route);
  restoreToken();
  if (LOCAL) setStatus('로컬 시험');
  // 홈 화면 설치(크롬 「앱 설치」)용 — sw.js 는 화면 파일만 다룬다
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // GIS 스크립트는 async — 로그인 버튼을 누를 때 준비돼 있으면 된다
  route();
})();
