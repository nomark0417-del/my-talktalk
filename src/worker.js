const MAX_FILE_BYTES_R2 = 25 * 1024 * 1024;
const MAX_FILE_BYTES_KV = 15 * 1024 * 1024;
const MAX_BUNDLE_FILES = 10;
const MAX_BUNDLE_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_CHARS = 20000;
const MIN_TTL = 60;
const MAX_TTL = 86400;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

function generateToken(byteLen = 12) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function sha256(input) {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function clampTtl(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 3600;
  return Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(n)));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function deleteRecordResources(env, id, rec) {
  const ops = [env.SHARE_KV.delete(`share:${id}`)];
  if (rec) {
    if (rec.r2Key && env.SHARE_R2) ops.push(env.SHARE_R2.delete(rec.r2Key));
    if (rec.kvBlobKey) ops.push(env.SHARE_KV.delete(rec.kvBlobKey));
    if (Array.isArray(rec.files)) {
      for (const f of rec.files) {
        if (f.r2Key && env.SHARE_R2) ops.push(env.SHARE_R2.delete(f.r2Key));
        if (f.kvBlobKey) ops.push(env.SHARE_KV.delete(f.kvBlobKey));
      }
    }
  }
  await Promise.all(ops);
}

async function loadActiveRecord(env, id) {
  if (!env.SHARE_KV) return null;
  const raw = await env.SHARE_KV.get(`share:${id}`);
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw);
    if (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt)) {
      await deleteRecordResources(env, id, rec);
      return null;
    }
    return rec;
  } catch {
    return null;
  }
}

