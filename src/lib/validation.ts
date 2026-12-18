/**
 * Zod schemas shared between forms and repositories (design §7.5 / §8.1).
 *
 * The same schema validates UI input and the repository payload; TypeScript
 * types are inferred from it so a form and its API contract cannot drift.
 */
import { z } from 'zod';
import { AppError } from './errors';

/** Validate a payload and translate Zod issues into AppError.fieldErrors. */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path.join('.') || 'form';
    fieldErrors[field] = issue.message;
  }
  throw new AppError('VAL_001', { fieldErrors });
}

// --- Reusable primitives ---------------------------------------------------
const uuid = z.string().uuid('Enter a valid identifier.');
const isoDateTime = z.string().min(1, 'A date and time is required.');
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.');
const shortText = z.string().trim().min(1, 'This field is required.').max(200, 'Too long (max 200 characters).');
const longText = z.string().trim().max(4000, 'Too long (max 4000 characters).');
const lat = z.number().min(-90, 'Invalid latitude.').max(90, 'Invalid latitude.');
const lng = z.number().min(-180, 'Invalid longitude.').max(180, 'Invalid longitude.');

// --- Auth ------------------------------------------------------------------
export const signInSchema = z.object({
  email: z.string().trim().min(1, 'Email is required.').email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const resetPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

export const newPasswordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters.')
    .regex(/[A-Za-z]/, 'Include at least one letter.')
    .regex(/[0-9]/, 'Include at least one number.'),
  confirm: z.string().min(1, 'Confirm your password.'),
}).refine((data) => data.password === data.confirm, {
  message: 'Passwords do not match.',
  path: ['confirm'],
});

// --- Position / punch ------------------------------------------------------
export const positionSchema = z.object({ lat, lng, accuracy: z.number().min(0) });

export const clockInSchema = z.object({
  employeeId: uuid,
  deviceUid: uuid,
  punchType: z.enum(['in', 'out']),
  position: positionSchema.nullable(),
  address: z.string().max(500).optional(),
  geofenceResult: z.enum(['inside', 'outside', 'weak_accuracy', 'unknown']),
  distanceM: z.number().min(0).nullable().optional(),
  reasonCode: z.string().max(100).optional(),
  reasonLabelSnapshot: z.string().max(200).optional(),
  landmark: z.string().max(200).optional(),
  originalDeviceTs: isoDateTime,
  deviceTzOffset: z.number().int().min(-840).max(840),
  idempotencyKey: uuid,
});
export type ClockInInput = z.infer<typeof clockInSchema>;

// --- Exceptions / regularization ------------------------------------------
export const exceptionSchema = z.object({
  employeeId: uuid,
  attendanceId: uuid.nullable().optional(),
  punchId: uuid.nullable().optional(),
  requestType: z.enum(['geofence_exception', 'field_punch', 'regularization']),
  attDate: dateOnly,
  correctedTime: isoDateTime.nullable().optional(),
  reasonCode: shortText, // ATT-06 AC2 / ATT-08 AC2: mandatory reason
  landmark: z.string().trim().max(200).optional(),
});
export type ExceptionInput = z.infer<typeof exceptionSchema>;

// --- Customers / leads -----------------------------------------------------
export const customerRegistrationSchema = z.object({
  name: shortText,
  category: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
  geoLat: lat, // CUS-06 AC2: geo-pin is mandatory
  geoLng: lng,
  validationRadiusM: z.number().int().min(10).max(5000).default(50),
  contactName: shortText, // CUS-06 AC2: contact is mandatory
  contactMobile: z.string().trim().max(50).optional(),
  contactEmail: z.string().trim().email('Enter a valid email address.').optional(),
  requirement: longText.optional(),
});
export type CustomerRegistrationInput = z.infer<typeof customerRegistrationSchema>;

export const leadSchema = z.object({
  source: shortText,
  requirement: longText.optional(),
  expectedValue: z.number().min(0).nullable().optional(),
  currencyCode: z.string().length(3, 'Use a 3-letter currency code.').default('USD'),
});
export type LeadInput = z.infer<typeof leadSchema>;

