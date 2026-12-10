// Same-origin in production builds (nginx proxies /api and /ws to the
// backend). The Vite dev server keeps pointing directly at the backend.
const configured = import.meta.env.VITE_API_URL as string | undefined;
export const API_BASE = configured ?? (import.meta.env.DEV ? 'http://localhost:8000' : '');

export const apiUrl = (path: string) => `${API_BASE}${path}`;

export const interviewSocketUrl = () => {
  const configuredWs = import.meta.env.VITE_WS_URL as string | undefined;
  if (configuredWs) return configuredWs;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/interview`;
};
