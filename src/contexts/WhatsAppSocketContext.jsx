import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { getToken } from '../api';
import { WhatsAppSocketContext } from '../hooks/useWhatsAppSocket';

const BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

export function WhatsAppSocketProvider({ children }) {
  const socketRef = useRef(null);
  const listenersRef = useRef(new Map());
  const [connected, setConnected] = useState(false);

  const connect = useCallback(() => {
    const token = getToken();
    if (!token) return;
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    const socket = io(BASE_URL, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
    });

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    const events = [
      'message:new',
      'message:updated',
      'message:status',
      'conversation:updated',
      'automation:executed',
    ];

    events.forEach((evt) => {
      socket.on(evt, (payload) => {
        const set = listenersRef.current.get(evt);
        if (set) {
          for (const cb of set) {
            try {
              cb(payload);
            } catch (err) {
              console.error(`Socket.IO listener error [${evt}]:`, err);
            }
          }
        }
      });
    });

    socketRef.current = socket;
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [connect]);

  const on = useCallback((event, handler) => {
    if (!listenersRef.current.has(event)) {
      listenersRef.current.set(event, new Set());
    }
    listenersRef.current.get(event).add(handler);
    return () => {
      const set = listenersRef.current.get(event);
      if (set) set.delete(handler);
    };
  }, []);

  const joinConversation = useCallback((conversationId) => {
    if (socketRef.current?.connected && conversationId) {
      socketRef.current.emit('conversation:join', conversationId);
    }
  }, []);

  const leaveConversation = useCallback((conversationId) => {
    if (socketRef.current?.connected && conversationId) {
      socketRef.current.emit('conversation:leave', conversationId);
    }
  }, []);

  return (
    <WhatsAppSocketContext.Provider
      value={{ connected, reconnect: connect, on, joinConversation, leaveConversation }}
    >
      {children}
    </WhatsAppSocketContext.Provider>
  );
}
