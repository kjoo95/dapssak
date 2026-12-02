/* 답싹 크롬 확장 — 답변 초안 도우미 (베타 시제품)
 *
 * 원칙
 *  - 비밀번호·쿠키·API 키·결제정보를 읽지도, 저장하지도, 전송하지도 않습니다.
 *  - 화면에 보이는 글(리뷰·문의)과 답변 입력칸만 다룹니다.
 *  - 위험 신호(별점 1~2점·반품·파손·판매자 귀책·욕설/협박)는 자동 모드에서도
 *    바로 넣지 않고 '사장님 확인'을 먼저 요구합니다. 매크로·대량 발송 없음.
 */
(function () {
  'use strict';

  var PLATFORMS = [
    { re: /(sell\.)?smartstore\.naver\.com$/, name: '스마트스토어' },
    { re: /wing\.coupang\.com$/, name: '쿠팡 WING' },
    { re: /zigzag\.kr$/, name: '지그재그' },
    { re: /ably\.com$/, name: '에이블리' },
    { re: /ohou\.se$/, name: '오늘의집' },
    { re: /talktalk?\.naver\.com$/, name: '네이버 톡톡' }
  ];

  var DEFAULTS = { store: '우리 스토어', fee: 6000, mode: 'confirm', on: true };
  var settings = Object.assign({}, DEFAULTS);
  var state = { inquiry: '', kind: '', danger: false, draft: '', open: false };

  var ABUSE_RE = /(씨발|시발|병신|지랄|개새|꺼져|닥쳐|죽여|가만두지|소비자원|고소|고발|소송|언론사|기자에게|방송에|공정위|테러|폭로|박제|깨뭉|커뮤니티(에|에서)|카페에\s*올|올릴\s*(거|게)|위자료|합의금|배로\s*(물|갚)|몇\s*배|정신적\s*피해|사과문\s*공개)/;
  var RETURN_RE = /(반품|환불|교환|청약철회)/;
  var DAMAGE_RE = /(파손|깨져|깨졌|불량|하자|고장|찢어|구멍|오배송|누락|빠져|변질|이물)/;
  var ASK_RE = /(언제|얼마|재고|가능한가요|궁금|배송|출고|송장)/;
  var PRAISE_RE = /(좋아요|좋네요|만족|감사|최고|예뻐|예쁘|편해|친절|재구매|추천|잘\s*(쓰|입|받))/;
  var HARD_STARS = /(별점\s*[1-2]\s*점|★\s*[1-2]|1점|2점)/;

  function platformName() {
    var h = location.hostname;
    for (var i = 0; i < PLATFORMS.length; i++) {
      if (PLATFORMS[i].re.test(h)) return PLATFORMS[i].name;
    }
    return '';
  }

  function looksHidden(el) {
    if (!el) return true;
    var st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return true;
    var r = el.getBoundingClientRect();
    return r.width < 40 || r.height < 16;
  }

  function visible(el) {
    if (!el || looksHidden(el)) return false;
    var r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight + 400);
  }

  /* 답변 입력칸 찾기 — textarea 우선, 없으면 contenteditable */
  function findReplyBox() {
    var areas = Array.prototype.slice.call(document.querySelectorAll('textarea'));
    var best = null, bestScore = -1;
    areas.forEach(function (t) {
      if (looksHidden(t) || t.disabled || t.readOnly) return;
      var hint = ((t.getAttribute('placeholder') || '') + ' ' + (t.getAttribute('name') || '') + ' ' + (t.id || '')).toLowerCase();
      var score = 0;
      if (/답|reply|comment|answer|cs|문의/.test(hint)) score += 5;
      if (/리뷰|review/.test(hint)) score += 2;
      if (t.value && t.value.length > 10) score += 2;
      if (visible(t)) score += 3;
      if (score > bestScore) { bestScore = score; best = t; }
    });
    if (best) return best;
    var edits = Array.prototype.slice.call(document.querySelectorAll('[contenteditable="true"]'));
    for (var i = 0; i < edits.length; i++) {
      if (visible(edits[i]) && !edits[i].closest('.dapssak-panel, .dapssak-fab')) return edits[i];
    }
    return null;
  }

  /* 문의·리뷰 글 찾기 — 선택 영역 → 입력칸 근처 텍스트 → 페이지 상단 리뷰 블록 */
  function findInquiry(box) {
    var sel = '';
    try { sel = String(window.getSelection ? window.getSelection().toString() : '').trim(); } catch (e) {}
    if (sel.length >= 10 && sel.length <= 700) return sel.slice(0, 700);

    var node = box;
    for (var depth = 0; node && depth < 7; depth++) {
      var texts = Array.prototype.slice.call(node.querySelectorAll('p, div, span, td'))
        .filter(function (el) {
          if (el.closest('.dapssak-panel, .dapssak-fab')) return false;
          if (el.querySelector('p, div, span')) return false;
          var t = (el.textContent || '').trim();
          return t.length >= 15 && t.length <= 400;
        })
        .map(function (el) { return (el.textContent || '').trim(); });
      if (texts.length) {
        texts.sort(function (a, b) { return b.length - a.length; });
        return texts[0].slice(0, 700);
      }
      node = node.parentElement;
    }
    return '';
  }

  function detect(text) {
    var t = String(text || '');
    if (!t) return { kind: 'ask', danger: true };
    if (ABUSE_RE.test(t)) return { kind: 'abuse', danger: true };
    if (DAMAGE_RE.test(t)) return { kind: 'damage', danger: true };
    if (RETURN_RE.test(t)) return { kind: 'return', danger: true };
    if (HARD_STARS.test(t)) return { kind: 'review1', danger: true };
    if (PRAISE_RE.test(t) && !HARD_STARS.test(t)) return { kind: 'praise', danger: false };
    if (ASK_RE.test(t)) return { kind: 'ask', danger: false };
    return { kind: 'ask', danger: true };
  }

  function won(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* 초안 문장 — 확장은 서버 없이 이 템플릿만으로 초안을 만든다 (시제품 한계) */
  function makeDraft(kind, store, fee) {
    var f = won(fee);
    var S = store || '저희 스토어';
    if (kind === 'praise') {
      return '안녕하세요, ' + S + '입니다 :)\n후기 남겨주셔서 감사합니다. 마음에 드셨다니 다행이에요. 또 들러주세요!';
    }
    if (kind === 'ask') {
      return '안녕하세요, ' + S + '입니다.\n문의 주신 내용 확인했습니다. 재고·출고 일정 확인해서 오늘 안에 정확한 날짜로 다시 안내드리겠습니다.\n추가로 궁금한 점 있으시면 이 대화로 말씀 주세요.';
    }
    if (kind === 'damage') {
      return '안녕하세요, ' + S + '입니다.\n받아보신 상품에 문제가 있었다니 불편하셨겠습니다.\n· 파손·오배송은 판매자 귀책으로 회수·교환 배송비 전액 저희가 부담합니다 (고객님 추가 비용 0원).\n· 박스 외관과 문제 부위 사진 2장만 보내주시면 바로 교환 또는 환불로 접수해 드리겠습니다.\n· 수거는 접수 후 1~3영업일, 교환품은 검수 후 1~2영업일 안에 발송합니다.';
    }
    if (kind === 'return') {
      return '안녕하세요, ' + S + '입니다.\n문의 주신 내용 확인했습니다.\n· 수령 후 7일 이내 단순변심 반품이 가능하며, 왕복 배송비 ' + f + '원은 구매자 부담입니다.\n· 착용·세탁·택 제거로 상품 가치가 줄어든 경우에는 반품이 제한될 수 있습니다.\n· 상태 사진을 한 장 보내주시면 부분환불이나 교환으로 조정해 드릴 수 있습니다.';
    }
    if (kind === 'review1') {
      return '안녕하세요, ' + S + '입니다.\n남겨주신 내용 확인했습니다. 실제 하자로 확인되면 교환 또는 환불로 처리하고, 안내가 부족했던 부분은 상세페이지에 바로 반영하겠습니다.\n리뷰 수정은 부탁드리지 않습니다. 저희가 해결하는 모습으로 보여드리겠습니다.';
    }
    /* abuse */
    return '안녕하세요, ' + S + '입니다.\n남겨주신 내용은 확인했습니다. 다만 욕설·협박성 표현과 근거 없는 금액 요구는 개별 협의로 진행하기 어렵습니다.\n· 반품·교환·환불은 전자상거래법 제17조·제18조와 플랫폼 규정 범위 안에서 처리합니다.\n· 범위 안의 요청은 바로 접수해 드리겠습니다.\n본 건은 플랫폼 고객센터 분쟁 조정 절차로만 진행하겠습니다.';
  }

  function insertDraft(box, text) {
    if (!box) return false;
    box.focus();
    if (box.tagName === 'TEXTAREA' || box.tagName === 'INPUT') {
      var proto = box.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    box.textContent = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  /* ---------- UI ---------- */
  var fab, panel, draftEl, inquiryEl, statusEl, previewEl;

  function buildUi() {
    if (document.getElementById('dapssakFab')) { fab = document.getElementById('dapssakFab'); return; }
    var host = document.createElement('div');
    host.id = 'dapssakHost';
    host.innerHTML = [
      '<button id="dapssakFab" type="button" title="답싹 — 답변 초안">⚡<span>답싹</span></button>',
      '<div id="dapssakPanel" hidden>',
      '  <div class="ds-head"><b>⚡ 답싹</b><span id="dapssakPlat"></span><button id="dapssakClose" type="button" aria-label="닫기">✕</button></div>',
      '  <div class="ds-modes" role="group" aria-label="응답 모드">',
      '    <button type="button" data-mode="confirm">🛡 안전 도우미</button>',
      '    <button type="button" data-mode="auto">⚡ 자동</button>',
      '  </div>',
      '  <p id="dapssakStatus" class="ds-status"></p>',
      '  <label class="ds-lbl" for="dapssakInquiry">감지된 문의 (고칠 수 있어요)</label>',
      '  <textarea id="dapssakInquiry" rows="3" placeholder="리뷰·문의 글을 선택하거나 여기에 붙여넣으세요"></textarea>',
      '  <div id="dapssakPreview" class="ds-preview" hidden></div>',
      '  <div class="ds-actions">',
      '    <button id="dapssakMake" type="button" class="ds-primary">초안 만들기</button>',
      '    <button id="dapssakFill" type="button" hidden>답글칸에 넣기</button>',
      '  </div>',
      '  <div class="ds-foot"><a href="https://kjoo95.github.io/dapssak/#lab" target="_blank" rel="noopener">웹 데모 열기</a><span>비번·API 수집 0 · 베타</span></div>',
      '</div>'
    ].join('');
    document.documentElement.appendChild(host);

    var style = document.createElement('style');
    style.textContent = [
      '#dapssakHost,#dapssakHost *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}',
      '#dapssakFab{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:6px;padding:10px 14px;border:0;border-radius:999px;background:#0f3d2e;color:#fff;font-size:13px;font-weight:800;cursor:pointer;box-shadow:0 10px 24px -12px rgba(0,0,0,.6)}',
      '#dapssakFab span{font-size:12px}',
      '#dapssakPanel{position:fixed;right:18px;bottom:70px;z-index:2147483001;width:320px;max-width:calc(100vw - 24px);max-height:calc(100vh - 100px);overflow:auto;background:#fff;border:1px solid #e6ecea;border-radius:14px;box-shadow:0 24px 60px -24px rgba(0,0,0,.45);padding:12px;color:#0d1b16}',
      '#dapssakPanel .ds-head{display:flex;align-items:center;gap:6px;font-size:13px}',
      '#dapssakPanel .ds-head span{font-size:10.5px;color:#788a83;font-weight:700}',
      '#dapssakPanel .ds-head button{margin-left:auto;border:0;background:none;font-size:13px;cursor:pointer;color:#788a83}',
      '#dapssakPanel .ds-modes{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:8px 0}',
      '#dapssakPanel .ds-modes button{border:1px solid #e6ecea;background:#fff;border-radius:9px;padding:7px 4px;font-size:11px;font-weight:800;color:#3f4c48;cursor:pointer}',
      '#dapssakPanel .ds-modes button.on{border-color:#0f3d2e;background:#eaf4ef;color:#0f3d2e}',
      '#dapssakPanel .ds-status{margin:0 0 8px;font-size:10.5px;line-height:1.5;color:#5b6b65;background:#f7f9f8;border:1px solid #e9eeec;border-radius:8px;padding:6px 8px}',
      '#dapssakPanel .ds-status.warn{color:#a15c07;background:#fff8ec;border-color:#f3e2c2}',
      '#dapssakPanel .ds-lbl{display:block;font-size:10px;font-weight:800;color:#3f4c48;margin-bottom:3px}',
      '#dapssakPanel textarea{width:100%;font-size:11.5px;line-height:1.5;border:1px solid #e9eeec;border-radius:9px;padding:7px 8px;resize:vertical;color:#0d1b16}',
      '#dapssakPanel .ds-preview{margin-top:8px;max-height:170px;overflow:auto;white-space:pre-line;font-size:11.5px;line-height:1.6;color:#3f4c48;background:#f7f9f8;border:1px solid #e9eeec;border-radius:9px;padding:8px 9px}',
      '#dapssakPanel .ds-actions{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:8px}',
      '#dapssakPanel .ds-actions button{border:1px solid #e6ecea;background:#fff;color:#0f3d2e;border-radius:9px;padding:9px 6px;font-size:11.5px;font-weight:800;cursor:pointer}',
      '#dapssakPanel .ds-actions button.ds-primary{background:#0f3d2e;color:#fff;border-color:#0f3d2e}',
      '#dapssakPanel .ds-foot{display:flex;align-items:center;gap:6px;margin-top:8px;border-top:1px dashed #e9eeec;padding-top:6px;font-size:9.5px;color:#788a83}',
      '#dapssakPanel .ds-foot a{color:#23795b;font-weight:800;text-decoration:none}',
      '#dapssakPanel .ds-foot span{margin-left:auto}'
    ].join('');
    document.documentElement.appendChild(style);

    fab = document.getElementById('dapssakFab');
    panel = document.getElementById('dapssakPanel');
    inquiryEl = document.getElementById('dapssakInquiry');
    draftEl = document.getElementById('dapssakPreview');
    statusEl = document.getElementById('dapssakStatus');
    previewEl = document.getElementById('dapssakPreview');
    document.getElementById('dapssakPlat').textContent = platformName() || '지원 사이트';

    fab.addEventListener('click', function () {
      state.open = !state.open;
      panel.hidden = !state.open;
      if (state.open) refreshFromPage();
    });
    document.getElementById('dapssakClose').addEventListener('click', function () {
      state.open = false;
      panel.hidden = true;
    });
    panel.addEventListener('click', function (e) {
      var m = e.target.closest('[data-mode]');
      if (m) { setMode(m.getAttribute('data-mode')); return; }
      if (e.target.id === 'dapssakMake') { prepare(); return; }
      if (e.target.id === 'dapssakFill') { doFill(); return; }
    });
    inquiryEl.addEventListener('input', function () {
      state.inquiry = inquiryEl.value;
      state.draft = '';
      draftEl.hidden = true;
      var f = document.getElementById('dapssakFill');
      if (f) f.hidden = true;
      renderStatus();
    });
    renderMode();
    renderStatus();
  }

  function renderMode() {
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('[data-mode]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === settings.mode);
    });
  }

  function renderStatus() {
    if (!statusEl) return;
    if (!settings.on) {
      statusEl.className = 'ds-status warn';
      statusEl.textContent = '가동 OFF — 팝업에서 켜면 초안을 바로 만들 수 있어요.';
      return;
    }
    var det = detect(state.inquiry);
    var M = settings.mode === 'auto' ? '자동 모드' : '안전 도우미 모드';
    statusEl.className = 'ds-status' + (det.danger ? ' warn' : '');
    if (!state.inquiry) {
      statusEl.textContent = M + ' · 문의 글을 선택하면 자동으로 읽습니다.';
      return;
    }
    var label = { praise: '긍정 리뷰', ask: '단순 문의', return: '반품·환불', damage: '파손·하자', review1: '낮은 별점', abuse: '막무가내·악성' }[det.kind] || '문의';
    if (det.danger) {
      statusEl.textContent = M + ' · ' + label + ' 감지 → 위험 건이라 자동으로 넣지 않습니다. 초안을 보고 직접 [답글칸에 넣기]를 눌러주세요.';
    } else {
      statusEl.textContent = M + ' · ' + label + ' 감지 → 초안을 만들어 바로 넣을 수 있어요.';
    }
  }

  function refreshFromPage() {
    var box = findReplyBox();
    var text = findInquiry(box);
    if (text) {
      state.inquiry = text;
      inquiryEl.value = text;
    }
    renderStatus();
  }

  function setMode(m) {
    settings.mode = m === 'auto' ? 'auto' : 'confirm';
    chrome.storage.local.set({ dapssakSettings: settings });
    renderMode();
    renderStatus();
  }

  function prepare() {
    state.inquiry = (inquiryEl.value || '').trim() || state.inquiry;
    if (!state.inquiry) {
      statusEl.className = 'ds-status warn';
      statusEl.textContent = '문의 글을 먼저 넣어주세요. 리뷰·문의 내용을 선택하면 자동으로 읽어옵니다.';
      return;
    }
    var det = detect(state.inquiry);
    state.kind = det.kind;
    state.danger = det.danger;
    state.draft = makeDraft(det.kind, settings.store, settings.fee);
    draftEl.textContent = state.draft;
    draftEl.hidden = false;
    var f = document.getElementById('dapssakFill');
    f.hidden = false;
    f.textContent = det.danger ? '확인했어요 · 넣기' : '답글칸에 넣기';
    renderStatus();
  }

  function doFill() {
    var box = findReplyBox();
    if (!box) {
      statusEl.className = 'ds-status warn';
      statusEl.textContent = '답변 입력칸을 찾지 못했습니다. 답글 쓰기 화면을 연 뒤 다시 시도해 주세요.';
      return;
    }
    if (!state.draft) prepare();
    if (!state.draft) return;
    if (insertDraft(box, state.draft)) {
      statusEl.className = 'ds-status';
      statusEl.textContent = '✅ 초안을 답변칸에 넣었습니다. 등록 버튼은 사장님이 직접 눌러주세요.';
      state.draft = '';
    }
  }

  chrome.storage.local.get({ dapssakSettings: DEFAULTS }, function (res) {
    settings = Object.assign({}, DEFAULTS, res.dapssakSettings || {});
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', buildUi);
    } else {
      buildUi();
    }
  });

  chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
    if (!msg || msg.type !== 'dapssak:fill') return;
    if (!panel) buildUi();
    state.open = true;
    panel.hidden = false;
    refreshFromPage();
    prepare();
    doFill();
    reply({ ok: true });
  });
})();
