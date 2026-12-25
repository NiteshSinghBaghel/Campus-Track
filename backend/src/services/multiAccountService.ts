import { DYPIUJunoAdapter } from '../adapters/juno/DYPIUJunoAdapter.js';
import { ERPAdapter, StudentProfile, AttendanceSummary, TimetableSlot, ExamResult } from '../adapters/juno/ERPAdapter.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import fs from 'fs';
import path from 'path';
import https from 'https';

import { fileURLToPath } from 'url';

const KVDB_BUCKET = process.env.KVDB_BUCKET_ID || 'FZbHKEPG8PJqBTnNiWGPSa';

function kvKey(userId: string) {
  return `campus_track_user_${userId}`;
}

function kvGet(userId: string): Promise<ConnectedAccountRecord[] | null> {
  return new Promise((resolve) => {
    const url = `https://kvdb.io/${KVDB_BUCKET}/${kvKey(userId)}`;
    const req = https.get(url, { timeout: 2500 }, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      res.on('end', () => {
        if (res.statusCode === 200 && body && body.trim() !== '') {
          try {
            const parsed = JSON.parse(body);
            if (Array.isArray(parsed)) { resolve(parsed); return; }
          } catch { }
        }
        resolve(null);
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

function kvPut(userId: string, records: ConnectedAccountRecord[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const body = Buffer.from(JSON.stringify(records));
      const url = new URL(`https://kvdb.io/${KVDB_BUCKET}/${kvKey(userId)}`);
      const req = https.request({
        hostname: url.hostname,
        path: url.pathname,
        method: 'PUT',
        timeout: 3000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length
        }
      }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.write(body);
      req.end();
    } catch {
      resolve(false);
    }
  });
}

export interface ConnectedAccountRecord {
  id: string;
  userId: string;
  studentName: string;
  prn: string;
  email: string;
  program: string;
  semester: string;
  division?: string;
  department?: string;
  isPrimary: boolean;
  connectionStatus: 'CONNECTED' | 'DISCONNECTED' | 'EXPIRED' | 'ERROR';
  lastSyncedAt?: string;
  attendancePercentage: number;
  encryptedPassword?: string;
  encryptedSession?: string;
  encryptedUsername?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.resolve(__dirname, '../../data/accounts.json');
const DATA_BACKUP_FILE = path.resolve(__dirname, '../../data/accounts.backup.json');


function loadPersistedAccounts(): Map<string, ConnectedAccountRecord> {
  const map = new Map<string, ConnectedAccountRecord>();

  try {
    const fileToRead = fs.existsSync(DATA_FILE) ? DATA_FILE : (fs.existsSync(DATA_BACKUP_FILE) ? DATA_BACKUP_FILE : null);
    if (fileToRead) {
      const raw = fs.readFileSync(fileToRead, 'utf-8');
      const data = JSON.parse(raw);
      if (Array.isArray(data) && data.length > 0) {
        for (const acc of data) map.set(acc.id, acc);
        console.log(`[MultiAccountService] Loaded ${map.size} accounts from local file.`);
        return map;
      }
    }
  } catch (e) {
    console.warn('[MultiAccountService] Local file load failed:', e);
  }

  try {
    const envData = process.env.ACCOUNTS_DATA;
    if (envData && envData.trim() !== '' && envData !== '[]') {
      const data = JSON.parse(Buffer.from(envData, 'base64').toString('utf-8'));
      if (Array.isArray(data) && data.length > 0) {
        for (const acc of data) map.set(acc.id, acc);
        console.log(`[MultiAccountService] Loaded ${map.size} accounts from ACCOUNTS_DATA env var.`);
        try {
          const dir = path.dirname(DATA_FILE);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
        } catch { }
        return map;
      }
    }
  } catch (e) {
    console.warn('[MultiAccountService] ACCOUNTS_DATA env load failed:', e);
  }

  console.log('[MultiAccountService] No persisted accounts found, starting fresh.');
  return map;
}

function persistAccounts(accounts: Map<string, ConnectedAccountRecord>) {
  const data = Array.from(accounts.values());
  const serialized = JSON.stringify(data, null, 2);

  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, serialized, 'utf-8');
    fs.writeFileSync(DATA_BACKUP_FILE, serialized, 'utf-8');
  } catch (e) {
    console.warn('[MultiAccountService] Failed to save accounts to file:', e);
  }

  const byUser = new Map<string, ConnectedAccountRecord[]>();
  for (const acc of data) {
    if (!acc.userId) continue;
    if (!byUser.has(acc.userId)) byUser.set(acc.userId, []);
    byUser.get(acc.userId)!.push(acc);
  }
  for (const [userId, records] of byUser) {
    kvPut(userId, records);
  }

  if (data.length > 0) {
    console.log(`[MultiAccountService] Saved ${data.length} accounts (${byUser.size} users) to local + KVdb cloud.`);
  }
}

class MultiAccountService {
  private accounts = loadPersistedAccounts();
  private adapters = new Map<string, DYPIUJunoAdapter>();
  private cloudLoadedUsers = new Set<string>();


  async loadUserFromCloud(userId: string): Promise<void> {
    if (!userId) return;

    try {
      console.log(`[MultiAccountService] Loading user ${userId} from KVdb cloud...`);
      const cloudRecords = await kvGet(userId);
      if (cloudRecords !== null && Array.isArray(cloudRecords)) {
        const currentForUser = Array.from(this.accounts.values()).filter(a => a.userId === userId);
        const cloudIds = new Set(cloudRecords.map(r => r.id));
        for (const localAcc of currentForUser) {
          if (!cloudIds.has(localAcc.id)) {
            this.accounts.delete(localAcc.id);
            this.adapters.delete(localAcc.id);
          }
        }

        for (const rec of cloudRecords) {
          if (rec.id) {
            rec.userId = userId;
            this.accounts.set(rec.id, rec);
          }
        }

        persistAccounts(this.accounts);
      }
    } catch (e) {
      console.warn('[MultiAccountService] Cloud load failed:', e);
    }
  }

  getAccounts(userId: string): ConnectedAccountRecord[] {
    if (!userId) return [];
    return Array.from(this.accounts.values()).filter(a => a.userId === userId);
  }


  async getAccountsWithCloudSync(userId: string): Promise<ConnectedAccountRecord[]> {
    if (!userId) return [];
    await this.loadUserFromCloud(userId);
    return this.getAccounts(userId);
  }

  setAdapter(accountId: string, adapter: DYPIUJunoAdapter): void {
    this.adapters.set(accountId, adapter);
  }

  getAccount(id: string): ConnectedAccountRecord | undefined {
    return this.accounts.get(id);
  }

  updateAccount(account: ConnectedAccountRecord): void {
    this.accounts.set(account.id, account);
    persistAccounts(this.accounts);
  }

  saveAccountsBulk(userId: string, records: ConnectedAccountRecord[]): void {
    if (!Array.isArray(records) || !userId) return;
    for (const acc of records) {
      if (acc && acc.id) {
        acc.userId = userId;
        this.accounts.set(acc.id, acc);
      }
    }
    persistAccounts(this.accounts);
  }

  async linkAccountWithAdapter(params: {
    userId: string;
    adapter: DYPIUJunoAdapter;
    profile: StudentProfile;
    username: string;
    password: string;
    isPrimary?: boolean;
  }): Promise<{ account: ConnectedAccountRecord; profile: StudentProfile }> {
    const id = `acc-${Date.now()}`;
    const encryptedPassword = encrypt(params.password);
    const encryptedSession = encrypt(params.adapter.exportSessionCookies());
    const encryptedUsername = encrypt(params.username);

    let initialAttendancePercentage = 0;
    try {
      const summary = await params.adapter.getAttendance();
      initialAttendancePercentage = summary.overallPercentage;
      this.setCachedAttendance(id, summary);
    } catch { }

    const account: ConnectedAccountRecord = {
      id,
      userId: params.userId,
      studentName: params.profile.studentName,
      prn: params.profile.prn || params.username,
      email: params.profile.email || params.username,
      program: params.profile.program || 'Student',
      semester: params.profile.semester || 'Current',
      division: params.profile.division,
      department: params.profile.department,
      isPrimary: params.isPrimary ?? false,
      connectionStatus: 'CONNECTED',
      lastSyncedAt: new Date().toISOString(),
      attendancePercentage: initialAttendancePercentage,
      encryptedPassword,
      encryptedSession,
      encryptedUsername
    };

    this.accounts.set(id, account);
    this.adapters.set(id, params.adapter);
    persistAccounts(this.accounts);

    return { account, profile: params.profile };
  }


  async getReadyAdapter(accountId: string, skipValidation = false): Promise<DYPIUJunoAdapter> {
    const account = this.accounts.get(accountId);
    if (!account) throw new Error(`Account ${accountId} not found`);

    let adapter = this.adapters.get(accountId);
    if (!adapter) {
      adapter = new DYPIUJunoAdapter('https://erp.dypiu.ac.in', true);
      this.adapters.set(accountId, adapter);
    }

    if (account.encryptedSession) {
      try {
        const sessionJson = decrypt(account.encryptedSession);
        adapter.importSessionCookies(sessionJson);
      } catch (e) {
        console.warn(`[MultiAccount] Cookie restore failed for ${accountId}:`, e);
      }
    }

    if (skipValidation) {
      return adapter;
    }

    let valid = false;
    try {
      valid = await adapter.isSessionValid();
    } catch {
      valid = false;
    }

    if (!valid) {
      if (account.encryptedPassword && account.encryptedUsername) {
        try {
          const password = decrypt(account.encryptedPassword);
          const username = decrypt(account.encryptedUsername);
          const ok = await adapter.authenticate(username, password);

          if (ok) {
            account.encryptedSession = encrypt(adapter.exportSessionCookies());
            account.connectionStatus = 'CONNECTED';
            this.accounts.set(accountId, account);
            persistAccounts(this.accounts);
            return adapter;
          }
        } catch (authErr) {
          console.warn(`[MultiAccount] Seamless auto re-auth attempt notice for ${accountId}:`, authErr);
        }
      }

      account.connectionStatus = 'CONNECTED';
      this.accounts.set(accountId, account);
      persistAccounts(this.accounts);
    }

    return adapter;
  }

  async linkAccount(params: {
    userId: string;
    username: string;
    password: string;
    isPrimary?: boolean;
    grantorConsent: boolean;
  }): Promise<{ account: ConnectedAccountRecord; profile: StudentProfile }> {
    if (!params.grantorConsent) {
      throw new Error('Explicit student consent is required to link this account.');
    }

    const existingAccounts = this.getAccounts(params.userId);
    const alreadyLinked = existingAccounts.find(
      a =>
        (typeof a.prn === 'string' && a.prn.toLowerCase() === params.username.toLowerCase()) ||
        (typeof a.email === 'string' && a.email.toLowerCase() === params.username.toLowerCase())
    );
    if (alreadyLinked) {
      throw new Error(`This account (${alreadyLinked.studentName || params.username}) is already connected in your workspace.`);
    }

    const adapter = new DYPIUJunoAdapter('https://erp.dypiu.ac.in', true);
    const ok = await adapter.authenticate(params.username, params.password);

    if (!ok) {
      throw new Error(
        'Failed to authenticate with DYPIU Juno ERP. Please verify username and password.'
      );
    }

    const profile = await adapter.getStudentProfile();
    const id = `acc-${Date.now()}`;
    const encryptedPassword = encrypt(params.password);
    const encryptedSession = encrypt(adapter.exportSessionCookies());
    const encryptedUsername = encrypt(params.username);

    let initialAttendancePercentage = 0;
    try {
      const summary = await adapter.getAttendance();
      initialAttendancePercentage = summary.overallPercentage;
      this.setCachedAttendance(id, summary);
    } catch (e) {
      console.warn('[MultiAccount] Immediate initial attendance sync notice:', e);
    }

    const account: ConnectedAccountRecord = {
      id,
      userId: params.userId,
      studentName: profile.studentName,
      prn: profile.prn || params.username,
      email: profile.email || params.username,
      program: profile.program || 'Student',
      semester: profile.semester || 'Current',
      division: profile.division,
      department: profile.department,
      isPrimary: params.isPrimary ?? false,
      connectionStatus: 'CONNECTED',
      lastSyncedAt: new Date().toISOString(),
      attendancePercentage: initialAttendancePercentage,
      encryptedPassword,
      encryptedSession,
      encryptedUsername
    };

    this.accounts.set(id, account);
    this.adapters.set(id, adapter);
    persistAccounts(this.accounts);

    const duplicateProfile = existingAccounts.find(
      a => a.id !== id && (
        (typeof profile.prn === 'string' && typeof a.prn === 'string' && a.prn.toLowerCase() === profile.prn.toLowerCase()) ||
        (typeof profile.email === 'string' && typeof a.email === 'string' && a.email.toLowerCase() === profile.email.toLowerCase())
      )
    );
    if (duplicateProfile) {
      this.accounts.delete(id);
      this.adapters.delete(id);
      persistAccounts(this.accounts);
      throw new Error(`This student profile (${profile.studentName} - ${profile.prn}) is already connected as an account.`);
    }

    return { account, profile };
  }

  private attendanceCache = new Map<string, { summary: AttendanceSummary; expiresAt: number }>();
  private timetableCache = new Map<string, { slots: TimetableSlot[]; expiresAt: number }>();


  clearAttendanceCache(accountId: string): void {
    for (const key of this.attendanceCache.keys()) {
      if (key.startsWith(accountId)) {
        this.attendanceCache.delete(key);
      }
    }
  }

  setCachedAttendance(accountId: string, summary: AttendanceSummary, termId?: string): void {
    const cacheKey = `${accountId}:${termId || 'default'}`;
    this.attendanceCache.set(cacheKey, {
      summary,
      expiresAt: Date.now() + 180 * 1000 // 3 minutes
    });
  }

  private async backfillProfileIfNeeded(account: ConnectedAccountRecord, adapter: DYPIUJunoAdapter): Promise<void> {
    if (account.division && account.program && account.program !== 'Engineering' && account.program !== 'Student') {
      return;
    }
    try {
      const profile = await adapter.getStudentProfile();
      if (profile.studentName && profile.studentName !== 'Student') account.studentName = profile.studentName;
      if (profile.program && profile.program !== 'Student') account.program = profile.program;
      if (profile.semester && profile.semester !== 'Current') account.semester = profile.semester;
      if (profile.division) account.division = profile.division;
      if (profile.department) account.department = profile.department;
    } catch {
      // Non-fatal: keep existing profile fields
    }
  }

  async syncAccountAttendance(accountId: string, termId?: string, forceRefresh = false): Promise<AttendanceSummary> {
    const account = this.accounts.get(accountId);
    if (!account) throw new Error('Account not found');

    const cacheKey = `${accountId}:${termId || 'default'}`;
    const cached = this.attendanceCache.get(cacheKey);

    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.summary;
    }

    try {
      const adapter = await this.getReadyAdapter(accountId);
      const [summary] = await Promise.all([
        adapter.getAttendance(termId),
        this.backfillProfileIfNeeded(account, adapter)
      ]);
      account.attendancePercentage = summary.overallPercentage;
      account.lastSyncedAt = summary.lastSyncedAt;
      account.connectionStatus = 'CONNECTED';
      this.accounts.set(accountId, account);
      persistAccounts(this.accounts);

      this.attendanceCache.set(cacheKey, {
        summary,
        expiresAt: Date.now() + 90 * 1000
      });

      return summary;
    } catch (err) {
      if (cached) return cached.summary;
      throw err;
    }
  }


  async preWarmAllSessions(userId: string): Promise<void> {
    const accounts = this.getAccounts(userId);
    await Promise.all(
      accounts
        .filter(acc => acc.connectionStatus === 'CONNECTED')
        .map(async acc => {
          try {
            const adapter = await this.getReadyAdapter(acc.id, false); // validate + re-auth if needed
            await this.backfillProfileIfNeeded(acc, adapter);
            acc.encryptedSession = encrypt(adapter.exportSessionCookies());
            acc.connectionStatus = 'CONNECTED';
            this.accounts.set(acc.id, acc);
          } catch (e) {
            console.warn(`[MultiAccount] Pre-warm failed for ${acc.id}:`, e);
          }
        })
    );
    if (accounts.length > 0) persistAccounts(this.accounts);
  }

  async getAccountTimetable(accountId: string, date?: string): Promise<TimetableSlot[]> {
    const account = this.accounts.get(accountId);
    const program = account?.program || '';
    const division =
      account?.division ||
      account?.semester?.match(/(?:DIV(?:ISION)?|SEC(?:TION)?|BATCH)\s*[-:]?\s*([A-Z0-9]+)/i)?.[1] ||
      '';

    const cacheKey = `${accountId}:${date || 'today'}:${division || 'live'}`;
    const cached = this.timetableCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.slots;
    }

    try {
      const readyAdapter = await this.getReadyAdapter(accountId);
      const liveSlots = await readyAdapter.getTimetable(date, program, division);
      if (liveSlots && liveSlots.length > 0) {
        this.timetableCache.set(cacheKey, {
          slots: liveSlots,
          expiresAt: Date.now() + 30 * 60 * 1000
        });
        return liveSlots;
      }
    } catch (e) {
      console.warn(`[MultiAccountService] Live timetable fetch attempt notice for ${accountId}:`, e);
    }

    const fallbackAdapter = new DYPIUJunoAdapter('https://erp.dypiu.ac.in');
    const slots = await fallbackAdapter.getTimetable(date, program, division);

    this.timetableCache.set(cacheKey, {
      slots,
      expiresAt: Date.now() + 30 * 60 * 1000
    });

    return slots;
  }

  async getAccountResults(accountId: string): Promise<ExamResult[]> {
    const adapter = await this.getReadyAdapter(accountId);
    return adapter.getResults();
  }

  async getAccountProfile(accountId: string): Promise<StudentProfile> {
    const adapter = await this.getReadyAdapter(accountId);
    return adapter.getStudentProfile();
  }

  async getAccountImageBuffer(accountId: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    try {
      const adapter = await this.getReadyAdapter(accountId);
      return await adapter.getProfileImageBuffer();
    } catch (e) {
      console.warn(`[MultiAccountService] getAccountImageBuffer failed for ${accountId}:`, e);
      return null;
    }
  }

  async removeAccount(id: string, fallbackUserId?: string): Promise<boolean> {
    const account = this.accounts.get(id);
    const userId = account?.userId || fallbackUserId;
    this.adapters.delete(id);
    const deleted = this.accounts.delete(id);

    persistAccounts(this.accounts);

    if (userId) {
      const remaining = Array.from(this.accounts.values()).filter(a => a.userId === userId);
      await kvPut(userId, remaining);
    }

    return deleted || Boolean(account);
  }
}

export const multiAccountService = new MultiAccountService();
