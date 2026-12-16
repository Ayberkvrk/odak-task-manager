// Eğer uygulama lokalde (Docker vb. ile) çalışıyorsa lokal API'ye, yoksa canlı API'ye istek atsın
const API_URL = window.location.hostname === 'localhost' ? 'http://localhost:4000/api' : 'https://odak-backend.onrender.com/api';

// ─── TOKEN YÖNETİMİ ───────────────────────────────────────────────────────────
function getToken() { return localStorage.getItem('access_token'); }
function setToken(token) { localStorage.setItem('access_token', token); }
async function removeToken() {
    localStorage.removeItem('access_token');
    try { await fetchWithTimeout(API_URL + '/auth/logout', { method: 'POST', credentials: 'include' }, 5000); } catch(e) {}
}

// Timeout desteği olan fetch wrapper — backend uyku modunda sayfa donmasın (60 saniye bekler)
function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal })
        .finally(() => clearTimeout(timer));
}

async function apiFetch(endpoint, options = {}) {
    const token = getToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetchWithTimeout(`${API_URL}${endpoint}`, { ...options, headers, credentials: 'include' }, 60000);
    if (!res.ok) {
        let errStr = await res.text();
        try {
            const errObj = JSON.parse(errStr);
            errStr = errObj.error || errStr;
        } catch(e) {}
        throw new Error(errStr);
    }
    return res.json();
}

// ─── SES EFEKTLERİ ────────────────────────────────────────────────────────────
function playClickSound() {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(400, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.05);
            
            gainNode.gain.setValueAtTime(0.02, ctx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
            
            osc.connect(gainNode);
            gainNode.connect(ctx.destination);
            
            osc.start();
            osc.stop(ctx.currentTime + 0.05);
        }
    } catch(e) {}
}

function playCompleteSound() {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            
            // Profesyonel ve tatmin edici bir onay "ding" sesi
            osc.type = 'sine';
            osc.frequency.setValueAtTime(600, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.1);
            
            gainNode.gain.setValueAtTime(0, ctx.currentTime);
            gainNode.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.02);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
            
            osc.connect(gainNode);
            gainNode.connect(ctx.destination);
            
            osc.start();
            osc.stop(ctx.currentTime + 0.3);
        }
    } catch(e) {}
}

// ─── GLOBAL STATE ─────────────────────────────────────────────────────────────
let currentTasks = [];
let notifiedTasks = new Set();
let authMode = 'login';
let currentFilter = 'all';
let currentUser = null;

// ─── DOM REFERANSLARI ─────────────────────────────────────────────────────────
const authWrapper     = document.getElementById('auth-wrapper');
const dashboardWrapper = document.getElementById('dashboard-wrapper');
const nameGroup       = document.getElementById('name-group');
const nameInput       = document.getElementById('name-input');
const emailInput      = document.getElementById('email-input');
const passwordInput   = document.getElementById('password-input');
const authMessage     = document.getElementById('auth-message');
const taskInput       = document.getElementById('task-input');
const descInput       = document.getElementById('task-desc-input');
const dateInput       = document.getElementById('date-input');
const timeInput       = document.getElementById('time-input');
const reminderOffsetInput = document.getElementById('reminder-offset');
const taskList        = document.getElementById('task-list');
const authActionBtn   = document.getElementById('auth-action-btn');
const tabLogin        = document.getElementById('tab-login');
const tabSignup       = document.getElementById('tab-signup');
const welcomeText     = document.getElementById('welcome-text');
const reminderTrigger = document.getElementById('reminder-trigger');
const reminderOptions = document.getElementById('reminder-options');

// ─── HATA ÇEVİRİSİ ───────────────────────────────────────────────────────────
function translateError(errorMsg) {
    if (!errorMsg) return 'Bilinmeyen bir hata oluştu.';
    if (errorMsg.includes('Invalid login credentials')) return 'E-posta veya şifre hatalı.';
    if (errorMsg.includes('User already registered'))   return 'Bu e-posta adresi zaten sisteme kayıtlı.';
    if (errorMsg.includes('Password should be at least')) return 'Şifreniz en az 6 karakter olmalıdır.';
    if (errorMsg.includes('Email not confirmed'))       return 'Lütfen önce e-postanıza gelen onay linkine tıklayın!';
    if (errorMsg.includes('AbortError') || errorMsg.includes('abort')) return 'Sunucu yanıt vermiyor, lütfen tekrar deneyin.';
    if (errorMsg.includes('Failed to fetch') || errorMsg.includes('NetworkError')) return 'İnternet bağlantısı sorunu, lütfen kontrol edin.';
    return 'Bir hata oluştu: ' + errorMsg;
}

function clearAuthInputs() {
    emailInput.value = '';
    passwordInput.value = '';
    nameInput.value = '';
    authMessage.innerText = '';
}

// ─── AUTH FORM — ENTER TUŞU ───────────────────────────────────────────────────
const handleEnterPress = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); authActionBtn.click(); }
};
emailInput.addEventListener('keydown', handleEnterPress);
passwordInput.addEventListener('keydown', handleEnterPress);
nameInput.addEventListener('keydown', handleEnterPress);

// ─── SEKME GEÇİŞLERİ (Giriş / Kayıt) ────────────────────────────────────────
tabLogin.addEventListener('click', () => {
    authMode = 'login';
    tabLogin.className = 'py-2.5 px-4 text-center bg-ink text-white hover:bg-neutral-800 transition-colors border-r border-ink';
    tabSignup.className = 'py-2.5 px-4 text-center bg-white text-neutral-500 hover:bg-neutral-100 hover:text-ink transition-colors';
    nameGroup.style.display = 'none';
    authActionBtn.innerText = 'Giriş Yap';
    clearAuthInputs();
});

tabSignup.addEventListener('click', () => {
    authMode = 'signup';
    tabSignup.className = 'py-2.5 px-4 text-center bg-ink text-white hover:bg-neutral-800 transition-colors border-l border-ink';
    tabLogin.className = 'py-2.5 px-4 text-center bg-white text-neutral-500 hover:bg-neutral-100 hover:text-ink transition-colors border-r border-ink';
    nameGroup.style.display = 'block';
    authActionBtn.innerText = 'Kayıt Ol';
    clearAuthInputs();

    // Init flatpickr for birth date if not initialized
    const birthInput = document.getElementById('birth-input');
    if (birthInput && !birthInput._flatpickr) {
        flatpickr(birthInput, {
            locale: "tr",
            dateFormat: "d/m/Y",
            disableMobile: "true", // Telefonlarda da profesyonel picker açılsın
            maxDate: "today"
        });
    }
});

// ─── GİRİŞ / KAYIT İŞLEMİ ────────────────────────────────────────────────────
authActionBtn.addEventListener('click', async () => {
    const email    = emailInput.value.trim();
    const password = passwordInput.value;
    const fullName = nameInput.value.trim();
    
    // YENİ EKLENEN KAYIT BİLGİLERİ (Sadece Signup için toplanıyor)
    const birthInput = document.getElementById('birth-input');
    const birthDate  = birthInput ? birthInput.value : '';

    authMessage.style.color = '#ef4444';
    authMessage.innerText = '';

    if (!email || !password) {
        authMessage.innerText = 'Lütfen e-posta ve parola alanlarını doldurun.';
        return;
    }

    const originalText = authActionBtn.innerText;
    authActionBtn.innerText = 'Lütfen bekleyin...';
    authActionBtn.disabled = true;

    if (authMode === 'login') {
        try {
            const res = await fetchWithTimeout(`${API_URL}/auth/login`, {
                credentials: 'include',
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            }, 60000);
            const data = await res.json();
            if (!res.ok) {
                authMessage.innerText = translateError(data.error || '');
            } else {
                setToken(data.session.access_token);
                clearAuthInputs();
                checkUser();
            }
        } catch(err) {
            authMessage.innerText = err.name === 'AbortError'
                ? 'Sunucu yanıt vermiyor, lütfen tekrar deneyin.'
                : 'Bağlantı hatası. İnternet bağlantınızı kontrol edin.';
        }
    } else {
        if (!fullName) {
            authActionBtn.innerText = originalText;
            authActionBtn.disabled = false;
            authMessage.innerText = 'Lütfen isminizi girin.';
            return;
        }
        try {
            const res = await fetchWithTimeout(`${API_URL}/auth/signup`, {
                credentials: 'include',
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, fullName, birthDate })
            }, 60000);
            const data = await res.json();
            if (!res.ok) {
                authMessage.innerText = translateError(data.error || '');
            } else {
                authMessage.style.color = '#10b981';
                authMessage.innerText = 'Kayıt başarılı! Lütfen e-postanıza gelen onay linkine tıklayın.';
                emailInput.value = '';
                passwordInput.value = '';
                nameInput.value = '';
                if (birthInput && birthInput._flatpickr) birthInput._flatpickr.clear();
            }
        } catch(err) {
            authMessage.innerText = err.name === 'AbortError'
                ? 'Sunucu yanıt vermiyor, lütfen tekrar deneyin.'
                : 'Bağlantı hatası. İnternet bağlantınızı kontrol edin.';
        }
    }

    authActionBtn.innerText = originalText;
    authActionBtn.disabled = false;
});

