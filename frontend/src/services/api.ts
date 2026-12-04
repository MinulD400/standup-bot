import type {
  ApprovedReport,
  HealthStatus,
  JiraIssue,
  Meeting,
  Participant,
  ParticipantUpdate,
  ReportListItem,
  UtteranceReply,
} from '../types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  health: () => request<HealthStatus>('/api/health'),

  // Participants
  listParticipants: () => request<Participant[]>('/api/participants'),
  createParticipant: (body: { display_name: string; email?: string | null; jira_account_id?: string | null }) =>
    request<Participant>('/api/participants', { method: 'POST', body: JSON.stringify(body) }),
  deleteParticipant: (id: number) => request<void>(`/api/participants/${id}`, { method: 'DELETE' }),

  // Meetings
  listMeetings: () => request<Meeting[]>('/api/meetings'),
  getMeeting: (id: string) => request<Meeting>(`/api/meetings/${id}`),
  createMeeting: (body: { title: string; join_url?: string | null; participant_ids: number[] }) =>
    request<Meeting>('/api/meetings', { method: 'POST', body: JSON.stringify(body) }),
  joinMeeting: (id: string) => request<Meeting>(`/api/meetings/${id}/join`, { method: 'POST' }),
  startMeeting: (id: string) => request<UtteranceReply>(`/api/meetings/${id}/start`, { method: 'POST' }),
  simulateUtterance: (id: string, body: { speaker?: string | null; text: string }) =>
    request<UtteranceReply>(`/api/meetings/${id}/simulate`, { method: 'POST', body: JSON.stringify(body) }),
  getUpdates: (id: string) => request<ParticipantUpdate[]>(`/api/meetings/${id}/updates`),
  replaceUpdate: (id: string, participant: string, update: ParticipantUpdate) =>
    request<ParticipantUpdate>(`/api/meetings/${id}/updates/${encodeURIComponent(participant)}`, {
      method: 'PUT',
      body: JSON.stringify(update),
    }),
  approveMeeting: (id: string, body: { approved_by: string; organiser_notes?: string | null }) =>
    request<ApprovedReport>(`/api/meetings/${id}/approve`, { method: 'POST', body: JSON.stringify(body) }),

  // Jira (read-only)
  jiraStatus: () => request<{ configured: boolean; read_only: boolean }>('/api/jira/status'),
  getJiraIssue: (key: string) => request<JiraIssue>(`/api/jira/issues/${encodeURIComponent(key)}`),
  getUserJiraIssues: (accountId: string) =>
    request<JiraIssue[]>(`/api/jira/users/${encodeURIComponent(accountId)}/issues`),
  getSprintJiraIssues: (boardId: number) => request<JiraIssue[]>(`/api/jira/sprints/${boardId}/issues`),

  // Reports
  listReports: () => request<ReportListItem[]>('/api/reports'),
  getReport: (id: string) => request<ApprovedReport>(`/api/reports/${id}`),
};
