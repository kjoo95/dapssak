#!/usr/bin/env python3
"""Build a compact, privacy-stripped Q&A corpus for in-browser retrieval.

Sources (local, not shipped): the collected seller-answer workbooks and CSVs.
Output: data/seller-qna.json — questions and cleaned replies only.
"""
import csv, json, re, sys
from collections import OrderedDict
from pathlib import Path

try:
    import openpyxl
except ImportError:
    sys.exit('openpyxl required')

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data' / 'seller-qna.json'
UPLOADS = Path('/home/ubuntu/.cursor/projects/workspace/uploads')

CAT_MAP = {
    '패션 의류': 'fashion', '신발/가방': 'fashion', '패션': 'fashion',
    '신선(과일/육류)': 'food', '식품/반찬': 'food', '건강식품': 'food', '식품': 'food',
    '리빙/인테리어': 'living', '주방용품': 'living', '자동차용품': 'living',
    '스포츠/캠핑': 'living', '생활': 'living',
    '뷰티': 'beauty',
    '디지털/가전': 'digital', '가전': 'digital',
    '키즈/유아': 'general', '반려동물': 'general', '문구/취미': 'general', '일반': 'general',
}
PLAT = {
    '스마트스토어': 'smartstore', '네이버': 'smartstore',
    '11번가': 'eleven', '옥션': 'auction', 'G마켓': 'gmarket', '지마켓': 'gmarket',
    '쿠팡': 'coupang', '에이블리': 'ably', '지그재그': 'zigzag', '오늘의집': 'ohou',
}

