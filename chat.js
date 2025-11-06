const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL || 'https://liqvergiqcfbrbhnhrys.supabase.co';
const supabaseKey = import.meta.env?.VITE_SUPABASE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpcXZlcmdpcWNmYnJiaG5ocnlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0MTg5MjYsImV4cCI6MjA3Nzk5NDkyNn0.3BAQ0GYNL5NL0nhpn4B6dD6YYKDNvvB3hJSs9HN40Lc';

const supabase = window.supabase.createClient(supabaseUrl, supabaseKey);
const socket = io();

let currentUser = null;
let currentDM = null;
let onlineUsers = [];
let typingUsers = new Set();
let isTyping = false;
let typingTimeout;

const emojis = ['😊', '😂', '😍', '😢', '😡', '👍', '👎', '❤️', '😎', '🔥', '✨', '😭', '🤔', '😴', '🎉'];

async function toggleAuthMode(e) {
    e.preventDefault();
    const isLogin = document.getElementById('formTitle').textContent === 'Giriş Yap';
    document.getElementById('formTitle').textContent = isLogin ? 'Kaydol' : 'Giriş Yap';
    document.getElementById('authBtn').textContent = isLogin ? 'Kaydol' : 'Giriş Yap';
    document.getElementById('toggleText').innerHTML = isLogin
        ? 'Hesabın var mı? <a href="#" onclick="toggleAuthMode(event)">Giriş Yap</a>'
        : 'Hesabın yok mu? <a href="#" onclick="toggleAuthMode(event)">Kaydol</a>';
}

async function handleAuth() {
    const username = document.getElementById('usernameInput').value.trim();
    if (!username) {
        alert('Kullanıcı adı girin');
        return;
    }

    const isLogin = document.getElementById('authBtn').textContent === 'Giriş Yap';

    if (isLogin) {
        const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('username', username)
            .maybeSingle();

        if (!data) {
            alert('Kullanıcı bulunamadı');
            return;
        }
        currentUser = data;
    } else {
        const { data, error } = await supabase
            .from('users')
            .insert([{ username }])
            .select()
            .single();

        if (error) {
            if (error.code === '23505') {
                alert('Bu kullanıcı adı zaten alınmış');
                return;
            }
        }
        currentUser = data;
    }

    document.getElementById('authContainer').style.display = 'none';
    document.getElementById('chatContainer').style.display = 'flex';

    socket.emit('user-login', {
        id: currentUser.id,
        username: currentUser.username
    });

    await loadUsers();
    await loadMessages();
    initializeUI();
    setupNotifications();
}

async function loadUsers() {
    const { data } = await supabase.from('users').select('*');
    onlineUsers = data || [];
    updateUserList();
}

async function loadMessages() {
    const { data } = await supabase
        .from('messages')
        .select('*')
        .is('recipient_id', null)
        .order('created_at', { ascending: true });

    const messagesDiv = document.getElementById('messages');
    messagesDiv.innerHTML = '';

    if (data) {
        data.forEach(msg => {
            displayMessage(msg);
        });
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
    }
}

