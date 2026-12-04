/**
 * google-apps-script.gs 를 **실제로 실행해서** 검사한다.
 *
 * 이 파일은 구글 서버에서만 도는 코드라 여기서 돌려 볼 수 없었고, 그래서
 * 지금까지는 "같은 낱말을 쓰는지"만 확인했다(tests/test_report_history.py).
 * 그 사이 실제 버그가 두 번 통과했다.
 *
 *   - 헤더는 7칸인데 데이터는 6칸을 써서 setValues 가 예외를 던졌다.
 *     그 직전에 clearContents() 가 이미 실행돼 **탭이 비워진 채로 남았다.**
 *     가이드를 하나 고치면 그 분류 탭이 통째로 사라졌다.
 *   - ID 칸이 비어 있어 앱이 매번 "새 가이드"로 보고 복사본을 쌓았다.
 *     [업데이트] 를 누를 때마다 같은 가이드가 하나씩 늘었다.
 *
 * 가짜 SpreadsheetApp 을 만들어 실제 코드를 그대로 돌린다.
 * 실행: node tests/test_apps_script.mjs
 */
import { createFakeGas } from './fake_gas.mjs';
const failures = [];

function check(label, ok, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(label);
}

// 가짜 SpreadsheetApp · DriveApp 등은 fake_gas.mjs 에 있다 (가짜 시트 서버와 함께 쓴다).
const env = createFakeGas();
const { gs, ss, call, findPath, fetchCalls, driveUpdates } = env;

console.log('='.repeat(62));
console.log('Apps Script 실제 실행 검사');
console.log('='.repeat(62));

// ─────────────────────────────────────────────── 가이드 왕복

const guides = [
  { id: 'g-aaa', categoryType: 'ERROR_CODE', codeOrTitle: 'E-101 로더 과전류',
    summary: '로더 축 과전류', requiredTools: '테스터',
    commands: [{ label: '상태 확인', cmd: 'bhctl status', desc: '먼저 확인' }],
    steps: [{ instruction: '커넥터를 확인한다', expectedMetric: '2.5V 이하' },
            { instruction: '벨트 장력을 재조정한다', expectedMetric: '' }],
    updatedAt: '2026-09-02T10:00:00' },
  { id: 'g-bbb', categoryType: 'HARDWARE_SOP', codeOrTitle: '그리퍼 패드 교체',
    summary: '패드 교체 절차', requiredTools: '육각 렌치',
    commands: [], steps: [{ instruction: '전원을 내린다', expectedMetric: '' }],
    updatedAt: '2026-09-02T10:05:00' },
];

let result = call({ guides: 'push', items: guides });
check('가이드를 시트에 쓸 수 있다 (칸 수가 맞는다)', result.ok === true,
      result.ok ? `${JSON.stringify(result.counts)}` : result.error);

const errSheet = ss.getSheetByName(gs.GUIDE_SHEETS.ERROR_CODE);
check('오류 코드 탭이 만들어졌다', !!errSheet);
check('탭이 비어 있지 않다 (쓰기 실패로 지워지지 않았다)',
      errSheet && errSheet.getLastRow() >= 3,
      errSheet ? `마지막 줄 ${errSheet.getLastRow()}` : '');

const header = errSheet.getRange(2, 1, 1, gs.GUIDE_HEADER.length).getValues()[0];
check('헤더에 ID 열이 있다', header.includes('ID(고치지 마세요)'), header.join(' · '));

const idCol = header.indexOf('ID(고치지 마세요)') + 1;
check('데이터 줄에 ID 가 실제로 적혀 있다',
      errSheet.getRange(3, idCol).getValue() === 'g-aaa',
      `읽은 값: "${errSheet.getRange(3, idCol).getValue()}"`);

// 되읽기
result = call({ guides: 'pull' });
check('가이드를 되읽을 수 있다', result.ok === true);
check('되읽은 건수가 같다', result.items.length === guides.length,
      `${result.items.length} / ${guides.length}`);

const back = result.items.find((g) => g.id === 'g-aaa');
check('되읽은 가이드의 ID 가 보존된다', !!back, back ? back.id : '못 찾음');
if (back) {
  check('제목이 보존된다', back.codeOrTitle === 'E-101 로더 과전류', back.codeOrTitle);
  check('명령어가 보존된다',
        back.commands.length === 1 && back.commands[0].cmd === 'bhctl status',
        JSON.stringify(back.commands));
  check('명령어 이름·설명이 보존된다',
        back.commands[0].label === '상태 확인' && back.commands[0].desc === '먼저 확인',
        JSON.stringify(back.commands[0]));
  check('단계가 보존된다 (번호는 떼고)',
        back.steps.length === 2 && back.steps[0].instruction === '커넥터를 확인한다',
        JSON.stringify(back.steps.map((s) => s.instruction)));
  check('기준값이 보존된다', back.steps[0].expectedMetric === '2.5V 이하',
        String(back.steps[0].expectedMetric));
}

// 여러 줄로 쓴 단계는 한 단계로 남는다 (예전: 줄마다 새 단계로 갈라졌다)
{
  const multi = [{ id: 'g-multi', categoryType: 'HARDWARE_SOP', robotModel: '', codeOrTitle: '여러 줄 단계',
    summary: '', requiredTools: '', commands: [], updatedAt: '',
    steps: [
      { instruction: '덮개를 연다\n나사 4개를 푼다\n1. 이 줄은 단계 안의 번호다', expectedMetric: '드라이버', imageUrl: '' },
      { instruction: '새 부품을 끼운다', expectedMetric: '', imageUrl: '' },
    ] }];
  call({ guides: 'push', items: multi });
  const got = call({ guides: 'pull' }).items.find((g) => g.id === 'g-multi');
  check('여러 줄 단계가 한 단계로 되읽힌다', !!got && got.steps.length === 2,
        got ? JSON.stringify(got.steps.map((s) => s.instruction)) : '못 찾음');
  check('여러 줄의 줄바꿈 · 단계 안 번호까지 그대로',
        !!got && got.steps[0].instruction === '덮개를 연다\n나사 4개를 푼다\n1. 이 줄은 단계 안의 번호다',
        got ? JSON.stringify(got.steps[0].instruction) : '');
  check('여러 줄 단계의 공구도 그대로', !!got && got.steps[0].expectedMetric === '드라이버',
        got ? String(got.steps[0].expectedMetric) : '');
  // 예전 Apps Script 가 적어 둔 칸('1. 첫 줄' 다음 번호 없는 줄)도 한 단계로 읽는다
  const prevActive = ss.active;
  const legacyTab = ss.insertSheet('여러 줄 옛 칸');
  legacyTab.getRange(1, 1, 3, 4).setValues([
    ['제목', '', '', ''], ['제목', '요약', '공구', '단계'],
    ['옛 가이드', '', '', '1. 덮개를 연다\n나사 4개를 푼다\n2. 새 부품을 끼운다'],
  ]);
  const legacy = gs.readGuideSheet(legacyTab, 'HARDWARE_SOP')[0];
  check('예전에 적힌 여러 줄 단계도 한 단계로 읽는다',
        !!legacy && legacy.steps.length === 2 && legacy.steps[0].instruction === '덮개를 연다\n나사 4개를 푼다',
        legacy ? JSON.stringify(legacy.steps.map((s) => s.instruction)) : '못 읽음');
  ss.deleteSheet(legacyTab);          // 아래 탭 순서 검사에 끼지 않게
  ss.setActiveSheet(prevActive);
}

// 한 건만 고쳐서 다시 올려도 나머지가 남아 있어야 한다
const edited = JSON.parse(JSON.stringify(guides));
edited[0].summary = '고친 요약';
result = call({ guides: 'push', items: edited });
check('가이드를 고쳐 다시 올릴 수 있다', result.ok === true, result.error || '');
result = call({ guides: 'pull' });
check('고친 뒤에도 가이드가 사라지지 않는다', result.items.length === guides.length,
      `${result.items.length}건 남음`);
check('고친 내용이 반영된다',
      (result.items.find((g) => g.id === 'g-aaa') || {}).summary === '고친 요약');

// 두 번 왕복해도 늘어나지 않는다 (중복 방지)
call({ guides: 'push', items: edited });
const twice = call({ guides: 'pull' });
check('여러 번 왕복해도 건수가 늘지 않는다', twice.items.length === guides.length,
      `${twice.items.length}건`);

// ─────────────────────────────────────────────── 가이드 로봇 분류

check('로봇 분류 탭이 없으면 models 는 null (아직 아무도 안 만듦)', twice.models === null,
      JSON.stringify(twice.models));
const withRobot = JSON.parse(JSON.stringify(edited));
withRobot[0].robotModel = 'Gen.1';
result = call({ guides: 'push', items: withRobot, models: ['Gen.1', 'Gen.2', 'Zephyr', 'Gen.1', ''] });
check('로봇 분류를 담아 올릴 수 있다', result.ok === true, result.error || '');
const robotHeader = errSheet.getRange(2, 1, 1, gs.GUIDE_HEADER.length).getValues()[0];
check('가이드 탭 맨 앞 열이 로봇이다', robotHeader[0] === '로봇', robotHeader.join(' · '));
result = call({ guides: 'pull' });
check('로봇 분류 목록을 되읽는다 (중복·빈 칸 없이)',
      JSON.stringify(result.models) === JSON.stringify(['Gen.1', 'Gen.2', 'Zephyr']),
      JSON.stringify(result.models));
check('가이드의 로봇이 보존된다',
      (result.items.find((g) => g.id === 'g-aaa') || {}).robotModel === 'Gen.1');
check('로봇 열이 생겨도 제목·단계가 그대로 읽힌다',
      (result.items.find((g) => g.id === 'g-aaa') || {}).codeOrTitle === 'E-101 로더 과전류'
      && (result.items.find((g) => g.id === 'g-aaa') || {}).steps.length === 2);
call({ guides: 'push', items: withRobot });
check('models 를 안 보내면 로봇 분류 탭을 건드리지 않는다',
      JSON.stringify(call({ guides: 'pull' }).models) === JSON.stringify(['Gen.1', 'Gen.2', 'Zephyr']));

// '로봇' 열이 없던 예전 배치의 탭도 그대로 읽힌다
const oldGuideTab = ss.insertSheet('예전 배치 가이드');
oldGuideTab.getRange(2, 1, 1, 8).setValues([['코드/제목', '요약', '필요 공구', '명령어', '단계', '수정일', '단계 사진', 'ID(고치지 마세요)']]);
oldGuideTab.getRange(3, 1, 1, 8).setValues([['E-900 예전 가이드', '예전 요약', '드라이버', 'bhctl reset', '1. 전원을 끈다', '2026-01-01 10:00', '', 'g-old']]);
const oldRows = gs.readGuideSheet(oldGuideTab, 'ERROR_CODE');
check('예전 배치 탭: 제목·요약·단계를 제자리에서 읽는다',
      oldRows.length === 1 && oldRows[0].codeOrTitle === 'E-900 예전 가이드'
      && oldRows[0].summary === '예전 요약' && oldRows[0].steps[0].instruction === '전원을 끈다'
      && oldRows[0].id === 'g-old',
      JSON.stringify(oldRows[0]));
check('예전 배치 탭: 로봇은 비어 있다', oldRows[0] && oldRows[0].robotModel === '');

// ─────────────────────────────────────────────── 리포트 이력

const HEADERS = ['작성일시', '작성자', '매장명', '오류 코드', '현장 사진', '상태'];
result = call({
  sheetName: '2026-09', headers: HEADERS,
  row: ['2026-09-02 10:00', '황지민', '미트로 강남점', 'E-101', '', '조치 진행 중'],
});
check('리포트를 기록할 수 있다', result.ok === true, result.error || `${result.row}행`);
const firstRow = result.row;

result = call({ reports: 'pull', sheetName: '2026-09' });
check('리포트를 되읽을 수 있다', result.ok === true && result.rows.length === 1,
      `${(result.rows || []).length}건`);

result = call({ reports: 'status', sheetName: '2026-09', row: firstRow,
                status: '조치 완료' });
check('상태를 고칠 수 있다', result.ok === true, result.error || '');
result = call({ reports: 'pull', sheetName: '2026-09' });
const statusIdx = result.headers.indexOf('상태');
check('고친 상태가 반영된다', result.rows[0].cells[statusIdx] === '조치 완료',
      result.rows[0].cells[statusIdx]);

// 이미 올린 줄을 고쳐 쓴다 (새 줄이 생기면 안 된다)
result = call({
  reports: 'update', sheetName: '2026-09', row: firstRow, headers: HEADERS,
  row_values: ['2026-09-02 10:00', '황지민', '미트로 강남점', 'E-204',
               '', '조치 완료'],
});
check('올린 리포트를 고쳐 쓸 수 있다', result.ok === true, result.error || '');
result = call({ reports: 'pull', sheetName: '2026-09' });
check('고쳐 써도 줄이 늘지 않는다', result.rows.length === 1,
      `${result.rows.length}건`);
check('고친 내용이 그 줄에 들어간다',
      result.rows[0].cells[HEADERS.indexOf('오류 코드')] === 'E-204',
      result.rows[0].cells[HEADERS.indexOf('오류 코드')]);
check('고쳐 쓴 뒤에도 상태가 남는다',
      result.rows[0].cells[HEADERS.indexOf('상태')] === '조치 완료');

// 두 줄일 때 가운데를 지워도 나머지가 남아야 한다
call({ sheetName: '2026-09', headers: HEADERS,
       row: ['2026-09-03 09:00', '황지민', '버거킹 판교점', 'E-330', '', '모니터링'] });
result = call({ reports: 'pull', sheetName: '2026-09' });
check('두 번째 리포트가 쌓인다', result.rows.length === 2, `${result.rows.length}건`);

const victim = result.rows[0].row;
result = call({ reports: 'delete', sheetName: '2026-09', row: victim });
check('올린 리포트를 지울 수 있다', result.ok === true, result.error || '');
result = call({ reports: 'pull', sheetName: '2026-09' });
check('지운 뒤 한 건만 남는다', result.rows.length === 1, `${result.rows.length}건`);
check('남은 것은 지우지 않은 쪽이다',
      result.rows[0].cells[HEADERS.indexOf('매장명')] === '버거킹 판교점',
      result.rows[0].cells[HEADERS.indexOf('매장명')]);
check('지운 뒤 줄 번호가 다시 매겨진다', result.rows[0].row === 3,
      `${result.rows[0].row}행`);

// 없는 줄을 지우려 하면 거절한다
result = call({ reports: 'delete', sheetName: '2026-09', row: 999 });
check('없는 줄 삭제는 거절한다', result.ok === false, result.error || '');

// ─────────────────────────────────────────────── 리포트 번호 목록
//
// 소비자 앱 시트의 [리포트] 탭에서 '필드팀 요청' 건만 골라 온다.

result = call({ reports: 'numbers' });
check('리포트 번호 목록을 받는다', result.ok === true, result.error || '');
check('필드팀 요청 + 아직 안 끝난 건만 온다 (현장 해결 · 빈 번호 · 조치 완료 제외)',
      result.items.length === 3
        && result.items.every((it) => it.number.startsWith('P2609')),
      JSON.stringify(result.items.map((it) => it.number)));
check("'진행 중' 인 건도 고를 수 있다 (띄어 써도 걸린다)",
      result.items.some((it) => it.number === 'P260915-07'));
check('콘솔에서 끝난 건은 빠진다',
      !result.items.some((it) => it.number === 'P260915-09'));
check("'콘솔상태' 처럼 붙여 쓴 열 이름도 찾는다",
      result.statusHeader === '콘솔상태', String(result.statusHeader));
check('최근 접수가 앞에 온다', result.items[0].number === 'P260915-07',
      result.items.map((it) => it.number).join(' · '));
const midItem = result.items.find((it) => it.number === 'P260914-01');
check('매장명과 문제 내용이 딸려 온다',
      midItem && midItem.store === '테스트' && midItem.problem === '멈춰 있어요',
      JSON.stringify(midItem));
// v3.42.2 — 콘솔에 있는 접수가 앱에 안 보일 때 무엇에 걸렸는지
const why = result.why || {};
check('왜 빠졌는지 센다 (필드팀 아님 · 끝난 건 · 번호 없음) — 합이 맞다',
      why.rows === result.items.length + why.notField + why.closed + why.noNumber
        && why.notField > 0 && why.closed > 0, JSON.stringify(why));
check('최근 다섯 줄의 번호 · 조치결과 · 콘솔 상태를 보여 준다 (매장 · 내용은 빼고)',
      Array.isArray(why.recent) && why.recent.length > 0 && why.recent.length <= 5
        && 'console' in why.recent[0] && !('store' in why.recent[0]), JSON.stringify(why.recent));

// ─────────────────────────────────────────────── 리포트 항목 설정
//
// 항목은 팀 공통이라 [리포트 항목] 탭 하나에 둔다. 기기마다 같은 항목의 ID 가
// 달라질 수 있어, **이름이 같으면 같은 항목**으로 보고 한 줄만 남겨야 한다.
// (실제로 [로봇 모델] 이 선택지만 다른 두 줄로 갈라져 시트가 충돌했다.)

const FIELD_ITEMS = [
  { id: 'f-store', fieldLabel: '매장명', fieldType: 'TEXT', options: '', isRequired: true },
  { id: 'f-model-old', fieldLabel: '로봇 모델', fieldType: 'DROPDOWN',
    options: 'GEN.1,GEN.2(M12)', isRequired: true },
  { id: 'f-serial', fieldLabel: '로봇 시리얼', fieldType: 'TEXT', options: '', isRequired: true },
  // 다른 기기가 같은 항목을 다른 ID 로 올린 것 — 선택지가 더 최신이다
  { id: 'f-model-new', fieldLabel: '로봇모델', fieldType: 'DROPDOWN',
    options: 'GEN.1,GEN.2(M12),Frame', isRequired: true },
];
result = call({ fields: 'push', items: FIELD_ITEMS });
check('항목 설정을 올릴 수 있다', result.ok === true, result.error || '');
check('같은 이름은 한 줄로 합쳐 적는다 (4개 → 3개)', result.count === 3,
      `${result.count}개`);

result = call({ fields: 'pull' });
const fieldLabels = result.items.map((f) => f.fieldLabel);
check('되읽어도 같은 이름이 두 번 나오지 않는다',
      new Set(fieldLabels.map((l) => l.replace(/\s/g, ''))).size === fieldLabels.length,
      fieldLabels.join(' · '));
const modelField = result.items.find((f) => f.fieldLabel.replace(/\s/g, '') === '로봇모델');
check('합칠 때 나중 것(최신 선택지)이 남는다',
      modelField && modelField.options === 'GEN.1,GEN.2(M12),Frame',
      modelField && modelField.options);
check('자리는 처음 나온 곳을 지킨다 (열 순서가 안 흔들린다)',
      fieldLabels[1].replace(/\s/g, '') === '로봇모델', fieldLabels.join(' · '));

