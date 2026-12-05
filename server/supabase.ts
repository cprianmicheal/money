import type { DatabaseSync } from 'node:sqlite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface TableSpec {
  name: string;
  columns: readonly string[];
  boolCols?: readonly string[];
  pruneMissing?: boolean;
}

const SYNC_TABLES: readonly TableSpec[] = [
  {
    name: 'admin_users',
    columns: ['id', 'email', 'password_hash', 'role', 'created_at'],
    pruneMissing: true,
  },
  {
    name: 'users',
    columns: [
      'id',
      'client_code',
      'full_name',
      'email',
      'phone',
      'country',
      'country_code',
      'cash_tag',
      'password_hash',
      'account_status',
      'avatar_url',
      'notify_email',
      'notify_in_app',
      'notify_security',
      'dollar_account',
      'bitcoin_account',
      'transfer_account',
      'preferred_payout_account',
      'payout_choice_requested',
      'payout_choice_prompt',
      'payout_choice_updated_at',
      'created_at',
    ],
    boolCols: ['notify_email', 'notify_in_app', 'notify_security', 'payout_choice_requested'],
  },
  {
    name: 'platform_settings',
    columns: [
      'id',
      'withdrawal_fee_cents',
      'fee_bitcoin_wallet',
      'fee_gift_card_instructions',
      'admin_contact_email',
      'admin_contact_handle',
      'admin_contact_note',
      'updated_at',
    ],
  },
  {
    name: 'demo_activities',
    columns: [
      'id',
      'client_name',
      'cash_tag',
      'avatar_url',
      'message',
      'activity_date',
      'active',
      'sort_order',
      'updated_at',
    ],
    boolCols: ['active'],
    pruneMissing: true,
  },
  {
    name: 'transactions',
    columns: [
      'id',
      'user_id',
      'transaction_type',
      'channel',
      'target_account',
      'amount',
      'status',
      'reference',
      'description',
      'hold_reason',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'loading_requests',
    columns: [
      'id',
      'user_id',
      'amount',
      'cash_tag',
      'payment_reference',
      'target_account',
      'reference',
      'status',
      'description',
      'hold_reason',
      'reviewed_by',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'withdrawal_requests',
    columns: [
      'id',
      'user_id',
      'amount',
      'payout_method',
      'payout_details',
      'reference',
      'status',
      'hold_reason',
      'reviewed_by',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'notifications',
    columns: ['id', 'user_id', 'title', 'message', 'category', 'read_status', 'created_at'],
    boolCols: ['read_status'],
  },
  {
    name: 'admin_activity_logs',
    columns: ['id', 'admin_id', 'admin_email', 'action', 'target_user_id', 'details', 'created_at'],
  },
  {
    name: 'account_notes',
    columns: ['id', 'user_id', 'admin_id', 'admin_email', 'note', 'created_at'],
  },
  {
    name: 'password_reset_tokens',
    columns: ['id', 'user_id', 'token_hash', 'expires_at', 'used', 'created_at'],
    boolCols: ['used'],
  },
  {
    name: 'password_recovery_requests',
    columns: ['id', 'user_id', 'email', 'status', 'dispatched_by', 'created_at', 'updated_at'],
  },
  {
    name: 'sessions',
    columns: ['id', 'token_hash', 'subject_type', 'subject_id', 'subject_email', 'expires_at', 'created_at'],
    pruneMissing: true,
  },
  {
    name: 'withdrawal_fee_payments',
    columns: [
      'id',
      'user_id',
      'withdrawal_request_id',
      'amount_cents',
      'payment_method',
      'gift_card_brand',
      'gift_card_image_url',
      'payment_details',
      'status',
      'admin_note',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'admin_contact_inquiries',
    columns: ['id', 'user_id', 'subject', 'message', 'created_at'],
  },
  {
    name: 'chat_threads',
    columns: ['id', 'user_id', 'escalated', 'escalation_reason', 'updated_at'],
    boolCols: ['escalated'],
  },
  {
    name: 'chat_messages',
    columns: [
      'id',
      'user_id',
      'sender_role',
      'sender_name',
      'message',
      'escalated',
      'read_by_admin',
      'read_by_client',
      'created_at',
    ],
    boolCols: ['escalated', 'read_by_admin', 'read_by_client'],
  },
];

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';
let hydrationPromise: Promise<void> | null = null;
let lastHydratedAt = 0;
let syncQueue: Promise<void> = Promise.resolve();

function normalizeSupabaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (
      parsed.hostname.endsWith('.supabase.co') ||
      parsed.hostname.endsWith('.supabase.in') ||
      /^\/(rest|auth|storage|realtime|functions)\/v1(\/.*)?$/i.test(cleanPath)
    ) {
      return parsed.origin;
    }
    return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return Boolean(url && key);
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL || '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || !key) return null;
  const configKey = `${url}::${key.length}`;
  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedConfigKey = configKey;
  }
  return cachedClient;
}

function toPgRow(row: Record<string, unknown>, spec: TableSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const boolSet = new Set(spec.boolCols || []);
  for (const col of spec.columns) {
    const val = row[col];
    if (boolSet.has(col)) {
      out[col] = Boolean(val);
    } else if (val === undefined) {
      out[col] = null;
    } else {
      out[col] = val;
    }
  }
  return out;
}

function toSqliteValue(val: unknown, isBool: boolean): string | number | null {
  if (val === null || val === undefined) return null;
  if (isBool) return val === true || val === 1 || val === '1' || val === 'true' ? 1 : 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  return String(val);
}

export async function checkSupabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  reason?: string;
}> {
  const rawUrl = process.env.SUPABASE_URL?.trim() || '';
  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!rawUrl && !rawKey) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' };
  }
  if (!rawUrl) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_URL.' };
  }
  if (!rawKey) {
    return { configured: false, connected: false, reason: 'Missing SUPABASE_SERVICE_ROLE_KEY.' };
  }
  const client = getSupabaseAdminClient();
  if (!client) {
    return { configured: false, connected: false, reason: 'SUPABASE_URL is not a valid https:// project URL.' };
  }
  try {
    const { error } = await client.from('platform_settings').select('id').limit(1);
    if (error) {
      const msg = (error.message || '').toLowerCase();
      const code = error.code ? `[${error.code}] ` : '';
      let safeReason = `${code}${error.message || 'Supabase query returned an error.'}`
        .replace(/https?:\/\/\S+/gi, '[url]')
        .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
        .slice(0, 180);
      if (msg.includes('could not find the table') || msg.includes('does not exist') || error.code === '42P01' || error.code === 'PGRST205') {
        safeReason = 'Connected to Supabase, but database tables do not exist yet (paste and run the SQL schema script in Supabase SQL Editor).';
      } else if (msg.includes('invalid api key') || msg.includes('jwt') || msg.includes('unauthorized') || error.code === 'PGRST301') {
        safeReason = 'Invalid SUPABASE_SERVICE_ROLE_KEY or mismatched SUPABASE_URL.';
      } else if (msg.includes('permission denied') || error.code === '42501') {
        const hint = (error.hint || '').toLowerCase();
        if (hint.includes('service_role')) {
          safeReason =
            'Supabase tables are missing GRANT privileges for service_role — run GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role; in Supabase SQL Editor.';
        } else {
          safeReason =
            'Permission denied by Supabase RLS — verify SUPABASE_SERVICE_ROLE_KEY is the service_role key (not anon key).';
        }
      }
      return {
        configured: true,
        connected: false,
        reason: safeReason,
      };
    }
    return { configured: true, connected: true };
  } catch {
    return {
      configured: true,
      connected: false,
      reason: 'Network request to SUPABASE_URL failed (check SUPABASE_URL format: https://your-ref.supabase.co).',
    };
  }
}

