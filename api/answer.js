/* Vercel serverless: optional Gemini answers.
   Set GEMINI_API_KEY on the Vercel project. The key never goes to the browser.
   Missing key, errors, and quota failures return { ok: false } so the page
   keeps the in-browser retrieval answer. */
var RATE = {};
var WINDOW_MS = 10 * 60 * 1000;
var MAX_HITS = 20;
var MAX_INQUIRY = 700;

function clientIp(req) {
  var xf = req.headers && (req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For']);
  if (typeof xf === 'string' && xf) return xf.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'local';
}

function limited(ip) {
  var now = Date.now();
  var row = RATE[ip];
  if (!row || now - row.start > WINDOW_MS) {
    RATE[ip] = { start: now, n: 1 };
    return false;
  }
  row.n += 1;
  return row.n > MAX_HITS;
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    if (typeof req.body === 'string' && req.body) {
      try { return resolve(JSON.parse(req.body)); } catch (e) { return reject(e); }
    }
    var buf = '';
    req.on('data', function (c) {
      buf += c;
      if (buf.length > 20000) {
        reject(new Error('too_large'));
        req.destroy();
      }
    });
    req.on('end', function () {
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function promptOf(b) {
  var hits = (b.hits || []).slice(0, 3).map(function (h, i) {
    return (i + 1) + '. 문의: ' + String(h.q || '').slice(0, 180) + '\n   답: ' + String(h.a || '').slice(0, 220);
  }).join('\n');
  return [
    '너는 한국 온라인 쇼핑몰 1인 판매자의 CS 담당이다. 고객 문의에 바로 답하는 문장만 쓴다.',
    '규칙:',
    '- 고객이 물은 내용에만 답한다. 반품 템플릿을 아무 문의에나 붙이지 않는다.',
    '- 한 문의에 질문이 여러 개면 모두 답한다.',
    '- 모르는 날짜·재고·제조일은 확정하지 않고, 확인 후 안내한다고 말한다.',
    '- 다른 가게 이름, 전화번호, 주문번호, 주소, URL을 만들지 않는다.',
    '- 판매자 귀책(파손·오배송·불량·누락)이면 고객에게 배송비를 물리는 문장을 쓰지 않는다. 배송비는 판매자가 부담한다고 쓴다.',
    '- 전자상거래법 제17조·제18조에 어긋나는 “개봉 시 반품 불가”, “위약금”, 리뷰 삭제 조건 보상은 쓰지 않는다.',
    '- 합의금·위자료는 지급한다고 약속하지 않는다.',
    '- 말투: ' + (b.tone === 'comeback' ? '친근한 해요체' : (b.tone === 'firm' ? '단호한 합쇼체' : '정중한 합쇼체')) + '.',
    '- 길이: ' + (b.len === 'short' ? '1~2문장' : (b.len === 'long' ? '공감, 답, 다음 단계, 마무리까지 길게' : '몇 문장')) + '.',
    '- 서로 다른 답 3개를 만든다.',
    '업종: ' + (b.category || '') + ' / 플랫폼: ' + (b.platform || ''),
    '가게 기준: ' + JSON.stringify({
      store: b.shop && b.shop.store,
      returnFee: b.shop && b.shop.returnFee,
      feeSet: b.shop && b.shop.feeSet,
      cs: b.shop && b.shop.cs,
      policy: b.shop && b.shop.policy,
      shipTime: b.shop && b.shop.shipTime,
      replyTime: b.shop && b.shop.replyTime
    }),
    hits ? ('비슷한 실제 판매자 답, 사실만 참고하고 가게 정보는 베끼지 말 것:\n' + hits) : '',
    '고객 문의:\n' + String(b.inquiry || '').slice(0, MAX_INQUIRY),
    'JSON만 반환: {"answers":["답1","답2","답3"]}'
  ].filter(Boolean).join('\n');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, reason: 'method' });
    return;
  }
  var key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(200).json({ ok: false, reason: 'no_key' });
    return;
  }
  var ip = clientIp(req);
  if (limited(ip)) {
    res.status(429).json({ ok: false, reason: 'rate' });
    return;
  }
  var body;
  try { body = await readBody(req); }
  catch (e) {
    res.status(400).json({ ok: false, reason: 'bad_json' });
    return;
  }
  var inquiry = String((body && body.inquiry) || '').trim();
  if (!inquiry) {
    res.status(400).json({ ok: false, reason: 'empty' });
    return;
  }
  if (inquiry.length > MAX_INQUIRY) {
    res.status(413).json({ ok: false, reason: 'too_long' });
    return;
  }
  var model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  var upstream;
  try {
    upstream = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptOf(body) }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' }
      })
    });
  } catch (e) {
    res.status(200).json({ ok: false, reason: 'network' });
    return;
  }
  if (!upstream.ok) {
    res.status(200).json({ ok: false, reason: upstream.status === 429 ? 'quota' : 'upstream' });
    return;
  }
  var data;
  try { data = await upstream.json(); }
  catch (e) {
    res.status(200).json({ ok: false, reason: 'bad_upstream' });
    return;
  }
  var raw = '';
  try { raw = data.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join(''); }
  catch (e) { raw = ''; }
  var parsed;
  try { parsed = JSON.parse(raw); }
  catch (e) {
    var m = raw.match(/\{[\s\S]*\}/);
    try { parsed = m ? JSON.parse(m[0]) : null; } catch (e2) { parsed = null; }
  }
  var answers = parsed && parsed.answers;
  if (!answers || !answers.length) {
    res.status(200).json({ ok: false, reason: 'empty_model' });
    return;
  }
  answers = answers.map(function (a) { return String(a || '').trim(); }).filter(Boolean).slice(0, 3);
  if (answers.length < 2) {
    res.status(200).json({ ok: false, reason: 'empty_model' });
    return;
  }
  res.status(200).json({ ok: true, source: 'gemini', answers: answers });
};
