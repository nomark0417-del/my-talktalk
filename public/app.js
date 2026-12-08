(() => {
  'use strict';

  const LEGACY_LS_KEY = 'my_talktalk_state_v1';
  const IDB_NAME = 'my_talktalk_db';
  const IDB_STORE = 'kv';
  const IDB_KEY = 'state_v2';
  const ROOM_EMOJIS = ['💬', '📌', '💼', '🏠', '👤', '👥', '📢', '📝'];
  const KAKAO_TEXT_LIMIT = 200;
  const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

  const DEFAULT_STATE = () => ({
    rooms: [
      { id: 'room-default', icon: '💬', name: '기본 발신함', memo: '자주 보내는 메시지와 파일 전달 공간', messages: [] },
      { id: 'room-memo', icon: '📌', name: '나에게 메모', memo: '링크·사진·문서 임시 전달 및 보관', messages: [] },
      { id: 'room-work', icon: '💼', name: '업무 전달', memo: '공지사항·안내 문구 발송 및 이력 관리', messages: [] }
    ],
    snippets: [
      { id: 'snip-1', title: '확인 요청', body: '안녕하세요. 전달드린 내용 확인 후 회신 부탁드립니다. 감사합니다.' },
      { id: 'snip-2', title: '잠시 후 연락', body: '현재 회의(업무) 중이라 확인이 어렵습니다. 마치는 대로 바로 연락드리겠습니다.' },
      { id: 'snip-3', title: '자료 공유 안내', body: '요청하신 자료 정리하여 전달드립니다. 추가 수정 사항 있으시면 말씀해 주세요.' }
    ],
    activeRoomId: 'room-default',
    settings: {
      kakaoKey: '',
      shortcut: 'enter', // 'enter' | 'ctrlEnter'
      longTextMode: 'viewer', // 'viewer' | 'split' | 'copy'
      defaultTtl: 3600,
      piiGuard: true,
      theme: 'light',
      chatBg: 'sky'
    }
  });

  let state = DEFAULT_STATE();
  let activeTab = 'chats';
  let roomSearchQuery = '';
  let msgSearchQuery = '';
  let showFavoritesOnly = false;
  let pendingAttachment = null; // { kind: 'image'|'file', file: File, previewUrl?: string, name, sizeBytes, sizeLabel }
  let selectedRoomEmoji = '💬';
  let sdkConnected = false;
  let backendStatus = { ok: false, kv: false, r2: false, fileReady: false, maxFileSizeMb: 15 };
  let isSending = false;
  let currentQrContent = '';
  let pendingPiiResolver = null;

  const el = {
    app: document.getElementById('app'),
    navBtns: document.querySelectorAll('.nav-btn[data-tab]'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeToggleIcon: document.getElementById('themeToggleIcon'),
    sdkStatusBtn: document.getElementById('sdkStatusBtn'),
    sdkStatusDot: document.getElementById('sdkStatusDot'),
    paneSdkBadge: document.getElementById('paneSdkBadge'),

    chatsView: document.getElementById('chatsView'),
    snippetsView: document.getElementById('snippetsView'),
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

    msgSearchBar: document.getElementById('msgSearchBar'),
    msgSearchInput: document.getElementById('msgSearchInput'),
    msgSearchCount: document.getElementById('msgSearchCount'),
    closeMsgSearchBtn: document.getElementById('closeMsgSearchBtn'),

    chatCanvas: document.getElementById('chatCanvas'),
    dropOverlay: document.getElementById('dropOverlay'),
    messageList: document.getElementById('messageList'),

    attachmentBar: document.getElementById('attachmentBar'),
    attachmentThumb: document.getElementById('attachmentThumb'),
    attachmentFileIcon: document.getElementById('attachmentFileIcon'),
    attachmentName: document.getElementById('attachmentName'),
    attachmentSize: document.getElementById('attachmentSize'),
    removeAttachmentBtn: document.getElementById('removeAttachmentBtn'),
    shareTtlSelect: document.getElementById('shareTtlSelect'),
    shareOneTimeCheck: document.getElementById('shareOneTimeCheck'),
    sharePinInput: document.getElementById('sharePinInput'),

    snippetPopover: document.getElementById('snippetPopover'),
    closeSnippetPopoverBtn: document.getElementById('closeSnippetPopoverBtn'),
    popoverSnippetList: document.getElementById('popoverSnippetList'),

    messageInput: document.getElementById('messageInput'),
    imageFileInput: document.getElementById('imageFileInput'),
    generalFileInput: document.getElementById('generalFileInput'),
    attachImageBtn: document.getElementById('attachImageBtn'),
    attachFileBtn: document.getElementById('attachFileBtn'),
    quickSnippetBtn: document.getElementById('quickSnippetBtn'),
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

    settingsModal: document.getElementById('settingsModal'),
    kakaoKeyInput: document.getElementById('kakaoKeyInput'),
    saveKakaoKeyBtn: document.getElementById('saveKakaoKeyBtn'),
    serverStatusHint: document.getElementById('serverStatusHint'),
    shortcutSelect: document.getElementById('shortcutSelect'),
    longTextModeSelect: document.getElementById('longTextModeSelect'),
    defaultTtlSelect: document.getElementById('defaultTtlSelect'),
    piiGuardCheck: document.getElementById('piiGuardCheck'),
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

    imageModal: document.getElementById('imageModal'),
    lightboxImage: document.getElementById('lightboxImage'),
    toastContainer: document.getElementById('toastContainer')
  };

  // --- IndexedDB 대용량 저장소 (+ localStorage 자동 마이그레이션) ---
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unsupported'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDelete(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function mergeWithDefaults(parsed) {
    const base = DEFAULT_STATE();
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      rooms: Array.isArray(parsed.rooms) && parsed.rooms.length ? parsed.rooms : base.rooms,
      snippets: Array.isArray(parsed.snippets) ? parsed.snippets : base.snippets,
      activeRoomId: parsed.activeRoomId || base.rooms[0].id,
      settings: { ...base.settings, ...(parsed.settings || {}) }
    };
  }

  async function loadState() {
    try {
      const saved = await idbGet(IDB_KEY);
      if (saved) return mergeWithDefaults(saved);

      // 기존 v1 localStorage 데이터 자동 마이그레이션
      const legacy = localStorage.getItem(LEGACY_LS_KEY);
      if (legacy) {
        const migrated = mergeWithDefaults(JSON.parse(legacy));
        await idbSet(IDB_KEY, migrated);
        return migrated;
      }
      return DEFAULT_STATE();
    } catch {
      try {
        const raw = localStorage.getItem(LEGACY_LS_KEY);
        return raw ? mergeWithDefaults(JSON.parse(raw)) : DEFAULT_STATE();
      } catch {
        return DEFAULT_STATE();
      }
    }
  }

  async function saveState() {
    try {
      await idbSet(IDB_KEY, state);
      return true;
    } catch {
      try {
        localStorage.setItem(LEGACY_LS_KEY, JSON.stringify(state));
        return true;
      } catch {
        showToast('브라우저 저장 공간이 부족합니다. 오래된 기록을 정리해 주세요.');
        return false;
      }
    }
  }

  function getActiveRoom() {
    return state.rooms.find(r => r.id === state.activeRoomId) || state.rooms[0];
  }

  // --- 유틸리티 ---
  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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
    const safe = escapeHtml(text);
    if (!query) return safe;
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escapedQuery})`, 'gi'), '<mark>$1</mark>');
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
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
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
    {
      label: '주민등록번호',
      regex: /\b(\d{6})[- ]?([1-4]\d{6})\b/g,
      mask: (_, a, b) => `${a}-${b[0]}******`
    },
    {
      label: '휴대전화번호',
      regex: /\b(01[016789])[- ]?(\d{3,4})[- ]?(\d{4})\b/g,
      mask: (_, a, _b, c) => `${a}-****-${c}`
    },
    {
      label: '카드번호 형태',
      regex: /\b(\d{4})[- ](\d{4})[- ](\d{4})[- ](\d{4})\b/g,
      mask: (_, a, _b, _c, d) => `${a}-****-****-${d}`
    },
    {
      label: '계좌번호 형태(연속 11~14자리)',
      regex: /\b(\d{3,4})[- ]?(\d{2,6})[- ]?(\d{4,6})\b/g,
      mask: (m, a, b, c) => {
        const digits = `${a}${b}${c}`;
        if (digits.length < 11 || digits.length > 14) return m;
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
      if (matches.length) {
        found.push(`${rule.label} (${matches.length}건)`);
      }
    }
    return found;
  }

  function maskPii(text) {
    let out = text;
    for (const rule of PII_RULES) {
      out = out.replace(rule.regex, rule.mask);
    }
    return out;
  }

  function confirmPiiModal(detectedItems) {
    return new Promise(resolve => {
      pendingPiiResolver = resolve;
      el.piiDetectedList.innerHTML = detectedItems.map(item => `<li>${escapeHtml(item)}</li>`).join('');
      openModal('piiModal');
    });
  }

  // --- 오프라인 QR 코드 모달 ---
  function openQrModal(content) {
    if (!content) {
      showToast('QR 코드로 변환할 내용이 없습니다.');
      return;
    }
    if (typeof window.qrcode !== 'function') {
      showToast('QR 생성 모듈을 불러오지 못했습니다.');
      return;
    }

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
      showToast('내용이 너무 길어 QR 코드로 변환할 수 없습니다. 원문 뷰어 링크를 생성해 QR로 띄워보세요.');
    }
  }

  // --- 백엔드 헬스 체크 & 카카오 SDK ---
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
        maxFileSizeMb: data.maxFileSizeMb || 15
      };
    } catch {
      backendStatus = { ok: false, kv: false, r2: false, fileReady: false, maxFileSizeMb: 15 };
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
        if (!silent) showToast('카카오 앱 키 초기화에 실패했습니다. 키를 확인해 주세요.');
      }
    }
    updateStatusIndicators();
  }

  function updateStatusIndicators() {
    const anyReady = sdkConnected || (backendStatus.ok && backendStatus.kv);
    el.sdkStatusDot.classList.toggle('connected', anyReady);

    const parts = [];
    parts.push(sdkConnected ? '카톡 SDK 연동됨' : '카톡 키 미설정');
    parts.push(backendStatus.ok && backendStatus.fileReady ? '파일·뷰어 서버 정상' : '로컬 전용 모드');
    el.paneSdkBadge.textContent = parts.join(' · ');

    if (el.serverStatusHint) {
      el.serverStatusHint.innerHTML = backendStatus.ok
        ? `✅ <strong>임시 파일·원문 뷰어 서버 연결됨</strong> (${backendStatus.r2 ? 'R2+KV' : 'KV 스토리지'} / 최대 ${backendStatus.maxFileSizeMb}MB)<br/>카카오 앱 키를 입력하면 전송 시 카카오톡 공유 창이 바로 열립니다.`
        : `ℹ️ 현재 정적 로컬 모드로 실행 중입니다. 임시 파일·원문 뷰어 링크를 쓰려면 Cloudflare Workers(<code>npm run dev</code> / <code>deploy</code>)로 실행해 주세요.`;
    }
  }

  // --- 백엔드 API 호출 ---
  async function createRemoteTextShare(text, title) {
    const ttlSeconds = Number(el.shareTtlSelect.value || state.settings.defaultTtl || 3600);
    const oneTime = el.shareOneTimeCheck.checked;
    const pin = el.sharePinInput.value.trim();

    const res = await fetch('/api/share/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, title, ttlSeconds, oneTime, pin })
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

  function splitChunks(text, size = KAKAO_TEXT_LIMIT) {
    const chunks = [];
    for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
    return chunks;
  }

  async function dispatchToKakaoOrClipboard(sharePayloadText, shareUrl = null) {
    const clipboardText = shareUrl
      ? (sharePayloadText ? `${sharePayloadText}\n${shareUrl}` : shareUrl)
      : sharePayloadText;

    if (!sdkConnected || !window.Kakao || !window.Kakao.Share) {
      if (clipboardText) await copyToClipboard(clipboardText);
      return 'copied';
    }

    const linkUrl = shareUrl || (location.href.startsWith('http') ? location.href : 'https://developers.kakao.com');
    try {
      window.Kakao.Share.sendDefault({
        objectType: 'text',
        text: (sharePayloadText || '공유 링크를 확인해 주세요.').slice(0, KAKAO_TEXT_LIMIT),
        link: { mobileWebUrl: linkUrl, webUrl: linkUrl }
      });
      return 'kakao';
    } catch {
      if (clipboardText) await copyToClipboard(clipboardText);
      return 'copied-fallback';
    }
  }

  // --- 테마 & 설정 적용 ---
  function applyThemeAndSettings() {
    const { theme, chatBg, shortcut, longTextMode, defaultTtl, piiGuard, kakaoKey } = state.settings;
    document.body.dataset.theme = theme;
    document.body.dataset.chatBg = theme === 'dark' ? 'dark' : chatBg;

    el.themeToggleIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    el.shortcutToggleBtn.textContent = shortcut === 'enter' ? '⌨️ Enter 전송' : '⌨️ Ctrl+Enter 전송';
    el.shortcutSelect.value = shortcut;
    el.longTextModeSelect.value = longTextMode;
    el.defaultTtlSelect.value = String(defaultTtl || 3600);
    el.shareTtlSelect.value = String(defaultTtl || 3600);
    el.piiGuardCheck.checked = piiGuard !== false;
    el.kakaoKeyInput.value = kakaoKey || '';

    el.bgPicker.querySelectorAll('.bg-option').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.bg === (theme === 'dark' ? 'dark' : chatBg));
    });
  }

  // --- 렌더링 ---
  function renderAll() {
    applyThemeAndSettings();
    renderRoomList();
    renderSnippetList();
    renderChatHeader();
    renderMessages();
    updateComposerState();
  }

  function renderRoomList() {
    const q = roomSearchQuery.trim().toLowerCase();
    const filtered = state.rooms.filter(room => {
      if (!q) return true;
      const inMeta = room.name.toLowerCase().includes(q) || (room.memo || '').toLowerCase().includes(q);
      const inMsgs = room.messages.some(m =>
        (m.text || '').toLowerCase().includes(q) || (m.share?.filename || '').toLowerCase().includes(q)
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
        ? (last.text || (last.share?.filename ? `📎 ${last.share.filename}` : last.image ? '🖼️ 사진 첨부' : ''))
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
      const summary = latestPinned.text || (latestPinned.share?.filename ? `📎 ${latestPinned.share.filename}` : '🖼️ 사진 메시지');
      el.pinnedJumpBtn.textContent = pinnedMsgs.length > 1 ? `${summary} (외 ${pinnedMsgs.length - 1}건)` : summary;
      el.pinnedJumpBtn.dataset.msgId = latestPinned.id;
      el.pinnedResendBtn.dataset.msgId = latestPinned.id;
    } else {
      el.pinnedBar.hidden = true;
    }
  }

  function renderMessages() {
    const room = getActiveRoom();
    const q = msgSearchQuery.trim();
    const qLower = q.toLowerCase();

    let list = room.messages;
    if (showFavoritesOnly) list = list.filter(m => m.favorite);
    if (qLower) {
      list = list.filter(m =>
        (m.text || '').toLowerCase().includes(qLower) || (m.share?.filename || '').toLowerCase().includes(qLower)
      );
    }

    el.msgSearchCount.textContent = q ? `${list.length}건` : '';

    if (!list.length) {
      if (showFavoritesOnly || q) {
        el.messageList.innerHTML = `
          <div class="empty-guide">
            <h3>${showFavoritesOnly ? '⭐ 즐겨찾기한 메시지가 없습니다' : '🔍 검색 결과가 없습니다'}</h3>
            <ul>
              <li>${showFavoritesOnly ? '메시지 아래 <strong>☆ 고정</strong> 버튼을 눌러 중요 발신 내역을 고정해 두세요.' : '다른 검색어로 다시 찾아보세요.'}</li>
            </ul>
          </div>
        `;
      } else {
        el.messageList.innerHTML = `
          <div class="empty-guide">
            <h3>${escapeHtml(room.icon)} ${escapeHtml(room.name)}</h3>
            <ul>
              <li><strong>파일·사진 임시 공유:</strong> <code>📎 파일</code> 또는 드래그앤드롭으로 최대 25MB 파일을 올리면 만료·1회용·비밀번호 보호 링크가 자동 생성됩니다.</li>
              <li><strong>긴 글 원문 뷰어:</strong> 200자가 넘는 안내문도 원문 뷰어 링크 1개로 깔끔하게 전달합니다.</li>
              <li><strong>방화벽 우회 QR 코드:</strong> <code>📱 QR</code> 버튼으로 스마트폰 카메라 스캔 즉시 전달할 수 있습니다.</li>
              <li><strong>개인정보 발송 경고:</strong> 주민번호·전화번호·계좌번호가 감지되면 마스킹 후 전송할 수 있습니다.</li>
            </ul>
          </div>
        `;
      }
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
      const shareHtml = msg.share ? `
        <div class="share-card">
          <div class="share-card-title">${msg.share.type === 'file' ? '📎 임시 파일 공유' : '📄 원문 뷰어 링크'}${msg.share.hasPin ? ' 🔒' : ''}${msg.share.oneTime ? ' · 1회용' : ''}</div>
          ${msg.share.filename ? `<div>${escapeHtml(msg.share.filename)} (${formatBytes(msg.share.size || 0)})</div>` : ''}
          <a class="share-card-link" href="${escapeHtml(msg.share.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(msg.share.url)}</a>
          <div class="share-card-meta">만료: ${escapeHtml(new Date(msg.share.expiresAt).toLocaleString('ko-KR'))}</div>
        </div>
      ` : '';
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

  function updateComposerState() {
    const len = el.messageInput.value.length;
    el.charCounter.textContent = len > KAKAO_TEXT_LIMIT ? `${len}자 (긴 글)` : `${len}자`;
    el.charCounter.classList.toggle('over-chunk', len > KAKAO_TEXT_LIMIT);
    el.sendBtn.disabled = isSending || (len === 0 && !pendingAttachment);
    el.sendBtn.textContent = isSending ? '전송 중...' : '전송';
  }

  // --- 메시지/파일 전송 ---
  async function sendMessage() {
    if (isSending) return;
    let text = el.messageInput.value.trim();
    if (!text && !pendingAttachment) return;

    // 개인정보 발송 전 자동 경고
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

    try {
      // 1) 파일 또는 이미지 첨부 + 백엔드 연결됨 → 임시 공유 링크 생성
      if (pendingAttachment && backendStatus.ok && backendStatus.fileReady) {
        const uploaded = await createRemoteFileShare(pendingAttachment.file, text);
        shareMeta = {
          type: 'file',
          id: uploaded.id,
          url: uploaded.url,
          filename: uploaded.filename,
          size: uploaded.size,
          expiresAt: uploaded.expiresAt,
          oneTime: uploaded.oneTime,
          hasPin: uploaded.hasPin
        };
        const shareSummary = text
          ? `${text.slice(0, 140)}\n📎 ${uploaded.filename}`
          : `📎 ${uploaded.filename} (${formatBytes(uploaded.size)})`;
        dispatchResult = await dispatchToKakaoOrClipboard(shareSummary, uploaded.url);
      }
      // 2) 200자 초과 텍스트 + 원문 뷰어 모드 + 백엔드 KV 연결됨
      else if (text.length > KAKAO_TEXT_LIMIT && state.settings.longTextMode === 'viewer' && backendStatus.ok && backendStatus.kv) {
        const created = await createRemoteTextShare(text, room.name);
        shareMeta = {
          type: 'text',
          id: created.id,
          url: created.url,
          expiresAt: created.expiresAt,
          oneTime: created.oneTime,
          hasPin: created.hasPin
        };
        const preview = `${text.slice(0, 140)}…\n📄 전문 보기`;
        dispatchResult = await dispatchToKakaoOrClipboard(preview, created.url);
      }
      // 3) 일반 텍스트(또는 정적 폴백)
      else if (text) {
        if (text.length > KAKAO_TEXT_LIMIT && state.settings.longTextMode === 'split' && sdkConnected) {
          const chunks = splitChunks(text, KAKAO_TEXT_LIMIT - 10);
          await copyToClipboard(text);
          dispatchResult = await dispatchToKakaoOrClipboard(`[1/${chunks.length}] ${chunks[0]}`);
        } else {
          dispatchResult = await dispatchToKakaoOrClipboard(text);
        }
      }

      const newMsg = {
        id: uid('msg'),
        text,
        image: pendingAttachment?.kind === 'image' ? pendingAttachment.previewUrl : null,
        share: shareMeta,
        favorite: false,
        channel: dispatchResult === 'kakao' ? 'kakao' : 'local',
        createdAt: new Date().toISOString()
      };

      room.messages.push(newMsg);
      await saveState();

      el.messageInput.value = '';
      el.sharePinInput.value = '';
      el.shareOneTimeCheck.checked = false;
      clearAttachment();
      renderRoomList();
      renderChatHeader();
      renderMessages();

      if (shareMeta) {
        showToast(dispatchResult === 'kakao'
          ? '임시 공유 링크 생성 완료 · 카카오톡 공유 창을 열었습니다.'
          : '임시 공유 링크 생성 + 클립보드 복사 완료 (📱 QR로도 전달 가능)');
      } else if (dispatchResult === 'kakao') {
        showToast('카카오톡 공유 창을 열었습니다.');
      } else {
        showToast('로컬 기록 저장 + 클립보드 복사 완료');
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

    const shareUrl = target.share?.url || null;
    const text = target.text || (target.share?.filename ? `📎 ${target.share.filename}` : '');
    const res = await dispatchToKakaoOrClipboard(text, shareUrl);
    if (res === 'kakao') {
      showToast('카카오톡 공유 창으로 재전송을 시작했습니다.');
    } else {
      showToast('내용(또는 공유 링크)을 클립보드에 복사했습니다.');
    }
  }

  // --- 이미지/일반 파일 첨부 ---
  function attachGeneralFile(file) {
    if (!file) return;
    if (file.type && file.type.startsWith('image/')) {
      attachImageFile(file);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast('파일은 최대 25MB까지 첨부할 수 있습니다.');
      return;
    }
    pendingAttachment = {
      kind: 'file',
      file,
      previewUrl: null,
      name: file.name,
      sizeBytes: file.size,
      sizeLabel: formatBytes(file.size)
    };
    el.attachmentThumb.hidden = true;
    el.attachmentFileIcon.hidden = false;
    el.attachmentName.textContent = file.name;
    el.attachmentSize.textContent = pendingAttachment.sizeLabel;
    el.attachmentBar.hidden = false;
    updateComposerState();
    showToast(`파일 "${file.name}" 첨부됨`);
  }

  function attachImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('이미지 파일만 선택해 주세요.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast('이미지는 최대 25MB까지 첨부할 수 있습니다.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const MAX_DIM = 1400;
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
        const previewUrl = canvas.toDataURL('image/webp', 0.82);

        pendingAttachment = {
          kind: 'image',
          file,
          previewUrl,
          name: file.name || '붙여넣은_이미지.png',
          sizeBytes: file.size,
          sizeLabel: `${formatBytes(file.size)} (이미지)`
        };

        el.attachmentThumb.src = previewUrl;
        el.attachmentThumb.hidden = false;
        el.attachmentFileIcon.hidden = true;
        el.attachmentName.textContent = pendingAttachment.name;
        el.attachmentSize.textContent = pendingAttachment.sizeLabel;
        el.attachmentBar.hidden = false;
        updateComposerState();
        showToast('이미지가 첨부되었습니다.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function clearAttachment() {
    pendingAttachment = null;
    el.attachmentBar.hidden = true;
    el.attachmentThumb.removeAttribute('src');
    el.attachmentThumb.hidden = true;
    el.attachmentFileIcon.hidden = true;
    el.imageFileInput.value = '';
    el.generalFileInput.value = '';
    updateComposerState();
  }

  // --- 모달 제어 ---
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
      el.snippetModalTitle.textContent = '새 상용구 추가';
      el.snippetFormId.value = '';
      el.snippetTitleInput.value = '';
      el.snippetBodyInput.value = '';
      el.deleteSnippetBtn.hidden = true;
    }
    openModal('snippetModal');
    el.snippetTitleInput.focus();
  }

  function insertSnippetText(snippetId) {
    const snip = state.snippets.find(s => s.id === snippetId);
    if (!snip) return;
    const current = el.messageInput.value;
    el.messageInput.value = (current ? `${current}\n${snip.body}` : snip.body).slice(0, 20000);
    el.snippetPopover.hidden = true;
    updateComposerState();
    el.messageInput.focus();
    showToast(`상용구 "${snip.title}" 삽입됨`);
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
        el.app.classList.remove('mobile-chat-open');
      });
    });

    el.openSettingsBtn.addEventListener('click', () => {
      applyThemeAndSettings();
      updateStatusIndicators();
      openModal('settingsModal');
    });

    el.themeToggleBtn.addEventListener('click', async () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      await saveState();
      applyThemeAndSettings();
    });

    el.sdkStatusBtn.addEventListener('click', () => {
      showToast(el.paneSdkBadge.textContent);
    });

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
      renderChatHeader();
      renderMessages();
      el.app.classList.add('mobile-chat-open');
    });

    el.addSnippetBtn.addEventListener('click', () => openSnippetModal(null));
    el.snippetList.addEventListener('click', e => {
      const editBtn = e.target.closest('[data-edit-snippet]');
      if (editBtn) {
        const snip = state.snippets.find(s => s.id === editBtn.dataset.editSnippet);
        if (snip) openSnippetModal(snip);
        return;
      }
      const insertEl = e.target.closest('[data-insert-snippet]');
      if (insertEl) insertSnippetText(insertEl.dataset.insertSnippet);
    });

    el.popoverSnippetList.addEventListener('click', e => {
      const btn = e.target.closest('[data-insert-snippet]');
      if (btn) insertSnippetText(btn.dataset.insertSnippet);
    });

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

    el.pinnedResendBtn.addEventListener('click', () => {
      const id = el.pinnedResendBtn.dataset.msgId;
      if (id) resendMessageById(id);
    });

    el.messageList.addEventListener('click', async e => {
      const zoomImg = e.target.closest('[data-zoom-src]');
      if (zoomImg) { el.lightboxImage.src = zoomImg.dataset.zoomSrc; openModal('imageModal'); return; }

      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;

      const { action, msgId } = actionBtn.dataset;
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
      } else if (action === 'copy') {
        const payload = msg.share?.url
          ? (msg.text ? `${msg.text}\n${msg.share.url}` : msg.share.url)
          : msg.text;
        if (!payload) { showToast('복사할 텍스트나 링크가 없습니다.'); return; }
        await copyToClipboard(payload);
        showToast('클립보드에 복사했습니다.');
      } else if (action === 'qr') {
        const qrTarget = msg.share?.url || msg.text || '';
        openQrModal(qrTarget);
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

    el.messageInput.addEventListener('paste', e => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          attachImageFile(item.getAsFile());
          break;
        }
      }
    });

    el.sendBtn.addEventListener('click', sendMessage);
    el.attachImageBtn.addEventListener('click', () => el.imageFileInput.click());
    el.attachFileBtn.addEventListener('click', () => el.generalFileInput.click());
    el.imageFileInput.addEventListener('change', e => { if (e.target.files?.[0]) attachImageFile(e.target.files[0]); });
    el.generalFileInput.addEventListener('change', e => { if (e.target.files?.[0]) attachGeneralFile(e.target.files[0]); });
    el.removeAttachmentBtn.addEventListener('click', clearAttachment);

    el.quickSnippetBtn.addEventListener('click', () => { el.snippetPopover.hidden = !el.snippetPopover.hidden; });
    el.closeSnippetPopoverBtn.addEventListener('click', () => { el.snippetPopover.hidden = true; });

    el.cleanFormatBtn.addEventListener('click', () => {
      const raw = el.messageInput.value;
      if (!raw.trim()) { showToast('정리할 텍스트를 먼저 입력해 주세요.'); return; }
      el.messageInput.value = cleanPastedText(raw);
      updateComposerState();
      showToast('불필요한 공백과 줄바꿈을 정리했습니다.');
    });

    el.composerQrBtn.addEventListener('click', () => {
      openQrModal(el.messageInput.value.trim());
    });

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
      const file = e.dataTransfer?.files?.[0];
      if (file) attachGeneralFile(file);
    });

    // 채팅방 모달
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
      renderChatHeader();
      renderMessages();
    });

    el.deleteRoomBtn.addEventListener('click', async () => {
      const id = el.roomFormId.value;
      if (!id || state.rooms.length <= 1) return;
      if (!confirm('이 채팅방과 안의 발신 기록을 모두 삭제할까요?')) return;
      state.rooms = state.rooms.filter(r => r.id !== id);
      if (state.activeRoomId === id) state.activeRoomId = state.rooms[0].id;
      await saveState();
      closeModal('roomModal');
      renderAll();
      showToast('채팅방을 삭제했습니다.');
    });

    // 상용구 모달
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

    // 환경설정 모달
    el.saveKakaoKeyBtn.addEventListener('click', async () => {
      state.settings.kakaoKey = el.kakaoKeyInput.value.trim();
      await saveState();
      initKakaoSdk(false);
      showToast(sdkConnected ? '카카오 SDK 연동 완료!' : '앱 키가 저장되었습니다.');
    });

    el.shortcutSelect.addEventListener('change', async e => { state.settings.shortcut = e.target.value; await saveState(); applyThemeAndSettings(); });
    el.longTextModeSelect.addEventListener('change', async e => { state.settings.longTextMode = e.target.value; await saveState(); });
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

    // QR 복사 버튼
    el.copyQrContentBtn.addEventListener('click', async () => {
      if (!currentQrContent) return;
      await copyToClipboard(currentQrContent);
      showToast('QR 내용을 클립보드에 복사했습니다.');
    });

    // 개인정보 경고 모달 버튼
    const resolvePii = choice => {
      closeModal('piiModal');
      if (pendingPiiResolver) {
        const r = pendingPiiResolver;
        pendingPiiResolver = null;
        r(choice);
      }
    };
    el.piiCancelBtn.addEventListener('click', () => resolvePii('cancel'));
    el.piiMaskSendBtn.addEventListener('click', () => resolvePii('mask'));
    el.piiRawSendBtn.addEventListener('click', () => resolvePii('raw'));

    // 모달 닫기 공통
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

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        el.msgSearchBar.hidden = false;
        el.msgSearchInput.focus();
      } else if (e.key === 'Escape') {
        el.snippetPopover.hidden = true;
        if (!el.piiModal.hidden) resolvePii('cancel');
        document.querySelectorAll('.modal-backdrop').forEach(m => { m.hidden = true; });
      }
    });
  }

  // --- 초기화 ---
  document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();
    state = await loadState();
    renderAll();
    checkBackendHealth();
    setTimeout(() => initKakaoSdk(true), 250);
  });
})();