// ─── ÇIKIŞ ────────────────────────────────────────────────────────────────────
const logoutBtn = document.getElementById('logout-btn');
if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
        dashboardWrapper.style.display = 'none';
        authWrapper.style.display = 'flex';
        clearAuthInputs();
        await removeToken();
        currentUser = null;
        currentTasks = [];
    });
}

// ─── KULLANICI KONTROLÜ ───────────────────────────────────────────────────────
// Sayfa yüklenince ekranda spinner göster, backend uyku modunda olabilir
async function checkUser() {
    const token = getToken();
    if (!token) {
        showAuth();
        return;
    }

    // Yükleniyor göster (login ekranı görünür kalsın ama butonlar devre dışı)
    authActionBtn.disabled = true;
    authMessage.style.color = '#888';
    authMessage.innerText = 'Oturum kontrol ediliyor...';

    try {
        const res = await fetchWithTimeout(`${API_URL}/auth/user`, {
            headers: { 'Authorization': `Bearer ${token}` },
            credentials: 'include'
        }, 60000);

        if (!res.ok) {
            removeToken();
            currentUser = null;
            showAuth();
            return;
        }
        const data = await res.json();
        currentUser = data.user;
        showDashboard();
    } catch(err) {
        // Timeout ya da network hatası — token'i silme, tekrar dene butonu sun
        removeBootScreen();
        authWrapper.style.display = 'flex';
        dashboardWrapper.style.display = 'none';
        authMessage.style.color = '#ef4444';
        authMessage.innerText = 'Sunucuya bağlanılamadı. Lütfen sayfayı yenileyin.';
        // Token'i silmiyoruz — kullanıcı yenilediğinde tekrar denensin
    }

    authActionBtn.disabled = false;
    if (authMessage.innerText === 'Oturum kontrol ediliyor...') authMessage.innerText = '';
}

function removeBootScreen() {
    const bs = document.getElementById('boot-screen');
    if (bs) {
        bs.style.opacity = '0';
        setTimeout(() => bs.remove(), 300);
    }
}

function showAuth() {
    removeBootScreen();
    authWrapper.style.display = 'flex';
    dashboardWrapper.style.display = 'none';
    authActionBtn.disabled = false;
    authMessage.innerText = '';
}

function showDashboard() {
    removeBootScreen();
    authWrapper.style.display = 'none';
    dashboardWrapper.style.display = 'flex';

    if (!currentUser) return;
    let displayName = currentUser.email ? currentUser.email.split('@')[0] : 'Kullanıcı';
    if (currentUser.user_metadata?.full_name) displayName = currentUser.user_metadata.full_name;

    if (welcomeText) welcomeText.innerText = displayName;

    const avatarEl = document.querySelector('.user-avatar');
    if (avatarEl && displayName.length > 0) avatarEl.innerText = displayName.charAt(0).toUpperCase();

    const settingsName   = document.getElementById('settings-name');
    const settingsEmail  = document.getElementById('settings-email');
    const settingsAvatar = document.getElementById('settings-avatar-letter');
    if (settingsName)   settingsName.innerText   = displayName;
    if (settingsEmail)  settingsEmail.innerText  = currentUser.email || '';
    if (settingsAvatar && displayName.length > 0) settingsAvatar.innerText = displayName.charAt(0).toUpperCase();

    fetchTasks();
}

// ─── KATEGORİ RENKLERİ (cat-btn) ─────────────────────────────────────────────
const categoryValue = document.getElementById('category-value');
document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', function() {
        const isPro = currentUser?.user_metadata?.plan_type === 'pro';
        const val = this.getAttribute('data-val');
        
        // Eğer PRO değilse ve renkli kategori seçmeye çalışıyorsa (boş olan varsayılan hariç)
        if (!isPro && val !== '') {
            showToast('Özel renkler ve kategoriler sadece PRO üyeler içindir! Yükseltmek için menüden "ÜYELİK & PLANLAR" sekmesine gidin.', 'error');
            return;
        }
        
        document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
        this.classList.add('selected');
        if (categoryValue) categoryValue.value = val;
    });
});

// ─── GÖREV EKLEME ─────────────────────────────────────────────────────────────
const addTaskBtn = document.getElementById('add-task-btn');
if (addTaskBtn) {
    addTaskBtn.addEventListener('click', async () => {
        let task    = taskInput.value.trim();
        const desc  = descInput ? descInput.value.trim() : '';
        const dateVal  = dateInput ? dateInput.value : '';
        const timeVal  = timeInput ? timeInput.value : '';
        const offsetVal = reminderOffsetInput ? reminderOffsetInput.value : '0';
        const catVal   = categoryValue ? categoryValue.value : '';

        playClickSound();

        if (!task) { showToast('Lütfen bir görev adı yazın!', 'error'); return; }
        if (!dateVal && timeVal) { showToast('Sadece saat giremezsiniz, lütfen bir tarih de seçin.', 'error'); return; }
        
        if (desc) {
            task = `${task} ||| ${desc}`;
        }

        // Kategori etiketi ekle
        if (catVal) task = `[${catVal}] ` + task;

        let dueString      = null;
        let reminderString = null;

        if (dateVal) {
            const exactDate = new Date(`${dateVal}T${timeVal || '09:00'}`);
            dueString = exactDate.toISOString();
            
            // Eğer yeni tasarımda hatırlatıcı süresi (offset) seçme alanı yoksa 
            // varsayılan olarak görev saati geldiğinde hatırlat diyoruz.
            const remDate = new Date(exactDate);
            if (offsetVal === '15m') remDate.setMinutes(remDate.getMinutes() - 15);
            else if (offsetVal === '1h')  remDate.setHours(remDate.getHours() - 1);
            else if (offsetVal === '1d')  remDate.setDate(remDate.getDate() - 1);
            
            reminderString = remDate.toISOString();
        }

        // Optimistic UI
        const tempId = Date.now();
        currentTasks.unshift({ id: tempId, task_name: task, due_date: dueString, reminder_time: reminderString, task_status: 'Bekliyor' });
        renderTasks();

        addTaskBtn.disabled = true;
        let error = false;
        try {
            await apiFetch('/todos', {
                method: 'POST',
                body: JSON.stringify({ task_name: task, due_date: dueString, reminder_time: reminderString, task_status: 'Bekliyor' })
            });
        } catch(err) {
            error = true;
            currentTasks = currentTasks.filter(t => t.id !== tempId);
            renderTasks();
            showToast('Görev eklenemedi: ' + (err.message || 'Bağlantı hatası'), 'error');
        }
        addTaskBtn.disabled = false;

        if (!error) {
            taskInput.value = '';
            if (dateInput && dateInput._flatpickr) dateInput._flatpickr.clear();
            if (timeInput) timeInput.value = '';
            if (reminderOffsetInput) reminderOffsetInput.value = '0';
            // Kategoriyi Mavi'ye (varsayılan) sıfırla
            if (categoryValue) {
                categoryValue.value = 'Mavi';
                document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
                const defaultBtn = document.querySelector('.cat-btn[data-val="Mavi"]');
                if (defaultBtn) defaultBtn.classList.add('selected');
            }
            fetchTasks();
        }
    });
}

const handleTaskEnter = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); if (addTaskBtn) addTaskBtn.click(); }
};
if (taskInput) taskInput.addEventListener('keydown', handleTaskEnter);
if (timeInput) timeInput.addEventListener('keydown', handleTaskEnter);

