const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

const rooms = {};

function getPublicRooms() {
    let pRooms = [];
    for (let code in rooms) {
        if (rooms[code].isPublic) {
            pRooms.push({ code: code, host: rooms[code].teams[0], count: rooms[code].teams.length });
        }
    }
    return pRooms;
}

io.on('connection', (socket) => {
    socket.emit('publicRoomsList', getPublicRooms());

    // Room Management
    socket.on('createRoom', (data) => {
        const roomCode = data.isPublic ? "GLOB" : Math.random().toString(36).substring(2, 6).toUpperCase();
        rooms[roomCode] = { hostId: socket.id, teams: [data.teamName], teamPurses: {}, teamRosters: {}, isPublic: data.isPublic, settings: data.settings };
        rooms[roomCode].teamPurses[data.teamName] = 120.00;
        rooms[roomCode].teamRosters[data.teamName] = [];
        socket.join(roomCode);
        socket.emit('roomCreated', { code: roomCode, isPublic: data.isPublic, settings: data.settings });
        io.emit('publicRoomsList', getPublicRooms());
    });

    socket.on('joinRoom', (data) => {
        const code = data.code.toUpperCase();
        if (rooms[code]) {
            if(rooms[code].teams.includes(data.teamName)) return socket.emit('error', 'Franchise Name already taken!');
            rooms[code].teams.push(data.teamName);
            rooms[code].teamPurses[data.teamName] = 120.00; 
            rooms[code].teamRosters[data.teamName] = [];
            socket.join(code);
            socket.emit('roomJoined', {code: code, settings: rooms[code].settings });
            io.to(code).emit('updateLobby', rooms[code].teams);
            io.emit('publicRoomsList', getPublicRooms());
        } else {
            socket.emit('error', 'Arena not found!');
        }
    });

    socket.on('startAuctionRequest', (roomCode) => { if(rooms[roomCode]) io.to(roomCode).emit('auctionStarted'); });

    // Financial Sync
    socket.on('updateServerFinancials', (data) => {
        if(rooms[data.roomCode]) {
            rooms[data.roomCode].teamPurses = data.teamPurses;
            rooms[data.roomCode].teamRosters = data.teamRosters;
            io.to(data.roomCode).emit('syncFinancials', { purses: data.teamPurses, rosters: data.teamRosters });
        }
    });

    // Auction Engine
    socket.on('syncState', (data) => { io.to(data.roomCode).emit('stateUpdated', data.state); });
    socket.on('placeBid', (data) => { if(rooms[data.roomCode]) io.to(rooms[data.roomCode].hostId).emit('receiveBid', data.teamName); });
    socket.on('skipPlayer', (roomCode) => { io.to(roomCode).emit('playerSkipped'); });
    socket.on('releasePlayer', (roomCode) => { io.to(roomCode).emit('playerReleased'); });
    socket.on('endAuction', (data) => { io.to(data.roomCode).emit('showLeaderboard', data.leaderboard); });

    // Trade Hub
    socket.on('sendTradeRequest', (data) => { io.to(data.roomCode).emit('incomingTrade', data); });
    socket.on('acceptTrade', (data) => { io.to(data.roomCode).emit('tradeCompleted', data); });

    // Text Chat
    socket.on('sendChatMessage', (data) => { io.to(data.roomCode).emit('receiveChatMessage', { sender: data.teamName, text: data.text }); });

    // ==========================================
    // 🎙️ LIVE VOICE CALL LOGIC (WebRTC Signaling)
    // ==========================================
    socket.on('join-voice', (roomCode) => {
        socket.join(`${roomCode}-voice`);
        socket.to(`${roomCode}-voice`).emit('user-joined-voice', socket.id);
        socket.voiceRoom = `${roomCode}-voice`; 
    });

    socket.on('voice-signal', (data) => {
        io.to(data.target).emit('voice-signal', { sender: socket.id, signal: data.signal });
    });

    socket.on('leave-voice', (roomCode) => {
        socket.leave(`${roomCode}-voice`);
        socket.to(`${roomCode}-voice`).emit('user-left-voice', socket.id);
        socket.voiceRoom = null;
    });

    socket.on('disconnect', () => {
        if(socket.voiceRoom) {
            socket.to(socket.voiceRoom).emit('user-left-voice', socket.id);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => { console.log(`🚀 FEEL AUCTION Live on Port ${PORT}`); });