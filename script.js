/* ═══════════════════════════════════════════════
   NEXUS 2.0 — script.js
   Full application logic — vanilla JS + LocalStorage
═══════════════════════════════════════════════ */

'use strict';

/* ── CONSTANTS ── */
const LS = {
  ACCOUNTS:       'nexus_accounts',
  SESSION:        'nexus_session',
  USERS:          'nexus_users',
  ACTIVITY:       'nexus_activity',
  THEME:          'nexus_theme',
  ACCENT:         'nexus_accent',   /* stores hex string e.g. "#8B5CF6" */
  ACCOUNT_PHOTOS: 'nexus_account_photos',
};

/* ── PRESET COLOURS for the picker's preset row ── */
const COLOUR_PRESETS = [
  '#8B5CF6', /* Violet  — default */
  '#6366F1', /* Indigo  */
  '#EC4899', /* Pink    */
  '#F43F5E', /* Rose    */
  '#F97316', /* Orange  */
  '#F59E0B', /* Amber   */
  '#10B981', /* Emerald */
  '#0D9488', /* Teal    */
  '#0EA5E9', /* Sky     */
  '#3B82F6', /* Blue    */
  '#64748B', /* Slate   */
  '#14B8A6', /* Cyan    */
];

/* ── STATE ── */
let currentAccount   = null;
let currentView      = 'dashboard';
let usersPage        = 1;
const USERS_PER_PAGE = 8;
let deleteTargetId   = null;
let editTargetId     = null;
let selectedUserIds  = new Set();

/* ── Photo picker state ── */
let photoTargetPrefix = null;   // 'au' or 'eu'
let cameraStream      = null;

/* ════════════════════════════════════════════
   THEME + ACCENT — initialise FIRST before anything renders
════════════════════════════════════════════ */
(function initTheme() {
  const savedTheme  = localStorage.getItem(LS.THEME)  || 'light';
  const savedAccent = localStorage.getItem(LS.ACCENT) || '#8B5CF6'; /* violet default */
  applyTheme(savedTheme, false);
  applyAccentHex(savedAccent);
})();

function applyTheme(theme, updateLabel = true) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(LS.THEME, theme);
  if (updateLabel) {
    const label = document.getElementById('theme-label');
    if (label) label.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
  }
  /* Re-apply accent so dark/light variants swap correctly */
  const hex = localStorage.getItem(LS.ACCENT) || '#8B5CF6';
  applyAccentHex(hex);
  /* Redraw chart */
  if (typeof currentView !== 'undefined' && currentView === 'dashboard') {
    const users = typeof getMyUsers === 'function' ? getMyUsers() : [];
    renderGrowthChart(users);
  }
}

document.getElementById('theme-toggle').addEventListener('click', function () {
  const current = document.documentElement.getAttribute('data-theme');
  const next    = current === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  const label = document.getElementById('theme-label');
  if (label) label.textContent = next === 'dark' ? 'Light Mode' : 'Dark Mode';
});

/* ══════════════════════════════════════════
   COLOUR PICKER — full HSL canvas picker
══════════════════════════════════════════ */

/* Internal picker state */
let _cpHue = 263;         /* 0-360 */
let _cpSat = 70;          /* 0-100 (from gradient canvas pick) */
let _cpLit = 60;          /* 0-100 */
let _cpDragging = false;
let _cpHueDragging = false;

