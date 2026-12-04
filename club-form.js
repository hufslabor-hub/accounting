/**
 * 동아리활동 지원서 공개 제출 페이지 (club-form.html)
 * - 로그인 없이 입력 → 미리보기 → Firestore clubApplications 컬렉션에 "만들기만" 합니다(읽기 불가, firestore.rules 참고).
 * - 입력 정리·검증·서류 HTML은 club-docs.js (테스트: club-docs.test.js)
 * - 스팸 방어: 숨김 함정 칸, 같은 브라우저 제출 간격·횟수 제한, 규칙의 글자 수·사진 크기 제한, 담당자 확인 후 등록
 */
(function () {
  'use strict';
  const D = window.ShowMeClubDocs;
  const $ = (id) => document.getElementById(id);
  const state = { photo: '', submitting: false };
  const COOLDOWN_MS = 60 * 1000;     // 같은 브라우저에서 연속 제출 간격
  const DAILY_LIMIT = 5;             // 같은 브라우저에서 하루 제출 횟수

  function el(tag, props) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    });
    return node;
  }

  const todayKst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());   // YYYY-MM-DD
  const thisYear = () => Number(todayKst().slice(0, 4));

  // ───────── 입력 행 ─────────

  function deleteButton(row) {
    const btn = el('button', { type: 'button', class: 'cf-del', text: '✕', title: '이 행 삭제' });
    btn.setAttribute('aria-label', '이 행 삭제');
    btn.addEventListener('click', () => row.remove());
    return btn;
  }
  const input = (k, placeholder, max, extra) => el('input', { type: 'text', placeholder, maxLength: max, 'data-k': k, 'aria-label': placeholder, class: extra || '' });

  function addPlanRow(v) {
    const value = v || {};
    const row = el('div', { class: 'cf-row cf-row-plan' });
    const fields = [
      input('kind', '구분 (예: 월간 계획)', 30), input('content', '활동내용', 200, 'cf-wide-m'),
      input('headcount', '참가예정 인원', 20), input('place', '장소', 60), input('note', '비고', 60)
    ];
    fields.forEach((f) => { if (value[f.dataset.k]) f.value = value[f.dataset.k]; row.appendChild(f); });
    row.appendChild(deleteButton(row));
    $('cf-plan-rows').appendChild(row);
    return row;
  }

  function addMemberRow(v) {
    const value = v || {};
    const row = el('div', { class: 'cf-row cf-row-member' });
    const name = input('name', '성명', 40);
    const dept = input('dept', '소속', 60);
    const union = el('input', { type: 'checkbox', 'data-k': 'union', checked: !!value.union });
    const unionLabel = el('label', { class: 'cf-union' });
    unionLabel.append(union, '조합원');
    const note = input('note', '비고', 60);
    name.value = value.name || ''; dept.value = value.dept || ''; note.value = value.note || '';
    row.append(name, dept, unionLabel, note, deleteButton(row));
    $('cf-members').appendChild(row);
    return row;
  }

  function addSection(v) {
    const value = v || {};
    const box = el('div', { class: 'cf-section' });
    const head = el('div', { class: 'cf-section-head' });
    const title = input('title', '항목 제목 (예: 농구 시합)', 60);
    title.value = value.title || '';
    head.append(title, deleteButton(box));
    const items = el('textarea', { rows: 3, placeholder: '세부 내용을 한 줄에 하나씩 적어 주세요', 'aria-label': '세부 내용' });
    items.value = (value.items || []).join('\n');
    box.append(head, items);
    $('cf-sections').appendChild(box);
    return box;
  }

  const read = (root, k) => { const n = root.querySelector(`[data-k="${k}"]`); return n ? n.value : ''; };

  function collect() {
    const club = {
      name: $('cf-name').value, representative: $('cf-rep').value, repTitle: $('cf-rep-title').value,
      purpose: $('cf-purpose').value, bank: $('cf-bank').value, account: $('cf-account').value,
      accountHolder: $('cf-holder').value, contact: $('cf-contact').value
    };
    const planRows = [...document.querySelectorAll('#cf-plan-rows .cf-row')].map((r) => ({
      kind: read(r, 'kind'), content: read(r, 'content'), headcount: read(r, 'headcount'), place: read(r, 'place'), note: read(r, 'note')
    }));
    const members = [...document.querySelectorAll('#cf-members .cf-row')].map((r) => ({
      name: read(r, 'name'), dept: read(r, 'dept'), union: r.querySelector('[data-k="union"]').checked, note: read(r, 'note')
    }));
    const sections = [...document.querySelectorAll('#cf-sections .cf-section')].map((s) => ({
      title: read(s, 'title'), items: s.querySelector('textarea').value.split('\n')
    }));
    const plan = { title: $('cf-plan-title').value || D.defaultPlanTitle(club, thisYear()), sections, photo: state.photo };
    return D.normalizeApplication({ club, planRows, members, plan });
  }

  // ───────── 사진 압축 (용량 제한: 약 18만 자) ─────────

  function compressPhoto(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\//.test(file.type)) { reject(new Error('이미지 파일만 올릴 수 있습니다.')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let maxSide = 1000;
        let quality = 0.78;
        for (let attempt = 0; attempt < 12; attempt++) {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const data = canvas.toDataURL('image/jpeg', quality);
          if (data.length <= D.LIMITS.photoChars - 20000) { resolve(data); return; }
          if (quality > 0.45) quality -= 0.1; else maxSide = Math.round(maxSide * 0.8);
        }
        reject(new Error('사진 용량을 줄이지 못했습니다. 더 작은 사진을 올려 주세요.'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 읽지 못했습니다.')); };
      img.src = url;
    });
  }

  // ───────── 화면 전환·미리보기 ─────────

  function showError(node, message) {
    node.textContent = message || '';
    node.hidden = !message;
    if (message) node.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function dateText() { return D.formatDateKo(todayKst()); }

  function renderPreview(data) {
    $('cf-preview-docs').innerHTML =
      `<div class="cd-paper">${D.renderApplicationHtml(data, { dateText: dateText() })}</div>` +
      `<div class="cd-paper">${D.renderPlanHtml(data)}</div>`;
  }

  function goPreview(event) {
    event.preventDefault();
    const data = collect();
    const errors = D.validateApplication(data);
    if (!$('cf-consent').checked) errors.push('회원 명단 제출에 대한 동의 확인란에 체크해 주세요.');
    if (errors.length) { showError($('cf-error'), errors.map((e) => `• ${e}`).join('\n')); return; }
    showError($('cf-error'), '');
    renderPreview(data);
    $('cf-form').hidden = true;
    $('cf-preview').hidden = false;
    window.scrollTo({ top: 0 });
  }

  function backToForm() {
    $('cf-preview').hidden = true;
    $('cf-form').hidden = false;
    showError($('cf-submit-error'), '');
    window.scrollTo({ top: 0 });
  }

  // ───────── 제출 ─────────

  function readLimits() {
    try {
      const today = todayKst();
      const log = JSON.parse(localStorage.getItem('cfSubmitLog') || '{}');
      return { last: Number(log.last) || 0, day: log.day === today ? Number(log.count) || 0 : 0, today };
    } catch (e) { return { last: 0, day: 0, today: todayKst() }; }
  }
  function writeLimits(info) {
    try { localStorage.setItem('cfSubmitLog', JSON.stringify({ last: Date.now(), day: info.today, count: info.day + 1 })); } catch (e) { /* 저장 못 해도 제출은 계속 */ }
  }

  function showDone(receiptNo) {
    $('cf-receipt-no').textContent = receiptNo;
    $('cf-preview').hidden = true;
    $('cf-form').hidden = true;
    $('cf-done').hidden = false;
    window.scrollTo({ top: 0 });
  }

  async function submit() {
    if (state.submitting) return;
    const errorBox = $('cf-submit-error');
    showError(errorBox, '');
    if ($('cf-website').value) {            // 사람이 볼 수 없는 칸이 채워졌으면 자동 입력 프로그램 → 저장하지 않고 성공한 것처럼 응답
      showDone('0000');
      return;
    }
    const data = collect();
    const errors = D.validateApplication(data);
    if (errors.length) { showError(errorBox, errors.map((e) => `• ${e}`).join('\n')); return; }
    const limits = readLimits();
    if (Date.now() - limits.last < COOLDOWN_MS) { showError(errorBox, '방금 제출하셨습니다. 1분 뒤에 다시 시도해 주세요.'); return; }
    if (limits.day >= DAILY_LIMIT) { showError(errorBox, '오늘 제출 가능 횟수를 넘었습니다. 내일 다시 시도하거나 담당자에게 문의해 주세요.'); return; }
    if (!window.FIREBASE_CONFIG || typeof firebase === 'undefined') { showError(errorBox, '연결 설정을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.'); return; }

    state.submitting = true;
    const button = $('cf-submit');
    button.disabled = true;
    button.textContent = '제출 중…';
    try {
      if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
      const db = firebase.firestore();
      const write = db.collection('clubApplications').add({
        schema: 1, status: 'new',
        submittedAt: firebase.firestore.FieldValue.serverTimestamp(),
        club: data.club, planRows: data.planRows, members: data.members, plan: data.plan
      });
      const timeout = new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'cf/timeout' })), 25000));
      const ref = await Promise.race([write, timeout]);
      writeLimits(limits);
      showDone(ref.id.slice(0, 6).toUpperCase());
    } catch (error) {
      const message = error && error.code === 'permission-denied'
        ? '제출이 거부되었습니다. 입력한 글자 수나 사진 크기를 확인하시거나, 계속되면 노동조합 담당자에게 문의해 주세요.'
        : (error && error.code === 'cf/timeout'
          ? '연결이 불안정해 제출 여부를 확인하지 못했습니다. 잠시 뒤 다시 시도하되, 담당자에게 접수 여부를 확인해 주세요.'
          : '제출하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
      showError(errorBox, message);
    } finally {
      state.submitting = false;
      button.disabled = false;
      button.textContent = '제출하기';
    }
  }

  // ───────── 시작 ─────────

  function init() {
    addPlanRow({ kind: '월간 계획' });
    addPlanRow({ kind: '학기별 계획' });
    for (let i = 0; i < 5; i++) addMemberRow();
    addSection({ title: '' });
    addSection({ title: '' });
    addSection({ title: '' });

    $('cf-add-plan').addEventListener('click', () => addPlanRow());
    $('cf-add-member').addEventListener('click', () => addMemberRow());
    $('cf-add-section').addEventListener('click', () => addSection());
    $('cf-apply-paste').addEventListener('click', () => {
      const members = D.parseMemberPaste($('cf-member-paste').value);
      if (!members.length) { showError($('cf-error'), '붙여넣은 내용에서 회원을 찾지 못했습니다. 성명이 첫 번째(또는 연번 다음) 열에 있는지 확인해 주세요.'); return; }
      showError($('cf-error'), '');
      document.querySelectorAll('#cf-members .cf-row').forEach((row) => { if (!read(row, 'name').trim()) row.remove(); });   // 빈 행은 정리
      members.slice(0, D.LIMITS.members).forEach(addMemberRow);
      $('cf-member-paste').value = '';
    });
    $('cf-photo').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        state.photo = await compressPhoto(file);
        $('cf-photo-preview').querySelector('img').src = state.photo;
        $('cf-photo-preview').hidden = false;
        showError($('cf-error'), '');
      } catch (error) {
        state.photo = '';
        $('cf-photo-preview').hidden = true;
        event.target.value = '';
        showError($('cf-error'), error.message || '사진을 처리하지 못했습니다.');
      }
    });
    $('cf-photo-remove').addEventListener('click', () => {
      state.photo = '';
      $('cf-photo').value = '';
      $('cf-photo-preview').hidden = true;
    });
    $('cf-form').addEventListener('submit', goPreview);
    $('cf-back').addEventListener('click', backToForm);
    $('cf-submit').addEventListener('click', submit);
  }

  init();
})();
