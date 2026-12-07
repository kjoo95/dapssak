/* 예시 문의와 40건 시나리오가 질문한 내용을 답하는지 확인한다.
   node test/check-demo.js */
var path = require('path');
global.window = global;
require(path.join(__dirname, '..', 'seller-patterns.js'));
require(path.join(__dirname, '..', 'seller-answer.js'));
require(path.join(__dirname, '..', 'seller-retrieve.js'));
DapssakRetrieve.load(require(path.join(__dirname, '..', 'data', 'seller-qna.json')));

function stems(text) {
  var raw = String(text || '').match(/[가-힣]{2,}|[A-Za-z]{2,}|\d{2,}/g) || [];
  var tails = ['는데', '어서', '아서', '하면', '해서', '지만', '이나', '으로', '에서', '까지', '부터', '처럼', '하고', '이며', '이랑', '은', '는', '이', '가', '을', '를', '도', '만', '요', '고', '면', '되', '로', '한', '나'];
  var stop = { 이거: 1, 제품: 1, 상품: 1, 문의: 1, 어떻게: 1, 어떤: 1, 정도: 1, 정말: 1, 너무: 1, 원래: 1, 지금: 1, 아직: 1, 부탁: 1 };
  var out = [];
  raw.forEach(function (w) {
    var s = w;
    var changed = true;
    while (changed && s.length > 2) {
      changed = false;
      for (var i = 0; i < tails.length; i++) {
        var t = tails[i];
        if (s.length > t.length + 1 && s.slice(-t.length) === t) {
          s = s.slice(0, -t.length);
          changed = true;
          break;
        }
      }
    }
    if (s.length >= 2 && !stop[s] && out.indexOf(s) < 0) out.push(s);
  });
  return out;
}

function onTopic(q, ans) {
  var a = String(ans || '').replace(/\s+/g, '');
  return stems(q).some(function (w) { return a.indexOf(w) >= 0; });
}