/* ── Hex ↔ HSL helpers ── */
function hexToRgb(hex) {
  const r = parseInt(hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7),16);
  return [r,g,b];
}
function rgbToHex(r,g,b) {
  return '#' + [r,g,b].map(v => Math.round(v).toString(16).padStart(2,'0')).join('');
}
function hslToRgb(h,s,l) {
  s /= 100; l /= 100;
  const k = n => (n + h/30) % 12;
  const a = s * Math.min(l, 1-l);
  const f = n => l - a * Math.max(-1, Math.min(k(n)-3, Math.min(9-k(n),1)));
  return [Math.round(f(0)*255), Math.round(f(8)*255), Math.round(f(4)*255)];
}
function rgbToHsl(r,g,b) {
  r/=255; g/=255; b/=255;
  const max=Math.max(r,g,b), min=Math.min(r,g,b);
  let h,s, l=(max+min)/2;
  if(max===min){h=s=0;}
  else{
    const d=max-min;
    s=l>0.5?d/(2-max-min):d/(max+min);
    switch(max){
      case r: h=((g-b)/d+(g<b?6:0))/6; break;
      case g: h=((b-r)/d+2)/6; break;
      case b: h=((r-g)/d+4)/6; break;
    }
  }
  return [Math.round(h*360), Math.round(s*100), Math.round(l*100)];
}
/* Convert CSS hsl(...) string to hex */
function cssHslToHex(hslStr) {
  const m = hslStr.match(/hsl\(\s*([\d.]+)[,\s]+([\d.]+)%?[,\s]+([\d.]+)%?\s*\)/i);
  if (!m) return '#8B5CF6';
  const [r,g,b] = hslToRgb(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
  return rgbToHex(r,g,b);
}

/* ── Draw gradient canvas (sat+lit) ── */
function drawGradient() {
  const canvas = document.getElementById('cp-gradient');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  /* White → pure hue (horizontal) */
  const gradH = ctx.createLinearGradient(0,0,W,0);
  gradH.addColorStop(0, 'white');
  gradH.addColorStop(1, `hsl(${_cpHue},100%,50%)`);
  ctx.fillStyle = gradH;
  ctx.fillRect(0,0,W,H);
  /* Transparent → black (vertical) */
  const gradV = ctx.createLinearGradient(0,0,0,H);
  gradV.addColorStop(0, 'rgba(0,0,0,0)');
  gradV.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = gradV;
  ctx.fillRect(0,0,W,H);
}

/* ── Draw hue strip ── */
function drawHue() {
  const canvas = document.getElementById('cp-hue');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const grad = ctx.createLinearGradient(0,0,W,0);
  for (let i=0;i<=360;i+=30) grad.addColorStop(i/360, `hsl(${i},100%,50%)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,W,H);
}

/* ── Position cursor from current _cpSat/_cpLit ── */
function updateGradientCursor() {
  const canvas = document.getElementById('cp-gradient');
  const cursor = document.getElementById('cp-cursor');
  if (!canvas || !cursor) return;
  /* sat → x, lit is tricky in this colour model.
     We store normalised coords directly instead. */
  cursor.style.left = (_cpSat) + '%';
  cursor.style.top  = (100 - _cpLit) + '%';
}

/* ── Position hue thumb ── */
function updateHueThumb() {
  const thumb = document.getElementById('cp-hue-thumb');
  if (!thumb) return;
  thumb.style.left = (_cpHue / 360 * 100) + '%';
  thumb.style.background = `hsl(${_cpHue},100%,50%)`;
}

/* ── Sync preview dot + hex label ── */
function updatePickerPreview() {
  const [r,g,b] = hslToRgb(_cpHue, _cpSat, _cpLit);
  const hex = rgbToHex(r,g,b);
  const preview = document.getElementById('cp-colour-preview');
  const label   = document.getElementById('cp-hex-label');
  const dot     = document.getElementById('accent-trigger-dot');
  if (preview) preview.style.background = hex;
  if (label)   label.textContent = hex.toUpperCase();
  if (dot)     dot.style.background = hex;
}

/* ── Derive accent vars from a hex colour ── */
function hexToAccentVars(hex) {
  const [r,g,b] = hexToRgb(hex);
  const [h,s,l] = rgbToHsl(r,g,b);
  const isDark  = document.documentElement.getAttribute('data-theme') === 'dark';

  /* accent = the picked colour; in dark mode lighten it slightly */
  const accentL  = isDark ? Math.min(l + 20, 85) : l;
  const deepL    = Math.max(accentL - 15, 10);
  const bgL      = isDark ? 10 : 95;
  const midL     = isDark ? Math.min(l + 30, 90) : Math.min(l + 25, 85);
  const accent   = `hsl(${h},${s}%,${accentL}%)`;
  const deep     = `hsl(${h},${s}%,${deepL}%)`;
  const bg       = `hsl(${h},${Math.round(s*0.25)}%,${bgL}%)`;
  const mid      = `hsl(${h},${s}%,${midL}%)`;
  /* workspace surfaces */
  const wsBgL    = isDark ? 5  : 96;
  const wsSfcL   = isDark ? 9  : 100;
  const wsBdL    = isDark ? 16 : 90;
  const wsBg     = `hsl(${h},15%,${wsBgL}%)`;
  const wsSfc    = `hsl(${h},8%,${wsSfcL}%)`;
  const wsBd     = `hsl(${h},20%,${wsBdL}%)`;
  return { h, s, l: accentL, accent, deep, bg, mid, wsBg, wsSfc, wsBd };
}

/* ── Apply accent hex to entire UI ── */
function applyAccentHex(hex, persist = false) {
  if (persist) localStorage.setItem(LS.ACCENT, hex);
  const vars = hexToAccentVars(hex);
  const root = document.documentElement;
  root.style.setProperty('--accent',      vars.accent);
  root.style.setProperty('--accent-deep', vars.deep);
  root.style.setProperty('--accent-bg',   vars.bg);
  root.style.setProperty('--accent-mid',  vars.mid);
  root.style.setProperty('--accent-h',    vars.h);
  root.style.setProperty('--accent-s',    vars.s);
  root.style.setProperty('--accent-l',    vars.l);
  root.style.setProperty('--bg',      vars.wsBg);
  root.style.setProperty('--surface', vars.wsSfc);
  root.style.setProperty('--border',  vars.wsBd);
  /* update trigger dot */
  const dot = document.getElementById('accent-trigger-dot');
  if (dot) dot.style.background = hex;
  /* update apply button */
  const applyBtn = document.getElementById('cp-apply-btn');
  if (applyBtn) applyBtn.style.background = vars.accent;
  /* mark active preset */
  document.querySelectorAll('.cp-preset').forEach(p => {
    p.classList.toggle('active', p.dataset.hex.toLowerCase() === hex.toLowerCase());
  });
  /* redraw chart if visible */
  if (typeof currentView !== 'undefined' && currentView === 'dashboard') {
    const users = typeof getMyUsers === 'function' ? getMyUsers() : [];
    renderGrowthChart(users);
  }
}

/* ── Build the picker once ── */
function initColourPicker() {
  /* Seed from saved accent */
  const savedHex = localStorage.getItem(LS.ACCENT) || '#8B5CF6';
  const [r,g,b]  = hexToRgb(savedHex);
  const [h,s,l]  = rgbToHsl(r,g,b);
  _cpHue = h; _cpSat = s; _cpLit = l;

  drawHue();
  drawGradient();
  updateHueThumb();
  updateGradientCursor();
  updatePickerPreview();

  /* Preset row */
  const row = document.getElementById('cp-preset-row');
  if (row) {
    row.innerHTML = COLOUR_PRESETS.map(c => `
      <button class="cp-preset ${c.toLowerCase()===savedHex.toLowerCase()?'active':''}"
              data-hex="${c}" style="background:${c};" title="${c}"></button>
    `).join('');
    row.querySelectorAll('.cp-preset').forEach(btn => {
      btn.addEventListener('click', function() {
        const [br,bg_,bb] = hexToRgb(this.dataset.hex);
        const [bh,bs,bl]  = rgbToHsl(br,bg_,bb);
        _cpHue=bh; _cpSat=bs; _cpLit=bl;
        drawGradient();
        updateHueThumb();
        updateGradientCursor();
        updatePickerPreview();
      });
    });
  }

  /* Gradient canvas: drag to pick sat+lit */
  const gradCanvas = document.getElementById('cp-gradient');
  if (gradCanvas) {
    function pickFromGradient(e) {
      const rect = gradCanvas.getBoundingClientRect();
      const cx   = e.touches ? e.touches[0].clientX : e.clientX;
      const cy   = e.touches ? e.touches[0].clientY : e.clientY;
      _cpSat = Math.max(0, Math.min(100, (cx - rect.left) / rect.width  * 100));
      _cpLit = Math.max(0, Math.min(100, (1 - (cy - rect.top) / rect.height) * 100));
      updateGradientCursor();
      updatePickerPreview();
    }
    gradCanvas.addEventListener('mousedown',  e => { _cpDragging = true; pickFromGradient(e); });
    gradCanvas.addEventListener('touchstart', e => { _cpDragging = true; pickFromGradient(e); }, {passive:true});
    document.addEventListener('mousemove',  e => { if (_cpDragging) pickFromGradient(e); });
    document.addEventListener('touchmove',  e => { if (_cpDragging) pickFromGradient(e); }, {passive:true});
    document.addEventListener('mouseup',    () => { _cpDragging = false; });
    document.addEventListener('touchend',   () => { _cpDragging = false; });
  }

  /* Hue strip: drag to pick hue */
  const hueCanvas = document.getElementById('cp-hue');
  if (hueCanvas) {
    function pickHue(e) {
      const rect = hueCanvas.getBoundingClientRect();
      const cx   = e.touches ? e.touches[0].clientX : e.clientX;
      _cpHue = Math.max(0, Math.min(360, (cx - rect.left) / rect.width * 360));
      drawGradient();
      updateHueThumb();
      updatePickerPreview();
    }
    hueCanvas.addEventListener('mousedown',  e => { _cpHueDragging = true; pickHue(e); });
    hueCanvas.addEventListener('touchstart', e => { _cpHueDragging = true; pickHue(e); }, {passive:true});
    document.addEventListener('mousemove',  e => { if (_cpHueDragging) pickHue(e); });
    document.addEventListener('touchmove',  e => { if (_cpHueDragging) pickHue(e); }, {passive:true});
    document.addEventListener('mouseup',    () => { _cpHueDragging = false; });
    document.addEventListener('touchend',   () => { _cpHueDragging = false; });
  }

  /* Apply button */
  const applyBtn = document.getElementById('cp-apply-btn');
  if (applyBtn) {
    applyBtn.addEventListener('click', function() {
      const [r2,g2,b2] = hslToRgb(_cpHue, _cpSat, _cpLit);
      const hex = rgbToHex(r2,g2,b2);
      applyAccentHex(hex, true);
      closeColourPicker();
    });
  }

  /* Trigger button open/close */
  const trigger = document.getElementById('accent-picker-trigger');
  if (trigger) {
    trigger.addEventListener('click', function(e) {
      e.stopPropagation();
      const wrap = document.getElementById('colour-picker-popover');
      const isOpen = !wrap.classList.contains('hidden');
      if (isOpen) {
        closeColourPicker();
      } else {
        wrap.classList.remove('hidden');
        trigger.closest('.accent-picker-wrap').classList.add('open');
        /* Redraw in case layout changed */
        setTimeout(() => { drawHue(); drawGradient(); updateHueThumb(); updateGradientCursor(); }, 10);
      }
    });
  }

  /* Close on outside click */
  document.addEventListener('click', function(e) {
    const wrap = document.getElementById('colour-picker-popover');
    if (!wrap) return;
    if (!wrap.contains(e.target) && e.target.id !== 'accent-picker-trigger' && !e.target.closest('#accent-picker-trigger')) {
      closeColourPicker();
    }
  });
}

function closeColourPicker() {
  const wrap = document.getElementById('colour-picker-popover');
  if (wrap) wrap.classList.add('hidden');
  const trigger = document.getElementById('accent-picker-trigger');
  if (trigger) trigger.closest('.accent-picker-wrap').classList.remove('open');
}

/* ════════════════════════════════════════════
   STORAGE HELPERS
════════════════════════════════════════════ */
function getAccounts()  { return JSON.parse(localStorage.getItem(LS.ACCOUNTS)  || '[]'); }
function getUsers()     { return JSON.parse(localStorage.getItem(LS.USERS)     || '[]'); }
function getActivity()  { return JSON.parse(localStorage.getItem(LS.ACTIVITY)  || '[]'); }

function saveAccounts(arr) { localStorage.setItem(LS.ACCOUNTS, JSON.stringify(arr)); }
function saveUsers(arr)    { localStorage.setItem(LS.USERS,    JSON.stringify(arr)); }
function saveActivity(arr) { localStorage.setItem(LS.ACTIVITY, JSON.stringify(arr)); }

function getAccountPhotos() { return JSON.parse(localStorage.getItem(LS.ACCOUNT_PHOTOS) || '{}'); }
function saveAccountPhoto(accountId, dataUrl) {
  const photos = getAccountPhotos();
  if (dataUrl) { photos[accountId] = dataUrl; } else { delete photos[accountId]; }
  localStorage.setItem(LS.ACCOUNT_PHOTOS, JSON.stringify(photos));
}
function getAccountPhoto(accountId) {
  return getAccountPhotos()[accountId] || null;
}

function getMyUsers() {
  if (!currentAccount) return [];
  return getUsers().filter(u => u.ownerId === currentAccount.id);
}

function getMyActivity() {
  if (!currentAccount) return [];
  return getActivity().filter(a => a.ownerId === currentAccount.id).slice(0, 20);
}

/* ── ID GENERATION ── */
function generateUserId() {
  const year  = new Date().getFullYear();
  const users = getUsers().filter(u => u.ownerId === currentAccount.id);
  let   max   = 0;
  users.forEach(u => {
    const parts = u.userId.split('-');
    if (parts.length === 3) {
      const n = parseInt(parts[2], 10);
      if (n > max) max = n;
    }
  });
  return `NXU-${year}-${String(max + 1).padStart(4, '0')}`;
}

function generateAccountId() {
  return 'acc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/* ── ACTIVITY LOG ── */
function logActivity(type, message) {
  if (!currentAccount) return;
  const logs = getActivity();
  logs.unshift({ ownerId: currentAccount.id, type, message, time: new Date().toISOString() });
  saveActivity(logs.slice(0, 100));
}

/* ── AVATAR COLOUR ── */
const AVATAR_COLORS = [
  '#0D9488','#0F766E','#0891B2','#0369A1','#059669',
  '#7C3AED','#DB2777','#DC2626','#D97706','#16A34A'
];
function avatarColor(name) {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

/* ── DOB LIMITS ── */
function getDobLimits() {
  const today = new Date();
  const max = today.toISOString().split('T')[0];
  const minDate = new Date(today);
  minDate.setFullYear(today.getFullYear() - 120);
  const min = minDate.toISOString().split('T')[0];
  return { min, max };
}

function initDobInputs() {
  const { min, max } = getDobLimits();
  document.querySelectorAll('.dob-input').forEach(input => {
    input.setAttribute('max', max);
    input.setAttribute('min', min);
  });
}

function validateDob(value, errElId) {
  if (!value) {
    setErr(errElId, 'Date of birth is required.');
    return false;
  }
  const { min, max } = getDobLimits();
  if (value > max) {
    setErr(errElId, 'Invalid date of birth. This person has not been born yet!');
    return false;
  }
  if (value < min) {
    setErr(errElId, 'Invalid date of birth. The entered age exceeds the permitted limit.');
    return false;
  }
  return true;
}

/* ════════════════════════════════════════════
   PHOTO SYSTEM
════════════════════════════════════════════ */
function initPhotoAreas() {
  /* Clicking placeholder or photo opens the source picker */
  document.getElementById('au-photo-placeholder').addEventListener('click', () => openPhotoSourceModal('au'));
  document.getElementById('eu-photo-placeholder').addEventListener('click', () => openPhotoSourceModal('eu'));
  document.getElementById('au-photo-preview').addEventListener('click',     () => openPhotoSourceModal('au'));
  document.getElementById('eu-photo-preview').addEventListener('click',     () => openPhotoSourceModal('eu'));
  document.getElementById('pf-photo-placeholder').addEventListener('click', () => openPhotoSourceModal('pf'));
  document.getElementById('pf-photo-preview').addEventListener('click',     () => openPhotoSourceModal('pf'));
}

function openPhotoSourceModal(prefix) {
  photoTargetPrefix = prefix;
  document.getElementById('photo-source-modal').classList.remove('hidden');
}

function closePhotoSourceModal() {
  document.getElementById('photo-source-modal').classList.add('hidden');
  photoTargetPrefix = null;
}

document.getElementById('photo-source-close').addEventListener('click', closePhotoSourceModal);
document.getElementById('photo-source-modal').addEventListener('click', function(e) {
  if (e.target === this) closePhotoSourceModal();
});

/* ── Option 1: File import ── */
document.getElementById('photo-from-file-btn').addEventListener('click', function () {
  document.getElementById('photo-file-input').value = '';
  document.getElementById('photo-file-input').click();
});

document.getElementById('photo-file-input').addEventListener('change', function () {
  const file = this.files[0];
  if (!file) return;

  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    showToast('Invalid file type. Please use JPG, PNG, or WEBP.', 'error');
    return;
  }
  const maxSize = 5 * 1024 * 1024; // 5 MB
  if (file.size > maxSize) {
    showToast('Image too large. Maximum size is 5 MB.', 'error');
    return;
  }

  compressAndSetPhoto(file, photoTargetPrefix);
  closePhotoSourceModal();
});

function compressAndSetPhoto(file, prefix) {
  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      const MAX = 400;
      let w = img.width, h = img.height;
      if (w > h) { if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; } }
      else        { if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; } }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      applyPhotoToForm(prefix, dataUrl);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function applyPhotoToForm(prefix, dataUrl) {
  document.getElementById(prefix + '-photo-data').value = dataUrl;
  const preview = document.getElementById(prefix + '-photo-preview');
  const placeholder = document.getElementById(prefix + '-photo-placeholder');
  const actions = document.getElementById(prefix + '-photo-actions');
  preview.src = dataUrl;
  preview.classList.remove('hidden');
  placeholder.classList.add('hidden');
  actions.classList.remove('hidden');
}

function clearPhotoInForm(prefix) {
  document.getElementById(prefix + '-photo-data').value = '';
  const preview = document.getElementById(prefix + '-photo-preview');
  const placeholder = document.getElementById(prefix + '-photo-placeholder');
  const actions = document.getElementById(prefix + '-photo-actions');
  preview.src = '';
  preview.classList.add('hidden');
  placeholder.classList.remove('hidden');
  actions.classList.add('hidden');
}

/* Change / Remove buttons (delegated) */
document.addEventListener('click', function (e) {
  const changeBtn = e.target.closest('.photo-change-btn');
  const removeBtn = e.target.closest('.photo-remove-btn');
  if (changeBtn) {
    photoTargetPrefix = changeBtn.dataset.target;
    document.getElementById('photo-source-modal').classList.remove('hidden');
  }
  if (removeBtn) {
    clearPhotoInForm(removeBtn.dataset.target);
  }
});

/* ── Option 2: Live Camera ── */
document.getElementById('photo-from-camera-btn').addEventListener('click', function () {
  document.getElementById('photo-source-modal').classList.add('hidden');
  openCamera();
});

function openCamera() {
  const modal = document.getElementById('camera-modal');
  const feedWrap = document.getElementById('camera-feed-wrap');
  const previewWrap = document.getElementById('camera-preview-wrap');
  const errorWrap = document.getElementById('camera-error-wrap');

  modal.classList.remove('hidden');
  feedWrap.classList.remove('hidden');
  previewWrap.classList.add('hidden');
  errorWrap.classList.add('hidden');

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showCameraError('Your browser does not support camera access. Please use a modern browser or import a file instead.');
    return;
  }

  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    .then(function (stream) {
      cameraStream = stream;
      const video = document.getElementById('camera-video');
      video.srcObject = stream;
      video.play();
    })
    .catch(function (err) {
      let msg = 'Could not access the camera.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Camera permission was denied. Please allow camera access in your browser settings.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'No camera found on this device. Please import a photo from files instead.';
      } else if (err.name === 'NotReadableError') {
        msg = 'Camera is in use by another application. Please close it and try again.';
      }
      showCameraError(msg);
    });
}

function showCameraError(msg) {
  document.getElementById('camera-feed-wrap').classList.add('hidden');
  document.getElementById('camera-preview-wrap').classList.add('hidden');
  document.getElementById('camera-error-wrap').classList.remove('hidden');
  document.getElementById('camera-error-msg').textContent = msg;
}

function stopCameraStream() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  const video = document.getElementById('camera-video');
  video.srcObject = null;
}

function closeCamera() {
  stopCameraStream();
  document.getElementById('camera-modal').classList.add('hidden');
  document.getElementById('camera-feed-wrap').classList.remove('hidden');
  document.getElementById('camera-preview-wrap').classList.add('hidden');
  document.getElementById('camera-error-wrap').classList.add('hidden');
}

document.getElementById('camera-close-btn').addEventListener('click', closeCamera);
document.getElementById('camera-modal').addEventListener('click', function (e) {
  if (e.target === this) closeCamera();
});

document.getElementById('camera-capture-btn').addEventListener('click', function () {
  const video = document.getElementById('camera-video');
  const canvas = document.getElementById('camera-canvas');
  const w = video.videoWidth  || 400;
  const h = video.videoHeight || 300;
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(video, 0, 0, w, h);
  document.getElementById('camera-feed-wrap').classList.add('hidden');
  document.getElementById('camera-preview-wrap').classList.remove('hidden');
});

document.getElementById('camera-retake-btn').addEventListener('click', function () {
  document.getElementById('camera-feed-wrap').classList.remove('hidden');
  document.getElementById('camera-preview-wrap').classList.add('hidden');
});

document.getElementById('camera-use-btn').addEventListener('click', function () {
  const canvas = document.getElementById('camera-canvas');
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  applyPhotoToForm(photoTargetPrefix, dataUrl);
  closeCamera();
});

/* ════════════════════════════════════════════
   AUTH
════════════════════════════════════════════ */
function initAuth() {
  const authEl = document.getElementById('auth-screen');
  const appEl  = document.getElementById('app');
  if (!authEl || !appEl) return;

  authEl.classList.remove('hidden');
  appEl.classList.add('hidden');

  const sessionData = localStorage.getItem(LS.SESSION);
  if (sessionData) {
    try {
      const session  = JSON.parse(sessionData);
      if (session && session.id) {
        const accounts = getAccounts();
        const acc      = accounts.find(a => a.id === session.id);
        if (acc) {
          currentAccount = acc;
          bootApp();
          return;
        }
      }
      localStorage.removeItem(LS.SESSION);
    } catch (e) {
      localStorage.removeItem(LS.SESSION);
    }
  }
  showAuth();
}

function showAuth() {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  document.querySelectorAll('.auth-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('login-panel').classList.add('active');
}

function bootApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  updateSidebarUser();
  initDobInputs();
  navigateTo('dashboard');
  updateNavBadge();
  initPhotoAreas();
  initColourPicker();
  /* Ensure accent CSS vars are applied after DOM is ready */
  const savedAccent = localStorage.getItem(LS.ACCENT) || '#8B5CF6';
  applyAccentHex(savedAccent, false);
}

/* ── SIGNUP ── */
document.getElementById('signup-form').addEventListener('submit', function (e) {
  e.preventDefault();
  clearFormErrors('signup-form');

  const name     = val('signup-name').trim();
  const email    = val('signup-email').trim().toLowerCase();
  const password = val('signup-password');
  const confirm  = val('signup-confirm');

  let valid = true;

  if (!name) { setErr('signup-name-err', 'Full name is required.'); setInvalid('signup-name'); valid = false; }
  if (!email) { setErr('signup-email-err', 'Email address is required.'); setInvalid('signup-email'); valid = false; }
  else if (!validEmail(email)) { setErr('signup-email-err', 'Enter a valid email address.'); setInvalid('signup-email'); valid = false; }
  if (!password) { setErr('signup-pass-err', 'Password is required.'); setInvalid('signup-password'); valid = false; }
  else if (password.length < 6) { setErr('signup-pass-err', 'Password must be at least 6 characters.'); setInvalid('signup-password'); valid = false; }
  if (!confirm) { setErr('signup-confirm-err', 'Please confirm your password.'); setInvalid('signup-confirm'); valid = false; }
  else if (password !== confirm) { setErr('signup-confirm-err', 'Passwords do not match.'); setInvalid('signup-confirm'); valid = false; }

  if (!valid) return;

  const accounts = getAccounts();
  if (accounts.find(a => a.email === email)) {
    setErr('signup-general-err', 'An account with this email already exists.');
    return;
  }

  const account = {
    id:       generateAccountId(),
    name:     name,
    email:    email,
    password: password,
    created:  new Date().toISOString(),
  };
  accounts.push(account);
  saveAccounts(accounts);

  currentAccount = account;
  localStorage.setItem(LS.SESSION, JSON.stringify({ id: account.id }));
  document.getElementById('signup-form').reset();
  updatePwStrength('signup-pw-strength-fill', 'signup-pw-strength-label', '');
  showToast('Account created! Welcome to NEXUS 2.0.', 'success');
  bootApp();
});

/* ── LOGIN ── */
document.getElementById('login-form').addEventListener('submit', function (e) {
  e.preventDefault();
  clearFormErrors('login-form');

  const email    = val('login-email').trim().toLowerCase();
  const password = val('login-password');

  let valid = true;
  if (!email) { setErr('login-email-err', 'Email address is required.'); setInvalid('login-email'); valid = false; }
  else if (!validEmail(email)) { setErr('login-email-err', 'Enter a valid email address.'); setInvalid('login-email'); valid = false; }
  if (!password) { setErr('login-pass-err', 'Password is required.'); setInvalid('login-password'); valid = false; }
  if (!valid) return;

  const accounts = getAccounts();
  const account  = accounts.find(a => a.email === email && a.password === password);

  if (!account) {
    setErr('login-general-err', 'Incorrect email or password.');
    return;
  }

  currentAccount = account;
  localStorage.setItem(LS.SESSION, JSON.stringify({ id: account.id }));
  document.getElementById('login-form').reset();
  showToast(`Welcome back, ${account.name.split(' ')[0]}!`, 'success');
  bootApp();
});

/* ── LOGOUT ── */
document.getElementById('logout-btn').addEventListener('click', function () {
  currentAccount = null;
  localStorage.removeItem(LS.SESSION);
  showToast('You have been logged out.', 'info');
  showAuth();
});

/* ── SWITCH AUTH PANELS ── */
document.getElementById('go-signup').addEventListener('click', function (e) { e.preventDefault(); switchAuthPanel('signup'); });
document.getElementById('go-login').addEventListener('click',  function (e) { e.preventDefault(); switchAuthPanel('login');  });

function switchAuthPanel(panel) {
  document.querySelectorAll('.auth-panel').forEach(p => p.classList.remove('active'));
  document.getElementById(panel + '-panel').classList.add('active');
  clearFormErrors('login-form');
  clearFormErrors('signup-form');
}

/* ── Password strength on signup ── */
document.getElementById('signup-password').addEventListener('input', function () {
  updatePwStrength('signup-pw-strength-fill', 'signup-pw-strength-label', this.value);
});
document.getElementById('pw-new').addEventListener('input', function () {
  updatePwStrength('pw-strength-fill', 'pw-strength-label', this.value);
});

function updatePwStrength(fillId, labelId, pw) {
  const fill  = document.getElementById(fillId);
  const label = document.getElementById(labelId);
  if (!fill || !label) return;
  if (!pw) { fill.className = 'pw-strength-fill'; fill.style.width = '0'; label.textContent = ''; return; }
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) { fill.className = 'pw-strength-fill weak';   label.textContent = 'Weak';   label.style.color = 'var(--danger)'; }
  else if (score <= 2) { fill.className = 'pw-strength-fill medium'; label.textContent = 'Medium'; label.style.color = 'var(--warning)'; }
  else { fill.className = 'pw-strength-fill strong'; label.textContent = 'Strong'; label.style.color = 'var(--success)'; }
}

/* ════════════════════════════════════════════
   NAVIGATION
════════════════════════════════════════════ */
function navigateTo(view) {
  currentView = view;
  selectedUserIds.clear();

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });

  document.querySelectorAll('.view').forEach(section => section.classList.remove('active'));

  const targetView = document.getElementById('view-' + view);
  if (targetView) targetView.classList.add('active');

  switch (view) {
    case 'dashboard':   loadDashboard();   break;
    case 'view-users':  loadUsersTable();  break;
    case 'edit-user':   loadEditList();    break;
    case 'delete-user': loadDeleteList();  break;
    case 'profile':     loadProfile();     break;
    case 'add-user':    resetAddForm();    break;
  }

  closeMobileSidebar();
}

document.addEventListener('click', function (e) {
  const btn = e.target.closest('[data-view]');
  if (btn && btn.dataset.view) {
    e.preventDefault();
    navigateTo(btn.dataset.view);
  }
});

/* ════════════════════════════════════════════
   SIDEBAR USER INFO
════════════════════════════════════════════ */
function updateSidebarUser() {
  if (!currentAccount) return;
  document.getElementById('sidebar-user-name').textContent  = currentAccount.name;
  document.getElementById('sidebar-user-email').textContent = currentAccount.email;
  const initial = currentAccount.name.charAt(0).toUpperCase();
  document.getElementById('sidebar-avatar').textContent = initial;
  updateSidebarProfilePhoto();
}

function updateSidebarProfilePhoto() {
  if (!currentAccount) return;
  const photo = getAccountPhoto(currentAccount.id);
  const avatar = document.getElementById('sidebar-avatar');
  if (!avatar) return;
  if (photo) {
    avatar.style.backgroundImage    = `url('${photo}')`;
    avatar.style.backgroundSize     = 'cover';
    avatar.style.backgroundPosition = 'center';
    avatar.style.color              = 'transparent';
  } else {
    avatar.style.backgroundImage    = '';
    avatar.style.backgroundSize     = '';
    avatar.style.backgroundPosition = '';
    avatar.style.color              = '';
  }
}

document.getElementById('pf-save-photo-btn').addEventListener('click', function () {
  const dataUrl = document.getElementById('pf-photo-data').value || null;
  saveAccountPhoto(currentAccount.id, dataUrl);
  updateSidebarProfilePhoto();
  showToast('Profile photo saved!', 'success');
});

/* ════════════════════════════════════════════
   DASHBOARD
════════════════════════════════════════════ */
function loadDashboard() {
  const users    = getMyUsers();
  const now      = new Date();
  const today    = now.toDateString();
  const weekAgo  = new Date(now - 7  * 86400000);
  const monthAgo = new Date(now - 30 * 86400000);

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = currentAccount.name.split(' ')[0];
  document.getElementById('dashboard-welcome').textContent = `${greeting}, ${firstName}!`;
  document.getElementById('dashboard-date').textContent = now.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const totalVal   = users.length;
  const recentVal  = users.filter(u => new Date(u.createdAt) > weekAgo).length;
  const todayVal   = users.filter(u => new Date(u.createdAt).toDateString() === today).length;
  const updatedVal = users.filter(u => u.updatedAt && new Date(u.updatedAt) > monthAgo).length;

  animateCount('stat-total',   parseInt(document.getElementById('stat-total').textContent)   || 0, totalVal);
  animateCount('stat-recent',  parseInt(document.getElementById('stat-recent').textContent)  || 0, recentVal);
  animateCount('stat-today',   parseInt(document.getElementById('stat-today').textContent)   || 0, todayVal);
  animateCount('stat-updated', parseInt(document.getElementById('stat-updated').textContent) || 0, updatedVal);

  /* Recent users table */
  const recent = [...users].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
  const tbody  = document.getElementById('dashboard-table-body');
  const empty  = document.getElementById('dashboard-empty');
  const table  = document.getElementById('dashboard-table');

  if (recent.length === 0) {
    table.classList.add('hidden');
    empty.classList.remove('hidden');
  } else {
    table.classList.remove('hidden');
    empty.classList.add('hidden');
    tbody.innerHTML = recent.map(u => `
      <tr>
        <td><span class="user-id-cell">${escHtml(u.userId)}</span></td>
        <td>${renderNameWithAvatar(u)}</td>
        <td>${escHtml(u.email)}</td>
        <td>${escHtml(u.phone)}</td>
        <td>${formatDate(u.createdAt)}</td>
      </tr>
    `).join('');
  }

  /* Activity */
  const activityList = document.getElementById('activity-list');
  const logs = getMyActivity();
  if (logs.length === 0) {
    activityList.innerHTML = '<li class="activity-empty">No activity recorded yet.</li>';
  } else {
    activityList.innerHTML = logs.slice(0, 8).map(log => `
      <li class="activity-item">
        <span class="activity-dot ${log.type}"></span>
        <span class="activity-text">${escHtml(log.message)}</span>
        <span class="activity-time">${timeAgo(log.time)}</span>
      </li>
    `).join('');
  }

  updateNavBadge();
  renderGrowthChart(users);
}

function updateNavBadge() {
  const count = currentAccount ? getMyUsers().length : 0;
  document.getElementById('nav-user-count').textContent = count;
}

/* ── Animated count-up ── */
function animateCount(elId, from, to) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (from === to) { el.textContent = to; return; }
  const duration = 600;
  const start = performance.now();
  function step(now) {
    const p = Math.min((now - start) / duration, 1);
    el.textContent = Math.round(from + (to - from) * easeOut(p));
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

/* ── Growth Chart (vanilla canvas, no library) ── */
function renderGrowthChart(users) {
  const canvas = document.getElementById('growth-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  // Build last 7 days labels + counts
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    days.push({
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
      date: d.toDateString(),
      count: 0
    });
  }
  users.forEach(u => {
    const dateStr = new Date(u.createdAt).toDateString();
    const day = days.find(d => d.date === dateStr);
    if (day) day.count++;
  });

  const W = canvas.parentElement.clientWidth || 600;
  const H = 120;
  canvas.width  = W;
  canvas.height = H;

  const pad = { top: 14, right: 20, bottom: 28, left: 36 };
  const chartW = W - pad.left - pad.right;
  const chartH = H - pad.top  - pad.bottom;

  const maxVal = Math.max(...days.map(d => d.count), 1);
  const textColor  = isDark ? '#7EA8A5' : '#5F7272';
  const gridColor  = isDark ? '#1E3030' : '#DDE8E7';
  const accentRaw  = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#8B5CF6';
  /* Convert to usable hex for canvas (canvas doesn't support hsl() strings in older engines) */
  const lineColor  = accentRaw.startsWith('#') ? accentRaw : cssHslToHex(accentRaw);
  /* Semi-transparent fill */
  let fillColor;
  try {
    const [fr,fg,fb] = hexToRgb(lineColor);
    fillColor = isDark ? `rgba(${fr},${fg},${fb},0.18)` : `rgba(${fr},${fg},${fb},0.10)`;
  } catch(e) {
    fillColor = isDark ? 'rgba(139,92,246,0.18)' : 'rgba(139,92,246,0.10)';
  }

  ctx.clearRect(0, 0, W, H);

  // Grid lines
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + chartH - (i / 4) * chartH;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + chartW, y);
    ctx.stroke();
    // Y labels
    ctx.fillStyle = textColor;
    ctx.font = '10px DM Sans, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxVal * i / 4), pad.left - 4, y + 3);
  }

  // Build points
  const pts = days.map((d, i) => ({
    x: pad.left + (i / (days.length - 1)) * chartW,
    y: pad.top  + chartH - (d.count / maxVal) * chartH,
    label: d.label,
    count: d.count
  }));

  // Fill area
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const cp1x = (pts[i - 1].x + pts[i].x) / 2;
    ctx.bezierCurveTo(cp1x, pts[i - 1].y, cp1x, pts[i].y, pts[i].x, pts[i].y);
  }
  ctx.lineTo(pts[pts.length - 1].x, pad.top + chartH);
  ctx.lineTo(pts[0].x, pad.top + chartH);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();

  // Line
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const cp1x = (pts[i - 1].x + pts[i].x) / 2;
    ctx.bezierCurveTo(cp1x, pts[i - 1].y, cp1x, pts[i].y, pts[i].x, pts[i].y);
  }
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Dots + X labels
  pts.forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = lineColor;
    ctx.fill();
    ctx.strokeStyle = isDark ? getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#111' : '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // X label
    ctx.fillStyle = textColor;
    ctx.font = '10px DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, p.x, H - 6);
  });
}

/* ════════════════════════════════════════════
   ADD USER
════════════════════════════════════════════ */
document.getElementById('add-user-form').addEventListener('submit', function (e) {
  e.preventDefault();
  if (!validateUserForm('au')) return;

  const photoData = document.getElementById('au-photo-data').value || null;
  const userId    = generateUserId();
  const user = {
    ownerId:   currentAccount.id,
    id:        'usr_' + Date.now().toString(36) + Math.random().toString(36).slice(2),
    userId:    userId,
    name:      val('au-name').trim(),
    email:     val('au-email').trim().toLowerCase(),
    phone:     val('au-phone').trim(),
    dob:       val('au-dob'),
    address:   val('au-address').trim(),
    photo:     photoData,
    createdAt: new Date().toISOString(),
    updatedAt: null,
  };

  /* Storage limit guard: if photo makes it too large, drop the photo */
  const usersArr = getUsers();
  usersArr.push(user);
  try {
    saveUsers(usersArr);
  } catch (err) {
    if (user.photo) {
      user.photo = null;
      usersArr[usersArr.length - 1] = user;
      try { saveUsers(usersArr); showToast('Photo could not be saved (storage full). User saved without photo.', 'warning'); }
      catch (_) { showToast('Storage is full. Cannot save user.', 'error'); return; }
    } else {
      showToast('Storage is full. Cannot save user.', 'error'); return;
    }
  }

  logActivity('create', `Added user "${user.name}" (${user.userId})`);
  updateNavBadge();
  showToast(`User ${user.userId} added successfully!`, 'success');
  resetAddForm();
});

document.getElementById('au-clear-btn').addEventListener('click', resetAddForm);

function resetAddForm() {
  document.getElementById('add-user-form').reset();
  clearFormErrors('add-user-form');
  clearPhotoInForm('au');
  initDobInputs();
}

/* ════════════════════════════════════════════
   VIEW USERS TABLE
════════════════════════════════════════════ */
function loadUsersTable(pageOverride) {
  if (pageOverride !== undefined) usersPage = pageOverride;
  selectedUserIds.clear();
  updateBulkDeleteBtn();

  const sortVal  = document.getElementById('sort-select').value;
  let   users    = getMyUsers();
  users = sortUsers(users, sortVal);

  document.getElementById('view-users-subtitle').textContent =
    users.length === 1 ? '1 user record' : `${users.length} user records`;

  const total   = users.length;
  const pages   = Math.max(1, Math.ceil(total / USERS_PER_PAGE));
  if (usersPage > pages) usersPage = pages;
  const start   = (usersPage - 1) * USERS_PER_PAGE;
  const slice   = users.slice(start, start + USERS_PER_PAGE);

  const tbody  = document.getElementById('users-table-body');
  const empty  = document.getElementById('view-users-empty');
  const table  = document.getElementById('users-table');
  const pager  = document.getElementById('pagination-wrap');

  if (users.length === 0) {
    table.classList.add('hidden');
    empty.classList.remove('hidden');
    pager.innerHTML = '';
    return;
  }

  table.classList.remove('hidden');
  empty.classList.add('hidden');

  tbody.innerHTML = slice.map(u => `
    <tr data-uid="${u.id}">
      <td><input type="checkbox" class="row-cb" data-id="${u.id}" ${selectedUserIds.has(u.id) ? 'checked' : ''} /></td>
      <td><span class="user-id-cell">${escHtml(u.userId)}</span></td>
      <td>${renderNameWithAvatar(u)}</td>
      <td>${escHtml(u.email)}</td>
      <td>${escHtml(u.phone)}</td>
      <td>${escHtml(u.dob ? formatDOB(u.dob) : '—')}</td>
      <td>${formatDate(u.createdAt)}</td>
      <td>
        <div class="table-actions">
          <button class="action-btn view-btn" data-id="${u.id}" title="View details" aria-label="View ${escHtml(u.name)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          <button class="action-btn edit-btn" data-id="${u.id}" title="Edit user" aria-label="Edit ${escHtml(u.name)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="action-btn del-btn" data-id="${u.id}" title="Delete user" aria-label="Delete ${escHtml(u.name)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>
      </td>
    </tr>
  `).join('');

  renderPagination(pager, usersPage, pages, (p) => loadUsersTable(p));
}

/* Select all / row checkboxes */
document.getElementById('select-all-cb').addEventListener('change', function () {
  document.querySelectorAll('.row-cb').forEach(cb => {
    cb.checked = this.checked;
    const id = cb.dataset.id;
    if (this.checked) selectedUserIds.add(id);
    else selectedUserIds.delete(id);
    const row = cb.closest('tr');
    if (row) row.classList.toggle('row-selected', this.checked);
  });
  updateBulkDeleteBtn();
});

document.getElementById('users-table-body').addEventListener('change', function (e) {
  const cb = e.target.closest('.row-cb');
  if (!cb) return;
  const id = cb.dataset.id;
  if (cb.checked) selectedUserIds.add(id);
  else selectedUserIds.delete(id);
  const row = cb.closest('tr');
  if (row) row.classList.toggle('row-selected', cb.checked);
  updateBulkDeleteBtn();
});

function updateBulkDeleteBtn() {
  const btn = document.getElementById('bulk-delete-btn');
  if (!btn) return;
  btn.style.display = selectedUserIds.size > 0 ? 'inline-flex' : 'none';
}

document.getElementById('bulk-delete-btn').addEventListener('click', function () {
  const count = selectedUserIds.size;
  if (!count) return;
  document.getElementById('bulk-delete-modal-text').textContent =
    `Are you sure you want to delete ${count} selected user${count > 1 ? 's' : ''}? This cannot be undone.`;
  document.getElementById('bulk-delete-modal').classList.remove('hidden');
});

document.getElementById('bulk-delete-cancel-btn').addEventListener('click', function () {
  document.getElementById('bulk-delete-modal').classList.add('hidden');
});
document.getElementById('bulk-delete-modal').addEventListener('click', function (e) {
  if (e.target === this) this.classList.add('hidden');
});

document.getElementById('bulk-delete-confirm-btn').addEventListener('click', function () {
  const toDelete = [...selectedUserIds];
  let users = getUsers();
  let deletedCount = 0;
  toDelete.forEach(id => {
    const idx = users.findIndex(u => u.id === id && u.ownerId === currentAccount.id);
    if (idx !== -1) { logActivity('delete', `Deleted user "${users[idx].name}" (${users[idx].userId})`); users.splice(idx, 1); deletedCount++; }
  });
  saveUsers(users);
  selectedUserIds.clear();
  updateNavBadge();
  document.getElementById('bulk-delete-modal').classList.add('hidden');
  showToast(`${deletedCount} user${deletedCount > 1 ? 's' : ''} deleted.`, 'success');
  loadUsersTable(1);
});

/* Sort handler */
document.getElementById('sort-select').addEventListener('change', () => loadUsersTable(1));

/* Row action delegation */
document.addEventListener('click', function (e) {
  const viewBtn = e.target.closest('.view-btn');
  const editBtn = e.target.closest('.edit-btn');
  const delBtn  = e.target.closest('.del-btn');

  if (viewBtn && viewBtn.dataset.id) {
    const user = findUser(viewBtn.dataset.id);
    if (user) openDetailModal(user);
  }
  if (editBtn && editBtn.dataset.id) {
    navigateTo('edit-user');
    setTimeout(() => openEditForm(editBtn.dataset.id), 50);
  }
  if (delBtn && delBtn.dataset.id) {
    const user = findUser(delBtn.dataset.id);
    if (user) openDeleteModal(delBtn.dataset.id, user.name);
  }
});

/* ════════════════════════════════════════════
   EDIT USER
════════════════════════════════════════════ */
function loadEditList() {
  const users = getMyUsers().sort((a, b) => a.name.localeCompare(b.name));
  const wrap  = document.getElementById('edit-select-wrap');
  const form  = document.getElementById('edit-form-wrap');
  const list  = document.getElementById('edit-user-list');
  const empty = document.getElementById('edit-empty');

  form.classList.add('hidden');
  wrap.classList.remove('hidden');

  if (users.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = users.map(u => `
    <div class="user-select-item" data-edit-id="${u.id}" tabindex="0" role="button" aria-label="Edit ${escHtml(u.name)}">
      ${renderSelectAvatar(u)}
      <div class="user-select-info">
        <div class="user-select-name">${escHtml(u.name)}</div>
        <div class="user-select-meta">${escHtml(u.userId)} · ${escHtml(u.email)}</div>
      </div>
      <div class="user-select-action">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('[data-edit-id]').forEach(item => {
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEditForm(item.dataset.editId); }
    });
  });
}

