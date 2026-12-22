import { mergeReports, type AnalyticsPage } from '../utils/quizAnalytics';
import { rememberNextCursor } from '../utils/pagination';
import toast from 'react-hot-toast';
import type { AdminSupportMutationResponse, AdminReportMutationResponse } from "../types";
import type {
  AdminFinancesParams,
  AdminFinancesResponse,
  AdminGrantProPayload,
  AdminGrantProResponse,
  AdminModerateQuizPayload,
  AdminModerateQuizResponse,
  AdminOperationResponse,
  AdminOverview,
  AdminPromocodeCreatePayload,
  AdminPromocodeItem,
  AdminPromocodesResponse,
  AdminPromocodeTogglePayload,
  AdminQuizzesParams,
  AdminQuizzesResponse,
  AdminReportsParams,
  AdminReportsResponse,
  AdminSessionResponse,
  AdminStaffSession,
  AdminSupportParams,
  AdminSupportResponse,
  AdminUpdateUserStatusPayload,
  AdminUpdateUserStatusResponse,
  AdminUsersParams,
  AdminUsersResponse,
  PublicQuiz,
  Plan, Payment, Subscription, Entitlement,
  QuizData,
  SubscriptionStatus,
  SupportTicketCategory,
  SupportTicketMessage,
  UserSupportTicket,
} from '../types';

import { getApiBaseUrl } from './quizGenerator/env';

const API_BASE = getApiBaseUrl();

type QueryValue = string | number | boolean | null | undefined;
type QuizMutationPayload = Partial<Pick<Quiz, 'name' | 'visibility' | 'is_favorite' | 'quiz_data'>> & Record<string, unknown>;
type ResultMutationPayload = Record<string, unknown>;
type AiProxyPayload = {
  model: string;
  prompt: string;
  type: 'json' | 'text';
  expectJson: boolean;
};
type BillingEntitlementResponse = {
  tier: 'free' | 'pro';
  plan_id?: string;
  status?: SubscriptionStatus;
  current_period_end?: string | null;
  quizzes_limit: number | null;
  ai_questions_limit: number;
  has_media_upload?: boolean;
  source?: Entitlement['source'];
  plans?: Plan[];
  subscription?: Subscription | null;
  features?: Entitlement['features'];
};
type AdminSupportReplyResponse = AdminSupportMutationResponse & { staff: AdminStaffSession; message: SupportTicketMessage; generated_at: string };
type AdminPromocodeMutationResponse = { staff: AdminStaffSession; promocode: AdminPromocodeItem; generated_at: string };

