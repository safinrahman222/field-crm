/**
 * Authentication repository (AUTH-01/03/04/05, design §8.2).
 * No open self-registration: an admin creates the Auth user + profile first.
 */
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { parseOrThrow, signInSchema, resetPasswordSchema, newPasswordSchema } from '../lib/validation';
import { AppError, toAppError } from '../lib/errors';
import { getMeta, setMeta } from '../sync/localDb';
import { STORAGE_KEY_DEVICE_UID } from '../lib/constants';
import { writeAudit } from '../services/audit';
import { isOnline, unwrap } from './_shared';
import type { ProfileRow, RoleRow, UserRoleRow, DeviceRow, RoleCode } from '../types/database';
import type { SignInInput } from '../lib/validation';
import type { SessionUser } from '../types/domain';

/**
 * Return the app-generated stable device UID, creating one on first install.
 * iOS/Windows browsers expose no hardware ID — this UUID + weak fingerprint is
 * the "stable per-device identifier" (design §7.2, Q2).
 */
export async function getOrCreateDeviceUid(): Promise<string> {
  let uid = await getMeta<string>(STORAGE_KEY_DEVICE_UID);
  if (!uid) {
    uid = globalThis.crypto.randomUUID();
    await setMeta(STORAGE_KEY_DEVICE_UID, uid);
  }
  return uid;
}

/** Register this device with status 'pending' for admin approval (AUTH-04). */
export async function registerDevice(platform: 'ios' | 'android' | 'web'): Promise<DeviceRow | null> {
  const deviceUid = await getOrCreateDeviceUid();
  if (!isOnline()) return null;
  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return null;
  const result = await supabase.from('devices').upsert({
    user_id: userId,
    device_uid: deviceUid,
    platform,
    user_agent: navigator.userAgent,
    fingerprint_hash: null,
    binding_status: 'pending',
    first_seen_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
  }, { onConflict: 'device_uid', ignoreDuplicates: true }).select('*').single();
  if (result.error) return null;
  return result.data as DeviceRow;
}

/**
 * Login gate: verify the presented device UID matches the approved device.
 * In demo mode (no Supabase) this returns ok=true so the offline shell works.
 */
export async function verifyDeviceBinding(deviceUid: string): Promise<{ ok: boolean; reason?: string }> {
  if (!isSupabaseConfigured) return { ok: true };
  try {
    const userId = (await supabase.auth.getUser()).data.user?.id;
    if (!userId) return { ok: true };
    const { data, error } = await supabase
      .from('devices')
      .select('binding_status, device_uid')
      .eq('user_id', userId);
    if (error) throw error;
    const devices = data as Pick<DeviceRow, 'binding_status' | 'device_uid'>[];
    const approved = devices.find((device) => device.binding_status === 'approved');
    if (!approved) {
      await writeAudit({ eventType: 'device_unregistered', result: 'denied' });
      return { ok: false, reason: 'AUTH_002' };
    }
    return approved.device_uid === deviceUid
      ? { ok: true }
      : { ok: false, reason: 'AUTH_002' };
  } catch (error) {
    throw toAppError(error);
  }
}

/**
 * Server-first device-binding check (BUG-006).
 *
 * Calls the deployed `privileged-write` Edge Function with action `verify_device`.
 * The function runs `public.check_login_device(p_device_uid, p_user_id)` with the
 * service role, so the binding decision is made from database state rather than
 * from any client-supplied claim. Response shape: `{ ok: true, result: { ok, reason? } }`.
 *
 * Degradation: if the function is not deployed or the network/invoke fails, we log
 * (development only) and fall back to the local `devices` table check so the app
 * keeps working. NOTE: full device-binding enforcement requires deploying
 * `supabase/functions/privileged-write` (see README security notes).
 */
async function verifyDeviceBindingServerFirst(deviceUid: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('privileged-write', {
      body: { action: 'verify_device', deviceUid },
    });
    if (error) {
      if (import.meta.env.DEV) {
        console.warn('[auth] privileged-write verify_device unavailable; using local device check.', error.message);
      }
      return verifyDeviceBinding(deviceUid);
    }
    const envelope = data as { ok?: boolean; result?: { ok?: boolean; reason?: string } | boolean } | null;
    // Explicit denial from the server is final — do NOT fall back to the local check.
    if (envelope && (envelope.ok === false || envelope.result === false || (typeof envelope.result === 'object' && envelope.result?.ok === false))) {
      return { ok: false, reason: 'AUTH_002' };
    }
    if (envelope && envelope.ok === true && typeof envelope.result === 'object' && envelope.result?.ok === true) {
      return { ok: true };
    }
    // Unexpected payload shape: be conservative and use the local check.
    if (import.meta.env.DEV) console.warn('[auth] Unexpected verify_device payload; using local device check.');
    return verifyDeviceBinding(deviceUid);
  } catch (caught) {
    if (import.meta.env.DEV) {
      console.warn('[auth] privileged-write verify_device threw; using local device check.', caught);
    }
    return verifyDeviceBinding(deviceUid);
  }
}