// 이미 중복이 쌓여 있는 탭을 손으로 만들어 두고, 읽을 때 합쳐지는지 본다
{
  const tab = ss.getSheetByName('리포트 항목');
  const dirty = [
    ['매장명', 'TEXT', '', 'Y', 'f-store'],
    ['로봇 모델', 'DROPDOWN', 'GEN.1', 'Y', 'f-model-old'],
    ['로봇 시리얼', 'TEXT', '', 'Y', 'f-serial'],
    ['로봇 모델', 'DROPDOWN', 'GEN.1,Frame', 'Y', 'f-model-new'],
  ];
  dirty.forEach((line, r) => line.forEach((v, c) => tab._set(r + 3, c + 1, v)));
  const healed = call({ fields: 'pull' });
  check('이미 갈라진 탭도 읽을 때 하나로 보여 준다', healed.items.length === 3,
        healed.items.map((f) => f.fieldLabel).join(' · '));
  check('합쳐진 순서 번호가 1부터 이어진다',
        healed.items.every((f, i) => f.displayOrder === i + 1),
        healed.items.map((f) => f.displayOrder).join(','));
}

// ─────────────────────────────────────────────── 첨부 저장 위치

result = call({
  sheetName: '2026-09', headers: HEADERS,
  row: ['2026-09-05 09:00', '황지민', '옥동식 서초점', 'E-101', '', '조치 진행 중'],
  media: [
    { column: 5, filename: '현장.jpg', mimeType: 'image/jpeg',
      storeName: '옥동식 서초점', dateText: '2026-09-05', data: 'AAA' },
    { column: 5, filename: '증상.mp4', mimeType: 'video/mp4',
      storeName: '옥동식 서초점', dateText: '2026-09-05', data: 'BBB' },
  ],
});
check('첨부와 함께 리포트를 올릴 수 있다', result.ok === true, result.error || '');
check('공유 드라이브에 저장했다 (개인 드라이브가 아니다)', result.mediaShared === true,
      `mediaShared=${result.mediaShared}`);
check('첨부 2개가 저장됐다', result.media === 2, String(result.media));

// 받은 폴더 바로 아래부터 시작한다 — 같은 이름 폴더를 또 만들면 안 된다.
check('받은 폴더 안에 같은 이름 폴더를 또 만들지 않는다',
      !findPath('필드팀 유지보수(이미지,동영상)'),
      [...env.driveTree.folders.keys()].join(' | '));
const photoDir = findPath('옥동식 서초점', '2026-09-05', '사진');
const videoDir = findPath('옥동식 서초점', '2026-09-05', '동영상');
check('매장 → 날짜 → 사진 순으로 폴더가 만들어진다', !!photoDir,
      photoDir ? photoDir.path : '없음');
check('매장 → 날짜 → 동영상 순으로 폴더가 만들어진다', !!videoDir,
      videoDir ? videoDir.path : '없음');
check('사진이 사진 폴더로 들어간다',
      !!photoDir && photoDir.files.length === 1
      && photoDir.files[0].name === '현장.jpg',
      photoDir ? photoDir.files.map((f) => f.name).join(',') : '');
check('영상이 동영상 폴더로 들어간다',
      !!videoDir && videoDir.files.length === 1
      && videoDir.files[0].name === '증상.mp4',
      videoDir ? videoDir.files.map((f) => f.name).join(',') : '');
check('사진과 영상이 섞이지 않는다',
      photoDir.files.every((f) => !f.mime.startsWith('video/'))
      && videoDir.files.every((f) => f.mime.startsWith('video/')));

// 같은 매장·같은 날 다시 올리면 폴더를 새로 만들지 않는다
call({
  sheetName: '2026-09', headers: HEADERS,
  row: ['2026-09-05 15:00', '황지민', '옥동식 서초점', 'E-204', '', '조치 완료'],
  media: [{ column: 5, filename: '추가.jpg', mimeType: 'image/jpeg',
            storeName: '옥동식 서초점', dateText: '2026-09-05', data: 'CCC' }],
});
check('같은 매장·같은 날은 폴더를 다시 만들지 않는다',
      findPath('옥동식 서초점').folders.size === 1
      && findPath('옥동식 서초점', '2026-09-05', '사진').files.length === 2,
      `날짜 폴더 ${findPath('옥동식 서초점').folders.size}개`);

// 폴더 이름에 못 쓰는 글자를 걸러낸다
call({
  sheetName: '2026-09', headers: HEADERS,
  row: ['2026-09-06 09:00', '황지민', 'A/B*점', '', '', '조치 완료'],
  media: [{ column: 5, filename: 'x.jpg', mimeType: 'image/jpeg',
            storeName: 'A/B*점', dateText: '2026-09-06', data: 'DDD' }],
});
check('폴더 이름에 못 쓰는 글자를 걸러낸다',
      [...env.driveTree.folders.keys()].some((n) => n === 'A B 점'),
      [...env.driveTree.folders.keys()].join(' | '));

// 첨부 종류 조회 — 영상인지 알 수 있어야 재생할 수 있다
const videoId = videoDir.files[0].id;
const photoId = photoDir.files[0].id;
result = call({ drive: 'info', ids: [videoId, photoId] });
check('첨부 종류를 알려 준다', result.ok === true);
check('영상을 영상으로 알려 준다',
      (result.files.find((f) => f.id === videoId) || {}).isVideo === true);
check('사진을 영상으로 잘못 보지 않는다',
      (result.files.find((f) => f.id === photoId) || {}).isVideo === false);

// 수정할 때 기존 첨부를 지키고 새 것만 덧붙인다
const NL = String.fromCharCode(10);
const splitLines = (cell) => String(cell).split(NL).filter(Boolean);
const MEDIA_HEADERS = ['작성일시', '작성자', '매장명', '현장 사진', '상태'];
result = call({
  sheetName: '2026-10', headers: MEDIA_HEADERS,
  row: ['2026-10-01 09:00', '황지민', '옥동식 서초점', '', '조치 진행 중'],
  media: [{ column: 4, filename: '첫사진.jpg', mimeType: 'image/jpeg',
            storeName: '옥동식 서초점', dateText: '2026-10-01', data: 'AAA' }],
});
const mediaRow = result.row;
result = call({ reports: 'pull', sheetName: '2026-10' });
const mediaCol = result.headers.indexOf('현장 사진');
const firstLinks = splitLines(result.rows[0].cells[mediaCol]);
check('첫 첨부가 칸에 적힌다', firstLinks.length === 1, `${firstLinks.length}개`);

// 앱은 기존 링크를 그대로 다시 적고, 새 것만 media 로 보낸다
const keptCell = firstLinks.join(NL);
result = call({
  reports: 'update', sheetName: '2026-10', row: mediaRow, headers: MEDIA_HEADERS,
  row_values: ['2026-10-01 09:00', '황지민', '옥동식 서초점', keptCell, '조치 완료'],
  media: [{ column: 4, filename: '추가영상.mp4', mimeType: 'video/mp4',
            storeName: '옥동식 서초점', dateText: '2026-10-01', data: 'BBB' }],
});
check('첨부를 더하며 수정할 수 있다', result.ok === true, result.error || '');
result = call({ reports: 'pull', sheetName: '2026-10' });
const afterLinks = splitLines(result.rows[0].cells[mediaCol]);
check('기존 첨부가 지워지지 않는다', afterLinks.includes(firstLinks[0]),
      `${afterLinks.length}개`);
check('새 첨부가 덧붙는다', afterLinks.length === 2, `${afterLinks.length}개`);
check('수정해도 줄이 늘지 않는다', result.rows.length === 1);

// 기존 첨부를 뺀 채로 저장하면 그것만 빠진다
result = call({
  reports: 'update', sheetName: '2026-10', row: mediaRow, headers: MEDIA_HEADERS,
  row_values: ['2026-10-01 09:00', '황지민', '옥동식 서초점', afterLinks[1], '조치 완료'],
});
result = call({ reports: 'pull', sheetName: '2026-10' });
const finalLinks = splitLines(result.rows[0].cells[mediaCol]);
check('뺀 첨부만 빠진다', finalLinks.length === 1 && finalLinks[0] === afterLinks[1],
      `${finalLinks.length}개`);

// ────────────────────────────────────────────────────────────────────
// 항목이 바뀌어도 표는 **하나**다 (v3.26)
//
// 예전에는 항목이 달라지면 탭 아래에 새 항목 줄을 만들었다. 항목을 하나만
// 더하거나 순서만 바꿔도 한 탭에 표가 여러 개 생겼다(실제로 그렇게 보였다).
// 이제 항목 **이름**으로 열을 맞춰 적는다. 새 항목은 제자리에 열이 생기고,
// 없어진 항목의 열은 옛 기록 보존을 위해 남는다.
// ────────────────────────────────────────────────────────────────────
const H1 = ['작성일시', '작성자', '식당명', '오류 코드', '상태'];
const H2 = ['작성일시', '작성자', '식당명', '오류 코드', '조치 내용', '상태'];  // 항목 추가
const H3 = ['작성일시', '작성자', '오류 코드', '식당명', '조치 내용', '상태'];  // 순서만 이동

call({ sheetName: '2099-01', headers: H1,
       row: ['2099-01-05 10:00', '김현장', '옥동식', 'E-1', '조치 완료'] });
call({ sheetName: '2099-01', headers: H1,
       row: ['2099-01-06 10:00', '김현장', '미트로', 'E-2', '조치 완료'] });

const tab = ss.getSheetByName('2099-01');
const headerRowsOf = (sheet) => {
  const rows = [];
  for (let r = 1; r <= sheet.getLastRow(); r += 1) {
    if (String(sheet.getRange(r, 1).getValue() || '').trim() === '작성일시') rows.push(r);
  }
  return rows;
};
const headerOf = (sheet) => {
  const line = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map((v) => String(v || '').trim());
  while (line.length && !line[line.length - 1]) line.pop();
  return line;
};
check('같은 항목이면 이어 붙인다', tab.getLastRow() === 4, `${tab.getLastRow()}행`);
// 새 달 탭은 앞 달 탭의 열 차례를 따른다 (v3.50) — 이 가짜 시트에는 앞선 시험의 달 탭이 있어 그 배치로 시작한다
const before1 = headerOf(tab);
check('항목 줄은 2행이다',
      tab.getRange(2, 1, 1, 1).getValues()[0][0] === '작성일시');

// 항목을 하나 더한 채로 올린다 → 표는 그대로 하나, **맨 오른쪽에 열이 붙는다** (v3.50 — 가운데에 끼우면 뒤 열이 밀린다)
const moved = call({ sheetName: '2099-01', headers: H2,
                     row: ['2099-01-07 10:00', '김현장', '한솔', 'E-3', '패드 교체', '모니터링'] });
check('탭을 새로 만들지 않는다', !ss.getSheetByName('2099-01 (2)'),
      ss.getSheets().map((x) => x.getName()).join(' | '));
check('응답의 탭 이름이 그대로다', moved.sheetName === '2099-01', String(moved.sheetName));
check('항목 줄은 여전히 하나다', headerRowsOf(tab).length === 1,
      headerRowsOf(tab).join(', '));
const after1 = headerOf(tab);
check('★ 새 항목은 맨 오른쪽에 붙고 있던 열은 그대로다',
      after1.join('|') === [...before1, '조치 내용'].join('|'), `${before1.join('|')} → ${after1.join('|')}`);
const stateCol = headerOf(tab).indexOf('상태') + 1;
check('옛 줄의 상태 값이 상태 열로 함께 옮겨진다',
      tab.getRange(3, stateCol).getValue() === '조치 완료',
      String(tab.getRange(3, stateCol).getValue()));
check('옛 줄의 새 항목 칸은 비어 있다',
      String(tab.getRange(3, headerOf(tab).indexOf('조치 내용') + 1).getValue() || '') === '');
check('새 줄은 새 항목 칸이 채워진다',
      tab.getRange(5, headerOf(tab).indexOf('조치 내용') + 1).getValue() === '패드 교체');

// 항목 **순서만** 바꿔 올리면 시트는 그대로 두고 값만 이름에 맞춰 적는다
call({ sheetName: '2099-01', headers: H3,
       row: ['2099-01-08 10:00', '김현장', 'E-4', '옥동식', '점검', '조치 완료'] });
check('순서 이동은 항목 줄을 만들지 않는다', headerRowsOf(tab).length === 1,
      headerRowsOf(tab).join(', '));
check('순서 이동은 시트 열 배치를 바꾸지 않는다',
      headerOf(tab).join('|') === after1.join('|'), headerOf(tab).join('|'));
check('값은 이름에 맞는 열로 들어간다',
      tab.getRange(6, headerOf(tab).indexOf('오류 코드') + 1).getValue() === 'E-4'
      && tab.getRange(6, headerOf(tab).indexOf('식당명') + 1).getValue() === '옥동식',
      `${tab.getRange(6, headerOf(tab).indexOf('오류 코드') + 1).getValue()} · ${tab.getRange(6, headerOf(tab).indexOf('식당명') + 1).getValue()}`);

// 읽으면 모든 줄이 같은 항목으로 온다
let read = call({ reports: 'pull', sheetName: '2099-01' });
check('네 줄이 모두 읽힌다', (read.rows || []).length === 4,
      `${(read.rows || []).length}줄`);
check('모든 줄의 항목이 하나로 같다',
      read.rows.every((r) => (r.headers || []).join('|') === after1.join('|')));
check('항목 줄은 자료로 읽지 않는다',
      read.rows.every((r) => r.cells[0] !== '작성일시'));

// 상태 변경도 합쳐진 항목 기준으로 제 칸에 적힌다
const newRow = read.rows[read.rows.length - 1];
const st = call({ reports: 'status', sheetName: '2099-01',
                  row: newRow.row, status: '교체 예정' });
check('상태를 합쳐진 항목 기준으로 적는다', st.ok === true && st.column === stateCol,
      `열 ${st.column} (기대 ${stateCol})`);
check('시트에 실제로 적혔다',
      tab.getRange(newRow.row, stateCol).getDisplayValues()[0][0] === '교체 예정',
      tab.getRange(newRow.row, stateCol).getDisplayValues()[0][0]);

// 월 목록은 여전히 한 달 하나
const months = call({ reports: 'months' }).months || [];
check('월 목록에 갈라진 탭이 없다', !months.some((m) => /\(\d+\)/.test(m)),
      months.join(' | '));

// ── 예전 판이 갈라 놓은 탭은 다음 업로드 때 표 하나로 합쳐진다 (자가 치유)
const splitTab = ss.insertSheet('2099-02');
splitTab.getRange(2, 1, 1, H1.length).setValues([H1]);
splitTab.getRange(3, 1, 1, H1.length).setValues(
  [['2099-02-01 09:00', 'ben', '옥동식', 'E-9', '조치 완료']]);
// 한 줄 띄우고 두 번째 항목 묶음 (옛 동작 그대로 흉내)
splitTab.getRange(5, 1, 1, H2.length).setValues([H2]);
splitTab.getRange(6, 1, 1, H2.length).setValues(
  [['2099-02-02 09:00', 'ben', '미트로', 'E-10',
    'https://drive.google.com/file/d/abc123abc123abc123abc/view', '모니터링']]);

call({ sheetName: '2099-02', headers: H2,
       row: ['2099-02-03 09:00', 'ben', '한솔', 'E-11', '점검', '조치 완료'] });
check('갈라졌던 탭의 항목 줄이 하나로 합쳐진다', headerRowsOf(splitTab).length === 1,
      headerRowsOf(splitTab).join(', '));
check('합쳐진 항목은 최신 순서를 따른다',
      headerOf(splitTab).join('|') === H2.join('|'), headerOf(splitTab).join('|'));
check('여백 줄 없이 이어 붙는다', splitTab.getLastRow() === 5, `${splitTab.getLastRow()}행`);
check('옛 줄 값이 이름 기준으로 옮겨진다',
      splitTab.getRange(3, headerOf(splitTab).indexOf('오류 코드') + 1).getValue() === 'E-9'
      && splitTab.getRange(4, headerOf(splitTab).indexOf('오류 코드') + 1).getValue() === 'E-10');
check('옛 줄의 드라이브 주소가 살아 있고 다시 링크가 된다',
      String(splitTab.getRange(4, headerOf(splitTab).indexOf('조치 내용') + 1).getValue())
        .includes('drive.google.com')
      && splitTab.links.has(`4,${headerOf(splitTab).indexOf('조치 내용') + 1}`),
      String(splitTab.getRange(4, headerOf(splitTab).indexOf('조치 내용') + 1).getValue()).slice(0, 60));
const readSplitTab = call({ reports: 'pull', sheetName: '2099-02' });
check('합쳐진 뒤 세 줄이 모두 읽힌다', (readSplitTab.rows || []).length === 3,
      `${(readSplitTab.rows || []).length}줄`);

// ────────────────────────────────────────────────────────────────────
// 가이드 단계 사진 — 드라이브 저장 + 시트로 공유 (v3.11)
// ────────────────────────────────────────────────────────────────────
const photo = call({
  guides: 'media',
  categoryType: 'ERROR_CODE',
  title: 'E-104 그리퍼 온도 센서',
  files: [{ filename: 'step1.jpg', mimeType: 'image/jpeg', data: 'AAAA' }],
});
check('가이드 사진을 드라이브에 올린다', photo.ok === true && (photo.links || []).length === 1,
      JSON.stringify(photo).slice(0, 120));
const gdir = findPath('가이드', '오류 코드 가이드', 'E-104 그리퍼 온도 센서', '사진');
check('경로가 가이드 → 분류 → 제목 → 사진 이다', !!gdir,
      gdir ? gdir.path : [...env.driveTree.folders.keys()].join(' | '));
check('그 폴더에 파일이 들어 있다', !!gdir && gdir.files.length === 1,
      gdir ? `${gdir.files.length}개` : '없음');

// 사진 주소가 시트에 실리고 다시 읽힌다
call({ guides: 'push', items: [{
  id: 'g1', categoryType: 'ERROR_CODE', codeOrTitle: 'E-104 그리퍼 온도 센서',
  summary: '온도 편차', requiredTools: '육각 3mm', commands: [],
  steps: [
    { instruction: '커버 분리', expectedMetric: '', imageUrl: photo.links[0] },
    { instruction: '저항 측정', expectedMetric: '1.8~2.2 kΩ', imageUrl: '' },
  ],
  updatedAt: '2099-01-09 10:00',
}] });
const photoGuide = (call({ guides: 'pull' }).items || [])
  .find((g) => g.codeOrTitle === 'E-104 그리퍼 온도 센서');
check('가이드가 다시 읽힌다', !!photoGuide);
check('1단계 사진 주소가 살아 있다', !!photoGuide && photoGuide.steps[0].imageUrl === photo.links[0],
      back ? String(photoGuide.steps[0].imageUrl) : '없음');
check('사진 없는 단계는 비어 있다', !!photoGuide && !photoGuide.steps[1].imageUrl,
      back ? String(photoGuide.steps[1].imageUrl) : '');
check('단계 순서가 지켜진다',
      !!photoGuide && photoGuide.steps.map((x) => x.instruction).join(' / ') === '커버 분리 / 저항 측정',
      back ? photoGuide.steps.map((x) => x.instruction).join(' / ') : '');