function withQuery(path: string, params?: object): string {
  const entries = Object.entries(params ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (entries.length === 0) return path;
  const query = new URLSearchParams();
  for (const [key, value] of entries as Array<[string, QueryValue]>) query.set(key, String(value));
  return `${path}?${query.toString()}`;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (!API_BASE) {
    throw new Error('VITE_API_URL is not configured');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const requestId = error.request_id || response.headers.get('X-Request-ID');
    throw Object.assign(new Error(`${error.error || `API error: ${response.status}`}${requestId ? ` (ID: ${requestId})` : ''}`), { status: response.status, code: error.error });
  }

  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (path.startsWith('/admin/')) {
    const { validateAdminEntity } = await import('../yc-functions/_shared/admin-contracts');
    validateAdminEntity(data);
    if (options.method && options.method !== 'GET') toast.success('Изменения сохранены');
  }
  return data;
}

interface Quiz {
  user_id?: string;
  node_count?: number;
  question_count?: number;
  template_id?: string;
  revision?: number;
  has_published_version?: boolean;
  moderation_status?: string;
  published_at?: string;
  id: string;
  name: string;
  visibility: string;
  is_favorite: boolean;
  quiz_data: QuizData;
  created_at: string;
  updated_at: string;
}

interface AssetItem {
  name: string;
  key: string;
  url: string;
  type: 'image' | 'audio' | 'video';
  created_at: string;
  folder: string;
}

interface QuizPage<T> {
  items: T[];
  next_cursor: string | null;
  total?: number;
  facets?: { templates: string[]; keywords: string[] };
}
type ListOptions = { q?: string; limit?: number; cursor?: string; featured?: boolean; template?: string; keyword?: string; facets?: boolean };
async function quizPage<T>(params: ListOptions & { public?: boolean; summary?: boolean }, signal?: AbortSignal): Promise<QuizPage<T>> {
  const result = await apiRequest<QuizPage<T> | T[]>(withQuery('/quizzes', { ...params, paged: true }), { signal });
  return Array.isArray(result) ? { items: result, next_cursor: null } : result;
}

async function collectQuizzes<T extends {id: string}>(params: ListOptions & { public?: boolean; summary?: boolean }, signal?: AbortSignal) {
  const byId = new Map<string, T>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page: QuizPage<T> = await quizPage<T>({ ...params, cursor }, signal);
    rememberNextCursor(seen, page.next_cursor, 'квизов');
    for (const row of page.items) byId.set(row.id, row);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return Array.from(byId.values());
}

export const api = {
  // ─── Quizzes ────────────────────────────────────────────────
  listQuizzes: (q?: string, signal?: AbortSignal) => collectQuizzes<Quiz>({ q }, signal),
  getQuiz: (id: string, view?: 'player') => apiRequest<Quiz>(withQuery(`/quizzes/${id}`, { view })),
  createQuiz: (data: QuizMutationPayload) => apiRequest<Quiz>('/quizzes', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateQuiz: (id: string, data: Omit<QuizMutationPayload, 'quiz_data'> & { quiz_data?: Partial<QuizData> }) => apiRequest<Quiz>(`/quizzes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  deleteQuiz: (id: string) => apiRequest<void>(`/quizzes/${id}`, {
    method: 'DELETE',
  }),
  listPublicQuizzes: (options: ListOptions = {}, signal?: AbortSignal) =>
    collectQuizzes<PublicQuiz>({ public: true, summary: true, ...options }, signal),
  publicQuizPage: (options: ListOptions = {}, signal?: AbortSignal) =>
    quizPage<PublicQuiz>({ public: true, summary: true, ...options }, signal),

  // ─── Results ────────────────────────────────────────────────
  saveResult: (data: ResultMutationPayload) => apiRequest<{ id: string; score: number }>('/results', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  async getQuizAnalytics(quizId: string, from?: string, signal?: AbortSignal) {
    const all: AnalyticsPage = { sessions: [], results: [] };
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page: AnalyticsPage = await apiRequest<AnalyticsPage>(
        withQuery('/results', { quiz_id: quizId, from, until: all.until, cursor }), {signal});
      rememberNextCursor(seen, page.next_cursor, 'аналитики');
      all.sessions.push(...page.sessions);
      all.results.push(...page.results);
      all.summary ??= page.summary;
      all.until ??= page.until;
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    const plays = mergeReports(all);
    if (!all.summary || all.summary.totalSessions !== plays.length)
      throw new Error('Получена неполная статистика. Обновите данные перед экспортом.');
    return { plays, summary: all.summary };
  },

  // ─── Billing ────────────────────────────────────────────────
  paymentStatus: (orderId: string, signal?: AbortSignal) =>
    apiRequest<{ status: Payment['status']; applied: boolean }>('/billing/payment-status', {
      method: 'POST', signal, body: JSON.stringify({ order_id: orderId }),
    }),
  paymentHistory: (signal?: AbortSignal) => apiRequest<Payment[]>('/billing/payment-history', {method:'POST',signal}),
  createCheckout: (plan: string, paymentMethod: 'sbp' | 'any', expectedPrice?: number) => apiRequest<{ confirmation_url: string; payment_id: string; amount: number; currency: string }>('/billing/create-checkout', {
    method: 'POST',
    body: JSON.stringify({ plan, payment_method: paymentMethod, expected_price_kopecks: expectedPrice }),
  }),
  getEntitlement: () => apiRequest<BillingEntitlementResponse>('/billing/get-entitlement', {
    method: 'POST',
  }),
  cancelSubscription: () => apiRequest<{ ok: boolean; current_period_end: string; cancel_at_period_end: boolean }>('/billing/cancel-subscription', {
    method: 'POST',
  }),
  redeemPromo: (code: string) => apiRequest<{ ok: true; grant: { plan: string; valid_until: string } }>('/billing/redeem-promo', {
    method: 'POST',
    body: JSON.stringify({ code }),
  }),

  // ─── AI ─────────────────────────────────────────────────────
  aiProxy: (payload: AiProxyPayload, signal?: AbortSignal) => apiRequest<{ result: string; used: number; limit: number }>('/ai-proxy', {
    method: 'POST',
    signal,
    body: JSON.stringify(payload),
  }),

  // ─── Upload ─────────────────────────────────────────────────
  getUploadUrl: (filename: string, contentType: string) =>
    apiRequest<{ uploadUrl: string; publicUrl: string; key: string }>('/upload', {
      method: 'POST',
      body: JSON.stringify({ action: 'upload-url', filename, contentType }),
    }),
  listAssets: (path = '') => apiRequest<{ assets: AssetItem[] }>('/upload', {
    method: 'POST',
    body: JSON.stringify({ action: 'list', path }),
  }),
  deleteAsset: (key: string) => apiRequest<{ deleted: true }>('/upload', {
    method: 'POST',
    body: JSON.stringify({ action: 'delete', key }),
  }),
  moveAsset: (sourceKey: string, targetPath: string) => apiRequest<{ moved: true; asset: AssetItem }>('/upload', {
    method: 'POST',
    body: JSON.stringify({ action: 'move', sourceKey, targetPath }),
  }),
  createAssetFolder: (path: string) => apiRequest<{ created: true }>('/upload', {
    method: 'POST',
    body: JSON.stringify({ action: 'create-folder', path }),
  }),

  // ─── Support ────────────────────────────────────────────────
  listSupportTickets: () => apiRequest<UserSupportTicket[]>('/support/tickets'),
  listSupportMessages: (ticketId: string) => apiRequest<SupportTicketMessage[]>(`/support/tickets/${ticketId}/messages`),
  createSupportTicket: (input: {
    email: string | null;
    subject: string;
    category: SupportTicketCategory;
    message: string;
  }) => apiRequest<UserSupportTicket>('/support/tickets', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  sendSupportMessage: (ticketId: string, body: string) => apiRequest<SupportTicketMessage>(`/support/tickets/${ticketId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  }),

  // ─── Admin ─────────────────────────────────────────────────
  adminSession: () => apiRequest<AdminSessionResponse>('/admin/session'),
  adminOverview: () => apiRequest<AdminOverview>('/admin/overview'),
  adminUsers: (params?: AdminUsersParams) => apiRequest<AdminUsersResponse>(withQuery('/admin/users', params)),
  adminQuizzes: (params?: AdminQuizzesParams) => apiRequest<AdminQuizzesResponse>(withQuery('/admin/quizzes', params)),
  adminReports: (params?: AdminReportsParams) => apiRequest<AdminReportsResponse>(withQuery('/admin/reports', params)),
  adminSupport: (params?: AdminSupportParams) => apiRequest<AdminSupportResponse>(withQuery('/admin/support', params)),
  adminFinances: (params?: AdminFinancesParams) => apiRequest<AdminFinancesResponse>(withQuery('/admin/finances', params)),
  updateAdminUserStatus: (payload: AdminUpdateUserStatusPayload) => apiRequest<AdminUpdateUserStatusResponse>('/admin/user-status', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  moderateAdminQuiz: (payload: AdminModerateQuizPayload) => apiRequest<AdminModerateQuizResponse>('/admin/quiz-moderation', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateAdminReportStatus: (payload: { report_id: string; status: string; resolution?: string }) => apiRequest<AdminReportMutationResponse>('/admin/report-status', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateAdminSupportStatus: (payload: { ticket_id: string; status: string; internal_note?: string; resolution?: string }) => apiRequest<AdminSupportMutationResponse>('/admin/support-status', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  replyToAdminSupport: (payload: { ticket_id: string; body: string }) => apiRequest<AdminSupportReplyResponse>('/admin/support-reply', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  grantAdminPro: (payload: AdminGrantProPayload) => apiRequest<AdminGrantProResponse>('/admin/grant-pro', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  adminPromocodes: (params?: AdminUsersParams) => apiRequest<AdminPromocodesResponse>(withQuery('/admin/promocodes', params)),
  createAdminPromocode: (payload: AdminPromocodeCreatePayload) => apiRequest<AdminPromocodeMutationResponse>('/admin/promocode-create', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  toggleAdminPromocode: (payload: AdminPromocodeTogglePayload) => apiRequest<AdminPromocodeMutationResponse>('/admin/promocode-toggle', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  deleteAdminPromocode: (code: string) => apiRequest<AdminOperationResponse>(withQuery('/admin/promocode-delete', { code }), {
    method: 'POST',
  }),
};
