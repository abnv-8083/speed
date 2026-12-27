const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

let ioInstance = null;

/**
 * Initialize Socket.IO for the WhatsApp Manager live inbox without conflicting
 * with the existing native WebSocket server on `/ws`.
 * `destroyUpgrade: false` ensures Engine.IO ignores `/ws` upgrade frames.
 */
function initWhatsAppSocket(server) {
  if (ioInstance) return ioInstance;

  const io = new Server(server, {
    path: '/socket.io',
    destroyUpgrade: false,
    cors: {
      origin: process.env.FRONTEND_URL || '*',
      credentials: true,
    },
  });

  // Authenticate Socket.IO connections with the same CRM JWT
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = {
        id:    decoded.id,
        email: decoded.email,
        name:  decoded.name,
        role:  decoded.role || 'admin',
      };
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    socket.join('whatsapp:crm');

    socket.on('conversation:join', (conversationId) => {
      if (conversationId) socket.join(`conv:${conversationId}`);
    });

    socket.on('conversation:leave', (conversationId) => {
      if (conversationId) socket.leave(`conv:${conversationId}`);
    });
  });

  ioInstance = io;
  console.log('✅  Socket.IO initialized on /socket.io (WhatsApp Live Inbox)');
  return io;
}

function getIO() {
  return ioInstance;
}

function emitWhatsAppEvent(event, payload, conversationId = null) {
  if (!ioInstance) return;
  ioInstance.to('whatsapp:crm').emit(event, payload);
  if (conversationId) {
    ioInstance.to(`conv:${conversationId}`).emit(event, payload);
  }
}

module.exports = {
  initWhatsAppSocket,
  getIO,
  emitWhatsAppEvent,
};