// 기기 안에만 있는 사진(/media/...)은 시트에 적지 않는다 — 남이 열 수 없다
call({ guides: 'push', items: [{
  id: 'g2', categoryType: 'ERROR_CODE', codeOrTitle: 'E-200 기기 전용 사진',
  summary: '', requiredTools: '', commands: [],
  steps: [{ instruction: '한 단계', expectedMetric: '', imageUrl: '/media/local.jpg' }],
  updatedAt: '2099-01-09 11:00',
}] });
const local = (call({ guides: 'pull' }).items || [])
  .find((g) => g.codeOrTitle === 'E-200 기기 전용 사진');
check('기기 안 사진은 시트에 적지 않는다', !!local && !local.steps[0].imageUrl,
      local ? String(local.steps[0].imageUrl) : '가이드 없음');

// ────────────────────────────────────────────────────────────────────
// 첨부 사진이 **모든 사람 화면에 보이는가** (v3.13)
//
// 왜 이 검사가 있나 — 현장에서 리포트를 올리니 사진이 드라이브에는 들어갔는데
// 앱에서는 전부 액박이 떴다. 원인은 두 가지가 겹친 것이었다.
//   1. 공유 드라이브는 조직 정책으로 '링크가 있는 누구나' 를 막는다.
//      그런데 예전 코드는 setSharing 실패를 조용히 삼켰다.
//   2. drive.google.com/thumbnail 은 파일이 공개일 때만 그림을 준다.
//      (구글 로그인 쿠키가 다른 사이트의 <img> 요청에 붙지 않는다)
//   → 그래서 올린 본인 화면에서도 안 보였다.
// 이제 실패를 감추지 않고, 바이트를 직접 내려주는 길을 둔다.
// ────────────────────────────────────────────────────────────────────
const PHOTO_FIELDS = ['작성일시', '작성자', '식당명', '증상', '현장 사진'];
const NEWLINE = String.fromCharCode(10);   // .gs 가 칸 안에서 줄을 잇는 글자
const shot = (name) => ({ filename: name, mimeType: 'image/jpeg',
                          data: 'AAAABBBB', column: 5,
                          storeName: '흥부골', dateText: '2099-03-01' });

// ── 링크 공개가 되는 현장 (개인 드라이브) ────────────────────────────
env.blockSharing = false;
const okShare = call({ sheetName: '2099-03', headers: PHOTO_FIELDS,
  row: ['2099-03-01 10:00', 'ben', '흥부골', '현장 테스트', ''],
  media: [shot('a.jpg'), shot('b.jpg')] });
check('사진 2장이 올라간다', okShare.media === 2, `${okShare.media}장`);
check('공개로 만들지 못한 사진이 없다', okShare.mediaPrivate === 0,
      `비공개 ${okShare.mediaPrivate}장`);

const photoTab = ss.getSheetByName('2099-03');
// 사진 칸은 이름으로 찾는다 — 새 달 탭은 앞 달 탭 배치를 따라 열 번호가 앱 순서와 다를 수 있다 (v3.50)
const photoCol = photoTab.getRange(2, 1, 1, photoTab.getLastColumn()).getValues()[0]
  .map((v) => String(v || '').trim()).indexOf('현장 사진') + 1;
const photoCell = String(photoTab.getRange(okShare.row, photoCol).getValue() || '');
check('첨부 칸에 주소 2개가 적힌다', photoCell.split(NEWLINE).length === 2,
      photoCell.replace(/\n/g, ' | '));

// 여기가 핵심 — 검은 글씨가 아니라 **누를 수 있는 파란 링크**여야 한다
const cellLinks = photoTab.links.get(`${okShare.row},${photoCol}`) || [];
check('첨부 칸이 눌러서 열 수 있는 링크다', cellLinks.length === 2,
      `링크 ${cellLinks.length}개`);
check('링크 주소가 드라이브 주소다',
      cellLinks.every((l) => String(l.url).indexOf('drive.google.com') >= 0),
      cellLinks.map((l) => l.url).join(' | '));
check('링크가 줄마다 따로 걸린다',
      cellLinks.length === 2 && cellLinks[0].end < cellLinks[1].start,
      JSON.stringify(cellLinks.map((l) => [l.start, l.end])));

// ── 링크 공개가 막힌 현장 (공유 드라이브 정책) ───────────────────────
env.blockSharing = true;
const blocked = call({ sheetName: '2099-03', headers: PHOTO_FIELDS,
  row: ['2099-03-02 10:00', 'ben', '흥부골', '정책 막힘', ''],
  media: [shot('c.jpg')] });
check('공개가 막혀도 사진은 올라간다', blocked.media === 1, `${blocked.media}장`);
check('공개 실패를 감추지 않고 알려 준다', blocked.mediaPrivate === 1,
      `비공개 ${blocked.mediaPrivate}장 (예전에는 0 으로 조용히 넘어갔다)`);

// 비공개 파일도 앱은 볼 수 있어야 한다 — 바이트를 직접 받는 길
const blockedCell = String(photoTab.getRange(blocked.row, photoCol).getValue() || '');
const blockedId = (blockedCell.match(/\/d\/([-\w]+)/) || [])[1];
check('막힌 사진의 파일 id 를 주소에서 뽑을 수 있다', !!blockedId, blockedCell);

const bytes = call({ drive: 'bytes', ids: [blockedId], size: 'thumb' });
const got = (bytes.files || [])[0];
check('비공개 사진도 바이트로 내려받을 수 있다',
      bytes.ok === true && got && !!got.data,
      JSON.stringify(bytes).slice(0, 140));
check('내려받은 것에 종류가 함께 온다', got && !!got.mimeType, got && got.mimeType);

const full = call({ drive: 'bytes', ids: [blockedId], size: 'full' });
check('크게 보기용 원본도 내려받는다', !!(full.files || [])[0].data,
      JSON.stringify(full.files[0]).slice(0, 120));

check('없는 파일을 물어도 터지지 않는다',
      call({ drive: 'bytes', ids: ['없는id'] }).ok === true);
check('한 번에 너무 많이 달라고 해도 잘라서 준다',
      (call({ drive: 'bytes', ids: new Array(40).fill(blockedId) }).files || []).length <= 12);

// ── 이미 올라간 사진 되살리기 ────────────────────────────────────────
env.blockSharing = true;
const cannot = call({ drive: 'repair', limit: 200 });
check('복구가 살펴본 파일 수를 알려 준다', cannot.checked > 0, `${cannot.checked}개`);
check('정책으로 막히면 못 바꿨다고 정직하게 말한다', cannot.failed > 0,
      `바꿈 ${cannot.fixed} · 못 바꿈 ${cannot.failed}`);

env.blockSharing = false;
// 사진 · 동영상 폴더 밖 (시트 백업 · 설치 APK · 회사 파일) 과 사진 · 영상이 아닌 것은 건드리지 않는다 (v3.45.1)
const keepPrivate = (() => {
  const root = env.driveTree;
  const at = (...names) => names.reduce((f, n) => {
    const got = f.getFoldersByName(n);
    return got.hasNext() ? got.next() : f.createFolder(n);
  }, root);
  const blob = (name, mime) => ({ name, mime, getName: () => name, getContentType: () => mime, getBytes: () => [1] });
  return [
    at('시트 백업').createFile(blob('백업 사본', 'application/vnd.google-apps.spreadsheet')),
    at('시트 백업', '사진').createFile(blob('백업 속 사진.jpg', 'image/jpeg')),
    at('앱 설치 파일').createFile(blob('현장포털.apk', 'application/vnd.android.package-archive')),
    at('회사 자료').createFile(blob('계약서.jpg', 'image/jpeg')),
    at('옥동식 서초점', '2026-09-02', '사진').createFile(blob('메모.pdf', 'application/pdf')),
  ];
})();
const canFix = call({ drive: 'repair', limit: 200 });
check('사진 공개 복구는 사진 · 동영상 폴더의 사진 · 영상만 — 백업 · APK · 회사 파일 · 문서는 그대로 비공개',
      keepPrivate.every((f) => f.getSharingAccess() === 'private'),
      keepPrivate.map((f) => `${f.getName()}=${f.getSharingAccess()}`).join(' · '));
// 검사용으로 넣은 파일은 치운다 — 아래 설치 APK 검사는 그 폴더에 파일이 하나뿐인지 본다
(function tidy(folder) {
  folder.files = folder.files.filter((f) => !keepPrivate.includes(f));
  for (const sub of folder.folders.values()) tidy(sub);
})(env.driveTree);
check('정책이 풀리면 예전 사진을 공개로 바꾼다', canFix.fixed > 0,
      `바꿈 ${canFix.fixed} · 못 바꿈 ${canFix.failed}`);
check('두 번째 복구는 이미 공개인 것을 건드리지 않는다',
      call({ drive: 'repair', limit: 200 }).fixed === 0);

// ────────────────────────────────────────────────────────────────────
// 앱 버전 탭 — 빌드 자동화가 적고, 태블릿이 읽는다 (v3.16)
// ────────────────────────────────────────────────────────────────────
const noTab = call({ release: 'latest' });
check('앱 버전 탭이 없으면 빈 버전을 돌려준다 (오류 아님)', noTab.ok === true && noTab.version === '',
      JSON.stringify(noTab));

const pub1 = call({ release: 'publish', version: '3.16.0', build: '29',
                    url: 'https://www.dropbox.com/scl/fi/abc/FieldPortal-v3.16.0.apk?rlkey=x&dl=1',
                    sizeMb: 4.83, notes: '동영상 첨부 · 업데이트 띠' });
check('빌드 자동화가 버전을 적을 수 있다', pub1.ok === true && pub1.version === '3.16.0',
      JSON.stringify(pub1));
const relTab = ss.getSheetByName('앱 버전');
check('앱 버전 탭이 생기고 머리줄이 있다', !!relTab
      && relTab.getRange(1, 1, 1, 7).getValues()[0].join('|') === gs.RELEASE_HEADER.join('|'));
check('링크 칸이 눌러서 열 수 있는 링크다', (relTab.links.get(`${pub1.row},4`) || []).length === 1);
check('공개 칸은 기본 Y 다', relTab.getRange(pub1.row, 7).getValue() === 'Y');

const bad = call({ release: 'publish', version: 'v3.16', url: 'http://x' });
check('버전·주소 모양이 틀리면 거절한다', bad.ok === false, JSON.stringify(bad));

let latest = call({ release: 'latest' });
check('가장 높은 버전 하나를 돌려준다', latest.version === '3.16.0' && latest.build === '29'
      && latest.url.indexOf('dl=1') > 0 && latest.sizeMb === 4.8,
      JSON.stringify(latest));

// 더 높은 버전을 올리고, 그 뒤 낮은 버전을 올려도 높은 것이 이긴다
call({ release: 'publish', version: '3.17.0', build: '31', url: 'https://dl.example/3.17.0.apk' });
call({ release: 'publish', version: '3.16.5', build: '30', url: 'https://dl.example/3.16.5.apk' });
latest = call({ release: 'latest' });
check('줄 순서가 아니라 버전 숫자로 고른다', latest.version === '3.17.0', latest.version);
check('3.9 보다 3.17 이 크다 (글자 비교가 아니다)',
      gs.compareVersions('3.17.0', '3.9.0') > 0 && gs.compareVersions('3.9.0', '3.17.0') < 0);

// 사람이 개입하는 지점 — 공개를 N 으로 바꾸면 그 버전 안내가 멈춘다
const rows = relTab.getLastRow();
for (let r = 2; r <= rows; r += 1) {
  if (relTab.getRange(r, 1).getValue() === '3.17.0') relTab.getRange(r, 7).setValue('N');
}
latest = call({ release: 'latest' });
check("공개 칸을 N 으로 바꾸면 그 버전은 건너뛴다", latest.version === '3.16.5', latest.version);
check("공개 칸이 비어 있으면 공개로 본다", gs.isReleasePublic('') === true
      && gs.isReleasePublic('아니오') === false && gs.isReleasePublic('X') === false);


// ═══════════════════════════════════════════════════════════════════
// 앱 설치 링크 — 사람에게 보내 주는 주소는 **버전이 바뀌어도 그대로**
// ═══════════════════════════════════════════════════════════════════
console.log('');
console.log('── 앱 설치 링크 (고정 주소)');

const noLink = call({ release: 'latest' });
check('아직 만든 적이 없으면 빈 주소다 (오류가 아니다)',
      noLink.ok === true && noLink.installUrl === '');

const first = call({ release: 'install', version: '3.20.0', build: '42',
                     url: 'https://www.dropbox.com/scl/fi/abc/FieldPortal.apk?dl=1' });
check('설치용 APK 를 드라이브에 올린다', first.ok === true, JSON.stringify(first));
check('사람에게 보내는 주소가 /file/d/<ID>/view 모양이다',
      first.installUrl === `https://drive.google.com/file/d/${first.fileId}/view?usp=drive_link`,
      first.installUrl);
// uc?export=download 는 APK 에 '바이러스 검사 불가' 화면을 한 번 끼운다.
check('바로 내려받는 주소는 안내 화면을 거치지 않는 그 주소다',
      first.downloadUrl === 'https://drive.usercontent.google.com/download'
        + `?id=${first.fileId}&export=download&confirm=t`, first.downloadUrl);
check('링크가 있는 누구나 볼 수 있게 만든다', first.shared === true);
check('처음 만든 것임을 알려 준다 (주소가 지금 정해졌다)',
      first.created === true && first.linkChanged === false);
check('Dropbox 주소에서 받아 온다',
      fetchCalls.length === 1 && /dl=1$/.test(fetchCalls[0].url));

const apkDir = findPath('앱 설치 파일');
check('<공유 드라이브>/앱 설치 파일/ 에 둔다', !!apkDir && apkDir.files.length === 1);
check('파일 이름이 사람이 알아볼 이름이다',
      apkDir.files[0].getName() === '현장포털-설치.apk', apkDir.files[0].getName());

const linkTab = ss.getSheetByName('앱 설치 링크');
check('시트 탭에 주소를 적어 둔다',
      !!linkTab && linkTab.getRange(2, 1).getValue() === first.installUrl);
check('그 칸이 눌러서 열 수 있는 파란 링크다',
      (linkTab.links.get('2,1') || []).some((l) => l.url === first.installUrl));
check('파일 ID 도 적어 둔다 (시트만 보고도 되찾을 수 있게)',
      linkTab.getRange(2, 3).getValue() === first.fileId);

// ── 두 번째 배포 — **주소가 바뀌면 안 된다** ────────────────────────
env.fetchAnswer = { code: 200, bytes: new Array(3_200_000).fill(9) };
const second = call({ release: 'install', version: '3.21.0', build: '43',
                      url: 'https://www.dropbox.com/scl/fi/xyz/FieldPortal2.apk?dl=1' });
check('다음 버전도 올라간다', second.ok === true, JSON.stringify(second));
check('★ 주소가 그대로다 — 예전에 보낸 링크가 새 APK 를 준다',
      second.fileId === first.fileId && second.installUrl === first.installUrl,
      `${first.installUrl} → ${second.installUrl}`);
check('내용만 갈아 끼운다 (파일을 새로 만들지 않는다)',
      second.replaced === true && driveUpdates.length === 1
      && driveUpdates[0].bytes === 3_200_000);
check('파일이 하나뿐이다 (버전마다 쌓이지 않는다)', apkDir.files.length === 1);
check('시트의 버전 칸이 새 버전으로 바뀐다',
      linkTab.getRange(2, 5).getValue() === '3.21.0');

// ── 태블릿이 [설정] 에서 그 주소를 읽는다 ───────────────────────────
latest = call({ release: 'latest' });
check('latest 응답에 설치 주소가 함께 온다',
      latest.installUrl === first.installUrl && latest.downloadUrl === first.downloadUrl);

// ── dl=0 을 주면 미리보기 HTML 몇 KB 가 APK 인 척 올라간다 ──────────
env.fetchAnswer = { code: 200, bytes: new Array(4200).fill(60) };
const tiny = call({ release: 'install', version: '3.22.0',
                    url: 'https://www.dropbox.com/scl/fi/xyz/FieldPortal2.apk?dl=0' });
check('APK 가 아니라 미리보기 페이지면 거절한다',
      tiny.ok === false && /너무 작습니다/.test(tiny.error), JSON.stringify(tiny));
check('거절했으면 주소도 건드리지 않는다',
      call({ release: 'latest' }).installUrl === first.installUrl);

// ── 받아오지 못하면 있는 주소를 지키고 이유를 말한다 ────────────────
env.fetchAnswer = { code: 404, bytes: null };
const gone = call({ release: 'install', version: '3.22.0',
                    url: 'https://www.dropbox.com/scl/fi/none.apk?dl=1' });
check('내려받기가 실패하면 이유를 말한다',
      gone.ok === false && /404/.test(gone.error), JSON.stringify(gone));
check('실패해도 예전 주소는 살아 있다',
      call({ release: 'latest' }).installUrl === first.installUrl);

// ── 갈아 끼우지 못하면(고급 서비스 꺼짐) 새로 만들고 **말해 준다** ──
env.fetchAnswer = { code: 200, bytes: new Array(3_000_000).fill(1) };
env.driveUpdateFails = true;
const remade = call({ release: 'install', version: '3.23.0',
                      url: 'https://www.dropbox.com/scl/fi/abc/FieldPortal3.apk?dl=1' });
env.driveUpdateFails = false;
check('갈아 끼우지 못하면 새로 만들어서라도 올린다', remade.ok === true, JSON.stringify(remade));
check('그때는 linkChanged 로 알려 준다 (예전에 보낸 주소가 옛 APK 를 준다)',
      remade.replaced === false && remade.linkChanged === true
      && remade.created === false && remade.fileId !== first.fileId);
check('바뀐 주소를 시트에 다시 적는다',
      linkTab.getRange(2, 1).getValue() === remade.installUrl);

// ── 시트 탭을 지워도 주소를 잃지 않는다 ─────────────────────────────
linkTab.clearContents();
check('스크립트 속성에 파일 ID 가 남아 있다',
      call({ release: 'latest' }).installUrl === remade.installUrl);

// ── url 없이 base64 로 직접 보내도 된다 (사람이 손으로 돌릴 때) ─────
const byData = call({ release: 'install', version: '3.24.0', data: 'x'.repeat(300000) });
check('base64 로 보내도 올라간다', byData.ok === true, JSON.stringify(byData));
check('그래도 같은 주소를 지킨다', byData.installUrl === remade.installUrl);
check('주소가 없으면 무엇이 잘못됐는지 말한다',
      call({ release: 'install', version: '3.25.0' }).error.indexOf('https') >= 0);


// ═══════════════════════════════════════════════════════════════════
// 차량 운행 일지 — 차량마다 탭 하나, 법인 차량 운행 일지 서식 그대로
// ═══════════════════════════════════════════════════════════════════
console.log('');
console.log('── 차량 운행 일지');

const emptyLog = call({ driving: 'pull' });
check('아직 아무것도 없으면 빈 목록이다 (오류가 아니다)',
      emptyLog.ok === true && emptyLog.rows.length === 0
      && emptyLog.options.depts.length === 0);