// ─── SİDEBAR SEKME FİLTRELEME ────────────────────────────────────────────────
document.querySelectorAll('.sidebar-nav .task-tab').forEach(tab => {
    tab.addEventListener('click', function() {
        document.querySelectorAll('.sidebar-nav .task-tab').forEach(t => t.classList.remove('active-tab'));
        this.classList.add('active-tab');
        currentFilter = this.getAttribute('data-filter');

        playClickSound();

        // ─── GİRDİLERİ TEMİZLE ───
        const taskInput = document.getElementById('task-input');
        const descInput = document.getElementById('task-desc-input');
        const timeInput = document.getElementById('time-input');
        const dateInput = document.getElementById('date-input');

        if (taskInput) taskInput.value = '';
        if (descInput) descInput.value = '';
        if (timeInput) timeInput.value = '';
        if (dateInput && dateInput._flatpickr) dateInput._flatpickr.clear();

        const headerTitle      = document.querySelector('header h3');
        const headerDesc       = document.querySelector('header p#date-display');
        const addTaskBox       = document.querySelector('.add-task-box');
        const taskListContainer = document.querySelector('.task-list-container');
        const settingsContainer = document.getElementById('settings-container');
        const pricingContainer  = document.getElementById('pricing-container');

        if (taskListContainer) taskListContainer.style.display = 'flex';
        if (settingsContainer) settingsContainer.style.display = 'none';
        if (pricingContainer) pricingContainer.style.display = 'none';

        const titles = {
            all:       ['Kayıt Panosu',       'Görevlerinizi profesyonelce yönetin.'],
            pending:   ['Bekleyen Görevler',   'Henüz tamamlanmamış görevleriniz.'],
            overdue:   ['Gecikenler',          'Son tarih geçmiş görevleriniz.'],
            completed: ['Tamamlananlar',       'Başarıyla tamamlanan görevleriniz.'],
        };

        if (currentFilter.startsWith('color:')) {
            const colorNames = { blue: 'Mavi', purple: 'Mor', red: 'Kırmızı', green: 'Yeşil', yellow: 'Sarı', pink: 'Pembe' };
            const colorKey = currentFilter.split(':')[1];
            if (headerTitle) headerTitle.innerText = (colorNames[colorKey] || 'Kategori') + ' Görevler';
            if (headerDesc) headerDesc.innerText = '';
            if (addTaskBox) addTaskBox.style.display = 'none';
        } else {
            const [title, desc] = titles[currentFilter] || ['Görevler', ''];
            if (headerTitle) headerTitle.innerText = title;
            if (headerDesc) headerDesc.innerText = desc;
            if (addTaskBox) addTaskBox.style.display = currentFilter === 'all' ? 'block' : 'none';
        }

        renderTasks();
    });
});

// ─── PRICING TOGGLE ───────────────────────────────────────────────────────────
const navPricingBtn = document.getElementById('nav-pricing-btn');
if (navPricingBtn) {
    navPricingBtn.addEventListener('click', () => {
        const taskListContainer = document.querySelector('.task-list-container');
        const settingsContainer = document.getElementById('settings-container');
        const pricingContainer  = document.getElementById('pricing-container');
        const headerTitle      = document.querySelector('header h3');
        const headerDesc       = document.querySelector('header p#date-display');
        const addTaskBox       = document.querySelector('.add-task-box');

        if (taskListContainer) taskListContainer.style.display = 'none';
        if (settingsContainer) settingsContainer.style.display = 'none';
        if (pricingContainer) pricingContainer.style.display = 'flex';
        if (addTaskBox) addTaskBox.style.display = 'none';

        if (headerTitle) headerTitle.innerText = 'ÜYELİK & PLANLAR';
        if (headerDesc) headerDesc.innerText = 'ABONELİK SEÇENEKLERİ';
        
        document.querySelectorAll('.sidebar-nav .task-tab').forEach(t => t.classList.remove('active-tab'));
        if (typeof closeSidebar === 'function' && window.innerWidth <= 1024) closeSidebar();
        playClickSound();
    });
}

// ─── KATEGORİLER TOGGLE ───────────────────────────────────────────────────────
const categoryToggle = document.getElementById('category-toggle');
const categoryList   = document.getElementById('category-list');
if (categoryToggle && categoryList) {
    categoryToggle.addEventListener('click', () => {
        categoryToggle.classList.toggle('open');
        categoryList.classList.toggle('open');
    });
}

// ─── GÖREV GETİRME ────────────────────────────────────────────────────────────
async function fetchTasks() {
    try {
        if (taskList) {
            taskList.innerHTML = Array(3).fill(0).map(() => `
                <li class="px-5 py-4 flex items-center gap-4 bg-white border-b border-ink">
                    <div class="w-5 h-5 border-2 border-dashed border-neutral-300"></div>
                    <div class="flex-1 space-y-2">
                        <div class="h-3 bg-neutral-200 w-3/4 animate-pulse"></div>
                        <div class="h-2 bg-neutral-100 w-1/4 animate-pulse"></div>
                    </div>
                </li>
            `).join('');
        }
        const todos = await apiFetch('/todos');
        currentTasks = todos;
        renderTasks();
    } catch(err) {
        if (taskList) taskList.innerHTML = `<li style="text-align:center;color:#888;padding:30px;background:none;">Görevler yüklenemedi. Lütfen sayfayı yenileyin.</li>`;
    }
}