function sanitizeRichHtml(rawHtml) {
  if (typeof rawHtml !== 'string') return '';
  let html = rawHtml.slice(0, 40000);
  // 위험 태그와 내용 제거
  html = html.replace(/<(script|style|iframe|object|embed|link|meta|form|input|button|svg)[^>]*>[\s\S]*?<\/\1>/gi, '');
  html = html.replace(/<(script|style|iframe|object|embed|link|meta|form|input|button|svg)[^>]*\/?>/gi, '');
  // 이벤트 핸들러(on*) 및 javascript: 제거
  html = html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/javascript\s*:/gi, '');
  // 허용 태그 외 나머지 태그 껍질 제거
  const allowedTags = new Set(['div', 'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'span', 'font', 'ul', 'ol', 'li', 'h1', 'h2', 'h3']);
  html = html.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (match, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    if (!allowedTags.has(tag)) return '';
    if (match.startsWith('</')) return `</${tag}>`;
    if (tag === 'br') return '<br>';

    const safeAttrs = [];
    const styleMatch = attrs.match(/\bstyle\s*=\s*"([^"]*)"/i) || attrs.match(/\bstyle\s*=\s*'([^']*)'/i);
    if (styleMatch) {
      const allowedProps = new Set(['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'font-size', 'font-family', 'text-align']);
      const cleanRules = styleMatch[1]
        .split(';')
        .map(r => r.trim())
        .filter(Boolean)
        .filter(r => {
          const idx = r.indexOf(':');
          if (idx === -1) return false;
          const prop = r.slice(0, idx).trim().toLowerCase();
          const val = r.slice(idx + 1).trim();
          return allowedProps.has(prop) && !/url\(|expression\(|import/i.test(val);
        });
      if (cleanRules.length) safeAttrs.push(`style="${escapeHtml(cleanRules.join('; '))}"`);
    }
    if (tag === 'font') {
      const colorM = attrs.match(/\bcolor\s*=\s*["']?([#a-z0-9(),\s]+)["']?/i);
      const sizeM = attrs.match(/\bsize\s*=\s*["']?([1-7])["']?/i);
      const faceM = attrs.match(/\bface\s*=\s*["']([^"']+)["']/i);
      if (colorM) safeAttrs.push(`color="${escapeHtml(colorM[1].trim())}"`);
      if (sizeM) safeAttrs.push(`size="${sizeM[1]}"`);
      if (faceM) safeAttrs.push(`face="${escapeHtml(faceM[1].trim())}"`);
    }
    return safeAttrs.length ? `<${tag} ${safeAttrs.join(' ')}>` : `<${tag}>`;
  });
  return html.trim();
}

async function handleShareText(request, env, origin) {
  if (!env.SHARE_KV) return jsonResponse({ error: 'KV 저장소가 연결되어 있지 않습니다.' }, 503);

  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: '잘못된 JSON 요청입니다.' }, 400); }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const richHtml = typeof body.html === 'string' ? sanitizeRichHtml(body.html) : '';
  if (!text && !richHtml) return jsonResponse({ error: '공유할 텍스트가 비어 있습니다.' }, 400);
  if (text.length > MAX_TEXT_CHARS) {
    return jsonResponse({ error: `텍스트는 최대 ${MAX_TEXT_CHARS.toLocaleString()}자까지 지원합니다.` }, 400);
  }

  const ttlSeconds = clampTtl(body.ttlSeconds);
  const oneTime = Boolean(body.oneTime);
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 60) : '공유 메시지';
  const id = generateToken(12);
  const revokeToken = generateToken(18);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  const record = {
    id,
    type: 'text',
    title,
    text,
    html: richHtml || null,
    oneTime,
    hasPin: Boolean(pin),
    pinHash: pin ? await sha256(`${id}:${pin}`) : null,
    revokeHash: await sha256(`revoke:${id}:${revokeToken}`),
    createdAt: new Date().toISOString(),
    expiresAt
  };

  await env.SHARE_KV.put(`share:${id}`, JSON.stringify(record), { expirationTtl: ttlSeconds });

  return jsonResponse({
    id,
    url: `${origin}/v/${id}`,
    revokeToken,
    expiresAt,
    oneTime,
    hasPin: record.hasPin
  });
}

async function handleShareFile(request, env, origin) {
  if (!env.SHARE_KV) return jsonResponse({ error: 'KV 저장소가 연결되어 있지 않습니다.' }, 503);
  const useR2 = Boolean(env.SHARE_R2);
  const maxBytes = useR2 ? MAX_FILE_BYTES_R2 : MAX_FILE_BYTES_KV;

  let form;
  try { form = await request.formData(); } catch { return jsonResponse({ error: 'multipart/form-data 형식이 필요합니다.' }, 400); }

  const file = form.get('file');
  if (!file || typeof file === 'string') return jsonResponse({ error: '업로드할 파일이 없습니다.' }, 400);
  if (file.size === 0) return jsonResponse({ error: '빈 파일은 업로드할 수 없습니다.' }, 400);
  if (file.size > maxBytes) {
    return jsonResponse({ error: `파일 크기는 최대 ${Math.round(maxBytes / (1024 * 1024))}MB까지 지원합니다.` }, 413);
  }

  const ttlSeconds = clampTtl(form.get('ttlSeconds'));
  const oneTime = form.get('oneTime') === 'true';
  const pin = String(form.get('pin') || '').trim();
  const caption = String(form.get('caption') || '').trim().slice(0, 2000);
  const id = generateToken(12);
  const revokeToken = generateToken(18);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const filename = (file.name || 'shared-file').slice(0, 140);
  const contentType = file.type || 'application/octet-stream';
  const storageKey = `files/${id}`;

  if (useR2) {
    await env.SHARE_R2.put(storageKey, file.stream(), {
      httpMetadata: { contentType },
      customMetadata: { filename, expiresAt }
    });
  } else {
    const buf = await file.arrayBuffer();
    await env.SHARE_KV.put(`blob:${id}`, buf, { expirationTtl: ttlSeconds });
  }

  const record = {
    id,
    type: 'file',
    storage: useR2 ? 'r2' : 'kv',
    r2Key: useR2 ? storageKey : null,
    kvBlobKey: useR2 ? null : `blob:${id}`,
    filename,
    contentType,
    size: file.size,
    caption,
    oneTime,
    hasPin: Boolean(pin),
    pinHash: pin ? await sha256(`${id}:${pin}`) : null,
    revokeHash: await sha256(`revoke:${id}:${revokeToken}`),
    createdAt: new Date().toISOString(),
    expiresAt
  };

  await env.SHARE_KV.put(`share:${id}`, JSON.stringify(record), { expirationTtl: ttlSeconds });

  return jsonResponse({
    id,
    url: `${origin}/v/${id}`,
    revokeToken,
    filename,
    size: file.size,
    contentType,
    expiresAt,
    oneTime,
    hasPin: record.hasPin
  });
}

async function handleShareBundle(request, env, origin) {
  if (!env.SHARE_KV) return jsonResponse({ error: 'KV 저장소가 연결되어 있지 않습니다.' }, 503);
  const useR2 = Boolean(env.SHARE_R2);
  const maxSingle = useR2 ? MAX_FILE_BYTES_R2 : MAX_FILE_BYTES_KV;

  let form;
  try { form = await request.formData(); } catch { return jsonResponse({ error: 'multipart/form-data 형식이 필요합니다.' }, 400); }

  const rawFiles = form.getAll('files').filter(f => f && typeof f !== 'string');
  if (!rawFiles.length) return jsonResponse({ error: '업로드할 파일이 없습니다.' }, 400);
  if (rawFiles.length > MAX_BUNDLE_FILES) {
    return jsonResponse({ error: `묶음 전송은 최대 ${MAX_BUNDLE_FILES}개 파일까지 지원합니다.` }, 400);
  }

  let totalSize = 0;
  for (const f of rawFiles) {
    if (f.size === 0) return jsonResponse({ error: `빈 파일("${f.name}")은 업로드할 수 없습니다.` }, 400);
    if (f.size > maxSingle) {
      return jsonResponse({ error: `"${f.name}"이 개별 최대 용량(${Math.round(maxSingle / (1024 * 1024))}MB)을 초과합니다.` }, 413);
    }
    totalSize += f.size;
  }
  if (totalSize > MAX_BUNDLE_TOTAL_BYTES) {
    return jsonResponse({ error: `묶음 전체 용량은 최대 ${Math.round(MAX_BUNDLE_TOTAL_BYTES / (1024 * 1024))}MB까지 지원합니다.` }, 413);
  }

  const ttlSeconds = clampTtl(form.get('ttlSeconds'));
  const oneTime = form.get('oneTime') === 'true';
  const pin = String(form.get('pin') || '').trim();
  const caption = String(form.get('caption') || '').trim().slice(0, 2000);
  const id = generateToken(12);
  const revokeToken = generateToken(18);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  const fileEntries = [];
  for (let i = 0; i < rawFiles.length; i++) {
    const f = rawFiles[i];
    const filename = (f.name || `file-${i + 1}`).slice(0, 140);
    const contentType = f.type || 'application/octet-stream';
    const r2Key = useR2 ? `files/${id}/${i}` : null;
    const kvBlobKey = useR2 ? null : `blob:${id}:${i}`;

    if (useR2) {
      await env.SHARE_R2.put(r2Key, f.stream(), {
        httpMetadata: { contentType },
        customMetadata: { filename, expiresAt }
      });
    } else {
      const buf = await f.arrayBuffer();
      await env.SHARE_KV.put(kvBlobKey, buf, { expirationTtl: ttlSeconds });
    }

    fileEntries.push({ index: i, filename, contentType, size: f.size, r2Key, kvBlobKey });
  }

  const record = {
    id,
    type: 'bundle',
    storage: useR2 ? 'r2' : 'kv',
    files: fileEntries,
    totalSize,
    caption,
    oneTime,
    hasPin: Boolean(pin),
    pinHash: pin ? await sha256(`${id}:${pin}`) : null,
    revokeHash: await sha256(`revoke:${id}:${revokeToken}`),
    createdAt: new Date().toISOString(),
    expiresAt
  };

  await env.SHARE_KV.put(`share:${id}`, JSON.stringify(record), { expirationTtl: ttlSeconds });

  return jsonResponse({
    id,
    url: `${origin}/v/${id}`,
    revokeToken,
    fileCount: fileEntries.length,
    totalSize,
    filenames: fileEntries.map(f => f.filename),
    expiresAt,
    oneTime,
    hasPin: record.hasPin
  });
}

async function handleRevokeApi(request, env, id) {
  const rec = await loadActiveRecord(env, id);
  if (!rec) {
    return jsonResponse({ ok: true, alreadyDeleted: true });
  }

  let body = {};
  try { body = await request.json(); } catch { /* ignore */ }
  const token = String(body.revokeToken || '').trim();
  if (!token || !rec.revokeHash) {
    return jsonResponse({ error: '회수 권한 토큰이 필요합니다.' }, 403);
  }

  const hashed = await sha256(`revoke:${id}:${token}`);
  if (hashed !== rec.revokeHash) {
    return jsonResponse({ error: '회수 토큰이 일치하지 않습니다.' }, 403);
  }

  await deleteRecordResources(env, id, rec);
  return jsonResponse({ ok: true, revoked: true });
}

async function handleViewApi(request, env, ctx, id) {
  const rec = await loadActiveRecord(env, id);
  if (!rec) return jsonResponse({ error: '만료되었거나 발신자가 회수한 공유 항목입니다.' }, 404);

  let body = {};
  try { body = await request.json(); } catch { /* empty allowed */ }

  if (rec.hasPin) {
    const pin = String(body.pin || '').trim();
    if (!pin || (await sha256(`${id}:${pin}`)) !== rec.pinHash) {
      return jsonResponse({ error: '비밀번호(PIN)가 일치하지 않습니다.' }, 403);
    }
  }

  if (rec.type === 'text') {
    if (rec.oneTime) ctx.waitUntil(deleteRecordResources(env, id, rec));
    return jsonResponse({
      type: 'text',
      title: rec.title,
      text: rec.text,
      html: rec.html || null,
      oneTime: rec.oneTime,
      expiresAt: rec.expiresAt
    });
  }

  if (rec.type === 'bundle') {
    return jsonResponse({
      type: 'bundle',
      files: rec.files.map(f => ({
        index: f.index,
        filename: f.filename,
        size: f.size,
        contentType: f.contentType
      })),
      totalSize: rec.totalSize,
      caption: rec.caption,
      oneTime: rec.oneTime,
      expiresAt: rec.expiresAt
    });
  }

  return jsonResponse({
    type: 'file',
    filename: rec.filename,
    size: rec.size,
    contentType: rec.contentType,
    caption: rec.caption,
    oneTime: rec.oneTime,
    expiresAt: rec.expiresAt
  });
}

async function handleDownloadApi(request, env, ctx, id) {
  const rec = await loadActiveRecord(env, id);
  if (!rec || (rec.type !== 'file' && rec.type !== 'bundle')) {
    return jsonResponse({ error: '만료되었거나 존재하지 않는 파일입니다.' }, 404);
  }

  let pin = '';
  let fileIndex = 0;
  if (request.method === 'POST') {
    try {
      const body = await request.json();
      pin = String(body.pin || '').trim();
      if (body.fileIndex !== undefined) fileIndex = Number(body.fileIndex);
    } catch { /* ignore */ }
  } else {
    const sp = new URL(request.url).searchParams;
    pin = sp.get('pin') || '';
    if (sp.has('fileIndex')) fileIndex = Number(sp.get('fileIndex'));
  }

  if (rec.hasPin) {
    if (!pin || (await sha256(`${id}:${pin}`)) !== rec.pinHash) {
      return jsonResponse({ error: '비밀번호(PIN)가 일치하지 않습니다.' }, 403);
    }
  }

  let target = rec;
  if (rec.type === 'bundle') {
    target = rec.files.find(f => f.index === fileIndex);
    if (!target) return jsonResponse({ error: '요청한 파일을 찾을 수 없습니다.' }, 404);
  }

  let bodyStream = null;
  if (rec.storage === 'kv' || target.kvBlobKey) {
    const arr = await env.SHARE_KV.get(target.kvBlobKey || `blob:${id}`, { type: 'arrayBuffer' });
    if (!arr) return jsonResponse({ error: '파일 본문이 이미 만료·삭제되었습니다.' }, 404);
    bodyStream = arr;
  } else {
    const obj = env.SHARE_R2 ? await env.SHARE_R2.get(target.r2Key) : null;
    if (!obj) return jsonResponse({ error: '파일 본문이 이미 만료·삭제되었습니다.' }, 404);
    bodyStream = obj.body;
  }

  const headers = new Headers();
  headers.set('Content-Type', target.contentType || 'application/octet-stream');
  headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(target.filename)}`);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');

  if (rec.oneTime && rec.type === 'file') {
    ctx.waitUntil(deleteRecordResources(env, id, rec));
  }

  return new Response(bodyStream, { status: 200, headers });
}

function renderViewerHtml(rec, id) {
  if (!rec) {
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>만료된 공유 - 마이톡톡</title>
<style>
  body{margin:0;font-family:"Pretendard","Malgun Gothic",sans-serif;background:#F1F3F5;color:#191919;min-height:100dvh;display:grid;place-items:center;padding:20px}
  .card{background:#fff;max-width:440px;width:100%;border-radius:16px;padding:28px 24px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.08)}
  h1{font-size:18px;margin:0 0 10px}p{font-size:14px;color:#666;line-height:1.55;margin:0}
</style></head>
<body><div class="card"><h1>⏱️ 만료되었거나 회수된 링크입니다</h1><p>공유 유효시간이 지났거나, 1회 열람 또는 발신자 회수로 삭제된 항목입니다.</p></div></body></html>`;
  }

  const isBundle = rec.type === 'bundle';
  const isFile = rec.type === 'file';
  const title = isBundle
    ? `묶음 파일 ${rec.files.length}개`
    : isFile ? rec.filename : (rec.title || '공유 메시지');
  const subtitle = isBundle
    ? `총 ${formatBytes(rec.totalSize)} · 파일 ${rec.files.length}개`
    : isFile
      ? `${formatBytes(rec.size)} · ${rec.oneTime ? '1회 다운로드 후 자동 삭제' : '임시 파일 공유'}`
      : (rec.oneTime ? '1회 열람 후 자동 삭제' : '원문 뷰어');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${escapeHtml(title)} - 마이톡톡 공유</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: "Pretendard", "Malgun Gothic", sans-serif;
      background: #BACEE0; color: #191919; min-height: 100dvh;
      display: flex; justify-content: center; align-items: flex-start; padding: 24px 14px;
    }
    .card { width: min(560px, 100%); background: #fff; border-radius: 18px; box-shadow: 0 10px 28px rgba(0,0,0,0.12); overflow: hidden; }
    .top { background: #FEE500; color: #3A1D1D; padding: 18px 20px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .top h1 { margin: 0; font-size: 16px; word-break: break-all; }
    .badge { font-size: 11px; font-weight: 700; background: rgba(58,29,29,0.12); padding: 4px 8px; border-radius: 999px; flex-shrink: 0; }
    .body { padding: 20px; display: flex; flex-direction: column; gap: 14px; }
    .meta { font-size: 12px; color: #666; display: flex; flex-wrap: wrap; gap: 8px; }
    .pin-box { display: flex; gap: 8px; }
    input { flex: 1; padding: 11px 12px; border: 1px solid #D8DCE2; border-radius: 10px; font-size: 14px; }
    .btn { background: #FEE500; color: #3A1D1D; border: none; border-radius: 10px; padding: 12px 16px; font-size: 14px; font-weight: 700; cursor: pointer; width: 100%; }
    .btn-inline { width: auto; flex-shrink: 0; }
    .btn-sm { padding: 7px 12px; font-size: 12px; width: auto; }
    .content-box { background: #F8F9FA; border: 1px solid #E9ECEF; border-radius: 12px; padding: 16px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
    .bundle-list { display: flex; flex-direction: column; gap: 8px; }
    .bundle-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #F8F9FA; border: 1px solid #E9ECEF; border-radius: 10px; padding: 10px 12px; }
    .bundle-info { min-width: 0; }
    .bundle-name { font-size: 13px; font-weight: 700; word-break: break-all; }
    .bundle-size { font-size: 11px; color: #666; }
    .preview-img { max-width: 100%; border-radius: 10px; border: 1px solid #E9ECEF; }
    .err { color: #E03131; font-size: 13px; }
    .notice { font-size: 12px; color: #E67700; background: #FFF9DB; padding: 10px 12px; border-radius: 10px; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <main class="card">
    <header class="top">
      <h1>${isBundle ? '📦 ' : isFile ? '📎 ' : '📄 '}${escapeHtml(title)}</h1>
      <span class="badge">${rec.oneTime ? '1회용' : '임시공유'}</span>
    </header>
    <div class="body">
      <div class="meta">
        <span>${escapeHtml(subtitle)}</span>
        <span>· 만료: ${escapeHtml(new Date(rec.expiresAt).toLocaleString('ko-KR'))}</span>
      </div>
      ${rec.oneTime ? '<div class="notice">⚠️ 1회 열람·다운로드 전용 링크입니다. 확인 후 서버에서 삭제됩니다.</div>' : ''}
      <div id="gateBox">
        ${rec.hasPin
          ? '<div class="pin-box"><input id="pinInput" type="password" placeholder="비밀번호(PIN) 입력" autocomplete="off" /><button id="unlockBtn" class="btn btn-inline" type="button">확인</button></div>'
          : '<button id="unlockBtn" class="btn" type="button">' + (isBundle ? '📦 묶음 파일 목록 열기' : isFile ? '📎 파일 정보 확인 및 다운로드 준비' : '📄 원문 내용 열기') + '</button>'}
      </div>
      <div id="errBox" class="err" hidden></div>
      <div id="resultBox" hidden>
        <div id="textWrap" hidden>
          <div id="textContent" class="content-box"></div>
          <button id="copyTextBtn" class="btn" style="margin-top:12px" type="button">📋 원문 전체 복사</button>
        </div>
        <div id="fileWrap" hidden>
          <div id="captionContent" class="content-box" hidden style="margin-bottom:12px"></div>
          <img id="imgPreview" class="preview-img" hidden alt="이미지 미리보기" style="margin-bottom:12px" />
          <button id="downloadBtn" class="btn" type="button">⬇️ 파일 다운로드 (${escapeHtml(formatBytes(rec.size || 0))})</button>
        </div>
        <div id="bundleWrap" hidden>
          <div id="bundleCaption" class="content-box" hidden style="margin-bottom:12px"></div>
          <div id="bundleList" class="bundle-list"></div>
        </div>
      </div>
    </div>
  </main>
  <script>
    const SHARE_ID = ${JSON.stringify(id)};
    const HAS_PIN = ${JSON.stringify(Boolean(rec.hasPin))};
    const ONE_TIME = ${JSON.stringify(Boolean(rec.oneTime))};
    let verifiedPin = '';

    const errBox = document.getElementById('errBox');
    const gateBox = document.getElementById('gateBox');
    const resultBox = document.getElementById('resultBox');
    const unlockBtn = document.getElementById('unlockBtn');

    function fmtBytes(b) {
      if (b < 1024) return b + ' B';
      if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
      return (b / (1024 * 1024)).toFixed(2) + ' MB';
    }

    async function downloadItem(filename, contentType, fileIndex, btnEl) {
      btnEl.disabled = true;
      const orig = btnEl.textContent;
      btnEl.textContent = '받는 중...';
      try {
        const res = await fetch('/api/download/' + encodeURIComponent(SHARE_ID), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: verifiedPin, fileIndex })
        });
        if (!res.ok) {
          const e = await res.json().catch(() => ({}));
          throw new Error(e.error || '다운로드 실패');
        }
        const blob = await res.blob();
        if (fileIndex === undefined && contentType && contentType.startsWith('image/')) {
          const img = document.getElementById('imgPreview');
          img.src = URL.createObjectURL(blob);
          img.hidden = false;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || 'download';
        document.body.appendChild(a);
        a.click();
        a.remove();
        btnEl.textContent = (ONE_TIME && fileIndex === undefined) ? '✅ 완료 (서버 삭제됨)' : '✅ 완료 (다시 받기)';
        if (!(ONE_TIME && fileIndex === undefined)) btnEl.disabled = false;
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        btnEl.disabled = false;
        btnEl.textContent = orig;
      }
    }

    async function unlock() {
      errBox.hidden = true;
      const pinEl = document.getElementById('pinInput');
      const pin = pinEl ? pinEl.value.trim() : '';
      if (HAS_PIN && !pin) { errBox.textContent = '비밀번호를 입력해 주세요.'; errBox.hidden = false; return; }
      unlockBtn.disabled = true;
      try {
        const res = await fetch('/api/view/' + encodeURIComponent(SHARE_ID), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '열람에 실패했습니다.');
        verifiedPin = pin;
        gateBox.hidden = true;
        resultBox.hidden = false;

        if (data.type === 'text') {
          document.getElementById('textWrap').hidden = false;
          const tc = document.getElementById('textContent');
          if (data.html) {
            tc.style.whiteSpace = 'normal';
            tc.innerHTML = data.html;
          } else {
            tc.textContent = data.text;
          }
          document.getElementById('copyTextBtn').onclick = async () => {
            await navigator.clipboard.writeText(data.text || tc.innerText);
            document.getElementById('copyTextBtn').textContent = '✅ 복사 완료!';
          };
        } else if (data.type === 'bundle') {
          document.getElementById('bundleWrap').hidden = false;
          if (data.caption) {
            const cap = document.getElementById('bundleCaption');
            cap.textContent = data.caption;
            cap.hidden = false;
          }
          const listEl = document.getElementById('bundleList');
          listEl.innerHTML = '';
          for (const f of data.files) {
            const row = document.createElement('div');
            row.className = 'bundle-row';
            const info = document.createElement('div');
            info.className = 'bundle-info';
            info.innerHTML = '<div class="bundle-name"></div><div class="bundle-size"></div>';
            info.querySelector('.bundle-name').textContent = f.filename;
            info.querySelector('.bundle-size').textContent = fmtBytes(f.size);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm';
            btn.textContent = '⬇️ 받기';
            btn.onclick = () => downloadItem(f.filename, f.contentType, f.index, btn);
            row.append(info, btn);
            listEl.appendChild(row);
          }
        } else {
          document.getElementById('fileWrap').hidden = false;
          if (data.caption) {
            const cap = document.getElementById('captionContent');
            cap.textContent = data.caption;
            cap.hidden = false;
          }
          document.getElementById('downloadBtn').onclick = () =>
            downloadItem(data.filename, data.contentType, undefined, document.getElementById('downloadBtn'));
        }
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        unlockBtn.disabled = false;
      }
    }

    unlockBtn.addEventListener('click', unlock);
    const pinInput = document.getElementById('pinInput');
    if (pinInput) pinInput.addEventListener('keydown', e => { if (e.key === 'Enter') unlock(); });
    if (!HAS_PIN && !ONE_TIME) unlock();
  </script>
</body>
</html>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health' && request.method === 'GET') {
      const kvOk = Boolean(env.SHARE_KV);
      const r2Ok = Boolean(env.SHARE_R2);
      return jsonResponse({
        ok: true,
        storage: { kv: kvOk, r2: r2Ok, fileReady: kvOk || r2Ok },
        maxFileSizeMb: r2Ok ? 25 : 15,
        maxBundleFiles: MAX_BUNDLE_FILES
      });
    }

    if (pathname === '/api/share/text' && request.method === 'POST') return handleShareText(request, env, url.origin);
    if (pathname === '/api/share/file' && request.method === 'POST') return handleShareFile(request, env, url.origin);
    if (pathname === '/api/share/bundle' && request.method === 'POST') return handleShareBundle(request, env, url.origin);

    const revokeMatch = pathname.match(/^\/api\/revoke\/([A-Za-z0-9_-]{6,32})$/);
    if (revokeMatch && request.method === 'POST') return handleRevokeApi(request, env, revokeMatch[1]);

    const viewPageMatch = pathname.match(/^\/v\/([A-Za-z0-9_-]{6,32})$/);
    if (viewPageMatch && request.method === 'GET') {
      const id = viewPageMatch[1];
      const rec = await loadActiveRecord(env, id);
      return new Response(renderViewerHtml(rec, id), {
        status: rec ? 200 : 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    const viewApiMatch = pathname.match(/^\/api\/view\/([A-Za-z0-9_-]{6,32})$/);
    if (viewApiMatch && request.method === 'POST') return handleViewApi(request, env, ctx, viewApiMatch[1]);

    const dlApiMatch = pathname.match(/^\/api\/download\/([A-Za-z0-9_-]{6,32})$/);
    if (dlApiMatch && (request.method === 'POST' || request.method === 'GET')) return handleDownloadApi(request, env, ctx, dlApiMatch[1]);

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not Found', { status: 404 });
  }
};