const pushed = call({
  driving: 'push',
  vehicleName: '스타리아 1호차',
  info: { model: '현대 스타리아 3밴', plate: '845누5868' },
  rows: [
    { id: 'd1', date: '2026-09-14', weekday: '월', dept: 'BS', driverName: '홍길동',
      odoBefore: 15000, odoAfter: 15300, distance: 300,
      fromPlace: '언주사무실', toPlace: '흥부골', note: '정기 점검' },
    { id: 'd2', date: '2026-09-15', weekday: '화', dept: 'BS', driverName: '홍길동',
      odoBefore: 15300, odoAfter: 15420, distance: 120,
      fromPlace: '흥부골', toPlace: '언주사무실', note: '' },
  ],
});
check('차량마다 · 해마다 탭이 하나 생긴다',
      pushed.ok === true && pushed.sheetName === '운행일지 2026 스타리아 1호차', pushed.sheetName);

const logTab = ss.getSheetByName('운행일지 2026 스타리아 1호차');
check('맨 위가 서식 제목이다',
      logTab.getRange(1, 1).getValue() === '법 인 차 량 운 행 일 지');
check('법인명 · 사업자등록번호가 서식대로 들어간다',
      logTab.getRange(2, 2).getValue() === '비욘드허니컴'
      && logTab.getRange(2, 5).getValue() === '697-86-01767');
check('①차종 ②자동차등록번호가 머리에 있다',
      logTab.getRange(3, 2).getValue() === '현대 스타리아 3밴'
      && logTab.getRange(3, 5).getValue() === '845누5868');
check('사업연도가 기록의 연도를 따른다',
      logTab.getRange(3, 8).getValue() === '2026-01-01 ~ 2026-12-31');
check('건수와 주행거리 합계를 적어 둔다',
      logTab.getRange(4, 2).getValue() === 2 && logTab.getRange(4, 7).getValue() === 420);
check('머리줄이 서식의 ③~⑩ 그대로다',
      logTab.getRange(5, 1).getValue() === '③사용일자'
      && logTab.getRange(5, 5).getValue() === '⑤주행 전 계기판의 거리(㎞)'
      && logTab.getRange(5, 7).getValue() === '⑦주행거리(㎞)'
      && logTab.getRange(5, 8).getValue() === '⑧출발지'
      && logTab.getRange(5, 10).getValue() === '⑩비고');
check('자료는 6행부터 쌓인다',
      logTab.getRange(6, 1).getValue() === '2026-09-14'
      && logTab.getRange(6, 3).getValue() === 'BS'
      && logTab.getRange(7, 1).getValue() === '2026-09-15');

// ⑦ 은 앱이 뭐라 보내든 시트에서 다시 뺀다 — ⑤⑥⑦ 이 어긋나 보이면 안 된다.
call({
  driving: 'push',
  vehicleName: '스타리아 1호차',
  info: { model: '현대 스타리아 3밴', plate: '845누5868' },
  rows: [{ id: 'd1', date: '2026-09-14', dept: 'BS', driverName: '홍길동',
           odoBefore: 15000, odoAfter: 15300, distance: 99999,
           fromPlace: '언주사무실', toPlace: '흥부골', note: '' }],
});
check('⑦주행거리는 시트가 ⑥−⑤ 로 다시 센다 (틀린 값이 와도)',
      logTab.getRange(6, 7).getValue() === 300, logTab.getRange(6, 7).getValue());
check('줄을 지우고 올리면 옛 줄이 남지 않는다',
      logTab.getRange(7, 1).getValue() === '');

// 다시 읽기
let pulled = call({ driving: 'pull', vehicleName: '스타리아 1호차' });
check('읽으면 차량 이름이 함께 온다',
      pulled.rows.length === 1 && pulled.rows[0].vehicleName === '스타리아 1호차');
check('기록 ID 로 같은 줄을 알아본다', pulled.rows[0].id === 'd1');
check('①차종 ②등록번호도 함께 읽힌다',
      pulled.info['스타리아 1호차'].model === '현대 스타리아 3밴'
      && pulled.info['스타리아 1호차'].plate === '845누5868');

// 시트가 날짜로 바꿔 담은 칸도 읽어야 한다 (사람이 손으로 고치면 그렇게 된다)
logTab.getRange(6, 1).setValue(new Date(2026, 8, 14));
pulled = call({ driving: 'pull', vehicleName: '스타리아 1호차' });
check('시트가 날짜로 바꾼 칸도 YYYY-MM-DD 로 읽는다',
      pulled.rows.length === 1 && pulled.rows[0].date === '2026-09-14',
      JSON.stringify(pulled.rows[0] || {}));

// 차량이 둘이면 탭도 둘
call({ driving: 'push', vehicleName: '스타리아 2호차', info: {},
       rows: [{ id: 'e1', date: '2026-09-14', odoBefore: 200, odoAfter: 260,
                fromPlace: '본사', toPlace: '공장', note: '' }] });
check('차량이 늘면 탭도 는다', !!ss.getSheetByName('운행일지 2026 스타리아 2호차'));
const both = call({ driving: 'pull' });
check('차량을 안 고르면 전부 읽는다', both.rows.length === 2);
check('한 차량만 고르면 그 차량만 읽는다',
      call({ driving: 'pull', vehicleName: '스타리아 2호차' }).rows.length === 1);
check('한 차량을 올려도 다른 차량 탭은 건드리지 않는다',
      ss.getSheetByName('운행일지 2026 스타리아 1호차').getRange(6, 1).getValue() !== '');

// 부서 · 장소 선택지
call({ driving: 'options', depts: ['BS', '연구소'], places: ['언주사무실', '흥부골'] });
const optTab = ss.getSheetByName('운행일지 항목');
check('선택지는 탭 하나에 함께 둔다 (팀 공통)',
      !!optTab && optTab.getRange(2, 1).getValue() === '구분'
      && optTab.getRange(3, 1).getValue() === '부서'
      && optTab.getRange(3, 2).getValue() === 'BS');
const opts = call({ driving: 'pull' }).options;
check('부서와 장소를 갈라서 돌려준다',
      opts.depts.join(',') === 'BS,연구소' && opts.places.join(',') === '언주사무실,흥부골');
call({ driving: 'options', depts: ['BS'], places: [] });
check('지운 선택지는 시트에서도 빠진다',
      call({ driving: 'pull' }).options.depts.join(',') === 'BS'
      && call({ driving: 'pull' }).options.places.length === 0);

check('차량 이름이 없으면 무엇이 잘못됐는지 말한다',
      call({ driving: 'push', rows: [] }).error.indexOf('차량') >= 0);
// 줄이 하나도 없으면 빈 탭을 새로 만들지 않는다 — 탭만 늘어난다.
check('기록이 없으면 빈 탭을 만들지 않는다',
      call({ driving: 'push', vehicleName: '1/2호차', info: {}, rows: [] })
        .sheets.length === 0 && !ss.getSheetByName('운행일지 2026 1 2호차'));
check('탭 이름에 못 쓰는 글자는 바꿔서 만든다',
      call({ driving: 'push', vehicleName: '1/2호차', info: {},
             rows: [{ id: 'z1', date: '2026-01-05', odoBefore: 1, odoAfter: 2 }] })
        .sheetName === '운행일지 2026 1 2호차');

// ── 해가 바뀌면 새 탭 ────────────────────────────────────────────────
call({
  driving: 'push',
  vehicleName: '스타리아 1호차',
  info: { model: '현대 스타리아 3밴', plate: '845누5868' },
  rows: [
    { id: 'd1', date: '2026-09-14', odoBefore: 15000, odoAfter: 15300,
      fromPlace: '언주사무실', toPlace: '흥부골', note: '' },
    { id: 'd9', date: '2027-01-03', odoBefore: 20000, odoAfter: 20150,
      fromPlace: '언주사무실', toPlace: '판교', note: '새해 첫 운행' },
  ],
});
check('★ 해가 바뀌면 새 탭에 쌓인다',
      !!ss.getSheetByName('운행일지 2027 스타리아 1호차'));
check('지난해 탭은 그대로 남는다',
      ss.getSheetByName('운행일지 2026 스타리아 1호차').getRange(6, 1).getValue() === '2026-09-14');
check('새해 탭에는 그 해 것만 있다',
      ss.getSheetByName('운행일지 2027 스타리아 1호차').getRange(6, 1).getValue() === '2027-01-03'
      && ss.getSheetByName('운행일지 2027 스타리아 1호차').getRange(7, 1).getValue() === '');
check('사업연도도 탭마다 그 해로 적힌다',
      ss.getSheetByName('운행일지 2027 스타리아 1호차').getRange(3, 8).getValue()
        === '2027-01-01 ~ 2027-12-31');
check('합계도 그 해 것만 센다',
      ss.getSheetByName('운행일지 2027 스타리아 1호차').getRange(4, 7).getValue() === 150);
check('①차종 ②등록번호는 해마다 같이 적힌다',
      ss.getSheetByName('운행일지 2027 스타리아 1호차').getRange(3, 5).getValue() === '845누5868');
check('읽을 때는 두 해가 함께 온다',
      call({ driving: 'pull', vehicleName: '스타리아 1호차' }).rows.length === 2);
check('해를 고르면 그 해만 읽는다',
      call({ driving: 'pull', vehicleName: '스타리아 1호차', year: '2027' }).rows.length === 1);

// 지난해 줄을 모두 지우고 올리면 그 해 탭도 비워져야 한다 (옛 줄이 남으면 안 된다)
call({
  driving: 'push', vehicleName: '스타리아 1호차',
  info: { model: '현대 스타리아 3밴', plate: '845누5868' },
  rows: [{ id: 'd9', date: '2027-01-03', odoBefore: 20000, odoAfter: 20150,
           fromPlace: '언주사무실', toPlace: '판교', note: '' }],
});
check('지난해 줄을 지우면 그 해 탭도 비워진다',
      ss.getSheetByName('운행일지 2026 스타리아 1호차').getRange(6, 1).getValue() === ''
      && ss.getSheetByName('운행일지 2026 스타리아 1호차').getRange(4, 2).getValue() === 0);

// 연도를 붙이기 전에 만들어진 탭도 읽어야 한다 (v3.21 에서 만든 것)
const legacy = ss.insertSheet('운행일지 옛차량');
legacy.getRange(5, 1, 1, 11).setValues([['③사용일자', '요일', '④부서', '성명',
  '⑤주행 전 계기판의 거리(㎞)', '⑥주행 후 계기판의 거리(㎞)', '⑦주행거리(㎞)',
  '⑧출발지', '⑨도착지', '⑩비고', '기록 ID']]);
legacy.getRange(6, 1, 1, 11).setValues([['2026-05-02', '토', 'BS', '홍길동',
  100, 180, 80, '가', '나', '', 'old1']]);
check('연도 없이 만든 옛 탭도 읽는다',
      call({ driving: 'pull', vehicleName: '옛차량' }).rows.length === 1);


// ═══════════════════════════════════════════════════════════════════
// 바뀐 시각 — 태블릿이 5분마다 이것만 묻는다
// ═══════════════════════════════════════════════════════════════════
console.log('');
console.log('── 내용이 마지막으로 바뀐 시각 (v3.49 — 서버가 스스로 적는 것은 세지 않는다)');
const OLD = '2000-01-01T00:00:00.000Z';
const c1 = call({ changed: true, device: '태블릿A' });
check('시각을 ISO 로 돌려준다', c1.ok === true && /^\d{4}-\d{2}-\d{2}T/.test(c1.changedAt), JSON.stringify(c1));
env.scriptProps.set('DATA_CHANGED_AT', OLD);
env.updatedAt = new Date(2026, 8, 14, 9, 5, 0);                     // 파일 시각은 바뀌어도
call({ changed: true, device: '태블릿B' });                          // 다른 기기가 묻기만 함 (기기 탭에 적힌다)
call({ inventory: 'pull' }); call({ reports: 'months' }); call({ ping: true });
call({ guides: 'pull' }); call({ driving: 'pull', vehicleName: '옛차량' });
check('묻기 · 받기로는 바뀌지 않는다 ([새 내용] 점이 늘 켜지던 원인)',
      call({ changed: true }).changedAt === OLD, call({ changed: true }).changedAt);
call({ driving: 'push', vehicleName: '시각검사차', info: {}, rows: [] });
const c2 = call({ changed: true });
check('내용을 올리면 바뀐다', c2.changedAt !== OLD, c2.changedAt);
env.scriptProps.set('DATA_CHANGED_AT', OLD);
call({ work: 'nope' });
check('실패한 요청으로는 바뀌지 않는다', call({ changed: true }).changedAt === OLD);
env.gs.onEdit({ range: { getSheet: () => ({ getName: () => '기기' }) } });
check('사람이 기기 탭을 고친 것은 내용이 아니다', call({ changed: true }).changedAt === OLD);
env.gs.onEdit({ range: { getSheet: () => ({ getName: () => '차량재고' }) } });
check('사람이 시트에서 고치면 바뀐다 (onEdit)', call({ changed: true }).changedAt !== OLD);
check('자료는 딸려 오지 않는다 (가벼운 물음 — 최소 버전만 함께)', Object.keys(c2).sort().join(',') === 'changedAt,minVersion,ok', Object.keys(c2).join(','));


// ═══════════════════════════════════════════════════════════════════
// 탭 순서 — 사람이 정한 자리를 스크립트가 지킨다
// ═══════════════════════════════════════════════════════════════════
console.log('');
console.log('── 탭 순서 고정');
const order = () => ss.getSheets().map((s) => s.getName());
// 지금까지의 검사로 탭이 여럿 생겼다. 아무 요청이든 한 번 지나가면 정렬된다.
call({ fields: 'pull' });
const o1 = order();
check('리포트 월 탭이 맨 앞 · 최근 달이 첫 탭',
      /^\d{4}-\d{2}$/.test(o1[0]) && o1.filter((n) => /^\d{4}-\d{2}$/.test(n)).join(',')
        === o1.filter((n) => /^\d{4}-\d{2}$/.test(n)).sort().reverse().join(','), o1.join(' · '));
const gi = o1.indexOf('오류 코드 가이드');
check('가이드 셋이 월 탭 다음에 정해진 차례로',
      gi > 0 && o1[gi + 1] === '하드웨어 교체 SOP' && o1[gi + 2] === 'SW·명령어'
      && o1.slice(0, gi).every((n) => /^\d{4}-\d{2}$/.test(n)), o1.join(' · '));
// 가짜 시트에 없는 탭은 건너뛰고, 있는 것들끼리의 앞뒤만 본다.
const tail = ['차량재고', '운행일지 20', '운행일지 항목', '리포트 항목', '앱 설치 링크', '앱 버전']
  .map((n) => o1.findIndex((x) => x.startsWith(n))).filter((i) => i >= 0);
check('차량재고 → 운행일지 → 운행일지 항목 · 리포트 항목 · 앱 설치 링크 · 앱 버전 순',
      tail.length >= 3 && tail.every((v, i) => i === 0 || v > tail[i - 1]), o1.join(' · '));
const drv = o1.filter((n) => /^운행일지 \d{4} /.test(n));
check('운행일지는 새 해가 앞', drv.length >= 2 && drv[0].includes(' 2027 ') && drv[drv.length - 1].includes(' 2026 '), drv.join(' · '));

// 사람이 손으로 뒤섭어 놓았다 — 다음 요청 때 제자리로
ss._shuffle([...o1].reverse());
check('뒤섭인 상태다', order()[0] !== o1[0]);
call({ fields: 'pull' });
check('★ 손으로 옮겨도 다음 요청 때 제자리로 돌아온다', order().join(',') === o1.join(','), order().join(' · '));

// 새 달 탭은 만들 때부터 맨 앞
call({ sheetName: '2027-03', headers: ['작성일시', '작성자', '항목'], row: ['2027-03-01 09:00', '홍길동', 'x'] });
// 앞의 검사들이 2099 년 탭을 만들어 두었으므로 "맨 앞" 은 곧 "최근 달 차례의 제자리" 다.
const monthsNow = () => order().filter((n) => /^\d{4}-\d{2}$/.test(n));
check('새 달 탭이 월 탭 무리 안 제자리에 생긴다 (더 최근 달 바로 뒤)',
      order().indexOf('2027-03') === monthsNow().filter((m) => m > '2027-03').length
      && monthsNow().join(',') === [...monthsNow()].sort().reverse().join(','), order().slice(0, 4).join(' · '));
const settled = order();
ss._shuffle([...settled].reverse());
call({ changed: true });
check('5분마다 오는 가벼운 물음(changed)은 탭을 건드리지 않는다', order().join(',') !== settled.join(','));
call({ fields: 'pull' });
check('그 다음 요청이 다시 맞춘다', order().join(',') === settled.join(','));


// ═══════════════════════════════════════════════════════════════════
// 차량재고 — 분류 열 · 줄 순서 · 옛 배치 읽기 · 옛 앱이 올려도 분류를 지킨다
// ═══════════════════════════════════════════════════════════════════
console.log('');
console.log('── 차량재고 분류 · 순서');
const invTab = () => ss.getSheetByName('차량재고');
const invRows = () => { const sh = invTab(); const n = sh.getLastRow(); return n < 3 ? [] : sh.getRange(3, 1, n - 2, sh.getLastColumn()).getValues(); };
call({ inventory: 'push', vehicles: ['1호차', '2호차'], items: [
  { vehicleName: '1호차', partName: 'C to C 2m', category: '케이블', quantity: 0, minQuantity: 1 },
  { vehicleName: '2호차', partName: 'C to C 2m', category: '케이블', quantity: 2, minQuantity: 1 },
  { vehicleName: '1호차', partName: 'C to C 1m', category: '케이블', quantity: 3, minQuantity: 2 },
  { vehicleName: '2호차', partName: 'C to C 1m', category: '케이블', quantity: 1, minQuantity: 2 },
  { vehicleName: '1호차', partName: '진공 패드', category: '', quantity: 3, minQuantity: 2 },
  { vehicleName: '2호차', partName: '진공 패드', category: '', quantity: 3, minQuantity: 2 },
] });
check('머리줄이 부품명 · 분류 · 최소보유 · 차량… 이다',
      JSON.stringify(invTab().getRange(2, 1, 1, 5).getValues()[0]) === JSON.stringify(['부품명', '분류', '최소보유', '1호차', '2호차']));
check('줄 순서가 올린 순서 그대로다 (이름순으로 바꾸지 않는다)',
      invRows().map((r) => r[0]).join(',') === 'C to C 2m,C to C 1m,진공 패드', invRows().map((r) => r[0]).join(','));
check('분류가 적힌다', invRows()[0][1] === '케이블' && invRows()[2][1] === '');
const invPull = call({ inventory: 'pull' });
check('읽을 때 분류가 함께 온다 · 줄 순서 그대로',
      invPull.items[0].partName === 'C to C 2m' && invPull.items[0].category === '케이블'
      && invPull.items[invPull.items.length - 1].partName === '진공 패드' && invPull.items[invPull.items.length - 1].category === '');

