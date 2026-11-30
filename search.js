// 폰용 키워드 검색 — 포털 wiki_portal/app.js computeLexicalMatches 의 점수 규칙 사본(2026-11-30).
// 폰 페이지는 GitHub Pages 에 따로 배포돼 포털 파일을 불러올 수 없어 사본을 둔다.
// 포털 규칙을 바꾸면 여기도 고치고 _tools/test_mobile_search.js 로 대조한다.
// 차이: 폰 색인은 태그 8개까지만 담고, 파생본 묶음은 하지 않는다(정본만 있다).
(function (root) {
  const STOP = new Set(['to', 'of', 'the', 'a', 'an', 'and', 'or', 'in', 'on', 'for', 'is', 'are', 'by', 'with', 'at', 'as', 'from', 'it']);

  // rows: 색인 docs 행 [id, 제목, 분야, 요약, 스니펫, 태그, 글자수, 작성일, 종류, 묶음, 관련, 주제]
  function buildIndex(rows) {
    return rows.map((r, i) => {
      const title = (r[1] || '').toLowerCase();
      const summary = (r[3] || '').toLowerCase();
      const snippet = (r[4] || '').toLowerCase();
      const tagsStr = (r[5] || '').toLowerCase();
      const topic = (r[11] || '').toLowerCase();
      const titleNoSpace = title.replace(/\s+/g, '');
      return {
        i, title, titleNoSpace, topic, summary, snippet, tagsStr,
        combinedNoSpace: titleNoSpace + topic.replace(/\s+/g, '') + tagsStr.replace(/\s+/g, '') + summary.replace(/\s+/g, ''),
      };
    });
  }

  function search(index, query, catFilter) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const qNoSpace = q.replace(/\s+/g, '');
    const tokens = q.split(/\s+/).filter(t => t.length > 1 && !STOP.has(t));
    const out = [];
    for (const item of index) {
      if (catFilter && !catFilter(item.i)) continue;
      let score = 0;
      if (item.title === q || item.titleNoSpace === qNoSpace) score += 150;
      else if (item.title.includes(q)) score += 80;
      else if (item.titleNoSpace.includes(qNoSpace)) score += 65;
      for (const t of tokens) {
        if (item.title.includes(t)) score += 35;
        if (item.topic.includes(t)) score += 20;
        if (item.tagsStr.includes(t)) score += 25;
        if (item.summary.includes(t)) score += 15;
        if (item.snippet.includes(t)) score += 8;
      }
      if (item.topic.includes(q)) score += 25;
      if (item.tagsStr.includes(q)) score += 25;
      if (item.summary.includes(q)) score += 15;
      if (item.snippet.includes(q)) score += 10;
      if (item.combinedNoSpace.includes(qNoSpace)) score += 10;
      if (score > 0) out.push({ i: item.i, score });
    }
    out.sort((a, b) => b.score - a.score || a.i - b.i);
    return out;
  }

  const api = { buildIndex, search };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OKFMobileSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
