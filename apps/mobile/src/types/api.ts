export type ItemType = "event" | "kill_switch" | "task";
export type CaptureMode = "event_or_kill_switch" | "task";
export type RepeatFrequency = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface ItemResponse {
  id: string;
  item_type: ItemType;
  title: string;
  timezone: string;
  provider_used: string | null;
  is_all_day: boolean;
  event_start: string | null;
  event_end: string | null;
  venue: string | null;
  notes: string | null;
  charge_date: string | null;
  cancel_url: string | null;
  alert_lead_hours: number;
  is_canceled: boolean;
  is_completed: boolean;
  linked_event_id: string | null;
  linked_task_id: string | null;
  deadline_at: string | null;
  time_limit_minutes: number | null;
  repeat_frequency: RepeatFrequency;
  repeat_interval: number;
  repeat_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface ItemListResponse {
  items: ItemResponse[];
  total: number;
}

export interface ItemCreateRequest {
  item_type: ItemType;
  title: string;
  timezone: string;
  is_all_day: boolean;
  event_start?: string | null;
  event_end?: string | null;
  venue?: string | null;
  notes?: string | null;
  charge_date?: string | null;
  cancel_url?: string | null;
  alert_lead_hours?: number;
  is_canceled?: boolean;
  is_completed?: boolean;
  linked_event_id?: string | null;
  linked_task_id?: string | null;
  deadline_at?: string | null;
  time_limit_minutes?: number | null;
  repeat_frequency?: RepeatFrequency;
  repeat_interval?: number;
  repeat_until?: string | null;
}

export interface ExtractedItemPreview {
  item_type: ItemType;
  title: string;
  is_all_day: boolean;
  event_start: string | null;
  event_end: string | null;
  venue: string | null;
  notes: string | null;
  charge_date: string | null;
  cancel_url: string | null;
  repeat_frequency: RepeatFrequency;
  repeat_interval: number;
  repeat_until: string | null;
}

export interface ExtractPreviewResponse {
  items: ExtractedItemPreview[];
  provider_used: string;
  timezone: string;
}

export interface ItemBatchCreateRequest {
  items: ItemCreateRequest[];
}

export interface ItemBulkDeleteRequest {
  item_ids: string[];
}

export interface ItemBulkDeleteResponse {
  deleted_count: number;
}

export interface ItemUpdateRequest {
  item_type?: ItemType;
  title?: string;
  timezone?: string;
  is_all_day?: boolean;
  event_start?: string | null;
  event_end?: string | null;
  venue?: string | null;
  notes?: string | null;
  charge_date?: string | null;
  cancel_url?: string | null;
  alert_lead_hours?: number;
  is_canceled?: boolean;
  is_completed?: boolean;
  linked_event_id?: string | null;
  linked_task_id?: string | null;
  deadline_at?: string | null;
  time_limit_minutes?: number | null;
  repeat_frequency?: RepeatFrequency;
  repeat_interval?: number;
  repeat_until?: string | null;
}

export interface ProviderFailureDetail {
  provider: string;
  status_code: number | null;
  reason: string;
  retry_at: string | null;
}

export interface ApiErrorResponse {
  detail: string;
  code: string;
  provider_errors: ProviderFailureDetail[] | null;
  retry_at: string | null;
}

export interface HealthResponse {
  status: string;
  service: string;
}

export interface HeatmapDay {
  date: string;
  count: number;
  missed: number;
  level: number;
}

export interface WeeklyBar {
  label: string;
  date: string;
  completed: number;
  missed: number;
}

export interface DayActivityItem {
  id: string;
  title: string;
  item_type: ItemType;
  is_deleted?: boolean;
}

export interface DayActivityDetail {
  done: DayActivityItem[];
  missed: DayActivityItem[];
}

export interface AnalyticsResponse {
  done_today: number;
  total_tasks_completed: number;
  current_streak_days: number;
  upcoming_events_count: number;
  active_kill_switches_count: number;
  missed_this_week: number;
  weekly_completion_rate: number;
  missed_task_reasons: Record<string, string>;
  day_details?: Record<string, DayActivityDetail>;
  heatmap: HeatmapDay[];
  weekly_bars: WeeklyBar[];
}