document.getElementById('edit-user-list').addEventListener('click', function (e) {
  const item = e.target.closest('[data-edit-id]');
  if (item) openEditForm(item.dataset.editId);
});

function openEditForm(id) {
  const user = findUser(id);
  if (!user) { showToast('User not found.', 'error'); return; }

  editTargetId = id;
  document.getElementById('edit-select-wrap').classList.add('hidden');
  const form = document.getElementById('edit-form-wrap');
  form.classList.remove('hidden');

  document.getElementById('eu-id').value      = user.id;
  document.getElementById('eu-name').value    = user.name;
  document.getElementById('eu-email').value   = user.email;
  document.getElementById('eu-phone').value   = user.phone;
  document.getElementById('eu-dob').value     = user.dob || '';
  document.getElementById('eu-address').value = user.address || '';
  document.getElementById('edit-user-id-badge').textContent = user.userId;
  clearFormErrors('edit-user-form');
  initDobInputs();

  /* Pre-fill photo */
  if (user.photo) {
    applyPhotoToForm('eu', user.photo);
  } else {
    clearPhotoInForm('eu');
  }
}

document.getElementById('edit-back-btn').addEventListener('click', function () {
  document.getElementById('edit-form-wrap').classList.add('hidden');
  document.getElementById('edit-select-wrap').classList.remove('hidden');
  editTargetId = null;
});

