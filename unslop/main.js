/* ============================================================
   Crystal Launcher — Landing Page
   极简：只有两个轻交互
   ============================================================ */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  /* 1. Nav scroll state */
  const nav = document.getElementById('nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* 2. Download buttons — platform-aware + localized */
  const tr = (key, vars) => (window.LumiaI18n ? window.LumiaI18n.t(key, vars) : key);
  const dlMain = document.getElementById('dlAuto');
  if (dlMain) {
    const EXE = 'download/Crystal-Launcher-1.5.1-Windows.exe';
    const ARM = 'download/Crystal-Launcher-1.5.1-MacOS-arm64.dmg';
    const X64 = 'download/Crystal-Launcher-1.5.1-MacOS-x64.dmg';
    const APPIMAGE = 'download/Crystal-Launcher-1.5.1-Linux-x64.AppImage';
    const other = document.getElementById('dlOther');
    const hero = document.getElementById('dlHero');
    const x64 = document.getElementById('dlMacX64');
    const x64Row = document.getElementById('dlMacX64Row');
    let platform = 'windows';

    const setWin = () => {
      platform = 'windows';
      if (hero) hero.setAttribute('href', EXE);
      dlMain.setAttribute('href', EXE);
      dlMain.innerHTML = '<i class="ph ph-windows-logo"></i> ' + tr('download.windows');
      if (other) {
        other.setAttribute('href', ARM);
        other.textContent = tr('download.macosArm');
      }
      if (x64Row && x64) {
        x64Row.hidden = false;
        x64.setAttribute('href', X64);
        x64.textContent = tr('download.macosIntel');
      }
    };

    const setMac = (arm) => {
      platform = arm ? 'mac-arm' : 'mac-intel';
      if (hero) hero.setAttribute('href', arm ? ARM : X64);
      dlMain.setAttribute('href', arm ? ARM : X64);
      dlMain.innerHTML = '<i class="ph ph-apple-logo"></i> ' + tr(arm ? 'download.macosArm' : 'download.macosIntel');
      if (other) {
        other.setAttribute('href', arm ? X64 : ARM);
        other.textContent = tr(arm ? 'download.macosOtherIntel' : 'download.macosOtherArm');
      }
      if (x64Row) x64Row.hidden = true;
    };

    const setLinux = () => {
      platform = 'linux';
      if (hero) hero.setAttribute('href', APPIMAGE);
      dlMain.setAttribute('href', APPIMAGE);
      dlMain.innerHTML = '<i class="ph ph-linux-logo"></i> ' + tr('download.linux');
      if (x64Row) x64Row.hidden = true;
    };

    const refreshDownloadLabels = () => {
      if (platform === 'mac-arm') setMac(true);
      else if (platform === 'mac-intel') setMac(false);
      else if (platform === 'linux') setLinux();
      else setWin();
    };

    if (/Macintosh|Mac OS X/i.test(navigator.userAgent)) {
      setMac(true);
      try {
        if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
          navigator.userAgentData.getHighEntropyValues(['architecture']).then((h) => {
            if (h && h.architecture === 'x86') setMac(false);
          }).catch(() => {});
        }
      } catch (e) {}
    } else if (/Linux|X11/i.test(navigator.userAgent) && !/Android|iPhone|iPad|Windows|CrOS|CrKey/i.test(navigator.userAgent)) {
      setLinux();
    } else {
      setWin();
    }
    document.addEventListener('lumia:langchange', refreshDownloadLabels);
  }

  /* 7. Localized screenshot (Chinese UI vs English UI)
         英文截图缺文件时回退到中文截图，避免出现碎图（也就不会白白 404 一次）。 */
  const shot = document.querySelector('.win-shot');
  if (shot) {
    // 同一个 URL 只赋一次值：重复赋 src 会让浏览器中断并重发请求，
    // 而 i18n 在初始化阶段可能连续触发两次 langchange。
    let shotUrl = null;
    const setShot = (base) => {
      const url = base + '?v=4';
      if (url === shotUrl) return;
      shotUrl = url;
      shot.onerror = function () {
        this.onerror = null;
        shotUrl = null;
        setShot('src/Home-cn.png?v=8');
      };
      shot.src = url;
    };
    const updateShot = () => {
      const lang = window.LumiaI18n ? window.LumiaI18n.getLang() : 'zh-CN';
      setShot((lang === 'zh-CN' || lang === 'zh-TW') ? 'src/Home-cn.png?v=8' : 'src/Home-en.png?v=8');
    };
    updateShot();
    document.addEventListener('lumia:langchange', updateShot);
  }

  /* 8. 多语言下的 canonical / og:url —— 每个 ?lang= 都是独立 URL，别让它们互相打架 */
  const syncUrlMeta = () => {
    const lang = window.LumiaI18n ? window.LumiaI18n.getLang() : 'zh-CN';
    const url = lang === 'zh-CN' ? 'https://crystallauncher.cn/' : 'https://crystallauncher.cn/?lang=' + lang;
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute('href', url);
    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute('content', url);
  };
  syncUrlMeta();
  document.addEventListener('lumia:langchange', syncUrlMeta);
});