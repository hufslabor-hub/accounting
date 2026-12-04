/**
 * 쇼미더머니 — 동아리활동 지원서·활동계획서 규칙 (DOM/Firebase 비의존, Node에서 테스트 가능)
 *
 *  1) 입력 정리·검증      normalizeApplication / validateApplication / parseMemberPaste
 *  2) 서류 HTML           renderApplicationHtml(지원서) / renderPlanHtml(활동계획서)
 *  3) 쪽 나누기           planPageBreaks (영수증 첨부용 쪽 이미지를 만들 때 줄이 잘리지 않게)
 *
 * 공개 제출 페이지(club-form.html)와 담당자 앱(club-ui.js)이 같은 모듈을 쓴다.
 * Node 테스트: node club-docs.test.js
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShowMeClubDocs = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 글자 수 상한 — firestore.rules 의 상한과 맞춰야 한다 */
  const LIMITS = Object.freeze({
    name: 80, rep: 40, repTitle: 30, purpose: 300, bank: 30, account: 40, holder: 40, contact: 40,
    planRows: 12, planKind: 30, planText: 200, planHead: 20, planPlace: 60, planNote: 60,
    members: 80, memberName: 40, memberDept: 60, memberNote: 60,
    sections: 8, sectionTitle: 60, items: 10, itemText: 200, planTitle: 100,
    photoChars: 200000
  });

  const one = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** 사진은 jpeg/png/webp 데이터 주소만 허용 (이미지 주소로 쓰이므로 다른 형식은 버림) */
  function safePhoto(value) {
    const s = String(value || '');
    return s.length <= LIMITS.photoChars && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
  }

  // ───────── 1) 입력 정리·검증 ─────────

  /** 입력 원본 → 저장·표시용으로 정리한 값 (빈 행 제거, 글자 수·행 수 제한, 줄바꿈 제거) */
  function normalizeApplication(raw) {
    const r = raw || {};
    const c = r.club || {};
    const L = LIMITS;
    const club = {
      name: one(c.name, L.name),
      representative: one(c.representative, L.rep),
      repTitle: one(c.repTitle, L.repTitle) || '회장',
      purpose: one(c.purpose, L.purpose),
      bank: one(c.bank, L.bank),
      account: one(c.account, L.account).replace(/\s+/g, ''),
      accountHolder: one(c.accountHolder, L.holder),
      contact: one(c.contact, L.contact)
    };
    const planRows = (Array.isArray(r.planRows) ? r.planRows : [])
      .map((p) => ({
        kind: one(p && p.kind, L.planKind), content: one(p && p.content, L.planText),
        headcount: one(p && p.headcount, L.planHead), place: one(p && p.place, L.planPlace), note: one(p && p.note, L.planNote)
      }))
      .filter((p) => p.kind || p.content || p.headcount || p.place || p.note)
      .slice(0, L.planRows);
    const members = (Array.isArray(r.members) ? r.members : [])
      .map((m) => ({ name: one(m && m.name, L.memberName), dept: one(m && m.dept, L.memberDept), union: !!(m && m.union), note: one(m && m.note, L.memberNote) }))
      .filter((m) => m.name)
      .slice(0, L.members);
    const pl = r.plan || {};
    const sections = (Array.isArray(pl.sections) ? pl.sections : [])
      .map((s) => ({
        title: one(s && s.title, L.sectionTitle),
        items: (Array.isArray(s && s.items) ? s.items : []).map((t) => one(t, L.itemText)).filter(Boolean).slice(0, L.items)
      }))
      .filter((s) => s.title || s.items.length)
      .slice(0, L.sections);
    const plan = { title: one(pl.title, L.planTitle), sections };
    const photo = safePhoto(pl.photo);
    if (photo) plan.photo = photo;
    return { club, planRows, members, plan };
  }

  /** 제출 전 필수 항목 점검 → 안내 문구 목록 (비어 있으면 통과) */
  function validateApplication(data) {
    const d = normalizeApplication(data);
    const errors = [];
    const need = (value, label) => { if (!value) errors.push(`${label} 항목을 입력해 주세요.`); };
    need(d.club.name, '동아리 명칭');
    need(d.club.representative, '대표자');
    need(d.club.purpose, '활동 목적');
    need(d.club.bank, '은행');
    need(d.club.account, '계좌번호');
    need(d.club.accountHolder, '예금주');
    if (d.club.account && !/^[0-9-]{6,}$/.test(d.club.account)) errors.push('계좌번호는 숫자와 하이픈(-)만 입력해 주세요.');
    if (!d.planRows.some((p) => p.content)) errors.push('주요 활동계획에서 활동내용을 한 줄 이상 입력해 주세요.');
    if (!d.members.length) errors.push('회원명단에 한 명 이상 입력해 주세요.');
    need(d.plan.title, '활동계획서 제목');
    if (!d.plan.sections.some((s) => s.title && s.items.length)) errors.push('활동계획서에 항목(제목과 내용)을 한 개 이상 입력해 주세요.');
    return errors;
  }

  /** 엑셀·표에서 복사한 텍스트 → 회원 목록. 열 순서: (연번) 성명, 소속, 조합원여부, 비고 */
  function parseMemberPaste(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
    const members = [];
    lines.forEach((line, index) => {
      const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim());
      if (index === 0 && /^(성명|이름|연번)$/.test(cells[0])) return;   // 제목 줄
      let col = cells;
      if (col.length >= 3 && /^\d+$/.test(col[0])) col = col.slice(1);   // 연번 열 제거
      if (!col[0]) return;
      members.push({ name: col[0], dept: col[1] || '', union: /^(o|0|○|ㅇ|y|yes|예|조합원)$/i.test(col[2] || ''), note: col[3] || '' });
    });
    return members;
  }

  /** '2026-03-11' → '2026. 03. 11.' */
  function formatDateKo(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[1]}. ${m[2]}. ${m[3]}.` : '';
  }

  function defaultPlanTitle(club, year) {
    const name = one(club && club.name, LIMITS.name);
    return name ? `${year}년 ${name} 활동 계획` : `${year}년 동아리 활동 계획`;
  }

  // ───────── 2) 서류 HTML ─────────
  // cd-keep: 쪽을 나눌 때 이 요소 '뒤'에서는 끊어도 된다는 표시 (표의 행, 항목 등)

  function renderApplicationHtml(data, opts) {
    const d = normalizeApplication(data);
    const c = d.club;
    const e = escapeHtml;
    const planRows = d.planRows.map((p) =>
      `<tr class="cd-keep"><td>${e(p.kind)}</td><td class="cd-left">${e(p.content)}</td><td>${e(p.headcount)}</td><td>${e(p.place)}</td><td>${e(p.note)}</td></tr>`).join('');
    const memberRows = d.members.map((m, i) =>
      `<tr class="cd-keep"><td>${i + 1}</td><td>${e(m.name)}</td><td>${e(m.dept)}</td><td>${m.union ? 'O' : ''}</td><td>${e(m.note)}</td></tr>`).join('');
    const account = [c.bank, c.account, c.accountHolder].filter(Boolean).join(' ');
    const dateText = e((opts && opts.dateText) || '');
    return [
      '<div class="cd-doc cd-app">',
      '<h1 class="cd-title cd-keep">동아리활동 지원서</h1>',
      '<ul class="cd-info cd-keep">',
      `<li>□ 명칭: ${e(c.name)}</li>`,
      `<li>□ 대표자: ${e(c.representative)}</li>`,
      `<li>□ 활동 목적: ${e(c.purpose)}</li>`,
      `<li>□ 계좌번호: ${e(account)}</li>`,
      c.contact ? `<li>□ 연락처: ${e(c.contact)}</li>` : '',
      '</ul>',
      '<div class="cd-h">□ 주요 활동계획:</div>',
      '<table class="cd-table cd-plan-table"><thead><tr><th>구분</th><th>활동내용</th><th>참가예정<br>인원</th><th>장소</th><th>비고</th></tr></thead>',
      `<tbody>${planRows}</tbody></table>`,
      '<div class="cd-h">□ 회원명단</div>',
      '<table class="cd-table cd-member-table"><thead><tr><th>연번</th><th>성명</th><th>소속</th><th>조합원여부</th><th>비고</th></tr></thead>',
      `<tbody>${memberRows}</tbody></table>`,
      '<p class="cd-closing cd-keep">한국외국어대학교 노동조합의 동아리활동을 지원합니다.</p>',
      `<p class="cd-date cd-keep">${dateText}</p>`,
      `<p class="cd-sign cd-keep">${e(c.name)} ${e(c.repTitle)} ${e(c.representative)} (인)</p>`,
      '</div>'
    ].join('');
  }

  function renderPlanHtml(data) {
    const d = normalizeApplication(data);
    const e = escapeHtml;
    const sections = d.plan.sections.map((s, i) =>
      `<div class="cd-section"><div class="cd-h">${i + 1}. ${e(s.title)}</div>` +
      s.items.map((t, k) => `<div class="cd-item cd-keep">${k + 1}) ${e(t)}</div>`).join('') + '</div>').join('');
    const photo = d.plan.photo ? `<figure class="cd-photo cd-keep"><img alt="활동 사진" src="${d.plan.photo}"></figure>` : '';
    return `<div class="cd-doc cd-plan"><h1 class="cd-title cd-keep">${e(d.plan.title)}</h1>${sections}${photo}</div>`;
  }

  // ───────── 3) 쪽 나누기 ─────────

  /**
   * 긴 서류를 한 쪽 높이로 자를 위치를 정한다.
   * cuts: 끊어도 되는 위치(px, 오름차순) — 각 줄·블록의 아래쪽 끝
   * 한 블록이 한 쪽보다 크면(큰 사진 등) 어쩔 수 없이 쪽 높이에서 자른다.
   * @returns 잘라야 할 위치들 (처음 0과 끝 total 은 포함하지 않음)
   */
  function planPageBreaks(cuts, totalHeight, pageHeight) {
    const sorted = (cuts || []).filter((c) => Number.isFinite(c)).sort((a, b) => a - b);
    const breaks = [];
    let start = 0;
    while (totalHeight - start > pageHeight + 0.5) {
      const limit = start + pageHeight;
      let best = 0;
      for (const c of sorted) {
        if (c > limit + 0.5) break;
        if (c > start + 0.5) best = c;
      }
      const cut = best > start ? best : limit;
      breaks.push(cut);
      start = cut;
    }
    return breaks;
  }

  return {
    LIMITS, escapeHtml, safePhoto,
    normalizeApplication, validateApplication, parseMemberPaste, formatDateKo, defaultPlanTitle,
    renderApplicationHtml, renderPlanHtml, planPageBreaks
  };
});