function displayMessage(msg, isDM = false) {
    const messagesDiv = document.getElementById('messages');
    const isOwn = msg.sender_id === currentUser.id;
    const sender = onlineUsers.find(u => u.id === msg.sender_id);

    const messageEl = document.createElement('div');
    messageEl.className = `message ${isOwn ? 'own' : ''}`;
    messageEl.id = `msg-${msg.id}`;

    const timeStr = new Date(msg.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

    let contentHTML = `
        <div class="message-${isOwn ? 'sent' : 'received'}">
            <div class="message-header">
                <span class="message-sender">${sender?.username || 'Kullanıcı'}</span>
                <span class="message-time">${timeStr}</span>
            </div>
            <div class="message-content">${escapeHtml(msg.content)}</div>
            <div class="message-footer">
                <div class="read-status ${msg.is_read ? '' : 'unread'}">
                    ${msg.is_read ? '✓✓' : '✓'}
                </div>
                ${isOwn ? `
                    <div class="message-actions">
                        <button class="message-btn" onclick="editMessage('${msg.id}')">Düzenle</button>
                        <button class="message-btn" onclick="deleteMessage('${msg.id}')">Sil</button>
                    </div>
                ` : ''}
            </div>
        </div>
    `;

    messageEl.innerHTML = contentHTML;
    messagesDiv.appendChild(messageEl);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

async function sendMessage() {
    const input = document.getElementById('messageInput');
    const content = input.value.trim();

    if (!content) return;

    const { error } = await supabase.from('messages').insert([{
        sender_id: currentUser.id,
        content: content,
        recipient_id: currentDM,
        is_deleted: false
    }]);

    if (!error) {
        input.value = '';
        stopTyping();
    }

    socket.emit('chat-message', {
        sender_id: currentUser.id,
        content: content,
        recipient_id: currentDM,
        username: currentUser.username
    });
}

async function editMessage(messageId) {
    const newContent = prompt('Yeni mesaj içeriği:');
    if (!newContent) return;

    const { error } = await supabase
        .from('messages')
        .update({
            content: newContent,
            is_edited: true,
            edited_at: new Date()
        })
        .eq('id', messageId);

    if (!error) {
        const msgEl = document.querySelector(`#msg-${messageId} .message-content`);
        if (msgEl) {
            msgEl.textContent = newContent;
            msgEl.parentElement.parentElement.insertAdjacentHTML('beforeend', '<span class="message-time">(düzenlendi)</span>');
        }
    }
}

async function deleteMessage(messageId) {
    if (!confirm('Mesajı silmek istediğinizden emin misiniz?')) return;

    const { error } = await supabase
        .from('messages')
        .update({ is_deleted: true, content: '[Silinen mesaj]' })
        .eq('id', messageId);

    if (!error) {
        const msgEl = document.querySelector(`#msg-${messageId} .message-content`);
        if (msgEl) {
            msgEl.textContent = '[Silinen mesaj]';
            msgEl.style.opacity = '0.5';
            msgEl.style.fontStyle = 'italic';
        }
    }
}

async function openDM(userId) {
    currentDM = userId;
    const recipient = onlineUsers.find(u => u.id === userId);
    document.querySelector('.chat-title').textContent = `Özel Sohbet: ${recipient?.username || 'Kullanıcı'}`;

    const messagesDiv = document.getElementById('messages');
    messagesDiv.innerHTML = '';

    const { data } = await supabase
        .from('messages')
        .select('*')
        .or(`and(sender_id.eq.${currentUser.id},recipient_id.eq.${userId}),and(sender_id.eq.${userId},recipient_id.eq.${currentUser.id})`)
        .order('created_at', { ascending: true });

    if (data) {
        data.forEach(msg => displayMessage(msg, true));
        messagesDiv.scrollTop = messagesDiv.scrollHeight;

        for (const msg of data) {
            if (msg.recipient_id === currentUser.id && !msg.is_read) {
                await supabase
                    .from('messages')
                    .update({ is_read: true })
                    .eq('id', msg.id);
            }
        }
    }

    updateDMList();
}

function updateUserList() {
    const userList = document.getElementById('userList');
    userList.innerHTML = '';

    onlineUsers.filter(u => u.id !== currentUser.id).forEach(user => {
        const isTyping = typingUsers.has(user.id);
        const lastSeen = new Date(user.last_seen).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

        const li = document.createElement('li');
        li.className = `user-item ${isTyping ? 'is-typing' : ''}`;
        li.innerHTML = `
            <div class="user-item-info">
                <div class="user-avatar">${user.username.charAt(0).toUpperCase()}</div>
                <div>
                    <div class="user-name">${user.username}</div>
                    ${isTyping ? `
                        <div class="typing-indicator">
                            <div class="typing-dot"></div>
                            <div class="typing-dot"></div>
                            <div class="typing-dot"></div>
                        </div>
                    ` : `<div class="user-status">Son görülme: ${lastSeen}</div>`}
                </div>
            </div>
        `;
        li.onclick = () => openDM(user.id);
        userList.appendChild(li);
    });
}

function updateDMList() {
    const dmList = document.getElementById('dmList');
    dmList.innerHTML = '';

    onlineUsers.filter(u => u.id !== currentUser.id).forEach(user => {
        const li = document.createElement('li');
        li.className = `user-item dm-item ${currentDM === user.id ? 'active' : ''}`;
        li.innerHTML = `
            <div class="user-item-info">
                <div class="user-avatar">${user.username.charAt(0).toUpperCase()}</div>
                <div class="user-name">${user.username}</div>
            </div>
        `;
        li.onclick = () => openDM(user.id);
        dmList.appendChild(li);
    });
}

function startTyping() {
    if (isTyping) return;
    isTyping = true;
    socket.emit('typing-start');

    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(stopTyping, 3000);
}

function stopTyping() {
    if (!isTyping) return;
    isTyping = false;
    socket.emit('typing-stop');
}

function initializeUI() {
    const emojiPicker = document.getElementById('emojiPicker');
    emojiPicker.innerHTML = emojis.map(e => `<span class="emoji-item" onclick="insertEmoji('${e}')">${e}</span>`).join('');

    document.getElementById('emojiBtn').onclick = () => {
        emojiPicker.style.display = emojiPicker.style.display === 'none' ? 'flex' : 'none';
    };

    document.getElementById('messageInput').addEventListener('input', startTyping);
    document.getElementById('messageInput').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            sendMessage();
        }
    });

    document.getElementById('sendBtn').onclick = sendMessage;
    document.getElementById('logoutBtn').onclick = logout;

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.emoji-btn')) {
            emojiPicker.style.display = 'none';
        }
    });
}

function insertEmoji(emoji) {
    const input = document.getElementById('messageInput');
    input.value += emoji;
    input.focus();
}

async function logout() {
    socket.emit('disconnect');
    currentUser = null;
    currentDM = null;
    document.getElementById('authContainer').style.display = 'flex';
    document.getElementById('chatContainer').style.display = 'none';
    document.getElementById('usernameInput').value = '';
}

socket.on('chat-message', (msg) => {
    displayMessage(msg);
});

socket.on('user-list-update', (users) => {
    onlineUsers = users;
    updateUserList();
    updateDMList();
});

socket.on('typing-start', (userId) => {
    typingUsers.add(userId);
    updateUserList();
});

socket.on('typing-stop', (userId) => {
    typingUsers.delete(userId);
    updateUserList();
});

function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
}

function setupNotifications() {
    if ('Notification' in window && Notification.permission === 'granted') {
        socket.on('chat-message', (msg) => {
            if (msg.sender_id !== currentUser.id) {
                new Notification('Yeni Mesaj', {
                    body: `${msg.username}: ${msg.content.substring(0, 50)}`,
                    icon: '😊'
                });
            }
        });
    } else if ('Notification' in window && Notification.permission !== 'denied') {
        Notification.requestPermission();
    }
}

document.getElementById('authBtn').onclick = handleAuth;
document.getElementById('usernameInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleAuth();
});