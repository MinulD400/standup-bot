export type ConversationState =
  | 'WAITING_FOR_PARTICIPANT'
  | 'ASK_YESTERDAY_UPDATE'
  | 'ASK_TODAY_PLAN'
  | 'ASK_BLOCKERS'
  | 'CONFIRM_UNCLEAR_DETAILS'
  | 'NEXT_PARTICIPANT'
  | 'SESSION_COMPLETE';

export type VerificationState = 'reported' | 'verified' | 'needs_confirmation' | 'confirmed';

export interface HealthStatus {
  voice?: { requests_left?: number; requests_limit?: number; error?: string } | null;
  status: string;
  jira_configured: boolean;
  jira_read_only: boolean;
  teams_adapter_configured: boolean;
  ai: string;
  persist_reports: boolean;
  simulation_enabled: boolean;
}

export interface Participant {
  id: number;
  display_name: string;
  email: string | null;
  jira_account_id: string | null;
  active: boolean;
}

export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  status_category: string;
  assignee: string | null;
  priority: string | null;
  issue_type: string | null;
  updated: string | null;
}

export interface SessionSnapshot {
  state: ConversationState;
  current_speaker: string | null;
  progress: { completed: number; total: number; current_index: number };
  jira_available: boolean;
  participants: Array<{ name: string; status: 'waiting' | 'active' | 'done' | 'skipped' }>;
}

export interface Meeting {
  id: string;
  title: string;
  join_url: string | null;
  status: string;
  participant_ids: number[];
  adapter_call_id: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  session: SessionSnapshot | null;
}

export interface UtteranceReply {
  say: string | null;
  state: ConversationState;
  current_speaker: string | null;
  ignored: boolean;
  complete: boolean;
}

export interface YesterdayItem {
  issue_key: string | null;
  reported_update: string;
  claimed_status: 'done' | 'in_review' | 'in_progress' | null;
  verification: VerificationState;
  jira_status: string | null;
  jira_summary: string | null;
  needs_confirmation: boolean;
  note: string | null;
}

export interface TodayItem {
  issue_key: string | null;
  reported_plan: string;
  verification: VerificationState;
  jira_status: string | null;
  jira_summary: string | null;
  needs_confirmation: boolean;
  note: string | null;
}

export interface BlockerItem {
  description: string;
  related_team: string | null;
}

export interface SuggestedJiraUpdate {
  issue_key: string;
  current_status: string | null;
  suggested_status: string;
  reason: string;
}

export interface ParticipantUpdate {
  participant: string;
  yesterday: YesterdayItem[];
  today: TodayItem[];
  blockers: BlockerItem[];
  suggested_jira_updates: SuggestedJiraUpdate[];
  skipped: boolean;
  completed: boolean;
}

export interface ReportListItem {
  id: string;
  meeting_id: string;
  title: string;
  date: string;
  approved_by: string;
  approved_at: string;
}

export interface ParticipantSummary {
  notes?: string[]; // their own words
  participant: string;
  status: string;
  reported: string[];
  verified: string[];
  needs_confirmation: string[];
  today_plan: string[];
  blockers: BlockerItem[];
  suggested_jira_updates: SuggestedJiraUpdate[];
}

export interface ApprovedReport {
  id: string;
  meeting_id: string;
  title: string;
  date: string;
  approved_by: string;
  approved_at: string;
  executive_summary: string;
  participants: ParticipantSummary[];
  blockers: Array<{ participant: string; description: string; related_team: string | null }>;
  action_items: string[];
  organiser_notes: string | null;
  persisted: boolean;
  summary_document?: string | null;
}
