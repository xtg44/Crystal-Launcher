/* ============================================================
   Crystal 反馈看板 — 边栏列表 / 详情 / 新建（需登录）/ 回复（需登录）
   ============================================================ */
'use strict';

const api = 'api.php';
const token = () => localStorage.getItem('lumia_token');
const fbTr = (key, vars) => (window.LumiaI18n ? window.LumiaI18n.t(key, vars) : key);
const fbLocalizeError = (message) => (window.LumiaI18n ? window.LumiaI18n.localizeServerMessage(message) : message);

const listEl = document.getElementById('fbList');
const detailEl = document.getElementById('fbDetail');
const filters = document.querySelectorAll('.fb-filter');
const fbNewBtn = document.getElementById('fbNewBtn');
const fbModal = document.getElementById('fbModal');
const fbNewForm = document.getElementById('fbNewForm');
const fbModalMsg = fbNewForm.querySelector('.auth-msg');
const sevLabel = document.getElementById('fbSevLabel');

let allItems = [];
let filter = 'all';
let currentId = null;
let fbType = 'bug';
let fbSev = 1;

const esc = (s, n) => {
  const str = String(s || '');
  return str.length > n ? str.slice(0, n) + '…' : str;
};
const fmtDate = (iso) => String(iso || '').replace('T', ' ').slice(0, 16);
const typeLabel = (type) => fbTr(type === 'proposal' ? 'feedback.proposal' : 'feedback.bug');
const sevName = (n) => {
  const v = Number(n);
  return fbTr(v === 3 ? 'feedback.severityHigh' : v === 2 ? 'feedback.severityMedium' : 'feedback.severityLow');
};
const statusLabel = (status) => fbTr(
  status === 'resolved' ? 'feedback.statusResolved'
    : status === 'wontfix' ? 'feedback.statusWontfix'
      : 'feedback.statusUnresolved'
);
const isAdmin = (() => {
  try { return !!((JSON.parse(localStorage.getItem('lumia_user') || 'null') || {}).is_admin); }
  catch (e) { return false; }
})();

function setMsg(el, text, color) {
  el.style.color = color;
  el.textContent = text;
}

function openLogin() {
  document.getElementById('navLogin').click();
}

function closeModal() {
  document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
  document.body.style.overflow = '';
}

/* ---------------- 列表 ---------------- */
async function loadList() {
  try {
    const res = await fetch(api + '?action=feedback_list');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || '加载失败');
    allItems = json.list || [];
  } catch (err) {
    allItems = [];
  }
  renderList();
}

function renderList() {
  const items = allItems.filter((it) => filter === 'all' || it.type === filter);
  if (!items.length) {
    listEl.innerHTML = '<li class="fb-li fb-li-empty">' + fbTr('feedback.emptyList') + '</li>';
    return;
  }
  listEl.innerHTML = items.map((it) => {
    const sevDots = it.type === 'bug'
      ? `<span class="fb-dots" title="${fbTr('feedback.severityTitle', { level: sevName(it.severity) })}">${'●'.repeat(it.severity)}${'○'.repeat(3 - it.severity)}</span>`
      : '';
    return `<li class="fb-li${it.id === currentId ? ' active' : ''}" data-id="${it.id}">
      <span class="fb-li-row1"><span class="fb-li-type ${it.type}">${typeLabel(it.type)}</span><span class="fb-li-id">#${it.id}</span>${sevDots}<span class="fb-status st-${it.status || 'unresolved'}">${statusLabel(it.status)}</span></span>
      <span class="fb-li-text">${esc(it.content.replace(/\s+/g, ' '), 44)}</span>
      <span class="fb-li-meta">${it.replies ? fbTr('feedback.repliesCount', { n: it.replies }) + ' ' : ''}${fmtDate(it.created_at)}</span>
    </li>`;
  }).join('');
}

/* ---------------- 详情 ---------------- */
async function loadDetail(id) {
  currentId = id;
  document.querySelectorAll('.fb-li').forEach((li) => li.classList.toggle('active', +li.dataset.id === id));
  try {
    const res = await fetch(api + '?action=feedback_detail&id=' + id);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || '加载失败');
    renderDetail(json.feedback);
  } catch (err) {
    detailEl.innerHTML = '<p class="fb-empty">' + esc(fbLocalizeError(err.message) || fbTr('feedback.loadFailed'), 80) + '</p>';
  }
}