export async function ensureSupabaseHydrated(
  db: DatabaseSync,
  options?: { refreshIfOlderThanMs?: number }
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const maxAgeMs = options?.refreshIfOlderThanMs;
  const shouldRefresh =
    typeof maxAgeMs === 'number' && maxAgeMs > 0 && lastHydratedAt > 0 && Date.now() - lastHydratedAt > maxAgeMs;

  if (!hydrationPromise || shouldRefresh) {
    hydrationPromise = (async () => {
      const client = getSupabaseAdminClient();
      if (!client) return;

      try {
        const fetched = new Map<string, Array<Record<string, unknown>>>();
        for (const spec of SYNC_TABLES) {
          const { data, error } = await client.from(spec.name).select('*').order('id', { ascending: true });
          if (error) {
            console.warn(`Supabase hydrate skipped (${spec.name}):`, error.message);
            return;
          }
          fetched.set(spec.name, (data || []) as Array<Record<string, unknown>>);
        }

        const remoteHasCoreData =
          (fetched.get('users')?.length || 0) > 0 ||
          (fetched.get('admin_users')?.length || 0) > 0 ||
          (fetched.get('demo_activities')?.length || 0) > 0;

        if (remoteHasCoreData) {
          db.exec('PRAGMA foreign_keys = OFF');
          db.exec('BEGIN IMMEDIATE');
          try {
            const nowIso = new Date().toISOString();
            for (const spec of SYNC_TABLES) {
              const rows = fetched.get(spec.name) || [];
              if (spec.name === 'sessions') {
                db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(nowIso);
              } else if ((spec.pruneMissing || spec.name === 'platform_settings') && rows.length > 0) {
                db.prepare(`DELETE FROM "${spec.name}"`).run();
              }
              if (rows.length === 0) continue;

              const boolSet = new Set(spec.boolCols || []);
              const placeholders = spec.columns.map(() => '?').join(', ');
              const colList = spec.columns.map((c) => `"${c}"`).join(', ');
              const stmt = db.prepare(
                `INSERT OR REPLACE INTO "${spec.name}" (${colList}) VALUES (${placeholders})`
              );

              for (const row of rows) {
                const values = spec.columns.map((col) => toSqliteValue(row[col], boolSet.has(col)));
                stmt.run(...values);
              }
            }
            db.exec('COMMIT');
          } catch (err) {
            try {
              db.exec('ROLLBACK');
            } catch {
              // ignore
            }
            throw err;
          } finally {
            db.exec('PRAGMA foreign_keys = ON');
          }
        }

        // Seed any empty tables in Supabase from local SQLite defaults
        for (const spec of SYNC_TABLES) {
          const remoteRows = fetched.get(spec.name) || [];
          if (remoteRows.length > 0) continue;
          const localRows = db.prepare(`SELECT * FROM "${spec.name}" ORDER BY id ASC`).all() as Array<
            Record<string, unknown>
          >;
          if (localRows.length > 0) {
            const payload = localRows.map((r) => toPgRow(r, spec));
            const { error } = await client.from(spec.name).upsert(payload, { onConflict: 'id' });
            if (error) {
              console.warn(`Supabase seed sync warning (${spec.name}):`, error.message);
            }
          }
        }

        lastHydratedAt = Date.now();
      } catch (err) {
        console.warn('Supabase startup hydration warning:', err instanceof Error ? err.message : err);
      }
    })();
  }
  return hydrationPromise;
}

