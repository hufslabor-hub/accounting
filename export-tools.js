/**
 * 쇼미더머니 — 결산 자료 내보내기(백업) 규칙 (DOM/Firebase 비의존, Node에서 테스트 가능)
 *
 *  1) 자료 표 만들기   buildDatasets  → 결산 내역 / 월별 승인 내역 / 월별 수입·지출 합계 / 월별 누적 예산 대비 집행 / 예산
 *  2) CSV             toCsv          (엑셀에서 한글이 깨지지 않게 BOM, = + - @ 로 시작하는 글자는 수식으로 열리지 않게 처리)
 *  3) ZIP             buildZip       (CSV 여러 개를 한 파일로 — 압축 없이 묶기, 외부 라이브러리 불필요)
 *  4) 엑셀(.xlsx)     buildWorkbook  (SheetJS 를 넘겨받아 시트 여러 개의 통합 문서를 만든다)
 *
 * 월·승인일 기준은 entry-tools.js 와 같다: 보고서 = 승인월(한국 시간) 기준, 월별 누적 = 1월~N월 누적.
 * Node 테스트: node export-tools.test.js
 */
(function (root, factory) {
  const ET = (typeof require === 'function' && typeof module === 'object') ? require('./entry-tools.js') : root.ShowMeEntryTools;
  const api = factory(ET);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShowMeExport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ET) {
  'use strict';

  const APPROVED = Object.freeze(['approved', 'paid', 'confirmed']);
  const isApproved = (e) => APPROVED.includes(e && e.status);
  const STATUS_TEXT = Object.freeze({ 'input-complete': '입력완료', submitted: '결의완료', approved: '승인', paid: '승인', confirmed: '승인', rejected: '반려됨' });

  /** 자료 종류 (화면의 체크박스와 같은 순서·이름) */
  const DATASETS = Object.freeze([
    { id: 'ledger', label: '결산 내역 (전체 장부: 입력·결의·승인·반려 모두)', sheet: '결산 내역', file: '결산내역' },
    { id: 'approved', label: '월별 승인 내역 (보고서 세부 거래, 승인월 기준)', sheet: '월별 승인 내역', file: '월별승인내역' },
    { id: 'monthly', label: '월별 수입·지출 합계 (월별·누적)', sheet: '월별 수입지출 합계', file: '월별수입지출합계' },
    { id: 'cumulative', label: '월별 누적 예산 대비 집행 (1~12월 누적, 목별)', sheet: '월별 누적 예산대비집행', file: '월별누적_예산대비집행' },
    { id: 'budget', label: '예산 (목별 예산표)', sheet: '예산', file: '예산' }
  ]);

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const monthOrBlank = (m) => (m >= 1 && m <= 12 ? m : '');

  function pctNumber(budgetAmount, spent) {
    if (budgetAmount > 0) return Math.round((spent / budgetAmount) * 1000) / 10;   // 85.3 (소수 한 자리)
    return spent > 0 ? '예산 없음' : '';
  }

  /** ctx: {year, categories:{income,expense}, budget, resolve(entry), mokKey(type,gwan,hang,mok), name:{gwan(n),hang(n)}, closedThrough, now} */
  function buildDatasets(entries, ctx, selected) {
    const want = new Set(selected && selected.length ? selected : DATASETS.map((d) => d.id));
    const list = Array.isArray(entries) ? entries : [];
    const showG = (n) => (ctx.name && ctx.name.gwan ? ctx.name.gwan(n) : n);
    const showH = (n) => (ctx.name && ctx.name.hang ? ctx.name.hang(n) : n);
    const resolve = ctx.resolve || ((e) => ({ gwan: e.gwan || '', hang: e.hang || '', category: e.category || '' }));
    const approved = list.filter(isApproved);
    const out = [];
    const meta = (id) => DATASETS.find((d) => d.id === id);

    // 1) 결산 내역
    if (want.has('ledger')) {
      const rows = list.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.id || '').localeCompare(String(b.id || ''))).map((e) => {
        const c = resolve(e);
        const ok = isApproved(e);
        return [
          e.date || '', ET.entryTxnMonth(e) || '', e.gubun || '', showG(c.gwan), showH(c.hang), c.category || '',
          e.desc || '', e.payee || '', e.spender || '', num(e.amount), STATUS_TEXT[e.status] || String(e.status || ''),
          ET.entryResolutionNo(e), ET.entrySubmittedDateKey(e),
          ok ? String(e.managementNo || '') : '', ok ? ET.entryApprovalDateKey(e) : '', ok ? monthOrBlank(ET.entryApprovalMonth(e)) : '',
          e.hasReceipt ? '있음' : '', String(e.id || '')
        ];
      });
      out.push({ ...meta('ledger'), header: ['결제일', '결제월', '구분', '관', '항', '목', '내용', '지급처', '담당자', '금액(원)', '상태', '결의번호', '결의일', '승인번호', '승인일', '승인월', '영수증', '내역ID'], rows, numFmt: { 9: '#,##0' }, widths: [12, 8, 7, 16, 16, 16, 34, 22, 10, 13, 10, 9, 12, 14, 12, 8, 8, 24] });
    }

    // 2) 월별 승인 내역 (보고서 세부 거래: 승인일 오름차순)
    if (want.has('approved')) {
      const rows = approved.slice().sort(ET.compareByApprovalDateAsc).map((e) => {
        const c = resolve(e);
        const amount = num(e.amount);
        return [
          monthOrBlank(ET.entryApprovalMonth(e)), ET.entryApprovalDateKey(e), String(e.managementNo || ''), e.date || '',
          e.gubun || '', showG(c.gwan), showH(c.hang), c.category || '', e.desc || '', e.payee || '', e.spender || '',
          e.gubun === '수입' ? amount : '', e.gubun === '지출' ? amount : ''
        ];
      });
      out.push({ ...meta('approved'), header: ['승인월', '승인일', '승인번호', '결제일', '구분', '관', '항', '목', '내용', '지급처', '담당자', '수입(원)', '지출(원)'], rows, numFmt: { 11: '#,##0', 12: '#,##0' }, widths: [8, 12, 14, 12, 7, 16, 16, 16, 34, 22, 10, 13, 13] });
    }

    // 3) 월별 수입·지출 합계 (승인월 기준, 누적 포함)
    if (want.has('monthly')) {
      const income = Array(13).fill(0), expense = Array(13).fill(0), count = Array(13).fill(0);
      approved.forEach((e) => {
        const m = ET.entryApprovalMonth(e);
        if (!(m >= 1 && m <= 12)) return;
        if (e.gubun === '수입') income[m] += num(e.amount); else if (e.gubun === '지출') expense[m] += num(e.amount); else return;
        count[m] += 1;
      });
      const rows = [];
      let ci = 0, ce = 0;
      for (let m = 1; m <= 12; m++) {
        ci += income[m]; ce += expense[m];
        rows.push([m, income[m], expense[m], income[m] - expense[m], ci, ce, ci - ce, count[m]]);
      }
      const ti = income.reduce((s, v) => s + v, 0), te = expense.reduce((s, v) => s + v, 0);
      rows.push(['합계', ti, te, ti - te, '', '', '', count.reduce((s, v) => s + v, 0)]);
      out.push({ ...meta('monthly'), header: ['승인월', '수입(원)', '지출(원)', '수입-지출(원)', '누적 수입(원)', '누적 지출(원)', '누적 잔액(원)', '건수'], rows, numFmt: { 1: '#,##0', 2: '#,##0', 3: '#,##0', 4: '#,##0', 5: '#,##0', 6: '#,##0' }, widths: [9, 14, 14, 14, 15, 15, 15, 8] });
    }

    // 4) 월별 누적 예산 대비 집행 — 화면의 '월별 누적 보고서'와 같은 규칙
    if (want.has('cumulative') || want.has('budget')) {
      const cats = ctx.categories || { income: [], expense: [] };
      const budgetMap = ctx.budget || {};
      const key = ctx.mokKey || ((t, g, h, m) => 'mok:' + JSON.stringify([t, g, h, m]));
      const moks = [];                                  // 분류표에 있는 목 (화면 표의 행 순서)
      ['income', 'expense'].forEach((type) => (cats[type] || []).forEach((g) => (g.accounts || []).forEach((h) => (h.items || []).forEach((m) => {
        moks.push({ type, gwan: g.name, hang: h.name, mok: m, key: key(type, g.name, h.name, m) });
      }))));
      const known = new Set(moks.map((x) => x.key));

      if (want.has('cumulative')) {
        const rows = [];
        for (let n = 1; n <= 12; n++) {
          const spent = {};
          approved.forEach((e) => {
            const m = ET.entryApprovalMonth(e);
            if (!(m >= 1 && m <= n)) return;
            if (e.gubun !== '수입' && e.gubun !== '지출') return;
            const c = resolve(e);
            const k = key(e.gubun === '수입' ? 'income' : 'expense', c.gwan || '미분류', c.hang || '미분류', c.category || '미분류');
            spent[k] = (spent[k] || 0) + num(e.amount);
          });
          const sums = { income: { b: 0, s: 0 }, expense: { b: 0, s: 0 } };
          const push = (kind, type, g, h, m, b, s, note) => {
            sums[type].b += b; sums[type].s += s;
            rows.push([n, kind, type === 'income' ? '수입' : '지출', g, h, m, b, s, pctNumber(b, s), b - s, note || '']);
          };
          moks.forEach((x) => push('목별', x.type, showG(x.gwan), showH(x.hang), x.mok, num(budgetMap[x.key]), spent[x.key] || 0));
          const orphans = { income: { amount: 0, paths: [] }, expense: { amount: 0, paths: [] } };
          Object.entries(spent).forEach(([k, amount]) => {
            if (known.has(k)) return;
            let parts; try { parts = JSON.parse(k.slice(4)); } catch (e) { return; }
            orphans[parts[0]].amount += amount;
            orphans[parts[0]].paths.push(`${parts[1]} > ${parts[2]} > ${parts[3]}: ${Math.round(amount).toLocaleString('ko-KR')}`);
          });
          ['income', 'expense'].forEach((type) => {
            const o = orphans[type];
            if (o.paths.length) push('미분류 합산', type, '미분류/삭제된 항목', '', `${o.paths.length}개 분류`, 0, o.amount, o.paths.join(' / '));
          });
          ['income', 'expense'].forEach((type) => {
            rows.push([n, `${type === 'income' ? '수입' : '지출'} 합계`, type === 'income' ? '수입' : '지출', '', '', '', sums[type].b, sums[type].s, pctNumber(sums[type].b, sums[type].s), sums[type].b - sums[type].s, '']);
          });
        }
        out.push({ ...meta('cumulative'), header: ['누적 기준월(1월~N월)', '행 구분', '구분', '관', '항', '목', '예산(원)', '결산 집행(원)', '집행률(%)', '잔액(원)', '비고'], rows, numFmt: { 6: '#,##0', 7: '#,##0', 9: '#,##0' }, widths: [14, 12, 7, 16, 16, 16, 13, 14, 10, 13, 30] });
      }

      if (want.has('budget')) {
        const rows = moks.map((x) => [x.type === 'income' ? '수입' : '지출', showG(x.gwan), showH(x.hang), x.mok, num(budgetMap[x.key]), '']);
        Object.entries(budgetMap).forEach(([k, v]) => {
          if (known.has(k) || !num(v)) return;
          let parts; try { parts = JSON.parse(k.slice(4)); } catch (e) { return; }
          if (!Array.isArray(parts)) return;
          rows.push([parts[0] === 'income' ? '수입' : '지출', showG(parts[1]), showH(parts[2]), parts[3], num(v), '분류표에 없는 목의 예산']);
        });
        out.push({ ...meta('budget'), header: ['구분', '관', '항', '목', '예산(원)', '비고'], rows, numFmt: { 4: '#,##0' }, widths: [7, 18, 18, 18, 14, 28] });
      }
    }

    // 표 순서는 DATASETS 순서로 고정
    out.sort((a, b) => DATASETS.findIndex((d) => d.id === a.id) - DATASETS.findIndex((d) => d.id === b.id));
    return out;
  }

  /** 맨 앞에 붙는 '내보내기 정보' 표 (백업을 나중에 봐도 기준을 알 수 있게) */
  function buildInfoDataset(ctx, datasets, entryCount) {
    const p = ET.seoulParts(ctx.now || new Date());
    const rows = [
      ['내보낸 시각(한국 시간)', `${p.date} ${p.time.slice(0, 5)}`],
      ['회계연도', ctx.year],
      ['장부 내역 수', entryCount],
      ['마감월', ctx.closedThrough ? `1월~${ctx.closedThrough}월 마감` : '마감 없음'],
      ['월 구분 기준', '월별 승인 내역·월별 합계·월별 누적 보고서는 승인월(한국 시간) 기준입니다. 결산 내역의 결제월은 결제일 기준입니다.'],
      ['월별 누적 보고서', '1월부터 N월까지 승인된 내역을 누적한 값이며, 화면의 보고서 탭과 같은 규칙입니다. 분류표에 없는 집행액은 "미분류/삭제된 항목"으로 묶습니다.'],
      ['포함된 자료', datasets.map((d) => `${d.sheet}(${d.rows.length}행)`).join(', ')]
    ];
    return { id: 'info', label: '내보내기 정보', sheet: '내보내기 정보', file: '내보내기정보', header: ['항목', '내용'], rows, numFmt: {}, widths: [24, 90] };
  }

  // ───────── CSV ─────────

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;          // 엑셀이 수식으로 실행하지 않도록 (예: 동아리 이름이 =로 시작하는 경우)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /** header + rows → CSV 글자 (UTF-8 BOM, 줄바꿈 CRLF) */
  function toCsv(header, rows) {
    return '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  // ───────── ZIP (압축 없이 묶기) ─────────

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /** files: [{name, data: Uint8Array | string}] → Uint8Array (.zip). 파일 이름은 UTF-8(한글 가능) */
  function buildZip(files, when) {
    const enc = new TextEncoder();
    const d = when instanceof Date ? when : new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [];
    const central = [];
    let offset = 0;
    files.forEach((f) => {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true); local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, data);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
      cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true); cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true);
      cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true); cd.setUint32(38, 0, true); cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const centralSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const total = all.reduce((s, p) => s + p.length, 0);
    const result = new Uint8Array(total);
    let pos = 0;
    all.forEach((p) => { result.set(p, pos); pos += p.length; });
    return result;
  }

  // ───────── 엑셀 통합 문서 ─────────

  /** 엑셀 시트 이름 규칙: 31자 이하, [ ] : * ? / \ 금지, 중복 금지 */
  function sheetName(name, used) {
    let base = String(name).replace(/[\[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || '시트';
    let candidate = base;
    let i = 2;
    while (used.has(candidate.toLowerCase())) { const suffix = ` ${i++}`; candidate = base.slice(0, 31 - suffix.length) + suffix; }
    used.add(candidate.toLowerCase());
    return candidate;
  }

  /** XLSX: SheetJS 객체. datasets: buildDatasets 결과(+정보 표). 문자는 문자 칸으로 저장되어 수식으로 실행되지 않는다. */
  function buildWorkbook(XLSX, datasets) {
    const wb = XLSX.utils.book_new();
    const used = new Set();
    datasets.forEach((ds) => {
      const ws = XLSX.utils.aoa_to_sheet([ds.header, ...ds.rows]);
      if (ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        Object.keys(ds.numFmt || {}).forEach((col) => {
          for (let r = 1; r <= range.e.r; r++) {
            const cell = ws[XLSX.utils.encode_cell({ r, c: Number(col) })];
            if (cell && cell.t === 'n') cell.z = ds.numFmt[col];
          }
        });
        ws['!autofilter'] = { ref: ws['!ref'] };
      }
      ws['!cols'] = (ds.widths || []).map((w) => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, sheetName(ds.sheet, used));
    });
    return wb;
  }

  /** 파일 이름에 쓰는 날짜·시각 (한국 시간) 예: 20261120-1530 */
  function fileStamp(date) {
    const p = ET.seoulParts(date || new Date());
    return `${p.date.replace(/-/g, '')}-${p.time.slice(0, 5).replace(':', '')}`;
  }

  return { DATASETS, STATUS_TEXT, buildDatasets, buildInfoDataset, csvCell, toCsv, crc32, buildZip, sheetName, buildWorkbook, fileStamp };
});