// 예전 앱(분류를 모른다)이 올린다 — 분류와 순서를 지켜야 한다
call({ inventory: 'push', vehicles: ['1호차', '2호차'], items: [
  { vehicleName: '1호차', partName: 'C to C 1m', quantity: 5, minQuantity: 2 },
  { vehicleName: '1호차', partName: 'C to C 2m', quantity: 0, minQuantity: 1 },
  { vehicleName: '1호차', partName: '진공 패드', quantity: 3, minQuantity: 2 },
  { vehicleName: '1호차', partName: '새 부품', quantity: 1, minQuantity: 0 },
] });
check('★ 옛 앱이 올려도 분류가 지워지지 않는다', invRows()[0][1] === '케이블' && invRows()[1][1] === '케이블');
check('★ 옛 앱이 올려도 줄 순서가 흐트러지지 않는다 · 새 부품은 뒤에',
      invRows().map((r) => r[0]).join(',') === 'C to C 2m,C to C 1m,진공 패드,새 부품', invRows().map((r) => r[0]).join(','));
check('수량은 옛 앱 것이 반영된다', invRows()[1][3] === 5);

// 옛 배치(분류 열 없음) 탭도 읽는다
const legacyInv = ss.insertSheet('차량재고 옛것');
legacyInv.getRange(2, 1, 1, 3).setValues([['부품명', '최소보유', '1호차']]);
legacyInv.getRange(3, 1, 1, 3).setValues([['베어링', 2, 4]]);
const legacyRead = gs.readInventory(legacyInv);
check('옛 배치(분류 열 없음)도 읽는다', legacyRead.vehicles.join(',') === '1호차'
      && legacyRead.items[0].partName === '베어링' && legacyRead.items[0].minQuantity === 2
      && legacyRead.items[0].quantity === 4 && legacyRead.items[0].category === '');

// 수량 한 칸 고치기가 새 배치에서도 맞는 열을 찾는다
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '2호차', partName: 'C to C 1m', quantity: 9 }] });
check('수량 고치기가 차량 열을 바로 찾는다 (분류 열을 차량으로 착각하지 않는다)', invRows()[1][4] === 9
      && invTab().getRange(2, 2).getValue() === '분류');
const rowsBefore = invRows().length;
const colsBefore = invTab().getLastColumn();
call({ inventory: 'qty', ops: [
  { type: 'quantity', vehicleName: '1호차', partName: '지워진 부품', quantity: 2 },
  { type: 'quantity', vehicleName: '지워진 차량', partName: 'C to C 1m', quantity: 5 },
] });
check('지워진 품목·차량의 늦은 [+] 는 줄·열을 되살리지 않는다',
      invRows().length === rowsBefore && invTab().getLastColumn() === colsBefore
      && !invRows().some((r) => r[0] === '지워진 부품'));

{ // 운영 검사는 이 블록 안에서만 이름을 쓴다
// ─────────────────────────────────────────────── 운영 (v3.30) — 백업 · 변경기록 · 휴지통 · 기기 · 오류
console.log('── 운영: 매일 백업');
const today = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const todayText = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
env.scriptProps.delete('LAST_BACKUP_DAY');
const backupDir = () => findPath('시트 백업');
// 30일 지난 옛 백업 하나를 미리 둔다 — 휴지통으로 가야 한다
call({ changed: true });
const oldBackup = backupDir().createFile({ name: '테스트 시트 백업 2000-01-01', mime: 'x', getBytes: () => [] });
env.scriptProps.delete('LAST_BACKUP_DAY');
call({ changed: true, device: '검사기기', app: '3.30.0', pending: 2 });
const backups = backupDir().files.filter((f) => f.name === `테스트 시트 백업 ${todayText}`);
check('5분 물음이 하루 한 번 스프레드시트를 복사해 둔다', backups.length >= 1, backupDir().files.map((f) => f.name).join(' | '));
call({ changed: true });
check('같은 날 두 번은 복사하지 않는다',
      backupDir().files.filter((f) => f.name === `테스트 시트 백업 ${todayText}` && !f.trashed).length === backups.length);
check('30일 지난 백업은 휴지통으로 (드라이브 휴지통에서 30일 더 되살릴 수 있다)', oldBackup.trashed === true);
// 다른 요청이 공용 잠금을 쥐고 있어도 백업은 한다 — 백업이 잠금을 쥐면 그동안 저장이 실패한다 (v3.47)
env.scriptProps.delete('LAST_BACKUP_DAY');
for (const f of backupDir().files) f.trashed = true;
env.lockBusy = true;
call({ changed: true });
env.lockBusy = false;
check('백업은 공용 잠금 없이 한다 (저장을 막지 않는다)',
      backupDir().files.some((f) => f.name === `테스트 시트 백업 ${todayText}` && !f.trashed));
check('백업 중 표시는 끝나면 지운다', !env.scriptProps.has('BACKUP_RUNNING_AT'));

console.log('── 운영: 기기 탭 · 최소 버전');
const devTab = () => ss.getSheetByName('기기');
const devRow = (name) => {
  const t = devTab(); const n = t.getLastRow();
  for (let r = 3; r <= n; r += 1) if (t.getRange(r, 1).getValue() === name) return t.getRange(r, 1, 1, 5).getValues()[0];
  return null;
};
check('5분 물음에 실린 기기 이름 · 버전 · 올리지 못한 건수가 기기 탭에 적힌다',
      devRow('검사기기') && devRow('검사기기')[1] === '3.30.0' && devRow('검사기기')[3] === 2,
      JSON.stringify(devRow('검사기기')));
check('최소 버전 칸이 비어 있으면 최소 버전도 빈 값', call({ changed: true }).minVersion === '');
devTab().getRange(1, 2).setValue('3.31.0');
check('기기 탭 B1 의 최소 버전을 5분 물음과 새 버전 물음이 함께 돌려준다',
      call({ changed: true }).minVersion === '3.31.0' && call({ release: 'latest' }).minVersion === '3.31.0');
devTab().getRange(1, 2).setValue('');

console.log('── 운영: 리포트 변경기록 · 휴지통 · 줄 확인');
const H = ['작성일시', '작성자', '매장명', '증상 요약', '조치 내용', '상태'];
const logTab = () => ss.getSheetByName('변경기록');
const logRows = () => { const t = logTab(); const n = t.getLastRow(); return n < 3 ? [] : t.getRange(3, 1, n - 2, 6).getValues(); };
call({ sheetName: '2099-07', headers: H, row: ['2099-07-01 09:00', '가', '첫째점', '소음', '조치1', '조치 진행 중'], device: '김현장', app: '3.30.0' });
call({ sheetName: '2099-07', headers: H, row: ['2099-07-02 09:00', '가', '둘째점', '멈춤', '조치2', '조치 진행 중'], device: '김현장', app: '3.30.0' });
call({ sheetName: '2099-07', headers: H, row: ['2099-07-03 09:00', '가', '셋째점', '센서', '조치3', '조치 진행 중'], device: '김현장', app: '3.30.0' });
const last = logRows()[logRows().length - 1];
check('리포트를 올리면 변경기록에 시각 · 기기 · 버전 · 무엇이 한 줄', last && last[1] === '김현장' && last[2] === '3.30.0'
      && last[3] === '리포트 추가' && String(last[5]).includes('셋째점'), JSON.stringify(last));

const month = () => ss.getSheetByName('2099-07');
const storeAt = (r) => month().getRange(r, 3).getValue();
// 다른 기기가 첫째 줄(3행)을 지워 줄이 한 칸씩 올라갔다고 하자. 이 기기는 아직 '셋째점 = 5행' 으로 알고 있다.
call({ reports: 'delete', sheetName: '2099-07', row: 3, expect: { createdAt: '2099-07-01 09:00', store: '첫째점' }, device: '박사무' });
check('줄 확인과 함께 지우면 그 줄이 지워진다', storeAt(3) === '둘째점' && storeAt(4) === '셋째점');
let res = call({ reports: 'status', sheetName: '2099-07', row: 5, status: '조치 완료',
                 expect: { createdAt: '2099-07-03 09:00', store: '셋째점' }, device: '김현장' });
check('★ 줄이 올라가 옛 줄 번호(5행)로 와도 같은 리포트(4행)를 찾아 상태를 바꾼다',
      res.ok === true && res.row === 4 && month().getRange(4, 6).getValue() === '조치 완료', JSON.stringify(res));
res = call({ reports: 'delete', sheetName: '2099-07', row: 4, expect: { createdAt: '2099-07-09 09:00', store: '없는점' } });
check('★ 맞는 줄이 없으면 엉뚱한 줄을 지우지 않고 멈춘다 (conflict)',
      res.ok === false && res.conflict === true && storeAt(3) === '둘째점' && storeAt(4) === '셋째점', JSON.stringify(res));
check('상태 변경은 바뀌기 전 → 후로 기록된다', logRows().some((r) => r[3] === '상태' && r[5] === '조치 진행 중 → 조치 완료'));

const trashTab = () => ss.getSheetByName('휴지통');
let trash = call({ trash: 'list' });
check('지운 리포트는 휴지통에 통째로 남는다', trash.ok && trash.items.length >= 1 && trash.items[0].kind === '리포트'
      && trash.items[0].name.includes('첫째점') && trash.items[0].by === '박사무', JSON.stringify(trash.items[0]));
res = call({ trash: 'restore', row: trash.items[0].row, device: '박사무' });
check('휴지통에서 되살리면 그 달 탭에 다시 들어간다', res.ok === true
      && [3, 4, 5].some((r) => storeAt(r) === '첫째점'), JSON.stringify(res));
check('되살린 것은 되살림 칸에 적혀 다시 되살릴 수 없다',
      call({ trash: 'restore', row: trash.items[0].row }).ok === false && call({ trash: 'list' }).items[0].restored !== '');

console.log('── 리포트를 지우면 사진 · 영상도 드라이브 휴지통으로 · 되살리면 같이 (v3.38)');
{
  const up = (name, mime) => call({ media: 'finish', uploadId: `mdel-${name}`, total: 1, data: 'QUJD', filename: name,
                                    mimeType: mime, storeName: '삭제점', dateText: '2099-07-05' });
  const photo = up('지울사진.jpg', 'image/jpeg');
  const video = up('지울영상.mp4', 'video/mp4');
  const doc = env.driveTree.createFolder('문서').createFile('설명서.pdf', '내용', 'application/pdf');   // 사진 폴더 밖 파일
  const idOf = (url) => /\/file\/d\/([^/]+)/.exec(url)[1];
  const fileOf = (url) => env.allFiles.get(idOf(url));
  const HM = ['작성일시', '작성자', '매장명', '현장 사진', '상태'];
  call({ sheetName: '2099-08', headers: HM, row: ['2099-08-05 09:00', '가', '삭제점',
    [photo.url, video.url, doc.getUrl()].join(String.fromCharCode(10)), '조치 완료'] });
  const del = call({ reports: 'delete', sheetName: '2099-08', row: 3, expect: { createdAt: '2099-08-05 09:00', store: '삭제점' } });
  check('리포트를 지우면 그 사진 · 영상이 드라이브 휴지통으로 간다', del.ok && del.mediaTrashed === 2
        && fileOf(photo.url).isTrashed() && fileOf(video.url).isTrashed(), JSON.stringify(del));
  check('사진 · 동영상 폴더 밖의 파일(칸에 붙인 다른 문서)은 건드리지 않는다', !doc.isTrashed());
  const item = call({ trash: 'list' }).items.find((t) => t.kind === '리포트' && t.name.includes('삭제점'));
  const back = call({ trash: 'restore', row: item.row });
  check('휴지통에서 리포트를 되살리면 사진 · 영상도 꺼낸다 (링크가 산다)', back.ok && back.result.mediaRestored === 2
        && !fileOf(photo.url).isTrashed() && !fileOf(video.url).isTrashed(), JSON.stringify(back));
  check('변경기록에 몇 개를 드라이브 휴지통에 넣었는지 남는다',
        logRows().some((r) => r[3] === '리포트 삭제' && String(r[5]).includes('사진 · 영상 2개 드라이브 휴지통')));
}

console.log('── 가이드: 단계마다 사진 · 영상 여러 개 · 로봇별 항목 (v3.40)');
{
  const P1 = 'https://drive.google.com/file/d/AAAAAAAAAAAA1/view';
  const P2 = 'https://drive.google.com/file/d/AAAAAAAAAAAA2/view';
  const V1 = 'https://drive.google.com/file/d/AAAAAAAAAAAA3/view#video';
  const base = {
    id: 'gm-1', categoryType: 'HARDWARE_SOP', category: 'c-battery', robotModel: 'Gen.1', codeOrTitle: '배터리 교체',
    summary: '', requiredTools: '', commands: [], updatedAt: '2099-02-01 10:00',
    steps: [
      { instruction: '덮개를 연다', expectedMetric: '', imageUrl: P1,
        media: [{ url: P1, sec: null }, { url: P2, sec: null }, { url: V1, sec: 32 }] },
      { instruction: '배터리를 뺀다', expectedMetric: '', imageUrl: '', media: [] },
    ],
  };
  let r = call({ guides: 'push', items: [base],
                 cats: { 'Gen.1': [{ id: 'ERROR_CODE', name: '오류 코드', form: 'ERROR_CODE' },
                                   { id: 'c-battery', name: '배터리', form: 'HARDWARE_SOP' }] } });
  check('여러 장 · 항목이 있는 가이드를 올린다', r.ok === true, JSON.stringify(r));
  const tab = ss.getSheetByName('하드웨어 교체 SOP');
  const head = tab.getRange(2, 1, 1, tab.getLastColumn()).getValues()[0];
  const photoCell = String(tab.getRange(3, head.indexOf('단계 사진') + 1).getValue());
  check('한 단계의 여러 장은 같은 번호로 여러 줄 · 영상 길이가 붙는다',
        photoCell.split(String.fromCharCode(10)).length === 3 && photoCell.includes(V1 + '  (영상 32초)'), photoCell);
  check('항목 칸에 항목 id', String(tab.getRange(3, head.indexOf('항목') + 1).getValue()) === 'c-battery');
  let back = call({ guides: 'pull' });
  let g = back.items.find((x) => x.id === 'gm-1');
  check('다시 읽으면 media 셋 · 첫 장은 imageUrl (옛 앱용) · 영상 길이', g && g.steps[0].media.length === 3
        && g.steps[0].imageUrl === P1 && g.steps[0].media[2].sec === 32 && g.category === 'c-battery',
        JSON.stringify(g && g.steps[0]));
  check('가이드 항목 탭을 읽는다 (형식 이름까지)', back.cats && back.cats['Gen.1'] && back.cats['Gen.1'][1].name === '배터리'
        && back.cats['Gen.1'][1].form === 'HARDWARE_SOP', JSON.stringify(back.cats));
  const catTab = ss.getSheetByName('가이드 항목');
  check('가이드 항목 탭에 사람이 읽는 형식 이름', catTab && String(catTab.getRange(4, 3).getValue()) === '교체 절차형');

  // 옛 앱(3.39 이하)이 다른 것을 고쳐 올림 — media · category · cats 없이
  const old = { ...base, codeOrTitle: '배터리 교체 (고침)', updatedAt: '2099-02-02 10:00',
    steps: base.steps.map((st) => ({ instruction: st.instruction, expectedMetric: '', imageUrl: st.imageUrl })) };
  delete old.category;
  call({ guides: 'push', items: [old] });
  back = call({ guides: 'pull' });
  g = back.items.find((x) => x.id === 'gm-1');
  check('★ 옛 앱이 올려도 여러 장 사진이 지워지지 않는다', g && g.steps[0].media.length === 3, JSON.stringify(g && g.steps[0]));
  check('★ 옛 앱이 올려도 항목이 지워지지 않는다', g && g.category === 'c-battery');
  check('★ 옛 앱(cats 없음)은 가이드 항목 탭을 건드리지 않는다', back.cats && back.cats['Gen.1'] && back.cats['Gen.1'].length === 2);
  // 옛 앱이 첫 장을 바꿨으면 바꾼 것을 따른다 (여러 장은 버린다)
  const swapped = { ...old, steps: [{ instruction: '덮개를 연다', expectedMetric: '', imageUrl: P2 }, old.steps[1]] };
  call({ guides: 'push', items: [swapped] });
  g = call({ guides: 'pull' }).items.find((x) => x.id === 'gm-1');
  check('옛 앱이 첫 장을 바꿨으면 그 한 장을 따른다', g && g.steps[0].media.length === 1 && g.steps[0].imageUrl === P2,
        JSON.stringify(g && g.steps[0]));
}

console.log('── 리포트 번호를 시트가 매긴다 · 고객사 번호와 겹치지 않게 (v3.39)');
{
  const HN = ['작성일시', '작성자', '리포트 번호', '고객사 리포트', '매장명', '상태'];
  const add = (date, store, number, customer, auto = true) => call({ sheetName: '2099-10', headers: HN,
    row: [`2099-10-${date.slice(4)} 09:00`, '가', number, customer, store, '조치 진행 중'],
    autoNumber: auto ? { label: '리포트 번호', date } : undefined });
  const tab = () => ss.getSheetByName('2099-10');
  // 열은 이름으로 찾는다 — 새 달 탭은 앞 달 탭 차례를 따른다 (v3.50)
  const colOf = (name) => tab().getRange(2, 1, 1, tab().getLastColumn()).getValues()[0]
    .map((v) => String(v || '').trim()).indexOf(name) + 1;
  let r = add('991001', '번호점1', '', '');
  check('비어 있으면 P + 작성일 + 01', r.ok && r.reportNumber === 'P991001-01' && tab().getRange(r.row, colOf('리포트 번호')).getValue() === 'P991001-01',
        JSON.stringify(r));
  r = add('991001', '번호점2', '', 'P990930-03');
  check('같은 날 두 번째는 02 · 고른 고객사 번호는 고객사 리포트 칸에', r.reportNumber === 'P991001-02'
        && tab().getRange(r.row, colOf('고객사 리포트')).getValue() === 'P990930-03', JSON.stringify(r));
  r = add('991002', '번호점3', '', 'P991002-05');
  check('★ 그날 고객사 번호가 이 달 탭에 있으면 그 뒤로 (05 → 06)', r.reportNumber === 'P991002-06', JSON.stringify(r));
  r = add('260915', '번호점4', '', '');
  check('★ 소비자 앱에 그날 번호가 있으면 겹치지 않게 그 뒤로 (07 · 09 → 10)', r.reportNumber === 'P260915-10', JSON.stringify(r));
  r = add('991001', '번호점5', 'P991001-77', '');
  check('번호가 이미 적혀 있으면 (고친 리포트 · 손으로 적은 번호) 건드리지 않는다', r.reportNumber === ''
        && tab().getRange(r.row, colOf('리포트 번호')).getValue() === 'P991001-77');
  r = add('991003', '번호점6', '', '', false);
  check('옛 앱(autoNumber 없음)은 예전처럼 비운 채로 적는다', r.reportNumber === '' && tab().getRange(r.row, colOf('리포트 번호')).getValue() === '');
}

console.log('── 고치며 ✕ 로 뺀 사진 · 영상은 드라이브 휴지통으로 (v3.39)');
{
  const up = (name) => call({ media: 'finish', uploadId: `medit-${name}`, total: 1, data: 'QUJD', filename: name,
                              mimeType: 'image/jpeg', storeName: '고침점', dateText: '2099-11-01' });
  const a = up('남길.jpg');
  const b = up('뺄.jpg');
  const c = up('옛앱.jpg');
  const fileOf = (url) => env.allFiles.get(/\/file\/d\/([^/]+)/.exec(url)[1]);
  const HE = ['작성일시', '작성자', '매장명', '현장 사진', '상태'];
  const nl = String.fromCharCode(10);
  call({ sheetName: '2099-11', headers: HE, row: ['2099-11-01 09:00', '가', '고침점', [a.url, b.url].join(nl), '조치 완료'] });
  let r = call({ reports: 'update', sheetName: '2099-11', row: 3, expect: { createdAt: '2099-11-01 09:00', store: '고침점' },
                 headers: HE, row_values: ['2099-11-01 09:00', '가', '고침점', a.url, '조치 완료'], dropMedia: [b.url] });
  check('✕ 로 뺀 사진은 드라이브 휴지통으로 · 남긴 사진은 그대로', r.ok && r.mediaTrashed === 1
        && fileOf(b.url).isTrashed() && !fileOf(a.url).isTrashed(), JSON.stringify(r));
  call({ sheetName: '2099-11', headers: HE, row: ['2099-11-02 09:00', '가', '옛앱점', c.url, '조치 완료'] });
  r = call({ reports: 'update', sheetName: '2099-11', row: 4, expect: { createdAt: '2099-11-02 09:00', store: '옛앱점' },
             headers: HE, row_values: ['2099-11-02 09:00', '가', '옛앱점', '', '조치 완료'] });
  check('★ 옛 앱이 칸을 비워 보내도(dropMedia 없음) 아무것도 휴지통에 넣지 않는다', r.ok && !r.mediaTrashed && !fileOf(c.url).isTrashed(),
        JSON.stringify(r));
  r = call({ reports: 'update', sheetName: '2099-11', row: 3, expect: { createdAt: '2099-11-01 09:00', store: '고침점' },
             headers: HE, row_values: ['2099-11-01 09:00', '가', '고침점', a.url, '조치 완료'], dropMedia: [a.url] });
  check('뺐다고 와도 고친 줄에 그대로 있으면 휴지통에 넣지 않는다', r.ok && !r.mediaTrashed && !fileOf(a.url).isTrashed());
}

console.log('── 운영: 가이드 지우기 → 휴지통');
const keep = { id: 'g-keep', categoryType: 'HARDWARE_SOP', codeOrTitle: '남는 가이드', summary: '', requiredTools: '',
               commands: [], steps: [{ instruction: '하나', expectedMetric: '' }], updatedAt: '' };
const gone = { id: 'g-gone', categoryType: 'HARDWARE_SOP', codeOrTitle: '지울 가이드', summary: '요약', requiredTools: '',
               commands: [], steps: [{ instruction: '둘', expectedMetric: '' }], updatedAt: '' };
call({ guides: 'push', items: [keep, gone], device: '김현장' });
call({ guides: 'push', items: [keep], device: '이기사' });
trash = call({ trash: 'list' });
const gTrash = trash.items.find((t) => t.kind === '가이드' && t.name.includes('지울 가이드'));
check('★ 가이드를 지우면 누가 지웠는지와 함께 휴지통에 남는다 (예전엔 흔적이 없었다)', gTrash && gTrash.by === '이기사',
      JSON.stringify(trash.items.slice(0, 3)));
check('가이드 변경 요약이 변경기록에 남는다', logRows().some((r) => r[3] === '가이드' && String(r[5]).includes('삭제(휴지통): 지울 가이드')));
res = call({ trash: 'restore', row: gTrash.row });
const back = call({ guides: 'pull' }).items.find((g) => g.id === 'g-gone');
check('휴지통에서 되살린 가이드가 같은 ID 로 탭에 돌아온다', res.ok && back && back.summary === '요약');

console.log('── 운영: 재고 수량은 바뀐 만큼만 (다른 기기 변경과 합친다)');
call({ inventory: 'push', vehicles: ['합차'], items: [{ vehicleName: '합차', partName: '패드', category: '', quantity: 3, minQuantity: 0 }] });
const padQty = () => { const t = ss.getSheetByName('차량재고'); for (let r = 3; r <= t.getLastRow(); r += 1) if (t.getRange(r, 1).getValue() === '패드') return t.getRange(r, 4).getValue(); return null; };
// 다른 기기가 3 → 5 로 올렸다. 이 기기는 3 을 보고 [+] 한 번 (3 → 4)
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '합차', partName: '패드', quantity: 5 }] });
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '합차', partName: '패드', quantity: 4, before: 3, opId: 'op-1' }], device: '김현장' });
check('★ 두 기기가 같은 칸을 바꿔도 둘 다 반영된다 (3 → 다른 기기 +2 → 내 +1 = 6)', padQty() === 6, String(padQty()));
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '합차', partName: '패드', quantity: 4, before: 3, opId: 'op-1' }] });
check('응답을 못 받아 같은 작업을 다시 보내도 두 번 더하지 않는다', padQty() === 6, String(padQty()));
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '합차', partName: '패드', quantity: 6, before: 3, opId: 'op-1' }] });
check('같은 작업에 [+] 를 더 눌러 합쳐 보내면 새로 누른 만큼만 더한다 (4 → 6 이면 +2)', padQty() === 8, String(padQty()));
call({ inventory: 'qty', ops: [{ type: 'quantity', vehicleName: '합차', partName: '패드', quantity: 1 }] });
check('예전 앱(바꾸기 전 값 없음)은 예전처럼 그 값으로 적는다', padQty() === 1, String(padQty()));
check('수량 변경이 변경기록에 남는다 (부품 · 차량 전 → 후)', logRows().some((r) => r[3] === '재고 수량' && String(r[5]).includes('패드 · 합차 5→6')));

