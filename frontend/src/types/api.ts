export type ItemType = "event" | "kill_switch";

export interface ItemResponse {
  id: string;
  item_type: ItemType;
  title: string;
  image_url: string;
  timezone: string;
  provider_used: string | null;
  is_all_day: boolean;
  event_start: string | null;
  event_end: string | null;
  venue: string | null;
  notes: string | null;
  charge_date: string | null;
  cancel_url: string | null;
  is_canceled: boolean;
  created_at: string;
  updated_at: string;
}

export interface ItemListResponse {
  items: ItemResponse[];
  total: number;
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
  is_canceled?: boolean;
}

export interface ProviderFailureDetail {
  provider: string;
  status_code: number | null;
  reason: string;
}

export interface ApiErrorResponse {
  detail: string;
  code: string;
  provider_errors: ProviderFailureDetail[] | null;
}

export interface HealthResponse {
  status: string;
  service: string;
}
