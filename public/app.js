(() => {
  'use strict';

  const LEGACY_LS_KEY = 'my_talktalk_state_v1';
  const IDB_NAME = 'my_talktalk_db';
  const IDB_STORE = 'kv';
  const IDB_KEY = 'state_v2';
  const ROOM_EMOJIS = ['💬', '📌', '💼', '🏠', '👤', '👥', '📢', '📝'];
  const SYMBOL_CATALOG = {
    admin: ['※', '▶', '▷', '■', '□', '●', '○', '◆', '◇', '★', '☆', '✓', '✔', '✗', '→', '←', '↑', '↓', '⇒', '⇔', '·', '•', '「', '」', '『', '』', '【', '】', '☎', '☏', '₩', '℃', '±', '×', '÷', '㎡'],
    circled: ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '㉠', '㉡', '㉢', '㉣', '㉤', 'ⓐ', 'ⓑ', 'ⓒ', 'ⓓ', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'],
    emoji: ['📢', '📌', '📅', '⏰', '📍', '📎', '📄', '📊', '📝', '✅', '⚠️', '🚨', '🔔', '💡', '🔍', '💬', '📞', '📧', '🙏', '🙇', '👍', '👏', '🎉', '💼', '🏫', '🚌', '🍽️', '☔', '☀️', '✨', '❤️', '🔥'],
    divider: [
      '━━━━━━━━━━━━━━',
      '──────────────',
      '▪▪▪▪▪▪▪▪▪▪▪▪▪▪',
      '◈ ────────── ◈',
      '[안내] ',
      '[필독] ',
      '[긴급] ',
      '[완료] '
    ]
  };
  const KAKAO_TEXT_LIMIT = 200;
  const MAX_BUNDLE_FILES = 10;

  const DEFAULT_STATE = () => ({
    rooms: [
      { id: 'room-default', icon: '💬', name: '기본 발신함', memo: '자주 보내는 메시지와 파일 전달 공간', messages: [] },
      { id: 'room-memo', icon: '📌', name: '나에게 메모', memo: '링크·사진·문서 임시 전달 및 보관', messages: [] },
      { id: 'room-work', icon: '💼', name: '업무 전달', memo: '공지사항·안내 문구 발송 및 이력 관리', messages: [] }
    ],
    snippets: [
      { id: 'snip-1', title: '확인 요청', body: '안녕하세요. 전달드린 내용 확인 후 회신 부탁드립니다. 감사합니다.' },
      { id: 'snip-2', title: '잠시 후 연락', body: '현재 회의(업무) 중이라 확인이 어렵습니다. 마치는 대로 바로 연락드리겠습니다.' },
      { id: 'snip-3', title: '자료 공유 안내', body: '요청하신 자료 정리하여 전달드립니다. 추가 수정 사항 있으시면 말씀해 주세요.' },
      {
        id: 'snip-smart-1',
        title: '⚡ 회의·행사 안내 (스마트)',
        body: '[안내] {일시} / {장소}에서 \'{행사명}\'이(가) 진행됩니다.\n• 대상: {대상}\n• 비고: {비고}'
      },
      {
        id: 'snip-smart-2',
        title: '⚡ 자료 제출 요청 (스마트)',
        body: '안녕하세요. [{기한}]까지 \'{자료명}\' 제출 부탁드립니다.\n• 제출처: {제출처}\n• 문의: {담당자}'
      }
    ],
    activeRoomId: 'room-default',
    reminders: [],
    settings: {
      kakaoKey: '',
      shortcut: 'enter',
      longTextMode: 'viewer',
      kakaoButtonCard: true,
      defaultTtl: 3600,
      piiGuard: true,
      lockPinHash: '',
      autoLockMinutes: 0,
      theme: 'light',
      chatBg: 'sky'
    }
  });

  let state = DEFAULT_STATE();
  let activeTab = 'chats';
  let activeDrawerTab = 'links';
  let roomSearchQuery = '';
  let msgSearchQuery = '';
  let showFavoritesOnly = false;
  let forwardingMsg = null;
  let activeDueReminder = null;
  let pendingAttachments = []; // [{ id, kind: 'image'|'file', file, previewUrl, name, sizeBytes, sizeLabel }]
  let selectedRoomEmoji = '💬';
  let sdkConnected = false;
  let backendStatus = { ok: false, kv: false, r2: false, fileReady: false, maxFileSizeMb: 15, maxBundleFiles: MAX_BUNDLE_FILES };
  let isSending = false;
  let currentQrContent = '';
  let pendingPiiResolver = null;
  let activeSmartSnippet = null;
  let idleTimer = null;
  let captureMode = 'crop'; // 'crop' | 'mask'
  let captureHistory = []; // Array<HTMLCanvasElement>
  let captureDrag = null;

  const el = {
    app: document.getElementById('app'),
    navBtns: document.querySelectorAll('.nav-btn[data-tab]'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    lockScreenBtn: document.getElementById('lockScreenBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeToggleIcon: document.getElementById('themeToggleIcon'),
    sdkStatusBtn: document.getElementById('sdkStatusBtn'),
    sdkStatusDot: document.getElementById('sdkStatusDot'),
    paneSdkBadge: document.getElementById('paneSdkBadge'),

    chatsView: document.getElementById('chatsView'),
    snippetsView: document.getElementById('snippetsView'),
    drawerView: document.getElementById('drawerView'),
    drawerTabs: document.getElementById('drawerTabs'),
    drawerList: document.getElementById('drawerList'),
    toggleRoomSearchBtn: document.getElementById('toggleRoomSearchBtn'),
    roomSearchWrap: document.getElementById('roomSearchWrap'),
    roomSearchInput: document.getElementById('roomSearchInput'),
    clearRoomSearchBtn: document.getElementById('clearRoomSearchBtn'),
    addRoomBtn: document.getElementById('addRoomBtn'),
    roomList: document.getElementById('roomList'),

    addSnippetBtn: document.getElementById('addSnippetBtn'),
    snippetList: document.getElementById('snippetList'),

    mobileBackBtn: document.getElementById('mobileBackBtn'),
    activeRoomIcon: document.getElementById('activeRoomIcon'),
    activeRoomTitle: document.getElementById('activeRoomTitle'),
    activeRoomMemo: document.getElementById('activeRoomMemo'),
    toggleFavoriteFilterBtn: document.getElementById('toggleFavoriteFilterBtn'),
    toggleMsgSearchBtn: document.getElementById('toggleMsgSearchBtn'),
    editRoomBtn: document.getElementById('editRoomBtn'),
    exportRoomBtn: document.getElementById('exportRoomBtn'),
    clearRoomBtn: document.getElementById('clearRoomBtn'),

    pinnedBar: document.getElementById('pinnedBar'),
    pinnedJumpBtn: document.getElementById('pinnedJumpBtn'),
    pinnedResendBtn: document.getElementById('pinnedResendBtn'),

    reminderBar: document.getElementById('reminderBar'),
    reminderBannerText: document.getElementById('reminderBannerText'),
    reminderSendNowBtn: document.getElementById('reminderSendNowBtn'),
    reminderDismissBtn: document.getElementById('reminderDismissBtn'),

    msgSearchBar: document.getElementById('msgSearchBar'),
    msgSearchInput: document.getElementById('msgSearchInput'),
    msgSearchCount: document.getElementById('msgSearchCount'),
    closeMsgSearchBtn: document.getElementById('closeMsgSearchBtn'),

    chatCanvas: document.getElementById('chatCanvas'),
    dropOverlay: document.getElementById('dropOverlay'),
    messageList: document.getElementById('messageList'),

    attachmentBar: document.getElementById('attachmentBar'),
    attachmentChips: document.getElementById('attachmentChips'),
    shareTtlSelect: document.getElementById('shareTtlSelect'),
    shareOneTimeCheck: document.getElementById('shareOneTimeCheck'),
    sharePinInput: document.getElementById('sharePinInput'),

    snippetPopover: document.getElementById('snippetPopover'),
    closeSnippetPopoverBtn: document.getElementById('closeSnippetPopoverBtn'),
    popoverSnippetList: document.getElementById('popoverSnippetList'),

    symbolPopover: document.getElementById('symbolPopover'),
    symbolTabs: document.getElementById('symbolTabs'),
    symbolGrid: document.getElementById('symbolGrid'),
    closeSymbolPopoverBtn: document.getElementById('closeSymbolPopoverBtn'),
    symbolPickerBtn: document.getElementById('symbolPickerBtn'),

    messageInput: document.getElementById('messageInput'),
    imageFileInput: document.getElementById('imageFileInput'),
    generalFileInput: document.getElementById('generalFileInput'),
    attachImageBtn: document.getElementById('attachImageBtn'),
    captureScreenBtn: document.getElementById('captureScreenBtn'),
    attachFileBtn: document.getElementById('attachFileBtn'),
    quickSnippetBtn: document.getElementById('quickSnippetBtn'),
    openEventModalBtn: document.getElementById('openEventModalBtn'),
    openScheduleModalBtn: document.getElementById('openScheduleModalBtn'),
    cleanFormatBtn: document.getElementById('cleanFormatBtn'),
    composerQrBtn: document.getElementById('composerQrBtn'),
    shortcutToggleBtn: document.getElementById('shortcutToggleBtn'),
    charCounter: document.getElementById('charCounter'),
    sendBtn: document.getElementById('sendBtn'),

    roomModal: document.getElementById('roomModal'),
    roomModalTitle: document.getElementById('roomModalTitle'),
    roomForm: document.getElementById('roomForm'),
    roomFormId: document.getElementById('roomFormId'),
    roomEmojiPicker: document.getElementById('roomEmojiPicker'),
    roomNameInput: document.getElementById('roomNameInput'),
    roomMemoInput: document.getElementById('roomMemoInput'),
    deleteRoomBtn: document.getElementById('deleteRoomBtn'),

    snippetModal: document.getElementById('snippetModal'),
    snippetModalTitle: document.getElementById('snippetModalTitle'),
    snippetForm: document.getElementById('snippetForm'),
    snippetFormId: document.getElementById('snippetFormId'),
    snippetTitleInput: document.getElementById('snippetTitleInput'),
    snippetBodyInput: document.getElementById('snippetBodyInput'),
    deleteSnippetBtn: document.getElementById('deleteSnippetBtn'),

    smartSnippetModal: document.getElementById('smartSnippetModal'),
    smartSnippetTitle: document.getElementById('smartSnippetTitle'),
    smartSnippetForm: document.getElementById('smartSnippetForm'),
    smartSnippetFields: document.getElementById('smartSnippetFields'),
    smartSnippetPreview: document.getElementById('smartSnippetPreview'),

    eventModal: document.getElementById('eventModal'),
    eventForm: document.getElementById('eventForm'),
    eventTitleInput: document.getElementById('eventTitleInput'),
    eventDateInput: document.getElementById('eventDateInput'),
    eventStartInput: document.getElementById('eventStartInput'),
    eventEndInput: document.getElementById('eventEndInput'),
    eventLocationInput: document.getElementById('eventLocationInput'),
    eventMemoInput: document.getElementById('eventMemoInput'),
    includeGcalLinkCheck: document.getElementById('includeGcalLinkCheck'),
    openGoogleCalBtn: document.getElementById('openGoogleCalBtn'),

    lockOverlay: document.getElementById('lockOverlay'),
    unlockForm: document.getElementById('unlockForm'),
    unlockPinInput: document.getElementById('unlockPinInput'),
    unlockError: document.getElementById('unlockError'),

    settingsModal: document.getElementById('settingsModal'),
    kakaoKeyInput: document.getElementById('kakaoKeyInput'),
    saveKakaoKeyBtn: document.getElementById('saveKakaoKeyBtn'),
    serverStatusHint: document.getElementById('serverStatusHint'),
    shortcutSelect: document.getElementById('shortcutSelect'),
    longTextModeSelect: document.getElementById('longTextModeSelect'),
    kakaoButtonCardCheck: document.getElementById('kakaoButtonCardCheck'),
    defaultTtlSelect: document.getElementById('defaultTtlSelect'),
    piiGuardCheck: document.getElementById('piiGuardCheck'),
    lockPinInput: document.getElementById('lockPinInput'),
    saveLockPinBtn: document.getElementById('saveLockPinBtn'),
    autoLockSelect: document.getElementById('autoLockSelect'),
    bgPicker: document.getElementById('bgPicker'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importJsonInput: document.getElementById('importJsonInput'),
    resetAllBtn: document.getElementById('resetAllBtn'),

    qrModal: document.getElementById('qrModal'),
    qrBox: document.getElementById('qrBox'),
    qrPreviewText: document.getElementById('qrPreviewText'),
    copyQrContentBtn: document.getElementById('copyQrContentBtn'),

    piiModal: document.getElementById('piiModal'),
    piiDetectedList: document.getElementById('piiDetectedList'),
    piiCancelBtn: document.getElementById('piiCancelBtn'),
    piiMaskSendBtn: document.getElementById('piiMaskSendBtn'),
    piiRawSendBtn: document.getElementById('piiRawSendBtn'),

    forwardModal: document.getElementById('forwardModal'),
    forwardRoomList: document.getElementById('forwardRoomList'),

    scheduleModal: document.getElementById('scheduleModal'),
    scheduleForm: document.getElementById('scheduleForm'),
    scheduleDateInput: document.getElementById('scheduleDateInput'),
    scheduleTimeInput: document.getElementById('scheduleTimeInput'),
    scheduleTextInput: document.getElementById('scheduleTextInput'),
    scheduleList: document.getElementById('scheduleList'),

    imageModal: document.getElementById('imageModal'),
    lightboxImage: document.getElementById('lightboxImage'),
    captureModal: document.getElementById('captureModal'),
    captureModalCard: document.getElementById('captureModalCard'),
    captureFullscreenBtn: document.getElementById('captureFullscreenBtn'),
    captureCanvas: document.getElementById('captureCanvas'),
    captureCropModeBtn: document.getElementById('captureCropModeBtn'),
    captureMaskModeBtn: document.getElementById('captureMaskModeBtn'),
    captureUndoBtn: document.getElementById('captureUndoBtn'),
    captureResetBtn: document.getElementById('captureResetBtn'),
    captureHint: document.getElementById('captureHint'),
    captureDimLabel: document.getElementById('captureDimLabel'),
    captureAttachBtn: document.getElementById('captureAttachBtn'),
    captureSendNowBtn: document.getElementById('captureSendNowBtn'),
    toastContainer: document.getElementById('toastContainer')
  };

  // --- IndexedDB ---
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unsupported'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDelete(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function mergeWithDefaults(parsed) {
    const base = DEFAULT_STATE();
    if (!parsed || typeof parsed !== 'object') return base;
    const settings = { ...base.settings, ...(parsed.settings || {}) };
    let snippets = Array.isArray(parsed.snippets) ? [...parsed.snippets] : base.snippets;
    if (!settings.smartSnippetsSeeded) {
      for (const smart of base.snippets.filter(s => s.id.startsWith('snip-smart-'))) {
        if (!snippets.some(s => s.id === smart.id)) snippets.push(smart);
      }
      settings.smartSnippetsSeeded = true;
    }
    return {
      rooms: Array.isArray(parsed.rooms) && parsed.rooms.length ? parsed.rooms : base.rooms,
      snippets,
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      activeRoomId: parsed.activeRoomId || base.rooms[0].id,
      settings
    };
  }

  async function loadState() {
    try {
      const saved = await idbGet(IDB_KEY);
      if (saved) return mergeWithDefaults(saved);
      const legacy = localStorage.getItem(LEGACY_LS_KEY);
      if (legacy) {
        const migrated = mergeWithDefaults(JSON.parse(legacy));
        await idbSet(IDB_KEY, migrated);
        return migrated;
      }
      return DEFAULT_STATE();
    } catch {
      return DEFAULT_STATE();
    }
  }

  async function saveState() {
    try {
      await idbSet(IDB_KEY, state);
      return true;
    } catch {
      try { localStorage.setItem(LEGACY_LS_KEY, JSON.stringify(state)); return true; }
      catch { showToast('브라우저 저장 공간이 부족합니다.'); return false; }
    }
  }

  function getActiveRoom() {
    return state.rooms.find(r => r.id === state.activeRoomId) || state.rooms[0];
  }

  // --- 유틸리티 ---
  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  async function sha256Hex(str) {
    if (window.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return btoa(unescape(encodeURIComponent(str)));
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightText(text, query) {
    let safe = escapeHtml(text);
    // URL 자동 링크 변환
    safe = safe.replace(/(https?:\/\/[^\s<>"']+)/g, '<a class="msg-inline-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    if (!query) return safe;
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escapedQuery})(?![^<]*>)`, 'gi'), '<mark>$1</mark>');
  }

  function extractFirstUrl(text) {
    if (!text) return null;
    const m = text.match(/https?:\/\/[^\s<>"']+/);
    return m ? m[0] : null;
  }

  function formatRemainingTime(expiresAt) {
    const diffMs = Date.parse(expiresAt) - Date.now();
    if (diffMs <= 0) return '만료됨';
    const mins = Math.ceil(diffMs / 60000);
    if (mins < 60) return `${mins}분 남음`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem ? `${hrs}시간 ${rem}분 남음` : `${hrs}시간 남음`;
  }

  function formatTime(iso) {
    const d = new Date(iso);
    const hours = d.getHours();
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${hours >= 12 ? '오후' : '오전'} ${hours % 12 || 12}:${mins}`;
  }

  function formatDateLabel(iso) {
    const d = new Date(iso);
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${days[d.getDay()]})`;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function copyToClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 2600);
  }

  // --- 서식 정리 & 개인정보 감지/마스킹 ---
  function cleanPastedText(raw) {
    return raw
      .replace(/\r\n/g, '\n')
      .replace(/\t+/g, '  ')
      .replace(/[ \u00A0]+$/gm, '')
      .replace(/^[ \u00A0]{2,}/gm, ' ')
      .replace(/[ ]{3,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const PII_RULES = [
    { label: '주민등록번호', regex: /\b(\d{6})[- ]?([1-4]\d{6})\b/g, mask: (_, a, b) => `${a}-${b[0]}******` },
    { label: '휴대전화번호', regex: /\b(01[016789])[- ]?(\d{3,4})[- ]?(\d{4})\b/g, mask: (_, a, _b, c) => `${a}-****-${c}` },
    { label: '카드번호 형태', regex: /\b(\d{4})[- ](\d{4})[- ](\d{4})[- ](\d{4})\b/g, mask: (_, a, _b, _c, d) => `${a}-****-****-${d}` },
    {
      label: '계좌번호 형태(연속 11~14자리)',
      regex: /\b(\d{3,4})[- ]?(\d{2,6})[- ]?(\d{4,6})\b/g,
      mask: (m, a, b, c) => {
        const digits = `${a}${b}${c}`;
        if (/^01[016789]\d{7,8}$/.test(digits) || digits.length < 11 || digits.length > 14) return m;
        return `${a}-${'*'.repeat(b.length)}-${c.slice(0, 2)}**`;
      }
    }
  ];

  function detectPii(text) {
    if (!text) return [];
    const found = [];
    for (const rule of PII_RULES) {
      const matches = [...text.matchAll(rule.regex)].filter(m => {
        if (rule.label.startsWith('계좌번호')) {
          const digits = m[0].replace(/\D/g, '');
          if (/^01[016789]\d{7,8}$/.test(digits)) return false;
          return digits.length >= 11 && digits.length <= 14;
        }
        return true;
      });
      if (matches.length) found.push(`${rule.label} (${matches.length}건)`);
    }
    return found;
  }

  function maskPii(text) {
    let out = text;
    for (const rule of PII_RULES) out = out.replace(rule.regex, rule.mask);
    return out;
  }

  function confirmPiiModal(detectedItems) {
    return new Promise(resolve => {
      pendingPiiResolver = resolve;
      el.piiDetectedList.innerHTML = detectedItems.map(item => `<li>${escapeHtml(item)}</li>`).join('');
      openModal('piiModal');
    });
  }

  // --- ④ 화면 잠금 (Ctrl+L & 자동 잠금) ---
  function lockScreen() {
    if (!state.settings.lockPinHash) {
      openModal('settingsModal');
      el.lockPinInput.focus();
      showToast('먼저 환경설정에서 잠금 해제용 PIN을 설정해 주세요.');
      return;
    }
    el.unlockPinInput.value = '';
    el.unlockError.hidden = true;
    el.lockOverlay.hidden = false;
    el.unlockPinInput.focus();
  }

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    const mins = Number(state.settings.autoLockMinutes || 0);
    if (mins > 0 && state.settings.lockPinHash && el.lockOverlay.hidden) {
      idleTimer = setTimeout(() => lockScreen(), mins * 60 * 1000);
    }
  }

  function buildGoogleCalendarUrl({ title, date, start, end, location, memo }) {
    const d = date.replace(/-/g, '');
    const s = `${start.replace(':', '')}00`;
    const e = `${end.replace(':', '')}00`;
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: `${d}T${s}/${d}T${e}`,
      ctz: 'Asia/Seoul'
    });
    if (location) params.set('location', location);
    if (memo) params.set('details', memo);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  // --- ⑤ 일정 안내 + .ics 생성 ---
  function buildIcsContent({ title, date, start, end, location, memo }) {
    const d = date.replace(/-/g, '');
    const s = `${start.replace(':', '')}00`;
    const e = `${end.replace(':', '')}00`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const esc = v => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MyTalkTalk//KO',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid('evt')}@my-talktalk`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Asia/Seoul:${d}T${s}`,
      `DTEND;TZID=Asia/Seoul:${d}T${e}`,
      `SUMMARY:${esc(title)}`,
      location ? `LOCATION:${esc(location)}` : '',
      memo ? `DESCRIPTION:${esc(memo)}` : '',
      'END:VEVENT',
      'END:VCALENDAR'
    ].filter(Boolean).join('\r\n');
  }

  // --- ⑥ 화면 캡처 · 자르기 · 민감정보 가리기 ---
  function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  function fitCaptureCanvasToWrap() {
    const current = captureHistory[captureHistory.length - 1];
    const wrap = el.captureCanvas?.parentElement;
    if (!current || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const pad = el.captureModalCard.classList.contains('is-fullscreen') ? 0 : 8;
    const availW = Math.max(100, rect.width - pad);
    const availH = Math.max(100, rect.height - pad);
    const scale = Math.min(availW / current.width, availH / current.height);
    el.captureCanvas.style.width = `${Math.floor(current.width * scale)}px`;
    el.captureCanvas.style.height = `${Math.floor(current.height * scale)}px`;
  }

  function renderCaptureCanvas(overlayRect = null) {
    const current = captureHistory[captureHistory.length - 1];
    if (!current) return;
    const canvas = el.captureCanvas;
    canvas.width = current.width;
    canvas.height = current.height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(current, 0, 0);

    if (overlayRect) {
      const { x, y, w, h } = overlayRect;
      if (captureMode === 'crop') {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(current, x, y, w, h, x, y, w, h);
        ctx.strokeStyle = '#FEE500';
        ctx.lineWidth = Math.max(2, Math.round(canvas.width / 450));
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = 'rgba(17, 17, 17, 0.82)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#FF6B6B';
        ctx.lineWidth = Math.max(2, Math.round(canvas.width / 500));
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
    }

    el.captureDimLabel.textContent = `${current.width} × ${current.height} px`;
    el.captureUndoBtn.disabled = captureHistory.length <= 1;
    el.captureResetBtn.disabled = captureHistory.length <= 1;
    fitCaptureCanvasToWrap();
  }

  function setCaptureMode(mode) {
    captureMode = mode;
    el.captureCropModeBtn.classList.toggle('active', mode === 'crop');
    el.captureMaskModeBtn.classList.toggle('active', mode === 'mask');
    el.captureHint.textContent = mode === 'crop'
      ? '✂️ 영역 자르기: 마우스로 필요한 부분을 드래그하면 해당 영역만 잘라냅니다.'
      : '⬛ 민감정보 가리기: 마우스로 드래그한 영역을 검정 박스로 영구 가림 처리합니다.';
  }

  function openCaptureEditorFromImageFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const snap = document.createElement('canvas');
        snap.width = img.naturalWidth || img.width;
        snap.height = img.naturalHeight || img.height;
        snap.getContext('2d').drawImage(img, 0, 0);
        captureHistory = [snap];
        setCaptureMode('mask');
        openModal('captureModal');
        renderCaptureCanvas();
        requestAnimationFrame(fitCaptureCanvasToWrap);
        showToast('붙여넣은 캡처를 편집 창에서 열었습니다. (가리기·자르기·바로 전송)');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function startScreenCapture() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      showToast('이 브라우저에서는 화면 캡처를 지원하지 않습니다. (Win+Shift+S 후 Ctrl+V를 이용해 주세요)');
      return;
    }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', cursor: 'always' },
        audio: false
      });

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('비디오 로드 실패'));
      });
      await video.play();
      await new Promise(r => setTimeout(r, 150));

      const snap = document.createElement('canvas');
      snap.width = video.videoWidth || 1280;
      snap.height = video.videoHeight || 720;
      snap.getContext('2d').drawImage(video, 0, 0, snap.width, snap.height);

      stream.getTracks().forEach(t => t.stop());
      stream = null;

      captureHistory = [snap];
      setCaptureMode('crop');
      openModal('captureModal');
      renderCaptureCanvas();
      requestAnimationFrame(fitCaptureCanvasToWrap);
    } catch (err) {
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        showToast('화면 캡처가 취소되었습니다.');
      } else {
        showToast('화면 캡처에 실패했습니다. 브라우저 권한을 확인해 주세요.');
      }
    }
  }

  function getCanvasCoords(evt) {
    const rect = el.captureCanvas.getBoundingClientRect();
    const scaleX = el.captureCanvas.width / rect.width;
    const scaleY = el.captureCanvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(el.captureCanvas.width, (evt.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(el.captureCanvas.height, (evt.clientY - rect.top) * scaleY))
    };
  }

  function exportCaptureToFile() {
    const current = captureHistory[captureHistory.length - 1];
    if (!current) return Promise.resolve(null);
    return new Promise(resolve => {
      current.toBlob(blob => {
        if (!blob) return resolve(null);
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        resolve(new File([blob], `캡처_${stamp}.png`, { type: 'image/png' }));
      }, 'image/png');
    });
  }

  // --- ⑦ 특수문자·이모지 삽입 ---
  function renderSymbolGrid(cat = 'admin') {
    const items = SYMBOL_CATALOG[cat] || SYMBOL_CATALOG.admin;
    el.symbolGrid.classList.toggle('divider-mode', cat === 'divider');
    el.symbolGrid.innerHTML = items
      .map(sym => `<button type="button" class="symbol-cell" data-symbol="${escapeHtml(sym)}">${escapeHtml(sym)}</button>`)
      .join('');
    el.symbolTabs.querySelectorAll('.symbol-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.symCat === cat);
    });
  }

  function insertAtCursor(textarea, str) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const next = textarea.value.slice(0, start) + str + textarea.value.slice(end);
    textarea.value = next.slice(0, 20000);
    const pos = Math.min(start + str.length, textarea.value.length);
    textarea.focus();
    textarea.setSelectionRange(pos, pos);
    updateComposerState();
  }

  // --- 오프라인 QR 코드 ---
  function openQrModal(content) {
    if (!content) { showToast('QR 코드로 변환할 내용이 없습니다.'); return; }
    if (typeof window.qrcode !== 'function') { showToast('QR 생성 모듈을 불러오지 못했습니다.'); return; }
    const trimmed = content.length > 900 ? content.slice(0, 900) : content;
    currentQrContent = trimmed;
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(unescape(encodeURIComponent(trimmed)));
      qr.make();
      el.qrBox.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
      el.qrPreviewText.textContent = trimmed;
      openModal('qrModal');
    } catch {
      showToast('내용이 너무 길어 QR 변환이 불가합니다. 원문 뷰어 링크를 QR로 띄워보세요.');
    }
  }

  // --- 백엔드 & 카카오 SDK ---
  async function checkBackendHealth() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('not ok');
      const data = await res.json();
      backendStatus = {
        ok: Boolean(data.ok),
        kv: Boolean(data.storage?.kv),
        r2: Boolean(data.storage?.r2),
        fileReady: Boolean(data.storage?.fileReady ?? (data.storage?.r2 || data.storage?.kv)),
        maxFileSizeMb: data.maxFileSizeMb || 15,
        maxBundleFiles: data.maxBundleFiles || MAX_BUNDLE_FILES
      };
    } catch {
      backendStatus = { ok: false, kv: false, r2: false, fileReady: false, maxFileSizeMb: 15, maxBundleFiles: MAX_BUNDLE_FILES };
    }
    updateStatusIndicators();
  }

  function initKakaoSdk(silent = false) {
    const key = (state.settings.kakaoKey || '').trim();
    sdkConnected = false;
    if (key && window.Kakao) {
      try {
        if (window.Kakao.isInitialized()) window.Kakao.cleanup();
        window.Kakao.init(key);
        sdkConnected = window.Kakao.isInitialized();
      } catch {
        sdkConnected = false;
        if (!silent) showToast('카카오 앱 키 초기화에 실패했습니다.');
      }
    }
    updateStatusIndicators();
  }

  function updateStatusIndicators() {
    el.sdkStatusDot.classList.toggle('connected', sdkConnected || (backendStatus.ok && backendStatus.kv));
    const parts = [
      sdkConnected ? '카톡 SDK 연동됨' : '카톡 키 미설정',
      backendStatus.ok && backendStatus.fileReady ? '파일·뷰어 서버 정상' : '로컬 전용 모드'
    ];
    el.paneSdkBadge.textContent = parts.join(' · ');

    if (el.serverStatusHint) {
      el.serverStatusHint.innerHTML = backendStatus.ok
        ? `✅ <strong>임시 파일·원문 뷰어 서버 연결됨</strong> (${backendStatus.r2 ? 'R2+KV' : 'KV 스토리지'} / 개별 최대 ${backendStatus.maxFileSizeMb}MB · 묶음 최대 ${backendStatus.maxBundleFiles}개)`
        : `ℹ️ 정적 로컬 모드 실행 중입니다. 임시 파일·원문 뷰어는 Cloudflare 배포 주소에서 동작합니다.`;
    }
  }

  async function createRemoteTextShare(text, title) {
    const ttlSeconds = Number(el.shareTtlSelect.value || state.settings.defaultTtl || 3600);
    const res = await fetch('/api/share/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        title,
        ttlSeconds,
        oneTime: el.shareOneTimeCheck.checked,
        pin: el.sharePinInput.value.trim()
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '원문 링크 생성 실패');
    return data;
  }

  async function createRemoteFileShare(file, caption) {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('caption', caption || '');
    form.append('ttlSeconds', String(el.shareTtlSelect.value || state.settings.defaultTtl || 3600));
    form.append('oneTime', String(el.shareOneTimeCheck.checked));
    form.append('pin', el.sharePinInput.value.trim());

    const res = await fetch('/api/share/file', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '파일 업로드 실패');
    return data;
  }

  async function createRemoteBundleShare(files, caption) {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    form.append('caption', caption || '');
    form.append('ttlSeconds', String(el.shareTtlSelect.value || state.settings.defaultTtl || 3600));
    form.append('oneTime', String(el.shareOneTimeCheck.checked));
    form.append('pin', el.sharePinInput.value.trim());

    const res = await fetch('/api/share/bundle', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '묶음 업로드 실패');
    return data;
  }

  async function revokeShareByMsgId(msgId) {
    const room = getActiveRoom();
    const msg = room.messages.find(m => m.id === msgId);
    if (!msg?.share?.id || !msg.share.revokeToken) return;
    if (!confirm('이 공유 링크를 지금 즉시 서버에서 삭제(회수)할까요?\n상대방은 더 이상 열람·다운로드할 수 없게 됩니다.')) return;

    try {
      const res = await fetch(`/api/revoke/${encodeURIComponent(msg.share.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revokeToken: msg.share.revokeToken })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '회수 실패');
      msg.share.revoked = true;
      await saveState();
      renderMessages();
      showToast('공유 링크를 즉시 회수(삭제)했습니다.');
    } catch (err) {
      showToast(`회수 오류: ${err.message}`);
    }
  }

  function splitChunks(text, size = KAKAO_TEXT_LIMIT) {
    const chunks = [];
    for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
    return chunks;
  }

  async function dispatchToKakaoOrClipboard(sharePayloadText, shareUrl = null, buttonTitle = '바로 열기') {
    const detectedUrl = shareUrl || extractFirstUrl(sharePayloadText);
    const clipboardText = shareUrl
      ? (sharePayloadText ? `${sharePayloadText}\n${shareUrl}` : shareUrl)
      : sharePayloadText;

    if (!sdkConnected || !window.Kakao || !window.Kakao.Share) {
      if (clipboardText) await copyToClipboard(clipboardText);
      return 'copied';
    }

    const linkUrl = detectedUrl || (location.href.startsWith('http') ? location.href : 'https://developers.kakao.com');
    const payload = {
      objectType: 'text',
      text: (sharePayloadText || '공유 링크를 확인해 주세요.').slice(0, KAKAO_TEXT_LIMIT),
      link: { mobileWebUrl: linkUrl, webUrl: linkUrl }
    };
    if (state.settings.kakaoButtonCard !== false && detectedUrl) {
      payload.buttonTitle = buttonTitle;
    }

    try {
      window.Kakao.Share.sendDefault(payload);
      return 'kakao';
    } catch {
      if (clipboardText) await copyToClipboard(clipboardText);
      return 'copied-fallback';
    }
  }

  // --- 테마 & 설정 적용 ---
  function applyThemeAndSettings() {
    const { theme, chatBg, shortcut, longTextMode, defaultTtl, piiGuard, autoLockMinutes, kakaoKey } = state.settings;
    document.body.dataset.theme = theme;
    document.body.dataset.chatBg = theme === 'dark' ? 'dark' : chatBg;

    el.themeToggleIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    el.shortcutToggleBtn.textContent = shortcut === 'enter' ? '⌨️ Enter 전송' : '⌨️ Ctrl+Enter 전송';
    el.shortcutSelect.value = shortcut;
    el.longTextModeSelect.value = longTextMode;
    el.kakaoButtonCardCheck.checked = state.settings.kakaoButtonCard !== false;
    el.defaultTtlSelect.value = String(defaultTtl || 3600);
    el.shareTtlSelect.value = String(defaultTtl || 3600);
    el.piiGuardCheck.checked = piiGuard !== false;
    el.autoLockSelect.value = String(autoLockMinutes || 0);
    el.kakaoKeyInput.value = kakaoKey || '';

    el.bgPicker.querySelectorAll('.bg-option').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.bg === (theme === 'dark' ? 'dark' : chatBg));
    });
    resetIdleTimer();
  }

  // --- 렌더링 ---
  function renderAll() {
    applyThemeAndSettings();
    renderRoomList();
    renderSnippetList();
    renderDrawerList();
    renderChatHeader();
    renderMessages();
    renderAttachmentBar();
    updateComposerState();
  }

  // --- ① 톡서랍 모아보기 렌더링 ---
  function renderDrawerList() {
    if (!el.drawerList) return;
    const allItems = [];
    for (const room of state.rooms) {
      for (const msg of room.messages) {
        allItems.push({ room, msg });
      }
    }
    allItems.sort((a, b) => Date.parse(b.msg.createdAt) - Date.parse(a.msg.createdAt));

    if (activeDrawerTab === 'links') {
      const links = allItems.filter(({ msg }) => msg.share && !msg.share.revoked && (!msg.share.expiresAt || Date.parse(msg.share.expiresAt) > Date.now()));
      if (!links.length) {
        el.drawerList.innerHTML = `<div style="padding:28px 12px;text-align:center;font-size:13px;color:var(--text-muted);">현재 활성 상태인 공유 링크가 없습니다.</div>`;
        return;
      }
      el.drawerList.innerHTML = links.map(({ room, msg }) => {
        const s = msg.share;
        const label = s.type === 'bundle' ? `📦 묶음 ${s.fileCount}개` : s.type === 'file' ? `📎 ${s.filename}` : '📄 원문 뷰어';
        return `
          <div class="drawer-card">
            <div class="drawer-card-head">
              <span>${escapeHtml(label)}${s.hasPin ? ' 🔒' : ''}${s.oneTime ? ' · 1회용' : ''}</span>
              <span class="drawer-card-room">${escapeHtml(room.icon)} ${escapeHtml(room.name)}</span>
            </div>
            <div class="drawer-card-body">${escapeHtml(formatRemainingTime(s.expiresAt))} · ${escapeHtml(s.url)}</div>
            <div class="drawer-card-actions">
              <button type="button" class="msg-action-btn" data-drawer-act="jump" data-room-id="${escapeHtml(room.id)}" data-msg-id="${escapeHtml(msg.id)}">↗️ 이동</button>
              <button type="button" class="msg-action-btn" data-drawer-act="copy" data-url="${escapeHtml(s.url)}">📋 복사</button>
              <button type="button" class="msg-action-btn" data-drawer-act="qr" data-url="${escapeHtml(s.url)}">📱 QR</button>
              ${s.revokeToken ? `<button type="button" class="share-revoke-btn" style="margin-top:0" data-drawer-act="revoke" data-room-id="${escapeHtml(room.id)}" data-msg-id="${escapeHtml(msg.id)}">🚫 회수</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    } else if (activeDrawerTab === 'files') {
      const files = allItems.filter(({ msg }) => msg.share && (msg.share.type === 'file' || msg.share.type === 'bundle'));
      if (!files.length) {
        el.drawerList.innerHTML = `<div style="padding:28px 12px;text-align:center;font-size:13px;color:var(--text-muted);">보낸 파일 기록이 없습니다.</div>`;
        return;
      }
      el.drawerList.innerHTML = files.map(({ room, msg }) => {
        const s = msg.share;
        const name = s.type === 'bundle' ? `📦 ${(s.filenames || []).join(', ')}` : `📎 ${s.filename}`;
        const size = formatBytes(s.totalSize || s.size || 0);
        const status = s.revoked ? '🚫 회수됨' : (Date.parse(s.expiresAt) > Date.now() ? formatRemainingTime(s.expiresAt) : '⏱️ 만료됨');
        return `
          <div class="drawer-card">
            <div class="drawer-card-head">
              <span>${escapeHtml(name)}</span>
              <span class="drawer-card-room">${escapeHtml(room.icon)} ${escapeHtml(room.name)}</span>
            </div>
            <div class="drawer-card-body">${escapeHtml(size)} · ${escapeHtml(status)} · ${escapeHtml(formatTime(msg.createdAt))}</div>
            <div class="drawer-card-actions">
              <button type="button" class="msg-action-btn" data-drawer-act="jump" data-room-id="${escapeHtml(room.id)}" data-msg-id="${escapeHtml(msg.id)}">↗️ 이동</button>
            </div>
          </div>
        `;
      }).join('');
    } else {
      const photos = allItems.filter(({ msg }) => Boolean(msg.image));
      if (!photos.length) {
        el.drawerList.innerHTML = `<div style="padding:28px 12px;text-align:center;font-size:13px;color:var(--text-muted);">보낸 사진 기록이 없습니다.</div>`;
        return;
      }
      el.drawerList.innerHTML = `<div class="drawer-photo-grid">${photos.map(({ msg }) => `
        <button type="button" class="drawer-photo-tile" data-drawer-act="zoom" data-src="${msg.image}" title="사진 크게 보기">
          <img src="${msg.image}" alt="보낸 사진" />
        </button>
      `).join('')}</div>`;
    }
  }

  // --- ④ 예약 발송 알림 ---
  function renderScheduleList() {
    if (!el.scheduleList) return;
    const pending = (state.reminders || []).filter(r => !r.triggered).sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
    if (!pending.length) {
      el.scheduleList.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">대기 중인 예약 알림이 없습니다.</div>`;
      return;
    }
    el.scheduleList.innerHTML = pending.map(r => `
      <div class="schedule-item">
        <div class="schedule-item-info">
          <div class="schedule-item-time">⏰ ${escapeHtml(new Date(r.scheduledAt).toLocaleString('ko-KR'))}</div>
          <div class="schedule-item-text">${escapeHtml(r.text)}</div>
        </div>
        <button type="button" class="icon-btn" data-del-reminder="${escapeHtml(r.id)}" title="예약 삭제" aria-label="예약 삭제">✕</button>
      </div>
    `).join('');
  }

  function checkDueReminders() {
    if (!Array.isArray(state.reminders) || !state.reminders.length) return;
    const now = Date.now();
    const due = state.reminders.find(r => !r.triggered && Date.parse(r.scheduledAt) <= now);
    if (!due) return;

    due.triggered = true;
    activeDueReminder = due;
    saveState();

    el.reminderBannerText.textContent = due.text;
    el.reminderBar.hidden = false;
    renderScheduleList();
    showToast('⏰ 예약 발송 시각이 되었습니다! 상단 배너에서 바로 전송하세요.');

    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('마이톡톡 예약 발송 알림', { body: due.text.slice(0, 80) }); } catch { /* ignore */ }
    }
  }

  function renderRoomList() {
    const q = roomSearchQuery.trim().toLowerCase();
    const filtered = state.rooms.filter(room => {
      if (!q) return true;
      const inMeta = room.name.toLowerCase().includes(q) || (room.memo || '').toLowerCase().includes(q);
      const inMsgs = room.messages.some(m =>
        (m.text || '').toLowerCase().includes(q) ||
        (m.share?.filename || '').toLowerCase().includes(q) ||
        (m.share?.filenames || []).some(n => n.toLowerCase().includes(q))
      );
      return inMeta || inMsgs;
    });

    if (!filtered.length) {
      el.roomList.innerHTML = `<div style="padding:24px 12px;text-align:center;font-size:13px;color:var(--text-muted);">검색 결과가 없습니다.</div>`;
      return;
    }

    el.roomList.innerHTML = filtered.map(room => {
      const last = room.messages[room.messages.length - 1];
      const preview = last
        ? (last.text || (last.share?.type === 'bundle' ? `📦 묶음 파일 ${last.share.fileCount}개` : last.share?.filename ? `📎 ${last.share.filename}` : last.image ? '🖼️ 사진 첨부' : ''))
        : (room.memo || '아직 발신 기록이 없습니다.');
      const time = last ? formatTime(last.createdAt) : '';
      const isActive = room.id === state.activeRoomId;
      const favCount = room.messages.filter(m => m.favorite).length;

      return `
        <button type="button" class="room-item ${isActive ? 'active' : ''}" role="option" aria-selected="${isActive}" data-room-id="${escapeHtml(room.id)}">
          <div class="room-avatar" aria-hidden="true">${escapeHtml(room.icon)}</div>
          <div class="room-item-body">
            <div class="room-item-top">
              <span class="room-item-name">${escapeHtml(room.name)}${favCount ? `<span class="room-item-count" title="즐겨찾기">⭐${favCount}</span>` : ''}</span>
              <span class="room-item-time">${escapeHtml(time)}</span>
            </div>
            <div class="room-item-preview">${escapeHtml(preview)}</div>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderSnippetList() {
    if (!state.snippets.length) {
      const empty = `<div style="padding:24px 12px;text-align:center;font-size:13px;color:var(--text-muted);">등록된 상용구가 없습니다. ➕ 버튼으로 추가해 보세요.</div>`;
      el.snippetList.innerHTML = empty;
      el.popoverSnippetList.innerHTML = empty;
      return;
    }

    el.snippetList.innerHTML = state.snippets.map(snip => `
      <div class="snippet-card" role="listitem">
        <div class="snippet-card-top">
          <span class="snippet-card-title">${escapeHtml(snip.title)}</span>
          <button type="button" class="snippet-card-edit" data-edit-snippet="${escapeHtml(snip.id)}">수정</button>
        </div>
        <div class="snippet-card-body" data-insert-snippet="${escapeHtml(snip.id)}">${escapeHtml(snip.body)}</div>
      </div>
    `).join('');

    el.popoverSnippetList.innerHTML = state.snippets.map(snip => `
      <button type="button" class="popover-item" data-insert-snippet="${escapeHtml(snip.id)}">
        <strong>${escapeHtml(snip.title)}</strong>
        <span>${escapeHtml(snip.body)}</span>
      </button>
    `).join('');
  }

  function renderChatHeader() {
    const room = getActiveRoom();
    el.activeRoomIcon.textContent = room.icon;
    el.activeRoomTitle.textContent = room.name;
    el.activeRoomMemo.textContent = room.memo || '로컬 발신 기록 공간';

    el.toggleFavoriteFilterBtn.classList.toggle('active', showFavoritesOnly);
    el.toggleFavoriteFilterBtn.textContent = showFavoritesOnly ? '⭐' : '☆';
    el.toggleFavoriteFilterBtn.setAttribute('aria-pressed', String(showFavoritesOnly));

    const pinnedMsgs = room.messages.filter(m => m.favorite);
    const latestPinned = pinnedMsgs[pinnedMsgs.length - 1];
    if (latestPinned) {
      el.pinnedBar.hidden = false;
      const summary = latestPinned.text || (latestPinned.share?.filename ? `📎 ${latestPinned.share.filename}` : '🖼️ 사진/파일 메시지');
      el.pinnedJumpBtn.textContent = pinnedMsgs.length > 1 ? `${summary} (외 ${pinnedMsgs.length - 1}건)` : summary;
      el.pinnedJumpBtn.dataset.msgId = latestPinned.id;
      el.pinnedResendBtn.dataset.msgId = latestPinned.id;
    } else {
      el.pinnedBar.hidden = true;
    }
  }

  function renderShareCardHtml(msg) {
    const s = msg.share;
    if (!s) return '';

    const expired = s.expiresAt && Date.now() > Date.parse(s.expiresAt);
    const titleLabel = s.type === 'bundle'
      ? `📦 묶음 파일 공유 (${s.fileCount}개 · ${formatBytes(s.totalSize || 0)})`
      : s.type === 'file'
        ? '📎 임시 파일 공유'
        : '📄 원문 뷰어 링크';

    const fileListHtml = s.type === 'bundle' && Array.isArray(s.filenames)
      ? `<ul class="share-card-files">${s.filenames.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`
      : s.filename
        ? `<div>${escapeHtml(s.filename)} (${formatBytes(s.size || 0)})</div>`
        : '';

    const canRevoke = s.revokeToken && !s.revoked && !expired;
    const statusHtml = s.revoked
      ? `<div class="share-card-revoked">🚫 발신자가 즉시 회수함 (서버 삭제 완료)</div>`
      : expired
        ? `<div class="share-card-meta">⏱️ 만료됨 (${escapeHtml(new Date(s.expiresAt).toLocaleString('ko-KR'))})</div>`
        : `<a class="share-card-link" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.url)}</a>
           <div class="share-card-meta">만료: ${escapeHtml(new Date(s.expiresAt).toLocaleString('ko-KR'))}</div>
           ${canRevoke ? `<button type="button" class="share-revoke-btn" data-action="revoke" data-msg-id="${escapeHtml(msg.id)}">🚫 링크 즉시 회수</button>` : ''}`;

    return `
      <div class="share-card">
        <div class="share-card-title">${titleLabel}${s.hasPin ? ' 🔒' : ''}${s.oneTime ? ' · 1회용' : ''}</div>
        ${fileListHtml}
        ${statusHtml}
      </div>
    `;
  }

  function renderMessages() {
    const room = getActiveRoom();
    const q = msgSearchQuery.trim();
    const qLower = q.toLowerCase();

    let list = room.messages;
    if (showFavoritesOnly) list = list.filter(m => m.favorite);
    if (qLower) {
      list = list.filter(m =>
        (m.text || '').toLowerCase().includes(qLower) ||
        (m.share?.filename || '').toLowerCase().includes(qLower) ||
        (m.share?.filenames || []).some(n => n.toLowerCase().includes(qLower))
      );
    }

    el.msgSearchCount.textContent = q ? `${list.length}건` : '';

    if (!list.length) {
      el.messageList.innerHTML = (showFavoritesOnly || q)
        ? `<div class="empty-guide"><h3>${showFavoritesOnly ? '⭐ 즐겨찾기한 메시지가 없습니다' : '🔍 검색 결과가 없습니다'}</h3><ul><li>${showFavoritesOnly ? '메시지 아래 <strong>☆ 고정</strong> 버튼을 눌러 중요 내역을 고정해 두세요.' : '다른 검색어로 다시 찾아보세요.'}</li></ul></div>`
        : `<div class="empty-guide">
            <h3>${escapeHtml(room.icon)} ${escapeHtml(room.name)}</h3>
            <ul>
              <li><strong>묶음 파일·사진 전송:</strong> 여러 파일을 한 번에 드래그하면 묶음 링크로 전달되며, 잘못 보낸 링크는 <strong>🚫 즉시 회수</strong>할 수 있습니다.</li>
              <li><strong>스마트 상용구 &amp; 📅 일정(.ics):</strong> <code>{일시}</code> 빈칸 채우기 템플릿과 스마트폰 캘린더 등록 파일을 바로 생성합니다.</li>
              <li><strong>사무실 PC 보안:</strong> <code>Ctrl+L</code>(좌측 <code>🔒</code>)로 원클릭 화면 잠금 및 개인정보 발송 전 자동 마스킹을 지원합니다.</li>
            </ul>
          </div>`;
      return;
    }

    let lastDate = '';
    const htmlParts = [];

    for (const msg of list) {
      const dateLabel = formatDateLabel(msg.createdAt);
      if (dateLabel !== lastDate) {
        htmlParts.push(`<div class="date-divider">${escapeHtml(dateLabel)}</div>`);
        lastDate = dateLabel;
      }

      const imgHtml = msg.image ? `<img class="msg-image" src="${msg.image}" alt="첨부 이미지" data-zoom-src="${msg.image}" />` : '';
      const textHtml = msg.text ? `<div class="msg-text">${highlightText(msg.text, q)}</div>` : '';
      const shareHtml = renderShareCardHtml(msg);
      const badgeHtml = msg.channel === 'kakao' ? `<span class="msg-badge">카톡발송</span>` : '';

      htmlParts.push(`
        <article class="msg-row" id="msg-${escapeHtml(msg.id)}" data-msg-id="${escapeHtml(msg.id)}">
          <div class="msg-wrap">
            <div class="msg-meta">
              ${badgeHtml}
              <span>${escapeHtml(formatTime(msg.createdAt))}</span>
            </div>
            <div class="msg-bubble">${imgHtml}${textHtml}${shareHtml}</div>
          </div>
          <div class="msg-actions">
            <button type="button" class="msg-action-btn ${msg.favorite ? 'fav-active' : ''}" data-action="fav" data-msg-id="${escapeHtml(msg.id)}">${msg.favorite ? '⭐ 고정됨' : '☆ 고정'}</button>
            <button type="button" class="msg-action-btn" data-action="quote" data-msg-id="${escapeHtml(msg.id)}">↩️ 인용</button>
            <button type="button" class="msg-action-btn" data-action="forward" data-msg-id="${escapeHtml(msg.id)}">➡️ 전달</button>
            <button type="button" class="msg-action-btn" data-action="copy" data-msg-id="${escapeHtml(msg.id)}">📋 복사</button>
            <button type="button" class="msg-action-btn" data-action="qr" data-msg-id="${escapeHtml(msg.id)}">📱 QR</button>
            <button type="button" class="msg-action-btn" data-action="resend" data-msg-id="${escapeHtml(msg.id)}">🔁 재전송</button>
            <button type="button" class="msg-action-btn" data-action="delete" data-msg-id="${escapeHtml(msg.id)}">🗑️ 삭제</button>
          </div>
        </article>
      `);
    }

    el.messageList.innerHTML = htmlParts.join('');
    if (!q) el.chatCanvas.scrollTop = el.chatCanvas.scrollHeight;
  }

  function renderAttachmentBar() {
    if (!pendingAttachments.length) {
      el.attachmentBar.hidden = true;
      el.attachmentChips.innerHTML = '';
      return;
    }
    el.attachmentBar.hidden = false;
    el.attachmentChips.innerHTML = pendingAttachments.map(att => `
      <div class="attach-chip" data-att-id="${escapeHtml(att.id)}">
        ${att.previewUrl ? `<img src="${att.previewUrl}" alt="" />` : `<span>📎</span>`}
        <span class="attach-chip-name" title="${escapeHtml(att.name)}">${escapeHtml(att.name)}</span>
        <span class="attach-chip-size">${escapeHtml(att.sizeLabel)}</span>
        <button type="button" class="attach-chip-remove" data-remove-att="${escapeHtml(att.id)}" aria-label="첨부 제거">✕</button>
      </div>
    `).join('');
  }

  function updateComposerState() {
    const len = el.messageInput.value.length;
    el.charCounter.textContent = len > KAKAO_TEXT_LIMIT ? `${len}자 (긴 글)` : `${len}자`;
    el.charCounter.classList.toggle('over-chunk', len > KAKAO_TEXT_LIMIT);
    el.sendBtn.disabled = isSending || (len === 0 && pendingAttachments.length === 0);
    el.sendBtn.textContent = isSending ? '전송 중...' : '전송';
  }

  // --- ② 다중 파일 첨부 ---
  function addAttachmentFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    const maxBytes = (backendStatus.maxFileSizeMb || 15) * 1024 * 1024;
    let added = 0;

    for (const file of incoming) {
      if (pendingAttachments.length >= backendStatus.maxBundleFiles) {
        showToast(`최대 ${backendStatus.maxBundleFiles}개 파일까지 묶어 첨부할 수 있습니다.`);
        break;
      }
      if (file.size > maxBytes) {
        showToast(`"${file.name}"이 최대 용량(${backendStatus.maxFileSizeMb}MB)을 초과합니다.`);
        continue;
      }

      const id = uid('att');
      const isImg = Boolean(file.type && file.type.startsWith('image/'));
      const entry = {
        id,
        kind: isImg ? 'image' : 'file',
        file,
        previewUrl: null,
        name: file.name || (isImg ? '붙여넣은_이미지.png' : '첨부파일'),
        sizeBytes: file.size,
        sizeLabel: formatBytes(file.size)
      };
      pendingAttachments.push(entry);
      added++;

      if (isImg) {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const MAX_DIM = 1200;
            let { width, height } = img;
            if (width > MAX_DIM || height > MAX_DIM) {
              const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
              width = Math.round(width * ratio);
              height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d').drawImage(img, 0, 0, width, height);
            entry.previewUrl = canvas.toDataURL('image/webp', 0.8);
            renderAttachmentBar();
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      }
    }

    if (added > 0) {
      renderAttachmentBar();
      updateComposerState();
      showToast(added === 1 ? `"${incoming[0].name || '파일'}" 첨부됨` : `파일 ${added}개가 묶음 첨부되었습니다.`);
    }
  }

  function clearAttachments() {
    pendingAttachments = [];
    el.imageFileInput.value = '';
    el.generalFileInput.value = '';
    renderAttachmentBar();
    updateComposerState();
  }

  // --- 메시지/파일 전송 ---
  async function sendMessage() {
    if (isSending) return;
    let text = el.messageInput.value.trim();
    if (!text && !pendingAttachments.length) return;

    if (state.settings.piiGuard !== false && text) {
      const detected = detectPii(text);
      if (detected.length) {
        const decision = await confirmPiiModal(detected);
        if (decision === 'cancel') return;
        if (decision === 'mask') {
          text = maskPii(text);
          el.messageInput.value = text;
        }
      }
    }

    isSending = true;
    updateComposerState();

    const room = getActiveRoom();
    let shareMeta = null;
    let dispatchResult = 'local';
    const firstImgPreview = pendingAttachments.find(a => a.kind === 'image')?.previewUrl || null;

    try {
      // 1) 다중 파일(2개 이상) 묶음 전송
      if (pendingAttachments.length >= 2 && backendStatus.ok && backendStatus.fileReady) {
        const uploaded = await createRemoteBundleShare(pendingAttachments.map(a => a.file), text);
        shareMeta = {
          type: 'bundle',
          id: uploaded.id,
          url: uploaded.url,
          revokeToken: uploaded.revokeToken,
          revoked: false,
          fileCount: uploaded.fileCount,
          totalSize: uploaded.totalSize,
          filenames: uploaded.filenames,
          expiresAt: uploaded.expiresAt,
          oneTime: uploaded.oneTime,
          hasPin: uploaded.hasPin
        };
        const summary = text
          ? `${text.slice(0, 140)}\n📦 파일 ${uploaded.fileCount}개 묶음`
          : `📦 파일 ${uploaded.fileCount}개 묶음 (${formatBytes(uploaded.totalSize)})`;
        dispatchResult = await dispatchToKakaoOrClipboard(summary, uploaded.url, '묶음 파일 보기');
      }
      // 2) 단일 파일/사진 전송
      else if (pendingAttachments.length === 1 && backendStatus.ok && backendStatus.fileReady) {
        const att = pendingAttachments[0];
        const uploaded = await createRemoteFileShare(att.file, text);
        shareMeta = {
          type: 'file',
          id: uploaded.id,
          url: uploaded.url,
          revokeToken: uploaded.revokeToken,
          revoked: false,
          filename: uploaded.filename,
          size: uploaded.size,
          expiresAt: uploaded.expiresAt,
          oneTime: uploaded.oneTime,
          hasPin: uploaded.hasPin
        };
        const summary = text
          ? `${text.slice(0, 140)}\n📎 ${uploaded.filename}`
          : `📎 ${uploaded.filename} (${formatBytes(uploaded.size)})`;
        dispatchResult = await dispatchToKakaoOrClipboard(summary, uploaded.url, '파일 받기');
      }
      // 3) 200자 초과 원문 뷰어 링크
      else if (text.length > KAKAO_TEXT_LIMIT && state.settings.longTextMode === 'viewer' && backendStatus.ok && backendStatus.kv) {
        const created = await createRemoteTextShare(text, room.name);
        shareMeta = {
          type: 'text',
          id: created.id,
          url: created.url,
          revokeToken: created.revokeToken,
          revoked: false,
          expiresAt: created.expiresAt,
          oneTime: created.oneTime,
          hasPin: created.hasPin
        };
        dispatchResult = await dispatchToKakaoOrClipboard(`${text.slice(0, 140)}…\n📄 전문 보기`, created.url, '원문 보기');
      }
      // 4) 일반 텍스트
      else if (text) {
        if (text.length > KAKAO_TEXT_LIMIT && state.settings.longTextMode === 'split' && sdkConnected) {
          const chunks = splitChunks(text, KAKAO_TEXT_LIMIT - 10);
          await copyToClipboard(text);
          dispatchResult = await dispatchToKakaoOrClipboard(`[1/${chunks.length}] ${chunks[0]}`);
        } else {
          dispatchResult = await dispatchToKakaoOrClipboard(text);
        }
      }

      room.messages.push({
        id: uid('msg'),
        text,
        image: firstImgPreview,
        share: shareMeta,
        favorite: false,
        channel: dispatchResult === 'kakao' ? 'kakao' : 'local',
        createdAt: new Date().toISOString()
      });
      await saveState();

      el.messageInput.value = '';
      el.sharePinInput.value = '';
      el.shareOneTimeCheck.checked = false;
      clearAttachments();
      renderRoomList();
      renderDrawerList();
      renderChatHeader();
      renderMessages();

      if (shareMeta) {
        showToast(dispatchResult === 'kakao'
          ? '공유 링크 생성 완료 · 카카오톡 공유 창을 열었습니다.'
          : '공유 링크 생성 + 클립보드 복사 완료 (🚫 회수·📱 QR 가능)');
      } else {
        showToast(dispatchResult === 'kakao' ? '카카오톡 공유 창을 열었습니다.' : '로컬 기록 저장 + 클립보드 복사 완료');
      }
    } catch (err) {
      showToast(`전송 중 오류: ${err.message}`);
    } finally {
      isSending = false;
      updateComposerState();
    }
  }

  async function resendMessageById(msgId) {
    const room = getActiveRoom();
    const target = room.messages.find(m => m.id === msgId);
    if (!target) return;
    const shareUrl = (target.share && !target.share.revoked) ? target.share.url : null;
    const text = target.text || (target.share?.filename ? `📎 ${target.share.filename}` : '');
    const res = await dispatchToKakaoOrClipboard(text, shareUrl);
    showToast(res === 'kakao' ? '카카오톡 공유 창으로 재전송을 시작했습니다.' : '내용(또는 링크)을 클립보드에 복사했습니다.');
  }

  // --- ③ 스마트 상용구 ---
  function extractPlaceholders(body) {
    const vars = [];
    const seen = new Set();
    for (const m of body.matchAll(/\{([^{}\r\n]{1,24})\}/g)) {
      const name = m[1].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        vars.push(name);
      }
    }
    return vars;
  }

  function renderSmartPreview() {
    if (!activeSmartSnippet) return '';
    let result = activeSmartSnippet.body;
    el.smartSnippetFields.querySelectorAll('input[data-var]').forEach(inp => {
      const key = inp.dataset.var;
      const val = inp.value.trim() || `{${key}}`;
      result = result.split(`{${key}}`).join(val);
    });
    el.smartSnippetPreview.textContent = result;
    return result;
  }

  function insertTextToComposer(text, label) {
    const current = el.messageInput.value;
    el.messageInput.value = (current ? `${current}\n${text}` : text).slice(0, 20000);
    el.snippetPopover.hidden = true;
    updateComposerState();
    el.messageInput.focus();
    if (label) showToast(label);
  }

  function handleSnippetSelect(snippetId) {
    const snip = state.snippets.find(s => s.id === snippetId);
    if (!snip) return;

    const vars = extractPlaceholders(snip.body);
    if (!vars.length) {
      insertTextToComposer(snip.body, `상용구 "${snip.title}" 삽입됨`);
      return;
    }

    activeSmartSnippet = snip;
    el.smartSnippetTitle.textContent = `⚡ ${snip.title}`;
    el.smartSnippetFields.innerHTML = vars.map(v => `
      <div>
        <label class="field-label">${escapeHtml(v)}</label>
        <input type="text" class="text-input" data-var="${escapeHtml(v)}" placeholder="${escapeHtml(v)} 입력..." />
      </div>
    `).join('');
    el.snippetPopover.hidden = true;
    renderSmartPreview();
    openModal('smartSnippetModal');
    const first = el.smartSnippetFields.querySelector('input');
    if (first) first.focus();
  }

  // --- 모달 ---
  function openModal(id) { document.getElementById(id).hidden = false; }
  function closeModal(id) { document.getElementById(id).hidden = true; }

  function renderEmojiPicker() {
    el.roomEmojiPicker.innerHTML = ROOM_EMOJIS.map(emoji => `
      <button type="button" class="emoji-choice ${emoji === selectedRoomEmoji ? 'selected' : ''}" data-emoji="${emoji}">${emoji}</button>
    `).join('');
  }

  function openRoomModal(room = null) {
    if (room) {
      el.roomModalTitle.textContent = '채팅방 정보 수정';
      el.roomFormId.value = room.id;
      el.roomNameInput.value = room.name;
      el.roomMemoInput.value = room.memo || '';
      selectedRoomEmoji = room.icon || '💬';
      el.deleteRoomBtn.hidden = state.rooms.length <= 1;
    } else {
      el.roomModalTitle.textContent = '새 발신 채팅방 추가';
      el.roomFormId.value = '';
      el.roomNameInput.value = '';
      el.roomMemoInput.value = '';
      selectedRoomEmoji = '💬';
      el.deleteRoomBtn.hidden = true;
    }
    renderEmojiPicker();
    openModal('roomModal');
    el.roomNameInput.focus();
  }

  function openSnippetModal(snip = null) {
    if (snip) {
      el.snippetModalTitle.textContent = '상용구 수정';
      el.snippetFormId.value = snip.id;
      el.snippetTitleInput.value = snip.title;
      el.snippetBodyInput.value = snip.body;
      el.deleteSnippetBtn.hidden = false;
    } else {
      el.snippetModalTitle.textContent = '새 상용구 추가 ({변수} 입력 시 스마트 상용구)';
      el.snippetFormId.value = '';
      el.snippetTitleInput.value = '';
      el.snippetBodyInput.value = '';
      el.deleteSnippetBtn.hidden = true;
    }
    openModal('snippetModal');
    el.snippetTitleInput.focus();
  }

  function exportRoomTxt() {
    const room = getActiveRoom();
    if (!room.messages.length) { showToast('내보낼 메시지가 없습니다.'); return; }
    const lines = [`[${room.name}] 발신 기록 내보내기 (${new Date().toLocaleString('ko-KR')})`, '='.repeat(48), ''];
    for (const m of room.messages) {
      const star = m.favorite ? '⭐ ' : '';
      const parts = [m.image ? '[이미지]' : '', m.text || '', m.share?.url ? `[공유링크: ${m.share.url}]` : ''].filter(Boolean);
      lines.push(`[${new Date(m.createdAt).toLocaleString('ko-KR')}] ${star}${parts.join(' ')}`);
    }
    downloadFile(lines.join('\n'), `마이톡톡_${room.name}_${new Date().toISOString().slice(0, 10)}.txt`, 'text/plain;charset=utf-8');
    showToast('.txt 파일로 내보냈습니다.');
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // --- 이벤트 바인딩 ---
  function bindEvents() {
    el.navBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        el.navBtns.forEach(b => b.classList.toggle('active', b === btn));
        el.chatsView.hidden = activeTab !== 'chats';
        el.snippetsView.hidden = activeTab !== 'snippets';
        el.drawerView.hidden = activeTab !== 'drawer';
        if (activeTab === 'drawer') renderDrawerList();
        el.app.classList.remove('mobile-chat-open');
      });
    });

    // ① 톡서랍 이벤트
    el.drawerTabs.addEventListener('click', e => {
      const tab = e.target.closest('[data-drawer-tab]');
      if (!tab) return;
      activeDrawerTab = tab.dataset.drawerTab;
      el.drawerTabs.querySelectorAll('.drawer-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderDrawerList();
    });

    el.drawerList.addEventListener('click', async e => {
      const btn = e.target.closest('[data-drawer-act]');
      if (!btn) return;
      const act = btn.dataset.drawerAct;
      if (act === 'zoom') {
        el.lightboxImage.src = btn.dataset.src;
        openModal('imageModal');
      } else if (act === 'copy') {
        await copyToClipboard(btn.dataset.url);
        showToast('공유 링크를 클립보드에 복사했습니다.');
      } else if (act === 'qr') {
        openQrModal(btn.dataset.url);
      } else if (act === 'jump') {
        state.activeRoomId = btn.dataset.roomId;
        showFavoritesOnly = false;
        renderRoomList();
        renderChatHeader();
        renderMessages();
        el.app.classList.add('mobile-chat-open');
        const row = document.getElementById(`msg-${btn.dataset.msgId}`);
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          row.classList.add('highlight-flash');
          setTimeout(() => row.classList.remove('highlight-flash'), 1200);
        }
      } else if (act === 'revoke') {
        const prevRoom = state.activeRoomId;
        state.activeRoomId = btn.dataset.roomId;
        await revokeShareByMsgId(btn.dataset.msgId);
        state.activeRoomId = prevRoom;
        renderDrawerList();
        renderMessages();
      }
    });

    el.openSettingsBtn.addEventListener('click', () => {
      applyThemeAndSettings();
      updateStatusIndicators();
      openModal('settingsModal');
    });

    el.lockScreenBtn.addEventListener('click', lockScreen);

    el.themeToggleBtn.addEventListener('click', async () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      await saveState();
      applyThemeAndSettings();
    });

    el.sdkStatusBtn.addEventListener('click', () => showToast(el.paneSdkBadge.textContent));

    // 방 검색·선택
    el.toggleRoomSearchBtn.addEventListener('click', () => {
      el.roomSearchWrap.hidden = !el.roomSearchWrap.hidden;
      if (!el.roomSearchWrap.hidden) el.roomSearchInput.focus();
      else { roomSearchQuery = ''; el.roomSearchInput.value = ''; renderRoomList(); }
    });
    el.roomSearchInput.addEventListener('input', e => { roomSearchQuery = e.target.value; renderRoomList(); });
    el.clearRoomSearchBtn.addEventListener('click', () => { roomSearchQuery = ''; el.roomSearchInput.value = ''; renderRoomList(); el.roomSearchInput.focus(); });
    el.addRoomBtn.addEventListener('click', () => openRoomModal(null));

    el.roomList.addEventListener('click', async e => {
      const item = e.target.closest('.room-item');
      if (!item) return;
      state.activeRoomId = item.dataset.roomId;
      showFavoritesOnly = false;
      msgSearchQuery = '';
      el.msgSearchInput.value = '';
      el.msgSearchBar.hidden = true;
      await saveState();
      renderRoomList();
      renderDrawerList();
      renderChatHeader();
      renderMessages();
      el.app.classList.add('mobile-chat-open');
    });

    // 상용구
    el.addSnippetBtn.addEventListener('click', () => openSnippetModal(null));
    el.snippetList.addEventListener('click', e => {
      const editBtn = e.target.closest('[data-edit-snippet]');
      if (editBtn) {
        const snip = state.snippets.find(s => s.id === editBtn.dataset.editSnippet);
        if (snip) openSnippetModal(snip);
        return;
      }
      const insertEl = e.target.closest('[data-insert-snippet]');
      if (insertEl) handleSnippetSelect(insertEl.dataset.insertSnippet);
    });

    el.popoverSnippetList.addEventListener('click', e => {
      const btn = e.target.closest('[data-insert-snippet]');
      if (btn) handleSnippetSelect(btn.dataset.insertSnippet);
    });

    el.smartSnippetFields.addEventListener('input', renderSmartPreview);
    el.smartSnippetForm.addEventListener('submit', e => {
      e.preventDefault();
      const filled = renderSmartPreview();
      closeModal('smartSnippetModal');
      insertTextToComposer(filled, `스마트 상용구 "${activeSmartSnippet?.title || ''}" 삽입됨`);
      activeSmartSnippet = null;
    });

    // ⑤ 일정 모달
    el.openEventModalBtn.addEventListener('click', () => {
      if (!el.eventDateInput.value) {
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        el.eventDateInput.value = `${yyyy}-${mm}-${dd}`;
      }
      openModal('eventModal');
      el.eventTitleInput.focus();
    });

    el.openGoogleCalBtn.addEventListener('click', () => {
      const title = el.eventTitleInput.value.trim();
      const date = el.eventDateInput.value;
      const start = el.eventStartInput.value || '14:00';
      const end = el.eventEndInput.value || '15:00';
      const location = el.eventLocationInput.value.trim();
      const memo = el.eventMemoInput.value.trim();
      if (!title || !date) {
        showToast('일정 제목과 날짜를 먼저 입력해 주세요.');
        el.eventTitleInput.focus();
        return;
      }
      const gcalUrl = buildGoogleCalendarUrl({ title, date, start, end, location, memo });
      window.open(gcalUrl, '_blank', 'noopener,noreferrer');
      showToast('구글 캘린더 일정 등록 창을 열었습니다.');
    });

    el.eventForm.addEventListener('submit', e => {
      e.preventDefault();
      const title = el.eventTitleInput.value.trim();
      const date = el.eventDateInput.value;
      const start = el.eventStartInput.value;
      const end = el.eventEndInput.value;
      const location = el.eventLocationInput.value.trim();
      const memo = el.eventMemoInput.value.trim();
      if (!title || !date) return;

      const dObj = new Date(`${date}T00:00:00`);
      const days = ['일', '월', '화', '수', '목', '금', '토'];
      const datePretty = `${date} (${days[dObj.getDay()]})`;
      const gcalUrl = el.includeGcalLinkCheck.checked
        ? buildGoogleCalendarUrl({ title, date, start, end, location, memo })
        : '';

      const lines = [
        `📅 [일정 안내] ${title}`,
        `• 일시: ${datePretty} ${start} ~ ${end}`,
        location ? `• 장소: ${location}` : '',
        memo ? `• 안내: ${memo}` : '',
        gcalUrl ? `• 구글 캘린더 바로 등록: ${gcalUrl}` : '',
        '※ 첨부된 .ics 파일을 열면 스마트폰 캘린더에 바로 등록됩니다.'
      ].filter(Boolean).join('\n');

      const icsText = buildIcsContent({ title, date, start, end, location, memo });
      const safeFilename = `${title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.ics`;
      const icsFile = new File([icsText], safeFilename, { type: 'text/calendar;charset=utf-8' });

      insertTextToComposer(lines);
      addAttachmentFiles([icsFile]);
      closeModal('eventModal');
      el.eventForm.reset();
      el.includeGcalLinkCheck.checked = true;
      showToast('일정 안내 문구(구글 캘린더 링크 포함)와 .ics 파일이 첨부되었습니다.');
    });

    // ④ 잠금 해제 폼
    el.unlockForm.addEventListener('submit', async e => {
      e.preventDefault();
      const entered = el.unlockPinInput.value.trim();
      const hash = await sha256Hex(`lock:${entered}`);
      if (hash === state.settings.lockPinHash) {
        el.lockOverlay.hidden = true;
        el.unlockError.hidden = true;
        resetIdleTimer();
        showToast('화면 잠금이 해제되었습니다.');
      } else {
        el.unlockError.hidden = false;
        el.unlockPinInput.select();
      }
    });

    // 채팅 헤더
    el.mobileBackBtn.addEventListener('click', () => el.app.classList.remove('mobile-chat-open'));
    el.toggleFavoriteFilterBtn.addEventListener('click', () => { showFavoritesOnly = !showFavoritesOnly; renderChatHeader(); renderMessages(); });
    el.toggleMsgSearchBtn.addEventListener('click', () => {
      el.msgSearchBar.hidden = !el.msgSearchBar.hidden;
      if (!el.msgSearchBar.hidden) el.msgSearchInput.focus();
      else { msgSearchQuery = ''; el.msgSearchInput.value = ''; renderMessages(); }
    });
    el.msgSearchInput.addEventListener('input', e => { msgSearchQuery = e.target.value; renderMessages(); });
    el.closeMsgSearchBtn.addEventListener('click', () => { msgSearchQuery = ''; el.msgSearchInput.value = ''; el.msgSearchBar.hidden = true; renderMessages(); });

    el.editRoomBtn.addEventListener('click', () => openRoomModal(getActiveRoom()));
    el.exportRoomBtn.addEventListener('click', exportRoomTxt);
    el.clearRoomBtn.addEventListener('click', async () => {
      const room = getActiveRoom();
      if (!room.messages.length) { showToast('비울 기록이 없습니다.'); return; }
      if (!confirm(`"${room.name}"의 모든 발신 기록(${room.messages.length}건)을 삭제할까요?`)) return;
      room.messages = [];
      await saveState();
      renderRoomList();
      renderDrawerList();
      renderChatHeader();
      renderMessages();
      showToast('채팅방 기록을 비웠습니다.');
    });

    el.pinnedJumpBtn.addEventListener('click', () => {
      const id = el.pinnedJumpBtn.dataset.msgId;
      if (!id) return;
      if (showFavoritesOnly) { showFavoritesOnly = false; renderChatHeader(); renderMessages(); }
      const row = document.getElementById(`msg-${id}`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('highlight-flash');
        setTimeout(() => row.classList.remove('highlight-flash'), 1200);
      }
    });
    el.pinnedResendBtn.addEventListener('click', () => { const id = el.pinnedResendBtn.dataset.msgId; if (id) resendMessageById(id); });

    // 말풍선 액션 (회수 / 고정 / 복사 / QR / 재전송 / 삭제)
    el.messageList.addEventListener('click', async e => {
      const zoomImg = e.target.closest('[data-zoom-src]');
      if (zoomImg) { el.lightboxImage.src = zoomImg.dataset.zoomSrc; openModal('imageModal'); return; }

      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;

      const { action, msgId } = actionBtn.dataset;
      if (action === 'revoke') {
        await revokeShareByMsgId(msgId);
        return;
      }

      const room = getActiveRoom();
      const idx = room.messages.findIndex(m => m.id === msgId);
      if (idx === -1) return;
      const msg = room.messages[idx];

      if (action === 'fav') {
        msg.favorite = !msg.favorite;
        await saveState();
        renderRoomList();
        renderChatHeader();
        renderMessages();
        showToast(msg.favorite ? '상단에 고정(즐겨찾기)했습니다.' : '고정을 해제했습니다.');
      } else if (action === 'quote') {
        const raw = (msg.text || msg.share?.filename || '이전 메시지').replace(/\s+/g, ' ').trim();
        const quoted = `> ${raw.slice(0, 60)}${raw.length > 60 ? '…' : ''}\n`;
        el.messageInput.value = quoted + el.messageInput.value;
        updateComposerState();
        el.messageInput.focus();
        el.messageInput.setSelectionRange(quoted.length, quoted.length);
        showToast('이전 내용을 인용했습니다. 아래에 후속 내용을 작성하세요.');
      } else if (action === 'forward') {
        forwardingMsg = msg;
        const others = state.rooms.filter(r => r.id !== state.activeRoomId);
        el.forwardRoomList.innerHTML = others.length
          ? others.map(r => `<button type="button" class="forward-room-btn" data-forward-room="${escapeHtml(r.id)}"><span>${escapeHtml(r.icon)}</span><span>${escapeHtml(r.name)}</span></button>`).join('')
          : `<div style="font-size:13px;color:var(--text-muted);padding:12px 0;">전달할 다른 채팅방이 없습니다. 먼저 채팅방을 추가해 주세요.</div>`;
        openModal('forwardModal');
      } else if (action === 'copy') {
        const url = (msg.share && !msg.share.revoked) ? msg.share.url : '';
        const payload = url ? (msg.text ? `${msg.text}\n${url}` : url) : msg.text;
        if (!payload) { showToast('복사할 내용이 없습니다.'); return; }
        await copyToClipboard(payload);
        showToast('클립보드에 복사했습니다.');
      } else if (action === 'qr') {
        openQrModal((msg.share && !msg.share.revoked ? msg.share.url : '') || msg.text || '');
      } else if (action === 'resend') {
        await resendMessageById(msgId);
      } else if (action === 'delete') {
        room.messages.splice(idx, 1);
        await saveState();
        renderRoomList();
        renderChatHeader();
        renderMessages();
        showToast('기록을 삭제했습니다.');
      }
    });

    // 첨부 칩 개별 제거
    el.attachmentChips.addEventListener('click', e => {
      const rm = e.target.closest('[data-remove-att]');
      if (!rm) return;
      pendingAttachments = pendingAttachments.filter(a => a.id !== rm.dataset.removeAtt);
      renderAttachmentBar();
      updateComposerState();
    });

    // 입력창 & 툴바
    el.messageInput.addEventListener('input', updateComposerState);
    el.messageInput.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        const useCtrl = state.settings.shortcut === 'ctrlEnter';
        if ((useCtrl && (e.ctrlKey || e.metaKey)) || (!useCtrl && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          sendMessage();
        }
      }
    });

    document.addEventListener('paste', e => {
      if (!el.lockOverlay.hidden || !el.captureModal.hidden) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (!files.length) return;
      e.preventDefault();
      if (files.length === 1) {
        openCaptureEditorFromImageFile(files[0]);
      } else {
        addAttachmentFiles(files);
      }
    });

    el.sendBtn.addEventListener('click', sendMessage);
    el.attachImageBtn.addEventListener('click', () => el.imageFileInput.click());
    el.captureScreenBtn.addEventListener('click', startScreenCapture);
    el.attachFileBtn.addEventListener('click', () => el.generalFileInput.click());

    // 캡처 편집 모달 이벤트
    const syncCaptureFullscreenUi = isFull => {
      el.captureModalCard.classList.toggle('is-fullscreen', isFull);
      el.captureModal.classList.toggle('is-fullscreen-backdrop', isFull);
      el.captureFullscreenBtn.textContent = isFull ? '🗗' : '⛶';
      el.captureFullscreenBtn.title = isFull ? '기본 크기로 축소' : '진짜 전체화면 전환';
      requestAnimationFrame(fitCaptureCanvasToWrap);
    };

    el.captureFullscreenBtn.addEventListener('click', async () => {
      const willFull = !el.captureModalCard.classList.contains('is-fullscreen');
      syncCaptureFullscreenUi(willFull);
      try {
        if (willFull && el.captureModal.requestFullscreen && !document.fullscreenElement) {
          await el.captureModal.requestFullscreen();
        } else if (!willFull && document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Fullscreen API가 제한된 환경에서도 CSS 100vw x 100dvh로 동작
      }
      setTimeout(fitCaptureCanvasToWrap, 80);
    });

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && el.captureModalCard.classList.contains('is-fullscreen')) {
        syncCaptureFullscreenUi(false);
      } else {
        requestAnimationFrame(fitCaptureCanvasToWrap);
      }
    });

    if (window.ResizeObserver && el.captureCanvas?.parentElement) {
      new ResizeObserver(() => {
        if (!el.captureModal.hidden) fitCaptureCanvasToWrap();
      }).observe(el.captureCanvas.parentElement);
    }

    el.captureCropModeBtn.addEventListener('click', () => setCaptureMode('crop'));
    el.captureMaskModeBtn.addEventListener('click', () => setCaptureMode('mask'));
    el.captureUndoBtn.addEventListener('click', () => {
      if (captureHistory.length > 1) { captureHistory.pop(); renderCaptureCanvas(); }
    });
    el.captureResetBtn.addEventListener('click', () => {
      if (captureHistory.length > 1) { captureHistory = [captureHistory[0]]; renderCaptureCanvas(); }
    });

    el.captureCanvas.addEventListener('pointerdown', e => {
      if (!captureHistory.length) return;
      el.captureCanvas.setPointerCapture(e.pointerId);
      const pt = getCanvasCoords(e);
      captureDrag = { startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
    });

    el.captureCanvas.addEventListener('pointermove', e => {
      if (!captureDrag) return;
      const pt = getCanvasCoords(e);
      captureDrag.curX = pt.x;
      captureDrag.curY = pt.y;
      const x = Math.min(captureDrag.startX, captureDrag.curX);
      const y = Math.min(captureDrag.startY, captureDrag.curY);
      const w = Math.abs(captureDrag.curX - captureDrag.startX);
      const h = Math.abs(captureDrag.curY - captureDrag.startY);
      renderCaptureCanvas({ x, y, w, h });
    });

    el.captureCanvas.addEventListener('pointerup', () => {
      if (!captureDrag) return;
      const x = Math.round(Math.min(captureDrag.startX, captureDrag.curX));
      const y = Math.round(Math.min(captureDrag.startY, captureDrag.curY));
      const w = Math.round(Math.abs(captureDrag.curX - captureDrag.startX));
      const h = Math.round(Math.abs(captureDrag.curY - captureDrag.startY));
      captureDrag = null;

      if (w < 10 || h < 10) {
        renderCaptureCanvas();
        return;
      }

      const current = captureHistory[captureHistory.length - 1];
      if (captureMode === 'crop') {
        const cropped = document.createElement('canvas');
        cropped.width = w;
        cropped.height = h;
        cropped.getContext('2d').drawImage(current, x, y, w, h, 0, 0, w, h);
        captureHistory.push(cropped);
        showToast(`영역 자르기 완료 (${w}×${h})`);
      } else {
        const masked = cloneCanvas(current);
        const ctx = masked.getContext('2d');
        ctx.fillStyle = '#111111';
        ctx.fillRect(x, y, w, h);
        captureHistory.push(masked);
        showToast('선택 영역을 검정 박스로 가렸습니다.');
      }
      renderCaptureCanvas();
    });

    el.captureAttachBtn.addEventListener('click', async () => {
      const file = await exportCaptureToFile();
      if (!file) return;
      closeModal('captureModal');
      captureHistory = [];
      addAttachmentFiles([file]);
    });

    el.captureSendNowBtn.addEventListener('click', async () => {
      const file = await exportCaptureToFile();
      if (!file) return;
      closeModal('captureModal');
      captureHistory = [];
      addAttachmentFiles([file]);
      await sendMessage();
    });
    el.imageFileInput.addEventListener('change', e => { addAttachmentFiles(e.target.files); e.target.value = ''; });
    el.generalFileInput.addEventListener('change', e => { addAttachmentFiles(e.target.files); e.target.value = ''; });

    el.quickSnippetBtn.addEventListener('click', () => {
      el.symbolPopover.hidden = true;
      el.snippetPopover.hidden = !el.snippetPopover.hidden;
    });
    el.closeSnippetPopoverBtn.addEventListener('click', () => { el.snippetPopover.hidden = true; });

    // 특수문자·이모지 선택기 이벤트
    renderSymbolGrid('admin');
    el.symbolPickerBtn.addEventListener('click', () => {
      el.snippetPopover.hidden = true;
      el.symbolPopover.hidden = !el.symbolPopover.hidden;
    });
    el.closeSymbolPopoverBtn.addEventListener('click', () => { el.symbolPopover.hidden = true; });
    el.symbolTabs.addEventListener('click', e => {
      const tab = e.target.closest('[data-sym-cat]');
      if (tab) renderSymbolGrid(tab.dataset.symCat);
    });
    el.symbolGrid.addEventListener('click', e => {
      const btn = e.target.closest('[data-symbol]');
      if (!btn) return;
      insertAtCursor(el.messageInput, btn.dataset.symbol);
    });

    el.cleanFormatBtn.addEventListener('click', () => {
      const raw = el.messageInput.value;
      if (!raw.trim()) { showToast('정리할 텍스트를 먼저 입력해 주세요.'); return; }
      el.messageInput.value = cleanPastedText(raw);
      updateComposerState();
      showToast('불필요한 공백과 줄바꿈을 정리했습니다.');
    });

    el.composerQrBtn.addEventListener('click', () => openQrModal(el.messageInput.value.trim()));
    el.shortcutToggleBtn.addEventListener('click', async () => {
      state.settings.shortcut = state.settings.shortcut === 'enter' ? 'ctrlEnter' : 'enter';
      await saveState();
      applyThemeAndSettings();
      showToast(state.settings.shortcut === 'enter' ? 'Enter 전송 모드로 전환됨' : 'Ctrl+Enter 전송 모드로 전환됨');
    });

    el.chatCanvas.addEventListener('dragover', e => { e.preventDefault(); el.dropOverlay.hidden = false; });
    el.chatCanvas.addEventListener('dragleave', e => { if (e.target === el.chatCanvas) el.dropOverlay.hidden = true; });
    el.chatCanvas.addEventListener('drop', e => {
      e.preventDefault();
      el.dropOverlay.hidden = true;
      if (e.dataTransfer?.files?.length) addAttachmentFiles(e.dataTransfer.files);
    });

    // 방/상용구 모달 폼
    el.roomEmojiPicker.addEventListener('click', e => {
      const btn = e.target.closest('.emoji-choice');
      if (!btn) return;
      selectedRoomEmoji = btn.dataset.emoji;
      renderEmojiPicker();
    });

    el.roomForm.addEventListener('submit', async e => {
      e.preventDefault();
      const id = el.roomFormId.value;
      const name = el.roomNameInput.value.trim();
      const memo = el.roomMemoInput.value.trim();
      if (!name) return;
      if (id) {
        const room = state.rooms.find(r => r.id === id);
        if (room) { room.icon = selectedRoomEmoji; room.name = name; room.memo = memo; }
        showToast('채팅방 정보를 수정했습니다.');
      } else {
        const newRoom = { id: uid('room'), icon: selectedRoomEmoji, name, memo, messages: [] };
        state.rooms.unshift(newRoom);
        state.activeRoomId = newRoom.id;
        showToast('새 발신 채팅방을 추가했습니다.');
      }
      await saveState();
      closeModal('roomModal');
      renderRoomList();
      renderDrawerList();
      renderChatHeader();
      renderMessages();
    });

    el.deleteRoomBtn.addEventListener('click', async () => {
      const id = el.roomFormId.value;
      if (!id || state.rooms.length <= 1) return;
      if (!confirm('이 채팅방과 발신 기록을 모두 삭제할까요?')) return;
      state.rooms = state.rooms.filter(r => r.id !== id);
      if (state.activeRoomId === id) state.activeRoomId = state.rooms[0].id;
      await saveState();
      closeModal('roomModal');
      renderAll();
      showToast('채팅방을 삭제했습니다.');
    });

    el.snippetForm.addEventListener('submit', async e => {
      e.preventDefault();
      const id = el.snippetFormId.value;
      const title = el.snippetTitleInput.value.trim();
      const body = el.snippetBodyInput.value.trim();
      if (!title || !body) return;
      if (id) {
        const snip = state.snippets.find(s => s.id === id);
        if (snip) { snip.title = title; snip.body = body; }
        showToast('상용구를 수정했습니다.');
      } else {
        state.snippets.unshift({ id: uid('snip'), title, body });
        showToast('새 상용구를 추가했습니다.');
      }
      await saveState();
      closeModal('snippetModal');
      renderSnippetList();
    });

    el.deleteSnippetBtn.addEventListener('click', async () => {
      const id = el.snippetFormId.value;
      if (!id) return;
      state.snippets = state.snippets.filter(s => s.id !== id);
      await saveState();
      closeModal('snippetModal');
      renderSnippetList();
      showToast('상용구를 삭제했습니다.');
    });

    // 환경설정
    el.saveKakaoKeyBtn.addEventListener('click', async () => {
      state.settings.kakaoKey = el.kakaoKeyInput.value.trim();
      await saveState();
      initKakaoSdk(false);
      showToast(sdkConnected ? '카카오 SDK 연동 완료!' : '앱 키가 저장되었습니다.');
    });

    el.saveLockPinBtn.addEventListener('click', async () => {
      const pin = el.lockPinInput.value.trim();
      if (!pin) {
        state.settings.lockPinHash = '';
        await saveState();
        resetIdleTimer();
        showToast('화면 잠금 PIN이 해제되었습니다.');
        return;
      }
      state.settings.lockPinHash = await sha256Hex(`lock:${pin}`);
      el.lockPinInput.value = '';
      await saveState();
      resetIdleTimer();
      showToast('화면 잠금 PIN이 저장되었습니다. (Ctrl+L로 즉시 잠금)');
    });

    el.autoLockSelect.addEventListener('change', async e => {
      state.settings.autoLockMinutes = Number(e.target.value);
      await saveState();
      resetIdleTimer();
    });

    el.forwardRoomList.addEventListener('click', async e => {
      const btn = e.target.closest('[data-forward-room]');
      if (!btn || !forwardingMsg) return;
      const targetRoom = state.rooms.find(r => r.id === btn.dataset.forwardRoom);
      if (!targetRoom) return;
      targetRoom.messages.push({
        ...JSON.parse(JSON.stringify(forwardingMsg)),
        id: uid('msg'),
        favorite: false,
        createdAt: new Date().toISOString()
      });
      await saveState();
      closeModal('forwardModal');
      forwardingMsg = null;
      renderRoomList();
      renderDrawerList();
      showToast(`"${targetRoom.name}" 방으로 기록을 전달했습니다.`);
    });

    // ④ 예약 발송 알림 이벤트
    el.openScheduleModalBtn.addEventListener('click', () => {
      const target = new Date(Date.now() + 10 * 60 * 1000);
      const pad = n => String(n).padStart(2, '0');
      el.scheduleDateInput.value = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
      el.scheduleTimeInput.value = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
      if (el.messageInput.value.trim()) el.scheduleTextInput.value = el.messageInput.value.trim();
      renderScheduleList();
      openModal('scheduleModal');
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    });

    el.scheduleForm.addEventListener('submit', async e => {
      e.preventDefault();
      const d = el.scheduleDateInput.value;
      const t = el.scheduleTimeInput.value;
      const text = el.scheduleTextInput.value.trim();
      if (!d || !t || !text) return;
      const scheduledAt = new Date(`${d}T${t}:00`).toISOString();
      if (!Array.isArray(state.reminders)) state.reminders = [];
      state.reminders.push({ id: uid('rem'), roomId: state.activeRoomId, text, scheduledAt, triggered: false });
      await saveState();
      el.scheduleTextInput.value = '';
      renderScheduleList();
      showToast('발송 예약 알림이 등록되었습니다.');
    });

    el.scheduleList.addEventListener('click', async e => {
      const btn = e.target.closest('[data-del-reminder]');
      if (!btn) return;
      state.reminders = (state.reminders || []).filter(r => r.id !== btn.dataset.delReminder);
      await saveState();
      renderScheduleList();
      showToast('예약 알림을 삭제했습니다.');
    });

    el.reminderSendNowBtn.addEventListener('click', async () => {
      if (!activeDueReminder) return;
      const text = activeDueReminder.text;
      el.reminderBar.hidden = true;
      activeDueReminder = null;
      el.messageInput.value = text;
      updateComposerState();
      await sendMessage();
    });

    el.reminderDismissBtn.addEventListener('click', () => {
      el.reminderBar.hidden = true;
      activeDueReminder = null;
    });

    el.shortcutSelect.addEventListener('change', async e => { state.settings.shortcut = e.target.value; await saveState(); applyThemeAndSettings(); });
    el.longTextModeSelect.addEventListener('change', async e => { state.settings.longTextMode = e.target.value; await saveState(); });
    el.kakaoButtonCardCheck.addEventListener('change', async e => { state.settings.kakaoButtonCard = e.target.checked; await saveState(); });
    el.defaultTtlSelect.addEventListener('change', async e => { state.settings.defaultTtl = Number(e.target.value); await saveState(); });
    el.piiGuardCheck.addEventListener('change', async e => { state.settings.piiGuard = e.target.checked; await saveState(); });

    el.bgPicker.addEventListener('click', async e => {
      const btn = e.target.closest('.bg-option');
      if (!btn) return;
      const bg = btn.dataset.bg;
      if (bg === 'dark') { state.settings.theme = 'dark'; state.settings.chatBg = 'dark'; }
      else { state.settings.theme = 'light'; state.settings.chatBg = bg; }
      await saveState();
      applyThemeAndSettings();
    });

    el.exportJsonBtn.addEventListener('click', () => {
      downloadFile(JSON.stringify(state, null, 2), `마이톡톡_전체백업_${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
      showToast('전체 백업 JSON 파일을 내려받았습니다.');
    });

    el.importJsonBtn.addEventListener('click', () => el.importJsonInput.click());
    el.importJsonInput.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!Array.isArray(parsed.rooms) || !parsed.rooms.length) throw new Error('invalid');
          state = mergeWithDefaults(parsed);
          await saveState();
          initKakaoSdk(true);
          renderAll();
          closeModal('settingsModal');
          showToast('백업 데이터를 복원했습니다.');
        } catch {
          showToast('올바른 마이톡톡 백업 JSON 파일이 아닙니다.');
        }
        el.importJsonInput.value = '';
      };
      reader.readAsText(file);
    });

    el.resetAllBtn.addEventListener('click', async () => {
      if (!confirm('모든 채팅방, 발신 기록, 상용구, 설정을 초기화할까요?')) return;
      try { await idbDelete(IDB_KEY); } catch { /* ignore */ }
      localStorage.removeItem(LEGACY_LS_KEY);
      state = DEFAULT_STATE();
      initKakaoSdk(true);
      renderAll();
      closeModal('settingsModal');
      showToast('모든 로컬 기록이 초기화되었습니다.');
    });

    el.copyQrContentBtn.addEventListener('click', async () => {
      if (!currentQrContent) return;
      await copyToClipboard(currentQrContent);
      showToast('QR 내용을 클립보드에 복사했습니다.');
    });

    const resolvePii = choice => {
      closeModal('piiModal');
      if (pendingPiiResolver) { const r = pendingPiiResolver; pendingPiiResolver = null; r(choice); }
    };
    el.piiCancelBtn.addEventListener('click', () => resolvePii('cancel'));
    el.piiMaskSendBtn.addEventListener('click', () => resolvePii('mask'));
    el.piiRawSendBtn.addEventListener('click', () => resolvePii('raw'));

    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.close === 'piiModal') resolvePii('cancel');
        else closeModal(btn.dataset.close);
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) {
          if (backdrop.id === 'piiModal') resolvePii('cancel');
          else backdrop.hidden = true;
        }
      });
    });

    // 전역 단축키 & 활동 감지
    document.addEventListener('keydown', e => {
      resetIdleTimer();
      if (!el.lockOverlay.hidden) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        el.msgSearchBar.hidden = false;
        el.msgSearchInput.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockScreen();
      } else if (e.key === 'Escape') {
        el.snippetPopover.hidden = true;
        el.symbolPopover.hidden = true;
        if (!el.piiModal.hidden) resolvePii('cancel');
        document.querySelectorAll('.modal-backdrop').forEach(m => { m.hidden = true; });
      }
    });

    ['mousemove', 'mousedown', 'touchstart'].forEach(evt => {
      document.addEventListener(evt, resetIdleTimer, { passive: true });
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();
    state = await loadState();
    renderAll();
    checkBackendHealth();
    setTimeout(() => initKakaoSdk(true), 250);
    setInterval(checkDueReminders, 10000);
    setTimeout(checkDueReminders, 1500);
  });
})();
