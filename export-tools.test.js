/**
 * 내보내기(백업) 규칙 테스트 — 브라우저 없이 실행:
 *   node export-tools.test.js
 */
const X = require('./export-tools.js');
let passed = 0;
let failed = 0;
const assert = (c, m) => {
  c ? passed++ : failed++;
  console.log(c ? '  ✓' : '  ✗', m);
};
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  (실제: ${JSON.stringify(a)}, 기대: ${JSON.stringify(b)})`}`);

// ── 시험 자료 ──
const key = (t, g, h, m) => 'mok:' + JSON.stringify([t, g, h, m]);
const categories = {
  income: [{ name: '사업수입_관', accounts: [{ name: '기타수입_항', items: ['잡수입'] }] }],
  expense: [
    { name: '사업비_관', accounts: [{ name: '회의비_항', items: ['회의비', '간식비'] }] },
    { name: '운영비_관', accounts: [{ name: '일반_항', items: ['소모품비'] }] }
  ]
};
const budget = {
  [key('expense', '사업비_관', '회의비_항', '회의비')]: 1000000,
  [key('expense', '운영비_관', '일반_항', '소모품비')]: 300000,
  [key('income', '사업수입_관', '기타수입_항', '잡수입')]: 500000,
  [key('expense', '사업비_관', '회의비_항', '옛목')]: 200000        // 분류표에서 사라진 목의 예산
};
const ctx = {
  year: 2026, categories, budget, mokKey: key, closedThrough: 9,
  resolve: (e) => ({ gwan: e.gwan || '', hang: e.hang || '', category: e.category || '' }),
  name: { gwan: (n) => String(n).replace(/_관$/, ''), hang: (n) => String(n).replace(/_항$/, '') },
  now: new Date('2026-11-20T06:30:00.000Z')
};
const E = (o) => ({ gubun: '지출', gwan: '사업비_관', hang: '회의비_항', category: '회의비', ...o });
const entries = [
  E({ id: 'e1', date: '2026-09-07', desc: '9월 회의', payee: '식당', spender: '임창석', amount: 400000, status: 'approved', acctMonth: 9, acctYear: 2026, managementNo: '20260915001', approvedAt: '2026-09-15T05:00:00.000Z', submissionSequence: 3, submittedAt: '2026-09-10T05:00:00.000Z', hasReceipt: true }),
  E({ id: 'e2', date: '2026-09-20', desc: '10월 승인 회의', payee: '카페', spender: '임창석', amount: 300000, status: 'approved', acctMonth: 10, acctYear: 2026, managementNo: '20261014001', approvedAt: '2026-10-13T22:00:00.000Z', submissionSequence: 5, submittedAt: '2026-10-10T05:00:00.000Z' }),
  E({ id: 'e3', date: '2026-10-02', gubun: '수입', gwan: '사업수입_관', hang: '기타수입_항', category: '잡수입', desc: '이자', payee: '', spender: '김회계', amount: 120000, status: 'approved', acctMonth: 10, acctYear: 2026, managementNo: '20261014002', approvedAt: '2026-10-14T05:00:00.000Z' }),
  E({ id: 'e4', date: '2026-11-01', category: '삭제된목', desc: '분류표에 없는 목', payee: '업체', spender: '임창석', amount: 50000, status: 'approved', acctMonth: 11, acctYear: 2026, managementNo: '20261104001', approvedAt: '2026-11-04T05:00:00.000Z' }),
  E({ id: 'e5', date: '2026-11-03', category: '간식비', desc: '결의만 된 건', payee: '마트', spender: '임창석', amount: 70000, status: 'submitted', submissionSequence: 7, managementNo: '7', submittedAt: '2026-11-03T05:00:00.000Z' }),
  E({ id: 'e6', date: '2026-11-05', category: '간식비', desc: '입력만 된 건', payee: '마트', spender: '임창석', amount: 11000, status: 'input-complete' }),
  E({ id: 'e7', date: '2026-08-30', category: '간식비', desc: '예산 없는 목에 승인', payee: '마트', spender: '김회계', amount: 5000, status: 'approved', acctMonth: 10, acctYear: 2026, managementNo: '20261020001', approvedAt: '2026-10-20T05:00:00.000Z' }),
  E({ id: 'e8', date: '2026-10-25', desc: '반려된 건', payee: '식당', spender: '김회계', amount: 99000, status: 'rejected' })
];
const byId = (rows, id, col) => rows.find((r) => r[col] === id);

