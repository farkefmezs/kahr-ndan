const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(express.static(path.join(__dirname)));

let onlineUsers = [];

io.on('connection', (socket) => {
    socket.on('user-login', (user) => {
        const existingUser = onlineUsers.find(u => u.id === user.id);
        if (existingUser) {
            onlineUsers = onlineUsers.filter(u => u.id !== user.id);
        }

        user.socketId = socket.id;
        onlineUsers.push(user);

        io.emit('user-list-update', onlineUsers);
        socket.broadcast.emit('user-joined', user);
    });

    socket.on('chat-message', (message) => {
        io.emit('chat-message', {
            ...message,
            timestamp: new Date()
        });
    });

    socket.on('typing-start', () => {
        socket.broadcast.emit('typing-start', socket.id);
    });

    socket.on('typing-stop', () => {
        socket.broadcast.emit('typing-stop', socket.id);
    });

    socket.on('disconnect', () => {
        const userLeft = onlineUsers.find(user => user.socketId === socket.id);
        onlineUsers = onlineUsers.filter(user => user.socketId !== socket.id);
        io.emit('user-list-update', onlineUsers);
        if (userLeft) {
            io.emit('user-left', userLeft.id);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Sunucu http://localhost:${PORT} adresinde çalışıyor`);
});