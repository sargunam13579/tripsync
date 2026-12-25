import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import { Capacitor } from '@capacitor/core';

const STORAGE_SERVER_KEY = 'tripsync_server_url';
const STORAGE_TOKEN_KEY = 'tripsync_token';
const DEFAULT_CLOUD_URL = 'https://tripsync-5z4z.onrender.com';

function normalizeServerUrl(url?: string | null): string {
  if (!url) return '';
  return url.trim().replace(/\/+$/, '');
}

export function getServerBaseUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_SERVER_KEY);
    if (saved && saved.trim()) return normalizeServerUrl(saved);
  } catch {}
  const envUrl = (import.meta as any).env?.VITE_API_URL;
  if (envUrl && String(envUrl).trim()) {
    return normalizeServerUrl(envUrl);
  }
  if (Capacitor.isNativePlatform()) {
    return DEFAULT_CLOUD_URL;
  }
  return '';
}

let socket: Socket | null = null;

export function setServerBaseUrl(url: string) {
  const normalized = normalizeServerUrl(url);
  try {
    if (normalized) {
      localStorage.setItem(STORAGE_SERVER_KEY, normalized);
    } else {
      localStorage.removeItem(STORAGE_SERVER_KEY);
    }
  } catch {}

  api.defaults.baseURL = normalized ? `${normalized}/api` : '/api';
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(STORAGE_TOKEN_KEY, token);
      api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    } else {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      delete api.defaults.headers.common['Authorization'];
    }
  } catch {}
}

const initialBase = getServerBaseUrl();

export const api = axios.create({
  baseURL: initialBase ? `${initialBase}/api` : '/api',
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json'
  }
});

const existingToken = getStoredToken();
if (existingToken) {
  api.defaults.headers.common['Authorization'] = `Bearer ${existingToken}`;
}

api.interceptors.response.use(
  (response) => {
    if (typeof response.data === 'string' && response.data.trim().startsWith('<')) {
      return Promise.reject(new Error('SERVER_NOT_CONFIGURED'));
    }
    return response;
  },
  (error) => Promise.reject(error)
);

export const getSocket = (): Socket => {
  if (!socket) {
    const base = getServerBaseUrl();
    const socketOrigin = base || window.location.origin;
    socket = io(socketOrigin, {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
      timeout: 20000
    });
  }
  return socket;
};

export const resetSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};
