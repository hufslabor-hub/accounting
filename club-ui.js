/**
 * 동아리 탭 (담당자 앱) — app.js 다음에 불러옵니다.
 *  - 제출 페이지 링크, 지원 설정(고정 금액·세부 계정과목)
 *  - 공개 제출함(clubApplications) 목록 → 확인 → [새 입력으로 등록]
 *  - 등록: 지원서·활동계획서를 영수증용 쪽 이미지로 만들어 첨부하고, 입력완료 상태의 지출 내역을 만든다
 * 입력 정리·서류 HTML·쪽 나누기 규칙은 club-docs.js (테스트: club-docs.test.js)
 * app.js 의 전역 함수(db, storageGet/Set, saveReceipt, entryTransaction …)를 그대로 사용합니다.
 */
(function () {
  'use strict';
  const D = window.ShowMeClubDocs;
  const ET = window.ShowMeEntryTools;
  const $ = (id) => document.getElementById(id);
  const esc = D.escapeHtml;

  const SETTINGS_KEY = 'club-support-settings';
  const RECEIPT_CHARS_BUDGET = 880000;   // 영수증 한 문서(1MB) 안에 들어갈 이미지 글자 수 합계 상한
  const PAGE_MARGIN = 48;                // 쪽 이미지의 위·아래 여백(px, club-doc.css 의 좌우 여백과 같음)

  let settings = { amount: 0, mok: '' };   // mok: JSON 문자열 {gwan,hang,mok}
  let settingsLoaded = false;
  let apps = [];                           // 제출 목록 [{id, data, status, submittedAt, entryId}]
  let current = null;                      // 확인 중인 제출
  let registering = false;

  // ───────── 공통 ─────────

  const toDate = (ts) => { try { return ts && typeof ts.toDate === 'function' ? ts.toDate() : null; } catch (e) { return null; } };
  const whenText = (date) => { if (!date) return '-'; const p = ET.seoulParts(date); return `${p.date} ${p.time.slice(0, 5)}`; };
  const receiptNo = (id) => String(id).slice(0, 6).toUpperCase();
  const money = (n) => (typeof fmt === 'function' ? fmt(n) : `${Number(n).toLocaleString('ko-KR')}원`);

  function setNote(id, text, isError) {
    const node = $(id);
    if (!node) return;
    node.textContent = text || '';
    node.classList.toggle('is-error', !!isError);
  }

  function fillMokSelect(select, selectedValue) {
    select.innerHTML = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '세부 계정과목 선택';
    select.appendChild(blank);
    ((accountCategories && accountCategories.expense) || []).forEach((gwan) => (gwan.accounts || []).forEach((hang) => (hang.items || []).forEach((mok) => {
      if (!hasAccount('expense', { gwan: gwan.name, hang: hang.name, mok })) return;
      const option = document.createElement('option');
      option.value = JSON.stringify({ gwan: gwan.name, hang: hang.name, mok });
      option.textContent = `${mok} (${normalizeCategoryName(gwan.name, '_관')} / ${normalizeCategoryName(hang.name, '_항')})`;
      select.appendChild(option);
    })));
    select.value = selectedValue || '';
    if (select.value !== (selectedValue || '')) select.value = '';
  }

  // ───────── 설정 ─────────

  async function loadSettings() {
    if (settingsLoaded) return;
    try {
      const res = await storageGet(SETTINGS_KEY);
      const v = JSON.parse(res.value);
      settings = { amount: Number.isSafeInteger(v.amount) && v.amount > 0 ? v.amount : 0, mok: typeof v.mok === 'string' ? v.mok : '' };
    } catch (error) {
      if (error.code !== 'accounting/not-found') throw error;
    }
    settingsLoaded = true;
  }

  function renderSettings() {
    $('club-amount').value = settings.amount ? settings.amount.toLocaleString('ko-KR') : '';
    fillMokSelect($('club-mok'), settings.mok);
  }

  async function saveSettings() {
    const amount = ShowMeFeatures.parseAmount($('club-amount').value);
    const mok = $('club-mok').value;
    if (!Number.isInteger(amount) || amount <= 0) { setNote('club-settings-status', '고정 지원 금액을 0보다 큰 숫자로 입력해 주세요.', true); return; }
    if (!mok) { setNote('club-settings-status', '세부 계정과목을 선택해 주세요.', true); return; }
    try {
      await storageSet(SETTINGS_KEY, JSON.stringify({ amount, mok }));
      settings = { amount, mok };
      setNote('club-settings-status', `저장했습니다. 새 입력 내역은 ${money(amount)}으로 만들어집니다.`);
    } catch (error) {
      setNote('club-settings-status', `설정을 저장하지 못했습니다: ${error.message || String(error)}`, true);
    }
  }

  // ───────── 제출 목록 ─────────

  async function loadApplications() {
    setNote('club-list-status', '제출 목록을 불러오는 중…');
    try {
      const snapshot = await db.collection('clubApplications').orderBy('submittedAt', 'desc').limit(100).get();
      // 공개 제출함이므로 내용은 항상 정리(normalize)해서 쓴다. 규칙이 목록 안의 글자 수까지는 검사하지 못한다.
      apps = snapshot.docs.map((doc) => {
        const raw = doc.data() || {};
        return {
          id: doc.id, data: D.normalizeApplication(raw),
          status: raw.status === 'registered' ? 'registered' : 'new',
          submittedAt: toDate(raw.submittedAt), entryId: typeof raw.entryId === 'string' ? raw.entryId : ''
        };
      });
      setNote('club-list-status', apps.length ? '' : '아직 제출된 지원서가 없습니다.');
    } catch (error) {
      apps = [];
      setNote('club-list-status', `제출 목록을 불러오지 못했습니다: ${error.message || String(error)} (firestore.rules 에 clubApplications 규칙을 배포했는지 확인해 주세요.)`, true);
    }
    renderList();
    updateBadge();
  }

  function isRegistered(item) {
    return item.status === 'registered' || (Array.isArray(ledger) && ledger.some((e) => e.clubApplicationId === item.id));
  }

  function renderList() {
    const body = $('club-body');
    body.innerHTML = '';
    apps.forEach((item) => {
      const registered = isRegistered(item);
      const club = item.data.club;
      const tr = document.createElement('tr');
      tr.innerHTML =
        `<td>${esc(whenText(item.submittedAt))}<br><small>접수 ${esc(receiptNo(item.id))}</small></td>` +
        `<td class="club-name-cell">${esc(club.name || '(이름 없음)')}</td>` +
        `<td>${esc(club.representative)}</td>` +
        `<td>${item.data.members.length}명</td>` +
        `<td><span class="club-status ${registered ? 'is-registered' : ''}">${registered ? '등록됨' : '신규'}</span></td>` +
        `<td><div class="club-actions"><button class="btn-revert" type="button" data-act="open">${registered ? '보기' : '확인·등록'}</button>` +
        `<button class="btn-revert btn-unapprove" type="button" data-act="delete">삭제</button></div></td>`;
      tr.querySelector('[data-act="open"]').addEventListener('click', () => openDialog(item.id));
      tr.querySelector('[data-act="delete"]').addEventListener('click', () => deleteApplication(item.id));
      body.appendChild(tr);
    });
    $('club-count').textContent = String(apps.filter((a) => !isRegistered(a)).length);
  }

  function updateBadge() {
    const badge = $('club-tab-badge');
    if (!badge) return;
    const count = apps.filter((a) => !isRegistered(a)).length;
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
  }

  async function refreshBadgeOnly() {
    try {
      const snapshot = await db.collection('clubApplications').where('status', '==', 'new').limit(50).get();
      const badge = $('club-tab-badge');
      if (!badge) return;
      badge.textContent = String(snapshot.size);
      badge.classList.toggle('hidden', snapshot.size === 0);
    } catch (error) {
      /* 규칙을 아직 배포하지 않았거나 일시 오류: 배지만 생략 */
    }
  }

  async function deleteApplication(id) {
    const item = apps.find((a) => a.id === id);
    if (!item) return;
    const ok = await confirmAction(
      `"${item.data.club.name || '(이름 없음)'}" 제출 내용을 삭제하시겠습니까?\n${isRegistered(item) ? '이미 새 입력으로 등록된 내역은 삭제되지 않습니다.' : '등록하지 않은 제출은 복구할 수 없습니다.'}`,
      { title: '제출 삭제', confirmLabel: '삭제', danger: true });
    if (!ok) return;
    try {
      await db.collection('clubApplications').doc(id).delete();
      apps = apps.filter((a) => a.id !== id);
      renderList();
      updateBadge();
      setNote('club-list-status', '삭제했습니다.');
    } catch (error) {
      setNote('club-list-status', `삭제하지 못했습니다: ${error.message || String(error)}`, true);
    }
  }

  // ───────── 확인·등록 창 ─────────

  function openDialog(id) {
    const item = apps.find((a) => a.id === id);
    if (!item) return;
    current = item;
    const club = item.data.club;
    $('club-dialog-title').textContent = `${club.name || '동아리'} — 접수 ${receiptNo(id)}`;
    const dateText = D.formatDateKo(ET.seoulParts(item.submittedAt || new Date()).date);
    $('club-dialog-docs').innerHTML =
      `<div class="cd-paper">${D.renderApplicationHtml(item.data, { dateText })}</div>` +
      `<div class="cd-paper">${D.renderPlanHtml(item.data)}</div>`;

    fillMokSelect($('club-reg-mok'), settings.mok);
    $('club-reg-date').value = ET.seoulParts().date;
    $('club-reg-amount').value = settings.amount ? settings.amount.toLocaleString('ko-KR') : '';
    $('club-reg-desc').value = `동아리활동 지원금 - ${club.name}`;
    $('club-reg-payee').value = club.name;
    $('club-reg-spender').value = '';
    const registered = isRegistered(item);
    $('btn-club-register').disabled = registered;
    $('btn-club-register').textContent = registered ? '이미 등록됨' : '새 입력으로 등록';
    setNote('club-reg-status', registered ? '이미 새 입력으로 등록된 제출입니다.' : (settings.amount && settings.mok ? '' : '먼저 "지원 설정"에서 고정 금액과 세부 계정과목을 저장해 두면 자동으로 채워집니다.'));
    $('club-dialog').showModal();
    $('club-dialog').querySelector('.club-dialog-body').scrollTop = 0;
  }

  /** 서류 두 장을 영수증용 쪽 이미지(JPEG)로 만든다. 한 문서 1MB 한도에 맞춰 화질·크기를 단계적으로 낮춘다. */
  async function buildReceiptPages(data, dateText) {
    const SCALE = 2;
    const host = document.createElement('div');
    host.className = 'cd-render-host';
    document.body.appendChild(host);
    const sheets = [];
    try {
      for (const html of [D.renderApplicationHtml(data, { dateText }), D.renderPlanHtml(data)]) {
        const flow = document.createElement('div');
        flow.className = 'cd-flow';
        flow.innerHTML = html;
        host.appendChild(flow);
        await Promise.all([...flow.querySelectorAll('img')].map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const rect = flow.getBoundingClientRect();
        const cuts = [...flow.querySelectorAll('.cd-keep')].map((n) => n.getBoundingClientRect().bottom - rect.top + 2);   // +2px: 줄 아래 테두리가 잘리지 않게
        const pageH = rect.width * 297 / 210;                 // A4 비율
        const canvas = await html2pdf().set({
          margin: 0,
          html2canvas: { scale: SCALE, backgroundColor: '#ffffff', useCORS: true, scrollX: 0, scrollY: 0 },
          jsPDF: { unit: 'mm', format: 'a4' }
        }).from(flow).toCanvas().get('canvas');
        sheets.push({ canvas, width: rect.width, height: rect.height, pageH, breaks: D.planPageBreaks(cuts, rect.height, pageH - 2 * PAGE_MARGIN) });
        host.removeChild(flow);
      }
    } finally {
      host.remove();
    }
    const attempts = [[1, 0.82], [0.85, 0.74], [0.7, 0.66], [0.6, 0.58], [0.5, 0.5]];   // [크기 비율, JPEG 화질]
    for (const [ratioDown, quality] of attempts) {
      const pages = [];
      let total = 0;
      for (const sheet of sheets) {
        const ratio = sheet.canvas.width / sheet.width;
        const edges = [0, ...sheet.breaks, sheet.height];
        for (let i = 0; i < edges.length - 1; i++) {
          const sy = Math.round(edges[i] * ratio);
          const sh = Math.min(Math.round((edges[i + 1] - edges[i]) * ratio), sheet.canvas.height - sy);
          const out = document.createElement('canvas');
          out.width = Math.round(sheet.canvas.width * ratioDown);
          out.height = Math.round(sheet.pageH * ratio * ratioDown);
          const ctx = out.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(sheet.canvas, 0, sy, sheet.canvas.width, sh, 0, Math.round(PAGE_MARGIN * ratio * ratioDown), out.width, Math.round(sh * ratioDown));
          const url = out.toDataURL('image/jpeg', quality);
          pages.push(url);
          total += url.length;
        }
      }
      if (total <= RECEIPT_CHARS_BUDGET && pages.length <= 12) return { pages, total };
    }
    throw new Error('서류가 너무 커서 영수증으로 첨부할 수 없습니다. (회원 수나 사진을 줄여 다시 제출하도록 안내해 주세요.)');
  }

  async function register() {
    if (registering || !current) return;
    const item = current;
    if (isRegistered(item)) { setNote('club-reg-status', '이미 새 입력으로 등록된 제출입니다.', true); return; }

    const date = parseEntryDate($('club-reg-date').value);
    const amount = ShowMeFeatures.parseAmount($('club-reg-amount').value);
    const desc = $('club-reg-desc').value.trim();
    const payee = $('club-reg-payee').value.trim();
    const spender = $('club-reg-spender').value.trim();
    let classification = null;
    try { classification = JSON.parse($('club-reg-mok').value || 'null'); } catch (e) { /* 아래에서 안내 */ }
    const fail = (message) => setNote('club-reg-status', message, true);
    if (!date) return fail('결제일을 입력해 주세요.');
    if (date > fyEnd(currentYear)) return fail(`${currentYear} 회계연도 이후 날짜는 입력할 수 없습니다.`);
    if (!classification || !classification.mok || !hasAccount('expense', classification)) return fail('세부 계정과목을 선택해 주세요.');
    if (!Number.isInteger(amount) || amount <= 0) return fail('금액을 0보다 큰 숫자로 입력해 주세요.');
    if (!desc) return fail('내용을 입력해 주세요.');
    if (!payee) return fail('지급처를 입력해 주세요.');
    if (!spender) return fail('담당자를 입력해 주세요.');

    registering = true;
    const button = $('btn-club-register');
    button.disabled = true;
    setNote('club-reg-status', '서류를 영수증 이미지로 만드는 중… (몇 초 걸립니다)');
    const entryId = 'usr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    let receiptSaved = false;
    try {
      const dateText = D.formatDateKo(ET.seoulParts(item.submittedAt || new Date()).date);
      const { pages, total } = await buildReceiptPages(item.data, dateText);
      const safeName = (item.data.club.name || '동아리').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
      const payload = { name: `동아리활동지원서_${safeName}.jpg`, type: 'image/jpeg', data: pages[0], morePages: pages.slice(1), size: total };
      setNote('club-reg-status', '새 입력 내역으로 저장하는 중…');
      await saveReceipt(entryId, payload);
      receiptSaved = true;
      const entry = {
        id: entryId, date, month: (parseInt(date.split('-')[1], 10)) + '월', gubun: '지출', desc, payee, spender, amount,
        gwan: classification.gwan, hang: classification.hang, category: classification.mok,
        createdAt: new Date().toISOString(), locked: false, status: 'input-complete',
        clubApplicationId: item.id
      };
      applyReceiptMeta(entry, payload, false);
      await entryTransaction([entryId], (found, api) => {
        if (found.has(entryId)) throw stateChangedError('같은 id의 내역이 이미 있습니다. 다시 시도해 주세요.');
        api.set(entry);
      });
    } catch (error) {
      if (receiptSaved && typeof deleteReceiptsQuiet === 'function') deleteReceiptsQuiet(currentYear, [entryId]);   // 내역이 없으면 영수증만 남지 않게 정리
      registering = false;
      button.disabled = false;
      setNote('club-reg-status', `등록하지 못했습니다: ${error.message || String(error)}`, true);
      return;
    }
    // 제출함 표시를 '등록됨'으로 (실패해도 내역에 clubApplicationId 가 있어 중복 등록은 막힘)
    let marked = true;
    try {
      await db.collection('clubApplications').doc(item.id).update({
        status: 'registered', registeredAt: firebase.firestore.FieldValue.serverTimestamp(),
        registeredBy: (currentUser && (currentUser.email || currentUser.displayName)) || '', entryId
      });
      item.status = 'registered';
      item.entryId = entryId;
    } catch (error) {
      marked = false;
    }
    registering = false;
    $('club-dialog').close();
    renderList();
    updateBadge();
    if (typeof renderReport === 'function') renderReport();
    if (typeof renderEntryView === 'function') renderEntryView();
    setNote('club-list-status', marked
      ? `"${item.data.club.name}" 지원서를 새 입력으로 등록했습니다. (입력 내역 ${money(amount)}, 지원서·활동계획서 영수증 첨부)`
      : `새 입력으로 등록했지만 제출함의 상태를 바꾸지 못했습니다. 이미 등록된 내역이니 다시 등록하지 마세요.`, !marked);
  }

  // ───────── 탭 ─────────

  function showLink() {
    const url = new URL('club-form.html', window.location.href).href;
    $('club-link').value = url;
    $('club-link-open').href = url;
  }

  window.renderClubView = async function renderClubView() {
    showLink();
    if (!hasSharedStorage()) return;
    try {
      await loadSettings();
      renderSettings();
    } catch (error) {
      setNote('club-settings-status', `설정을 불러오지 못했습니다: ${error.message || String(error)}`, true);
    }
    await loadApplications();
  };

  window.clubOnReady = function clubOnReady() { refreshBadgeOnly(); };

  function init() {
    if (!$('view-club')) return;
    showLink();
    $('btn-club-copy').addEventListener('click', async () => {
      const text = $('club-link').value;
      try { await navigator.clipboard.writeText(text); setNote('club-settings-status', '링크를 복사했습니다.'); }
      catch (e) { $('club-link').select(); setNote('club-settings-status', '복사하지 못했습니다. 주소를 선택해 직접 복사해 주세요.', true); }
    });
    $('btn-club-save-settings').addEventListener('click', saveSettings);
    $('btn-club-refresh').addEventListener('click', loadApplications);
    $('btn-club-close').addEventListener('click', () => $('club-dialog').close());
    $('btn-club-register').addEventListener('click', register);
    // 앱이 이미 준비된 뒤에 이 파일이 로드된 경우(캐시 등)를 위해 한 번 더 확인
    if (typeof appReady !== 'undefined' && appReady) window.clubOnReady();
  }

  init();
})();