console.log('── 운영: 오류기록');
res = call({ errors: 'push', device: '김현장', app: '3.30.0', items: [
  { at: '2099-07-03 10:00', screen: '#/report/new', message: '업로드 실패: 시간 초과', detail: 'stack…' },
] });
const errTab = ss.getSheetByName('오류기록');
check('기기에서 모은 오류가 오류기록 탭에 쌓인다', res.ok && res.saved === 1 && errTab
      && errTab.getRange(3, 5).getValue() === '업로드 실패: 시간 초과' && errTab.getRange(3, 2).getValue() === '김현장');
check('마지막 오류가 기기 탭에도 보인다', String(devRow('김현장')[4]).includes('업로드 실패'));
const tabNames = ss.getSheets().map((x) => x.getName());
const opsAt = tabNames.indexOf('기기');
check('운영 탭은 알려진 탭 맨 뒤에 차례대로 모인다 (모르는 탭만 그 뒤)',
      tabNames.slice(opsAt, opsAt + 4).join(',') === '기기,변경기록,오류기록,휴지통'
      && tabNames.indexOf('앱 버전') < opsAt, tabNames.join(','));
}

{ // 첨부 조각 올리기 (v3.30)
  console.log('── 첨부 조각 올리기 — 끊겨도 이어 올린다');
  const parts = ['AAAA', 'BBBB', 'CCCC'];
  for (let i = 0; i < parts.length; i += 1) {
    const r = call({ media: 'chunk', uploadId: 'mzz-test1', index: i, total: 3, data: parts[i] });
    if (!r.ok) check(`조각 ${i} 를 받는다`, false, JSON.stringify(r));
  }
  call({ media: 'chunk', uploadId: 'mzz-test1', index: 1, total: 3, data: 'BBBB' });   // 같은 조각을 다시 (재시도)
  const chunkDir = findPath('업로드 조각 (자동 정리)');
  check('조각은 조각 폴더에 놓인다 · 다시 받은 조각은 새것 하나만 살아 있다',
        chunkDir && chunkDir.files.filter((f) => f.name === 'mzz-test1.1' && !f.trashed).length === 1);
  let r = call({ media: 'finish', uploadId: 'mzz-test2', total: 2, filename: 'x.jpg', mimeType: 'image/jpeg' });
  check('빠진 조각이 있으면 파일을 만들지 않고 어느 조각인지 알려 준다', r.ok === false && JSON.stringify(r.missing) === '[0,1]', JSON.stringify(r));
  r = call({ media: 'finish', uploadId: 'mzz-test1', total: 3, filename: '현장.jpg', mimeType: 'image/jpeg',
             storeName: '조각점', dateText: '2099-08-01' });
  const made = findPath('조각점', '2099-08-01', '사진');
  check('조각을 이어 붙여 매장 → 날짜 → 사진 폴더에 파일 하나를 만든다', r.ok === true && made
        && made.files.length === 1 && /drive\.google\.com/.test(r.url), JSON.stringify(r));
  check('붙인 파일의 내용은 조각을 차례대로 이은 것이다', made && made.files[0] && made.files[0].getBlob()._bytes._b64 === 'AAAABBBBCCCC',
        made && made.files[0] && JSON.stringify(made.files[0].getBlob()._bytes));
  check('다 붙인 조각은 지운다', chunkDir.files.filter((f) => f.name.startsWith('mzz-test1.') && !f.trashed).length === 0);
  const before = ss.getSheetByName('2099-09') ? ss.getSheetByName('2099-09').getLastRow() : 0;
  call({ sheetName: '2099-09', headers: ['작성일시', '매장명', '현장 사진', '상태'],
         row: ['2099-09-01 10:00', '조각점', r.url, '조치 진행 중'] });
  const tab = ss.getSheetByName('2099-09');
  check('미리 올린 첨부 주소도 시트에서 눌러 열리는 링크가 된다', tab.links.size > 0 && tab.getLastRow() > before);

  console.log('── 빨리 올리기 (v3.33) — 작은 파일은 한 번에 · 폴더 위치 기억 · 조각엔 탭 정리 없음');
  const fake = env;
  let sheetsAsked = 0;
  const getSheets = ss.getSheets.bind(ss);
  ss.getSheets = () => { sheetsAsked += 1; return getSheets(); };
  fake.driveCalls.byName = 0;
  r = call({ media: 'finish', uploadId: 'mzz-small', total: 1, data: 'DDDD', filename: '작은.jpg',
             mimeType: 'image/jpeg', storeName: '조각점', dateText: '2099-08-01', device: '김현장' });
  check('조각 하나짜리는 마무리 요청 한 번으로 파일이 된다', r.ok === true && made.files.length === 2
        && made.files[1].getBlob()._bytes._b64 === 'DDDD', JSON.stringify(r));
  check('한 번에 보낸 파일은 조각 폴더를 거치지 않는다', !chunkDir.files.some((f) => f.name.startsWith('mzz-small')));
  check('같은 매장 · 날짜 폴더는 기억해 둔 위치로 바로 간다 (이름으로 다시 찾지 않는다)', fake.driveCalls.byName === 0,
        `이름 찾기 ${fake.driveCalls.byName}번`);
  call({ media: 'chunk', uploadId: 'mzz-fast', index: 0, total: 1, data: 'EEEE', device: '김현장' });
  check('조각 · 마무리 요청은 탭 순서 맞추기를 건너뛴다 (재고 탭까지 읽지 않는다)', sheetsAsked === 0, `탭 목록 ${sheetsAsked}번`);
  ss.getSheets = getSheets;
  made.setTrashed(true);                                 // 누가 사진 폴더를 휴지통에 넣었다
  r = call({ media: 'finish', uploadId: 'mzz-small2', total: 1, data: 'FFFF', filename: '작은2.jpg',
             mimeType: 'image/jpeg', storeName: '조각점', dateText: '2099-08-01' });
  const again = findPath('조각점', '2099-08-01', '사진');
  check('기억한 폴더가 휴지통에 있으면 다시 찾아 만든다 (휴지통에 넣지 않는다)', r.ok === true && again && again !== made
        && !again.trashed && again.files.some((f) => f.getBlob()._bytes._b64 === 'FFFF'));
  r = call({ media: 'finish', uploadId: 'mzz-fast', total: 1, filename: '조각.jpg', mimeType: 'image/jpeg',
             storeName: '조각점', dateText: '2099-08-01' });
  check('미리 보낸 조각 하나는 data 없는 마무리로 붙는다', r.ok === true
        && again.files.some((f) => f.getBlob()._bytes._b64 === 'EEEE'), JSON.stringify(r));

  console.log('── 조각 id (v3.36.1) — 드라이브 이름 찾기가 방금 만든 조각을 못 봐도 붙는다');
  // 실제로 난 일: 1분 영상 조각 14개를 다 보내자마자 마무리 → '빠진 조각: 0,1,…,13'
  fake.searchLag = true;
  const lagParts = ['GGGG', 'HHHH', 'IIII'];
  const ids = lagParts.map((data, i) => call({ media: 'chunk', uploadId: 'mzz-lag', index: i, total: 3, data }).fileId);
  check('조각을 받으면 그 파일 id 를 돌려준다', ids.every((x) => typeof x === 'string' && x.length > 0), JSON.stringify(ids));
  r = call({ media: 'finish', uploadId: 'mzz-lag', total: 3, filename: '영상.mp4', mimeType: 'video/mp4',
             storeName: '조각점', dateText: '2099-08-02' });
  const video = findPath('조각점', '2099-08-02', '동영상');
  check('이름 찾기가 조각을 못 봐도 기억한 id 로 이어 붙인다', r.ok === true && video
        && video.files.some((f) => f.getBlob()._bytes._b64 === 'GGGGHHHHIIII'), JSON.stringify(r));
  check('다 붙인 조각은 지운다 (이름 찾기 없이)', chunkDir.files.filter((f) => f.name.startsWith('mzz-lag.') && !f.trashed).length === 0);

  // 캐시가 날아가도(시트 서버가 바뀜) 앱이 들고 온 id 로 붙는다
  const appIds = ['JJJJ', 'KKKK'].map((data, i) => call({ media: 'chunk', uploadId: 'mzz-lag2', index: i, total: 2, data }).fileId);
  env.scriptCache.clear();
  r = call({ media: 'finish', uploadId: 'mzz-lag2', total: 2, parts: appIds, filename: '영상2.mp4', mimeType: 'video/mp4',
             storeName: '조각점', dateText: '2099-08-02' });
  check('캐시가 비어도 앱이 보낸 조각 id 로 이어 붙인다', r.ok === true
        && video.files.some((f) => f.getBlob()._bytes._b64 === 'JJJJKKKK'), JSON.stringify(r));

  // 다시 보낸 조각 — 앞의 것은 기억한 id 로 지운다 (이름 찾기로는 안 보인다)
  call({ media: 'chunk', uploadId: 'mzz-lag3', index: 0, total: 1, data: 'LLLL' });
  call({ media: 'chunk', uploadId: 'mzz-lag3', index: 0, total: 1, data: 'LLLL' });
  check('같은 조각을 다시 받으면 앞의 것은 지운다 (검색이 늦어도)',
        chunkDir.files.filter((f) => f.name === 'mzz-lag3.0' && !f.trashed).length === 1);

  // 남의 파일 id 를 들이밀어도 읽지 않는다 — 이름이 그 조각 이름이어야 한다
  r = call({ media: 'finish', uploadId: 'mzz-lag4', total: 1, parts: [video.files[0].getId()],
             filename: 'x.mp4', mimeType: 'video/mp4' });
  check('이름이 다른 파일 id 는 조각으로 쓰지 않는다', r.ok === false && JSON.stringify(r.missing) === '[0]', JSON.stringify(r));
  check('정말 없는 조각은 조금 기다렸다 다시 찾아본 뒤 알린다', fake.sleptMs >= 6000, `${fake.sleptMs}ms`);
  fake.searchLag = false;
}

