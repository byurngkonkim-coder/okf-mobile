// 화면색 선택(12-07) — 첫 그림 전에 <html data-theme> 를 정해 깜빡임이 없게 <head> 에서 바로 읽는다.
// 값: auto(폰 설정 따름) · light(미색 종이) · dark(어둡게) · sepia(세피아). 저장은 이 폰 브라우저 localStorage.
(function () {
  'use strict';
  var KEY = 'okfm_theme', THEMES = ['auto', 'light', 'dark', 'sepia'];
  var BAR = { light: '#fbf9f4', dark: '#262320', sepia: '#fbf5e6' };  // 주소창 색 = 각 배색의 --card
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function get() { var t = ''; try { t = localStorage.getItem(KEY) || ''; } catch (e) {} return THEMES.indexOf(t) >= 0 ? t : 'auto'; }
  function apply() {
    var t = get(), v = t === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : t;
    document.documentElement.setAttribute('data-theme', v);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', BAR[v]);
  }
  function set(t) { try { localStorage.setItem(KEY, THEMES.indexOf(t) >= 0 ? t : 'auto'); } catch (e) {} apply(); }
  if (mq) (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
  apply();
  window.OKFTheme = { get: get, set: set, apply: apply };
})();
