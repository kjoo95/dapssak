/* 답싹 크롬 확장 — 답변 초안 도우미 (베타 시제품 · v0.1.3)
 *
 * v0.1.3 — 유형별 고정 문장 1개 → 사람 말투 회전 풀(인사·공감·안내·마무리 각 5종).
 *          같은 문의에 연속으로 눌러도 직전 문장과 겹치지 않게 뽑고, 플랫폼 용어를 섞는다.
 *
 * 원칙
 *  - 비밀번호·쿠키·API 키·결제정보를 읽지도, 저장하지도, 전송하지도 않습니다.
 *  - 화면에 보이는 글(리뷰·문의)과 답변 입력칸만 다룹니다.
 *  - 위험 신호(별점 1~2점·반품·파손·판매자 귀책·욕설/협박)는 자동 모드에서도
 *    바로 넣지 않고 '사장님 확인'을 먼저 요구합니다. 매크로·대량 발송 없음.
 *  - 등록(전송) 버튼은 절대 누르지 않습니다. 초안만 입력칸에 넣습니다.
 */
(function () {
  'use strict';

  var PLATFORMS = [
    { re: /(sell\.)?smartstore\.naver\.com$/, name: '스마트스토어', key: 'smartstore' },
    { re: /wing\.coupang\.com$/, name: '쿠팡 WING', key: 'coupang' },
    { re: /zigzag\.kr$/, name: '지그재그', key: 'zigzag' },
    { re: /ably\.com$/, name: '에이블리', key: 'ably' },
    { re: /ohou\.se$/, name: '오늘의집', key: 'ohou' },
    { re: /soffice\.11st\.co\.kr$/, name: '11번가', key: '11st' },
    { re: /talktalk?\.naver\.com$/, name: '네이버 톡톡', key: 'talktalk' }
  ];

  /* 라이브 모의 판매자센터 — 판매자 계정 없이 확장을 시험하는 공개 테스트 페이지 */
  var MOCK = {
    host: 'kjoo95.github.io',
    path: '/dapssak/mock-seller.html',
    labels: { smartstore: '스마트스토어', coupang: '쿠팡 WING', zigzag: '지그재그' }
  };

  var DEFAULTS = { store: '우리 스토어', fee: 6000, mode: 'confirm', on: true, tone: 'formal' };
  var settings = Object.assign({}, DEFAULTS);
  var state = { box: null, inquiry: '', srcEl: null, kind: '', danger: false, draft: '', open: false };

  var ABUSE_RE = /(씨발|시발|병신|지랄|개새|꺼져|닥쳐|죽여|가만두지|소비자원|고소|고발|소송|언론사|기자에게|제보|방송에|공정위|테러|폭로|박제|깨뭉|커뮤니티(에|에서)|카페에\s*올|올릴\s*(거|게)|위자료|합의금|배로\s*(물|갚)|몇\s*배|정신적\s*피해|사과문\s*공개)/;
  var RETURN_RE = /(반품|환불|교환|청약철회)/;
  var DAMAGE_RE = /(파손|깨져|깨졌|불량|하자|고장|찢어|구멍|오배송|누락|빠져|변질|이물|찌그러)/;
  var ASK_RE = /(언제|얼마|재고|가능한가요|궁금|배송|출고|송장)/;
  var PRAISE_RE = /(좋아요|좋네요|만족|감사|최고|예뻐|예쁘|편해|친절|재구매|추천|잘\s*(쓰|입|받))/;
  var HARD_STARS = /(별점\s*[1-2]\s*점|★\s*[1-2]|1점|2점)/;

  /* 문의 글 후보에서 걸러낼 잡음 — 날짜·주문번호·버튼 글자·상품명 등 */
  var NOISE_RE = /^(상품평|리뷰|문의|답변|등록|수정|삭제|더보기|전체보기|구매확정|배송완료|주문취소|교환|반품|환불|고객센터|스토어|판매자|사장님|알림|메뉴|로그아웃|검색|전체|오늘|어제)$/;
  var DATETIME_RE = /^\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}(\s+\d{1,2}:\d{2})?$|^\d{1,2}:\d{2}$|^\d{8,}$/;
  var HINT_GOOD = /(content|review|inquiry|question|qna|message|body|cont|txt|comment|문의|내용)/;
  var HINT_BAD = /(title|tit|subject|head|summary|summ|prod|goods|item|option|thumb|price|brand|name|count|cnt|date|time)/;

  function isMockPage() {
    if (!/(^|\/)mock-seller\.html$/.test(location.pathname)) return false;
    var h = location.hostname;
    return h === MOCK.host || h === 'localhost' || h === '127.0.0.1';
  }

  /* 모의 페이지에서 지금 골라 둔 플랫폼 탭 (#smartstore / #coupang / #zigzag) */
  function mockKey() {
    var h = (location.hash || '').replace(/^#/, '').toLowerCase();
    if (h === 'smartstore' || h === 'coupang' || h === 'zigzag') return h;
    var b = (document.body && document.body.className) || '';
    if (/(^|\s)coupang(\s|$)/.test(b)) return 'coupang';
    if (/(^|\s)zigzag(\s|$)/.test(b)) return 'zigzag';
    return 'smartstore';
  }

  function platformName() {
    if (isMockPage()) return MOCK.labels[mockKey()];
    var h = location.hostname;
    for (var i = 0; i < PLATFORMS.length; i++) {
      if (PLATFORMS[i].re.test(h)) return PLATFORMS[i].name;
    }
    return '';
  }

  /* 초안 문장에 쓸 플랫폼 키 — 모의 화면은 탭 해시를 따른다 */
  function platformKey() {
    if (isMockPage()) return mockKey();
    var h = location.hostname;
    for (var i = 0; i < PLATFORMS.length; i++) {
      if (PLATFORMS[i].re.test(h)) return PLATFORMS[i].key;
    }
    return '';
  }

  /* 패널에 보여 줄 이름 — 모의 페이지면 '· 모의'를 붙여 실제 판매자센터로 오해하지 않게 */
  function platformLabel() {
    var n = platformName();
    if (!n) return '';
    return isMockPage() ? n + ' · 모의' : n;
  }

  /* 모의 페이지가 '확장 연결됨' 배지를 켜도록 표시를 남긴다 */
  function markMock() {
    if (!isMockPage()) return;
    try { document.documentElement.setAttribute('data-dapssak', platformName()); } catch (e) {}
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

  function norm(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  /* 요소의 글자만 모은다 — 우리가 넣은 버튼·패널 글자는 빼고 */
  function textOf(el) {
    var parts = [];
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { parts.push(c.nodeValue); continue; }
        if (c.nodeType !== 1) continue;
        if (c.id === 'dapssakHost' || c.id === 'dapssakFab' || c.id === 'dapssakPanel') continue;
        if (c.classList && c.classList.contains('dapssak-chip')) continue;
        walk(c);
      }
    })(el);
    return norm(parts.join(' '));
  }

  function ours(el) {
    /* 우리가 넣은 UI(플로팅 버튼·확인 패널·인라인 버튼)는 절대 문의 글로 읽지 않는다 */
    return !!(el && el.closest && el.closest('#dapssakHost, #dapssakFab, .dapssak-chip'));
  }

  /* 답변 입력칸 찾기 — textarea 우선, 없으면 contenteditable */
  function replyBoxes() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('textarea'), function (t) {
      if (ours(t) || t.disabled || t.readOnly || looksHidden(t)) return;
      var hint = ((t.getAttribute('placeholder') || '') + ' ' + (t.getAttribute('name') || '') + ' ' + (t.id || '')).toLowerCase();
      var isReply = /답|reply|comment|answer|cs|문의|리뷰|review/.test(hint);
      if (!isReply && findInquiry(t).text.length < 12) return;
      out.push(t);
    });
    return out;
  }

  function findReplyBox() {
    var areas = replyBoxes();
    var best = null, bestScore = -1;
    areas.forEach(function (t) {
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
      if (visible(edits[i]) && !ours(edits[i])) return edits[i];
    }
    return null;
  }

  /* 문의 글 후보 점수 — '내용'에 가까운 글자를 고르고 상품명·날짜·버튼 글자는 뺀다 */
  function scoreCandidate(el, t) {
    var cls = typeof el.className === 'string' ? el.className : '';
    var hint = (cls + ' ' + (el.id || '') + ' ' + (el.getAttribute('data-testid') || '') + ' ' + (el.getAttribute('name') || '')).toLowerCase();
    var s = Math.min(t.length, 140) / 7;
    if (/[가-힣]/.test(t)) s += 4;
    if (HINT_GOOD.test(hint)) s += 8;
    if (HINT_BAD.test(hint)) s -= 6;
    if (NOISE_RE.test(t) || DATETIME_RE.test(t)) s -= 14;
    if (/^[\d,\s]+원$/.test(t)) s -= 14;
    if (/[.!?)]$/.test(t)) s += 2;
    if (ABUSE_RE.test(t) || DAMAGE_RE.test(t) || RETURN_RE.test(t)) s += 4;
    else if (PRAISE_RE.test(t)) s += 3;
    var tag = (el.tagName || '').toLowerCase();
    if (/^(button|a|label|h1|h2|h3|h4|th|strong|b|small|time|em|option)$/.test(tag)) s -= 8;
    return s;
  }

  /* 한 영역 안의 문의 글 후보를 모은다 */
  function collectCandidates(scope, boxRect) {
    var out = [];
    var els = scope.querySelectorAll('p, div, span, td, li, dd, pre, blockquote');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (ours(el)) continue;
      if (el.querySelector('p, div, span, li, td, dd, pre, textarea, blockquote')) continue;
      var t = textOf(el);
      if (t.length < 12 || t.length > 700) continue;
      var cls = typeof el.className === 'string' ? el.className : '';
      var hint = (cls + ' ' + (el.id || '')).toLowerCase();
      var strong = HINT_GOOD.test(hint) || ABUSE_RE.test(t) || DAMAGE_RE.test(t) || RETURN_RE.test(t);
      var dist = 0;
      if (boxRect && el.getBoundingClientRect) {
        var r = el.getBoundingClientRect();
        if (r.bottom < boxRect.top - 900 || r.top > boxRect.bottom + 320) continue;
        dist = Math.min(12, Math.abs(boxRect.top - r.bottom) / 90);
      }
      out.push({ el: el, text: t, score: scoreCandidate(el, t) - dist, strong: strong });
    }
    return out;
  }

  /* 문의·리뷰 글 찾기 — 선택 영역 → 입력칸과 같은 카드 안의 글 → 페이지 상단 리뷰 블록 */
  function findInquiry(box) {
    var sel = '';
    try { sel = norm(window.getSelection ? window.getSelection().toString() : ''); } catch (e) {}
    if (sel.length >= 10 && sel.length <= 700) return { text: sel.slice(0, 700), el: null };

    var boxRect = box && box.getBoundingClientRect ? box.getBoundingClientRect() : null;
    var node = box ? box.parentElement : null;
    var scope = null, fallbackScope = null;

    /* 답변칸에서 위로 올라가며 '이 문의 카드'를 찾는다 — 카드 밖 글(다른 리뷰)은 읽지 않는다 */
    for (var depth = 0; node && depth < 9 && node !== document.body; depth++) {
      var cands = collectCandidates(node, boxRect);
      if (cands.length && !fallbackScope) fallbackScope = node;
      var solid = cands.filter(function (c) { return c.strong && c.score >= 9; });
      if (solid.length) { scope = node; break; }
      if (cands.length && cands.some(function (c) { return c.score >= 16; })) { scope = node; break; }
      node = node.parentElement;
    }

    var pool = scope ? collectCandidates(scope, boxRect)
      : fallbackScope ? collectCandidates(fallbackScope, boxRect)
        : collectCandidates(document.body, boxRect);
    var best = null;
    for (var i = 0; i < pool.length; i++) {
      if (!best || pool[i].score > best.score) best = pool[i];
    }
    if (!best || best.score < 3) return { text: '', el: null };
    return { text: best.text.slice(0, 700), el: best.el };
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

  var KIND_LABEL = { praise: '긍정 리뷰', ask: '단순 문의', return: '반품·환불', damage: '파손·하자', review1: '낮은 별점', abuse: '막무가내·악성' };

  function won(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ---------- 답변 말투 · 문장 회전 풀 (v0.1.3) ----------
   * 예전엔 유형마다 고정 문장 1개뿐이라 연속으로 누르면 같은 답변이 올라갔다.
   * 이제는 인사 · 공감 · 핵심 안내 · 마무리를 말투별로 여러 문장씩 두고,
   * 가방(bag)에서 뽑듯 한 바퀴를 다 쓸 때까지 같은 문장이 다시 나오지 않게 한다.
   * 말투: 정중(formal) · 친근(friendly) · 담백·간결(plain) · 단호(firm)
   */
  var TONES = ['formal', 'friendly', 'plain', 'firm'];
  var TONE_LABEL = { formal: '정중', friendly: '친근', plain: '담백·간결', firm: '단호' };

  var bags = {};

  function shuffled(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(i);
    for (var j = a.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1)), t = a[j];
      a[j] = a[k]; a[k] = t;
    }
    return a;
  }

  /* 슬롯별 회전 뽑기 — 같은 슬롯에서 직전에 쓴 문장은 한 바퀴 돌기 전 다시 나오지 않는다 */
  function pick(slot, list) {
    if (!list || !list.length) return '';
    var bag = bags[slot];
    if (!bag) bag = bags[slot] = { queue: shuffled(list.length), last: -1 };
    if (!bag.queue.length) {
      bag.queue = shuffled(list.length);
      if (list.length > 1 && bag.queue[0] === bag.last) {
        var sw = 1 + Math.floor(Math.random() * (bag.queue.length - 1));
        bag.queue[0] = bag.queue[sw]; bag.queue[sw] = bag.last;
      }
    }
    var idx = bag.queue.shift();
    bag.last = idx;
    return list[idx];
  }

  /* 인사 — 말투별 5~6종 */
  var HI = {
    formal: [
      '안녕하세요, {S}입니다.',
      '안녕하세요, {S} 담당자입니다.',
      '문의 주셔서 감사합니다. {S}입니다.',
      '안녕하세요. {S}에서 답변드립니다.',
      '반갑습니다, {S}입니다.',
      '안녕하세요, {S} 고객지원입니다.'
    ],
    friendly: [
      '안녕하세요, {S}{COP} :)',
      '안녕하세요! {S}입니다 :)',
      '{S}{COP}. 문의 남겨주셔서 감사해요.',
      '안녕하세요, {S}에서 인사드려요!',
      '반가워요, {S}입니다 :)'
    ],
    plain: [
      '{S}입니다.',
      '안녕하세요, {S}입니다.',
      '{S} 담당입니다.',
      '문의 건으로 {S}입니다.',
      '{S}입니다. 안내드립니다.'
    ],
    firm: [
      '안녕하세요. {S}입니다.',
      '{S} 담당자입니다.',
      '문의 건으로 답변드립니다. {S}입니다.',
      '안녕하세요, {S}입니다. 아래와 같이 안내드립니다.',
      '{S}입니다. 접수된 건에 대해 안내드립니다.'
    ]
  };

  /* 공감·확인 한 줄 — 유형 × 말투별 4종 */
  var FEEL = {
    praise: {
      formal: ['후기 남겨주셔서 감사합니다.', '정성스러운 후기 감사드립니다.', '좋게 봐주셔서 감사합니다.', '사진까지 남겨주셔서 감사합니다.'],
      friendly: ['후기 남겨주셔서 감사해요!', '이렇게 좋게 봐주시니 힘이 나네요 :)', '사진까지 올려주셔서 고마워요.', '칭찬 남겨주셔서 감사해요!'],
      plain: ['후기 감사합니다.', '후기 잘 봤습니다.', '좋게 봐주셔서 고맙습니다.', '사진 후기 감사합니다.'],
      firm: ['후기 확인했습니다. 감사합니다.', '남겨주신 후기 확인했습니다.', '좋은 평가 감사드립니다.', '사진 후기 확인했습니다.']
    },
    ask: {
      formal: ['문의 주신 내용 확인했습니다.', '말씀 주신 부분 확인했습니다.', '남겨주신 문의 확인했습니다.', '궁금하신 점 접수했습니다.'],
      friendly: ['문의 주신 내용 확인했어요!', '말씀 주신 부분 잘 봤어요.', '궁금하신 점 확인했어요 :)', '문의 남겨주셔서 감사해요.'],
      plain: ['확인했습니다.', '문의 확인했습니다.', '내용 봤습니다.', '접수했습니다.'],
      firm: ['접수된 문의 확인했습니다.', '문의 내용 확인했습니다.', '확인 결과를 안내드립니다.', '문의 건 접수 확인했습니다.']
    },
    ret: {
      formal: ['반품 문의 주셔서 확인했습니다.', '교환·반품을 원하시는 상황으로 이해했습니다.', '받아보신 상품이 마음에 안 드셨다니 아쉽습니다.', '불편을 드려 죄송합니다.'],
      friendly: ['반품 문의 확인했어요.', '상품이 마음에 안 드셨군요, 아쉽네요.', '불편하게 해드려 죄송해요.', '교환·반품 원하시는 걸로 이해했어요.'],
      plain: ['반품 문의 확인했습니다.', '교환·반품 요청으로 접수했습니다.', '내용 확인했습니다.', '불편 드려 죄송합니다.'],
      firm: ['반품·교환 규정에 따라 안내드립니다.', '접수 가능 여부를 기준대로 확인했습니다.', '반품 요청 건 확인했습니다.', '규정에 따라 처리 가능한 범위를 확인했습니다.']
    },
    damage: {
      formal: ['받아보신 상품에 문제가 있었다니 불편하셨겠습니다.', '이런 상태로 도착해 많이 속상하셨겠습니다.', '파손된 상품을 받으셨다니 죄송합니다.', '사진으로 확인해 보니 배송 중 충격이 있었던 것 같습니다.'],
      friendly: ['이런 상태로 도착해서 많이 속상하셨죠?', '파손된 채 받으셔서 정말 죄송해요.', '사진 봤어요. 이건 저희가 바로 처리해 드릴게요.', '불편 드려서 죄송해요. 바로 확인할게요.'],
      plain: ['파손된 상품을 받으셨습니다.', '불편 드려 죄송합니다.', '사진 확인했습니다.', '파손 상태 확인했습니다.'],
      firm: ['파손 상태 접수 확인했습니다.', '사진으로 파손 상태 확인했습니다.', '불량·파손 건으로 접수했습니다.', '수령 상품의 파손 사실을 확인했습니다.']
    },
    review1: {
      formal: ['기대에 못 미쳐 드려 죄송합니다.', '불편하셨던 부분 확인했습니다.', '낮은 별점을 남기실 만큼 아쉬우셨겠습니다.', '솔직한 후기 감사합니다. 부족한 부분 확인했습니다.'],
      friendly: ['기대에 못 미쳐 드려 죄송해요.', '아쉬우셨던 부분 확인했어요.', '솔직하게 남겨주셔서 감사해요.', '부족했던 부분이 있었던 것 같아요. 죄송합니다.'],
      plain: ['불편 드려 죄송합니다.', '후기 확인했습니다.', '아쉬우셨던 부분 확인했습니다.', '낮은 별점 확인했습니다.'],
      firm: ['후기 내용 확인했습니다.', '지적하신 부분 확인했습니다.', '하자 여부를 확인하겠습니다.', '남겨주신 평가 확인했습니다.']
    },
    abuse: {
      formal: ['남겨주신 내용은 확인했습니다.', '문의 내용 접수 확인했습니다.', '말씀하신 부분 확인했습니다.', '남겨주신 글 확인했습니다.'],
      friendly: ['남겨주신 내용 봤어요.', '문의 확인했어요.', '말씀하신 부분 확인했습니다.', '남겨주신 글 잘 봤습니다.'],
      plain: ['확인했습니다.', '내용 봤습니다.', '접수했습니다.', '아래와 같이 안내드립니다.'],
      firm: ['접수된 내용 확인했습니다.', '문의 내용 확인했습니다.', '남겨주신 요구 사항 확인했습니다.', '확인 결과를 안내드립니다.']
    }
  };

  /* 핵심 안내 — 유형별 (말투와 무관하게 사실은 그대로 지킨다) */
  var ASK_CORE = [
    '재고와 출고 일정을 다시 확인해서 오늘 안에 정확한 날짜로 안내드리겠습니다.',
    '해당 옵션 재고는 확인했습니다. 정확한 출고일은 한 번 더 확인해서 말씀드릴게요.',
    '출고 일정은 주문 순서와 재고에 따라 조금씩 달라집니다. 확인 후 바로 알려드리겠습니다.',
    '재고는 여유가 있고 주문 순서대로 출고되고 있습니다. 나가면 송장 번호로 바로 알려드릴게요.',
    '확인이 필요한 부분이라 담당자에게 확인 중입니다. 결과가 나오는 대로 오늘 안에 답 주겠습니다.'
  ];

  var RET_CORE = [
    '· 수령 후 7일 이내에는 단순변심으로도 반품이 가능합니다.\n· 이 경우 왕복 배송비 {fee}원은 구매자 부담입니다.',
    '· 단순변심 반품은 수령 후 7일 안에 신청할 수 있고, 왕복 배송비 {fee}원이 발생합니다.',
    '· 반품 접수는 수령일로부터 7일 이내까지 가능하며, 왕복 배송비 {fee}원은 고객님 부담입니다.',
    '· 7일 이내 단순변심 반품이 가능합니다. 왕복 배송비 {fee}원은 구매자 부담입니다.\n· 접수해 주시면 회수 기사님 방문 일정부터 잡아드리겠습니다.',
    '· 수령 후 7일 이내에 반품 신청이 가능하고, 왕복 배송비 {fee}원이 발생하는 점 참고 부탁드립니다.'
  ];

  var RET_COND = [
    '· 착용·세탁·택 제거로 상품 가치가 줄어든 경우에는 반품이 제한될 수 있습니다.',
    '· 사용 흔적이나 구성품 누락이 있으면 반품이 어려울 수 있습니다.',
    '· 포장을 개봉하셔도 상품 확인 목적이면 반품 가능합니다.',
    '· 상태 사진 한 장 보내주시면 부분환불이나 교환으로 조정해 드릴 수 있습니다.',
    '· 검수 후 상태에 따라 교환으로 안내드릴 수 있습니다.'
  ];

  var DMG_CORE = [
    '· 파손·오배송은 판매자 귀책으로 처리해서 회수·교환 배송비는 저희가 전액 부담합니다. 고객님 부담은 0원입니다.',
    '· 이런 경우는 판매자 귀책이라 왕복 배송비를 포함해 고객님께 청구되는 비용은 0원입니다.',
    '· 파손 건은 판매자 귀책으로 접수되며, 회수·재발송 비용은 모두 저희가 부담합니다(고객님 0원).',
    '· 판매자 귀책으로 처리하니 배송비 포함 추가 비용은 0원입니다. 회수부터 교환까지 저희가 진행합니다.',
    '· 파손·오배송은 판매자 귀책 건으로, 고객님께서 부담하실 비용은 0원입니다.'
  ];

  var DMG_PHOTO = [
    '· 박스 외관과 문제 부위 사진 2장만 보내주시면 바로 접수해 드리겠습니다.',
    '· 문제 부위가 잘 보이는 사진 2장과 받으신 박스 사진을 함께 보내주세요.',
    '· 사진 2장(박스 + 파손 부위)만 있으면 교환 접수 바로 가능합니다.',
    '· 파손 부위와 택배 박스 상태를 사진으로 남겨 주시면 확인 후 바로 처리하겠습니다.',
    '· 사진 두 장만 첨부해 주시면 따로 설명하지 않으셔도 됩니다.'
  ];

  var DMG_ETA = [
    '· 수거는 접수 후 1~3영업일, 교환품은 검수 후 1~2영업일 안에 발송합니다.',
    '· 보통 회수 다음 날 새 상품이 출고되고, 물량에 따라 1~2영업일 걸릴 수 있습니다.',
    '· 접수 후 회수(1~3영업일) → 재발송 순서로 진행되며, 교환품은 검수 후 1~2영업일 안에 나갑니다.',
    '· 회수 일정은 택배사와 조율해 잡아드리고, 교환품은 검수 후 1~2영업일 안에 출고됩니다.',
    '· 오늘 접수하시면 내일이나 모레 회수 방문이 잡히고, 새 상품은 그다음 날 출고됩니다.'
  ];

  var REV_CORE = [
    '실제 하자로 확인되면 교환 또는 환불로 처리하겠습니다.',
    '사진이나 증상을 알려주시면 하자 여부를 확인해서 교환·환불로 처리해 드리겠습니다.',
    '받아보신 상품 상태를 확인할 수 있게 사진 한 장만 보내주세요. 하자면 바로 교환해 드립니다.',
    '같은 증상이 반복되지 않도록 입고 검수를 다시 점검하겠습니다.',
    '안내가 부족했던 부분은 상세페이지에 바로 반영하겠습니다.'
  ];

  var REV_PROMISE = [
    '리뷰 수정은 부탁드리지 않습니다. 저희가 해결하는 모습으로 보여드리겠습니다.',
    '별점은 그대로 두셔도 됩니다. 불편한 부분만 해결해 드리겠습니다.',
    '삭제나 수정 부탁은 드리지 않겠습니다. 처리 결과로 말씀드리겠습니다.',
    '후기는 고치지 않으셔도 괜찮습니다. 불편한 부분만 해결해 드릴게요.',
    '리뷰는 손대지 않으셔도 됩니다. 저희 쪽에서 바로 조치하겠습니다.'
  ];

  var AB_LINE = [
    '다만 욕설·협박성 표현과 근거 없는 금액 요구는 개별 협의로 진행하기 어렵습니다.',
    '다만 협박성 표현이나 근거 없는 배상 요구에는 응하기 어렵다는 점 양해 부탁드립니다.',
    '다만 욕설·위협적인 표현이 포함된 요구는 별도 합의 대상이 아닙니다.',
    '다만 근거 자료 없이 금액을 특정해 요구하시는 부분은 수용하기 어렵습니다.',
    '다만 협박·비방성 표현과 근거 없는 금액 요구는 응대 범위를 벗어납니다.'
  ];

  var AB_BASIS = [
    '· 반품·교환·환불은 전자상거래법 제17조·제18조와 플랫폼 규정 범위 안에서 처리합니다.',
    '· 환불·교환 기준은 전자상거래법과 플랫폼 규정에 따라 동일하게 적용됩니다.',
    '· 처리 기준은 전자상거래법 제17조(청약철회)와 플랫폼 정책이며, 예외를 두지 않습니다.',
    '· 저희는 전자상거래법과 플랫폼 규정에 정해진 범위대로만 처리하고 있습니다.',
    '· 법령과 플랫폼 규정에 없는 보상은 드릴 수 없다는 점 미리 말씀드립니다.'
  ];

  var AB_OFFER = [
    '· 범위 안의 요청(교환·환불·부분환불)은 바로 접수해 드리겠습니다.',
    '· 정상적인 교환·환불 요청은 지금이라도 접수 가능합니다.',
    '· 제품에 문제가 있다면 사진 확인 후 교환·환불로 처리해 드립니다.',
    '· 규정 안에서 가능한 조치는 최대한 도와드리겠습니다.',
    '· 교환·환불 접수는 언제든 열려 있습니다.'
  ];

  /* 마무리 — 유형군 × 말투별 */
  var CLOSE_PRAISE = {
    formal: ['또 들러주세요.', '다음에도 정성껏 챙겨 보내드리겠습니다.', '필요하실 때 편하게 찾아주세요.', '다음 구매도 만족드릴 수 있게 준비하겠습니다.'],
    friendly: ['또 들러주세요!', '다음에도 잘 챙겨서 보내드릴게요 :)', '필요하실 때 편하게 찾아주세요!', '오늘 하루도 좋은 하루 보내세요!'],
    plain: ['감사합니다.', '또 뵙겠습니다.', '참고 부탁드립니다.', '좋은 하루 보내세요.'],
    firm: ['확인했습니다. 감사합니다.', '다음에도 동일하게 챙기겠습니다.', '앞으로도 잘 챙기겠습니다.', '감사합니다.']
  };

  var CLOSE_INFO = {
    formal: ['추가 문의는 이 대화로 남겨주시면 확인 후 답변드리겠습니다.', '더 궁금한 점이 있으시면 언제든 말씀해 주세요.', '기다려 주셔서 감사합니다.', '편하실 때 회신 주시면 이어서 진행하겠습니다.'],
    friendly: ['더 궁금한 게 있으면 편하게 말씀 주세요!', '필요하시면 언제든 불러주세요 :)', '이 대화로 답 주시면 바로 확인할게요.', '조금만 기다려 주시면 금방 다시 연락드릴게요.'],
    plain: ['확인 후 다시 연락드리겠습니다.', '문의 있으면 말씀 주세요.', '참고 부탁드립니다.', '이상입니다.'],
    firm: ['확인 후 처리 결과를 알려드리겠습니다.', '추가 확인이 필요하면 말씀 주세요.', '문의는 이 대화로만 접수합니다.', '이상으로 안내드립니다.']
  };

  var CLOSE_FIX = {
    formal: ['접수를 원하시면 주문번호와 함께 말씀 주세요. 바로 도와드리겠습니다.', '반품·교환 접수 도와드릴 테니 편하실 때 말씀 주세요.', '교환·부분환불 등 다른 방법을 원하시면 그것도 가능합니다.', '진행 상황은 접수 후 문자로 알려드리겠습니다.'],
    friendly: ['접수 원하시면 주문번호만 보내주세요. 제가 바로 도와드릴게요!', '다른 방법(교환·부분환불)이 더 편하시면 그쪽으로 진행해 드릴게요.', '처리되는 대로 문자로 알려드릴게요 :)', '편하실 때 말씀 주세요!'],
    plain: ['주문번호 보내주시면 접수하겠습니다.', '교환·부분환불도 가능합니다.', '접수 후 문자로 알려드리겠습니다.', '이상입니다.'],
    firm: ['주문번호 확인되면 규정대로 접수하겠습니다.', '회수·교환은 정해진 절차대로 진행합니다.', '처리 결과는 문자로 알려드리겠습니다.', '이상으로 안내드립니다.']
  };

  var CLOSE_CLAIM = {
    formal: ['본 건은 플랫폼 고객센터 분쟁 조정 절차로만 진행하겠습니다.', '앞으로의 진행은 플랫폼 분쟁 조정 절차를 통해서만 답변드리겠습니다.', '이후 연락은 플랫폼 고객센터 분쟁 조정 채널로 일원화하겠습니다.', '추가 요구는 플랫폼 분쟁 조정 절차로 접수해 주시면 그에 따라 답변드리겠습니다.'],
    friendly: ['이 건은 플랫폼 분쟁 조정 절차로만 진행되는 점 양해 부탁드려요.', '이후 답변은 플랫폼 분쟁 조정 쪽으로 일원화할게요.', '규정 밖 요구는 플랫폼 분쟁 조정으로 접수해 주시면 확인하겠습니다.'],
    plain: ['본 건은 분쟁 조정 절차로만 진행합니다.', '이후 답변은 분쟁 조정 채널로 일원화합니다.', '추가 요구는 분쟁 조정으로 접수해 주세요.'],
    firm: ['본 건은 분쟁 조정 절차에서만 다뤄지며, 별도 협의는 하지 않습니다.', '이후 진행은 플랫폼 분쟁 조정 절차로만 답변드리겠습니다.', '규정 밖 요구는 분쟁 조정 절차로 접수해 주세요.', '추가 요구는 플랫폼 분쟁 조정으로만 접수됩니다.']
  };

  /* 플랫폼별 표현 — 감지된 플랫폼에 맞는 용어·절차 */
  var PLAT_HINT = {
    ask: {
      smartstore: ['확인되는 대로 스마트스토어 톡톡으로도 안내드리겠습니다.'],
      coupang: ['쿠팡 WING에서 답변 등록하면 고객님께 SMS 알림이 발송됩니다.'],
      zigzag: ['지그재그 파트너센터 문의로 답변드리고 있습니다.'],
      ably: ['에이블리 셀러센터 문의로 답변드립니다.'],
      ohou: ['오늘의집 문의는 이 대화로 답변드립니다. 배송 일정 확정되면 바로 알려드릴게요.'],
      '11st': ['11번가 셀러오피스 문의로 확인하고 있습니다.'],
      talktalk: ['톡톡 대화로 바로 답변드릴게요.']
    },
    ret: {
      smartstore: ['스마트스토어 톡톡으로 반품 접수 도와드리겠습니다.'],
      coupang: ['쿠팡 WING 기준으로 회수·반품을 접수하며, 로켓 배송 상품은 쿠팡 고객센터 접수도 함께 확인해 주세요.'],
      zigzag: ['지그재그 검수 기준상 착용 흔적·택 제거가 있으면 반품이 어려울 수 있습니다.'],
      ably: ['에이블리 검수 기준에 따라 착용 흔적·세탁 여부를 확인합니다.'],
      ohou: ['오늘의집 주문은 조립·설치를 마친 상품이면 반품이 제한될 수 있습니다.'],
      '11st': ['11번가 셀러오피스 기준으로 반품 접수를 진행합니다.'],
      talktalk: ['톡톡으로 반품 접수 도와드릴게요.']
    },
    damage: {
      smartstore: ['스마트스토어 톡톡으로 사진 보내주시면 더 빠르게 확인됩니다.'],
      coupang: ['쿠팡 WING으로 접수되면 처리 이력이 남고, 로켓 배송 상품은 쿠팡 고객센터에서도 회수 접수가 가능합니다.'],
      zigzag: ['지그재그 파트너센터 검수 기준에 맞춰 교환 처리해 드리겠습니다.'],
      ably: ['에이블리 검수 기준에 맞춰 교환·환불로 처리하겠습니다.'],
      ohou: ['오늘의집 조립 상품이면 부품만 재발송해 드리는 방법도 가능합니다.'],
      '11st': ['11번가 셀러오피스로 접수해서 회수 일정을 잡아드리겠습니다.'],
      talktalk: ['톡톡으로 사진 보내주시면 바로 접수해 드릴게요.']
    },
    review1: {
      smartstore: ['스마트스토어 톡톡으로 사진 보내주시면 확인이 빠릅니다.'],
      coupang: ['쿠팡 WING 문의로 접수해 주시면 처리 이력이 남습니다.'],
      zigzag: ['지그재그 파트너센터 문의로 접수해 주세요.'],
      ably: ['에이블리 셀러 문의로 접수해 주시면 바로 확인하겠습니다.'],
      ohou: ['오늘의집 문의로 사진 보내주시면 조립 상태부터 확인하겠습니다.'],
      '11st': ['11번가 셀러오피스 문의로 접수해 주세요.'],
      talktalk: ['톡톡으로 편하게 말씀 주세요.']
    },
    abuse: {
      smartstore: ['스마트스토어 판매자센터 기준으로 접수·처리하고 있습니다.'],
      coupang: ['쿠팡 WING 기준에 따라 이 건은 접수 이력으로 남습니다.'],
      zigzag: ['지그재그 파트너센터 기준으로 처리하고 있습니다.'],
      ably: ['에이블리 셀러 기준으로 처리하고 있습니다.'],
      ohou: ['오늘의집 기준으로 처리하고 있습니다.'],
      '11st': ['11번가 셀러오피스 기준으로 처리하고 있습니다.'],
      talktalk: ['톡톡 상담으로는 이 건을 더 진행하지 않습니다.']
    }
  };

  /* 받침에 맞는 서술격 조사 — '우리 스토어예요 / 답싹이에요' */
  function copula(name) {
    var s = String(name || '').replace(/\s+$/, '');
    var c = s.charCodeAt(s.length - 1);
    if (c >= 0xAC00 && c <= 0xD7A3) return ((c - 0xAC00) % 28) ? '이에요' : '예요';
    return '이에요';
  }

  /* 초안 문장 — 서버 없이 이 풀만으로 만든다 */
  function makeDraft(kind, store, fee, platform, tone) {
    var S = store || '저희 스토어';
    var tn = TONES.indexOf(tone) >= 0 ? tone : 'formal';
    var feeTxt = won(fee);

    function fill(s) {
      return String(s)
        .replace(/\{S\}/g, S)
        .replace(/\{COP\}/g, copula(S))
        .replace(/\{fee\}/g, feeTxt);
    }
    function take(slot, list) { return list && list.length ? fill(pick(slot, list)) : ''; }
    /* 칭찬 리뷰에는 '문의 건으로…' 같은 인사를 쓰지 않는다 */
    function hiList() {
      if (kind !== 'praise') return HI[tn];
      return HI[tn].filter(function (s) { return !/문의|접수/.test(s); });
    }
    function hi() { return take('dapssak.hi.' + kind + '.' + tn, hiList()); }

    var lines = [hi()];
    var hintList = (tn !== 'plain' && platform && PLAT_HINT[kind] && PLAT_HINT[kind][platform]) ? PLAT_HINT[kind][platform] : null;
    var hint = hintList ? take('dapssak.hint.' + kind + '.' + platform, hintList) : '';

    if (kind === 'praise') {
      var thanks = take('dapssak.feel.praise.' + tn, FEEL.praise[tn]);
      var bye = take('dapssak.close.praise.' + tn, CLOSE_PRAISE[tn]);
      if (tn === 'plain') return hi() + '\n' + thanks;
      return hi() + '\n' + thanks + ' ' + bye;
    }

    var feelKey = kind === 'return' ? 'ret' : kind;
    lines.push(take('dapssak.feel.' + feelKey + '.' + tn, FEEL[feelKey][tn]));

    if (kind === 'ask') {
      lines.push(take('dapssak.core.ask', ASK_CORE));
      if (hint) lines.push(hint);
      lines.push(take('dapssak.close.info.' + tn, CLOSE_INFO[tn]));
      return lines.join('\n');
    }

    if (kind === 'return') {
      lines.push(take('dapssak.core.ret', RET_CORE));
      lines.push(take('dapssak.core.retcond', RET_COND));
      if (hint) lines.push(hint);
      lines.push(take('dapssak.close.fix.' + tn, CLOSE_FIX[tn]));
      return lines.join('\n');
    }

    if (kind === 'damage') {
      lines.push(take('dapssak.core.damage', DMG_CORE));
      lines.push(take('dapssak.core.dmgphoto', DMG_PHOTO));
      if (tn !== 'plain') lines.push(take('dapssak.core.dmgeta', DMG_ETA));
      if (hint) lines.push(hint);
      lines.push(take('dapssak.close.fix.' + tn, CLOSE_FIX[tn]));
      return lines.join('\n');
    }

    if (kind === 'review1') {
      lines.push(take('dapssak.core.rev', REV_CORE));
      lines.push(take('dapssak.core.revpromise', REV_PROMISE));
      if (hint) lines.push(hint);
      lines.push(take('dapssak.close.info.' + tn, CLOSE_INFO[tn]));
      return lines.join('\n');
    }

    /* abuse */
    lines.push(take('dapssak.core.abilne', AB_LINE));
    lines.push(take('dapssak.core.abbasis', AB_BASIS));
    lines.push(take('dapssak.core.aboffer', AB_OFFER));
    if (hint) lines.push(hint);
    lines.push(take('dapssak.close.claim.' + tn, CLOSE_CLAIM[tn]));
    return lines.join('\n');
  }

  function insertDraft(box, text) {
    if (!box) return false;
    try { box.focus(); } catch (e) {}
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

  /* ---------- 문의 옆 인라인 버튼 ---------- */
  var chipStyleAdded = false;

  function ensureChipStyle() {
    if (chipStyleAdded || document.getElementById('dapssakChipStyle')) { chipStyleAdded = true; return; }
    var st = document.createElement('style');
    st.id = 'dapssakChipStyle';
    st.textContent = [
      '.dapssak-chip{display:inline-flex;align-items:center;gap:4px;margin:6px 0 6px 0;padding:4px 10px;',
      'border:1px solid #0f3d2e;border-radius:999px;background:#eaf4ef;color:#0f3d2e;',
      'font:800 11px/1.45 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;',
      'cursor:pointer;vertical-align:middle;box-shadow:none;text-transform:none;letter-spacing:0;min-height:0;min-width:0}',
      '.dapssak-chip:hover{background:#dceee4}',
      '.dapssak-chip.done{background:#0f3d2e;color:#fff;border-color:#0f3d2e}',
      '.dapssak-chip.warn{border-color:#e4b567;background:#fff8ec;color:#a15c07}',
      'td > .dapssak-chip, li > .dapssak-chip, dd > .dapssak-chip{margin:0 0 0 8px;vertical-align:middle}'
    ].join('');
    document.documentElement.appendChild(st);
    chipStyleAdded = true;
  }

  function restoreChip(chip) {
    chip.textContent = '⚡ 답싹';
    chip.classList.remove('done', 'warn');
  }

  function flashChip(chip, text, cls) {
    if (!chip) return;
    chip.textContent = text;
    chip.classList.remove('done', 'warn');
    chip.classList.add(cls || 'done');
    clearTimeout(chip.__dsTimer);
    chip.__dsTimer = setTimeout(function () { restoreChip(chip); }, 2600);
  }

  function placeChip(box) {
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'dapssak-chip';
    chip.textContent = '⚡ 답싹';
    chip.title = '답싹 — 이 문의의 답변 초안을 만들어 답변칸에 넣습니다';
    chip.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onChip(chip, box);
    });
    var info = findInquiry(box);
    var tag = info.el ? info.el.tagName : '';
    if (info.el && info.el.isConnected && info.el.parentElement && /^(TD|TH|LI|DD|BLOCKQUOTE|P)$/.test(tag)) {
      /* 표 셀·목록·문단이면 글 바로 뒤에 붙여 '문의 옆'에 놓는다 */
      info.el.appendChild(chip);
    } else if (info.el && info.el.isConnected && info.el.parentElement) {
      info.el.insertAdjacentElement('afterend', chip);
    } else if (box.parentElement) {
      box.parentElement.insertBefore(chip, box);
    } else {
      box.before(chip);
    }
    box.__dapssakChip = chip;
  }

  function removeChips() {
    Array.prototype.forEach.call(document.querySelectorAll('.dapssak-chip'), function (c) { c.remove(); });
  }

  function scan() {
    if (!settings.on) { removeChips(); return; }
    ensureChipStyle();
    replyBoxes().forEach(function (box) {
      if (!box.__dapssakChip || !box.__dapssakChip.isConnected) placeChip(box);
    });
  }

  /* ---------- 패널 UI ---------- */
  var fab, panel, inquiryEl, draftEl, statusEl;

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
      '  <label class="ds-lbl">답변 말투</label>',
      '  <div class="ds-tones" role="group" aria-label="답변 말투">',
      '    <button type="button" data-tone="formal">정중</button>',
      '    <button type="button" data-tone="friendly">친근</button>',
      '    <button type="button" data-tone="plain">담백·간결</button>',
      '    <button type="button" data-tone="firm">단호</button>',
      '  </div>',
      '  <p id="dapssakStatus" class="ds-status"></p>',
      '  <label class="ds-lbl" for="dapssakInquiry">감지된 문의 (고칠 수 있어요)</label>',
      '  <textarea id="dapssakInquiry" rows="3" placeholder="리뷰·문의 글을 선택하거나 여기에 붙여넣으세요"></textarea>',
      '  <div id="dapssakPreview" class="ds-preview" hidden></div>',
      '  <div class="ds-actions">',
      '    <button id="dapssakMake" type="button" class="ds-primary">초안 만들기</button>',
      '    <button id="dapssakFill" type="button" hidden>답글칸에 넣기</button>',
      '  </div>',
      '  <button id="dapssakAgain" type="button" class="ds-again">🔄 다른 말투로 다시 쓰기</button>',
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
      '#dapssakPanel .ds-tones{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:0 0 8px}',
      '#dapssakPanel .ds-tones button{border:1px solid #e6ecea;background:#fff;border-radius:8px;padding:6px 2px;font-size:10.5px;font-weight:800;color:#3f4c48;cursor:pointer;white-space:nowrap}',
      '#dapssakPanel .ds-tones button.on{border-color:#0f3d2e;background:#eaf4ef;color:#0f3d2e}',
      '#dapssakPanel .ds-again{width:100%;margin-top:5px;border:1px dashed #cfe7dc;background:#f7fbf9;color:#0f3d2e;border-radius:9px;padding:8px 6px;font-size:11px;font-weight:800;cursor:pointer}',
      '#dapssakPanel .ds-again:hover{background:#eaf4ef}',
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
    document.getElementById('dapssakPlat').textContent = platformLabel() || '지원 사이트';

    fab.addEventListener('click', function () {
      state.open = !state.open;
      panel.hidden = !state.open;
      if (state.open) {
        if (!state.box || !state.box.isConnected) state.box = findReplyBox();
        refreshFromPage();
      }
    });
    document.getElementById('dapssakClose').addEventListener('click', function () {
      state.open = false;
      panel.hidden = true;
    });
    panel.addEventListener('click', function (e) {
      var m = e.target.closest('[data-mode]');
      if (m) { setMode(m.getAttribute('data-mode')); return; }
      var tn = e.target.closest('[data-tone]');
      if (tn) { setTone(tn.getAttribute('data-tone')); return; }
      if (e.target.id === 'dapssakMake') { prepare(); return; }
      if (e.target.id === 'dapssakFill') { doFill(); return; }
      if (e.target.id === 'dapssakAgain') { again(); return; }
    });
    inquiryEl.addEventListener('input', function () {
      state.inquiry = inquiryEl.value.trim();
      state.draft = '';
      draftEl.hidden = true;
      var f = document.getElementById('dapssakFill');
      if (f) f.hidden = true;
      renderStatus();
    });
    renderMode();
    renderTone();
    renderStatus();
  }

  function openPanel() {
    if (!panel) buildUi();
    ensureChipStyle();
    state.open = true;
    panel.hidden = false;
  }

  function renderMode() {
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('[data-mode]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === settings.mode);
    });
  }

  function renderTone() {
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('[data-tone]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tone') === settings.tone);
    });
  }

  function saveSettings() {
    try { chrome.storage.local.set({ dapssakSettings: settings }); } catch (e) {}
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
    var TN = (TONE_LABEL[settings.tone] || '정중') + ' 말투';
    statusEl.className = 'ds-status' + (det.danger ? ' warn' : '');
    if (!state.inquiry) {
      statusEl.textContent = M + ' · ' + TN + ' · 문의 옆 ⚡ 답싹 버튼을 누르거나, 문의 글을 선택하면 자동으로 읽습니다.';
      return;
    }
    var label = KIND_LABEL[det.kind] || '문의';
    if (det.danger) {
      statusEl.textContent = M + ' · ' + TN + ' · ' + label + ' 감지 → 위험 건이라 자동으로 넣지 않았습니다. 초안을 확인하고 [' +
        (settings.mode === 'auto' ? '확인했어요 · 넣기' : '답글칸에 넣기') + ']를 직접 눌러주세요.';
    } else {
      statusEl.textContent = M + ' · ' + TN + ' · ' + label + ' 감지 → 초안을 만들어 바로 넣을 수 있어요.';
    }
  }

  function refreshFromPage() {
    var box = state.box && state.box.isConnected ? state.box : findReplyBox();
    state.box = box || null;
    var info = findInquiry(box);
    if (info.text) {
      state.inquiry = info.text;
      state.srcEl = info.el;
      inquiryEl.value = info.text;
    }
    renderStatus();
  }

  function setMode(m) {
    settings.mode = m === 'auto' ? 'auto' : 'confirm';
    saveSettings();
    renderMode();
    renderStatus();
  }

  /* 말투 선택 — 누르면 같은 문의로 그 말투 초안을 바로 다시 만든다 */
  function setTone(tn) {
    settings.tone = TONES.indexOf(tn) >= 0 ? tn : 'formal';
    saveSettings();
    renderTone();
    if (!state.inquiry) { renderStatus(); return; }
    prepare();
    if (!statusEl) return;
    statusEl.className = 'ds-status';
    statusEl.textContent = '✏️ ' + TONE_LABEL[settings.tone] + ' 말투로 썼습니다. [🔄 다른 말투로 다시 쓰기]를 누르면 다음 말투로 넘어가요.';
  }

  /* 다른 말투로 다시 쓰기 — 말투를 한 칸 넘기고 새 초안을 만든다 (문장도 새로 뽑힘) */
  function again() {
    state.inquiry = (inquiryEl.value || '').trim() || state.inquiry;
    if (!state.inquiry) {
      statusEl.className = 'ds-status warn';
      statusEl.textContent = '먼저 문의 글을 넣어주세요. 리뷰·문의 내용을 선택하면 자동으로 읽어옵니다.';
      return;
    }
    var idx = TONES.indexOf(settings.tone);
    settings.tone = TONES[(idx + 1) % TONES.length];
    saveSettings();
    renderTone();
    prepare();
    if (!statusEl) return;
    statusEl.className = 'ds-status';
    statusEl.textContent = '🔄 ' + TONE_LABEL[settings.tone] + ' 말투로 다시 썼습니다. 계속 눌러도 문장이 겹치지 않아요.';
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
    state.draft = makeDraft(det.kind, settings.store, settings.fee, platformKey(), settings.tone);
    draftEl.textContent = state.draft;
    draftEl.hidden = false;
    var f = document.getElementById('dapssakFill');
    f.hidden = false;
    f.textContent = det.danger ? '확인했어요 · 넣기' : '답글칸에 넣기';
    renderStatus();
  }

  function doFill() {
    var box = state.box && state.box.isConnected ? state.box : findReplyBox();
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
      var chip = box.__dapssakChip;
      if (chip) flashChip(chip, '✅ 넣었어요');
      state.draft = '';
      var f = document.getElementById('dapssakFill');
      if (f) f.hidden = true;
    }
  }

  /* 문의 옆 버튼 클릭 — 안전 모드: 초안 미리보기 / 자동 모드: 안전한 건 바로 입력, 위험 건 확인 대기 */
  function onChip(chip, box) {
    state.box = box;
    var info = findInquiry(box);
    state.inquiry = info.text || '';
    state.srcEl = info.el || null;
    var det = detect(state.inquiry);
    state.kind = det.kind;
    state.danger = det.danger;

    if (!settings.on) {
      flashChip(chip, '가동 꺼짐', 'warn');
      return;
    }

    if (settings.mode === 'auto' && !det.danger) {
      var auto = makeDraft(det.kind, settings.store, settings.fee, platformKey(), settings.tone);
      if (insertDraft(box, auto)) {
        flashChip(chip, '✅ 넣었어요');
        state.draft = '';
        if (panel && !panel.hidden) {
          inquiryEl.value = state.inquiry;
          draftEl.textContent = auto;
          draftEl.hidden = false;
          renderStatus();
        }
      } else {
        flashChip(chip, '입력칸 오류', 'warn');
      }
      return;
    }

    state.draft = makeDraft(det.kind, settings.store, settings.fee, platformKey(), settings.tone);
    openPanel();
    inquiryEl.value = state.inquiry;
    draftEl.textContent = state.draft;
    draftEl.hidden = false;
    var f = document.getElementById('dapssakFill');
    f.hidden = false;
    f.textContent = det.danger ? '확인했어요 · 넣기' : '답글칸에 넣기';
    renderStatus();
  }

  /* 모의 페이지의 탭 전환(#해시)에 맞춰 플랫폼 표기·버튼을 다시 맞춘다 */
  function syncMock() {
    if (!isMockPage()) return;
    markMock();
    var p = document.getElementById('dapssakPlat');
    if (p) p.textContent = platformLabel();
    if (state.box && !state.box.isConnected) state.box = null;
    scan();
  }

  /* ---------- 시작 ---------- */
  function start() {
    buildUi();
    markMock();
    scan();
    renderStatus();
    try { window.addEventListener('hashchange', function () { setTimeout(syncMock, 60); }); } catch (e) {}
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes.length || muts[i].removedNodes.length) { scheduleScan(); return; }
        }
      }).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    setInterval(scan, 2500); /* SPA 전환 대비 저빈도 재검사 */
  }

  var scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 350);
  }

  try {
    chrome.storage.local.get({ dapssakSettings: DEFAULTS }, function (res) {
      settings = Object.assign({}, DEFAULTS, res.dapssakSettings || {});
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
      } else {
        start();
      }
    });
  } catch (e) {
    /* 확장 컨텍스트가 아니면(일반 페이지 삽입) 아무것도 하지 않는다 */
  }

  try {
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area !== 'local' || !ch.dapssakSettings) return;
      settings = Object.assign({}, DEFAULTS, ch.dapssakSettings.newValue || {});
      renderMode();
      renderTone();
      renderStatus();
      if (state.open && state.inquiry) prepare();
      scan();
    });
  } catch (e) {}

  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
      if (!msg) return;
      if (msg.type === 'dapssak:ping') { reply({ ok: true, platform: platformName(), mock: isMockPage() }); return; }
      if (msg.type !== 'dapssak:fill') return;
      openPanel();
      if (!state.box || !state.box.isConnected) state.box = findReplyBox();
      refreshFromPage();
      prepare();
      doFill();
      reply({ ok: true });
    });
  } catch (e) {}
})();
