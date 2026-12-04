/**
 * 동아리 지원서·활동계획서 규칙 테스트 — 브라우저 없이 실행:
 *   node club-docs.test.js
 */
const C = require('./club-docs.js');
let passed = 0;
let failed = 0;
const assert = (c, m) => {
  c ? passed++ : failed++;
  console.log(c ? '  ✓' : '  ✗', m);
};
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `  (실제: ${JSON.stringify(a)}, 기대: ${JSON.stringify(b)})`}`);

const sample = () => ({
  club: { name: '한국외국어대학교 교직원 농구 동호회', representative: '한석수', repTitle: '회장', purpose: '직원의 체력증진과 친목도모', bank: '우리은행', account: '1002-048-588199', accountHolder: '김재우', contact: '' },
  planRows: [
    { kind: '월간 계획', content: '학생동호회 및 직장인 팀과 정기교류전', headcount: '8', place: '농구코트', note: '' },
    { kind: '학기별 계획', content: '학기별 1회 정기모임(회식)', headcount: '4~8', place: '학교인근', note: '' }
  ],
  members: [
    { name: '강미리', dept: '혁신지원팀', union: true, note: '' },
    { name: '김재우', dept: 'Hufs Dorm(글로벌)', union: true, note: '총무(회비)' }
  ],
  plan: {
    title: '2026년 농구 동호회 활동 계획',
    sections: [
      { title: '농구 시합', items: ['교류전: 월 1회 직장인 농구팀 또는 본교 학생 농구 동호회와 교류전', '직장인 농구 대회 참가: 하반기 참가 목표'] },
      { title: '정기 회식', items: ['2026. 6월: 1학기 마무리 점심식사 예정'] }
    ]
  }
});

console.log('1) 입력 정리 — normalizeApplication');
{
  const n = C.normalizeApplication(sample());
  eq(n.club.name, '한국외국어대학교 교직원 농구 동호회', '정상 입력은 그대로 유지');
  eq(n.members.length, 2, '회원 수 유지');
  const messy = C.normalizeApplication({
    club: { name: '  동호회\n\t이름  ', representative: 'x'.repeat(200), account: ' 1002 048 588199 ', repTitle: '' },
    planRows: [{ kind: '', content: '', headcount: '', place: '', note: '' }, { kind: 'a', content: 'b' }],
    members: [{ name: '' }, { name: '  홍길동 ', union: 'yes' }, null],
    plan: { title: 't', sections: [{ title: '', items: [] }, { title: '섹션', items: ['', '  항목1  ', '항목2'] }] }
  });
  eq(messy.club.name, '동호회 이름', '줄바꿈·연속 공백을 한 칸으로');
  eq(messy.club.representative.length, 40, '글자 수 상한 적용');
  eq(messy.club.account, '1002048588199', '계좌번호의 공백 제거');
  eq(messy.club.repTitle, '회장', '대표 직함 기본값');
  eq(messy.planRows.length, 1, '빈 활동계획 행 제거');
  eq(messy.members.map((m) => m.name), ['홍길동'], '이름 없는 회원 행·null 제거');
  eq(messy.members[0].union, true, '조합원 표시는 참/거짓으로');
  eq(messy.plan.sections, [{ title: '섹션', items: ['항목1', '항목2'] }], '빈 섹션·빈 항목 제거');
  eq(C.normalizeApplication(null).members, [], 'null 입력도 안전');
  const many = C.normalizeApplication({ members: Array.from({ length: 200 }, (_, i) => ({ name: `회원${i}` })), planRows: Array.from({ length: 50 }, () => ({ content: 'x' })) });
  eq([many.members.length, many.planRows.length], [C.LIMITS.members, C.LIMITS.planRows], '행 수 상한 (회원 80, 활동계획 12)');
}

console.log('2) 제출 전 검증 — validateApplication');
{
  eq(C.validateApplication(sample()), [], '정상 입력은 오류 없음');
  const empty = C.validateApplication({});
  assert(empty.length >= 8, `빈 입력은 필수 항목을 모두 안내 (${empty.length}건)`);
  const noAccount = sample(); noAccount.club.account = '';
  assert(C.validateApplication(noAccount).some((m) => m.includes('계좌번호')), '계좌번호 누락 안내');
  const badAccount = sample(); badAccount.club.account = '우리은행 1234';
  assert(C.validateApplication(badAccount).some((m) => m.includes('숫자와 하이픈')), '계좌번호에 글자가 섞이면 안내');
  const noMember = sample(); noMember.members = [];
  assert(C.validateApplication(noMember).some((m) => m.includes('회원명단')), '회원 없음 안내');
  const noPlan = sample(); noPlan.plan.sections = [{ title: '제목만', items: [] }];
  assert(C.validateApplication(noPlan).some((m) => m.includes('활동계획서')), '활동계획서 항목 없음 안내');
  const noRow = sample(); noRow.planRows = [{ kind: '월간', content: '' }];
  assert(C.validateApplication(noRow).some((m) => m.includes('활동내용')), '활동계획 내용 없음 안내');
}

console.log('3) 회원 명단 붙여넣기 — parseMemberPaste');
{
  eq(C.parseMemberPaste('연번\t성명\t소속\t조합원여부\t비고\n1\t강미리\t혁신지원팀\tO\t\n2\t김재우\tHufs Dorm\t○\t총무'),
    [{ name: '강미리', dept: '혁신지원팀', union: true, note: '' }, { name: '김재우', dept: 'Hufs Dorm', union: true, note: '총무' }], '엑셀 표(연번 포함, 제목 줄 포함)');
  eq(C.parseMemberPaste('홍길동\t총무팀\n임꺽정\t인사팀\tO').map((m) => [m.name, m.dept, m.union]), [['홍길동', '총무팀', false], ['임꺽정', '인사팀', true]], '연번 없이 이름부터');
  eq(C.parseMemberPaste('홍길동,총무팀,O').map((m) => [m.name, m.union]), [['홍길동', true]], '쉼표 구분');
  eq(C.parseMemberPaste('\n\n  \n').length, 0, '빈 입력');
  eq(C.parseMemberPaste('1\t\t총무팀').length, 0, '이름이 비어 있는 줄은 건너뜀');
}

console.log('4) 서류 HTML — 공개 입력이므로 스크립트가 실행되면 안 됨');
{
  const evil = sample();
  evil.club.name = '<img src=x onerror=alert(1)>';
  evil.members[0].name = '<script>alert(1)</script>';
  evil.plan.sections[0].items[0] = '"><svg onload=alert(1)>';
  const app = C.renderApplicationHtml(evil, { dateText: '2026. 03. 11.' });
  const plan = C.renderPlanHtml(evil);
  assert(!/<script|<img src=x|<svg/i.test(app + plan), '입력한 태그는 모두 글자로 바뀜');
  assert(app.includes('&lt;script&gt;') && plan.includes('&quot;&gt;&lt;svg'), '이스케이프된 글자로 표시');
  assert(app.includes('동아리활동 지원서') && app.includes('□ 명칭:') && app.includes('2026. 03. 11.'), '지원서 양식 구성(제목·명칭·날짜)');
  assert(app.includes('우리은행 1002-048-588199 김재우'), '계좌번호 한 줄: 은행 번호 예금주');
  assert(app.includes('한국외국어대학교 노동조합의 동아리활동을 지원합니다.'), '지원 문구');
  const ok = C.renderApplicationHtml(sample(), { dateText: '2026. 03. 11.' });
  assert(!ok.includes('연락처'), '연락처가 없으면 줄을 만들지 않음');
  assert(C.renderApplicationHtml({ ...sample(), club: { ...sample().club, contact: '010-0000-0000' } }).includes('□ 연락처: 010-0000-0000'), '연락처가 있으면 표시');
  eq((ok.match(/<tr class="cd-keep">/g) || []).length, 4, '활동계획 2행 + 회원 2행이 쪽 나눔 후보');
  assert(C.renderPlanHtml(sample()).includes('1. 농구 시합') && C.renderPlanHtml(sample()).includes('2) 직장인 농구 대회 참가'), '활동계획서: 번호 매긴 섹션·항목');
}

console.log('5) 사진 주소 검사 — safePhoto');
{
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  eq(C.safePhoto(png), png, 'png 데이터 주소 허용');
  eq(C.safePhoto('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ', 'jpeg 허용');
  eq(C.safePhoto('javascript:alert(1)'), '', 'javascript: 주소 거부');
  eq(C.safePhoto('https://evil.example/x.png'), '', '외부 주소 거부');
  eq(C.safePhoto('data:image/svg+xml;base64,PHN2Zz4='), '', 'svg 거부');
  eq(C.safePhoto('data:text/html;base64,PGgxPg=='), '', 'html 거부');
  eq(C.safePhoto('data:image/png;base64,abc"onerror="x'), '', '따옴표가 섞인 값 거부');
  eq(C.safePhoto('data:image/jpeg;base64,' + 'A'.repeat(C.LIMITS.photoChars)), '', '용량 상한 초과 거부');
  const withPhoto = sample(); withPhoto.plan.photo = png;
  assert(C.renderPlanHtml(withPhoto).includes(`src="${png}"`), '정상 사진은 서류에 포함');
  const badPhoto = sample(); badPhoto.plan.photo = 'javascript:alert(1)';
  assert(!C.renderPlanHtml(badPhoto).includes('javascript:') && !('photo' in C.normalizeApplication(badPhoto).plan), '잘못된 사진은 정리 단계에서 제거');
}

console.log('6) 쪽 나누기 — planPageBreaks');
{
  eq(C.planPageBreaks([100, 200, 300], 900, 1000), [], '한 쪽에 들어가면 나누지 않음');
  eq(C.planPageBreaks([300, 600, 900, 1200, 1500], 1800, 1000), [900], '한 쪽 한도(1000) 안에서 끊을 수 있는 가장 아래 줄(900)에서 자름');
  eq(C.planPageBreaks([400, 900, 1300, 1800, 2400, 2900], 3000, 1000), [900, 1800, 2400], '여러 쪽: 각 쪽 한도 안의 마지막 줄에서 자름');
  eq(C.planPageBreaks([], 2500, 1000), [1000, 2000], '끊을 곳이 없으면 쪽 높이에서 자름');
  eq(C.planPageBreaks([1800], 2200, 1000), [1000, 1800], '한 블록이 쪽보다 크면 한도에서 강제로 자르고 그 뒤에서 이어감');
  eq(C.planPageBreaks([1000], 1000, 1000), [], '딱 한 쪽 높이면 나누지 않음');
  eq(C.planPageBreaks([500, 1000], 1000.4, 1000), [], '반올림 오차(0.5px 이내)는 무시');
  eq(C.planPageBreaks([NaN, 500, 900], 1500, 1000), [900], '숫자가 아닌 값은 무시');
  const cuts = Array.from({ length: 40 }, (_, i) => (i + 1) * 70);
  const breaks = C.planPageBreaks(cuts, 2800, 1027);
  assert(breaks.every((b, i) => b - (i ? breaks[i - 1] : 0) <= 1027 + 0.5) && 2800 - breaks[breaks.length - 1] <= 1027, '어떤 쪽도 한 쪽 높이를 넘지 않음');
}

console.log('7) 날짜·제목');
eq(C.formatDateKo('2026-03-11'), '2026. 03. 11.', '날짜 표기');
eq(C.formatDateKo('bad'), '', '잘못된 날짜는 빈 값');
eq(C.defaultPlanTitle({ name: '농구 동호회' }, 2026), '2026년 농구 동호회 활동 계획', '활동계획서 기본 제목');
eq(C.defaultPlanTitle({}, 2026), '2026년 동아리 활동 계획', '명칭이 없으면 일반 제목');

console.log(`\n결과: ${passed} 통과, ${failed} 실패`);
process.exit(failed ? 1 : 0);