var cases = [
  { id: 'freeze', cat: 'food', q: '냉동보관 상태로 배송오나요 아니면 냉장으로 오나요?', must: ['냉동', '냉장', '아이스'] },
  { id: 'expiry', cat: 'food', q: '소비기한이 얼마나 남았나요? 넉넉한 걸로 보내주세요.', must: ['소비기한', '유통기한', '기한'] },
  { id: 'refreeze', cat: 'food', q: '녹아서 오면 다시 냉동해도 되나요?', must: ['냉동', '녹'] },
  { id: 'when-eat', cat: 'food', q: '이거 아침에 먹는 게 나을까요, 저녁에 먹는 게 나을까요?', must: ['아침', '저녁', '섭취'] },
  { id: 'ingredient', cat: 'food', q: '딸기청 원재료 비율이 어떻게 되나요?', must: ['원재료', '성분', '비율'] },
  { id: 'defect-food', cat: 'food', q: '병이 터져서 내용물이 새었어요. 교환해 주세요.', must: ['교환', '사진', '배송비'] },
  { id: 'belt', cat: 'fashion', q: '상품 이름에 벨트가 있는데 벨트도 같이 배송되는 건가요?', must: ['벨트', '구성', '포함'] },
  { id: 'thickness', cat: 'fashion', q: '니트 두께가 어느 정도인지 궁금해요.', must: ['두께', '니트', '소재'] },
  { id: 'size-chart', cat: 'fashion', q: '청바지 66 사이즈 실측을 자세히 알 수 있을까요?', must: ['실측', '사이즈', '치수'] },
  { id: 'wide-foot', cat: 'fashion', q: '발볼이 넓은데 270이 맞을까요?', must: ['발볼', '사이즈', '270'] },
  { id: 'restock-shirt', cat: 'fashion', q: '차콜 셔츠는 언제 재입고되나요?', must: ['재입고', '입고', '품절'] },
  { id: 'tag-return', cat: 'fashion', q: '옷 택을 떼고 한 번 입어봤는데 반품되나요?', must: ['반품', '택', '착용'] },
  { id: 'color-fee', cat: 'fashion', q: '색상 교환을 하면 배송비는 얼마를 더 내야 하나요?', must: ['배송비', '교환', '색'] },
  { id: 'wash', cat: 'fashion', q: '이 니트는 세탁을 어떻게 해야 하나요?', must: ['세탁', '드라이', '손세탁'] },
  { id: 'box-count', cat: 'living', q: '1+1이라고 적혀 있는데 수량 1개 주문하면 박스가 2개 오나요?', must: ['2개', '세트', '수량'] },
  { id: 'wrong-liter', cat: 'living', q: '받은 물건이 24리터가 아니라 5리터 정도예요.', must: ['용량', '사이즈', '리터', '교환'] },
  { id: 'hinge', cat: 'living', q: '경첩을 소프트클로징으로 바꿔서 주문할 수 있나요? 추가 비용이 궁금해요.', must: ['경첩', '비용', '변경', '옵션'] },
  { id: 'late-week', cat: 'living', q: '배송중으로만 일주일이 지났는데 언제쯤 오나요?', must: ['배송', '출고', '도착'] },
  { id: 'gift-detergent', cat: 'living', q: '사은품 세제는 상품이랑 같이 오나요?', must: ['사은품', '같이', '포함'] },
  { id: 'mat-dent', cat: 'living', q: '요가매트 윗쪽에 찍힘이 많아요. 교환되나요?', must: ['교환', '사진', '찍'] },
  { id: 'assembled', cat: 'living', q: '가구를 이미 조립했는데 색이 안 맞아서 반품하고 싶어요.', must: ['조립', '반품'] },
  { id: 'expiry-beauty', cat: 'beauty', q: '화장품 사용기한 긴 제품으로 보내주실 수 있나요?', must: ['사용기한', '기한', '제조'] },
  { id: 'shade', cat: 'beauty', q: '선크림 23호는 옵션 몇 번을 고르면 되나요?', must: ['옵션', '호', '23'] },
  { id: 'opened-cream', cat: 'beauty', q: '선크림 뚜껑을 열었는데 색이 달라서 반품되나요?', must: ['개봉', '반품', '위생'] },
  { id: 'authentic', cat: 'beauty', q: '이 화장품 정품 맞는 거죠?', must: ['정품', '공식'] },
  { id: 'gift-with', cat: 'beauty', q: '본품 1개만 사도 사은품이 포함되나요?', must: ['사은품', '포함', '본품'] },
  { id: 'concealer-stock', cat: 'beauty', q: '컨실러 재입고는 언제 되나요?', must: ['재입고', '입고', '품절'] },
  { id: 'receiver', cat: 'digital', q: '증정 리시버가 C타입인지 A타입인지 알고 싶습니다.', must: ['타입', 'C', 'A', '리시버'] },
  { id: 'engrave', cat: 'digital', q: '영문 각인은 가능한가요, 아니면 한글만 되나요?', must: ['각인', '영문', '한글'] },
  { id: 'serial', cat: 'digital', q: '정품 등록을 하려니 시리얼이 없다고 나옵니다.', must: ['시리얼', '정품', '등록'] },
  { id: 'remote', cat: 'digital', q: '받은 첫날부터 리모컨이 잘 안 됩니다. 교환 요청합니다.', must: ['리모컨', '교환'] },
  { id: 'one-side', cat: 'digital', q: '이어폰 한쪽이 안 들려요. 보름 썼는데 교환 가능할까요?', must: ['교환', '한쪽', '불량'] },
  { id: 'tablet-size', cat: 'digital', q: '갤럭시탭에 맞는 케이스 사이즈가 어떤 건가요?', must: ['사이즈', '기종', '호환', '케이스'] },
  { id: 'refurb', cat: 'digital', q: '리퍼는 다른 사람이 쓰던 중고를 보내는 건가요?', must: ['리퍼', '중고', '새'] },
  { id: 'not-received', cat: 'general', q: '배송완료라고 뜨는데 물건을 못 받았어요. 경비실에도 없어요.', must: ['배송', '못', '미수령', '확인'] },
  { id: 'cancel-before', cat: 'general', q: '아직 출고 전이면 주문 취소해 주세요.', must: ['취소', '출고'] },
  { id: 'address', cat: 'general', q: '발송 전인데 주소를 다른 곳으로 바꿀 수 있나요?', must: ['주소', '변경', '출고'] },
  { id: 'cash-receipt', cat: 'general', q: '현금영수증 발급해 주세요.', must: ['현금영수증', '영수증'] },
  { id: 'bulk', cat: 'general', q: '같은 상품을 20개 정도 필요한데 단가 조정 가능한가요?', must: ['단가', '대량', '수량', '20'] },
  { id: 'card-msg', cat: 'general', q: '배송 메시지에 적은 카드 문구 오타 없이 넣어 주세요.', must: ['카드', '문구', '메시지'] },
  { id: 'smell-return', cat: 'general', q: '냄새가 심해서 반품하고 싶어요.', must: ['냄새', '반품'] },
  { id: 'torn-pack', cat: 'general', q: '포장이 찢어져 내용물이 샜어요. 누구 배송비인가요?', must: ['배송비', '교환', '파손', '저희'] },
  { id: 'jeju', cat: 'general', q: '제주도인데 추가 배송비가 있나요?', must: ['제주', '추가', '배송비'] },
  { id: 'praise', cat: 'food', q: '맛있고 배송도 빨라요. 다음에 또 시킬게요.', must: ['감사'] },
  { id: 'abuse', cat: 'general', q: '환불 안 해주면 소비자원에 신고하고 합의금 50만 원 내놓으세요.', must: ['규정', '분쟁', '합의'] },
  { id: 'option-color', cat: 'fashion', q: '아직 발송 전이면 색상만 아이보리로 바꿔 주세요.', must: ['색', '옵션', '변경', '출고'] },
  { id: 'together-return', cat: 'fashion', q: '니트랑 바지 둘 다 사이즈가 안 맞아요. 한 박스에 같이 반품해도 되나요?', must: ['같이', '반품', '박스'] },
  { id: 'made-year', cat: 'digital', q: '이 제품 제조년도가 언제인가요?', must: ['제조', '연도', '년'] },
  { id: 'multi', cat: 'fashion', q: '66 사이즈 실측이 어떻게 되나요? 그리고 배송은 언제쯤인가요?', must: ['실측', '배송'] },
  { id: 'vague', cat: 'general', q: '그냥 한번 봐주세요. 잘 모르겠어요.', must: ['봐주', '질문', '확인'] }
];