// ─── GÖREV RENDER ─────────────────────────────────────────────────────────────
function getCatStyle(taskCategory, displayTaskName) {
    // Kategori adına göre renk belirle (task_name'deki [Mavi], [Mor] vb.)
    const cat = taskCategory.toLowerCase();
    const txt = displayTaskName.toLowerCase();

    if (cat === 'kırmızı' || txt.includes('acil'))   return { colorClass: 'text-red-400 bg-red-500/10 border border-red-500/20',      dotClass: 'bg-red-400',      label: taskCategory || 'Kırmızı' };
    if (cat === 'yeşil'   || txt.includes('proje'))  return { colorClass: 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20', dotClass: 'bg-emerald-400', label: taskCategory || 'Yeşil' };
    if (cat === 'mor'     || txt.includes('kişisel'))return { colorClass: 'text-purple-400 bg-purple-500/10 border border-purple-500/20',  dotClass: 'bg-purple-400',  label: taskCategory || 'Mor' };
    if (cat === 'mavi')                              return { colorClass: 'text-blue-400 bg-blue-500/10 border border-blue-500/20',        dotClass: 'bg-blue-400',    label: taskCategory || 'Mavi' };
    if (cat === 'sarı')                              return { colorClass: 'text-yellow-500 bg-yellow-500/10 border border-yellow-500/20',  dotClass: 'bg-yellow-400',  label: taskCategory || 'Sarı' };
    if (cat === 'pembe')                             return { colorClass: 'text-pink-500 bg-pink-500/10 border border-pink-500/20',        dotClass: 'bg-pink-400',    label: taskCategory || 'Pembe' };
    // Eski kategori isimleri (eski kayıtlar için uyumluluk)
    if (txt.includes('işi'))    return { colorClass: 'text-blue-400 bg-blue-500/10 border border-blue-500/20',        dotClass: 'bg-blue-400',    label: 'İşi' };
    if (txt.includes('acil'))   return { colorClass: 'text-red-400 bg-red-500/10 border border-red-500/20',           dotClass: 'bg-red-400',     label: 'Acil' };
    if (txt.includes('proje'))  return { colorClass: 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20', dotClass: 'bg-emerald-400', label: 'Proje' };
    if (txt.includes('kişisel'))return { colorClass: 'text-purple-400 bg-purple-500/10 border border-purple-500/20',  dotClass: 'bg-purple-400',  label: 'Kişisel' };
    return { colorClass: 'text-slate-400 bg-slate-700/50 border border-slate-600/30', dotClass: 'bg-slate-500', label: 'Genel' };
}

function renderTasks() {
    if (!taskList) return;
    taskList.innerHTML = '';
    const now = new Date();

    // ─── ÖZEL SIRALAMA (DRAG & DROP) ───
    let savedOrder = [];
    try { savedOrder = JSON.parse(localStorage.getItem('task_order')) || []; } catch(e){}
    
    // Sort logic: if ID is in savedOrder, sort by index. Else append to the end.
    let sortedTasks = [...currentTasks].sort((a, b) => {
        const idxA = savedOrder.indexOf(a.id);
        const idxB = savedOrder.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return 0; // fallback to default created_at
    });

    const filteredTasks = sortedTasks.filter(todo => {
        const targetDate = todo.due_date ? new Date(todo.due_date) : null;
        const isOverdue  = targetDate && targetDate < now && todo.task_status === 'Bekliyor';
        const isCompleted = todo.task_status === 'Tamamlandı';

        if (currentFilter === 'all')       return true;
        if (currentFilter === 'pending')   return todo.task_status === 'Bekliyor' && !isOverdue;
        if (currentFilter === 'overdue')   return isOverdue;
        if (currentFilter === 'completed') return isCompleted;

        if (currentFilter.startsWith('color:')) {
            const filterColor = currentFilter.split(':')[1];
            const catMatch2 = todo.task_name.match(/^\[(.*?)\]\s/);
            const taskCat   = catMatch2 ? catMatch2[1].toLowerCase() : '';
            const fullText  = todo.task_name.toLowerCase();
            if (filterColor === 'blue'   && (taskCat === 'mavi'    || fullText.includes('mavi')))    return true;
            if (filterColor === 'purple' && (taskCat === 'mor'     || fullText.includes('mor')))     return true;
            if (filterColor === 'red'    && (taskCat === 'kırmızı' || fullText.includes('kırmızı'))) return true;
            if (filterColor === 'green'  && (taskCat === 'yeşil'   || fullText.includes('yeşil')))   return true;
            return false;
        }
        return false;
    });

    if (filteredTasks.length === 0) {
        taskList.innerHTML = `
          <li style="border:none;padding:60px 20px;" class="flex flex-col items-center justify-center gap-4 flex-1">
            <div class="w-16 h-16 border-2 border-dashed border-gray-300 flex items-center justify-center font-mono text-xs text-gray-400 font-bold">NULL</div>
            <div class="font-mono text-xs font-bold uppercase tracking-widest text-gray-800">Kayıt Bulunamadı</div>
            <p class="font-mono text-[11px] text-gray-400 uppercase tracking-wide text-center max-w-xs">Bu kategoride henüz görev yok. Yeni direktif ekleyin.</p>
          </li>`;
        return;
    }

    filteredTasks.forEach(todo => {
        const li = document.createElement('li');
        const targetDate    = todo.due_date || todo.reminder_time;
        const dateStr       = targetDate ? new Date(targetDate).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Tarih Yok';
        const targetDateObj = targetDate ? new Date(targetDate) : null;
        let displayStatus   = todo.task_status;

        const isCompleted = todo.task_status === 'Tamamlandı';
        const isOverdueTask = !isCompleted && targetDateObj && targetDateObj < now;

        li.className = 'task-item group flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-white hover:bg-gray-50 transition-colors border-l-4 border-transparent';
        li.setAttribute('draggable', 'true');
        li.setAttribute('data-id', todo.id);

        if (isOverdueTask) {
            li.style.borderLeft = '4px solid #dc2626';
        }

        let displayTaskName = todo.task_name;
        let taskCategory    = 'Genel';
        
        let taskDesc = '';
        if (displayTaskName.includes(' ||| ')) {
            const parts = displayTaskName.split(' ||| ');
            displayTaskName = parts[0];
            taskDesc = parts.slice(1).join(' ||| ');
        }

        const catMatch = displayTaskName.match(/^\[(.*?)\]\s(.*)/);
        if (catMatch && !catMatch[1].startsWith('#')) {
            taskCategory    = catMatch[1];
            displayTaskName = catMatch[2];
        } else {
            const colorMatch = displayTaskName.match(/^(?:\[#([0-9a-fA-F]{6})\]\s|#([0-9a-fA-F]{6}))(.*)/);
            if (colorMatch) displayTaskName = colorMatch[3];
        }

        const { colorClass, dotClass, label } = getCatStyle(taskCategory, displayTaskName);

        li.innerHTML = `
          <div class="flex items-start sm:items-center gap-3 min-w-0 flex-1 w-full">
            <div class="cursor-grab text-neutral-400 hover:text-ink transition-colors flex-shrink-0 drag-handle mt-1 sm:mt-0" style="width:20px; display:flex; flex-direction:column; gap:3px; padding:4px;" title="Önceliği Değiştir (Sürükle)">
              <div class="w-full h-0.5 bg-current"></div>
              <div class="w-full h-0.5 bg-current"></div>
              <div class="w-full h-0.5 bg-current"></div>
            </div>
            <button onclick="toggleTask(${todo.id}, '${todo.task_status}')"
              class="complete-btn flex-shrink-0 w-6 h-6 border-2 border-ink flex items-center justify-center transition-all duration-150 mt-0.5 sm:mt-0"
              style="${isCompleted ? 'background:#0A0A0A;' : 'background:#fff;'}"
            >
              <span style="font-size:14px; color:#fff; display:${isCompleted ? 'block' : 'none'}; pointer-events:none; font-weight:700;">✓</span>
            </button>
            <div class="flex flex-col min-w-0 gap-1.5 flex-1">
              <span class="font-mono text-sm font-bold uppercase tracking-wide truncate whitespace-normal sm:whitespace-nowrap ${isCompleted ? 'line-through text-gray-400' : 'text-ink'}">${displayTaskName}</span>
              ${taskDesc ? `<span class="font-mono text-[10px] text-neutral-500 uppercase tracking-wide truncate whitespace-normal sm:whitespace-nowrap -mt-0.5 mb-1">${taskDesc}</span>` : ''}
              <div class="flex items-center flex-wrap gap-2 mt-1 sm:mt-0">
                <span class="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest border px-2 py-0.5 ${colorClass}">
                  <span class="w-1.5 h-1.5 inline-block ${dotClass}"></span>
                  ${label}
                </span>
                <span class="font-mono text-[10px] text-neutral-500 uppercase">${dateStr}</span>
                ${isOverdueTask ? '<span class="font-mono text-[10px] font-bold text-red-600 border border-red-600 px-2 py-0.5 uppercase bg-red-50">// GECİKTİ</span>' : ''}
                ${isCompleted ? '<span class="font-mono text-[10px] font-bold text-emerald-700 border border-emerald-600 px-2 py-0.5 uppercase bg-emerald-50">// TAMAMLANDI</span>' : ''}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-2 w-full sm:w-auto sm:flex-shrink-0 mt-2 sm:mt-0 pt-3 sm:pt-0 border-t border-dashed border-ink sm:border-none">
            <button onclick="openEditTask(${todo.id})" class="flex-1 sm:flex-none px-3 py-1.5 sm:py-1 border-2 border-ink bg-white hover:bg-ink hover:text-white flex items-center justify-center transition-colors font-mono text-[10px] font-bold uppercase tracking-widest text-ink">
              ✎ DÜZENLE
            </button>
            <button onclick="deleteTask(${todo.id})" class="delete-btn flex-1 sm:flex-none px-3 py-1.5 sm:py-1 border-2 border-ink bg-white hover:bg-red-600 hover:text-white hover:border-red-600 flex items-center justify-center transition-colors font-mono text-[10px] font-bold uppercase tracking-widest text-ink">
              ✕ SİL
            </button>
          </div>
        `;
        taskList.appendChild(li);
    });

    setupDragAndDrop();
}

// ─── DRAG & DROP İŞLEMLERİ ────────────────────────────────────────────────────
function setupDragAndDrop() {
    const items = document.querySelectorAll('.task-item');
    let draggedItem = null;

    items.forEach(item => {
        item.addEventListener('dragstart', function(e) {
            if (e.target.closest('.complete-btn') || e.target.closest('.delete-btn')) {
                e.preventDefault();
                return;
            }
            draggedItem = this;
            setTimeout(() => this.style.opacity = '0.5', 0);
            e.dataTransfer.effectAllowed = 'move';
        });

        item.addEventListener('dragend', function() {
            setTimeout(() => {
                if (this) this.style.opacity = '1';
                draggedItem = null;
                saveNewOrder();
            }, 0);
        });

        item.addEventListener('dragover', function(e) {
            e.preventDefault();
            const bounding = this.getBoundingClientRect();
            const offset = bounding.y + (bounding.height / 2);
            if (e.clientY - offset > 0) {
                this.style.borderBottom = '4px solid #0044FF';
                this.style.borderTop = '';
            } else {
                this.style.borderTop = '4px solid #0044FF';
                this.style.borderBottom = '';
            }
        });

        item.addEventListener('dragleave', function() {
            this.style.borderTop = '';
            this.style.borderBottom = '';
        });

        item.addEventListener('drop', function(e) {
            e.preventDefault();
            this.style.borderTop = '';
            this.style.borderBottom = '';
            
            if (draggedItem && this !== draggedItem) {
                const bounding = this.getBoundingClientRect();
                const offset = bounding.y + (bounding.height / 2);
                if (e.clientY - offset > 0) {
                    this.parentNode.insertBefore(draggedItem, this.nextSibling);
                } else {
                    this.parentNode.insertBefore(draggedItem, this);
                }
            }
        });
    });
}

function saveNewOrder() {
    const items = document.querySelectorAll('.task-item');
    const newOrder = [];
    items.forEach(item => {
        newOrder.push(parseInt(item.getAttribute('data-id')));
    });
    localStorage.setItem('task_order', JSON.stringify(newOrder));
}

// ─── SİLME ONAY MODALI ────────────────────────────────────────────────────────
let taskToDelete = null;
const confirmModal = document.getElementById('confirm-modal');
const btnCancel    = document.getElementById('confirm-cancel-btn');
const btnDelete    = document.getElementById('confirm-delete-btn');

window.deleteTask = (id) => {
    taskToDelete = id;
    if (confirmModal) confirmModal.classList.remove('d-none');
};

if (btnCancel) {
    btnCancel.addEventListener('click', () => {
        taskToDelete = null;
        if (confirmModal) confirmModal.classList.add('d-none');
    });
}

if (btnDelete) {
    btnDelete.addEventListener('click', async () => {
        if (!taskToDelete) return;
        const id = taskToDelete;
        taskToDelete = null;
        if (confirmModal) confirmModal.classList.add('d-none');

        const backup = [...currentTasks];
        currentTasks = currentTasks.filter(t => t.id !== id);
        renderTasks();

        // Çöp / Silme ses efekti (Dijital Tok Ses)
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) {
                const ctx = new AudioContext();
                const osc = ctx.createOscillator();
                const gainNode = ctx.createGain();
                
                osc.type = 'square';
                osc.frequency.setValueAtTime(150, ctx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.15);
                
                gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
                gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
                
                osc.connect(gainNode);
                gainNode.connect(ctx.destination);
                
                osc.start();
                osc.stop(ctx.currentTime + 0.15);
            }
        } catch(e) {}

        try {
            await apiFetch(`/todos/${id}`, { method: 'DELETE' });
            fetchTasks();
        } catch(err) {
            currentTasks = backup;
            renderTasks();
            showToast('Görev silinemedi: Bağlantı hatası', 'error');
        }
    });
}

// ─── GÖREV DURUMU DEĞİŞTİRME ─────────────────────────────────────────────────
window.toggleTask = async (id, currentStatus) => {
    const newStatus = currentStatus === 'Bekliyor' ? 'Tamamlandı' : 'Bekliyor';
    if (newStatus === 'Tamamlandı') playCompleteSound();
    
    const tIndex = currentTasks.findIndex(t => t.id === id);
    if (tIndex > -1) { currentTasks[tIndex].task_status = newStatus; renderTasks(); }

    try {
        await apiFetch(`/todos/${id}`, { method: 'PUT', body: JSON.stringify({ task_status: newStatus }) });
        fetchTasks();
    } catch(err) {
        if (tIndex > -1) { currentTasks[tIndex].task_status = currentStatus; renderTasks(); }
        showToast('Durum güncellenemedi: Bağlantı hatası', 'error');
    }
};

// ─── BİLDİRİM İZNİ ───────────────────────────────────────────────────────────
const reqNotifBtn = document.getElementById('request-notification-btn');
if (reqNotifBtn) {
    reqNotifBtn.addEventListener('click', () => {
        if ('Notification' in window) {
            Notification.requestPermission().then(permission => {
                if (permission === 'granted') {
                    showToast('Bildirimlere izin verildi!', 'success');
                    reqNotifBtn.innerText = 'İzin Verildi';
                    reqNotifBtn.disabled  = true;
                }
            });
        }
    });
}

// ─── CUSTOM REMINDER MODAL ───────────────────────────────────────────────────
function showReminderModal(taskName) {
    const modal = document.getElementById('reminder-modal');
    const taskNameEl = document.getElementById('reminder-task-name');
    const box = document.getElementById('reminder-modal-box');
    if (!modal || !taskNameEl) return;
    
    taskNameEl.innerText = taskName;
    modal.classList.remove('d-none');
    
    // Animate in
    requestAnimationFrame(() => {
        box.style.transform = 'scale(1)';
    });
    
    // Eski bildirim sesi (MP3)
    try {
        const beep = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
        beep.play().then(() => {
            beep.onended = () => { beep.src = ''; };
        }).catch(e => console.log("Ses otomatik oynatılamadı:", e));
    } catch(e) {}
}

function hideReminderModal() {
    const modal = document.getElementById('reminder-modal');
    const box = document.getElementById('reminder-modal-box');
    if (!modal) return;
    box.style.transform = 'scale(0.95)';
    setTimeout(() => {
        modal.classList.add('d-none');
    }, 150);
}

const remCloseBtn = document.getElementById('reminder-close-btn');
const remCloseX = document.getElementById('reminder-close-x');
if (remCloseBtn) remCloseBtn.addEventListener('click', hideReminderModal);
if (remCloseX) remCloseX.addEventListener('click', hideReminderModal);

// ─── TOAST BİLDİRİMLERİ ──────────────────────────────────────────────────────
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const bgColor = type === 'error' ? '#dc2626' : '#0A0A0A';
    const prefix  = type === 'error' ? '// HATA' : '// TAMAM';
    toast.style.cssText = `
        display:flex; align-items:center; gap:12px;
        background:${bgColor}; color:#fff;
        font-family:'Space Mono',monospace; font-size:11px; font-weight:700;
        text-transform:uppercase; letter-spacing:0.08em;
        padding:12px 20px; border:2px solid #0A0A0A;
        box-shadow:4px 4px 0 0 rgba(0,0,0,0.4);
        opacity:0; transform:translateY(8px);
        transition:all 0.2s ease; min-width:240px;
        border-radius:0;
    `;
    toast.innerHTML = `<span style="opacity:0.6;">${prefix}</span><span>${message}</span>`;
    container.appendChild(toast);
    requestAnimationFrame(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateY(0)';
    });
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        setTimeout(() => toast.remove(), 200);
    }, 3000);
}

