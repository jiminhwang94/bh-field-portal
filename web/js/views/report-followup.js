// 새 리포트 — 이전 방문의 후속 조치인지 (v3.50 · 시트 칸 이름 '후속 방문')
//
// 같은 문제로 다시 가도 리포트 번호가 새로 붙을 때가 있고, 앞 번호를 그대로 쓸 때가 있다.
// 그래서 번호만으로는 "이 방문이 저 방문의 뒤를 잇는다" 가 드러나지 않는다.
// 1단계(접수 건)에서 이어지는 방문인지 고르고, 맞으면 **앞 리포트의 번호**를 적어 둔다.
//
// 고를 수 있는 범위는 **기기에 받아 둔 최근 몇 달치**다 — 오프라인에서도 열리고 빠르다.
// 그보다 오래된 건은 [번호 직접 적기] 로 적는다.
import { closeModal, h, openSheet, promptDialog } from '../ui.js';
import { cachedEntries, valueOf } from '../insights.js';
import { noSpace } from '../text.js';

/** 몇 달치에서 찾나 */
const MONTHS = 6;
/** 창에 한 번에 보일 최대 건수 (검색으로 좁힌다) */
const SHOWN = 30;

/** 리포트 한 건의 번호 — '고객사 리포트' 는 다른 칸이라 걸리지 않는다 */
export const numberOf = (entry) => valueOf(entry, '리포트 번호');

/** 찾기용 열쇠 (띄어쓰기 · 대소문자 무시) */
const key = (s) => noSpace(String(s || '')).toLowerCase();

/** 이 리포트가 검색어에 걸리나 — 번호로도, 매장 이름으로도 찾는다 */
export function matches(entry, q) {
  const needle = key(q);
  if (!needle) return true;
  return key(numberOf(entry)).includes(needle) || key(entry.store).includes(needle);
}

/**
 * 후속 조치 대상 고르기 창.
 * @param {{ exceptKey?: string, onPick: (number: string, entry: any) => void }} ctx
 *   exceptKey — 지금 고치고 있는 리포트(자기 자신은 못 고른다)
 */
export async function openFollowupPicker({ exceptKey = '', onPick }) {
  const all = (await cachedEntries(MONTHS))
    .filter((e) => numberOf(e) && e.key !== exceptKey)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const body = openSheet('어느 리포트의 후속 조치인가요?', `
    <input class="input" id="fuSearch" type="search" autocomplete="off" enterkeyhint="search"
           placeholder="리포트 번호 · 매장명으로 찾기" aria-label="리포트 찾기" />
    <div id="fuList" class="fu-list"></div>
    <div class="row" style="margin-top:12px">
      <button class="btn btn-secondary" data-act="fu-manual" type="button">번호 직접 적기</button>
    </div>`);

  function paint(q) {
    const hits = all.filter((e) => matches(e, q));
    const list = hits.slice(0, SHOWN);
    const box = body.querySelector('#fuList');
    if (!all.length) {
      box.innerHTML = '<div class="empty">기기에 받아 둔 리포트가 없습니다 — [새로고침] 으로 이력을 먼저 받아 주세요.</div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = `<div class="empty">'${h(q)}' 로 찾은 리포트가 없습니다.</div>`;
      return;
    }
    box.innerHTML = list.map((e) => `
      <button class="fu-item" data-act="fu-take" data-key="${h(e.key)}" type="button">
        <span class="fu-item__top">
          <b class="fu-item__store">${h(e.store || '(매장 없음)')}</b>
          <span class="fu-item__no tnum">${h(numberOf(e))}</span>
        </span>
        <span class="fu-item__meta">${h(e.date || '')}${e.summary ? ` · ${h(e.summary.slice(0, 40))}` : ''}</span>
      </button>`).join('')
      + (hits.length > list.length
        ? `<div class="hint">${hits.length - list.length}건 더 있습니다 — 번호나 매장명으로 좁혀 주세요.</div>` : '');
  }

  paint('');
  const search = /** @type {HTMLInputElement} */ (body.querySelector('#fuSearch'));
  // 입력칸을 다시 만들지 않는다 — 다시 만들면 한글 조합이 깨진다 (이력 검색창에서 겪은 것)
  search.addEventListener('input', () => paint(search.value));
  search.addEventListener('compositionend', () => paint(search.value));

  body.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'fu-take') {
      const entry = all.find((e) => e.key === btn.dataset.key);
      if (!entry) return;
      closeModal();
      onPick(numberOf(entry), entry);
      return;
    }
    if (btn.dataset.act === 'fu-manual') {
      const typed = await promptDialog('어느 리포트의 후속 조치인가요?', {
        label: '리포트 번호', placeholder: '예: P261127-01', okLabel: '넣기',
      });
      const number = String(typed || '').trim();
      if (!number) return;
      closeModal();
      onPick(number, all.find((e) => numberOf(e) === number) || null);
    }
  });
}