document.getElementById('eu-cancel-btn').addEventListener('click', function () {
  document.getElementById('edit-form-wrap').classList.add('hidden');
  document.getElementById('edit-select-wrap').classList.remove('hidden');
  editTargetId = null;
});

document.getElementById('edit-user-form').addEventListener('submit', function (e) {
  e.preventDefault();
  if (!validateUserForm('eu')) return;

  const id    = document.getElementById('eu-id').value;
  const users = getUsers();
  const idx   = users.findIndex(u => u.id === id && u.ownerId === currentAccount.id);
  if (idx === -1) { showToast('User record not found.', 'error'); return; }

  const photoData = document.getElementById('eu-photo-data').value || null;

  const updated = {
    ...users[idx],
    name:      val('eu-name').trim(),
    email:     val('eu-email').trim().toLowerCase(),
    phone:     val('eu-phone').trim(),
    dob:       val('eu-dob'),
    address:   val('eu-address').trim(),
    photo:     photoData,
    updatedAt: new Date().toISOString(),
  };

  users[idx] = updated;
  try {
    saveUsers(users);
  } catch (_) {
    updated.photo = null;
    users[idx] = updated;
    try { saveUsers(users); showToast('Photo could not be saved (storage full). Other changes were saved.', 'warning'); }
    catch (__) { showToast('Storage full. Changes could not be saved.', 'error'); return; }
  }

  logActivity('update', `Updated user "${updated.name}" (${updated.userId})`);
  showToast('User updated successfully!', 'success');
  updateNavBadge();

  document.getElementById('edit-form-wrap').classList.add('hidden');
  document.getElementById('edit-select-wrap').classList.remove('hidden');
  loadEditList();
  editTargetId = null;
});