// (eski showModernNotification uyumluluğu için)
function showModernNotification(message) { showToast(message, 'success'); }

// ─── İSİM DÜZENLEME ──────────────────────────────────────────────────────────
const editNameBtn = document.getElementById('edit-name-btn');
if (editNameBtn) {
    editNameBtn.addEventListener('click', async () => {
        if (!currentUser) return;
        const newName = prompt('Yeni isminizi girin:', currentUser.user_metadata?.full_name || '');
        if (newName && newName.trim() !== '') {
            try {
                const data = await apiFetch('/auth/user', { method: 'PUT', body: JSON.stringify({ fullName: newName.trim() }) });
                currentUser = data.user;
                const el = document.getElementById('welcome-text');
                if (el) el.innerText = newName.trim();
                const initial = newName.trim().charAt(0).toUpperCase();
                document.querySelectorAll('.user-avatar').forEach(el => el.innerText = initial);
                const sa = document.getElementById('settings-avatar-letter');
                const sn = document.getElementById('settings-name');
                if (sa) sa.innerText = initial;
                if (sn) sn.innerText = newName.trim();
                showToast('İsminiz başarıyla güncellendi.');
            } catch(err) {
                showToast('İsim güncellenirken bir hata oluştu.', 'error');
            }
        }
    });
}

// ─── UYGULAMA BAŞLATMA ────────────────────────────────────────────────────────
// checkUser çağrısı — tüm DOM kurulduktan sonra
checkUser();

// ─── SIDEBAR TOGGLE (MOBİL) ───────────────────────────────────────────────────
const sidebar        = document.getElementById('app-sidebar');
const sidebarOpenBtn = document.getElementById('sidebar-open-btn');
const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
const sidebarOverlay  = document.getElementById('sidebar-overlay');

