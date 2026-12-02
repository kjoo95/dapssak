/* 답싹 확장 팝업 — 설정은 chrome.storage.local 에만 저장합니다. */
(function () {
  'use strict';

  var DEFAULTS = { store: '우리 스토어', fee: 6000, mode: 'confirm', on: true };
  var PLATFORM_RE = [
    [/(sell\.)?smartstore\.naver\.com$/, '스마트스토어'],
    [/wing\.coupang\.com$/, '쿠팡 WING'],
    [/zigzag\.kr$/, '지그재그'],
    [/ably\.com$/, '에이블리'],
    [/ohou\.se$/, '오늘의집'],
    [/talktalk?\.naver\.com$/, '네이버 톡톡']
  ];

  var $ = function (id) { return document.getElementById(id); };
  var settings = Object.assign({}, DEFAULTS);
  var tabId = null;

  function platformOf(url) {
    try {
      var h = new URL(url).hostname;
      for (var i = 0; i < PLATFORM_RE.length; i++) if (PLATFORM_RE[i][0].test(h)) return PLATFORM_RE[i][1];
    } catch (e) {}
    return '';
  }

  function setSite(name) {
    var el = $('site');
    if (name) {
      el.className = 'site';
      el.textContent = '✅ ' + name + ' 판매자센터에서 사용 중입니다';
    } else {
      el.className = 'site warn';
      el.textContent = '지원 사이트가 아닙니다 · 스마트스토어·쿠팡 WING·지그재그·에이블리·오늘의집·톡톡에서 열어 주세요';
    }
  }

  /* 탭 주소를 읽을 수 없을 때(권한 제한)는 화면에 주입된 답싹에 직접 물어본다 */
  function detectSite(tab) {
    var name = platformOf(tab.url || '');
    if (name || tabId == null) { setSite(name); return; }
    chrome.tabs.sendMessage(tabId, { type: 'dapssak:ping' }, function (res) {
      if (chrome.runtime.lastError || !res || !res.platform) setSite('');
      else setSite(res.platform);
    });
  }

  function render() {
    $('store').value = settings.store || '';
    $('fee').value = settings.fee;
    $('on').checked = !!settings.on;
    Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === settings.mode);
    });
  }

  function save() {
    settings.store = ($('store').value || '').trim().slice(0, 20) || '우리 스토어';
    settings.fee = Math.max(0, Math.min(50000, Number($('fee').value) || 0));
    settings.on = $('on').checked;
    chrome.storage.local.set({ dapssakSettings: settings });
    render();
    $('ok').textContent = '저장했어요 · 이 브라우저에만 남습니다';
    setTimeout(function () { $('ok').textContent = ''; }, 1800);
  }

  document.addEventListener('DOMContentLoaded', function () {
    chrome.storage.local.get({ dapssakSettings: DEFAULTS }, function (res) {
      settings = Object.assign({}, DEFAULTS, res.dapssakSettings || {});
      render();
    });

    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab) return;
      tabId = tab.id;
      detectSite(tab);
    });

    $('modes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      settings.mode = b.getAttribute('data-mode') === 'auto' ? 'auto' : 'confirm';
      chrome.storage.local.set({ dapssakSettings: settings });
      render();
    });

    $('on').addEventListener('change', save);
    $('store').addEventListener('change', save);
    $('fee').addEventListener('change', save);

    $('fill').addEventListener('click', function () {
      save();
      if (tabId == null) { $('ok').textContent = '활성 탭을 찾지 못했어요'; return; }
      chrome.tabs.sendMessage(tabId, { type: 'dapssak:fill' }, function (res) {
        if (chrome.runtime.lastError || !res) {
          $('ok').textContent = '이 페이지에서는 버튼을 찾지 못했어요. 판매자센터 답글 화면에서 다시 시도해 주세요.';
        } else {
          $('ok').textContent = '✅ 초안을 넣었습니다. 등록은 직접 눌러주세요.';
        }
      });
    });

    $('open').addEventListener('click', function () {
      chrome.tabs.create({ url: 'https://kjoo95.github.io/dapssak/#lab' });
    });
  });
})();