/** Load the signed-in user's profile + roles into a SessionUser. */
export async function loadSessionUser(): Promise<SessionUser | null> {
  if (!isSupabaseConfigured) {
    // Demo mode: reuse the cached display-only session (no tokens stored by us).
    return getMeta<SessionUser>('lastSession');
  }
  const authUser = (await supabase.auth.getUser()).data.user;
  if (!authUser) return null;

  if (!isOnline()) {
    // Offline: reuse the last cached session (never tokens — just display data).
    return getMeta<SessionUser>('lastSession');
  }

  const [profileRes, rolesRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', authUser.id).single(),
    supabase.from('user_roles').select('role_code, is_primary').eq('user_id', authUser.id),
  ]);
  if (profileRes.error) throw toAppError(profileRes.error);
  const profile = profileRes.data as ProfileRow;
  if (!profile.is_active || profile.account_status !== 'active') {
    throw new AppError('AUTH_003');
  }
  if (rolesRes.error) throw toAppError(rolesRes.error);
  const rows = (rolesRes.data ?? []) as Pick<UserRoleRow, 'role_code' | 'is_primary'>[];
  const roles = rows.map((row) => row.role_code);
  if (roles.length === 0) roles.push('employee');

  // Role menu keys/config from the roles table (ADM-09) shape UI visibility.
  const { data: roleRows } = await supabase.from('roles').select('code, menu_keys, can_export')
    .in('code', roles);
  const typedRoles = (roleRows ?? []) as Pick<RoleRow, 'code' | 'menu_keys' | 'can_export'>[];
  const primaryRow = rows.find((row) => row.is_primary);

  const session: SessionUser = {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    employeeCode: profile.employee_code,
    photoPath: profile.photo_path,
    roles,
    primaryRole: primaryRow?.role_code ?? roles[0] as RoleCode,
    orgId: profile.org_id,
    managerId: profile.manager_id,
    deviceUid: await getOrCreateDeviceUid(),
    menuKeys: typedRoles.flatMap((role) => role.menu_keys),
    canExport: typedRoles.some((role) => role.can_export),
  };
  await setMeta('lastSession', session);
  return session;
}

/**
 * Sign in with email + password (AUTH-01 AC1).
 * The device binding is checked immediately after a successful Auth session.
 */
export async function signIn(input: SignInInput): Promise<SessionUser> {
  const parsed = parseOrThrow(signInSchema, input);
  if (!isSupabaseConfigured) {
    // Demo mode: return a local guest session so the whole app is explorable.
    const deviceUid = await getOrCreateDeviceUid();
    const demo: SessionUser = {
      id: '00000000-0000-0000-0000-000000000001',
      email: parsed.email,
      fullName: 'Demo Employee',
      employeeCode: 'DEMO-001',
      photoPath: null,
      roles: ['employee'],
      primaryRole: 'employee',
      orgId: '00000000-0000-0000-0000-000000000000',
      managerId: null,
      deviceUid,
      menuKeys: [],
      canExport: true,
    };
    await setMeta('lastSession', demo);
    return demo;
  }
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.email, password: parsed.password,
  });
  if (error) throw new AppError('AUTH_001', { message: error.message });

  const deviceUid = await getOrCreateDeviceUid();
  // BUG-006: Prefer the server-side check in the `privileged-write` Edge Function
  // (action `verify_device` → public.check_login_device() run with service role),
  // because the local IndexedDB device UID below is client-controlled and cannot be
  // trusted for real enforcement. Full device-binding enforcement REQUIRES deploying
  // supabase/functions/privileged-write. If it is not deployed (404 / invoke error /
  // non-2xx) we degrade gracefully to the local `devices` table check so the app works.
  const binding = await verifyDeviceBindingServerFirst(deviceUid);
  if (!binding.ok) {
    await supabase.auth.signOut();
    throw new AppError('AUTH_002');
  }
  await writeAudit({ eventType: 'login', result: 'success' });
  const session = await loadSessionUser();
  if (!session) throw new AppError('AUTH_003');
  return session;
}

/** Request an email OTP (AUTH-01). Phone OTP requires a configured SMS provider. */
export async function requestOtp(channel: 'email' | 'phone', target: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    if (channel === 'email') {
      const { error } = await supabase.auth.signInWithOtp({ email: target });
      if (error) throw error;
    } else {
      const { error } = await supabase.auth.signInWithOtp({ phone: target });
      if (error) throw new AppError('AUTH_001', {
        message: 'Phone OTP needs an SMS provider configured in Supabase. Use email sign-in meanwhile.',
      });
    }
  } catch (error) {
    throw toAppError(error);
  }
}

/** Verify an email OTP code (AUTH-01 AC3). */
export async function verifyOtp(email: string, token: string): Promise<SessionUser> {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw new AppError('AUTH_001', { message: error.message });
  await writeAudit({ eventType: 'login_otp', result: 'success' });
  const session = await loadSessionUser();
  if (!session) throw new AppError('AUTH_003');
  return session;
}

/** Send a password-reset email (AUTH-03). */
export async function resetPassword(email: string): Promise<void> {
  const parsed = parseOrThrow(resetPasswordSchema, { email });
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.email);
  if (error) throw toAppError(error);
}

/** Set a new password after following a reset link (AUTH-03). */
export async function updatePassword(password: string, confirm: string): Promise<void> {
  parseOrThrow(newPasswordSchema, { password, confirm });
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw toAppError(error);
  await writeAudit({ eventType: 'password_changed', result: 'success' });
}

/** Sign out and clear cached display data (tokens stay in supabase-js storage). */
export async function signOut(clearSharedCache = false): Promise<void> {
  if (isSupabaseConfigured) await supabase.auth.signOut();
  await writeAudit({ eventType: 'logout', result: 'success' });
  if (clearSharedCache) await setMeta('lastSession', null);
}
