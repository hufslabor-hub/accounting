/**
 * 자료 내보내기(백업) 창 — app.js 다음에 불러옵니다.
 *  - 이 회계연도의 모든 내역을 서버에서 읽어, 선택한 자료를 엑셀(.xlsx 한 파일, 시트 여러 개) 또는 CSV(.zip)로 저장
 *  - 표 계산·CSV·ZIP·엑셀 통합 문서는 export-tools.js (테스트: export-tools.test.js)
 * app.js 의 전역(entriesRef, accountCategories, budget, mokBudgetKey, resolveEntryClassification, downloadBlob …)을 그대로 사용합니다.
 */
(function () {
  'use strict';
  const X = window.ShowMeExport;
  const $ = (id) => document.getElementById(id);
  let running = false;

  function setStatus(text, isError) {
    const node = $('export-status');
    node.textContent = text || '';
    node.classList.toggle('is-error', !!isError);
  }

  function renderChoices() {
    const box = $('export-choices');
    box.innerHTML = '';
    X.DATASETS.forEach((d) => {
      const label = document.createElement('label');
      label.className = 'export-choice';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = d.id;
      input.checked = true;
      label.append(input, ` ${d.label}`);
      box.appendChild(label);
    });
  }

  function openDialog() {
    $('export-year').textContent = String(currentYear);
    renderChoices();
    setStatus('');
    $('btn-export-run').disabled = false;
    $('export-dialog').showModal();
  }

  function exportContext() {
    return {
      year: currentYear, categories: accountCategories, budget, mokKey: mokBudgetKey, closedThrough,
      resolve: (entry) => resolveEntryClassification(entry),
      name: { gwan: (n) => normalizeCategoryName(n, '_관'), hang: (n) => normalizeCategoryName(n, '_항') },
      now: new Date()
    };
  }

  async function run() {
    if (running) return;
    const selected = [...document.querySelectorAll('#export-choices input:checked')].map((i) => i.value);
    if (!selected.length) { setStatus('내보낼 자료를 한 개 이상 선택해 주세요.', true); return; }
    if (!hasSharedStorage()) { setStatus('로그인한 뒤에 내보낼 수 있습니다.', true); return; }
    const format = (document.querySelector('input[name="export-format"]:checked') || {}).value || 'xlsx';
    running = true;
    $('btn-export-run').disabled = true;
    try {
      setStatus('서버에서 이 회계연도의 모든 내역을 읽는 중…');
      const snapshot = await entriesRef(currentYear).get();
      const entries = snapshot.docs.map((doc) => doc.data());
      setStatus(`내역 ${entries.length}건을 읽었습니다. 파일을 만드는 중…`);

      const ctx = exportContext();
      const datasets = X.buildDatasets(entries, ctx, selected);
      const info = X.buildInfoDataset(ctx, datasets, entries.length);
      const base = `한국외대노조_결산자료_${currentYear}_${X.fileStamp()}`;
      let fileName;

      if (format === 'xlsx') {
        if (typeof XLSX === 'undefined') throw new Error('엑셀 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침한 뒤 다시 시도하거나 CSV를 선택해 주세요.');
        const workbook = X.buildWorkbook(XLSX, [info, ...datasets]);
        const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        fileName = `${base}.xlsx`;
        downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
      } else if (datasets.length === 1) {
        const d = datasets[0];
        fileName = `${base}_${d.file}.csv`;
        downloadBlob(new Blob([X.toCsv(d.header, d.rows)], { type: 'text/csv;charset=utf-8' }), fileName);
      } else {
        const files = [info, ...datasets].map((d, index) => ({ name: `${index}_${d.file}.csv`, data: X.toCsv(d.header, d.rows) }));
        fileName = `${base}.zip`;
        downloadBlob(new Blob([X.buildZip(files, new Date())], { type: 'application/zip' }), fileName);
      }
      setStatus(`저장했습니다: ${fileName} (자료 ${datasets.length}개, 내역 ${entries.length}건)`);
    } catch (error) {
      setStatus(`내보내지 못했습니다: ${error.message || String(error)}`, true);
    } finally {
      running = false;
      $('btn-export-run').disabled = false;
    }
  }

  function init() {
    if (!$('export-dialog')) return;
    ['btn-open-export', 'btn-open-export-footer'].forEach((id) => { const b = $(id); if (b) b.addEventListener('click', openDialog); });
    $('btn-export-close').addEventListener('click', () => $('export-dialog').close());
    $('btn-export-run').addEventListener('click', run);
  }

  init();
})();