console.log('1) 결산 내역 표');
{
  const [ds] = X.buildDatasets(entries, ctx, ['ledger']);
  eq(ds.header.length, ds.rows[0].length, '열 수가 제목과 같음');
  eq(ds.rows.length, 8, '모든 상태의 내역 8건을 포함');
  eq(ds.rows.map((r) => r[0]), ['2026-08-30', '2026-09-07', '2026-09-20', '2026-10-02', '2026-10-25', '2026-11-01', '2026-11-03', '2026-11-05'], '결제일 오름차순');
  const r1 = byId(ds.rows, 'e1', 17);
  eq(r1, ['2026-09-07', 9, '지출', '사업비', '회의비', '회의비', '9월 회의', '식당', '임창석', 400000, '승인', '3', '2026-09-10', '20260915001', '2026-09-15', 9, '있음', 'e1'], '승인 내역: 관·항은 접미사 없이, 결의·승인 정보와 영수증 표시');
  const r2 = byId(ds.rows, 'e2', 17);
  eq([r2[1], r2[13], r2[14], r2[15]], [9, '20261014001', '2026-10-14', 10], '결제월(9)과 승인월(10)이 다르게 표시 — 승인일은 한국 시간 기준');
  const r5 = byId(ds.rows, 'e5', 17);
  eq([r5[10], r5[11], r5[12], r5[13], r5[14], r5[15]], ['결의완료', '7', '2026-11-03', '', '', ''], '결의 건: 결의번호·결의일은 있고 승인 정보는 비어 있음');
  const r6 = byId(ds.rows, 'e6', 17);
  eq([r6[10], r6[11], r6[12]], ['입력완료', '', ''], '입력완료 건: 결의 정보 없음');
  eq(byId(ds.rows, 'e8', 17)[10], '반려됨', '반려됨 상태 이름');
  assert(ds.rows.every((r) => typeof r[9] === 'number'), '금액은 항상 숫자');
}

console.log('2) 월별 승인 내역 표');
{
  const [ds] = X.buildDatasets(entries, ctx, ['approved']);
  eq(ds.rows.length, 5, '승인된 5건만 (결의·입력·반려 제외)');
  eq(ds.rows.map((r) => r[2]), ['20260915001', '20261014001', '20261014002', '20261020001', '20261104001'], '승인일 → 승인번호 오름차순');
  const income = ds.rows.find((r) => r[2] === '20261014002');
  eq([income[11], income[12]], [120000, ''], '수입은 수입 칸에만');
  const expense = ds.rows.find((r) => r[2] === '20260915001');
  eq([expense[11], expense[12], expense[0], expense[3]], ['', 400000, 9, '2026-09-07'], '지출은 지출 칸에만, 승인월과 결제일이 따로 표시');
  eq(ds.header.length, ds.rows[0].length, '열 수가 제목과 같음');
}

console.log('3) 월별 수입·지출 합계 표');
{
  const [ds] = X.buildDatasets(entries, ctx, ['monthly']);
  eq(ds.rows.length, 13, '12개월 + 합계');
  eq(ds.rows[8], [9, 0, 400000, -400000, 0, 400000, -400000, 1], '9월: 지출 40만, 누적 포함');
  eq(ds.rows[9], [10, 120000, 305000, -185000, 120000, 705000, -585000, 3], '10월: 수입 12만, 지출 30만+5천(예산 없는 목 포함), 누적');
  eq(ds.rows[10], [11, 0, 50000, -50000, 120000, 755000, -635000, 1], '11월: 분류표에 없는 목의 집행도 합계에는 포함');
  eq(ds.rows[0], [1, 0, 0, 0, 0, 0, 0, 0], '내역 없는 달은 0');
  eq(ds.rows[12], ['합계', 120000, 755000, -635000, '', '', '', 5], '합계 줄');
}

