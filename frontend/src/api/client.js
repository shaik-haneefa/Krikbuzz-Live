import axios from 'axios';
import { getEnv } from './env';

const { VITE_API_URL, VITE_WS_URL } = getEnv();
const API_BASE_URL = VITE_API_URL.replace(/\/$/, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json'
  }
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('krikbuzz_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.error || err?.message || fallback;
}

export function buildWsUrl(matchId, sinceSeq = 0) {
  const configuredWs = VITE_WS_URL.replace(/\/$/, '');
  if (configuredWs) {
    return `${configuredWs}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(sinceSeq)}`;
  }

  if (API_BASE_URL) {
    const wsBase = API_BASE_URL.replace(/^http/i, 'ws');
    return `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(sinceSeq)}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(sinceSeq)}`;
}

export default api;