def norm_space(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()

def load_rows():
    rows = []
    xlsx = UPLOADS / '_______8699.xlsx'
    if xlsx.exists():
        wb = openpyxl.load_workbook(xlsx, read_only=True, data_only=True)
        ws = wb['문의_판매자답변']
        it = ws.iter_rows(values_only=True)
        header = [str(h or '') for h in next(it)]
        for r in it:
            d = dict(zip(header, r))
            rows.append(d)
        ws = wb['리뷰_판매자답글']
        it = ws.iter_rows(values_only=True)
        header = [str(h or '') for h in next(it)]
        for r in it:
            d = dict(zip(header, r))
            d.setdefault('카테고리', '')
            rows.append(d)
    more = UPLOADS / 'qna_more_fafa.csv'
    if more.exists():
        with more.open(encoding='utf-8-sig', newline='') as f:
            for d in csv.DictReader(f):
                rows.append(d)
    pilot = UPLOADS / 'qna_pilot_8850.csv'
    if pilot.exists():
        with pilot.open(encoding='utf-8-sig', newline='') as f:
            for d in csv.DictReader(f):
                rows.append(d)
    ss = UPLOADS / 'smartstore_seller_answers_402d.xlsx'
    if ss.exists():
        wb = openpyxl.load_workbook(ss, read_only=True, data_only=True)
        ws = wb['문의_판매자답변']
        it = ws.iter_rows(values_only=True)
        header = [str(h or '') for h in next(it)]
        for r in it:
            rows.append(dict(zip(header, r)))
        ws = wb['리뷰_판매자답글']
        it = ws.iter_rows(values_only=True)
        header = [str(h or '') for h in next(it)]
        for r in it:
            d = dict(zip(header, r))
            rows.append({
                '플랫폼': d.get('플랫폼'),
                '카테고리': '',
                '스토어명': '',
                '상품명': d.get('상품명'),
                '문의유형': '리뷰',
                '문의원문': d.get('리뷰원문'),
                '답변원문': d.get('답글원문'),
            })
    return rows

def harvest_brands(rows):
    brands = set()
    for r in rows:
        store = norm_space(r.get('스토어명'))
        if store and store not in ('고객님',) and len(store) >= 2:
            brands.add(store)
        a = str(r.get('답변원문') or '')
        for m in re.finditer(r'([가-힣A-Za-z0-9&]{2,18})\s*(입니다|이에요|고객지원|전문점|공식몰|공식)', a):
            b = m.group(1).strip()
            if b and b not in ('고객님', '판매점', '담당자', '본사', '제품', '상품'):
                brands.add(b)
        name = str(r.get('상품명') or '')
        for t in re.findall(r'[A-Za-z][A-Za-z0-9]{2,}', name):
            if t.lower() not in ('led', 'usb', 'ml', 'kg', 'set'):
                brands.add(t)
    # drop tiny/common tokens that would eat real words
    bad = {'오늘', '고객', '문의', '상품', '제품', '배송', '반품', '교환', '감사', '안내', '확인', '주문'}
    return {b for b in brands if b not in bad and len(b) >= 2}

STOP_SENT = re.compile(
    r'https?://|www\.|@|☎|㈜|주식회사|카카오|오픈채팅|성함|연락처|'
    r'고객센터|업무\s*시간|문자수신|주문번호|송장번호|\*\*\*|\[전화번호\]|'
    r'(?<!\d)01[016789][-\s]?\d{3,4}[-\s]?\d{4}|'
    r'전화\s*(해|주|드)|유선으로|메일로'
)

def classify_cat(raw, q, product):
    c = CAT_MAP.get(norm_space(raw))
    if c:
        return c
    t = q + ' ' + product
    if re.search(r'의류|니트|셔츠|바지|원피스|신발|가방|사이즈|실측|세탁', t):
        return 'fashion'
    if re.search(r'식품|냉동|냉장|유통|소비기한|섭취|청|과일', t):
        return 'food'
    if re.search(r'화장품|세럼|선크림|스킨|뷰티', t):
        return 'beauty'
    if re.search(r'가전|이어폰|리모컨|시리얼|노트북|충전기', t):
        return 'digital'
    if re.search(r'수납|가구|매트|주방|리빙|박스', t):
        return 'living'
    return 'general'

def classify_kind(q, typ):
    t = (typ or '') + ' ' + q
    if re.search(r'불량|파손|하자|깨|찢|터져|고장|작동|안\s*들', t):
        return '불량'
    if re.search(r'취소', t) and not re.search(r'반품|환불', t):
        return '취소'
    if re.search(r'교환', t) and not re.search(r'반품|환불', t):
        return '교환'
    if re.search(r'반품|환불|변심', t):
        return '반품'
    if re.search(r'재고|품절|재입고', t):
        return '재고'
    if re.search(r'사이즈|실측|치수|발볼', t):
        return '사이즈'
    if re.search(r'배송|출고|송장|택배|도착', t):
        return '배송'
    return '기타'

def sentences(s):
    s = norm_space(s)
    parts = re.split(r'(?<=[\.!?])\s+|(?<=요)\s+|(?<=다)\s+', s)
    return [p.strip(' ,') for p in parts if len(p.strip()) >= 8]

def clean_answer(text, brands):
    kept = []
    for s in sentences(text):
        if STOP_SENT.search(s):
            continue
        if re.search(r'\d{5,}', s):
            continue
        if re.search(r'(오늘|금일|내일|모레).{0,16}출고', s):
            continue
        if re.search(r'\d{1,2}\s*/\s*\d{1,2}', s) or re.search(r'\d{1,2}\s*월\s*\d{1,2}\s*일', s):
            continue
        hit_brand = False
        for b in brands:
            if len(b) >= 3 and b in s:
                s = s.replace(b, '')
                hit_brand = True
        s = norm_space(s)
        s = re.sub(r'\d{1,3}(?:,\d{3})+\s*원|\d+\s*원', '배송비', s)
        s = re.sub(r'(입니다|이에요)\s*$', '', s).strip()
        if len(s) < 10:
            continue
        if re.search(r'^(안녕하세요|고객님)', s) and len(s) < 18:
            continue
        if re.search(r'입금해|계좌|송금', s):
            continue
        kept.append(s)
        if len(kept) >= 4:
            break
    out = norm_space(' '.join(kept))
    return out[:320]

def clean_q(q, brands):
    q = norm_space(q)
    q = re.sub(r'https?://\S+', '', q)
    q = re.sub(r'01[016789]-?\d{3,4}-?\d{4}', '', q)
    for b in brands:
        if len(b) >= 4 and b in q:
            q = q.replace(b, '')
    return norm_space(q)[:180]

def main():
    raw = load_rows()
    brands = harvest_brands(raw)
    seen = OrderedDict()
    dropped = 0
    for r in raw:
        q0 = r.get('문의원문') or r.get('리뷰원문') or ''
        a0 = r.get('답변원문') or r.get('답글원문') or ''
        q = clean_q(q0, brands)
        a = clean_answer(a0, brands)
        blob = q + ' ' + a
        if re.search(r'@|\[전화번호\]|https?://|(?<!\d)01[016789][-\s]?\d{2,4}|전화\s*주|유선', blob):
            dropped += 1
            continue
        if len(q) < 8 or len(a) < 12:
            dropped += 1
            continue
        key = re.sub(r'[^가-힣a-z0-9]', '', q.lower())
        if not key:
            dropped += 1
            continue
        plat = PLAT.get(norm_space(r.get('플랫폼')), 'smartstore')
        item = {
            'c': classify_cat(r.get('카테고리'), q, str(r.get('상품명') or '')),
            'k': classify_kind(q, str(r.get('문의유형') or '')),
            'p': plat,
            'q': q,
            'a': a,
        }
        prev = seen.get(key)
        if prev is None or len(a) > len(prev['a']):
            seen[key] = item
    docs = list(seen.values())
    # stable, compact
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        'v': 1,
        'n': len(docs),
        'src': len(raw),
        'docs': docs,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('raw', len(raw), 'kept', len(docs), 'dropped_or_dup', len(raw) - len(docs), 'bytes', OUT.stat().st_size)
    from collections import Counter
    print('cat', Counter(d['c'] for d in docs))
    print('kind', Counter(d['k'] for d in docs))

if __name__ == '__main__':
    main()