// --- Visits ----------------------------------------------------------------
export const visitCheckOutSchema = z.object({
  visitId: uuid,
  purposeCode: z.string().max(100).nullable().optional(),
  purposeLabelSnapshot: z.string().max(200).nullable().optional(),
  notes: longText.optional(),
  outcomeCode: z.string().max(100).nullable().optional(),
  outcomeLabelSnapshot: z.string().max(200).nullable().optional(),
  orderValue: z.number().min(0).nullable().optional(),
  currencyCode: z.string().length(3).default('USD'),
  remarks: z.string().trim().max(2000).optional(),
  nextAction: z.string().trim().max(500).nullable().optional(),
  nextActionOwnerId: uuid.nullable().optional(),
  nextActionDueDate: dateOnly.nullable().optional(),
  originalDeviceTs: isoDateTime,
  deviceTzOffset: z.number().int(),
});
export type VisitCheckOutInput = z.infer<typeof visitCheckOutSchema>;

// --- Tasks / activities / DSR ----------------------------------------------
export const taskSchema = z.object({
  title: shortText,
  instructions: longText.optional(),
  assigneeId: uuid,
  customerId: uuid.nullable().optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueAt: isoDateTime.nullable().optional(),
});
export type TaskInput = z.infer<typeof taskSchema>;

export const taskStatusSchema = z.object({
  status: z.enum(['open', 'in_progress', 'done', 'deferred']),
  remarks: z.string().trim().max(2000).optional(),
  deferredReason: z.string().trim().max(500).optional(),
});

export const activitySchema = z.object({
  customerId: uuid,
  activityType: z.enum(['call', 'meeting', 'visit', 'email']),
  notes: longText.optional(),
  durationMinutes: z.number().int().min(0).nullable().optional(),
  activityDeviceTs: isoDateTime,
  deviceTzOffset: z.number().int(),
});
export type ActivityInput = z.infer<typeof activitySchema>;

export const dsrSchema = z.object({
  employeeId: uuid,
  reportDate: dateOnly,
  remarks: z.string().trim().max(4000).optional(),
});
export type DsrInput = z.infer<typeof dsrSchema>;

// --- Approvals -------------------------------------------------------------
export const approvalDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'sent_back']),
  // APR-02 AC2 / ATT-12 AC3: mandatory non-empty remark.
  remarks: z.string().trim().min(1, 'A remark is required before deciding.').max(2000),
});
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;

// --- Admin masters ---------------------------------------------------------
export const geofenceSchema = z.object({
  name: shortText,
  type: z.enum(['office', 'plant', 'warehouse', 'customer_site']),
  centerLat: lat,
  centerLng: lng,
  radiusM: z.number().int().min(10).max(5000),
  address: z.string().max(500).optional(),
});
export type GeofenceInput = z.infer<typeof geofenceSchema>;

export const shiftSchema = z.object({
  name: shortText,
  startLocal: z.string().regex(/^\d{2}:\d{2}/, 'Use HH:mm.'),
  endLocal: z.string().regex(/^\d{2}:\d{2}/, 'Use HH:mm.'),
  graceMinutes: z.number().int().min(0).max(240),
  minHoursForFullDay: z.number().min(0).max(24),
  halfDayHours: z.number().min(0).max(24),
  overtimeAfterMinutes: z.number().int().min(0),
});
export type ShiftInput = z.infer<typeof shiftSchema>;

export const picklistSchema = z.object({
  listName: shortText,
  valueCode: shortText,
  label: shortText,
  sortOrder: z.number().int().default(0),
});
export type PicklistInput = z.infer<typeof picklistSchema>;

export const employeeSchema = z.object({
  // The Auth user UUID is created in the Supabase Dashboard first (a browser
  // with only the anon key cannot create Auth users). create_employee_profile()
  // inserts into profiles with THIS id, which FK-references auth.users(id).
  authUserId: uuid,
  employeeCode: shortText,
  fullName: shortText,
  email: z.string().trim().email('Enter a valid email address.'),
  mobile: z.string().trim().max(50).optional(),
  designation: z.string().trim().max(100).optional(),
  department: z.string().trim().max(100).optional(),
  grade: z.string().trim().max(50).optional(),
  region: z.string().trim().max(100).optional(),
  managerId: uuid.nullable().optional(),
  shiftId: uuid.nullable().optional(),
});
export type EmployeeInput = z.infer<typeof employeeSchema>;

export const consentSchema = z.object({
  consentType: z.enum(['location', 'camera', 'storage', 'tracking']),
  granted: z.boolean(),
  policyVersion: shortText,
  trackingStartLocal: z.string().optional(),
  trackingEndLocal: z.string().optional(),
});
export type ConsentInput = z.infer<typeof consentSchema>;
