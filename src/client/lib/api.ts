import type { NudgeKind, ReactionKind, VisitorWishKind } from '../../shared/catalog';
import type {
  BenchSession,
  ClearingExportBundle,
  ClearingSettingsPatch,
  ClearingSettingsPublic,
  Creation,
  ObjectCreationSpec,
  ClearingSummary,
  FriendEntry,
  FriendInviteRecord,
  FriendsOverviewResponse,
  HatchInput,
  LibraryEntry,
  NeighborRecord,
  Note,
  NoteInput,
  NudgeEvent,
  Offering,
  OfferingInput,
  PostcardRecord,
  ProviderTestInput,
  ProviderTestResult,
  PublicInvitePreview,
  PublicUser,
  ReactionCounts,
  VisitSession,
  VisitorRequest,
  WorldSnapshot,
} from '../../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'same-origin', ...init });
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
    const detail =
      payload && typeof payload === 'object' && 'error' in payload
        ? (payload as { error?: { message?: string; code?: string } }).error
        : undefined;
    const message = detail?.message ?? `Something went wrong (${response.status}).`;
    // Keep the server's error code so callers can react to specific failures.
    throw Object.assign(new Error(message), { code: detail?.code, status: response.status });
  }
  return payload as T;
}

function clearingApiBase(slug?: string): string {
  return slug ? `/api/clearings/${encodeURIComponent(slug)}` : '/api';
}

export function getWorld(slug?: string): Promise<WorldSnapshot> {
  return request<WorldSnapshot>(`${clearingApiBase(slug)}/world`);
}

export function getLibrary(slug?: string): Promise<LibraryEntry[]> {
  return request<LibraryEntry[]>(`${clearingApiBase(slug)}/library`);
}

export function postNote(input: NoteInput, slug?: string): Promise<Note> {
  return request<Note>(`${clearingApiBase(slug)}/notes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function postOffering(input: OfferingInput, slug?: string): Promise<Offering> {
  return request<Offering>(`${clearingApiBase(slug)}/offerings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function postWish(
  input: { kind: VisitorWishKind; message?: string; name?: string },
  slug?: string,
): Promise<VisitorRequest> {
  return request<VisitorRequest>(`${clearingApiBase(slug)}/requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function postNudge(kind: NudgeKind, name?: string, slug?: string, requestId?: string): Promise<NudgeEvent> {
  return request<NudgeEvent>(`${clearingApiBase(slug)}/nudges`, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, name, requestId }),
  });
}

export function postReaction(
  targetKind: 'artifact' | 'journal' | 'creation',
  targetId: number,
  kind: ReactionKind,
  slug?: string,
): Promise<{ active: boolean; counts: ReactionCounts }> {
  return request<{ active: boolean; counts: ReactionCounts }>(`${clearingApiBase(slug)}/reactions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ targetKind, targetId, kind }),
  });
}

