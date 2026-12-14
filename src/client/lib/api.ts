import type { Note, NoteInput, Offering, OfferingInput, WorldSnapshot } from '../../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error('The clearing is out of reach. Check your connection and try again.');
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? ((payload as { error?: { message?: string } }).error?.message ?? 'Something went wrong.')
        : `Something went wrong (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

export function getWorld(): Promise<WorldSnapshot> {
  return request<WorldSnapshot>('/api/world');
}

export function postNote(input: NoteInput): Promise<Note> {
  return request<Note>('/api/notes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function postOffering(input: OfferingInput): Promise<Offering> {
  return request<Offering>('/api/offerings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}