export async function lookupSessionInSupabase(
  db: DatabaseSync,
  tokenHash: string,
  expectedType: 'client' | 'admin'
): Promise<{ subject_id: number; subject_email: string } | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('sessions')
      .select('id, token_hash, subject_type, subject_id, subject_email, expires_at, created_at')
      .eq('token_hash', tokenHash)
      .eq('subject_type', expectedType)
      .gt('expires_at', nowIso)
      .maybeSingle();

    if (error || !data) return null;

    db.prepare(
      `INSERT OR REPLACE INTO sessions (id, token_hash, subject_type, subject_id, subject_email, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      Number(data.id),
      String(data.token_hash),
      String(data.subject_type),
      Number(data.subject_id),
      String(data.subject_email),
      String(data.expires_at),
      String(data.created_at)
    );

    return {
      subject_id: Number(data.subject_id),
      subject_email: String(data.subject_email),
    };
  } catch {
    return null;
  }
}

export function syncDatabaseToSupabase(db: DatabaseSync): Promise<void> {
  if (!isSupabaseConfigured()) return Promise.resolve();

  const run = async () => {
    const client = getSupabaseAdminClient();
    if (!client) return;

    for (const spec of SYNC_TABLES) {
      try {
        const localRows = db.prepare(`SELECT * FROM "${spec.name}" ORDER BY id ASC`).all() as Array<
          Record<string, unknown>
        >;
        if (localRows.length > 0) {
          const payload = localRows.map((r) => toPgRow(r, spec));
          const { error } = await client.from(spec.name).upsert(payload, { onConflict: 'id' });
          if (error) {
            console.warn(`Supabase upsert warning (${spec.name}):`, error.message);
            continue;
          }
        }

        if (spec.pruneMissing) {
          const localIds = new Set(localRows.map((r) => Number(r.id)));
          const { data: remoteIds, error: readErr } = await client.from(spec.name).select('id');
          if (!readErr && remoteIds) {
            const staleIds = remoteIds
              .map((r) => Number((r as { id: unknown }).id))
              .filter((id) => Number.isFinite(id) && !localIds.has(id));
            if (staleIds.length > 0) {
              await client.from(spec.name).delete().in('id', staleIds);
            }
          }
        }
      } catch (err) {
        console.warn(`Supabase sync warning (${spec.name}):`, err instanceof Error ? err.message : err);
      }
    }
  };

  syncQueue = syncQueue.then(run, run);
  return syncQueue;
}