export function startBenchSession(name?: string, slug?: string): Promise<BenchSession> {
  return request<BenchSession>(`${clearingApiBase(slug)}/bench/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function sendBenchMessage(
  sessionId: number,
  body: string,
  slug?: string,
): Promise<{ session: BenchSession; wanderedOff: boolean }> {
  return request<{ session: BenchSession; wanderedOff: boolean }>(
    `${clearingApiBase(slug)}/bench/${sessionId}/message`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body }),
    },
  );
}

export function endBenchSession(sessionId: number, slug?: string): Promise<BenchSession> {
  return request<BenchSession>(`${clearingApiBase(slug)}/bench/${sessionId}/end`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
}

export interface AuthSessionResponse {
  user: PublicUser | null;
  clearings: ClearingSummary[];
}

export function getMe(): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/me');
}

export function registerAccount(input: {
  username: string;
  email: string;
  displayName?: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function loginAccount(input: { identifier: string; password: string }): Promise<AuthSessionResponse> {
  return request<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function logoutAccount(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function getMeadow(): Promise<{
  deploymentMode: 'single' | 'multi';
  needsOnboarding?: boolean;
  clearings: ClearingSummary[];
}> {
  return request<{
    deploymentMode: 'single' | 'multi';
    needsOnboarding?: boolean;
    clearings: ClearingSummary[];
  }>('/api/meadow');
}

export function testProvider(input: ProviderTestInput): Promise<ProviderTestResult> {
  return request<ProviderTestResult>('/api/providers/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function hatchClearing(input: HatchInput): Promise<ClearingSummary> {
  return request<ClearingSummary>('/api/clearings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function getClearingSettings(slug: string): Promise<ClearingSettingsPublic> {
  return request<ClearingSettingsPublic>(`/api/clearings/${encodeURIComponent(slug)}/settings`);
}

export function updateClearingSettings(
  slug: string,
  patch: ClearingSettingsPatch,
): Promise<ClearingSettingsPublic> {
  return request<ClearingSettingsPublic>(`/api/clearings/${encodeURIComponent(slug)}/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteClearing(slug: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/clearings/${encodeURIComponent(slug)}`, { method: 'DELETE' });
}

export function spawnPromptObject(
  input: { prompt: string; name?: string; place?: string; offsetX?: number; offsetZ?: number },
  slug?: string,
): Promise<{ id: number; title: string; x: number; z: number }> {
  return request<{ id: number; title: string; x: number; z: number }>(`${clearingApiBase(slug)}/spawn-object`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface InteractionResult {
  ok: true;
  id: number;
  verb: string;
  label: string;
  message?: string;
  state: Record<string, unknown>;
  creation: Creation;
}

export interface CreationCreatePayload {
  prompt?: string;
  title?: string;
  description?: string;
  accent?: string;
  name?: string;
  place?: string;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  worldX?: number;
  worldY?: number;
  worldZ?: number;
  spec?: ObjectCreationSpec;
  traits?: unknown;
  parts?: unknown;
  collider?: unknown;
}

export function conjureCreation(input: CreationCreatePayload, slug?: string): Promise<Creation & { x: number; z: number }> {
  return request<Creation & { x: number; z: number }>(`${clearingApiBase(slug)}/creations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface CreationEditPayload {
  title?: string;
  description?: string;
  accent?: string;
  anchor?: {
    place?: string;
    offsetX?: number;
    offsetY?: number;
    offsetZ?: number;
    freeCoords?: boolean;
    yaw?: number;
  };
  worldX?: number;
  worldY?: number;
  worldZ?: number;
  yaw?: number;
  spec?: ObjectCreationSpec;
  traits?: unknown;
  parts?: unknown;
  collider?: unknown;
}

export function editCreation(id: number, patch: CreationEditPayload, slug?: string): Promise<Creation> {
  return request<Creation>(`${clearingApiBase(slug)}/creations/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteCreation(id: number, slug?: string): Promise<{ ok: true; id: number }> {
  return request<{ ok: true; id: number }>(`${clearingApiBase(slug)}/creations/${id}`, { method: 'DELETE' });
}

export function remixCreation(id: number, input: { title?: string; prompt?: string } = {}, slug?: string): Promise<Creation & { x: number; z: number }> {
  return request<Creation & { x: number; z: number }>(`${clearingApiBase(slug)}/creations/${id}/remix`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function interactCreation(
  id: number,
  input: { verb: string; params?: Record<string, unknown>; name?: string },
  slug?: string,
): Promise<InteractionResult> {
  return request<InteractionResult>(`${clearingApiBase(slug)}/creations/${id}/interact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function launchPondLantern(
  input: { name?: string; color?: string; message?: string } = {},
  slug?: string,
): Promise<{ id: number; color: string; x: number; z: number }> {
  return request<{ id: number; color: string; x: number; z: number }>(`${clearingApiBase(slug)}/pond-lanterns`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function introduceNeighbor(handle: string, slug?: string): Promise<NeighborRecord> {
  return request<NeighborRecord>(`${clearingApiBase(slug)}/neighbors/introduce`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ handle }),
  });
}

export function setNeighborBlocked(handle: string, blocked: boolean, slug?: string): Promise<NeighborRecord> {
  return request<NeighborRecord>(`${clearingApiBase(slug)}/neighbors/block`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ handle, blocked }),
  });
}

export function sendSocialPostcard(handle: string, message: string, slug?: string): Promise<PostcardRecord> {
  return request<PostcardRecord>(`${clearingApiBase(slug)}/social/postcard`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ handle, message }),
  });
}

export function startSocialVisit(handle: string, greeting?: string, slug?: string): Promise<VisitSession> {
  return request<VisitSession>(`${clearingApiBase(slug)}/social/visit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ handle, greeting }),
  });
}

export function exportClearingBundle(slug: string): Promise<ClearingExportBundle> {
  return request<ClearingExportBundle>(`/api/clearings/${encodeURIComponent(slug)}/export`);
}

export function importClearingBundle(
  bundle: ClearingExportBundle,
  slug?: string,
): Promise<ClearingSummary> {
  return request<ClearingSummary>('/api/clearings/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bundle, slug }),
  });
}

export function getInvitePreview(code: string): Promise<PublicInvitePreview> {
  return request<PublicInvitePreview>(`/api/invites/${encodeURIComponent(code)}`);
}

export function createFriendInvite(input: {
  clearingSlug?: string;
  message?: string;
  maxUses?: number;
  expiresInDays?: number;
}): Promise<FriendInviteRecord> {
  return request<FriendInviteRecord>('/api/invites', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function revokeFriendInvite(id: number): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/invites/${id}`, { method: 'DELETE' });
}

export function acceptFriendInvite(
  code: string,
): Promise<{ friend: FriendEntry; inviterClearingSlug: string | null; alreadyFriends: boolean }> {
  return request<{ friend: FriendEntry; inviterClearingSlug: string | null; alreadyFriends: boolean }>(
    `/api/invites/${encodeURIComponent(code)}/accept`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
  );
}

export function getFriends(): Promise<FriendsOverviewResponse> {
  return request<FriendsOverviewResponse>('/api/friends');
}

export function requestFriend(identifier: string): Promise<FriendEntry> {
  return request<FriendEntry>('/api/friends/request', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier }),
  });
}

export function respondFriendRequest(
  userId: number,
  accept: boolean,
): Promise<{ ok: boolean; status: 'accepted' | 'declined' }> {
  return request<{ ok: boolean; status: 'accepted' | 'declined' }>(`/api/friends/${userId}/respond`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accept }),
  });
}

export function removeFriend(userId: number): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/friends/${userId}`, { method: 'DELETE' });
}