function openSidebar() {
    if (sidebar)        sidebar.classList.remove('-translate-x-full');
    if (sidebarOverlay) sidebarOverlay.style.display = 'block';
}
function closeSidebar() {
    if (sidebar)        sidebar.classList.add('-translate-x-full');
    if (sidebarOverlay) sidebarOverlay.style.display = 'none';
}

if (sidebarOpenBtn)  sidebarOpenBtn.addEventListener('click',  openSidebar);
if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeSidebar);
if (sidebarOverlay)  sidebarOverlay.addEventListener('click',  closeSidebar);

// Mobilde sekmeye tıklayınca sidebar kapansın
document.querySelectorAll('#app-sidebar .task-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        if (window.innerWidth <= 1024) closeSidebar();
    });
});

// Mobilde başlangıçta kapalı
if (sidebar && window.innerWidth <= 1024) {
    sidebar.classList.add('-translate-x-full');
}

// ─── KOYU/AÇIK MOD ───────────────────────────────────────────────────────────
const themeToggleBtn     = document.getElementById('theme-toggle-btn');
const authThemeToggleBtn = document.getElementById('auth-theme-toggle-btn');

function updateThemeIcon(theme) {
    const sunIcon  = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>`;
    const moonIcon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;
    const html = theme === 'dark' ? sunIcon : moonIcon;
    if (themeToggleBtn)     themeToggleBtn.innerHTML     = html;
    if (authThemeToggleBtn) authThemeToggleBtn.innerHTML = html;
}

const savedTheme = localStorage.getItem('odak_theme');
if (savedTheme) { document.documentElement.setAttribute('data-theme', savedTheme); updateThemeIcon(savedTheme); }

function applyPrimaryColor(color, theme) {
    let finalColor = color;
    if (color === '#000000' && theme === 'dark')                      finalColor = '#e5e5e5';
    else if ((color === '#ffffff' || color === '#e5e5e5') && theme !== 'dark') finalColor = '#000000';
    document.documentElement.style.setProperty('--primary', finalColor);
}

const colorBtns   = document.querySelectorAll('.color-picker-row .color-btn');
const savedPrimary = localStorage.getItem('odak_primary') || '#000000';
const savedTheme2  = localStorage.getItem('odak_theme') || 'light';
applyPrimaryColor(savedPrimary, savedTheme2);

colorBtns.forEach(b => b.classList.remove('active'));
const activePrimaryBtn = Array.from(colorBtns).find(b => b.getAttribute('data-color') === savedPrimary);
if (activePrimaryBtn) activePrimaryBtn.classList.add('active');

colorBtns.forEach(btn => {
    btn.addEventListener('click', function() {
        colorBtns.forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        const color = this.getAttribute('data-color');
        const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
        applyPrimaryColor(color, currentTheme);
        localStorage.setItem('odak_primary', color);
    });
});

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('odak_theme', newTheme);
    updateThemeIcon(newTheme);
    const primary = localStorage.getItem('odak_primary') || '#000000';
    applyPrimaryColor(primary, newTheme);
}

if (themeToggleBtn)     themeToggleBtn.addEventListener('click',     toggleTheme);
if (authThemeToggleBtn) authThemeToggleBtn.addEventListener('click', toggleTheme);

// ─── FLATPICKR TARİH SEÇİCİ ─────────────────────────────────────────────────
if (typeof flatpickr !== 'undefined' && dateInput) {
    flatpickr('#date-input', { dateFormat: 'Y-m-d', altInput: true, altFormat: 'd F Y', locale: 'tr', minDate: 'today', disableMobile: true });
}

// ─── SAAT GİRİŞİ FORMAT KONTROLÜ ─────────────────────────────────────────────
const timeInputEl = document.getElementById('time-input');
if (timeInputEl) {
    timeInputEl.addEventListener('input', function(e) {
        let val = e.target.value.replace(/\D/g, '');
        if (val.length > 4) val = val.substring(0, 4);
        if (val.length > 2) {
            let hours   = val.substring(0, 2);
            let minutes = val.substring(2, 4);
            if (parseInt(hours)   > 23) hours   = '23';
            if (parseInt(minutes) > 59) minutes = '59';
            e.target.value = `${hours}:${minutes}`;
        } else {
            e.target.value = val;
        }
    });
    timeInputEl.addEventListener('blur', function(e) {
        let val = e.target.value;
        if (val && !val.includes(':') && val.length > 0) {
            let hours = val.padStart(2, '0');
            if (parseInt(hours) > 23) hours = '23';
            e.target.value = `${hours}:00`;
        }
    });
}

// ─── BİLDİRİM İZNİ İSTE (uygulama başlangıcı) ───────────────────────────────
if ('Notification' in window && Notification.permission !== 'granted' && Notification.permission !== 'denied') {
    Notification.requestPermission();
}

// ─── EMAIL JS BAŞLATMA ────────────────────────────────────────────────────────
const EMAILJS_CONFIG = (window.ODAK_CONFIG && window.ODAK_CONFIG.emailjs) || {};
const EMAILJS_ENABLED = Boolean(EMAILJS_CONFIG.publicKey && EMAILJS_CONFIG.serviceId && EMAILJS_CONFIG.templateId);
if (EMAILJS_ENABLED) {
    try { emailjs.init(EMAILJS_CONFIG.publicKey); } catch(e) {}
}

// ─── HATIRLATICI KONTROLÜi (10 saniyede bir) ─────────────────────────────────
notifiedTasks = new Set();
let lastOverdueCount = -1;

setInterval(async () => {
    const now = new Date();
    if (!currentTasks || currentTasks.length === 0) return;

    let currentOverdueCount = 0;

    currentTasks.forEach(todo => {
        // Gecikme kontrolü sayacı
        if (todo.task_status !== 'Tamamlandı') {
            const targetDate = todo.due_date || todo.reminder_time;
            if (targetDate && new Date(targetDate) < now) {
                currentOverdueCount++;
            }
        }

        if (todo.task_status === 'Bekliyor' && todo.reminder_time) {
            const reminderTime = new Date(todo.reminder_time);
            const timeDiff = now - reminderTime;

            if (timeDiff >= 0 && timeDiff <= 120000 && !notifiedTasks.has(todo.id)) {
                let cleanName = todo.task_name;
                const catMatch = cleanName.match(/^\[(.*?)\]\s(.*)/);
                if (catMatch) cleanName = catMatch[2];

                if ('Notification' in window && Notification.permission === 'granted') {
                    new Notification('⏰ Görev Zamanı Geldi!', { body: `"${cleanName}"` });
                }
                
                // Show in-app modal
                showReminderModal(cleanName);

                const userEmail = document.getElementById('settings-email')?.innerText;
                const userName  = document.getElementById('settings-name')?.innerText || 'Kullanıcı';

                if (EMAILJS_ENABLED && userEmail && window.emailjs) {
                    emailjs.send(EMAILJS_CONFIG.serviceId, EMAILJS_CONFIG.templateId, {
                        to_name:  userName,
                        task_name: cleanName,
                        to_email:  userEmail
                    }).then(() => console.log('Odak: Hatırlatıcı e-postası gönderildi.'))
                      .catch(err => console.error('Odak: E-posta hatası:', err));
                }

                notifiedTasks.add(todo.id);
            }
        }
    });

    // Eğer geciken görev sayısında değişiklik olduysa UI'ı (arayüzü) yenile
    if (lastOverdueCount !== -1 && currentOverdueCount !== lastOverdueCount) {
        renderTasks();
    }
    lastOverdueCount = currentOverdueCount;

}, 1000); // Saniyede bir kontrol et (Anlık tepki için)

// ─── PRO PAKETE YÜKSELTME MANTIĞI ────────────────────────────────────────────
window.upgradeToPro = async () => {
    if (!currentUser) return showToast('Lütfen önce giriş yapın.', 'error');
    if (currentUser.user_metadata?.plan_type === 'pro') {
        return showToast('Zaten PRO plana sahipsiniz!', 'success');
    }
    
    showToast('Ödeme sistemi atlanıyor, hesabınız PRO olarak güncelleniyor...', 'success');
    const btns = document.querySelectorAll('#pricing-container button');
    btns.forEach(b => { b.disabled = true; b.style.opacity = '0.5'; });
    
    try {
        const data = await apiFetch('/auth/upgrade', { method: 'POST' });
        currentUser = data.user;
        playCompleteSound();
        showToast(data.message || 'Tebrikler! PRO pakete geçtiniz! 🚀', 'success');
        setTimeout(() => {
            document.querySelector('.task-tab[data-filter="all"]').click(); // Panoya dön
        }, 2000);
    } catch (err) {
        showToast('Yükseltme başarısız: ' + err.message, 'error');
    } finally {
        btns.forEach(b => { b.disabled = false; b.style.opacity = '1'; });
    }
};

// ─── MODAL KONTROLLERİ (AYARLAR, DÜZENLE, KATEGORİ) ──────────────────────────

// 1. Ayarlar Modalı
const topSettingsBtn = document.getElementById('nav-settings-btn');
const settingsModal = document.getElementById('settings-modal');
const settingsCloseX = document.getElementById('settings-close-x');
const settingsCloseBtn = document.getElementById('settings-close-btn');
const modalName = document.getElementById('modal-name');
const modalEmail = document.getElementById('modal-email');
const modalAvatar = document.getElementById('modal-avatar');
const modalNameInput = document.getElementById('modal-name-input');
const modalSaveNameBtn = document.getElementById('modal-save-name-btn');
const modalThemeToggle = document.getElementById('modal-theme-toggle');

const modalPlan = document.getElementById('modal-plan');

if (topSettingsBtn) {
    topSettingsBtn.addEventListener('click', () => {
        if (!currentUser) return;
        if (typeof closeSidebar === 'function' && window.innerWidth <= 1024) closeSidebar();
        let displayName = currentUser.user_metadata?.full_name || currentUser.email.split('@')[0];
        let planType = currentUser.user_metadata?.plan_type === 'pro' ? 'ODAK PRO' : 'STANDART KULLANICI';
        if (modalName) modalName.innerText = displayName;
        if (modalEmail) modalEmail.innerText = currentUser.email;
        if (modalPlan) modalPlan.innerText = planType;
        if (modalAvatar) modalAvatar.innerText = displayName.charAt(0).toUpperCase();
        if (modalNameInput) modalNameInput.value = displayName;
        const displayNameVal = document.getElementById('display-name-val');
        if (displayNameVal) displayNameVal.innerText = displayName;
        
        const modalUid = document.getElementById('modal-uid');
        if (modalUid) {
            modalUid.innerText = currentUser.id.substring(0, 8).toUpperCase();
        }
        
        const modalLogoutBtn = document.getElementById('modal-logout-btn');
        if (modalLogoutBtn) {
            modalLogoutBtn.onclick = () => {
                const navLogout = document.getElementById('nav-logout');
                if (navLogout) navLogout.click();
            };
        }
        
        if (settingsModal) settingsModal.classList.remove('d-none');
    });
}
if (settingsCloseX) settingsCloseX.addEventListener('click', () => settingsModal.classList.add('d-none'));
if (settingsCloseBtn) settingsCloseBtn.addEventListener('click', () => settingsModal.classList.add('d-none'));
if (modalSaveNameBtn) {
    modalSaveNameBtn.addEventListener('click', async () => {
        const newName = modalNameInput.value.trim();
        if (newName !== '') {
            const origText = modalSaveNameBtn.innerText;
            modalSaveNameBtn.innerText = '...';
            modalSaveNameBtn.disabled = true;
            try {
                const data = await apiFetch('/auth/user', { method: 'PUT', body: JSON.stringify({ fullName: newName }) });
                currentUser = data.user;
                showToast('İsminiz başarıyla güncellendi.');
                if (modalName) modalName.innerText = newName;
                if (modalAvatar) modalAvatar.innerText = newName.charAt(0).toUpperCase();
                const displayNameVal = document.getElementById('display-name-val');
                if (displayNameVal) displayNameVal.innerText = newName;
                const nameEditContainer = document.getElementById('name-edit-container');
                if (nameEditContainer) nameEditContainer.classList.add('hidden');
                showDashboard();
            } catch(e) { showToast('İsim güncellenirken hata oluştu.', 'error'); }
            finally {
                modalSaveNameBtn.innerText = origText;
                modalSaveNameBtn.disabled = false;
            }
        }
    });
}

const toggleNameEdit = document.getElementById('toggle-name-edit');
const nameEditContainer = document.getElementById('name-edit-container');
if (toggleNameEdit && nameEditContainer) {
    toggleNameEdit.onclick = () => {
        nameEditContainer.classList.toggle('hidden');
    };
}

const togglePwdEdit = document.getElementById('toggle-pwd-edit');
const pwdEditContainer = document.getElementById('pwd-edit-container');
const modalOldPwdInput = document.getElementById('modal-old-pwd-input');
const modalPwdInput = document.getElementById('modal-pwd-input');
const modalSavePwdBtn = document.getElementById('modal-save-pwd-btn');
if (togglePwdEdit && pwdEditContainer) {
    togglePwdEdit.onclick = () => {
        pwdEditContainer.classList.toggle('hidden');
    };
}

if (modalSavePwdBtn) {
    modalSavePwdBtn.addEventListener('click', async () => {
        const oldPwd = modalOldPwdInput ? modalOldPwdInput.value : '';
        const newPwd = modalPwdInput.value;
        if (!oldPwd) return showToast('Mevcut şifrenizi girmelisiniz', 'error');
        if (!newPwd || newPwd.length < 6) return showToast('Şifre en az 6 karakter olmalıdır', 'error');
        modalSavePwdBtn.innerText = '...';
        try {
            await apiFetch('/auth/user', {
                method: 'PUT',
                body: JSON.stringify({ oldPassword: oldPwd, password: newPwd })
            });
            showToast('Şifre güncellendi!', 'success');
            modalPwdInput.value = '';
            if (modalOldPwdInput) modalOldPwdInput.value = '';
            pwdEditContainer.classList.add('hidden');
        } catch(e) {
            showToast(e.message || 'Şifre güncellenemedi', 'error');
        } finally {
            modalSavePwdBtn.innerText = 'GÜNCELLE';
        }
    });
}

// Gece Modu
function applyDarkMode(isDark) {
    if (isDark) {
        document.body.classList.add('dark-theme');
    } else {
        document.body.classList.remove('dark-theme');
    }
    const themeKnob = document.getElementById('theme-knob');
    if (themeKnob) {
        if (isDark) {
            themeKnob.style.left = '100%';
            themeKnob.style.transform = 'translateX(calc(-100% + 1px))';
        } else {
            themeKnob.style.left = '-1px';
            themeKnob.style.transform = 'none';
        }
    }
}
// Sayfa yüklendiğinde kontrol et
if (localStorage.getItem('odak_dark_mode') === 'true') {
    applyDarkMode(true);
}

if (modalThemeToggle) {
    modalThemeToggle.addEventListener('click', () => {
        const isDark = localStorage.getItem('odak_dark_mode') === 'true';
        localStorage.setItem('odak_dark_mode', !isDark);
        applyDarkMode(!isDark);
        showToast(!isDark ? 'Gece Modu Aktif' : 'Gündüz Modu Aktif', 'success');
    });
}

// 2. Kategori Modalı
const addCustomCatBtn = document.getElementById('add-custom-cat-btn');
const catModal = document.getElementById('cat-modal');
const catCancelBtn = document.getElementById('cat-cancel-btn');
const catSaveBtn = document.getElementById('cat-save-btn');
const newCatName = document.getElementById('new-cat-name');
const newCatColors = document.querySelectorAll('#new-cat-colors .cat-btn');

let selectedNewCatColor = '#f97316';
let selectedNewCatVal = 'Turuncu';

newCatColors.forEach(btn => {
    btn.addEventListener('click', () => {
        newCatColors.forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedNewCatColor = btn.getAttribute('data-hex');
        selectedNewCatVal = btn.getAttribute('data-val');
    });
});

if (addCustomCatBtn) {
    addCustomCatBtn.addEventListener('click', () => {
        if (currentUser?.user_metadata?.plan_type !== 'pro') {
            return showToast('Özel kategori oluşturmak sadece PRO üyeler içindir!', 'error');
        }
        if (catModal) catModal.classList.remove('d-none');
        if (newCatName) newCatName.value = '';
    });
}
if (catCancelBtn) catCancelBtn.addEventListener('click', () => catModal.classList.add('d-none'));
if (catSaveBtn) {
    catSaveBtn.addEventListener('click', () => {
        const val = newCatName.value.trim();
        if (!val) return;
        const catList = document.getElementById('category-list');
        const customCatCount = catList.querySelectorAll('.cat-delete-btn').length;
        if (customCatCount >= 7) {
            return showToast('Maksimum 7 adet özel kategori oluşturabilirsiniz!', 'error');
        }
        const insertBeforeTarget = catList.querySelector('.border-t.border-ink');
        
        const div = document.createElement('div');
        div.className = "task-tab group flex items-center justify-between px-6 py-2.5 text-neutral-600 hover:text-ink font-medium text-sm transition-colors cursor-pointer";
        div.setAttribute('data-filter', `color:${selectedNewCatVal.toLowerCase()}`);
        div.innerHTML = `
            <div class="flex items-center gap-3" style="width: 100%;">
                <span class="w-2.5 h-2.5 border border-ink inline-block shrink-0" style="background:${selectedNewCatColor};"></span>
                <span class="uppercase tracking-wide font-mono text-xs truncate flex-1">${val}</span>
            </div>
            <button class="cat-delete-btn opacity-0 group-hover:opacity-100 hover:text-red-500 font-mono text-xs shrink-0 transition-opacity" title="Sil">✕</button>
        `;
        
        // Kategori Seçme Event'i
        div.querySelector('div').addEventListener('click', function() {
            document.querySelectorAll('.sidebar-nav .task-tab').forEach(t => t.classList.remove('active-tab'));
            div.classList.add('active-tab');
            currentFilter = div.getAttribute('data-filter');
            renderTasks();
        });
        
        // Kategori Silme Event'i
        div.querySelector('.cat-delete-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            const catDelModal = document.getElementById('cat-delete-modal');
            const catDelText = document.getElementById('cat-delete-text');
            const catDelConfirm = document.getElementById('cat-delete-confirm-btn');
            const catDelCancel = document.getElementById('cat-delete-cancel-btn');
            
            if (catDelModal && catDelText) {
                catDelText.innerText = `"${val}" kategorisini silmek istediğinize emin misiniz?`;
                catDelModal.classList.remove('d-none');
                
                catDelCancel.onclick = () => catDelModal.classList.add('d-none');
                catDelConfirm.onclick = () => {
                    div.remove();
                    
                    const formCatOpt = document.querySelector(`#form-cat-options .cat-btn[data-val="${val}"]`);
                    if (formCatOpt) formCatOpt.remove();
                    
                    const catInput = document.getElementById('category-value');
                    if (catInput && catInput.value === val) {
                        catInput.value = '';
                        const noCatBtn = document.querySelector('#form-cat-options .cat-btn[data-val=""]');
                        if (noCatBtn) noCatBtn.classList.add('selected');
                    }
                    
                    if (div.classList.contains('active-tab')) {
                        document.querySelector('.task-tab[data-filter="all"]').click();
                    }
                    catDelModal.classList.add('d-none');
                    showToast('Kategori silindi.');
                };
            }
        });

        if (insertBeforeTarget) {
            catList.insertBefore(div, insertBeforeTarget);
        } else {
            catList.appendChild(div);
        }
        
        // Forma da ekle
        const formCatOptions = document.getElementById('form-cat-options');
        if (formCatOptions) {
            const formCatDiv = document.createElement('div');
            formCatDiv.className = 'cat-btn border border-ink cursor-pointer flex-shrink-0';
            formCatDiv.style.background = selectedNewCatColor;
            formCatDiv.setAttribute('data-val', val);
            formCatDiv.addEventListener('click', () => {
                document.querySelectorAll('.cat-btn').forEach(btn => btn.classList.remove('selected'));
                formCatDiv.classList.add('selected');
                const catInput = document.getElementById('category-value');
                if (catInput) catInput.value = val;
            });
            formCatOptions.appendChild(formCatDiv);
        }
        
        catModal.classList.add('d-none');
        showToast('Kategori başarıyla oluşturuldu!', 'success');
    });
}

