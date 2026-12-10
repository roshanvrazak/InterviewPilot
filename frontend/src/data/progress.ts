import { useEffect, useState } from 'react';
import { apiUrl } from '../api';

export interface PracticeHistory {
  id: string;
  role_name: string | null;
  interview_type: string | null;
  started_at: string | null;
  status: string | null;
  overall_score?: number | null;
}

export interface ProgressAnalytics {
  /** The existing API counts only completed interviews. */
  total_interviews: number;
  average_score: number | null;
}

type Resource<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error' }
  | { status: 'unauthorized' };

export const isScore = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10;

function parseHistory(value: unknown): PracticeHistory[] {
  if (!Array.isArray(value)) throw new Error('Invalid history');
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string') throw new Error('Invalid history');
    const text = (field: string) => {
      const value: unknown = Reflect.get(item, field);
      return typeof value === 'string' ? value : null;
    };
    const score: unknown = Reflect.get(item, 'overall_score');
    return {
      id: item.id,
      role_name: text('role_name'),
      interview_type: text('interview_type'),
      started_at: text('started_at'),
      status: text('status'),
      overall_score: isScore(score) ? score : null,
    };
  });
}

function parseAnalytics(value: unknown): ProgressAnalytics {
  if (!value || typeof value !== 'object' || !('total_interviews' in value) ||
      typeof value.total_interviews !== 'number' || !Number.isInteger(value.total_interviews) ||
      value.total_interviews < 0) throw new Error('Invalid analytics');
  return {
    total_interviews: value.total_interviews,
    average_score: 'average_score' in value && isScore(value.average_score) ? value.average_score : null,
  };
}

async function fetchProgress<T>(path: string, token: string, signal: AbortSignal, parse: (value: unknown) => T): Promise<Resource<T>> {
  try {
    const response = await fetch(apiUrl(`/api/dashboard/${path}`), {
      headers: { Authorization: `Bearer ${token}` }, signal,
    });
    if (response.status === 401) return { status: 'unauthorized' };
    if (!response.ok) return { status: 'error' };
    return { status: 'ready', data: parse(await response.json()) };
  } catch {
    return { status: 'error' };
  }
}

/** Account-scoped requests; neither a late result nor a logout can reveal another account's activity. */
export function useProgress(token: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    token: string | null;
    history: Resource<PracticeHistory[]>;
    analytics: Resource<ProgressAnalytics>;
  }>({ token: null, history: { status: 'loading' }, analytics: { status: 'loading' } });

  useEffect(() => {
    const controller = new AbortController();
    setState({ token, history: { status: 'loading' }, analytics: { status: 'loading' } });
    if (token) {
      const load = async () => {
        // Resolve independently so a failed endpoint does not hide the other one's data.
        await Promise.all([
          fetchProgress('history', token, controller.signal, parseHistory).then(history => {
            if (!controller.signal.aborted) setState(current => ({ ...current, history }));
          }),
          fetchProgress('analytics', token, controller.signal, parseAnalytics).then(analytics => {
            if (!controller.signal.aborted) setState(current => ({ ...current, analytics }));
          }),
        ]);
      };
      void load();
    }
    return () => controller.abort();
  }, [token, attempt]);

  // Guard during render too: effects clean up only after the account-changing render.
  const visible: Pick<typeof state, 'history' | 'analytics'> = state.token === token && token
    ? state : { history: { status: 'loading' }, analytics: { status: 'loading' } };
  return { ...visible, retry: () => setAttempt(value => value + 1) };
}