function renderDetail(f) {
  const sev = f.type === 'bug'
    ? `<span class="fb-sev-tag">${fbTr('feedback.severityLine', { level: sevName(f.severity), n: f.severity })}</span>`
    : '';
  const statusBadge = `<span class="fb-status st-${f.status || 'unresolved'}">${statusLabel(f.status)}</span>`;
  const adminBox = isAdmin ? `
    <div class="fb-admin-box">
      <label>${fbTr('feedback.adminLabel')}</label>
      <select id="fbStatusSel">
        <option value="unresolved"${f.status !== 'resolved' && f.status !== 'wontfix' ? ' selected' : ''}>${fbTr('feedback.statusUnresolved')}</option>
        <option value="resolved"${f.status === 'resolved' ? ' selected' : ''}>${fbTr('feedback.statusResolved')}</option>
        <option value="wontfix"${f.status === 'wontfix' ? ' selected' : ''}>${fbTr('feedback.statusWontfix')}</option>
      </select>
      <button type="button" id="fbStatusSave" class="btn btn-primary btn-sm">${fbTr('feedback.updateStatus')}</button>
      <button type="button" id="fbDelBtn" class="btn btn-sm fb-del-btn">${fbTr('feedback.delete')}</button>
      <span class="fb-msg" id="fbAdminMsg" role="alert"></span>
    </div>` : '';
  const replies = (f.replies || []).map((r) => `
    <div class="fb-reply">
      <div class="fb-reply-head"><b>${esc(r.author || fbTr('feedback.anonymous'), 20)}</b><span>${fmtDate(r.created_at)}</span></div>
      <p class="fb-reply-body">${esc(r.content, 600)}</p>
    </div>`).join('');

  detailEl.innerHTML = `
    <div class="fb-detail-head">
      <h2 class="fb-detail-id">#${f.id} <span class="fb-li-type ${f.type}">${typeLabel(f.type)}</span>${statusBadge}</h2>
      ${sev}
      <p class="fb-detail-meta">${esc(f.author || fbTr('feedback.anonymous'), 20)} · ${fmtDate(f.created_at)}${f.contact ? ' · ' + fbTr('feedback.contact') + ' ' + esc(f.contact, 40) : ''}</p>
    </div>
    ${adminBox}
    <div class="fb-detail-body">${esc(f.content, 3000)}</div>
    <div class="fb-replies">
      <h3 class="fb-replies-title">${fbTr('feedback.repliesTitle', { n: (f.replies || []).length })}</h3>
      ${replies || '<p class="fb-replies-empty">' + fbTr('feedback.noReplies') + '</p>'}
    </div>
    <form class="fb-reply-form" id="fbReplyForm">
      <textarea name="content" placeholder="${token() ? fbTr('feedback.replyPlaceholder') : fbTr('feedback.loginToReply')}" maxlength="600" rows="3"${token() ? '' : ' disabled'}></textarea>
      <button type="submit" class="btn btn-primary btn-sm"${token() ? '' : ' disabled'}>${fbTr('feedback.replyBtn')}</button>
      <p class="fb-msg" role="alert"></p>
    </form>`;

  const form = document.getElementById('fbReplyForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tk = token();
      if (!tk) { openLogin(); return; }
      const msg = form.querySelector('.fb-msg');
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const res = await fetch(api + '?action=feedback_reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tk },
          body: JSON.stringify({ feedback_id: currentId, content: form.content.value.trim() }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(fbLocalizeError(json.message || fbTr('feedback.replyFailed')));
        form.reset();
        setMsg(msg, fbTr('feedback.replySuccess'), '#28c840');
        await loadDetail(currentId);
        await loadList();
      } catch (err) {
        setMsg(msg, fbLocalizeError(err.message) || fbTr('feedback.replyFailed'), '#ff5f57');
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* 管理员：更新处理进度 / 删除 */
  if (isAdmin) {
    const saveBtn = document.getElementById('fbStatusSave');
    const delBtn = document.getElementById('fbDelBtn');
    const sel = document.getElementById('fbStatusSel');
    const amsg = (el, text, c) => { if (el) { el.style.color = c; el.textContent = text; } };
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const msg = document.getElementById('fbAdminMsg');
      saveBtn.disabled = true;
      amsg(msg, '', '');
      try {
        const res = await fetch(api + '?action=feedback_status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token() },
          body: JSON.stringify({ id: currentId, status: sel.value }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(fbLocalizeError(json.message || fbTr('feedback.updateFailed')));
        amsg(msg, fbTr('feedback.statusUpdated', { status: statusLabel(sel.value) }), '#28c840');
        await loadList();
      } catch (err) {
        amsg(msg, fbLocalizeError(err.message) || fbTr('feedback.updateFailed'), '#ff5f57');
      } finally {
        saveBtn.disabled = false;
      }
    });
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm(fbTr('feedback.deleteConfirm', { id: currentId }))) return;
      const msg = document.getElementById('fbAdminMsg');
      delBtn.disabled = true;
      try {
        const res = await fetch(api + '?action=feedback_delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token() },
          body: JSON.stringify({ id: currentId }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(fbLocalizeError(json.message || fbTr('feedback.deleteFailed')));
        detailEl.innerHTML = '<p class="fb-empty">' + fbTr('feedback.deleted') + '</p>';
        await loadList();
      } catch (err) {
        amsg(msg, fbLocalizeError(err.message) || fbTr('feedback.deleteFailed'), '#ff5f57');
        delBtn.disabled = false;
      }
    });
  }
}

/* ---------------- 新建 ---------------- */
function syncSevVisibility() {
  sevLabel.hidden = fbType !== 'bug';
}

fbNewBtn.addEventListener('click', () => {
  if (!token()) { openLogin(); return; }
  fbModal.hidden = false;
  document.body.style.overflow = 'hidden';
  syncSevVisibility();
});

document.querySelectorAll('#fbTypeRow .fb-type').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#fbTypeRow .fb-type').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    fbType = b.dataset.type;
    syncSevVisibility();
  });
});