// 3. Görev Düzenleme Modalı
let taskToEdit = null;
const editModal = document.getElementById('edit-modal');
const editTaskInput = document.getElementById('edit-task-input');
const editStatusSelect = document.getElementById('edit-status-select');
const customStatusBtn = document.getElementById('custom-status-btn');
const customStatusText = document.getElementById('custom-status-text');
const customStatusOptions = document.getElementById('custom-status-options');
const editCancelBtn = document.getElementById('edit-cancel-btn');
const editSaveBtn = document.getElementById('edit-save-btn');

// Custom Dropdown Event'leri
if (customStatusBtn) {
    customStatusBtn.addEventListener('click', () => {
        customStatusOptions.classList.toggle('hidden');
        customStatusOptions.classList.toggle('flex');
    });
}
if (customStatusOptions) {
    customStatusOptions.querySelectorAll('div').forEach(opt => {
        opt.addEventListener('click', () => {
            const val = opt.getAttribute('data-val');
            customStatusText.innerText = val;
            editStatusSelect.value = val;
            customStatusOptions.classList.add('hidden');
            customStatusOptions.classList.remove('flex');
        });
    });
}
document.addEventListener('click', (e) => {
    if (customStatusBtn && !customStatusBtn.contains(e.target) && !customStatusOptions.contains(e.target)) {
        customStatusOptions.classList.add('hidden');
        customStatusOptions.classList.remove('flex');
    }
});

