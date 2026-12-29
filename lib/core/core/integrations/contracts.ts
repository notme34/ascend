/** Platform boundaries. Native services must be implemented and device-tested in the host app. */

export interface PermissionState {
  granted: boolean;
  canRequestAgain: boolean;
  explanation: string;
}

export interface InstalledApp {
  packageName: string;
  displayName: string;
  systemApp: boolean;
}

export interface UsageSnapshot {
  packageName: string;
  foregroundSeconds: number;
  observedAt: string;
  /** New collection must use Android UsageStats; accessibility is historical-only, not a blocker strategy. */
  source: 'usage_stats' | 'manual';
}

export interface ScreenTimePlatform {
  requestUsageAccess(): Promise<PermissionState>;
  listInstalledApps(): Promise<InstalledApp[]>;
  readUsageSince(isoTimestamp: string): Promise<UsageSnapshot[]>;
  getForegroundPackage(): Promise<string | null>;
  /** Display ASCEND's own, user-visible restriction surface; not OS-level app suspension. */
  showUserControlledBlockScreen(packageName: string): Promise<void>;
  dismissBlockScreen(): Promise<void>;
}

export interface ScheduledNotification {
  id: string;
  title: string;
  body: string;
  fireAt: string;
  channel: 'tasks' | 'fitness' | 'recovery' | 'learning' | 'finance' | 'system';
}

export interface NotificationPlatform {
  requestPermission(): Promise<PermissionState>;
  schedule(notification: ScheduledNotification): Promise<void>;
  cancel(id: string): Promise<void>;
  cancelAll(): Promise<void>;
}

export interface BackgroundTaskPlatform {
  /** Background work is deferrable; it is not a precise alarm or second-by-second service. */
  register(taskName: string): Promise<void>;
  unregister(taskName: string): Promise<void>;
  enqueue(input: { idempotencyKey: string; taskName: string; payload: Record<string, string | number | boolean> }): Promise<void>;
}

export interface BackupManifest {
  schemaVersion: number;
  createdAt: string;
  checksum: string;
  encrypted: boolean;
  formatVersion: number;
}

export interface BackupPlatform {
  createEncryptedBackup(): Promise<{ uri: string; manifest: BackupManifest }>;
  verifyBackup(uri: string): Promise<{ valid: boolean; manifest?: BackupManifest; reason?: string }>;
  restoreEncryptedBackup(uri: string): Promise<{ restored: boolean; schemaVersion: number }>;
}

export interface SyncChange {
  eventId: string;
  sequence: number;
  type: string;
  payload: string;
  occurredAt: string;
}

export interface SyncTransport {
  push(changes: SyncChange[]): Promise<{ acceptedEventIds: string[]; rejectedEventIds: string[] }>;
  pull(afterSequence: number): Promise<SyncChange[]>;
}

export type HealthConnectDataType =
  | 'steps' | 'exercise_sessions' | 'sleep_sessions' | 'heart_rate' | 'resting_heart_rate'
  | 'weight' | 'height' | 'hydration';

export interface HealthConnectPlatform {
  isAvailable(): Promise<boolean>;
  requestReadPermissions(types: HealthConnectDataType[]): Promise<PermissionState>;
  readRecords(type: HealthConnectDataType, fromIso: string, toIso: string): Promise<Array<Record<string, string | number | boolean | null>>>;
  revokeOrOpenPermissionSettings(): Promise<void>;
}

export interface SecureKeyStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, requireAuthentication?: boolean): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface ModelRuntimeRequest {
  prompt: string;
  maxTokens: number;
  temperature: number;
  /** Model receives only the already-filtered context supplied by the privacy layer. */
  context: Array<{ type: string; text: string; sourceId?: string }>;
}

export interface ModelRuntime {
  readonly mode: 'on_device' | 'remote';
  isAvailable(): Promise<boolean>;
  generate(request: ModelRuntimeRequest): Promise<{ text: string; inputTokens?: number; outputTokens?: number }>;
  dispose?(): Promise<void>;
}

export interface ContextDeviceAdapter {
  currentPlace(): Promise<{ placeId: string | null; confidence: number; observedAt: string } | null>;
  /** Registration must be explicit, revocable, and report permission state. */
  register(placeId: string): Promise<PermissionState>;
  unregister(placeId: string): Promise<void>;
}

export interface AssistantRequest {
  message: string;
  retrievedContext: Array<{ kind: string; content: string; sourceEventId?: string }>;
  onlineAllowed: boolean;
}

export interface AssistantResponse {
  text: string;
  mode: 'offline_rules' | 'on_device_model' | 'online_model';
  sourceEventIds: string[];
  suggestedActions: Array<{ type: string; payload: Record<string, string | number | boolean> }>;
}

export interface AssistantEngine {
  respond(request: AssistantRequest): Promise<AssistantResponse>;
}
