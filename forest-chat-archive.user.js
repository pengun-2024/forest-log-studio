// ==UserScript==
// @name         잠든숲 채팅 기록
// @namespace    forest-chat-archive
// @version      0.15.0
// @description  잠든숲의 지역·전체·동행 채팅을 저장하고, 고른 줄을 잠든숲 로그 공방으로 보내 꾸밀 수 있게 합니다.
// @match        https://charisioo.com/*
// @updateURL    https://pengun-2024.github.io/forest-log-studio/forest-chat-archive.user.js
// @downloadURL  https://pengun-2024.github.io/forest-log-studio/forest-chat-archive.user.js
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const CHANNELS = { place: '지역', all: '전체', party: '동행', trade: '거래' };
  const KINDS = { chat: '대사', action: '행동지문', system: '지문·시스템' };
  // 게임 화면 구조가 바뀌면 이 묶음만 고치면 돼요.
  const SELECTORS = {
    lists: '.gchat-log, .party-chat-log',
    partyList: '.party-chat-log',
    chatUi: '.gchat-dock, .gchat-launch, .party-chats',
    tab: '.gchat-tab',
    rowBody: '.gchat-text, .chat-text',
    rowTime: 'time[datetime]',
    rowAuthor: '.gchat-from, .chat-from, .lead-name',
    rowAction: '.gchat-act',
    rowSystem: '.gchat-system, [data-system="true"]',
    placeName: '.place-name',
    chatEditor: '.gchat-form input:not([type=hidden]), .gchat-form textarea, .party-chats .chat-form input',
    tradeDialog: 'dialog.trade-modal',
  };
  const LISTS = SELECTORS.lists;
  const CHAT_UI = SELECTORS.chatUi;
  // 로그 공방 주소: GitHub Pages에 올린 뒤 기록 관리 화면에서 바꿀 수 있어요.
  const DEFAULT_STUDIO_URL = 'https://pengun-2024.github.io/forest-log-studio/';
  const CONFIG = 'forest-chat-archive-settings';
  const PAGE_SIZE = 150;
  const FALLBACK_MS = 2500;
  const dateFormat = new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Seoul',
  });
  let settings = { automatic: false, autoPlace: true, autoPresence: false, recordAll: true, avatarUpdate: 'latest', minutes: 2, studioUrl: DEFAULT_STUDIO_URL };
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG));
    if (typeof saved?.automatic === 'boolean') settings.automatic = saved.automatic;
    if (typeof saved?.autoPlace === 'boolean') settings.autoPlace = saved.autoPlace;
    if (typeof saved?.autoPresence === 'boolean') settings.autoPresence = saved.autoPresence;
    if (typeof saved?.recordAll === 'boolean') settings.recordAll = saved.recordAll;
    if (['latest', 'history'].includes(saved?.avatarUpdate)) settings.avatarUpdate = saved.avatarUpdate;
    if (typeof saved?.studioUrl === 'string' && /^https:\/\/[^\s]+$/.test(saved.studioUrl)) settings.studioUrl = saved.studioUrl;
    if (Number.isInteger(saved?.minutes) && saved.minutes >= 1 && saved.minutes <= 30) {
      settings.minutes = saved.minutes;
    }
  } catch (_) { /* 기본 설정 사용 */ }

  const character = () => location.hash.match(/^#\/play\/([^/?#]+)/)?.[1] ?? '';
  const activeTab = () => document.querySelector(SELECTORS.tab + '[aria-selected="true"]')?.dataset.tab;
  const tab = (channel) => document.querySelector(SELECTORS.tab + '[data-tab="' + channel + '"]');
  const placeAlert = () => {
    const button = tab('place');
    return Boolean(button?.classList.contains('has-alert') || button?.getAttribute('aria-label')?.includes('(새 말)'));
  };
  const text = (node) => node?.textContent.trim() ?? '';

  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  const styles = `
    :host {
      position: fixed !important;
      inset: var(--fca-top, auto) var(--fca-right, max(14px, env(safe-area-inset-right))) var(--fca-bottom, max(18px, env(safe-area-inset-bottom))) var(--fca-left, auto) !important;
      z-index: 2147483646 !important;
      display: block;
      font: 14px/1.45 system-ui, sans-serif;
      color: #203128;
      color-scheme: light;
      text-align: left;
    }
    :host([hidden]), [hidden] { display: none !important; }
    *, *::before, *::after { box-sizing: border-box; }
    button, input, select { font: inherit; color: inherit; }
    button {
      cursor: pointer;
      border: 1px solid #9ab1a0;
      background: #edf5ee;
      border-radius: 8px;
      padding: 5px 10px;
    }
    button:disabled { opacity: .55; cursor: default; }
    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid #3e7658;
      outline-offset: 2px;
    }
    #launch {
      touch-action: none;
      user-select: none;
      cursor: grab;
      background: #254b38;
      color: #fff;
      border-color: #254b38;
      box-shadow: 0 3px 12px #172e2940;
    }
    section {
      position: fixed;
      inset: 50% auto auto 50%;
      transform: translate(-50%, -50%);
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: min(600px, calc(100vw - 24px));
      max-height: min(690px, calc(100vh - 28px));
      max-height: min(690px, calc(100dvh - 28px));
      overflow: auto;
      overscroll-behavior: contain;
      padding: 14px;
      background: #fffdf7;
      border: 1px solid #91a99a;
      border-radius: 14px;
      box-shadow: 0 12px 42px #162c2566;
    }
    header, .row {
      flex: none;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 8px;
      margin: 0;
    }
    header { justify-content: space-between; }
    header strong { font-size: 17px; }
    .row label { display: inline-flex; align-items: center; gap: 4px; }
    input:not([type=checkbox]), select {
      min-width: 0;
      max-width: 100%;
      background: #fff;
      border: 1px solid #9aaa9d;
      border-radius: 6px;
      padding: 5px;
    }
    input[type=number] { width: 60px; }
    input[type=search] { flex: 1 1 145px; }
    input[type=checkbox] { accent-color: #326747; }
    #status { flex: none; }
    #results {
      flex: 1 1 380px;
      min-height: min(110px, 22vh);
      overflow: auto;
      overscroll-behavior: contain;
      background: #fff;
      border: 1px solid #d5dfd6;
      border-radius: 8px;
      padding: 0 8px;
    }
    .entry {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      border-bottom: 1px solid #e1e7e2;
      padding: 8px 2px;
    }
    .entry:last-child { border-bottom: 0; }
    .entry input { flex: none; margin-top: 3px; }
    .entry span { min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
    small { display: block; color: #465b50; }
    #archive-controls, #management {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-height: 0;
      gap: 8px;
    }
    .trade-icons { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 5px; }
    .trade-icons svg { width: 22px; height: 22px; image-rendering: pixelated; }
    .entry.range-start { box-shadow: inset 3px 0 #326747; background: #e6f0e4; }
    #range-status { flex: none; }
    #studio-open { background: #254b38; border-color: #254b38; color: #fff; }
    .manage-group input[type=url] { flex: 1 1 260px; }
    #management { overflow: auto; }
    .manage-group { padding: 9px; border: 1px solid #d5dfd6; border-radius: 8px; }
    .manage-group > * + * { margin-top: 7px; }
    .danger { background: #fff3ee; border-color: #b58f83; color: #733a2d; }
  `;
  // Attach the stylesheet directly to the shadow root. An inline <style>
  // inserted into the page can be blocked by its Content Security Policy.
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    shadow.adoptedStyleSheets = [sheet];
  } catch (_) {
    const fallback = document.createElement('style');
    fallback.textContent = styles;
    shadow.append(fallback);
  }

  const markup = document.createElement('template');
  markup.innerHTML = `
    <section hidden aria-label="잠든숲 채팅 기록">
      <header><strong id="archive-heading">잠든숲 채팅 기록</strong><button id="close">닫기</button></header>
      <div id="archive-controls">
        <div class="row">
          <label><input id="automatic" type="checkbox"> 전체 자동 확인</label>
          <label><input id="minutes" type="number" min="1" max="30" aria-label="전체 확인 주기">분마다</label>
          <label><input id="auto-place" type="checkbox"> 지역 새 글 자동 확인</label>
          <label><input id="auto-presence" type="checkbox"> 인기척 팝업 자동 확인</label>
          <label><input id="record-all" type="checkbox"> 전체 채팅도 저장</label>
        </div>
        <small id="status" role="status"></small>
        <form class="row" id="filters">
          <select id="channel" aria-label="채널"><option value="">모든 채널</option><option value="place">지역</option><option value="all">전체</option><option value="party">동행</option><option value="trade">거래</option></select>
          <select id="kind" aria-label="유형"><option value="">모든 유형</option><option value="chat">대사</option><option value="action">행동지문</option><option value="system">지문·시스템</option></select>
          <input id="day" type="date" aria-label="날짜 (한국 시간)">
          <input id="query" type="search" placeholder="닉네임 또는 본문" aria-label="닉네임 또는 본문">
          <button type="submit">검색 · 새로 보기</button>
        </form>
        <div id="results"></div>
        <div class="row">
          <button id="older" hidden>이전 150줄</button>
          <button id="select">표시된 줄 선택</button>
          <button id="range-select" aria-pressed="false">범위 선택</button>
          <button id="clear">선택 해제</button>
          <span id="count"></span>
        </div>
        <small id="range-status" role="status" hidden></small>
        <div class="row">
          <button id="copy">선택 복사</button><button id="download">선택 TXT</button>
          <button id="studio-open">🌿 로그 공방에서 꾸미기</button>
          <button id="project-export">편집용 파일</button>
          <button id="manage-open">기록 관리</button>
          <small id="feedback" role="status"></small>
        </div>
      </div>
      <div id="management" hidden>
        <div class="row"><button id="manage-back">기록 목록으로</button><strong>기록 관리</strong></div>
        <div class="manage-group">
          <div class="row"><span id="manage-stats" role="status"></span><button id="manage-refresh">새로 계산</button></div>
          <div class="row">
            <button id="manage-backup">JSON 백업</button>
            <button id="manage-import">JSON 복원</button>
            <input id="manage-file" type="file" accept=".json,application/json" hidden>
          </div>
          <small>이 캐릭터의 채팅과 지문을 백업해요. 복원하면 기존 기록에 합쳐져요.</small>
        </div>
        <div class="manage-group">
          <div class="row">
            <span id="manage-selection"></span><button id="manage-delete-selected" class="danger">선택한 줄 삭제</button>
          </div>
          <div class="row">
            <label>한국 시간 기준 <input id="manage-day" type="date"></label>
            <button id="manage-delete-date" class="danger">이 날짜까지 삭제</button>
            <button id="manage-delete-all" class="danger">이 캐릭터 기록 전체 삭제</button>
          </div>
          <small>삭제한 줄이나 날짜 범위의 지난 기록은 자동으로 다시 저장되지 않아요.</small>
        </div>
        <div class="manage-group">
          <div class="row">
            <label for="studio-url">로그 공방 주소</label>
            <input id="studio-url" type="url" placeholder="https://아이디.github.io/forest-log-studio/" spellcheck="false">
            <button id="studio-url-save">저장</button>
          </div>
          <small>‘로그 공방에서 꾸미기’를 누르면 이 주소를 새 탭으로 열고 고른 줄을 바로 넘겨 줘요.</small>
        </div>
        <div class="manage-group">
          <div class="row">
            <label for="avatar-update">마주친 캐릭터의 프로필 사진이 바뀌면</label>
            <select id="avatar-update">
              <option value="latest">새 사진으로 바꾸기</option>
              <option value="history">예전 사진도 함께 남기기 (최대 6장)</option>
            </select>
          </div>
          <div class="row">
            <button id="launch-reset">‘채팅 기록’ 버튼 위치 처음으로</button>
          </div>
          <small>‘채팅 기록’ 버튼은 끌어서 원하는 곳으로 옮길 수 있어요.</small>
        </div>
        <small id="manage-message" role="status"></small>
      </div>
    </section>
    <button class="launch" id="launch" aria-expanded="false">채팅 기록</button>`;
  shadow.append(markup.content);

  const ui = (id) => shadow.getElementById(id);
  const panel = shadow.querySelector('section');
  const selected = new Map();
  let rangePicking = false;
  let rangeStart = null;
  let rangeReading = false;
  let rangeVersion = 0;
  let viewLoading = false;
  const seen = new Map();
  const pending = new Map();
  let databaseError = false;
  let settingsError = false;
  let lastCheck = null;
  let lastPlaceCheck = null;
  let lastPlaceAttempt = -Infinity;
  let writing = false;
  let captureCharacter = '';
  let check = null;
  let timer = null;
  let generation = 0;
  let results = [];
  let search = null;
  let pageBefore = null;

  document.body.append(host);
  ui('automatic').checked = settings.automatic;
  ui('auto-place').checked = settings.autoPlace;
  ui('auto-presence').checked = settings.autoPresence;
  ui('minutes').value = settings.minutes;
  ui('record-all').checked = settings.recordAll;
  ui('avatar-update').value = settings.avatarUpdate;

  function updateStatus() {
    const alert = placeAlert();
    const launchLabel = alert ? '채팅 기록 · 지역 새 글' : '채팅 기록';
    if (ui('launch').textContent !== launchLabel) ui('launch').textContent = launchLabel;
    const parts = [databaseError ? '기록 저장 오류 · 다시 시도 중' : '브라우저에 자동 저장 중'];
    if (structureWarning) parts.push('채팅창 구조가 바뀐 것 같아요 · 스크립트 업데이트를 확인해 주세요');
    if (settingsError) parts.push('설정을 브라우저에 저장하지 못했어요');
    if (alert) {
      parts.push('지역 새 글');
      if (!check && settings.autoPlace && activeTab() === 'all') {
        const reason = regionCheckBlocker();
        if (reason) parts.push(reason + ' 뒤 지역 확인');
      }
    }
    if (check) parts.push(CHANNELS[check.target] + ' 확인 중');
    if (lastCheck) parts.push('전체 확인 ' + dateFormat.format(lastCheck));
    if (lastPlaceCheck) parts.push('지역 확인 ' + dateFormat.format(lastPlaceCheck));
    const message = parts.join(' · ');
    if (ui('status').textContent !== message) ui('status').textContent = message;
  }

  let dbPromise;
  function database() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('forest-chat-archive', 6);
      request.onupgradeneeded = (event) => {
        const db = request.result;
        if (event.oldVersion < 1) {
          const store = db.createObjectStore('logs', { keyPath: 'key' });
          store.createIndex('timeline', ['character', 'time', 'key']);
        }
        if (event.oldVersion < 2) db.createObjectStore('imageProfiles', { keyPath: 'key' });
        if (event.oldVersion < 3) db.createObjectStore('nearbyAvatars', { keyPath: 'key' });
        if (event.oldVersion < 4) {
          const rules = db.createObjectStore('logRetention', { keyPath: 'key' });
          rules.createIndex('markerTime', ['character', 'time']);
        }
        if (event.oldVersion < 5) db.createObjectStore('imageFonts', { keyPath: 'key' });
        if (event.oldVersion < 6) {
          const presets = db.createObjectStore('imagePresets', { keyPath: 'key' });
          presets.createIndex('scope', 'scope');
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
    return dbPromise;
  }

  async function flush() {
    if (writing || !pending.size) return;
    writing = true;
    const batch = [...pending.values()];
    try {
      await writeCaptured(batch);
      for (const entry of batch) {
        if (pending.get(entry.key) === entry) pending.delete(entry.key);
        seen.set(entry.key, Boolean(entry.location));
      }
      while (seen.size > 5000) seen.delete(seen.keys().next().value);
      databaseError = false;
    } catch (error) {
      console.warn('[잠든숲 채팅 기록] 저장 실패', error);
      databaseError = true;
    } finally {
      writing = false;
      updateStatus();
      if (pending.size) setTimeout(flush, databaseError ? 5000 : 0);
    }
  }

  function regionalLocation() {
    const name = text(document.querySelector(SELECTORS.placeName));
    const label = text(tab('place')?.querySelector('span'));
    const namedTab = label === '지역' ? '' : label;
    if (name && namedTab && name !== namedTab) return '';
    return namedTab || name;
  }

  // 이미 읽은 줄은 내용이 바뀌지 않았으면 다시 읽지 않아요.
  let processedRows = new WeakMap();
  let structureWarning = false;
  let unreadableRounds = 0;
  let captureTimer = null;

  function scheduleCapture() {
    if (captureTimer) return;
    captureTimer = setTimeout(() => {
      captureTimer = null;
      capture();
    }, 150);
  }

  function checkStructure(rows, readable) {
    const chatVisible = Boolean(document.querySelector(CHAT_UI));
    const broken = chatVisible && rows > 0 && readable === 0;
    unreadableRounds = broken ? unreadableRounds + 1 : 0;
    const warning = unreadableRounds >= 3;
    if (warning !== structureWarning) {
      structureWarning = warning;
      if (warning) console.warn('[잠든숲 채팅 기록] 채팅 줄을 읽지 못했어요. 게임 화면 구조가 바뀌었을 수 있어요.');
      updateStatus();
    }
  }

  function capture() {
    clearTimeout(captureTimer);
    captureTimer = null;
    const scope = character();
    if (!scope || scope !== captureCharacter) return;
    syncSpeakerArea();
    let newSpeaker = false;
    let rows = 0;
    let readable = 0;
    for (const list of document.querySelectorAll(LISTS)) {
      const channel = list.matches(SELECTORS.partyList) ? 'party' : list.dataset.box;
      if (!(channel in CHANNELS)) continue;
      if (channel === 'all' && !settings.recordAll) continue;
      const location = channel === 'place' && activeTab() === 'place' ? regionalLocation() : '';

      for (const row of list.children) {
        if (row.tagName !== 'LI') continue;
        rows++;
        const signature = scope + '\u0001' + location + '\u0001' + row.textContent;
        if (processedRows.get(row) === signature) {
          readable++;
          continue;
        }
        const body = text(row.querySelector(SELECTORS.rowBody));
        const time = Date.parse(row.querySelector(SELECTORS.rowTime)?.dateTime);
        if (!body || !Number.isFinite(time)) continue;
        readable++;
        processedRows.set(row, signature);

        const author = text(row.querySelector(SELECTORS.rowAuthor))
          || (row.querySelector(SELECTORS.rowAction)?.getAttribute('aria-label') ?? '').split('의 말 —')[0];
        let kind = 'chat';
        if (row.querySelector(SELECTORS.rowAction)) kind = 'action';
        else if (row.matches(SELECTORS.rowSystem)) kind = 'system';
        if (channel === 'place' && author && author !== '누군가' && !regionalSpeakers.has(author)) {
          regionalSpeakers.add(author);
          if (regionalSpeakers.size > 500) regionalSpeakers.delete(regionalSpeakers.values().next().value);
          newSpeaker = true;
        }
        const key = JSON.stringify([scope, channel, row.dataset.id || [time, author, body]]);
        const queued = pending.get(key);
        const needsLocation = location && !seen.get(key) && !queued?.location;
        if ((!seen.has(key) && !queued) || needsLocation) {
          pending.set(key, { key, character: scope, channel, kind, author, body, time,
            ...(location ? { location } : {}) });
        }
      }
    }
    checkStructure(rows, readable);
    if (newSpeaker) scheduleNearbyAvatars();
    void flush();
  }

  const CHAT_EDITOR = SELECTORS.chatEditor;
  let composingChat = null;

  function isChatEditorFocused() {
    return Boolean(document.activeElement?.matches?.(CHAT_EDITOR));
  }

  function isWritingChat() {
    if (isChatEditorFocused()) return true;
    if (composingChat?.isConnected && composingChat === document.activeElement) return true;
    return [...document.querySelectorAll(CHAT_EDITOR)].some((field) =>
      field.getClientRects().length && field.value.length > 0);
  }

  function regionCheckBlocker() {
    if (document.querySelector('dialog[open]')) return '팝업을 닫은';
    if (isChatEditorFocused()) return '채팅 입력칸에서 나온';
    if (isWritingChat()) return '채팅 작성이 끝난';
    return '';
  }

  function finishCheck(restore, captured = false) {
    if (!check) return;
    const current = check;
    check = null;
    clearTimeout(current.timeout);
    clearTimeout(current.settle);
    if (captured) {
      if (current.target === 'all') lastCheck = Date.now();
      else lastPlaceCheck = Date.now();
    }
    if (restore && character() === current.character && activeTab() === current.target && !isWritingChat()) {
      tab(current.origin)?.click();
    }
    updateStatus();
  }

  function monitorCheck() {
    const current = check;
    if (!current) return;
    if (current.character !== character() || isWritingChat()) {
      finishCheck(false);
      return;
    }

    const ready = activeTab() === current.target
      && document.querySelector('.gchat-log[data-box="' + current.target + '"]');
    if (current.target === 'all' && placeAlert() && activeTab() === 'all') {
      finishCheck(true, Boolean(ready));
    } else if (ready && !current.settle) {
      current.settle = setTimeout(() => {
        if (check !== current) return;
        const stillReady = activeTab() === current.target
          && document.querySelector('.gchat-log[data-box="' + current.target + '"]');
        if (stillReady) capture();
        finishCheck(true, Boolean(stillReady));
      }, 600);
    }
  }

  function startCheck(target, origin) {
    const regional = target === 'place';
    if (check || !character() || activeTab() !== origin
        || (!regional && (document.hidden || !panel.hidden))
        || isWritingChat() || document.querySelector('dialog[open]')) return false;
    const button = tab(target);
    if (!button || button.disabled) return false;
    capture();
    check = {
      character: character(), target, origin,
      timeout: setTimeout(() => finishCheck(true), FALLBACK_MS),
    };
    updateStatus();
    button.click();
    monitorCheck();
    return true;
  }

  function checkAll() {
    if (settings.automatic && settings.recordAll && !placeAlert()) startCheck('all', 'place');
  }

  function checkPlaceAlert() {
    if (!settings.autoPlace || !placeAlert() || activeTab() !== 'all' || check) return;
    if (Date.now() - lastPlaceAttempt < 5000) return;
    if (startCheck('place', 'all')) lastPlaceAttempt = Date.now();
    else updateStatus();
  }

  function resetTimer() {
    clearInterval(timer);
    if (settings.automatic) timer = setInterval(checkAll, settings.minutes * 60_000);
  }

  function saveSettings() {
    settings.automatic = ui('automatic').checked;
    settings.autoPlace = ui('auto-place').checked;
    settings.autoPresence = ui('auto-presence').checked;
    settings.recordAll = ui('record-all').checked;
    settings.avatarUpdate = ui('avatar-update').value === 'history' ? 'history' : 'latest';
    settings.minutes = Math.min(30, Math.max(1, Math.round(Number(ui('minutes').value) || 2)));
    ui('minutes').value = settings.minutes;
    try {
      localStorage.setItem(CONFIG, JSON.stringify(settings));
      settingsError = false;
    } catch (_) {
      settingsError = true;
    }
    finishCheck(true);
    resetTimer();
    confirmPresencePopup();
    checkPlaceAlert();
    updateStatus();
  }

  function formatEntry(entry) {
    const label = CHANNELS[entry.channel];
    const when = dateFormat.format(entry.time);
    if (entry.kind === 'chat') return '[' + when + ' · ' + label + '] ' + entry.author + ': ' + entry.body;
    return '[' + when + ' · ' + label + ' · ' + KINDS[entry.kind] + '] ' + entry.body;
  }

  function setRangeMode(enabled) {
    rangePicking = enabled;
    rangeStart = null;
    rangeReading = false;
    rangeVersion++;
    updateSelection();
  }

  function matchesLog(entry, filters) {
    return (!filters.channel || entry.channel === filters.channel)
      && (!filters.kind || entry.kind === filters.kind)
      && (entry.author + '\n' + entry.body).toLowerCase().includes(filters.query);
  }

  async function readSelectionRange(start, end, filters) {
    const first = [filters.character, start.time, start.key];
    const last = [filters.character, end.time, end.key];
    const range = indexedDB.cmp(first, last) <= 0
      ? IDBKeyRange.bound(first, last) : IDBKeyRange.bound(last, first);
    const db = await database();
    const tx = db.transaction('logs');
    const done = transactionDone(tx);
    const entries = [];
    const request = tx.objectStore('logs').index('timeline').openCursor(range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (matchesLog(cursor.value, filters)) entries.push(cursor.value);
      cursor.continue();
    };
    await done;
    return entries;
  }

  async function chooseRangeEndpoint(entry) {
    if (rangeReading || !search) return;
    if (!rangeStart) {
      rangeStart = entry;
      updateSelection();
      return;
    }
    const token = ++rangeVersion;
    rangeReading = true;
    updateSelection();
    try {
      const entries = await readSelectionRange(rangeStart, entry, search);
      if (token !== rangeVersion) return;
      for (const row of entries) selected.set(row.key, row);
      setRangeMode(false);
      ui('feedback').textContent = '범위 ' + entries.length.toLocaleString('ko-KR') + '줄을 선택했어요.';
    } catch (_) {
      if (token !== rangeVersion) return;
      rangeReading = false;
      updateSelection();
      ui('feedback').textContent = '선택 범위를 읽지 못했어요.';
    }
  }

  function updateSelection() {
    ui('count').textContent = selected.size + '줄 선택';
    ui('studio-open').disabled = sendingToStudio || !selected.size;
    ui('copy').disabled = ui('download').disabled = ui('clear').disabled = !selected.size;
    ui('select').disabled = !results.length;
    ui('project-export').disabled = exportingProject || !selected.size;
    ui('range-select').disabled = !results.length && !rangePicking;
    ui('range-select').setAttribute('aria-pressed', String(rangePicking));
    ui('range-select').textContent = rangePicking ? '범위 선택 취소' : '범위 선택';
    ui('range-status').hidden = !rangePicking;
    ui('range-status').textContent = rangeReading ? '선택 범위를 읽는 중…' : rangeStart
      ? '끝 줄을 눌러 주세요. 이전 기록으로 넘어가서 고를 수도 있어요.'
      : '시작 줄을 눌러 주세요.';
    for (const row of ui('results').querySelectorAll('.entry')) {
      const key = row.dataset.key;
      row.querySelector('input').checked = selected.has(key);
      row.classList.toggle('range-start', key === rangeStart?.key);
    }
  }

  function render() {
    const container = ui('results');
    const fragment = document.createDocumentFragment();
    for (const entry of results) {
      const label = document.createElement('label');
      label.className = 'entry';
      label.dataset.key = entry.key;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.has(entry.key);
      checkbox.addEventListener('change', () => {
        if (rangePicking) {
          checkbox.checked = selected.has(entry.key);
          if (!viewLoading) void chooseRangeEndpoint(entry);
          return;
        }
        if (checkbox.checked) selected.set(entry.key, entry);
        else selected.delete(entry.key);
        updateSelection();
      });
      const body = document.createElement('span');
      const info = document.createElement('small');
      info.textContent = [dateFormat.format(entry.time), entry.location || CHANNELS[entry.channel], KINDS[entry.kind], entry.author]
        .filter(Boolean).join(' · ');
      body.append(info, document.createTextNode(entry.body));
      if (entry.tradeOffer) {
        const icons = document.createElement('span');
        icons.className = 'trade-icons';
        for (const side of entry.tradeOffer) {
          for (const item of side.items) {
            const icon = parseTradeSvg(item.svg);
            if (!icon) continue;
            icon.setAttribute('aria-label', item.name);
            const label = document.createElementNS(SVG_NS, 'title');
            label.textContent = item.name;
            icon.prepend(label);
            icons.append(icon);
          }
        }
        if (icons.children.length) body.append(icons);
      }
      label.append(checkbox, body);
      fragment.append(label);
    }
    if (!results.length) fragment.append('해당하는 기록이 없어요.');
    container.replaceChildren(fragment);
    ui('older').hidden = !pageBefore;
    updateSelection();
  }

  async function readPage(filters, before) {
    const db = await database();
    const start = filters.day ? Date.parse(filters.day + 'T00:00:00+09:00') : 0;
    const end = filters.day ? start + 86_400_000 : 8_640_000_000_000_000;
    const scope = filters.character;
    const range = IDBKeyRange.bound([scope, start], before || [scope, end], false, true);

    return new Promise((resolve, reject) => {
      const entries = [];
      const request = db.transaction('logs').objectStore('logs').index('timeline').openCursor(range, 'prev');
      let lastKey = null;
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve({ entries, next: null });
        const entry = cursor.value;
        if (matchesLog(entry, filters)) {
          if (entries.length === PAGE_SIZE) return resolve({ entries, next: lastKey });
          entries.push(entry);
          lastKey = cursor.key;
        }
        cursor.continue();
      };
    });
  }

  async function showPage(older = false) {
    if (!character()) return;
    const version = ++generation;
    viewLoading = true;
    ui('feedback').textContent = '기록을 읽는 중…';
    ui('older').disabled = true;
    if (!older) {
      setRangeMode(false);
      search = {
        character: character(),
        channel: ui('channel').value,
        kind: ui('kind').value,
        day: ui('day').value,
        query: ui('query').value.trim().toLowerCase(),
      };
    }
    try {
      const { entries, next } = await readPage(search, older ? pageBefore : null);
      if (version !== generation) return;
      results = entries;
      pageBefore = next;
      render();
      ui('feedback').textContent = '';
    } catch (error) {
      if (version !== generation) return;
      console.warn('[잠든숲 채팅 기록] 조회 실패', error);
      ui('feedback').textContent = '기록을 읽지 못했어요.';
    } finally {
      if (version === generation) {
        viewLoading = false;
        ui('older').disabled = false;
      }
    }
  }

  function togglePanel(open) {
    panel.hidden = !open;
    ui('launch').setAttribute('aria-expanded', String(open));
    if (open) {
      finishCheck(true);
      void showPage();
    } else {
      closeManagement();
      setRangeMode(false);
      checkPlaceAlert();
    }
  }

  function exportText() {
    return orderedSelection().map(formatEntry).join('\n');
  }

  function orderedSelection() {
    return [...selected.values()].sort((a, b) => a.time - b.time);
  }

  function profileKey(scope, name) {
    return JSON.stringify([scope, name]);
  }

  function pngBlob(surface) {
    return new Promise((resolve, reject) => surface.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('PNG encode failed')),
      'image/png'
    ));
  }

  async function cropAvatar(file) {
    if (!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(file.type)) {
      throw new Error('PNG, JPG, WebP, GIF, AVIF 이미지를 선택해 주세요.');
    }
    if (file.size > 12 * 1024 * 1024) throw new Error('12MB 이하의 이미지를 선택해 주세요.');
    const original = await createImageBitmap(file);
    try {
      const surface = document.createElement('canvas');
      surface.width = surface.height = 192;
      const size = Math.min(original.width, original.height);
      surface.getContext('2d').drawImage(original, (original.width - size) / 2, (original.height - size) / 2,
        size, size, 0, 0, 192, 192);
      return await pngBlob(surface);
    } finally {
      original.close();
    }
  }

  const AVATAR_UI = '.nearby-list, .profile-head, .place-name';
  const regionalSpeakers = new Set();
  let speakerArea = '';

  function syncSpeakerArea() {
    const area = text(document.querySelector('.place-name')) || text(tab('place')?.querySelector('span'));
    if (!area || area === '지역' || area === speakerArea) return;
    if (speakerArea) regionalSpeakers.clear();
    speakerArea = area;
  }

  const avatarJobs = new Map();
  const avatarSeen = new Map();
  const AVATAR_RECHECK_MS = 10 * 60_000;
  let avatarTimer;

  function nearbyAvatars() {
    const candidates = new Map();
    function add(name, image) {
      const src = image?.getAttribute('src');
      if (!name || !src) return;
      let url;
      try {
        url = new URL(src, location.origin);
      } catch (_) {
        return;
      }
      const id = url.pathname.match(/^\/api\/characters\/([\da-f-]{36})\/avatar$/i)?.[1];
      if (!id || url.origin !== location.origin) return;
      const previous = candidates.get(name);
      if (previous === null) return;
      candidates.set(name, previous && previous.id !== id ? null : { id, url: url.href });
    }

    for (const row of document.querySelectorAll('.nearby-list > li')) {
      const name = text(row.querySelector('.nearby-line1 .name-btn'));
      if (regionalSpeakers.has(name)) add(name, row.querySelector('.nearby-photo img'));
    }
    for (const header of document.querySelectorAll('.profile-head')) {
      add(text(header.querySelector('.profile-name')), header.querySelector('.avatar img'));
    }
    return candidates;
  }

  function readAvatar(db, key) {
    return new Promise((resolve, reject) => {
      const request = db.transaction('nearbyAvatars').objectStore('nearbyAvatars').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function blobHash(blob) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // 다시 마주칠 때마다 사진을 받아 보고, 예전과 다르면 새 사진으로 바꾸거나(기본) 예전 사진도 함께 남겨요.
  async function cacheAvatar(key, candidate) {
    const db = await database();
    const saved = await readAvatar(db, key);
    if (saved?.ambiguous) return;
    const ambiguous = !candidate || Boolean(saved && saved.id !== candidate.id);
    let record = { key, ambiguous: true };
    if (!ambiguous) {
      const response = await fetch(candidate.url, {
        credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(6500),
      });
      if (!response.ok) throw new Error('프로필 사진 응답 오류');
      const avatar = await cropAvatar(await response.blob());
      const hash = await blobHash(avatar);
      const savedHash = saved?.avatar ? saved.hash ?? await blobHash(saved.avatar) : '';
      if (saved && savedHash === hash) {
        if (saved.url === candidate.url && saved.hash) return;
        record = { ...saved, ...candidate, hash };
      } else {
        let history = [];
        if (settings.avatarUpdate === 'history' && saved?.avatar) {
          history = [{ avatar: saved.avatar, hash: savedHash, savedAt: saved.savedAt ?? 0 }, ...(saved.history ?? [])]
            .filter((item) => item?.avatar instanceof Blob && item.hash !== hash).slice(0, 5);
        }
        record = { key, ...candidate, avatar, hash, savedAt: Date.now(), history };
      }
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('nearbyAvatars', 'readwrite');
      const store = tx.objectStore('nearbyAvatars');
      const current = store.get(key);
      current.onsuccess = () => {
        const previous = current.result;
        if (previous?.ambiguous) return;
        if (!record.ambiguous && previous && previous.id !== record.id) store.put({ key, ambiguous: true });
        else store.put(record);
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  }

  function captureNearbyAvatars() {
    const scope = character();
    if (!scope || scope !== captureCharacter) return;
    syncSpeakerArea();
    for (const [name, candidate] of nearbyAvatars()) {
      const key = profileKey(scope, name);
      const source = candidate?.url ?? null;
      const checked = avatarSeen.get(key);
      if (checked && checked.source === source && Date.now() - checked.at < AVATAR_RECHECK_MS) continue;
      avatarSeen.set(key, { source, at: Date.now() });
      const previous = avatarJobs.get(key);
      const job = Promise.resolve(previous).then(() => cacheAvatar(key, candidate)).catch(() => {
        setTimeout(() => {
          if (avatarSeen.get(key)?.source === source) avatarSeen.delete(key);
        }, 60_000);
      }).finally(() => {
        if (avatarJobs.get(key) === job) avatarJobs.delete(key);
      });
      avatarJobs.set(key, job);
    }
  }

  function scheduleNearbyAvatars() {
    if (avatarTimer) return;
    avatarTimer = setTimeout(() => {
      avatarTimer = null;
      captureNearbyAvatars();
    }, 250);
  }

  // ‘채팅 기록’ 버튼 끌어서 옮기기
  const LAUNCH_POSITION = 'forest-chat-archive-launch';
  let launchPosition = null;
  let suppressLaunchClick = false;
  try {
    const saved = JSON.parse(localStorage.getItem(LAUNCH_POSITION));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) launchPosition = saved;
  } catch (_) { /* 기본 위치 */ }

  function placeLauncher() {
    if (!launchPosition) {
      for (const name of ['--fca-top', '--fca-left', '--fca-right', '--fca-bottom']) host.style.removeProperty(name);
      return;
    }
    const box = ui('launch').getBoundingClientRect();
    const width = box.width || 110;
    const height = box.height || 34;
    const left = Math.min(Math.max(4, launchPosition.x * window.innerWidth), Math.max(4, window.innerWidth - width - 4));
    const top = Math.min(Math.max(4, launchPosition.y * window.innerHeight), Math.max(4, window.innerHeight - height - 4));
    host.style.setProperty('--fca-left', Math.round(left) + 'px');
    host.style.setProperty('--fca-top', Math.round(top) + 'px');
    host.style.setProperty('--fca-right', 'auto');
    host.style.setProperty('--fca-bottom', 'auto');
  }

  ui('launch').addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const button = ui('launch');
    const box = button.getBoundingClientRect();
    const offsetX = event.clientX - box.left;
    const offsetY = event.clientY - box.top;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    button.setPointerCapture(event.pointerId);
    const move = (e) => {
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
      dragging = true;
      button.style.cursor = 'grabbing';
      launchPosition = { x: (e.clientX - offsetX) / window.innerWidth, y: (e.clientY - offsetY) / window.innerHeight };
      placeLauncher();
    };
    const up = () => {
      button.removeEventListener('pointermove', move);
      button.removeEventListener('pointerup', up);
      button.removeEventListener('pointercancel', up);
      button.style.cursor = '';
      if (!dragging) return;
      suppressLaunchClick = true;
      setTimeout(() => { suppressLaunchClick = false; }, 0);
      try { localStorage.setItem(LAUNCH_POSITION, JSON.stringify(launchPosition)); } catch (_) { /* 이번에만 적용 */ }
    };
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
  });
  window.addEventListener('resize', placeLauncher);
  ui('launch-reset').addEventListener('click', () => {
    launchPosition = null;
    try { localStorage.removeItem(LAUNCH_POSITION); } catch (_) { /* 무시 */ }
    placeLauncher();
    ui('manage-message').textContent = '버튼을 처음 자리로 옮겼어요.';
  });
  requestAnimationFrame(placeLauncher);
  ui('launch').addEventListener('click', () => {
    if (suppressLaunchClick) return;
    togglePanel(panel.hidden);
  });
  ui('close').addEventListener('click', () => togglePanel(false));
  ui('automatic').addEventListener('change', saveSettings);
  ui('auto-place').addEventListener('change', saveSettings);
  ui('auto-presence').addEventListener('change', saveSettings);
  ui('record-all').addEventListener('change', saveSettings);
  ui('avatar-update').addEventListener('change', saveSettings);
  ui('minutes').addEventListener('change', saveSettings);
  ui('filters').addEventListener('submit', (event) => {
    event.preventDefault();
    void showPage();
  });
  ui('older').addEventListener('click', () => void showPage(true));
  ui('select').addEventListener('click', () => {
    for (const entry of results) selected.set(entry.key, entry);
    render();
  });
  ui('range-select').addEventListener('click', () => setRangeMode(!rangePicking));
  ui('clear').addEventListener('click', () => {
    setRangeMode(false);
    selected.clear();
    render();
  });
  ui('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(exportText());
      ui('feedback').textContent = '복사했어요.';
    } catch (_) {
      ui('feedback').textContent = '복사할 수 없어요. TXT로 받을 수 있어요.';
    }
  });
  function exportFilename() {
    return '잠든숲-채팅-' + new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  ui('download').addEventListener('click', () => {
    const blob = new Blob(['\uFEFF', exportText(), '\n'], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, exportFilename() + '.txt');
  });

  const BACKUP_FORMAT = 'forest-chat-archive';
  const BACKUP_VERSION = 1;
  const END_OF_TIME = 8_640_000_000_000_000;
  const encoder = new TextEncoder();
  let managing = false;
  let manageGeneration = 0;

  function logRange(scope, end = END_OF_TIME) {
    return IDBKeyRange.bound([scope, 0], [scope, end], false, true);
  }

  function transactionDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error ?? new Error('기록 처리 중단'));
    });
  }

  async function messageMarker(entry) {
    const identifier = JSON.parse(entry.key)[2];
    let token = identifier;
    if (Array.isArray(identifier)) {
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(identifier)));
      token = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    return [entry.character, 'message', entry.channel, token];
  }

  async function writeCaptured(batch) {
    const db = await database();
    const markers = await Promise.all(batch.map(messageMarker));
    const tx = db.transaction(['logs', 'logRetention'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('logs');
    const rules = tx.objectStore('logRetention');
    const grouped = new Map();
    batch.forEach((entry, index) => {
      if (!grouped.has(entry.character)) grouped.set(entry.character, []);
      grouped.get(entry.character).push({ entry, marker: markers[index] });
    });
    for (const [scope, items] of grouped) {
      const cutoff = rules.get([scope, 'before']);
      cutoff.onsuccess = () => {
        for (const {entry, marker} of items) {
          if (entry.time < (cutoff.result?.end ?? 0)) continue;
          const deleted = rules.getKey(marker);
          deleted.onsuccess = () => {
            if (deleted.result !== undefined) return;
            if (entry.channel !== 'place') {
              store.put(entry);
              return;
            }
            const saved = store.get(entry.key);
            saved.onsuccess = () => {
              const location = saved.result?.location || entry.location;
              store.put(location ? { ...entry, location } : entry);
            };
          };
        }
      };
    }
    await done;
  }

  async function readLogData(scope, backup) {
    const db = await database();
    const tx = db.transaction('logs');
    const done = transactionDone(tx);
    const request = tx.objectStore('logs').index('timeline').openCursor(logRange(scope));
    const parts = [];
    let chunk = '';
    let bytes = 0;
    let count = 0;
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const line = JSON.stringify(cursor.value);
      bytes += encoder.encode(line).length + (count ? 1 : 0);
      if (backup) {
        chunk += (count ? ',\n' : '\n') + line;
        if (chunk.length >= 65536) {
          parts.push(chunk);
          chunk = '';
        }
      }
      count++;
      cursor.continue();
    };
    await done;
    if (chunk) parts.push(chunk);
    return { count, bytes, parts };
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes.toLocaleString('ko-KR') + ' B';
    const scale = bytes < 1024 ** 2 ? 1024 : 1024 ** 2;
    return (bytes / scale).toLocaleString('ko-KR', { maximumFractionDigits: 1 })
      + (scale === 1024 ? ' KB' : ' MB');
  }

  async function deleteSelection(entries) {
    const db = await database();
    const markers = await Promise.all(entries.map(messageMarker));
    const tx = db.transaction(['logs', 'logRetention'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('logs');
    const rules = tx.objectStore('logRetention');
    entries.forEach((entry, index) => {
      store.delete(entry.key);
      rules.put({ key: markers[index], character: entry.character, time: entry.time });
    });
    await done;
  }

  async function deleteHistory(scope, end, everything) {
    const db = await database();
    const tx = db.transaction(['logs', 'logRetention'], 'readwrite');
    const done = transactionDone(tx);
    const timeline = tx.objectStore('logs').index('timeline');
    const rules = tx.objectStore('logRetention');
    const cutoff = rules.get([scope, 'before']);
    const request = timeline.openCursor(logRange(scope, everything ? END_OF_TIME : end), 'prev');
    let count = 0;
    let stopBefore = end;
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        if (everything && count === 0) stopBefore = Math.max(stopBefore, cursor.key[1] + 1);
        cursor.delete();
        count++;
        cursor.continue();
        return;
      }
      const cutoffKey = [scope, 'before'];
      rules.put({ key: cutoffKey, end: Math.max(stopBefore, cutoff.result?.end ?? 0) });
      const oldMarkers = rules.index('markerTime').openCursor(logRange(scope, stopBefore));
      oldMarkers.onsuccess = () => {
        const marker = oldMarkers.result;
        if (marker) {
          marker.delete();
          marker.continue();
        }
      };
    };
    await done;
    return { count, end: everything ? END_OF_TIME : end };
  }

  function parseBackup(file, scope) {
    if (file?.format !== BACKUP_FORMAT || file.version !== BACKUP_VERSION || !Array.isArray(file.logs)) {
      throw new Error('잠든숲 채팅 기록에서 만든 JSON 백업을 선택해 주세요.');
    }
    if (file.character !== scope) throw new Error('이 백업은 다른 캐릭터의 기록이에요.');
    const entries = new Map();
    for (const entry of file.logs) {
      if (!entry || entry.character !== scope || !Object.hasOwn(CHANNELS, entry.channel)
          || !Object.hasOwn(KINDS, entry.kind) || !Number.isInteger(entry.time)
          || entry.time < 0 || entry.time >= END_OF_TIME || typeof entry.author !== 'string'
          || typeof entry.body !== 'string' || !entry.body || typeof entry.key !== 'string') {
        throw new Error('백업에 읽을 수 없는 채팅 줄이 있어요.');
      }
      let key;
      try {
        key = JSON.parse(entry.key);
      } catch (_) {
        throw new Error('백업의 메시지 번호를 읽을 수 없어요.');
      }
      const identifier = key?.[2];
      if (!Array.isArray(key) || key.length !== 3 || key[0] !== scope || key[1] !== entry.channel
          || JSON.stringify(key) !== entry.key
          || (typeof identifier !== 'string' && JSON.stringify(identifier)
            !== JSON.stringify([entry.time, entry.author, entry.body]))) {
        throw new Error('백업의 메시지 번호가 채팅 내용과 일치하지 않아요.');
      }
      const tradeOffer = entry.channel === 'trade' && entry.kind === 'system'
        ? restoreTradeOffer(entry.tradeOffer) : null;
      entries.set(entry.key, {
        key: entry.key, character: scope, time: entry.time, author: entry.author,
        channel: entry.channel, kind: entry.kind, body: entry.body,
        ...(entry.channel === 'place' && typeof entry.location === 'string' && entry.location.trim()
          ? { location: entry.location.trim().slice(0, 120) } : {}),
        ...(tradeOffer ? { tradeOffer } : {}),
      });
    }
    return [...entries.values()];
  }

  async function restoreHistory(entries) {
    const db = await database();
    const tx = db.transaction('logs', 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('logs');
    let count = 0;
    for (const entry of entries) {
      const existing = store.get(entry.key);
      existing.onsuccess = () => {
        if (existing.result === undefined) {
          store.add(entry);
          count++;
        } else if (entry.location && !existing.result.location) {
          store.put({ ...existing.result, location: entry.location });
        }
      };
    }
    await done;
    return count;
  }

  function updateManageControls() {
    const count = selected.size;
    ui('manage-selection').textContent = '기록 목록에서 선택한 ' + count.toLocaleString('ko-KR') + '줄';
    ui('manage-delete-selected').disabled = managing || !count;
    ui('manage-delete-date').disabled = managing || !ui('manage-day').value;
    for (const id of ['manage-delete-all', 'manage-backup', 'manage-import', 'manage-refresh', 'manage-back']) {
      ui(id).disabled = managing;
    }
  }

  async function refreshManagement() {
    const scope = character();
    const session = ++manageGeneration;
    const label = ui('manage-stats');
    label.textContent = '저장된 기록을 계산하는 중…';
    try {
      const { count, bytes } = await readLogData(scope, false);
      if (session === manageGeneration) {
        label.textContent = count.toLocaleString('ko-KR') + '줄 · 기록 데이터 약 ' + formatSize(bytes);
      }
    } catch (_) {
      if (session === manageGeneration) label.textContent = '저장량을 계산하지 못했어요.';
    }
  }

  function closeManagement() {
    manageGeneration++;
    ui('management').hidden = true;
    ui('archive-controls').hidden = false;
  }

  function openManagement() {
    setRangeMode(false);
    ui('management').hidden = false;
    ui('archive-controls').hidden = true;
    ui('manage-day').max = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
    ui('manage-message').textContent = '';
    updateManageControls();
    void refreshManagement();
  }

  async function manageAction(action) {
    if (managing || !character()) return;
    const scope = character();
    managing = true;
    updateManageControls();
    ui('manage-message').textContent = '처리 중…';
    try {
      const message = await action(scope);
      if (character() === scope && !panel.hidden) {
        if (!ui('management').hidden) {
          ui('manage-message').textContent = message;
          void refreshManagement();
        } else {
          void showPage();
        }
      }
    } catch (error) {
      if (character() === scope) ui('manage-message').textContent = error?.message || '처리하지 못했어요.';
    } finally {
      managing = false;
      updateManageControls();
    }
  }

  ui('manage-open').addEventListener('click', openManagement);
  ui('manage-back').addEventListener('click', () => {
    closeManagement();
    void showPage();
  });
  ui('manage-day').addEventListener('input', updateManageControls);
  ui('manage-refresh').addEventListener('click', () => void refreshManagement());
  ui('manage-delete-selected').addEventListener('click', () => {
    const entries = orderedSelection();
    if (managing || !entries.length
        || !window.confirm('선택한 채팅 ' + entries.length + '줄을 이 브라우저에서 삭제할까요?')) return;
    void manageAction(async (scope) => {
      await deleteSelection(entries);
      if (character() === scope) for (const {key} of entries) selected.delete(key);
      return entries.length.toLocaleString('ko-KR') + '줄을 삭제했어요.';
    });
  });

  function confirmHistoryDeletion(everything) {
    const day = ui('manage-day').value;
    const now = Date.now() + 1;
    const end = everything ? now : Math.min(now, Date.parse(day + 'T00:00:00+09:00') + 86_400_000);
    if (managing || !Number.isFinite(end) || (!everything && day > ui('manage-day').max)) return;
    const range = everything ? '이 캐릭터의 모든 채팅 기록' : day + '까지의 채팅 기록 (한국 시간)';
    if (!window.confirm(range + '을 삭제할까요? 이 범위의 지난 기록은 자동으로 다시 저장되지 않아요.')) return;
    void manageAction(async (scope) => {
      const result = await deleteHistory(scope, end, everything);
      if (character() === scope) {
        for (const [key, entry] of selected) if (entry.time < result.end) selected.delete(key);
      }
      return result.count.toLocaleString('ko-KR') + '줄을 삭제했어요.';
    });
  }

  ui('manage-delete-date').addEventListener('click', () => confirmHistoryDeletion(false));
  ui('manage-delete-all').addEventListener('click', () => confirmHistoryDeletion(true));
  ui('manage-backup').addEventListener('click', () => {
    void manageAction(async (scope) => {
      const { count, parts } = await readLogData(scope, true);
      if (character() !== scope) return '';
      const header = JSON.stringify({
        format: BACKUP_FORMAT, version: BACKUP_VERSION, character: scope, exportedAt: new Date().toISOString(),
      });
      downloadBlob(new Blob([header.slice(0, -1), ',"logs":[', ...parts, '\n]}'], { type: 'application/json' }),
        exportFilename() + '-백업.json');
      return count.toLocaleString('ko-KR') + '줄을 JSON으로 내보냈어요.';
    });
  });

  ui('manage-import').addEventListener('click', () => ui('manage-file').click());
  ui('manage-file').addEventListener('change', (event) => {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    void manageAction(async (scope) => {
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch (_) {
        throw new Error('JSON 파일을 읽지 못했어요.');
      }
      const entries = parseBackup(data, scope);
      if (character() !== scope) return '';
      const added = await restoreHistory(entries);
      return added.toLocaleString('ko-KR') + '줄을 복원했어요. 이미 있던 '
        + (entries.length - added).toLocaleString('ko-KR') + '줄은 그대로 뒀어요.';
    });
  });

  document.addEventListener('click', (event) => {
    if (check && event.isTrusted && event.target.closest?.(CHAT_UI)) finishCheck(false);
  }, true);
  document.addEventListener('focusin', (event) => {
    if (!event.target.matches?.(CHAT_EDITOR)) return;
    if (check) finishCheck(false);
    else if (placeAlert()) updateStatus();
  });
  document.addEventListener('focusout', (event) => {
    if (event.target.matches?.(CHAT_EDITOR)) setTimeout(checkPlaceAlert, 0);
  });
  document.addEventListener('compositionstart', (event) => {
    if (!event.target.matches?.(CHAT_EDITOR)) return;
    composingChat = event.target;
    if (check) finishCheck(false);
  });
  document.addEventListener('compositionend', (event) => {
    if (composingChat === event.target) composingChat = null;
  });
  document.addEventListener('input', (event) => {
    if (!event.target.matches?.(CHAT_EDITOR)) return;
    if (check && isWritingChat()) finishCheck(false);
    if (!event.target.value) checkPlaceAlert();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && check?.target === 'all') finishCheck(true);
    else checkPlaceAlert();
  });
  window.setInterval(checkPlaceAlert, 2500);

  function routeChanged() {
    const scope = character();
    host.hidden = !scope;
    if (scope === captureCharacter) return;
    finishCheck(false);
    captureCharacter = scope;
    processedRows = new WeakMap();
    captureTradeWindow();
    generation++;
    selected.clear();
    results = [];
    pageBefore = null;
    lastCheck = lastPlaceCheck = null;
    lastPlaceAttempt = -Infinity;
    speakerArea = '';
    regionalSpeakers.clear();
    scheduleNearbyAvatars();
    togglePanel(false);
    render();
  }
  window.addEventListener('hashchange', routeChanged);

  function touches(records, selector) {
    return records.some((record) => {
      const target = record.target.nodeType === Node.ELEMENT_NODE
        ? record.target : record.target.parentElement;
      if (target?.closest(selector)) return true;
      return [...record.addedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE
        && (node.matches(selector) || node.querySelector(selector)));
    });
  }

  const TRADE_DIALOG = SELECTORS.tradeDialog;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const iconCache = new Map();
  let tradeSession = null;
  let tradeCloseTimer = null;

  function parseTradeSvg(source) {
    if (typeof source !== 'string' || source.length > 95_000 || /<!DOCTYPE/i.test(source)) return null;
    const root = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    if (root.localName !== 'svg' || root.namespaceURI !== SVG_NS) return null;
    const parts = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/);
    if (parts.length !== 4 || parts.some((part) => !/^-?\d+(?:\.\d+)?$/.test(part))) return null;
    const [x, y, width, height] = parts.map(Number);
    if (![x, y, width, height].every((n) => Math.abs(n) <= 4096) || width <= 0 || height <= 0) return null;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', parts.join(' '));
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('shape-rendering', 'crispEdges');
    for (const node of root.children) {
      if (node.namespaceURI !== SVG_NS || node.localName !== 'rect') continue;
      const fill = node.getAttribute('fill') || '';
      if (!/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(fill)) continue;
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('fill', fill);
      for (const name of ['x', 'y', 'width', 'height', 'opacity', 'fill-opacity']) {
        const value = node.getAttribute(name);
        if (value !== null && /^-?\d+(?:\.\d+)?$/.test(value) && Math.abs(Number(value)) <= 4096) {
          rect.setAttribute(name, value);
        }
      }
      svg.append(rect);
    }
    return svg.children.length ? svg : null;
  }

  function serializeTradeSvg(svg) {
    return svg ? new XMLSerializer().serializeToString(svg) : '';
  }

  function captureTradeIcon(slot) {
    const image = slot.querySelector('svg image');
    const value = image?.getAttribute('href') || image?.getAttribute('xlink:href');
    if (!value?.startsWith('data:image/svg+xml,') || value.length > 285_000) return '';
    if (!iconCache.has(value)) {
      let icon = '';
      try {
        icon = serializeTradeSvg(parseTradeSvg(decodeURIComponent(value.slice(value.indexOf(',') + 1))));
      } catch (_) { /* 손상된 아이콘은 생략 */ }
      if (iconCache.size >= 100) iconCache.delete(iconCache.keys().next().value);
      iconCache.set(value, icon);
    }
    return iconCache.get(value);
  }

  function readTradeSides(dialog) {
    const people = [...dialog.querySelectorAll('.trade-person')];
    if (people.length !== 2 || people.filter((person) => person.classList.contains('me')).length !== 1) return null;
    const sides = [];
    for (const person of people) {
      const name = text(person.querySelector('.trade-name'));
      const slots = person.querySelector('.trade-slots');
      if (!name || !slots) return null;
      const items = [];
      for (const slot of slots.querySelectorAll('.trade-slot.filled')) {
        const item = text(slot.querySelector('.trade-slot-name'));
        const quantity = text(slot.querySelector('.trade-slot-qty')).replace(/^[×x]\s*/i, '');
        if (!item || !quantity) return null;
        items.push({ name: item, quantity, svg: captureTradeIcon(slot) });
      }
      sides.push({ name, mine: person.classList.contains('me'), items });
    }
    return sides.sort((a, b) => Number(b.mine) - Number(a.mine));
  }

  function tradeOfferLines(sides) {
    return sides.flatMap((side) => [
      { text: side.name + (side.mine ? ' (나)' : ''), svg: '' },
      ...(side.items.length ? side.items.map((item) => ({ text: item.name + ' ×' + item.quantity, svg: item.svg }))
        : [{ text: '내놓은 물건 없음', svg: '' }]),
    ]);
  }

  function tradeOfferText(sides) {
    return ['거래 완료 · 서로 내놓은 물건', ...tradeOfferLines(sides).map((line) => line.text)].join('\n');
  }

  function queueTradeEntry(scope, time, author, body, kind, extra = {}) {
    const key = JSON.stringify([scope, 'trade', extra.id || [time, author, body]]);
    if (pending.has(key) || seen.has(key)) return;
    const entry = { key, character: scope, channel: 'trade', time, author, body, kind };
    if (extra.sides) entry.tradeOffer = extra.sides;
    pending.set(key, entry);
  }

  function finishTrade() {
    clearTimeout(tradeCloseTimer);
    tradeCloseTimer = null;
    const session = tradeSession;
    tradeSession = null;
    if (!session?.sides) return;
    queueTradeEntry(session.scope, Math.max(session.closedAt || Date.now(), session.lastChat + 1),
      '', tradeOfferText(session.sides), 'system', { id: 'offer:' + session.id, sides: session.sides });
    void flush();
  }

  function captureTradeWindow() {
    const dialog = document.querySelector(TRADE_DIALOG + '[open]');
    const scope = character();
    if (tradeSession && tradeSession.scope !== scope) finishTrade();
    if (!scope || !dialog) {
      if (tradeSession && !tradeCloseTimer) {
        tradeSession.closedAt = Date.now();
        tradeCloseTimer = setTimeout(() => {
          if (document.querySelector(TRADE_DIALOG + '[open]')) captureTradeWindow();
          else finishTrade();
        }, 400);
      }
      return;
    }
    const sides = readTradeSides(dialog);
    const peer = sides?.find((side) => !side.mine)?.name;
    if (tradeSession?.peer && peer && tradeSession.peer !== peer) finishTrade();
    clearTimeout(tradeCloseTimer);
    tradeCloseTimer = null;
    if (!tradeSession) tradeSession = { scope, id: crypto.randomUUID(), peer, sides: null, lastChat: 0 };
    tradeSession.closedAt = 0;
    if (sides) {
      tradeSession.sides = sides;
      tradeSession.peer = peer;
    }
    for (const row of dialog.querySelectorAll('.trade-chat-log > li')) {
      const body = text(row.querySelector(':scope > span'));
      const time = Date.parse(row.querySelector('time[datetime]')?.dateTime);
      if (!body || !Number.isFinite(time)) continue;
      const author = text(row.querySelector(':scope > b'));
      const kind = row.dataset.system === 'true' ? 'system' : 'chat';
      queueTradeEntry(scope, time, author, body, kind, { id: row.dataset.id });
      tradeSession.lastChat = Math.max(tradeSession.lastChat, time);
    }
    void flush();
  }

  function restoreTradeOffer(value) {
    if (!Array.isArray(value) || value.length !== 2) return null;
    const sides = [];
    for (const side of value) {
      if (!side || typeof side.name !== 'string' || !side.name.trim() || typeof side.mine !== 'boolean'
          || !Array.isArray(side.items) || side.items.length > 10) return null;
      const items = [];
      for (const item of side.items) {
        if (!item || typeof item.name !== 'string' || typeof item.quantity !== 'string'
            || !item.name.trim() || !item.quantity.trim()) return null;
        items.push({ name: item.name.slice(0, 160), quantity: item.quantity.slice(0, 32),
          svg: serializeTradeSvg(parseTradeSvg(item.svg)) });
      }
      sides.push({ name: side.name.slice(0, 100), mine: side.mine, items });
    }
    return sides.filter((side) => side.mine).length === 1 ? sides : null;
  }

  const handledPresence = new WeakSet();

  function confirmPresencePopup() {
    if (!settings.autoPresence || !character()) return;
    for (const popup of document.querySelectorAll('dialog.presence-pop[open][aria-label="알림"]')) {
      if (handledPresence.has(popup)
          || text(popup.querySelector('.presence-text')) !== '누군가의 인기척이 느껴진다.') continue;
      const [button, extra] = popup.querySelectorAll('button');
      if (!button || extra || button.value !== 'ok' || button.disabled || text(button) !== '확인'
          || !button.closest('form[method="dialog"]')) continue;
      handledPresence.add(popup);
      popup.addEventListener('close', () => handledPresence.delete(popup), { once: true });
      button.click();
    }
  }

  const observer = new MutationObserver((records) => {
    if (touches(records, TRADE_DIALOG) || (tradeSession && !document.querySelector(TRADE_DIALOG + '[open]'))) {
      captureTradeWindow();
    }
    if (!character()) return;
    if (touches(records, 'dialog.presence-pop')) confirmPresencePopup();
    if (touches(records, AVATAR_UI)) scheduleNearbyAvatars();
    const chatChanged = touches(records, CHAT_UI);
    if (chatChanged || touches(records, SELECTORS.placeName)) scheduleCapture();
    if (!chatChanged) return;
    monitorCheck();
    checkPlaceAlert();
    updateStatus();
  });
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['aria-selected', 'class', 'data-box', 'data-id', 'datetime', 'src', 'open', 'aria-label', 'disabled', 'value', 'href', 'xlink:href'],
  });

  document.addEventListener('close', (event) => {
    if (event.target.matches?.(TRADE_DIALOG)) captureTradeWindow();
  }, true);
  const PROJECT_FORMAT = 'forest-chat-project';
  const PROJECT_VERSION = 1;
  let exportingProject = false;

  function avatarData(blob) {
    if (!blob || !/^image\/(png|jpeg|gif|webp|avif)$/.test(blob.type)) return Promise.resolve('');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function packProjectEntries(entries) {
    const resources = [];
    const iconIds = new Map();
    function resource(svg) {
      if (!svg) return null;
      if (!iconIds.has(svg)) {
        iconIds.set(svg, resources.length);
        resources.push(svg);
      }
      return iconIds.get(svg);
    }
    const logs = entries.map(({channel,kind,time,author,body,location,tradeOffer}) => ({
      channel, kind, time, author, body,
      ...(location ? { location } : {}),
      ...(tradeOffer ? { tradeOffer: tradeOffer.map(({ name, mine, items }) => ({
        name, mine, items: items.map((item) => ({
          name: item.name, quantity: item.quantity, icon: resource(item.svg),
        })),
      })) } : {}),
    }));
    return { logs, resources };
  }

  function bubbleSpeaker(entry) {
    return entry.kind === 'chat' ? entry.author : '';
  }

  // 고른 줄과 인물 사진을 로그 공방이 읽는 편집 파일 형식으로 묶어요. 디자인은 로그 공방이 관리해요.
  async function buildProject(scope, entries) {
    const names = [...new Set(entries.map(bubbleSpeaker).filter(Boolean))];
    const db = await database();
    const tx = db.transaction(['imageProfiles', 'nearbyAvatars']);
    const presets = tx.objectStore('imageProfiles');
    const nearby = tx.objectStore('nearbyAvatars');
    function get(store, key) {
      return new Promise((resolve, reject) => {
        const request = store.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    const profiles = await Promise.all(names.map(async (name) => {
      const key = profileKey(scope, name);
      const [saved, automatic] = await Promise.all([get(presets, key), get(nearby, key)]);
      const avatar = await avatarData(saved?.avatar ?? automatic?.avatar);
      const others = automatic?.ambiguous ? [] : [automatic?.avatar, ...(automatic?.history ?? []).map((item) => item.avatar)]
        .filter((blob) => blob instanceof Blob && blob !== saved?.avatar);
      const avatars = (await Promise.all(others.slice(0, 6).map(avatarData))).filter(Boolean);
      return { name, ...(saved ? {side: saved.side, color: saved.color} : {}), ...(avatar ? {avatar} : {}),
        ...(avatars.length > 1 || (avatars.length && avatars[0] !== avatar) ? { avatars } : {}) };
    }));
    return { format: PROJECT_FORMAT, version: PROJECT_VERSION, profiles, ...packProjectEntries(entries) };
  }

  let sendingToStudio = false;

  function studioUrl() {
    try {
      const url = new URL(settings.studioUrl);
      return url.protocol === 'https:' && !url.hostname.startsWith('your-github-id') ? url : null;
    } catch (_) {
      return null;
    }
  }

  function openInStudio() {
    if (sendingToStudio || !selected.size) return;
    const url = studioUrl();
    if (!url) {
      ui('feedback').textContent = '기록 관리 화면에서 로그 공방 주소를 먼저 저장해 주세요.';
      return;
    }
    const scope = character();
    const entries = orderedSelection();
    // 팝업 차단을 피하려고 버튼을 누른 순간 바로 탭을 열어요.
    const win = window.open(url.href, '_blank');
    if (!win) {
      ui('feedback').textContent = '새 탭이 막혔어요. 브라우저에서 이 사이트의 팝업을 허용해 주세요.';
      return;
    }
    sendingToStudio = true;
    updateSelection();
    ui('feedback').textContent = '로그 공방으로 보내는 중…';
    let project = null;
    let ready = false;
    let sent = false;
    const finish = (message) => {
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      sendingToStudio = false;
      updateSelection();
      ui('feedback').textContent = message;
    };
    const send = () => {
      if (sent || !ready || !project) return;
      sent = true;
      win.postMessage({ type: 'forest-studio:project', project }, url.origin);
    };
    function onMessage(event) {
      if (event.origin !== url.origin || event.source !== win) return;
      if (event.data?.type === 'forest-studio:ready') {
        ready = true;
        send();
      } else if (event.data?.type === 'forest-studio:received') {
        finish(entries.length.toLocaleString('ko-KR') + '줄을 로그 공방으로 보냈어요.');
      }
    }
    const timeout = setTimeout(() => finish('로그 공방이 응답하지 않았어요. ‘편집용 파일’로 받아서 로그 공방에 끌어다 놓아 주세요.'), 25_000);
    window.addEventListener('message', onMessage);
    buildProject(scope, entries).then((value) => {
      project = value;
      send();
    }).catch((error) => {
      console.warn('[잠든숲 채팅 기록] 로그 공방 전송 준비 실패', error);
      finish('보낼 내용을 준비하지 못했어요.');
    });
  }

  async function exportProject() {
    if (exportingProject || !selected.size) return;
    const scope = character();
    const entries = orderedSelection();
    exportingProject = true;
    updateSelection();
    ui('feedback').textContent = '편집용 파일을 만드는 중…';
    try {
      const project = await buildProject(scope, entries);
      if (character() !== scope) return;
      downloadBlob(new Blob([JSON.stringify(project)], { type: 'application/json' }), exportFilename() + '.forest.json');
      ui('feedback').textContent = entries.length.toLocaleString('ko-KR') + '줄을 편집용 파일로 저장했어요.';
    } catch (error) {
      console.warn('[잠든숲 채팅 기록] 편집 파일 저장 실패', error);
      if (character() === scope) ui('feedback').textContent = '편집용 파일을 저장하지 못했어요.';
    } finally {
      exportingProject = false;
      updateSelection();
    }
  }

  ui('project-export').addEventListener('click', () => void exportProject());
  ui('studio-open').addEventListener('click', openInStudio);
  ui('studio-url').value = studioUrl()?.href ?? '';
  ui('studio-url-save').addEventListener('click', () => {
    let url;
    try {
      url = new URL(ui('studio-url').value.trim());
    } catch (_) {
      url = null;
    }
    if (!url || url.protocol !== 'https:') {
      ui('manage-message').textContent = 'https://로 시작하는 로그 공방 주소를 넣어 주세요.';
      return;
    }
    settings.studioUrl = url.href;
    saveSettings();
    ui('studio-url').value = url.href;
    ui('manage-message').textContent = '로그 공방 주소를 저장했어요.';
  });

  routeChanged();
  confirmPresencePopup();
  capture();
  checkPlaceAlert();
  updateStatus();
  resetTimer();
})();
