/* ============================================================
   Crystal 用户主页
   ------------------------------------------------------------
   两种视图，同一个页面：
     profile.html          → 本人视图（需要登录，可切换公开/私密）
     profile.html?u=slug   → 访客视图（仅当本人把主页设为公开）
   后端只存「版本名 + 累计秒数」，不存存档 / 皮肤 / 邮箱。
   ============================================================ */
'use strict';

const API = 'api.php';
const LS_TOKEN = 'lumia_token';
const LS_USER = 'lumia_user';

const tr = (key, vars) => (window.LumiaI18n ? window.LumiaI18n.t(key, vars) : key);
const localize = (msg) => (window.LumiaI18n ? window.LumiaI18n.localizeServerMessage(msg) : msg);
const $ = (id) => document.getElementById(id);

const token = () => localStorage.getItem(LS_TOKEN) || '';
const currentUser = () => {
  try { return JSON.parse(localStorage.getItem(LS_USER)); } catch (e) { return null; }
};
const clearSession = () => {
  localStorage.removeItem(LS_TOKEN);
  localStorage.removeItem(LS_USER);
};

const slugParam = (new URLSearchParams(location.search).get('u') || '').trim();

/** 'login' | 'mine' | 'public' | 'error' */
let view = slugParam ? 'public' : 'mine';
let data = null;
let errorText = '';

/* ---------------- 请求 ---------------- */
async function request(action, body, withAuth) {
  const headers = { 'Content-Type': 'application/json' };
  if (withAuth && token()) headers.Authorization = 'Bearer ' + token();

  let res;
  try {
    res = await fetch(API + '?action=' + action, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {}),
    });
  } catch (e) {
    // fetch 直接抛错 = 完全连不上（断网 / 服务端不可达），和「接口返回错误」要分开说
    return { ok: false, message: tr('profile.loadFail') };
  }

  const json = await res.json().catch(() => null);
  if (!json) return { ok: false, message: tr('profile.loadFail') };

  if (res.status === 401) {
    clearSession();
    return { ok: false, unauthorized: true, message: localize(json.message || '') };
  }
  if (!res.ok) return { ok: false, message: localize(json.message || '') || tr('profile.loadFail') };
  return json;
}

/* ---------------- 展示 ---------------- */
function refreshNav() {
  const u = currentUser();
  $('navLogin').hidden = !!u;
  $('navLogout').hidden = !u;
  $('navUser').hidden = !u;
  if (u) $('navUser').textContent = u.username || tr('profile.mine');
}

/** 秒 → 「3 小时 12 分钟」；不足一分钟单独说，避免显示「0 分钟」 */
function fmtDuration(secs) {
  const s = Math.max(0, Math.round(Number(secs) || 0));
  if (s < 60) return tr('profile.underMin');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h <= 0) return tr('profile.minutes', { n: m });
  if (m <= 0) return tr('profile.hours', { n: h });
  return tr('profile.hours', { n: h }) + ' ' + tr('profile.minutes', { n: m });
}

function fmtDate(iso) {
  return String(iso || '').replace('T', ' ').slice(0, 16);
}

function renderShare() {
  const slug = data && data.slug;
  const isPublic = !!(data && data.profile_public);
  $('pfPublicToggle').checked = isPublic;
  $('pfLinkRow').hidden = !isPublic || !slug;
  $('pfShareNote').textContent = isPublic ? tr('profile.publicNote') : tr('profile.privateNote');
  if (isPublic && slug) {
    $('pfLinkInput').value = location.origin + '/profile.html?u=' + slug;
  }
}

function renderList() {
  const versions = (data && data.versions) || [];
  const list = $('pfList');
  list.innerHTML = '';

  $('pfEmpty').hidden = versions.length > 0;
  $('pfListTitle').hidden = versions.length === 0;
  if (versions.length) {
    $('pfListTitle').textContent = tr('profile.versionCount', { n: versions.length });
  }

  versions.forEach(function (v) {
    const li = document.createElement('li');
    li.className = 'pf-item';

    const name = document.createElement('span');
    name.className = 'pf-item-name';
    name.textContent = v.version_name;

    const time = document.createElement('span');
    time.className = 'pf-item-time';
    time.textContent = fmtDuration(v.seconds);

    li.appendChild(name);
    li.appendChild(time);
    list.appendChild(li);
  });
}