window.openEditTask = (id) => {
    const todo = currentTasks.find(t => t.id === id);
    if (!todo) return;
    taskToEdit = id;
    
    let cleanName = todo.task_name;
    const catMatch = cleanName.match(/^\[(.*?)\]\s(.*)/);
    if (catMatch) cleanName = catMatch[2];
    
    let taskDesc = '';
    if (cleanName.includes(' ||| ')) {
        const parts = cleanName.split(' ||| ');
        cleanName = parts[0];
        taskDesc = parts.slice(1).join(' ||| ');
    }
    
    const editDescInput = document.getElementById('edit-desc-input');
    if (editTaskInput) editTaskInput.value = cleanName;
    if (editDescInput) editDescInput.value = taskDesc;
    if (editStatusSelect) editStatusSelect.value = todo.task_status;
    if (customStatusText) customStatusText.innerText = todo.task_status;
    if (editModal) editModal.classList.remove('d-none');
};

if (editCancelBtn) editCancelBtn.addEventListener('click', () => editModal.classList.add('d-none'));
if (editSaveBtn) {
    editSaveBtn.addEventListener('click', async () => {
        if (!taskToEdit) return;
        const newText = editTaskInput.value.trim();
        const newStatus = editStatusSelect.value;
        if (!newText) return;
        
        editSaveBtn.innerText = 'Bekleyin...';
        editSaveBtn.disabled = true;
        
        const todo = currentTasks.find(t => t.id === taskToEdit);
        if (todo) {
            let prefix = "";
            const catMatch = todo.task_name.match(/^\[(.*?)\]\s/);
            if (catMatch) prefix = `[${catMatch[1]}] `;
            
            const editDescInput = document.getElementById('edit-desc-input');
            const newDesc = editDescInput ? editDescInput.value.trim() : '';
            
            let finalTaskName = prefix + newText;
            if (newDesc !== '') {
                finalTaskName += ' ||| ' + newDesc;
            }
            
            todo.task_name = finalTaskName;
            todo.task_status = newStatus;
            
            try {
                await apiFetch(`/todos/${taskToEdit}`, { 
                    method: 'PUT', 
                    body: JSON.stringify({ task_name: finalTaskName, task_status: newStatus }) 
                });
            } catch(e) {
                console.error(e);
            }
        }
        
        renderTasks();
        editModal.classList.add('d-none');
        editSaveBtn.innerText = 'Kaydet';
        editSaveBtn.disabled = false;
        taskToEdit = null;
        showToast('Kayıt başarıyla güncellendi.', 'success');
    });
}

// ─── PWA YÜKLEME ─────────────────────────────────────────────────────────────
let deferredPrompt;
const installAppBtn = document.getElementById('install-app-btn');

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installAppBtn) installAppBtn.classList.remove('hidden');
});

if (installAppBtn) {
    installAppBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                installAppBtn.classList.add('hidden');
            }
            deferredPrompt = null;
        }
    });
}
