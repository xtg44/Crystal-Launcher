/* ============================================================
   Crystal Auth — 注册 / 登录
   ------------------------------------------------------------
   当前方案：PHP 后端（api.php，与 index.html 同目录）
    已对接：API_URLS 指向 api.php?action=register|login|send_code
    想切回演示模式：把 MOCK 改回 true
    想换 Node/其他后端：改 API_URLS 里的地址即可
    接口约定：见同目录 API.md / schema.sql（建表）
   ============================================================ */

'use strict';

// 后端地址：PHP 方案用 api.php（与 index.html 同目录）；
// Node 方案时可改回 '/api/auth' 等地址
const API_URLS = {
  register: 'api.php?action=register',
  login:    'api.php?action=login',
  send_code: 'api.php?action=send_code',
};
const MOCK = false; // 对接模式：走后端；演示模式改回 true

const LS_TOKEN = 'lumia_token';
const LS_USER = 'lumia_user';

/* i18n helpers */
const tr = (key, vars) => (window.LumiaI18n ? window.LumiaI18n.t(key, vars) : key);
const localizeError = (message) => (window.LumiaI18n ? window.LumiaI18n.localizeServerMessage(message) : message);

/* ---------------- mock backend（本地演示） ---------------- */
const mockDB = JSON.parse(localStorage.getItem('lumia_mock_db') || '{}');

function mockRequest(action, data) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      const email = String(data.email || '').toLowerCase();
      if (action === 'register') {
        if (mockDB[email]) return reject(tr('auth.emailExists'));
        localStorage.setItem('lumia_mock_db', JSON.stringify(mockDB));
        return resolve({
          token: 'mock-' + Math.random().toString(36).slice(2),
          user: { username: data.username, email },
        });
      }
      if (action === 'login') {
        const rec = mockDB[email];
        if (!rec || rec.password !== data.password) return reject(tr('auth.badCredentials'));
        return resolve({
          token: 'mock-' + Math.random().toString(36).slice(2),
          user: { username: rec.username, email },
        });
      }
      if (action === 'send_code') {
        // 演示模式：直接当发送成功（本地不校验验证码）
        return resolve({ ok: true, message: tr('auth.codeSent') });
      }
      reject(tr('auth.unknownAction'));
    }, 350);
  });
}

/* ---------------- 真实请求（MOCK = false 时启用） ---------------- */
async function realRequest(action, data) {
  const url = API_URLS[action];
  if (!url) throw new Error(tr('auth.unknownAction'));
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem(LS_TOKEN);
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });

  if (res.status === 401 && token && action !== 'login' && action !== 'register') {
    // token 失效：清理本地会话，回到未登录态
    clearSession();
    refreshNav();
    throw new Error(tr('auth.sessionExpired'));
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(localizeError(json.message || tr('auth.requestFailed')));
  return json; // { token, user } / { ok }
}

function request(action, data) {
  return MOCK ? mockRequest(action, data) : realRequest(action, data);
}

/* ---------------- session ---------------- */
function saveSession(token, user) {
  localStorage.setItem(LS_TOKEN, token);
  localStorage.setItem(LS_USER, JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem(LS_TOKEN);
  localStorage.removeItem(LS_USER);
}

function currentUser() {
  try {
    return JSON.parse(localStorage.getItem(LS_USER));
  } catch {
    return null;
  }
}

/* ---------------- DOM ---------------- */
const modal = document.getElementById('authModal');
const navLogin = document.getElementById('navLogin');
const navLogout = document.getElementById('navLogout');
const navUser = document.getElementById('navUser');

function refreshNav() {
  const u = currentUser();
  navLogin.hidden = !!u;
  navLogout.hidden = !u;
  navUser.hidden = !u;
  if (u) navUser.textContent = u.username;
}

/* 启动：恢复已登录会话（刷新后不掉登录状态） */
refreshNav();

function openModal() {
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
  document.body.style.overflow = '';
}

/* tab 切换 */
const tabs = document.querySelectorAll('.auth-tab');
const forms = {
  login: document.getElementById('loginForm'),
  register: document.getElementById('registerForm'),
};

function switchTab(name) {
  tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  forms.login.hidden = name !== 'login';
  forms.register.hidden = name !== 'register';
}

tabs.forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

/* 提交 */
function attach(form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.auth-msg');
    msg.textContent = '';
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;

    const data = Object.fromEntries(new FormData(form));
    try {
      const res = await request(form.id === 'loginForm' ? 'login' : 'register', data);
      saveSession(res.token, res.user);
      refreshNav();
      closeModal();
      form.reset();
    } catch (err) {
      msg.textContent = localizeError(err.message || err || tr('auth.operationFailed'));
      msg.style.color = '#ff5f57';
    } finally {
      submitBtn.disabled = false;
    }
  });
}

attach(forms.login);
attach(forms.register);

/* 获取验证码（注册表单） */
const sendCodeBtn = document.getElementById('sendCodeBtn');
const regMsg = forms.register.querySelector('.auth-msg');
let sendCodeTimer = null;
let sendCodeRemaining = 0;

sendCodeBtn.addEventListener('click', async () => {
  const emailInput = forms.register.querySelector('input[name="email"]');
  const email = emailInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    regMsg.textContent = tr('auth.invalidEmail');
    regMsg.style.color = '#ff5f57';
    emailInput.focus();
    return;
  }
  sendCodeBtn.disabled = true;
  sendCodeBtn.textContent = tr('auth.sending');
  regMsg.textContent = '';
  try {
    const res = await request('send_code', { email });
    regMsg.style.color = '#28c840';
    regMsg.textContent = localizeError((res && res.message) || '') || tr('auth.codeSent');
    sendCodeRemaining = 60;
    sendCodeTimer = setInterval(() => {
      sendCodeRemaining--;
      sendCodeBtn.textContent = tr('auth.resend', { n: sendCodeRemaining });
      if (sendCodeRemaining <= 0) {
        clearInterval(sendCodeTimer);
        sendCodeTimer = null;
        sendCodeBtn.disabled = false;
        sendCodeBtn.textContent = tr('auth.sendCode');
      }
    }, 1000);
  } catch (err) {
    regMsg.style.color = '#ff5f57';
    regMsg.textContent = localizeError((err && err.message) || '') || tr('auth.sendFailed');
    sendCodeBtn.disabled = false;
    sendCodeBtn.textContent = tr('auth.sendCode');
  }
});

/* 弹窗底部说明按模式显示 */
const authNote = document.getElementById('authNote');
function refreshAuthNote() {
  if (!authNote) return;
  authNote.textContent = MOCK ? tr('auth.demoNote') : tr('auth.note');
}
refreshAuthNote();

/* 语言切换后刷新动态文案 */
document.addEventListener('lumia:langchange', () => {
  refreshAuthNote();
  document.querySelectorAll('.auth-msg').forEach((el) => { el.textContent = ''; });
  if (sendCodeTimer && sendCodeRemaining > 0) {
    sendCodeBtn.textContent = tr('auth.resend', { n: sendCodeRemaining });
  } else if (!sendCodeBtn.disabled) {
    sendCodeBtn.textContent = tr('auth.sendCode');
  }
});

/* 关闭：× / 遮罩 / Esc */
document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeModal));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('.modal:not([hidden])')) closeModal();
});

/* 入口 */
navLogin.addEventListener('click', (e) => {
  e.preventDefault();
  switchTab('login');
  openModal();
});

navLogout.addEventListener('click', (e) => {
  e.preventDefault();
  clearSession();
  refreshNav();
});