function render() {
  const isMine = view === 'mine';
  const showData = (view === 'mine' || view === 'public') && !!data;

  $('pfLoginCard').hidden = view !== 'login';
  $('pfData').hidden = !showData;
  $('pfErrorCard').hidden = view !== 'error';
  if (view === 'error') $('pfErrorText').textContent = errorText;

  if (!showData) return;

  $('pfKicker').textContent = isMine ? tr('profile.mine') : 'Crystal Launcher';
  $('pfName').textContent = data.username || tr('profile.title');
  $('pfTotal').textContent = fmtDuration(data.total);

  const latest = (data.versions || []).reduce(function (acc, v) {
    return v.updated_at && v.updated_at > acc ? v.updated_at : acc;
  }, '');
  $('pfSynced').textContent = latest ? fmtDate(latest) : '—';

  $('pfVisibility').hidden = !isMine;
  if (isMine) renderShare();

  renderList();
}

/* ---------------- 数据加载 ---------------- */
async function load() {
  if (view === 'public') {
    const res = await request('profile', { slug: slugParam });
    if (!res.ok) {
      view = 'error';
      errorText = res.message || tr('profile.notFound');
      render();
      return;
    }
    data = res;
    render();
    return;
  }

  // 本人视图
  if (!token()) {
    view = 'login';
    render();
    return;
  }

  const res = await request('playtime_mine', {}, true);
  if (!res.ok) {
    if (res.unauthorized) {
      view = 'login';
      render();
      return;
    }
    view = 'error';
    errorText = res.message || tr('profile.loadFail');
    render();
    return;
  }
  data = res;
  view = 'mine';
  render();
}

/* ---------------- 交互 ---------------- */
function loginMsg(text) {
  const el = $('pfLoginMsg');
  el.textContent = text || '';
}

async function onLogin(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const email = form.email.value.trim();
  const password = form.password.value;
  const btn = $('pfLoginBtn');

  loginMsg('');
  if (!email || !password) {
    loginMsg(tr('auth.emailPasswordRequired'));
    return;
  }

  btn.disabled = true;
  btn.textContent = tr('profile.loggingIn');
  try {
    const res = await request('login', { email: email, password: password });
    if (!res.token) {
      loginMsg(res.message || tr('profile.loadFail'));
      return;
    }
    localStorage.setItem(LS_TOKEN, res.token);
    localStorage.setItem(LS_USER, JSON.stringify(res.user || {}));
    refreshNav();
    form.reset();
    view = 'mine';
    await load();
  } finally {
    btn.disabled = false;
    btn.textContent = tr('profile.login');
  }
}

async function onTogglePublic() {
  const toggle = $('pfPublicToggle');
  const want = toggle.checked;
  const res = await request('profile_visibility', { public: want }, true);
  if (!res.ok) {
    toggle.checked = !want;
    $('pfShareNote').textContent = res.message || tr('profile.loadFail');
    return;
  }
  data.profile_public = res.profile_public;
  data.slug = res.slug;
  renderShare();
}

async function onCopy() {
  const input = $('pfLinkInput');
  const btn = $('pfCopyBtn');
  const text = input.value;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch (e) {
    // 非 https / 老浏览器没有 clipboard API，退回手动选中复制
    input.select();
    copied = document.execCommand('copy');
  }
  if (!copied) return;
  btn.textContent = tr('profile.copied');
  setTimeout(function () { btn.textContent = tr('profile.copy'); }, 1600);
}

function onLogout(e) {
  e.preventDefault();
  clearSession();
  refreshNav();
  view = 'mine';
  data = null;
  load();
}

/* ---------------- 启动 ---------------- */
function init() {
  refreshNav();
  load();

  $('pfLoginForm').addEventListener('submit', onLogin);
  $('pfPublicToggle').addEventListener('change', onTogglePublic);
  $('pfCopyBtn').addEventListener('click', onCopy);
  $('navLogout').addEventListener('click', onLogout);

  // 切语言后：静态文案由 i18n.js 重刷，动态渲染的部分（版本列表、时长格式）在这里重来一遍
  document.addEventListener('lumia:langchange', function () {
    if (view !== 'error') render();
    else $('pfErrorText').textContent = errorText;
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