/* ════════════════════════════════════════════
   DELETE USER
════════════════════════════════════════════ */
function loadDeleteList() {
  const users = getMyUsers().sort((a, b) => a.name.localeCompare(b.name));
  const list  = document.getElementById('delete-user-list');
  const empty = document.getElementById('delete-empty');

  if (users.length === 0) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.innerHTML = users.map(u => `
    <div class="user-select-item delete-item" data-del-id="${u.id}" tabindex="0" role="button" aria-label="Delete ${escHtml(u.name)}">
      ${renderSelectAvatar(u)}
      <div class="user-select-info">
        <div class="user-select-name">${escHtml(u.name)}</div>
        <div class="user-select-meta">${escHtml(u.userId)} · ${escHtml(u.email)}</div>
      </div>
      <div class="user-select-action">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('[data-del-id]').forEach(item => {
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const user = findUser(item.dataset.delId);
        if (user) openDeleteModal(item.dataset.delId, user.name);
      }
    });
  });
}

document.getElementById('delete-user-list').addEventListener('click', function (e) {
  const item = e.target.closest('[data-del-id]');
  if (!item) return;
  const user = findUser(item.dataset.delId);
  if (user) openDeleteModal(item.dataset.delId, user.name);
});

function openDeleteModal(id, name) {
  deleteTargetId = id;
  document.getElementById('delete-modal-text').textContent =
    `Are you sure you want to delete "${name}"? This action cannot be undone.`;
  document.getElementById('delete-modal').classList.remove('hidden');
}

document.getElementById('delete-cancel-btn').addEventListener('click', closeDeleteModal);
document.getElementById('delete-modal').addEventListener('click', function (e) {
  if (e.target === this) closeDeleteModal();
});

function closeDeleteModal() {
  document.getElementById('delete-modal').classList.add('hidden');
  deleteTargetId = null;
}

document.getElementById('delete-confirm-btn').addEventListener('click', function () {
  if (!deleteTargetId) return;
  const users = getUsers();
  const user  = users.find(u => u.id === deleteTargetId && u.ownerId === currentAccount.id);
  if (!user) { showToast('User not found.', 'error'); closeDeleteModal(); return; }

  const remaining = users.filter(u => !(u.id === deleteTargetId && u.ownerId === currentAccount.id));
  saveUsers(remaining);
  logActivity('delete', `Deleted user "${user.name}" (${user.userId})`);
  showToast(`User "${user.name}" deleted.`, 'success');
  updateNavBadge();
  closeDeleteModal();

  if (currentView === 'delete-user') loadDeleteList();
  if (currentView === 'view-users')  loadUsersTable();
  if (currentView === 'dashboard')   loadDashboard();
  if (currentView === 'edit-user')   loadEditList();
});

/* ════════════════════════════════════════════
   DETAIL MODAL
════════════════════════════════════════════ */
function openDetailModal(user) {
  const grid = document.getElementById('detail-modal-content');
  const photoHtml = user.photo
    ? `<div class="detail-field" style="grid-column:1/-1;display:flex;justify-content:center;margin-bottom:0.5rem;">
         <img src="${user.photo}" class="detail-photo" alt="Profile photo" />
       </div>`
    : '';

  grid.innerHTML = `
    ${photoHtml}
    <div class="detail-field"><label>User ID</label><span>${escHtml(user.userId)}</span></div>
    <div class="detail-field"><label>Full Name</label><span>${escHtml(user.name)}</span></div>
    <div class="detail-field"><label>Email</label><span>${escHtml(user.email)}</span></div>
    <div class="detail-field"><label>Phone</label><span>${escHtml(user.phone)}</span></div>
    <div class="detail-field"><label>Date of Birth</label><span>${user.dob ? escHtml(formatDOB(user.dob)) : '—'}</span></div>
    <div class="detail-field"><label>Added</label><span>${formatDate(user.createdAt)}</span></div>
    <div class="detail-field" style="grid-column:1/-1"><label>Address</label><span>${escHtml(user.address || '—')}</span></div>
    ${user.updatedAt ? `<div class="detail-field" style="grid-column:1/-1"><label>Last Updated</label><span>${formatDate(user.updatedAt)}</span></div>` : ''}
  `;
  document.getElementById('detail-modal').classList.remove('hidden');
}

document.getElementById('detail-modal-close').addEventListener('click', function () {
  document.getElementById('detail-modal').classList.add('hidden');
});
document.getElementById('detail-modal').addEventListener('click', function (e) {
  if (e.target === this) this.classList.add('hidden');
});

/* ════════════════════════════════════════════
   PROFILE SETTINGS
════════════════════════════════════════════ */
function loadProfile() {
  document.getElementById('pf-name').value  = currentAccount.name;
  document.getElementById('pf-email').value = currentAccount.email;
  clearFormErrors('profile-form');
  clearFormErrors('password-form');
  updatePwStrength('pw-strength-fill', 'pw-strength-label', '');
  const profilePhoto = getAccountPhoto(currentAccount.id);
  if (profilePhoto) {
    applyPhotoToForm('pf', profilePhoto);
  } else {
    clearPhotoInForm('pf');
  }
}

document.getElementById('profile-form').addEventListener('submit', function (e) {
  e.preventDefault();
  clearFormErrors('profile-form');

  const name  = val('pf-name').trim();
  const email = val('pf-email').trim().toLowerCase();

  let valid = true;
  if (!name)              { setErr('pf-name-err', 'Name is required.'); setInvalid('pf-name'); valid = false; }
  if (!email || !validEmail(email)) { setErr('pf-email-err', 'Valid email is required.'); setInvalid('pf-email'); valid = false; }
  if (!valid) return;

  const accounts = getAccounts();
  if (accounts.find(a => a.email === email && a.id !== currentAccount.id)) {
    setErr('pf-email-err', 'That email is already used by another account.');
    return;
  }

  const idx = accounts.findIndex(a => a.id === currentAccount.id);
  if (idx === -1) return;
  accounts[idx].name  = name;
  accounts[idx].email = email;
  saveAccounts(accounts);
  currentAccount = accounts[idx];
  localStorage.setItem(LS.SESSION, JSON.stringify({ id: currentAccount.id }));
  updateSidebarUser();
  showToast('Profile updated successfully!', 'success');
});

document.getElementById('password-form').addEventListener('submit', function (e) {
  e.preventDefault();
  clearFormErrors('password-form');

  const current = val('pw-current');
  const newPw   = val('pw-new');
  const confirm = val('pw-confirm');

  let valid = true;
  if (!current) { setErr('pw-current-err', 'Enter your current password.'); setInvalid('pw-current'); valid = false; }
  else if (current !== currentAccount.password) { setErr('pw-current-err', 'Current password is incorrect.'); setInvalid('pw-current'); valid = false; }
  if (!newPw || newPw.length < 6) { setErr('pw-new-err', 'New password must be at least 6 characters.'); setInvalid('pw-new'); valid = false; }
  if (!confirm) { setErr('pw-confirm-err', 'Please confirm your new password.'); setInvalid('pw-confirm'); valid = false; }
  else if (newPw !== confirm) { setErr('pw-confirm-err', 'Passwords do not match.'); setInvalid('pw-confirm'); valid = false; }
  if (!valid) return;

  const accounts = getAccounts();
  const idx      = accounts.findIndex(a => a.id === currentAccount.id);
  if (idx === -1) return;
  accounts[idx].password = newPw;
  saveAccounts(accounts);
  currentAccount = accounts[idx];
  document.getElementById('password-form').reset();
  updatePwStrength('pw-strength-fill', 'pw-strength-label', '');
  showToast('Password changed successfully!', 'success');
});

/* ════════════════════════════════════════════
   EXPORT / IMPORT / BACKUP
════════════════════════════════════════════ */
function exportCSV() {
  const users = getMyUsers();
  if (users.length === 0) { showToast('No users to export.', 'info'); return; }

  const headers = ['User ID', 'Full Name', 'Email', 'Phone', 'Date of Birth', 'Address', 'Created At', 'Updated At'];
  const rows = users.map(u => [
    u.userId, u.name, u.email, u.phone,
    u.dob || '', u.address || '',
    u.createdAt, u.updatedAt || ''
  ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));

  const csv  = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `nexus-users-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${users.length} user${users.length > 1 ? 's' : ''} to CSV.`, 'success');
}

function importCSV(file) {
  const reader = new FileReader();
  reader.onload = function (e) {
    const lines = e.target.result.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) { showToast('CSV file is empty or has no data rows.', 'error'); return; }

    const header = lines[0].split(',').map(h => h.replace(/"/g, '').trim().toLowerCase());
    const nameIdx  = header.findIndex(h => h.includes('name'));
    const emailIdx = header.findIndex(h => h.includes('email'));
    const phoneIdx = header.findIndex(h => h.includes('phone'));
    const dobIdx   = header.findIndex(h => h.includes('birth') || h.includes('dob'));
    const addrIdx  = header.findIndex(h => h.includes('address'));

    if (nameIdx < 0 || emailIdx < 0 || phoneIdx < 0) {
      showToast('CSV must have Name, Email, and Phone columns.', 'error'); return;
    }

    function parseCSVRow(row) {
      const result = [];
      let cur = ''; let inQ = false;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '"') { inQ = !inQ; }
        else if (ch === ',' && !inQ) { result.push(cur); cur = ''; }
        else { cur += ch; }
      }
      result.push(cur);
      return result;
    }

    const existing = getUsers();
    const existingEmails = new Set(existing.filter(u => u.ownerId === currentAccount.id).map(u => u.email));
    let added = 0, skipped = 0;
    const { min: dobMin, max: dobMax } = getDobLimits();

    lines.slice(1).forEach(line => {
      if (!line.trim()) return;
      const cols = parseCSVRow(line);
      const name  = (cols[nameIdx]  || '').replace(/"/g, '').trim();
      const email = (cols[emailIdx] || '').replace(/"/g, '').trim().toLowerCase();
      const phone = (cols[phoneIdx] || '').replace(/"/g, '').trim();
      const dob   = dobIdx >= 0 ? (cols[dobIdx] || '').replace(/"/g, '').trim() : '';
      const addr  = addrIdx >= 0 ? (cols[addrIdx] || '').replace(/"/g, '').trim() : '';

      if (!name || !email || !validEmail(email) || !phone) { skipped++; return; }
      if (existingEmails.has(email)) { skipped++; return; }
      if (dob && (dob > dobMax || dob < dobMin)) { skipped++; return; }

      existing.push({
        ownerId:   currentAccount.id,
        id:        'usr_' + Date.now().toString(36) + Math.random().toString(36).slice(2),
        userId:    generateUserId(),
        name, email, phone, dob, address: addr,
        photo:     null,
        createdAt: new Date().toISOString(),
        updatedAt: null,
      });
      existingEmails.add(email);
      added++;
    });

    if (added === 0) { showToast(`No new users imported. ${skipped} row(s) skipped.`, 'warning'); return; }
    saveUsers(existing);
    updateNavBadge();
    logActivity('create', `Imported ${added} user(s) from CSV`);
    showToast(`Imported ${added} user${added > 1 ? 's' : ''}. ${skipped ? `${skipped} skipped.` : ''}`, 'success');
    if (currentView === 'view-users') loadUsersTable(1);
    if (currentView === 'dashboard')  loadDashboard();
  };
  reader.readAsText(file);
}

function backupJSON() {
  const users = getMyUsers();
  if (users.length === 0) { showToast('No users to back up.', 'info'); return; }
  const json = JSON.stringify({ exported: new Date().toISOString(), users }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `nexus-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup downloaded.', 'success');
}

/* Wire export/import/backup buttons */
document.getElementById('export-csv-btn').addEventListener('click', exportCSV);
document.getElementById('qa-export-btn').addEventListener('click', exportCSV);
document.getElementById('backup-btn').addEventListener('click', backupJSON);
document.getElementById('import-csv-btn').addEventListener('click', function () {
  document.getElementById('import-csv-input').value = '';
  document.getElementById('import-csv-input').click();
});
document.getElementById('import-csv-input').addEventListener('change', function () {
  if (this.files[0]) importCSV(this.files[0]);
});

/* ════════════════════════════════════════════
   GLOBAL SEARCH
════════════════════════════════════════════ */
const searchInput = document.getElementById('global-search');
const clearSearch = document.getElementById('clear-search');
let   searchTimer = null;

searchInput.addEventListener('input', function () {
  const q = this.value.trim();
  clearSearch.classList.toggle('hidden', q.length === 0);
  clearTimeout(searchTimer);
  if (q.length === 0) { if (currentView === 'search-results') navigateTo('dashboard'); return; }
  searchTimer = setTimeout(() => runSearch(q), 220);
});

clearSearch.addEventListener('click', function () {
  searchInput.value = '';
  clearSearch.classList.add('hidden');
  if (currentView === 'search-results') navigateTo('dashboard');
});

document.getElementById('clear-search-btn-view').addEventListener('click', function () {
  searchInput.value = '';
  clearSearch.classList.add('hidden');
  navigateTo('dashboard');
});

function runSearch(q) {
  const lower = q.toLowerCase();
  const users = getMyUsers().filter(u =>
    u.name.toLowerCase().includes(lower)   ||
    u.email.toLowerCase().includes(lower)  ||
    u.phone.toLowerCase().includes(lower)  ||
    u.userId.toLowerCase().includes(lower) ||
    (u.address && u.address.toLowerCase().includes(lower))
  );

  document.getElementById('search-result-subtitle').textContent =
    `Showing ${users.length} result${users.length !== 1 ? 's' : ''} for "${q}"`;

  const tbody = document.getElementById('search-table-body');
  const empty = document.getElementById('search-empty');
  const table = document.getElementById('search-table');

  if (users.length === 0) {
    table.classList.add('hidden');
    empty.classList.remove('hidden');
  } else {
    table.classList.remove('hidden');
    empty.classList.add('hidden');
    tbody.innerHTML = users.map(u => `
      <tr>
        <td><span class="user-id-cell">${escHtml(u.userId)}</span></td>
        <td>${renderNameWithAvatar(u)}</td>
        <td>${highlightMatch(escHtml(u.email), lower)}</td>
        <td>${highlightMatch(escHtml(u.phone), lower)}</td>
        <td>${escHtml(u.dob ? formatDOB(u.dob) : '—')}</td>
        <td>${formatDate(u.createdAt)}</td>
        <td>
          <div class="table-actions">
            <button class="action-btn view-btn" data-id="${u.id}" title="View">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button class="action-btn edit-btn" data-id="${u.id}" title="Edit">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="action-btn del-btn" data-id="${u.id}" title="Delete">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
            </button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  document.querySelectorAll('.view').forEach(s => s.classList.remove('active'));
  document.getElementById('view-search-results').classList.add('active');
  currentView = 'search-results';
}

function highlightMatch(text, q) {
  if (!q) return text;
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return text.replace(re, '<mark style="background:var(--accent-bg);border-radius:2px;padding:0 1px;color:var(--accent);">$1</mark>');
}

/* ════════════════════════════════════════════
   MOBILE SIDEBAR
════════════════════════════════════════════ */
document.getElementById('hamburger').addEventListener('click', openMobileSidebar);
document.getElementById('sidebar-close').addEventListener('click', closeMobileSidebar);
document.getElementById('sidebar-overlay').addEventListener('click', closeMobileSidebar);

function openMobileSidebar() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('sidebar-overlay').classList.add('active');
  document.body.style.overflow = 'hidden';
}
function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('active');
  document.body.style.overflow = '';
}

/* ════════════════════════════════════════════
   TOAST NOTIFICATIONS
════════════════════════════════════════════ */
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast     = document.createElement('div');
  toast.className = `toast ${type}`;

  const iconMap = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>',
    error:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    info:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>',
  };

  toast.innerHTML = `
    <div class="toast-icon">${iconMap[type] || iconMap.info}</div>
    <span class="toast-text">${escHtml(message)}</span>
  `;

  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('removing');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, 3200);
}

/* ════════════════════════════════════════════
   PAGINATION HELPER
════════════════════════════════════════════ */
function renderPagination(container, current, total, onPage) {
  if (total <= 1) { container.innerHTML = ''; return; }
  let html = '';

  html += `<button class="page-btn" ${current <= 1 ? 'disabled' : ''} data-page="${current - 1}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="15 18 9 12 15 6"/></svg>
  </button>`;

  const pages = [];
  if (total <= 7) {
    for (let i = 1; i <= total; i++) pages.push(i);
  } else {
    pages.push(1);
    if (current > 3) pages.push('…');
    for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
    if (current < total - 2) pages.push('…');
    pages.push(total);
  }

  pages.forEach(p => {
    if (p === '…') {
      html += `<span class="page-btn" style="pointer-events:none;border:none;color:var(--text-secondary)">…</span>`;
    } else {
      html += `<button class="page-btn ${p === current ? 'active' : ''}" data-page="${p}">${p}</button>`;
    }
  });

  html += `<button class="page-btn" ${current >= total ? 'disabled' : ''} data-page="${current + 1}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="9 18 15 12 9 6"/></svg>
  </button>`;

  container.innerHTML = html;
  container.querySelectorAll('.page-btn[data-page]').forEach(btn => {
    btn.addEventListener('click', function () { onPage(parseInt(this.dataset.page, 10)); });
  });
}

/* ════════════════════════════════════════════
   PASSWORD TOGGLE
════════════════════════════════════════════ */
document.addEventListener('click', function (e) {
  const btn = e.target.closest('.toggle-password');
  if (!btn) return;
  const target = document.getElementById(btn.dataset.target);
  if (!target) return;
  const isHidden = target.type === 'password';
  target.type = isHidden ? 'text' : 'password';
  const icon = btn.querySelector('.eye-icon');
  if (!icon) return;
  if (isHidden) {
    icon.innerHTML = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>';
  } else {
    icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
  }
});

/* ════════════════════════════════════════════
   FORM VALIDATION (with improved DOB)
════════════════════════════════════════════ */
function validateUserForm(prefix) {
  clearErrEl(prefix + '-name-err');
  clearErrEl(prefix + '-email-err');
  clearErrEl(prefix + '-phone-err');
  clearErrEl(prefix + '-dob-err');
  clearErrEl(prefix + '-address-err');

  const name    = val(prefix + '-name').trim();
  const email   = val(prefix + '-email').trim();
  const phone   = val(prefix + '-phone').trim();
  const dob     = val(prefix + '-dob');
  const address = val(prefix + '-address').trim();

  let valid = true;

  if (!name)             { setErr(prefix + '-name-err', 'Full name is required.');      setInvalid(prefix + '-name');    valid = false; }
  if (!email)            { setErr(prefix + '-email-err', 'Email address is required.'); setInvalid(prefix + '-email');   valid = false; }
  else if (!validEmail(email)) { setErr(prefix + '-email-err', 'Enter a valid email address.'); setInvalid(prefix + '-email'); valid = false; }
  if (!phone)            { setErr(prefix + '-phone-err', 'Phone number is required.');  setInvalid(prefix + '-phone');   valid = false; }
  if (!validateDob(dob, prefix + '-dob-err')) { setInvalid(prefix + '-dob'); valid = false; }
  if (!address)          { setErr(prefix + '-address-err', 'Address is required.');     setInvalid(prefix + '-address'); valid = false; }

  return valid;
}

/* Live DOB validation */
document.addEventListener('change', function (e) {
  if (e.target.classList.contains('dob-input')) {
    const prefix = e.target.id.startsWith('au') ? 'au' : 'eu';
    clearErrEl(prefix + '-dob-err');
    e.target.classList.remove('invalid');
    if (e.target.value) {
      if (!validateDob(e.target.value, prefix + '-dob-err')) {
        e.target.classList.add('invalid');
      }
    }
  }
});

/* ════════════════════════════════════════════
   KEYBOARD SHORTCUTS
════════════════════════════════════════════ */
document.addEventListener('keydown', function (e) {
  /* Escape closes modals / sidebar */
  if (e.key === 'Escape') {
    document.getElementById('delete-modal').classList.add('hidden');
    document.getElementById('detail-modal').classList.add('hidden');
    document.getElementById('bulk-delete-modal').classList.add('hidden');
    document.getElementById('photo-source-modal').classList.add('hidden');
    closeCamera();
    closeMobileSidebar();
    document.getElementById('shortcuts-hint').classList.add('hidden');
  }

  /* Skip if typing in an input */
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;

  if (e.key === '?') {
    document.getElementById('shortcuts-hint').classList.toggle('hidden');
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    switch (e.key.toLowerCase()) {
      case 'n': e.preventDefault(); if (currentAccount) navigateTo('add-user');   break;
      case 'u': e.preventDefault(); if (currentAccount) navigateTo('view-users'); break;
      case 'e': e.preventDefault(); if (currentAccount) navigateTo('edit-user');  break;
      case 'd': e.preventDefault(); if (currentAccount) navigateTo('dashboard');  break;
      case '/': e.preventDefault();
        if (currentAccount) {
          const si = document.getElementById('global-search');
          si.focus(); si.select();
          openMobileSidebar();
        }
        break;
    }
  }
});

document.getElementById('close-shortcuts-hint').addEventListener('click', function () {
  document.getElementById('shortcuts-hint').classList.add('hidden');
});

/* ════════════════════════════════════════════
   UTILITY FUNCTIONS
════════════════════════════════════════════ */
function val(id) { const el = document.getElementById(id); return el ? el.value : ''; }
function setErr(id, msg) { const el = document.getElementById(id); if (el) el.textContent = msg; }
function clearErrEl(id)  { const el = document.getElementById(id); if (el) el.textContent = ''; }
function setInvalid(id)  { const el = document.getElementById(id); if (el) el.classList.add('invalid'); }

function clearFormErrors(formId) {
  const formEl = document.getElementById(formId);
  if (formEl) {
    formEl.querySelectorAll('.field-error').forEach(el => el.textContent = '');
    formEl.querySelectorAll('.invalid').forEach(el => el.classList.remove('invalid'));
  }
}

document.addEventListener('focus', function (e) {
  if (e.target.tagName === 'INPUT') e.target.classList.remove('invalid');
}, true);

function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }

function escHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  return new Date(isoStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDOB(dobStr) {
  if (!dobStr) return '—';
  const [y, m, d] = dobStr.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${months[parseInt(m, 10) - 1]} ${y}`;
}

function timeAgo(isoStr) {
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7)  return `${days}d ago`;
  return formatDate(isoStr);
}

function findUser(id) {
  return getUsers().find(u => u.id === id && u.ownerId === currentAccount.id) || null;
}

function sortUsers(users, mode) {
  const sorted = [...users];
  switch (mode) {
    case 'name-asc':  sorted.sort((a, b) => a.name.localeCompare(b.name)); break;
    case 'name-desc': sorted.sort((a, b) => b.name.localeCompare(a.name)); break;
    case 'date-asc':  sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)); break;
    case 'date-desc': sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); break;
    case 'id-asc':    sorted.sort((a, b) => a.userId.localeCompare(b.userId)); break;
    default:          sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }
  return sorted;
}

/* ── Render helpers (avatar + name) ── */
function renderNameWithAvatar(u) {
  if (u.photo) {
    return `<img src="${u.photo}" class="table-avatar" alt="" />${escHtml(u.name)}`;
  }
  const color = avatarColor(u.name);
  const initials = u.name ? u.name.charAt(0).toUpperCase() : '?';
  return `<span class="table-avatar-initials" style="background:${color};">${initials}</span>${escHtml(u.name)}`;
}

function renderSelectAvatar(u) {
  if (u.photo) {
    return `<div class="user-select-avatar"><img src="${u.photo}" alt="" /></div>`;
  }
  const color = avatarColor(u.name);
  const initials = u.name ? u.name.charAt(0).toUpperCase() : '?';
  return `<div class="user-select-avatar" style="background:${color};">${initials}</div>`;
}

/* ════════════════════════════════════════════
   BOOT
════════════════════════════════════════════ */
initAuth();
