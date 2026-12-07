/* 실제 판매자 답변 검색(문자 n-gram BM25) + 질문 직접 답.
   비슷한 답이 있으면 그 문장을 쓰고, 없으면 질문 내용만 정중히 답한다.
   다른 가게의 상호·전화·주문번호는 데이터 정리 단계에서 빠져 있다. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DapssakRetrieve = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  var docs = [];
  var df = {};
  var avg = 1;
  var readyFlag = false;
  var CAT_KO = { fashion: '패션', food: '식품', living: '생활', beauty: '뷰티', digital: '가전', general: '일반' };

  function tokens(s) {
    var t = String(s || '').toLowerCase().replace(/[^가-힣a-z0-9]/g, '');
    var out = [];
    var n, i;
    if (t.length < 2) return out;
    for (n = 2; n <= 3; n++) {
      for (i = 0; i + n <= t.length; i++) out.push(t.substr(i, n));
    }
    return out;
  }

  function tfMap(list) {
    var m = {};
    var i;
    for (i = 0; i < list.length; i++) m[list[i]] = (m[list[i]] || 0) + 1;
    return m;
  }

  function load(data) {
    var list = (data && data.docs) || data || [];
    docs = [];
    df = {};
    var total = 0;
    var i, grams, key;
    for (i = 0; i < list.length; i++) {
      var d = list[i];
      if (!d || !d.q || !d.a) continue;
      grams = tokens(d.q + ' ' + d.a);
      var tf = tfMap(grams);
      var uniq = Object.keys(tf);
      for (var j = 0; j < uniq.length; j++) df[uniq[j]] = (df[uniq[j]] || 0) + 1;
      docs.push({ c: d.c, k: d.k, p: d.p, q: d.q, a: d.a, tf: tf, len: grams.length || 1 });
      total += grams.length || 1;
    }
    avg = docs.length ? total / docs.length : 1;
    readyFlag = docs.length > 0;
    return docs.length;
  }

  function search(text, opt) {
    opt = opt || {};
    var qtf = tfMap(tokens(text));
    var keys = Object.keys(qtf);
    var N = docs.length || 1;
    var scored = [];
    var i, s, k, tf, idf, dl;
    for (i = 0; i < docs.length; i++) {
      var d = docs[i];
      s = 0;
      for (var j = 0; j < keys.length; j++) {
        k = keys[j];
        tf = d.tf[k] || 0;
        if (!tf) continue;
        idf = Math.log(1 + (N - (df[k] || 0) + 0.5) / ((df[k] || 0) + 0.5));
        dl = d.len / avg;
        s += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * dl));
      }
      if (opt.cat && d.c === opt.cat) s *= 1.25;
      if (opt.platform && d.p === opt.platform) s *= 1.08;
      if (s > 0) scored.push({ i: i, s: s, d: d });
    }
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, 5);
  }

  function contentWords(s) {
    var m = String(s || '').match(/[가-힣]{2,}|[A-Za-z]{2,}|\d{2,}/g) || [];
    var stop = { 이거: 1, 제품: 1, 상품: 1, 문의: 1, 고객: 1, 어떻게: 1, 어떤: 1, 있나요: 1, 되나요: 1, 해주세요: 1, 주세요: 1, 알려: 1, 알고: 1, 싶어요: 1, 싶습니다: 1, 부탁: 1, 드려요: 1, 그리고: 1, 아니면: 1, 또는: 1, 정도: 1, 정말: 1, 너무: 1 };
    var out = [];
    var i;
    for (i = 0; i < m.length; i++) if (!stop[m[i]] && out.indexOf(m[i]) < 0) out.push(m[i]);
    return out;
  }

  function overlaps(sentence, words) {
    var n = 0;
    var i;
    for (i = 0; i < words.length; i++) if (sentence.indexOf(words[i]) >= 0) n++;
    return n;
  }

  function usefulSentence(doc, words, text) {
    if (!doc) return '';
    var parts = String(doc.a || '').split(/(?<=[\.!?])\s+/);
    var best = '';
    var bestN = 0;
    var i;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (p.length < 12 || p.length > 180) continue;
      if (/전화|주문번호|@|http|성함|계좌|오늘\s*(발송|출고)|발송드리|출고하겠/.test(p)) continue;
      if (/부담하셔야|고객님\s*부담/.test(p) && /파손|불량|하자|터져|찢|깨|샘|오배송/.test(text)) continue;
      var n = overlaps(p, words);
      if (n > bestN) { bestN = n; best = p; }
    }
    /* 단어가 하나만 겹치면 다른 가게의 상품 설명이 붙는 경우가 있다. 두 단어 이상일 때만 넣는다. */
    return bestN >= 2 ? best : '';
  }

  function reply(o) {
    o = o || {};
    var text = String(o.text || '');
    var base = (root.DapssakAnswer && root.DapssakAnswer.reply)
      ? root.DapssakAnswer.reply(o)
      : { answers: ['안녕하세요, 고객님. 문의하신 내용을 확인해서 안내드리겠습니다.'], intents: [] };
    var hits = readyFlag ? search(text, { cat: o.cat, platform: o.platform }) : [];
    var words = contentWords(text);
    var answers = [0, 1, 2].map(function (v) {
      var core = base.answers[v] || base.answers[0];
      var hit = hits[v] || hits[0];
      var extra = usefulSentence(hit && hit.d, words, text);
      if (!extra || core.indexOf(extra.slice(0, 12)) >= 0) return core;
      var len = o.len || 'normal';
      if (len === 'short') return core;
      var paras = core.split(/\n{2,}/);
      paras.splice(Math.min(2, paras.length), 0, extra);
      return paras.join('\n\n');
    });
    /* 길이 차이가 문장 수에 드러나게, 짧게는 두 문장 안에서 끊는다 */
    if ((o.len || 'normal') === 'short') {
      answers = answers.map(function (a) {
        var bits = a.replace(/\n+/g, ' ').split(/(?<=[\.!?])\s+/).filter(Boolean);
        return bits.slice(0, 2).join(' ');
      });
    }
    return {
      answers: answers,
      intents: base.intents || [],
      hits: hits.slice(0, 3).map(function (h) {
        return { q: h.d.q, a: h.d.a, c: h.d.c, k: h.d.k, s: Math.round(h.s * 10) / 10 };
      }),
      source: 'retrieve'
    };
  }

  function boot() {
    if (root.SELLER_QNA) { load(root.SELLER_QNA); return; }
    if (typeof fetch !== 'function') return;
    fetch('data/seller-qna.json').then(function (r) { return r.json(); }).then(load).catch(function () {});
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return { load: load, search: search, reply: reply, ready: function () { return readyFlag; }, boot: boot, catKo: CAT_KO };
});