{ // 작업 목록 (v3.31)
  console.log('── 작업 목록 — 구분 › 대분류 › 세부 작업 · 바뀐 것만 올리기');
  let w = call({ work: 'pull' });
  check('탭이 없으면 없다고 말한다 (앱이 기본 대분류를 올린다)', w.ok && w.exists === false);
  // v3.31 이 만든 '작업 목록' 탭이 이미 있는 팀을 흉내 낸다 (머리줄만)
  { const legacy = ss.insertSheet('작업 목록'); legacy.getRange(2, 1).setValue('구분'); }
  w = call({ work: 'push', device: '김현장', ops: [
    { op: 'cat-add', kind: '로봇 이슈', name: '하드웨어 교체' },
    { op: 'cat-add', kind: '로봇 이슈', name: '유지 보수' },
    { op: 'cat-add', kind: '로봇 외 이슈', name: '네트워크 · 와이파이' },
    { op: 'item-upsert', item: { id: 'w1', kind: '로봇 이슈', cat: '하드웨어 교체', name: '로더 교체', aliases: [], guides: [] } },
    { op: 'item-upsert', item: { id: 'w2', kind: '로봇 이슈', cat: '하드웨어 교체', name: '팔 교체', aliases: [], guides: [], isNew: true } },
  ] });
  check('대분류 · 항목을 올리면 탭에 적힌다', w.ok && w.cats.length === 3 && w.items.length === 2,
        JSON.stringify({ cats: w.cats.length, items: w.items.length }));
  check('항목이 없는 대분류도 남는다 (유지 보수 · 네트워크)', w.cats.some((c) => c.name === '유지 보수')
        && w.cats.some((c) => c.kind === '로봇 외 이슈'));
  check('현장에서 새로 적은 것은 새 항목 표시', w.items.find((i) => i.id === 'w2').isNew === true);
  // 다른 기기가 동시에 하나 더 올린다 — 앞의 것을 지우지 않는다
  call({ work: 'push', ops: [{ op: 'item-upsert', item: { id: 'w3', kind: '로봇 외 이슈', cat: '네트워크 · 와이파이', name: '와이파이 재연결' } }] });
  // 합치기: 팔 교체 → 로더 교체 (별칭으로 남긴다)
  w = call({ work: 'push', ops: [
    { op: 'item-upsert', item: { id: 'w1', kind: '로봇 이슈', cat: '하드웨어 교체', name: '로더 교체', aliases: ['팔 교체'], guides: ['g-aaa'] } },
    { op: 'item-delete', id: 'w2' },
  ] });
  const loader = w.items.find((i) => i.id === 'w1');
  check('★ 합치기 — 팔 교체는 로더 교체의 별칭이 되고 항목은 하나', w.items.length === 2 && loader.aliases[0] === '팔 교체'
        && !w.items.some((i) => i.name === '팔 교체'), JSON.stringify(w.items));
  check('다른 기기가 올린 항목이 남아 있다 (통째로 덮지 않는다)', w.items.some((i) => i.name === '와이파이 재연결'));
  check('가이드를 이어 둘 수 있다', loader.guides[0] === 'g-aaa');
  w = call({ work: 'push', ops: [{ op: 'cat-rename', kind: '로봇 이슈', from: '하드웨어 교체', to: '부품 교체' }] });
  check('대분류 이름을 바꾸면 그 아래 항목도 따라간다', w.items.find((i) => i.id === 'w1').cat === '부품 교체'
        && !w.cats.some((c) => c.name === '하드웨어 교체'));
  w = call({ work: 'push', ops: [{ op: 'cat-delete', kind: '로봇 이슈', name: '부품 교체' }] });
  check('항목이 남은 대분류는 지우지 않는다', w.cats.some((c) => c.name === '부품 교체'));
  const tab = ss.getSheetByName('이슈 유형 목록');
  check('v3.31 의 "작업 목록" 탭은 "이슈 유형 목록" 으로 이름만 바뀐다 (내용 그대로)', !!tab && !ss.getSheetByName('작업 목록'));
  check('탭 머리줄 · 사람이 읽는 줄 (구분 | 대분류 | 세부 항목 | 별칭 …)',
        tab.getRange(2, 1).getValue() === '구분' && tab.getRange(3, 1).getValue() === '로봇 이슈');
  check('이슈 유형 목록 변경이 변경기록에 남는다', ss.getSheetByName('변경기록').getRange(3, 1, ss.getSheetByName('변경기록').getLastRow() - 2, 6)
        .getValues().some((r) => r[3] === '이슈 유형 목록'));

  console.log('── 3C 원인 · 조치 목록 (v3.42) — 맨 오른쪽 두 칸 · 옛 앱이 고쳐도 지킨다 · 현장에서 더하기');
  w = call({ work: 'push', ops: [{ op: 'item-upsert', item: { id: 'w3c', kind: '로봇 이슈', cat: '로더', name: '로더 멈춤',
    aliases: [], guides: [], causes: ['커넥터 접촉 불량', '모터 과부하'], actions: ['커넥터 재체결', '로더 교체'] } }] });
  let it3 = w.items.find((x) => x.id === 'w3c');
  check('원인 · 조치 목록을 받아 돌려준다', JSON.stringify(it3.causes) === '["커넥터 접촉 불량","모터 과부하"]'
        && JSON.stringify(it3.actions) === '["커넥터 재체결","로더 교체"]', JSON.stringify(it3));
  check('탭 머리줄 맨 오른쪽 두 칸이 원인 목록 · 조치 목록 (옛 칸 자리는 그대로)',
        tab.getRange(2, 7).getValue() === 'ID(고치지 마세요)' && tab.getRange(2, 8).getValue() === '원인 목록 (쉼표로)'
        && tab.getRange(2, 9).getValue() === '조치 목록 (쉼표로)');
  // 옛 앱(v3.41 이하)은 원인 · 조치를 모르고 줄을 통째로 보낸다 — 별칭만 고쳤는데 목록이 지워지면 안 된다
  w = call({ work: 'push', ops: [{ op: 'item-upsert', item: { id: 'w3c', kind: '로봇 이슈', cat: '로더', name: '로더 멈춤',
    aliases: ['로더 정지'], guides: [] } }] });
  it3 = w.items.find((x) => x.id === 'w3c');
  check('옛 앱이 항목을 고쳐도 원인 · 조치 목록은 지킨다', it3.causes.length === 2 && it3.actions.length === 2
        && it3.aliases[0] === '로더 정지', JSON.stringify(it3));
  w = call({ work: 'push', ops: [{ op: 'item-learn', id: 'w3c', causes: ['와이어 걸림', '모터 과부하'], actions: ['와이어 교체'] }] });
  it3 = w.items.find((x) => x.id === 'w3c');
  check('현장에서 새로 적은 원인 · 조치는 뒤에 더하기만 (같은 것은 한 번)',
        JSON.stringify(it3.causes) === '["커넥터 접촉 불량","모터 과부하","와이어 걸림"]'
        && JSON.stringify(it3.actions) === '["커넥터 재체결","로더 교체","와이어 교체"]', JSON.stringify(it3));
  w = call({ work: 'push', ops: [
    { op: 'item-forget', id: 'w3c', causes: ['와이어 걸림'], actions: [] },
    { op: 'item-learn', id: 'w3c', causes: ['와이어 꼬임'], actions: [] },
  ] });
  it3 = w.items.find((x) => x.id === 'w3c');
  check('잘못 적은 것 고치기 = 빼기 + 더하기 (다른 것은 그대로)',
        JSON.stringify(it3.causes) === '["커넥터 접촉 불량","모터 과부하","와이어 꼬임"]', JSON.stringify(it3.causes));
  w = call({ work: 'push', ops: [{ op: 'item-upsert', item: { ...it3, causes: ['커넥터 접촉 불량'] } }] });
  check('새 앱이 목록을 보내면 그것이 새 목록 (줄이기도 된다)', w.items.find((x) => x.id === 'w3c').causes.length === 1);
}

// ────────────────────────────────────────────────────────────────────
// 탭이 커져도 리포트 올리기 · 상태 바꾸기가 느려지지 않는다 (v3.47)
// 예전에는 올릴 때 탭 전체를 서너 번 읽어, 1000줄이면 칸 약 10만 개를 잠금 안에서 읽었다.
// ────────────────────────────────────────────────────────────────────
{
  console.log('[칸 읽기] 600줄 · 32칸 탭에 올리기 · 상태 바꾸기');
  const H = ['작성일시', '작성자', '리포트 번호', '고객사 리포트', '매장명', '상태'];
  while (H.length < 32) H.splice(H.length - 1, 0, `칸${H.length}`);
  call({ sheetName: '2098-03', headers: H, row: H.map((h) => (h === '작성일시' ? '2098-03-01 08:00' : h === '매장명' ? '첫점' : '')) });
  const tab = ss.getSheetByName('2098-03');
  const rows = [];
  for (let i = 0; i < 600; i += 1) {
    const d = String(1 + (i % 28)).padStart(2, '0');
    rows.push(H.map((h) => (h === '작성일시' ? `2098-03-${d} 09:${String(i % 60).padStart(2, '0')}`
      : h === '리포트 번호' ? `P9803${d}-${String(1 + Math.floor(i / 28)).padStart(2, '0')}`
        : h === '매장명' ? `매장${i}` : h === '상태' ? '진행 중' : 'x')));
  }
  tab.getRange(tab.getLastRow() + 1, 1, rows.length, H.length).setValues(rows);

  env.cellReads.count = 0;
  const up = call({ sheetName: '2098-03', headers: H, autoNumber: { label: '리포트 번호', date: '980315' },
    row: H.map((h) => (h === '작성일시' ? '2098-03-15 18:00' : h === '매장명' ? '새점' : '')) });
  const appendReads = env.cellReads.count;
  // 15일 자 줄은 21개 (P980315-01 ~ -21) — 다음은 22
  check('번호는 그대로 맞게 매긴다 (그날 마지막 번호 다음)', up.reportNumber === 'P980315-22', up.reportNumber);
  check('600줄 탭에 올려도 칸을 1만 개 넘게 읽지 않는다 (예전 약 6만)', appendReads < 10000, `${appendReads}칸`);

  env.cellReads.count = 0;
  const target = 3 + 300;                                   // 머리줄 · 첫 줄 다음 300번째
  const line = tab.getRange(target, 1, 1, H.length).getDisplayValues()[0];
  const st = call({ reports: 'status', sheetName: '2098-03', row: target + 1, status: '조치 완료',   // 줄 번호가 하나 밀려 와도
    expect: { createdAt: line[0], store: line[H.indexOf('매장명')] } });
  check('상태 바꾸기 — 같은 시각 줄이 여럿이어도 매장으로 그 줄을 찾아 바꾼다', st.ok === true
        && tab.getRange(target, H.indexOf('상태') + 1).getDisplayValues()[0][0] === '조치 완료', JSON.stringify(st).slice(0, 120));
  check('상태 바꾸기도 칸을 5천 개 넘게 읽지 않는다 (예전 약 2만)', env.cellReads.count < 5000, `${env.cellReads.count}칸`);
}

{
  console.log('[받은 뒤 바뀜] 그 사이 다른 기기가 올렸으면 거절하고, 다시 받아 올리면 받는다 (v3.47)');
  // 재고
  call({ inventory: 'push', vehicles: ['지문차'], items: [{ vehicleName: '지문차', partName: '볼트', category: '', quantity: 1, minQuantity: 0 }] });
  const inv1 = call({ inventory: 'pull' });
  check('받기에 지문이 온다', typeof inv1.version === 'string' && inv1.version.length > 3, inv1.version);
  call({ inventory: 'push', vehicles: ['지문차'], items: [...inv1.items, { vehicleName: '지문차', partName: '너트', category: '', quantity: 2, minQuantity: 0 }] });
  const late = call({ inventory: 'push', base: inv1.version, vehicles: ['지문차'], items: inv1.items });
  check('재고 — 받은 뒤 남이 올렸으면 거절 (너트를 지우지 않는다)', late.ok === false && late.stale === true
        && call({ inventory: 'pull' }).items.some((i) => i.partName === '너트'), JSON.stringify(late).slice(0, 80));
  const inv2 = call({ inventory: 'pull' });
  check('재고 — 다시 받은 지문으로 올리면 받는다', call({ inventory: 'push', base: inv2.version, vehicles: inv2.vehicles, items: inv2.items }).ok !== false);
  check('재고 — 지문 없이 올리면 예전처럼 받는다 (옛 앱)', call({ inventory: 'push', vehicles: inv2.vehicles, items: inv2.items }).ok !== false);
  // 리포트 항목
  const f1 = call({ fields: 'pull' });
  call({ fields: 'push', items: [...f1.items, { id: 'fp1', fieldLabel: '지문 칸', fieldType: 'TEXT', options: '' }] });
  check('리포트 항목 — 받은 뒤 바뀌었으면 거절', call({ fields: 'push', base: f1.version, items: f1.items }).stale === true);
  const f2 = call({ fields: 'pull' });
  check('리포트 항목 — 새 지문이면 받는다', call({ fields: 'push', base: f2.version, items: f2.items }).ok === true);
  // 가이드
  const g1 = call({ guides: 'pull' });
  call({ guides: 'push', items: [...g1.items, { id: 'gfp1', categoryType: 'SOFTWARE_CMD', codeOrTitle: '지문 가이드', steps: [] }], models: g1.models || [] });
  check('가이드 — 받은 뒤 바뀌었으면 거절', call({ guides: 'push', base: g1.version, items: g1.items, models: g1.models || [] }).stale === true);
  const g2 = call({ guides: 'pull' });
  check('가이드 — 새 지문이면 받는다', call({ guides: 'push', base: g2.version, items: g2.items, models: g2.models || [] }).ok === true);
  // 운행일지 (차량마다)
  const row = (id, km) => ({ id, date: '2098-04-01', weekday: '', dept: '', driverName: '', odoBefore: km, odoAfter: km + 5, distance: 5, fromPlace: 'A', toPlace: 'B', note: '' });
  call({ driving: 'push', vehicleName: '지문차', info: {}, rows: [row('d1', 100)] });
  const d1 = call({ driving: 'pull', vehicleName: '지문차' });
  call({ driving: 'push', vehicleName: '지문차', info: {}, rows: [...d1.rows, row('d2', 105)] });
  check('운행일지 — 받은 뒤 남이 적었으면 거절 (그 기록을 지우지 않는다)',
        call({ driving: 'push', base: d1.version, vehicleName: '지문차', info: {}, rows: d1.rows }).stale === true
        && call({ driving: 'pull', vehicleName: '지문차' }).rows.length === 2);
  const d2 = call({ driving: 'pull', vehicleName: '지문차' });
  check('운행일지 — 새 지문이면 받는다', call({ driving: 'push', base: d2.version, vehicleName: '지문차', info: {}, rows: d2.rows }).ok !== false);
}

{
  console.log('[변경기록] 5000줄을 넘으면 오래된 줄을 한 번에 지운다');
  const log = ss.getSheetByName('변경기록');
  const width = log.getLastColumn();
  const filler = [];
  for (let i = 0; i < 5300 - log.getLastRow(); i += 1) filler.push(new Array(width).fill('옛 기록'));
  if (filler.length) log.getRange(log.getLastRow() + 1, 1, filler.length, width).setValues(filler);
  env.deleteRowCalls.count = 0;
  env.deleteRowsCalls.count = 0;
  call({ work: 'push', ops: [{ op: 'cat-add', kind: '로봇 이슈', name: '기록 정리 검사' }] });
  check('한 줄씩 지우지 않고 한 번에 지운다', env.deleteRowsCalls.count >= 1 && env.deleteRowCalls.count === 0,
        `몰아서 ${env.deleteRowsCalls.count}번 · 한 줄씩 ${env.deleteRowCalls.count}번`);
  check('남은 줄은 5000줄 안팎', log.getLastRow() - 2 <= 5001, `${log.getLastRow() - 2}줄`);
}

{
  console.log('[두 번 받기] 답을 못 받아 다시 보낸 리포트는 줄을 또 쓰지 않는다 (v3.49)');
  const sent = { sheetName: '2027-01', headers: HEADERS,
    row: ['2027-01-02 09:00', '태블릿', '두번매장', '같은 리포트', '조치 필요'] };
  const first = call({ ...sent, uploadId: 'rep1abcd.k3j2' });
  const again = call({ ...sent, uploadId: 'rep1abcd.k3j2' });
  const rows = () => call({ reports: 'pull', sheetName: '2027-01' }).rows.length;
  check('같은 번호로 두 번 와도 한 줄', rows() === 1, `${rows()}줄`);
  check('두 번째는 처음 결과를 돌려준다 (같은 줄 · again)',
        again.ok === true && again.again === true && again.row === first.row && again.sheetName === '2027-01',
        JSON.stringify(again));
  call({ ...sent, uploadId: 'rep1abcd.zz99' });
  check('내용이 바뀐 번호면 새 줄', rows() === 2, `${rows()}줄`);
  call(sent);
  check('번호가 없는 옛 앱은 예전처럼 쓴다', rows() === 3, `${rows()}줄`);
  call({ ...sent, uploadId: '../bad id' });
  call({ ...sent, uploadId: '../bad id' });
  check('이상한 번호는 무시하고 예전처럼 쓴다', rows() === 5, `${rows()}줄`);
  const t = ss.getSheetByName('2027-01');
  t.deleteRows(3, t.getLastRow() - 2);
  const after = call({ ...sent, uploadId: 'rep1abcd.k3j2' });
  check('그 줄이 지워졌으면 다시 쓴다', after.again !== true && rows() === 1, `${rows()}줄`);
}

{
  console.log('[수식 막기] - · + · = 로 시작하는 글도 글자 그대로 남는다 (v3.49)');
  const tricky = ['- 배터리 교체', '=1+1', '+82 10-1234', '@메모', "'따옴표"];
  call({ sheetName: '2027-02', headers: HEADERS,
    row: ['2027-02-01 09:00', '태블릿', tricky[0], tricky[1], tricky[2], tricky[3]] });
  const back = call({ reports: 'pull', sheetName: '2027-02' }).rows[0].cells;
  check('리포트 칸: #ERROR! 없이 그대로 되읽는다', tricky.slice(0, 4).every((t) => back.includes(t)),
        JSON.stringify(back));
  call({ sheetName: '2027-02', headers: HEADERS, row: ['2027-02-01 10:00', '태블릿', tricky[4], '-5', '', ''] });
  const back2 = call({ reports: 'pull', sheetName: '2027-02' }).rows.find((r) => r.cells.includes(tricky[4]));
  check("' 로 시작하는 글도 잃지 않는다 · 숫자(-5)는 그대로", Boolean(back2) && back2.cells.includes('-5'),
        JSON.stringify(back2 && back2.cells));
  const inv = call({ inventory: 'pull' });
  call({ inventory: 'push', base: inv.version, vehicles: inv.vehicles,
         items: [...inv.items, { vehicleName: inv.vehicles[0], partName: '- 예비 퓨즈', category: '', quantity: 1, minQuantity: 0 }] });
  check('재고 품목 이름도', call({ inventory: 'pull' }).items.some((i) => i.partName === '- 예비 퓨즈'));
}

{
  console.log('[휴지통] 1000건을 넘으면 오래된 것부터 지운다 (v3.49)');
  const trash = ss.getSheetByName('휴지통') || ss.insertSheet('휴지통');
  if (trash.getLastRow() < 2) trash.getRange(2, 1, 1, 6).setValues([['지운 시각', '기기 · 사람', '종류', '이름', '되살림', '자료(고치지 마세요)']]);
  const fill = [];
  for (let i = trash.getLastRow() - 2; i < 1150; i += 1) fill.push(['2026-01-01 00:00', '옛', '가이드', `옛 ${i}`, '', '{}']);
  if (fill.length) trash.getRange(trash.getLastRow() + 1, 1, fill.length, 6).setValues(fill);
  const r = call({ sheetName: '2027-03', headers: HEADERS, row: ['2027-03-01 09:00', '태블릿', '휴지통점', '', '', ''] });
  call({ reports: 'delete', sheetName: '2027-03', row: r.row });
  check('남은 줄은 1000건 안팎', trash.getLastRow() - 2 <= 1001, `${trash.getLastRow() - 2}줄`);
  check('방금 지운 것은 남아 있다', call({ trash: 'list' }).items.some((it) => String(it.name).includes('휴지통점')));
}

{
  console.log('[상태 점검] 숫자만 · 읽기만 (v3.49)');
  call({ errors: 'push', device: '점검기기', items: [{ at: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' '), screen: '#/', message: '점검용 오류' }] });
  const before = JSON.stringify(env.ss.getSheets().map((sh) => [sh.getName(), sh.getLastRow()]));
  const hp = call({ health: true, device: '점검봇' });
  check('응답에 숫자가 온다', hp.ok === true && hp.errors24h >= 1 && typeof hp.devicesWithPending === 'number'
        && 'lastBackup' in hp, JSON.stringify(hp));
  check('기기 이름 · 오류 내용은 내보내지 않는다', !JSON.stringify(hp).includes('점검기기') && !JSON.stringify(hp).includes('점검용 오류'));
  check('시트를 건드리지 않는다 (기기 탭에 점검봇이 생기지 않는다)',
        JSON.stringify(env.ss.getSheets().map((sh) => [sh.getName(), sh.getLastRow()])) === before);
}

{
  console.log('[옛 단계 표기] "(기준: …)" 과 "(공구: …)" 를 모두 읽는다 (동작 시험 보강 ⑮)');
  const tab = ss.insertSheet('옛 기준 표기 가이드');
  tab.getRange(2, 1, 1, 8).setValues([['코드/제목', '요약', '필요 공구', '명령어', '단계', '수정일', '단계 사진', 'ID(고치지 마세요)']]);
  tab.getRange(3, 1, 1, 8).setValues([['E-901 옛 표기', '', '렌치', '',
    '1. 전압을 잰다  (기준: 24V)\n2. 벨트를 조인다\n   두 번째 줄  (공구: 렌치)\n3. 끝', '2026-01-01 10:00', '', 'g-901']]);
  const steps = gs.readGuideSheet(tab, 'ERROR_CODE')[0].steps;
  check('옛 "(기준: …)" 은 단계 값으로 · 글에서는 뺀다', steps[0].instruction === '전압을 잰다' && steps[0].expectedMetric === '24V',
        JSON.stringify(steps[0]));
  check('여러 줄 단계 끝의 "(공구: …)" 도 읽는다', steps[1].instruction.endsWith('두 번째 줄') && steps[1].expectedMetric === '렌치',
        JSON.stringify(steps[1]));
  check('값이 없는 단계는 빈 값', steps[2].instruction === '끝' && !steps[2].expectedMetric);
}

