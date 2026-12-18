import { io } from 'socket.io-client';
import { hasLiveSocketBackend, socketOrigin } from './api';

const NOOP_SOCKET = {
  on() {},
  off() {},
  emit() {},
  disconnect() {},
};

let socket;
export function getSocket() {
  if (!hasLiveSocketBackend()) {
    return NOOP_SOCKET;
  }
  if (!socket) {
    socket = io(socketOrigin(), {
      autoConnect: true,
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
  }
  return socket;
}