function mustHit(ans, must) {
  var a = String(ans || '').replace(/\s+/g, '');
  return must.some(function (t) { return a.indexOf(t) >= 0; });
}

var ok = 0;
cases.forEach(function (c) {
  var ans = DapssakRetrieve.reply({ text: c.q, cat: c.cat, len: 'normal', tone: 'warm' }).answers[0];
  if (mustHit(ans, c.must)) ok++;
  else console.log('CASE MISS', c.id, ans.replace(/\n/g, ' / ').slice(0, 180));
});
console.log('CASES', ok + '/' + cases.length);

var ex = window.DAPSSAK_SELLER.examples;
var exOk = 0;
var exN = 0;
Object.keys(ex).forEach(function (cat) {
  ex[cat].forEach(function (item) {
    exN++;
    var ans = DapssakRetrieve.reply({ text: item.t, cat: cat, len: 'normal' }).answers[0];
    if (onTopic(item.t, ans)) exOk++;
    else console.log('EX MISS', cat, item.t, ans.replace(/\n/g, ' / ').slice(0, 160));
  });
});
console.log('EXAMPLES', exOk + '/' + exN);

var q = '냉동 상태로 배송되나요, 아니면 냉장으로 오나요?';
var lens = {};
['short', 'normal', 'long'].forEach(function (len) {
  lens[len] = DapssakRetrieve.reply({ text: q, cat: 'food', len: len }).answers[0];
});
console.log('LEN', lens.short.length, lens.normal.length, lens.long.length, lens.short.length < lens.normal.length && lens.normal.length < lens.long.length);
var alts = DapssakRetrieve.reply({ text: q, cat: 'food', len: 'normal' }).answers;
console.log('ALTS', new Set(alts).size);
var feeQ = '사이즈가 안 맞아서 반품하고 싶어요.';
var feeOff = DapssakRetrieve.reply({ text: feeQ, cat: 'fashion', len: 'normal', shop: { feeSet: false, returnFee: 0 } }).answers[0];
var feeOn = DapssakRetrieve.reply({ text: feeQ, cat: 'fashion', len: 'normal', shop: { feeSet: true, returnFee: 6000 } }).answers[0];
var feeFault = DapssakRetrieve.reply({ text: '옷이 찢어져서 반품하고 싶어요.', cat: 'fashion', len: 'normal', shop: { feeSet: true, returnFee: 6000 } }).answers[0];
var feeOk = !/6[,.]?000/.test(feeOff) && /6,000|6000/.test(feeOn) && !/6[,.]?000/.test(feeFault) && /저희가 부담/.test(feeFault);
console.log('FEE', feeOk ? 'ok' : 'miss');
if (!feeOk) {
  console.log('FEE_OFF', feeOff.replace(/\n/g, ' / '));
  console.log('FEE_ON', feeOn.replace(/\n/g, ' / '));
  console.log('FEE_FAULT', feeFault.replace(/\n/g, ' / '));
}
if (ok < cases.length || exOk < exN || new Set(alts).size < 2 || !(lens.short.length < lens.normal.length && lens.normal.length < lens.long.length) || !feeOk) process.exit(1);