console.log('4) 월별 누적 예산 대비 집행 — 화면 보고서와 같은 규칙');
{
  const [ds] = X.buildDatasets(entries, ctx, ['cumulative']);
  const month = (n) => ds.rows.filter((r) => r[0] === n);
  const pick = (n, mok) => month(n).find((r) => r[5] === mok && r[1] === '목별');
  eq(ds.header.length, ds.rows[0].length, '열 수가 제목과 같음');
  eq(month(9).filter((r) => r[1] === '목별').length, 4, '분류표의 목 4개가 매달 한 줄씩');
  eq(pick(9, '회의비').slice(0, 10), [9, '목별', '지출', '사업비', '회의비', '회의비', 1000000, 400000, 40, 600000], '9월 누적: 회의비 40만 → 집행률 40.0, 잔액 60만');
  eq(pick(10, '회의비').slice(6, 10), [1000000, 700000, 70, 300000], '10월 누적: 9월 + 10월 승인분(결제월이 9월인 건 포함)');
  eq(pick(8, '회의비').slice(6, 10), [1000000, 0, 0, 1000000], '8월 누적: 승인 전이므로 0 (결제일이 8월이어도 승인월 기준)');
  eq(pick(10, '간식비').slice(6, 10), [0, 5000, '예산 없음', -5000], '예산 0원에 집행이 있으면 "예산 없음"');
  eq(pick(10, '소모품비').slice(6, 10), [300000, 0, 0, 300000], '집행이 없으면 0%');
  eq(pick(9, '간식비').slice(6, 10), [0, 0, '', 0], '예산도 집행도 없으면 집행률 비움');
  eq(pick(10, '잡수입').slice(6, 10), [500000, 120000, 24, 380000], '수입 목도 같은 방식');
  assert(!month(10).some((r) => r[1] === '미분류 합산'), '10월까지는 미분류 집행이 없음');
  const orphan = month(11).find((r) => r[1] === '미분류 합산');
  eq(orphan && [orphan[2], orphan[3], orphan[5], orphan[6], orphan[7]], ['지출', '미분류/삭제된 항목', '1개 분류', 0, 50000], '11월: 분류표에 없는 목은 "미분류/삭제된 항목"으로 묶음');
  assert(orphan && orphan[10].includes('사업비_관 > 회의비_항 > 삭제된목'), '비고에 원래 분류 경로');
  const sumOf = (n, kind) => month(n).find((r) => r[1] === kind);
  eq(sumOf(10, '지출 합계').slice(6, 10), [1300000, 705000, 54.2, 595000], '10월 지출 합계: 예산 130만(회의비+소모품비), 집행 70.5만');
  eq(sumOf(10, '수입 합계').slice(6, 10), [500000, 120000, 24, 380000], '10월 수입 합계');
  eq(sumOf(11, '지출 합계')[7], 755000, '11월 지출 합계에는 미분류 집행도 포함');
  eq(new Set(ds.rows.map((r) => r[0])).size, 12, '12개월 모두 포함');
  // 월별 합계 표(3번)의 누적 지출과 일치
  const [mon] = X.buildDatasets(entries, ctx, ['monthly']);
  eq([9, 10, 11].map((n) => sumOf(n, '지출 합계')[7]), [mon.rows[8][5], mon.rows[9][5], mon.rows[10][5]], '월별 누적 표의 지출 합계 = 월별 합계 표의 누적 지출');
}

console.log('5) 예산 표');
{
  const [ds] = X.buildDatasets(entries, ctx, ['budget']);
  eq(ds.rows.slice(0, 4).map((r) => r.slice(0, 5)), [['수입', '사업수입', '기타수입', '잡수입', 500000], ['지출', '사업비', '회의비', '회의비', 1000000], ['지출', '사업비', '회의비', '간식비', 0], ['지출', '운영비', '일반', '소모품비', 300000]], '분류표 순서(수입 → 지출), 예산 0원도 포함');
  const orphan = ds.rows.find((r) => r[3] === '옛목');
  eq(orphan && [orphan[4], orphan[5]], [200000, '분류표에 없는 목의 예산'], '분류표에 없는 목의 예산도 빠뜨리지 않음');
}