{
  console.log('[잠금] 다른 요청이 잠금을 쥐고 있으면 쓰기는 거절하고 반쯤 쓰지 않는다 · 받기는 된다 (⑮)');
  const before = call({ reports: 'pull', sheetName: '2026-09' }).rows.length;
  const invBefore = JSON.stringify(call({ inventory: 'pull' }).items);
  env.lockBusy = true;
  const writes = [
    call({ sheetName: '2026-09', headers: HEADERS, row: ['2026-09-30 10:00', '태블릿', '잠금매장', '', '', ''] }),
    call({ inventory: 'qty', ops: [{ vehicleName: 'x', partName: 'y', quantity: 1 }] }),
    call({ work: 'push', ops: [{ op: 'cat-add', kind: '로봇 이슈', name: '잠금 검사' }] }),
  ];
  // 재고 받기는 일부러 잠금을 쓴다 — 탭을 통째로 다시 쓰는 중에 읽으면 반쯤 쓴 표를 받는다
  const invRead = call({ inventory: 'pull' });
  const reads = [call({ reports: 'pull', sheetName: '2026-09' }), call({ guides: 'pull' })];
  env.lockBusy = false;
  check('쓰기는 잠금 시간 초과로 거절된다', writes.every((r) => r.ok === false && /Lock/i.test(String(r.error))),
        JSON.stringify(writes.map((r) => r.error)));
  check('거절된 쓰기는 아무것도 남기지 않는다',
        call({ reports: 'pull', sheetName: '2026-09' }).rows.length === before
        && JSON.stringify(call({ inventory: 'pull' }).items) === invBefore);
  check('이력 · 가이드 받기는 잠금 없이 된다', reads.every((r) => r.ok !== false), JSON.stringify(reads.map((r) => r.error || 'ok')));
  check('재고 받기는 쓰는 중이면 기다린다 (반쯤 쓴 표를 받지 않게)', invRead.ok === false);
}

{
  console.log('[날짜순] 운행일지 · 리포트 · 오류기록은 날짜 순서로 쌓인다 (v3.49.2)');
  const D = (id, date, before, after) => ({ id, date, dept: 'BS', driverName: '홍길동', odoBefore: before, odoAfter: after,
    fromPlace: '사무실', toPlace: '현장', note: '' });
  // 앱은 최근 것을 위에 두고, 다른 기기와 합칠 때 새 줄을 맨 끝에 붙인다 — 그 차례 그대로 온다
  call({ driving: 'push', vehicleName: '정렬 5868', info: {}, rows: [
    D('r3', '2026-10-03', 300, 350), D('r1', '2026-10-01', 100, 200), D('r5', '2026-10-02', 250, 300),
    D('r2', '2026-10-02', 200, 250), D('r0', '2025-12-30', 50, 100)] });
  const tab26 = ss.getSheetByName('운행일지 2026 정렬 5868');
  const ids26 = [6, 7, 8, 9].map((r) => tab26.getRange(r, 11).getValue()).join(',');
  check('운행일지는 사용일자순 — 같은 날은 계기판 거리순', ids26 === 'r1,r2,r5,r3', ids26);
  check('지난해 줄은 지난해 탭으로', ss.getSheetByName('운행일지 2025 정렬 5868').getRange(6, 11).getValue() === 'r0');
  const pulledSorted = call({ driving: 'pull', vehicleName: '정렬 5868', year: '2026' });
  check('읽어도 그 차례 그대로', pulledSorted.rows.map((r) => r.id).join(',') === 'r1,r2,r5,r3');

  // 리포트 — 지난 작업을 나중에 쓰면 그 작성일시 자리에 끼운다
  const H = ['작성일시', '작성자', '매장명', '증상'];
  const add = (at, store) => call({ sheetName: '2097-05', headers: H, row: [at, '태블릿', store, ''] });
  add('2097-05-03 09:00', 'A');
  add('2097-05-10 09:00', 'B');
  env.insertRowCalls.count = 0;
  const late = add('2097-05-20 09:00', 'C');
  check('평소(가장 최근)는 맨 끝에 붙고 줄을 끼우지 않는다', late.row === 5 && env.insertRowCalls.count === 0, `${late.row}행`);
  const past = add('2097-05-07 14:30', 'P');
  const rt = ss.getSheetByName('2097-05');
  const order = [3, 4, 5, 6].map((r) => rt.getRange(r, 3).getValue()).join(',');
  check('지난 작업은 그 날짜 자리에 들어간다', past.row === 4 && order === 'A,P,B,C', `${past.row}행 · ${order}`);
  const st = call({ reports: 'status', sheetName: '2097-05', row: 4, status: '조치 완료',      // 밀리기 전 줄 번호
    expect: { createdAt: '2097-05-10 09:00', store: 'B' } });
  check('밀린 줄도 작성일시 · 매장으로 찾아 바꾼다', st.ok === true && rt.getRange(5, 3).getValue() === 'B'
        && String(rt.getRange(5, 5).getValue() || rt.getRange(5, rt.getLastColumn()).getValue()) === '조치 완료', JSON.stringify(st).slice(0, 120));
  const first = add('2097-05-01 08:00', 'Z');
  check('맨 앞 날짜면 첫 줄로', first.row === 3 && rt.getRange(3, 3).getValue() === 'Z', `${first.row}행`);
  const same = add('2097-05-20 09:00', 'C2');
  check('같은 시각이면 뒤에 붙는다 (먼저 온 것이 위)', same.row === rt.getLastRow(), `${same.row}행`);

  // 오류기록 — 기기가 모아 보낸 것은 시각순
  call({ errors: 'push', device: '정렬기기', items: [
    { at: '2097-05-02 10:00', screen: 's', message: '둘째' }, { at: '2097-05-01 10:00', screen: 's', message: '첫째' }] });
  const et = ss.getSheetByName('오류기록');
  const last = et.getLastRow();
  check('오류기록도 시각순', et.getRange(last - 1, 5).getValue() === '첫째' && et.getRange(last, 5).getValue() === '둘째');

  // 이미 뒤섞인 탭 — 시트 메뉴 [현장 포털 → 날짜순으로 정리]
  gs.onOpen();
  const menu = env.menus().find((m) => m.title === '현장 포털');
  check('시트를 열면 [현장 포털] 메뉴가 생긴다', !!menu && menu.items.some((i) => i.fn === 'sortTabsByDate'),
        JSON.stringify(env.menus()));
  const messy = ss.insertSheet('운행일지 2026 뒤섞인차');
  messy.getRange(5, 1).setValue('③사용일자');
  [['2026-11-03', 30], ['2026-11-01', 10], ['2026-11-02', 20]].forEach(([d, km], i) => {
    messy.getRange(6 + i, 1).setValue(new Date(d + 'T00:00:00'));
    messy.getRange(6 + i, 5).setValue(km);
    messy.getRange(6 + i, 11).setValue('m' + km);
  });
  const mt = ss.insertSheet('2097-06');
  mt.getRange(2, 1, 1, 3).setValues([['작성일시', '작성자', '매장명']]);
  mt.getRange(3, 1, 3, 3).setValues([['2097-06-09 10:00', '가', 'X'], ['2097-06-02 10:00', '가', 'Y'], ['2097-06-05 10:00', '가', 'W']]);
  mt.links.set('4,3', [{ start: 0, end: 1, url: 'https://drive.google.com/y' }]);
  const pics = ss.insertSheet('2097-07');
  pics.getRange(2, 1, 1, 2).setValues([['작성일시', '매장명']]);
  pics.getRange(3, 1, 2, 2).setValues([['2097-07-09 10:00', '나중'], ['2097-07-01 10:00', '먼저']]);
  pics.images = [{}];
  const gap = ss.insertSheet('운행일지 2026 빈줄차');
  gap.getRange(6, 1).setValue('2026-11-02');
  gap.getRange(8, 1).setValue('2026-11-01');
  const res = gs.sortTabsByDate();
  const messyOrder = [6, 7, 8].map((r) => messy.getRange(r, 11).getValue()).join(',');
  check('운행일지 탭을 날짜순으로 정렬한다', messyOrder === 'm10,m20,m30' && res.sorted.includes('운행일지 2026 뒤섞인차'), messyOrder);
  check('리포트 월 탭도 — 링크가 줄을 따라간다', [3, 4, 5].map((r) => mt.getRange(r, 3).getValue()).join(',') === 'Y,W,X'
        && (mt.links.get('3,3') || [])[0]?.url === 'https://drive.google.com/y', JSON.stringify([...mt.links]));
  check('머리줄은 그대로', mt.getRange(2, 1).getValue() === '작성일시' && messy.getRange(5, 1).getValue() === '③사용일자');
  check('칸에 박힌 사진이 있는 탭은 건드리지 않는다', pics.getRange(3, 2).getValue() === '나중'
        && res.skipped.some((x) => x.startsWith('2097-07')), res.skipped.join(' / '));
  check('날짜 없는 줄이 낀 탭은 건드리지 않는다', gap.getRange(6, 1).getValue() === '2026-11-02'
        && res.skipped.some((x) => x.startsWith('운행일지 2026 빈줄차')));
  check('이미 날짜순인 탭은 손대지 않는다', !res.sorted.includes('운행일지 2026 정렬 5868') && !res.sorted.includes('2097-05'));
  check('정리 결과를 시트에 알린다', env.toasts.some((t) => /정렬함/.test(t.msg)), JSON.stringify(env.toasts));
  env.sortCalls.count = 0;
  const again = gs.sortTabsByDate();
  check('두 번 눌러도 다시 정렬하지 않는다', env.sortCalls.count === 0 && again.sorted.length === 0);
}

console.log('── 후속 방문 칸 — 있던 열을 밀지 않는다 · 새 달은 앞 달 차례 (v3.50)');
{
  // 실제 2026-11 탭의 열 차례 그대로 (옛 앱이 쓴 탭)
  const OLD = ['작성일시', '작성자', '리포트 번호', '매장명', '로봇 시리얼', '로봇 모델', '사용 부품', '현장 사진',
               '증상 요약', '원인', '조치 내용', '처리 결과', '이슈 유형', '고객사 리포트', '상태'];
  // 새 앱 기기 차례 — 후속 방문은 고객사 리포트 바로 뒤 (ensureFollowupField)
  const NEW = ['작성일시', '작성자', '리포트 번호', '고객사 리포트', '후속 방문', '매장명', '로봇 시리얼', '로봇 모델',
               '사용 부품', '이슈 유형', '현장 사진', '증상 요약', '원인', '조치 내용', '처리 결과', '상태'];
  const T = '2098-11';
  // 탭은 실제 11월 탭처럼 머리줄이 이미 있는 상태로 시작한다 (첫 업로드가 만들게 두면 앞 달 탭 차례를 따른다)
  const seeded = ss.insertSheet(T);
  seeded.getRange(2, 1, 1, OLD.length).setValues([OLD]);
  const rowOf = (heads, v) => heads.map((h) => (h in v ? v[h] : ''));
  const up = (heads, v, auto) => call({ sheetName: T, headers: heads, row: rowOf(heads, v),
    autoNumber: auto ? { label: '리포트 번호', date: auto } : undefined });
  const pull = () => call({ reports: 'pull', sheetName: T });
  const cell = (r, row, name) => row.cells[r.headers.indexOf(name)];

  up(OLD, { 작성일시: '2098-11-01 09:00', 작성자: '옛', '리포트 번호': 'P981101-01', 매장명: '앞매장',
            '조치 내용': '벨트 조임', '처리 결과': '재방문 필요', '고객사 리포트': 'C-1', 상태: '조치 진행 중' });
  up(OLD, { 작성일시: '2098-11-02 09:00', 작성자: '옛', '리포트 번호': 'P981102-01', 매장명: '옆매장',
            '조치 내용': '퓨즈 교체', 상태: '조치 완료' });
  let r = up(NEW, { 작성일시: '2098-11-05 09:00', 작성자: '새', '후속 방문': 'P981101-01', 매장명: '앞매장',
                    '조치 내용': '벨트 교체', 상태: '조치 진행 중' }, '981105');
  check('새 앱이 후속 방문을 담아 올릴 수 있다 · 리포트 번호도 그대로 매긴다', r.ok && r.reportNumber === 'P981105-01', JSON.stringify(r));
  let p = pull();
  const H = p.headers;
  check('★ 후속 방문 열은 맨 오른쪽(상태 뒤)에 붙고, 있던 열은 한 칸도 움직이지 않는다',
        H.join('|') === [...OLD, '후속 방문'].join('|'), H.join(' · '));
  const [a, b, c] = p.rows;
  check('★ 열이 끼어도 옛 줄 값은 제 이름 칸에 그대로 (매장 · 조치 · 고객사 · 상태)',
        cell(p, a, '매장명') === '앞매장' && cell(p, a, '조치 내용') === '벨트 조임' && cell(p, a, '고객사 리포트') === 'C-1'
        && cell(p, a, '상태') === '조치 진행 중' && cell(p, a, '후속 방문') === ''
        && cell(p, b, '상태') === '조치 완료' && cell(p, b, '매장명') === '옆매장', JSON.stringify([a.cells, b.cells]));
  check('새 줄은 이름대로 — 후속 방문엔 앞 번호, 조치 내용엔 조치',
        cell(p, c, '후속 방문') === 'P981101-01' && cell(p, c, '조치 내용') === '벨트 교체' && cell(p, c, '매장명') === '앞매장'
        && cell(p, c, '상태') === '조치 진행 중', JSON.stringify(c.cells));

  r = up(OLD, { 작성일시: '2098-11-06 09:00', 작성자: '옛', 매장명: '뒷매장', '조치 내용': '청소', 상태: '모니터링' }, '981106');
  p = pull();
  const d = p.rows[3];
  check('★ 열이 낀 뒤에 옛 앱이 올려도 칸이 밀리지 않는다 (후속 방문은 빈칸)',
        r.ok && cell(p, d, '매장명') === '뒷매장' && cell(p, d, '조치 내용') === '청소' && cell(p, d, '상태') === '모니터링'
        && cell(p, d, '후속 방문') === '' && cell(p, d, '리포트 번호') === 'P981106-01', JSON.stringify(d.cells));

  r = call({ reports: 'status', sheetName: T, row: a.row, status: '조치 완료',
             expect: { createdAt: '2098-11-01 09:00', store: '앞매장' } });
  p = pull();
  check('★ 열이 낀 뒤에도 옛 줄 상태 바꾸기가 상태 칸에 들어간다', r.ok && cell(p, p.rows[0], '상태') === '조치 완료'
        && cell(p, p.rows[0], '고객사 리포트') === 'C-1', JSON.stringify(r));

  // 옛 앱이 새 앱이 쓴 후속 리포트를 고친다 — 옛 앱 항목에도 후속 방문이 있으면 값을 그대로 들고 온다.
  // 시트 [리포트 항목] 에 후속 방문이 들어가 있으면 옛 앱도 그 칸을 받는다 (빈 글칸으로 보인다).
  const OLD_WITH = [...OLD.slice(0, -1), '후속 방문', '상태'];
  r = call({ reports: 'update', sheetName: T, row: c.row, expect: { createdAt: '2098-11-05 09:00', store: '앞매장' },
             headers: OLD_WITH, row_values: rowOf(OLD_WITH, { 작성일시: '2098-11-05 09:00', 작성자: '새', '리포트 번호': 'P981105-01',
               매장명: '앞매장', '조치 내용': '벨트 교체 · 장력 확인', '후속 방문': 'P981101-01', 상태: '조치 진행 중' }) });
  p = pull();
  const c2 = p.rows.find((x) => cell(p, x, '리포트 번호') === 'P981105-01');
  check('★ 옛 앱이 고쳐도 후속 방문 값이 남고 열이 늘지 않는다',
        r.ok && c2 && cell(p, c2, '후속 방문') === 'P981101-01' && cell(p, c2, '조치 내용') === '벨트 교체 · 장력 확인'
        && p.headers.length === OLD.length + 1, JSON.stringify(r) + ' ' + JSON.stringify(c2 && c2.cells));

  // 아직 항목을 안 받은 옛 앱 — 후속 방문 칸 자체를 모른다
  r = call({ reports: 'update', sheetName: T, row: c2.row, expect: { createdAt: '2098-11-05 09:00', store: '앞매장' },
             headers: OLD, row_values: rowOf(OLD, { 작성일시: '2098-11-05 09:00', 작성자: '새', '리포트 번호': 'P981105-01',
               매장명: '앞매장', '조치 내용': '벨트 교체 · 장력 확인 · 재점검', 상태: '조치 완료' }) });
  p = pull();
  const c3 = p.rows.find((x) => cell(p, x, '리포트 번호') === 'P981105-01');
  check('★ 후속 방문을 모르는 옛 앱이 고쳐도 그 칸 값은 지워지지 않는다',
        r.ok && c3 && cell(p, c3, '후속 방문') === 'P981101-01' && cell(p, c3, '상태') === '조치 완료'
        && cell(p, c3, '조치 내용') === '벨트 교체 · 장력 확인 · 재점검', JSON.stringify(c3 && c3.cells));

  // 다음 달 첫 업로드 — 새 앱(후속 방문이 고객사 리포트 뒤)이 올려도 앞 달(11월) 열 차례 그대로
  r = call({ sheetName: '2098-12', headers: NEW, row: rowOf(NEW, { 작성일시: '2098-12-01 09:00', 작성자: '새',
             매장명: '새달점', '후속 방문': 'P981105-01', '조치 내용': '점검', 상태: '조치 진행 중' }) });
  p = call({ reports: 'pull', sheetName: '2098-12' });
  check('★ 새 달 탭은 앞 달 탭과 같은 열 차례로 만든다 (후속 방문은 맨 오른쪽)',
        r.ok && r.created === true && p.headers.join('|') === [...OLD, '후속 방문'].join('|'), p.headers.join(' · '));
  check('새 달 첫 줄도 이름대로 들어간다', cell(p, p.rows[0], '매장명') === '새달점'
        && cell(p, p.rows[0], '후속 방문') === 'P981105-01' && cell(p, p.rows[0], '상태') === '조치 진행 중',
        JSON.stringify(p.rows[0] && p.rows[0].cells));
  // 옛 앱이 탭에 없는 새 항목을 들고 와도 가운데에 끼우지 않는다
  const OLD_PLUS = ['작성일시', '작성자', '리포트 번호', '매장명', '새 항목', '상태'];
  call({ sheetName: '2098-12', headers: OLD_PLUS, row: rowOf(OLD_PLUS, { 작성일시: '2098-12-02 09:00', 매장명: '끝점', '새 항목': 'x', 상태: '모니터링' }) });
  p = call({ reports: 'pull', sheetName: '2098-12' });
  check('★ 탭에 없는 항목은 언제나 맨 오른쪽에 붙는다',
        p.headers.join('|') === [...OLD, '후속 방문', '새 항목'].join('|')
        && cell(p, p.rows[1], '새 항목') === 'x' && cell(p, p.rows[1], '상태') === '모니터링', p.headers.join(' · '));
}

console.log('='.repeat(62));
if (failures.length) {
  console.log(`❌ 실패 ${failures.length}건: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('✅ 전부 통과 — Apps Script 가 실제로 동작합니다.');
