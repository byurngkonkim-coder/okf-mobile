// 폰용 OKF 지식위키 설정. 비밀 값이 아니다(OAuth 클라이언트 ID 는 브라우저에 공개되는 값).
// Gemini API 키는 여기에 넣지 않는다 — 폰 화면 「설정」에서 입력하면 그 폰 브라우저에만 저장된다.
window.OKF_MOBILE_CONFIG = {
  // Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → OAuth 2.0 클라이언트 ID(웹 애플리케이션)
  clientId: '35152403528-o7cngu0oque5q7b00aujhugjk80ibo26.apps.googleusercontent.com',
  indexName: 'okf_index.json.gz',      // _tools/mobile_sync.py INDEX_NAME
  inboxFolder: 'OKF_mobile_inbox',     // _tools/mobile_sync.py INBOX
  geminiModel: 'gemini-3.6-flash',     // ai_config.json gemini.default_model
};