document.querySelectorAll('#fbSevRow .fb-sev-btn').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#fbSevRow .fb-sev-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    fbSev = +b.dataset.sev;
  });
});

fbNewForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const tk = token();
  if (!tk) { openLogin(); return; }
  const msg = fbModalMsg;
  const btn = fbNewForm.querySelector('button[type="submit"]');
  btn.disabled = true;
  msg.textContent = '';
  try {
    const res = await fetch(api + '?action=feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tk },
      body: JSON.stringify({
        type: fbType,
        severity: fbType === 'bug' ? fbSev : 1,
        content: fbNewForm.content.value.trim(),
        contact: fbNewForm.contact.value.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(fbLocalizeError(json.message || fbTr('feedback.submitFailed')));
    setMsg(msg, fbTr('feedback.received', { id: json.id || '—' }), '#28c840');
    fbNewForm.reset();
    const newId = json.id;
    setTimeout(() => {
      closeModal();
      loadList();
      if (newId) loadDetail(newId);
    }, 900);
  } catch (err) {
    setMsg(msg, fbLocalizeError(err.message) || fbTr('feedback.submitFailed'), '#ff5f57');
  } finally {
    btn.disabled = false;
  }
});

/* ---------------- 交互 ---------------- */
filters.forEach((f) => f.addEventListener('click', () => {
  filters.forEach((x) => x.classList.remove('active'));
  f.classList.add('active');
  filter = f.dataset.f;
  renderList();
}));

listEl.addEventListener('click', (e) => {
  const li = e.target.closest('.fb-li[data-id]');
  if (li) loadDetail(+li.dataset.id);
});

/* 语言切换后重绘动态内容 */
document.addEventListener('lumia:langchange', () => {
  renderList();
  if (currentId) {
    loadDetail(currentId);
  } else {
    detailEl.innerHTML = '<p class="fb-empty">' + fbTr('feedback.emptyDetail') + '</p>';
  }
});

/* ---------------- 启动 ---------------- */
loadList();