console.log('6) 선택·순서·정보 표');
{
  eq(X.buildDatasets(entries, ctx, ['budget', 'ledger']).map((d) => d.id), ['ledger', 'budget'], '선택한 자료만, 순서는 고정');
  eq(X.buildDatasets(entries, ctx).map((d) => d.id), ['ledger', 'approved', 'monthly', 'cumulative', 'budget'], '선택이 없으면 전체');
  eq(X.buildDatasets([], ctx).map((d) => d.rows.length > 0), [false, false, true, true, true], '내역이 없어도 오류 없이(월별 표는 0으로 채움)');
  const all = X.buildDatasets(entries, ctx);
  const info = X.buildInfoDataset(ctx, all, entries.length);
  eq(info.rows[0], ['내보낸 시각(한국 시간)', '2026-11-20 15:30'], '내보낸 시각은 한국 시간');
  eq([info.rows[1][1], info.rows[2][1], info.rows[3][1]], [2026, 8, '1월~9월 마감'], '회계연도·내역 수·마감월');
  assert(info.rows[6][1].includes('결산 내역(8행)'), '포함된 자료와 행 수');
}

console.log('7) CSV');
{
  eq(X.csvCell(1234), '1234', '숫자는 그대로(쉼표 없음)');
  eq(X.csvCell(-5000), '-5000', '음수 숫자는 수식 방어 대상이 아님');
  eq(X.csvCell(null), '', 'null은 빈 칸');
  eq(X.csvCell('가,나'), '"가,나"', '쉼표는 따옴표로 감쌈');
  eq(X.csvCell('말 "인용"'), '"말 ""인용"""', '큰따옴표는 두 번');
  eq(X.csvCell('줄\n바꿈'), '"줄\n바꿈"', '줄바꿈 포함 칸');
  ['=SUM(A1)', '+1', '-1+2', '@cmd', '\t탭'].forEach((s) => assert(X.csvCell(s).replace(/^"/, '').startsWith("'"), `수식으로 열리지 않게 앞에 ' 를 붙임: ${JSON.stringify(s)}`));
  eq(X.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`, '수식 방어와 따옴표 이스케이프를 함께');
  const csv = X.toCsv(['이름', '금액'], [['가', 1000], ['나,다', -5]]);
  assert(csv.startsWith('\uFEFF'), 'UTF-8 BOM (엑셀에서 한글 깨짐 방지)');
  eq(csv, '\uFEFF이름,금액\r\n가,1000\r\n"나,다",-5\r\n', '줄바꿈은 CRLF');
}

console.log('8) ZIP');
{
  // 테스트용 ZIP 읽기: 끝 레코드 → 중앙 디렉터리 → 각 파일(이름·내용·CRC 확인)
  const readZip = (bytes) => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let e = bytes.length - 22;
    assert(dv.getUint32(e, true) === 0x06054b50, '  끝 레코드 서명');
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const out = [];
    for (let i = 0; i < count; i++) {
      const nameLen = dv.getUint16(p + 28, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const crc = dv.getUint32(p + 16, true);
      const size = dv.getUint32(p + 24, true);
      const lNameLen = dv.getUint16(localOff + 26, true);
      const start = localOff + 30 + lNameLen;
      const data = bytes.subarray(start, start + size);
      out.push({ name, data, crcOk: X.crc32(data) === crc, flags: dv.getUint16(p + 8, true) });
      p += 46 + nameLen;
    }
    return out;
  };
  eq(X.crc32(new TextEncoder().encode('123456789')), 0xCBF43926, 'CRC-32 표준 시험값');
  const files = [{ name: '1_결산내역.csv', data: X.toCsv(['가'], [['나']]) }, { name: '2_예산.csv', data: new Uint8Array([1, 2, 3, 0, 255]) }, { name: '빈파일.csv', data: '' }];
  const zip = X.buildZip(files, new Date('2026-11-20T10:00:00'));
  const back = readZip(zip);
  eq(back.map((f) => f.name), ['1_결산내역.csv', '2_예산.csv', '빈파일.csv'], '한글 파일 이름 보존');
  assert(back.every((f) => f.crcOk), '모든 파일의 CRC 일치');
  assert(back.every((f) => (f.flags & 0x0800) !== 0), 'UTF-8 이름 표시(플래그) 설정');
  eq(new TextDecoder('utf-8', { ignoreBOM: true }).decode(back[0].data), '\uFEFF가\r\n나\r\n', '내용 보존 (BOM 포함)');
  eq(Array.from(back[1].data), [1, 2, 3, 0, 255], '바이트 내용 보존');
  eq(back[2].data.length, 0, '빈 파일');
  eq(readZip(X.buildZip([])).length, 0, '파일 없는 ZIP도 유효');
  // 외부 도구로도 열리는지 (python3 이 있을 때만)
  try {
    const { execFileSync } = require('child_process');
    const fs = require('fs'); const os = require('os'); const path = require('path');
    const f = path.join(os.tmpdir(), `zip-test-${process.pid}.zip`);
    fs.writeFileSync(f, zip);
    const out = execFileSync('python3', ['-c', `import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]); print(z.testzip() or 'OK'); print('|'.join(z.namelist()))`, f]).toString().trim().split('\n');
    fs.unlinkSync(f);
    eq(out, ['OK', '1_결산내역.csv|2_예산.csv|빈파일.csv'], '파이썬 zipfile 로도 열림(무결성 검사 통과)');
  } catch (e) { console.log('  - 외부 ZIP 도구 확인은 건너뜀 (python3 없음)'); }
}

console.log('9) 시트 이름·파일 이름');
{
  const used = new Set();
  eq(X.sheetName('월별 누적 예산대비집행', used), '월별 누적 예산대비집행', '일반 이름');
  eq(X.sheetName('결산/내역:[1]?*', new Set()), '결산 내역 1', '금지 문자(/ : [ ] ? *)는 공백으로');
  eq(X.sheetName('가'.repeat(40), new Set()).length, 31, '31자 제한');
  const u = new Set(); X.sheetName('예산', u);
  eq(X.sheetName('예산', u), '예산 2', '중복 이름은 번호를 붙임');
  eq(X.sheetName('', new Set()), '시트', '빈 이름');
  eq(X.fileStamp(new Date('2026-11-20T06:30:00.000Z')), '20261120-1530', '파일 이름 시각은 한국 시간');
}

console.log('10) 엑셀 통합 문서 (SheetJS 가 설치된 경우에만)');
{
  let XLSX = null;
  try { XLSX = require('xlsx'); } catch (e) { /* 선택 사항 */ }
  if (!XLSX) console.log('  - 건너뜀: npm i xlsx 후 다시 실행하면 확인합니다 (앱은 브라우저의 SheetJS 를 사용)');
  else {
    const datasets = [X.buildInfoDataset(ctx, X.buildDatasets(entries, ctx), entries.length), ...X.buildDatasets(entries, ctx)];
    const wb = X.buildWorkbook(XLSX, datasets);
    eq(wb.SheetNames, ['내보내기 정보', '결산 내역', '월별 승인 내역', '월별 수입지출 합계', '월별 누적 예산대비집행', '예산'], '시트 이름·순서');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
    const back = XLSX.read(buf, { type: 'buffer', cellNF: true });   // cellNF: 숫자 서식(#,##0)까지 읽기
    const rows = XLSX.utils.sheet_to_json(back.Sheets['결산 내역'], { header: 1 });
    eq(rows[0][0], '결제일', '제목 줄');
    eq(rows.length, 9, '제목 + 8건');
    const amountCell = back.Sheets['결산 내역'][XLSX.utils.encode_cell({ r: 1, c: 9 })];
    assert(amountCell.t === 'n' && amountCell.v === 5000, '금액은 숫자 칸(합계·정렬 가능)');
    assert(String(back.Sheets['결산 내역'][XLSX.utils.encode_cell({ r: 1, c: 9 })].z).includes('#,##0'), '금액 칸에 천 단위 쉼표 서식');
    const formula = X.buildWorkbook(XLSX, [{ ...datasets[1], rows: [['=1+1', 1, '', '', '', '', '', '', '', 1, '', '', '', '', '', '', '', 'x']] }]);
    const fc = formula.Sheets[formula.SheetNames[0]][XLSX.utils.encode_cell({ r: 1, c: 0 })];
    assert(fc.t === 's' && !fc.f, '=로 시작하는 글자도 수식이 아닌 문자 칸으로 저장');
  }
}

console.log(`\n결과: ${passed} 통과, ${failed} 실패`);
process.exit(failed ? 1 : 0);
