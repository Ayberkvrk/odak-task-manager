require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { z } = require('zod');
const { createClient } = require('@supabase/supabase-js');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

// Firestore is an optional second copy of the data. It is enabled only when
// FIREBASE_SERVICE_ACCOUNT (the service account JSON as a string) is set.
let firestore = null;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
    firestore = getFirestore();
}

const app = express();

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080,http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true
}));
app.use(express.json());
app.use(cookieParser());

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_KEY must be set (see .env.example).');
}
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

app.get('/', (req, res) => {
    res.send('Todo Backend is running! Professional Edition.');
});

// Middleware - Token Doğrulama
const authenticateUser = async (req, res, next) => {
    let token = req.cookies?.access_token;
    if (!token && req.headers.authorization) {
        token = req.headers.authorization.split(' ')[1];
    }
    
    if (!token) return res.status(401).json({ error: "Yetkisiz erişim" });
    
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: "Geçersiz token" });
    
    req.user = user;
    req.token = token;
    next();
};

// Zod Şemaları
const signupSchema = z.object({
    email: z.string().email("Geçerli bir e-posta adresi giriniz."),
    password: z.string().min(6, "Şifre en az 6 karakter olmalıdır."),
    fullName: z.string().min(2, "İsim çok kısa."),
    birthDate: z.string().optional()
});

const taskSchema = z.object({
    task_name: z.string().min(1, "Görev adı boş olamaz.").max(300, "Görev adı çok uzun."),
    due_date: z.string().nullable().optional(),
    reminder_time: z.string().nullable().optional(),
    task_status: z.enum(['Bekliyor', 'Tamamlandı', 'Gecikti']),
    category_id: z.string().uuid("Geçersiz kategori id").nullable().optional()
});

// Auth - Kayıt Ol
app.post('/api/auth/signup', async (req, res) => {
    try {
        const { email, password, fullName, birthDate } = signupSchema.parse(req.body);
        const { data, error } = await supabase.auth.signUp({
            email, password, options: { data: { full_name: fullName, birth_date: birthDate } }
        });
        if (error) return res.status(400).json({ error: error.message });
        res.json({ message: "Kayıt başarılı", data });
    } catch (err) {
        if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message });
        res.status(500).json({ error: "Sunucu hatası" });
    }
});

// Auth - Giriş Yap
app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: "E-posta ve şifre zorunludur." });
    
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return res.status(400).json({ error: error.message });
    
    if (data?.session?.access_token) {
        res.cookie('access_token', data.session.access_token, {
            httpOnly: true,
            secure: true,
            sameSite: 'none',
            maxAge: 3600 * 1000 * 24 * 7
        });
    }
    
    res.json({ message: "Giriş başarılı", session: data.session });
});

// Auth - Çıkış Yap
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('access_token', { httpOnly: true, secure: true, sameSite: 'none' });
    res.json({ message: "Çıkış yapıldı" });
});

// Auth - Kullanıcı Bilgisi
app.get('/api/auth/user', authenticateUser, (req, res) => {
    res.json({ user: req.user });
});

// Auth - Kullanıcı Güncelleme
app.put('/api/auth/user', authenticateUser, async (req, res) => {
    const { fullName, password, oldPassword } = req.body || {};
    try {
        if (password) {
            if (!oldPassword) return res.status(400).json({ error: 'Mevcut şifreniz gereklidir.' });
            
            const { error: signInError } = await supabase.auth.signInWithPassword({
                email: req.user.email,
                password: oldPassword
            });
            if (signInError) return res.status(400).json({ error: 'Mevcut şifreniz yanlış.' });
        }

        let updatePayload = {};
        if (fullName) updatePayload.data = { full_name: fullName };
        if (password) updatePayload.password = password;
        
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${req.token}`,
                'apikey': SUPABASE_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(updatePayload)
        });
        const result = await response.json();
        
        if (!response.ok) {
            return res.status(400).json({ error: result.msg || result.message || 'Supabase hatası' });
        }
        
        res.json({ user: result });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// Auth - Pro Pakete Yükselt
app.post('/api/auth/upgrade', authenticateUser, async (req, res) => {
    try {
        // Doğrudan REST çağrısı ile kullanıcıyı güncelleyelim, Supabase SDK session hatası verirse bunu atlatırız.
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${req.token}`,
                'apikey': SUPABASE_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ data: { plan_type: 'pro' } })
        });
        const result = await response.json();
        
        if (!response.ok) {
            return res.status(400).json({ error: result.msg || result.message || 'Supabase hatası' });
        }
        
        res.json({ message: "Pro pakete geçildi!", user: result });
    } catch(err) {
        res.status(500).json({ error: err.message });
    }
});

// Kategoriler - Getir
app.get('/api/categories', authenticateUser, async (req, res) => {
    const { data, error } = await supabase
        .from('categories')
        .select('*')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: true });
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
});

// Kategoriler - Ekle
app.post('/api/categories', authenticateUser, async (req, res) => {
    const { name, color } = req.body || {};
    if(!name || !color) return res.status(400).json({ error: "Ad ve renk zorunludur" });
    
    // Supabase'e ekle
    const { data, error } = await supabase
        .from('categories')
        .insert([{ user_id: req.user.id, name, color }])
        .select();
    if (error) return res.status(400).json({ error: error.message });
    
    const category = data[0];
    
    // Aynı veriyi Firestore'a da yedekle (Çift Motor / Dual-Database)
    try {
        await firestore?.collection('users').doc(req.user.id).collection('categories').doc(category.id).set({
            name,
            color,
            created_at: FieldValue.serverTimestamp()
        });
    } catch (fsError) {
        console.error("Firestore Category ekleme hatası:", fsError);
    }
    
    res.json(category);
});

// Kategoriler - Sil
app.delete('/api/categories/:id', authenticateUser, async (req, res) => {
    // Supabase'den sil
    const { error } = await supabase
        .from('categories')
        .delete()
        .eq('id', req.params.id)
        .eq('user_id', req.user.id);
    if (error) return res.status(400).json({ error: error.message });
    
    // Firestore'dan sil
    try {
        await firestore?.collection('users').doc(req.user.id).collection('categories').doc(req.params.id).delete();
    } catch (fsError) {
        console.error("Firestore Category silme hatası:", fsError);
    }
    
    res.json({ message: "Kategori silindi" });
});

// Görevleri Getir
app.get('/api/todos', authenticateUser, async (req, res) => {
    const { data, error } = await supabase
        .from('todos')
        .select('*, categories(id, name, color)')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false });
        
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
});

// Görev Ekle
app.post('/api/todos', authenticateUser, async (req, res) => {
    try {
        const payload = taskSchema.parse(req.body);
        
        // Supabase'e ekle
        const { data, error } = await supabase
            .from('todos')
            .insert([{ 
                user_id: req.user.id, 
                task_name: payload.task_name, 
                due_date: payload.due_date, 
                reminder_time: payload.reminder_time, 
                task_status: payload.task_status,
                category_id: payload.category_id || null
            }])
            .select();
            
        if (error) return res.status(400).json({ error: error.message });
        
        const todo = data[0];
        
        // Firestore'a ekle
        try {
            await firestore?.collection('users').doc(req.user.id).collection('todos').doc(todo.id).set({
                task_name: todo.task_name,
                due_date: todo.due_date || null,
                reminder_time: todo.reminder_time || null,
                task_status: todo.task_status,
                category_id: todo.category_id || null,
                created_at: FieldValue.serverTimestamp()
            });
        } catch (fsError) {
            console.error("Firestore Todo ekleme hatası:", fsError);
        }
        
        res.json(todo);
    } catch(err) {
        if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message });
        res.status(500).json({ error: "Sunucu hatası" });
    }
});

// Görev Güncelle
app.put('/api/todos/:id', authenticateUser, async (req, res) => {
    const { task_status, reminder_sent, task_name } = req.body || {};
    let updatePayload = { task_status };
    if (reminder_sent !== undefined) updatePayload.reminder_sent = reminder_sent;
    if (task_name !== undefined) updatePayload.task_name = task_name;

    // Supabase'de güncelle
    const { data, error } = await supabase
        .from('todos')
        .update(updatePayload)
        .eq('id', req.params.id)
        .eq('user_id', req.user.id)
        .select();
        
    if (error) return res.status(400).json({ error: error.message });
    
    // Firestore'da güncelle
    try {
        await firestore?.collection('users').doc(req.user.id).collection('todos').doc(req.params.id).update(updatePayload);
    } catch (fsError) {
        console.error("Firestore Todo güncelleme hatası:", fsError);
    }
    
    res.json(data[0]);
});

// Görev Sil
app.delete('/api/todos/:id', authenticateUser, async (req, res) => {
    // Supabase'den sil
    const { error } = await supabase
        .from('todos')
        .delete()
        .eq('id', req.params.id)
        .eq('user_id', req.user.id);
        
    if (error) return res.status(400).json({ error: error.message });
    
    // Firestore'dan sil
    try {
        await firestore?.collection('users').doc(req.user.id).collection('todos').doc(req.params.id).delete();
    } catch (fsError) {
        console.error("Firestore Todo silme hatası:", fsError);
    }
    
    res.json({ message: "Görev silindi" });
});

// Export handler for Vercel Serverless
module.exports = app;
module.exports.default = app;

const PORT = process.env.PORT || 4000;
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}
