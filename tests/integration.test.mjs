import assert from 'node:assert';
import test from 'node:test';
import { encrypt, decrypt } from '../backend/dist/utils/crypto.js';
import { DYPIUJunoAdapter } from '../backend/dist/adapters/juno/DYPIUJunoAdapter.js';
import { multiAccountService } from '../backend/dist/services/multiAccountService.js';
import { groupAttendanceEngine } from '../backend/dist/services/groupAttendanceEngine.js';

test('Security: AES-256-GCM Encryption & Decryption roundtrip', () => {
  const secret = 'dypiu-student-password-12345';
  const encrypted = encrypt(secret);
  assert.notStrictEqual(encrypted, secret);
  assert.ok(encrypted.includes(':'), 'Token should contain iv:tag:ciphertext structure');

  const decrypted = decrypt(encrypted);
  assert.strictEqual(decrypted, secret, 'Decrypted value must match original plaintext');
});

test('Adapter: DYPIUJunoAdapter target and university code', () => {
  const adapter = new DYPIUJunoAdapter('https://erp.dypiu.ac.in');
  assert.strictEqual(adapter.universityCode, 'DYPIU');
  assert.strictEqual(adapter.baseUrl, 'https://erp.dypiu.ac.in');
});

test('Adapter: QR Code payload decoding (URL, JSON, and QueryString)', async () => {
  const adapter = new DYPIUJunoAdapter('https://erp.dypiu.ac.in');

  // 1. Full Classroom Projector URL
  const qrUrl = 'https://erp.dypiu.ac.in/stu_markStudentAttendanceByQR.htm?sessionId=SESSION_XYZ_789&sub=MCA101&fac=Prof_Sharma';
  const decodedUrl = await adapter.decodeQRSession(qrUrl);
  assert.strictEqual(decodedUrl.sessionToken, 'SESSION_XYZ_789');
  assert.strictEqual(decodedUrl.subjectCode, 'MCA101');
  assert.strictEqual(decodedUrl.facultyName, 'Prof_Sharma');

  // 2. JSON Format QR Payload
  const qrJson = JSON.stringify({
    sessionId: 'SESS_JSON_456',
    subjectCode: 'MCA102',
    subjectName: 'Advanced Databases',
    facultyName: 'Dr. Patil'
  });
  const decodedJson = await adapter.decodeQRSession(qrJson);
  assert.strictEqual(decodedJson.sessionToken, 'SESS_JSON_456');
  assert.strictEqual(decodedJson.subjectCode, 'MCA102');
  assert.strictEqual(decodedJson.subjectName, 'Advanced Databases');

  // 3. Raw Token string
  const decodedRaw = await adapter.decodeQRSession('RAW_TOKEN_999');
  assert.strictEqual(decodedRaw.sessionToken, 'RAW_TOKEN_999');
});

test('Multi-Account Service: Isolation and Account Retrieval', () => {
  // Test account registration and isolation
  const testUserId = 'test-user-integ';
  const dummyRecord = {
    id: 'test-acc-1',
    userId: testUserId,
    studentName: 'Test Student',
    prn: '26015099999',
    email: 'test@dypiu.ac.in',
    program: 'MCA',
    semester: 'SEM -1',
    isPrimary: true,
    connectionStatus: 'CONNECTED',
    attendancePercentage: 75
  };

  multiAccountService.saveAccountsBulk(testUserId, [dummyRecord]);
  const accounts = multiAccountService.getAccounts(testUserId);
  assert.ok(accounts.length >= 1, 'Should retrieve saved accounts for user');
  assert.strictEqual(accounts[0].prn, '26015099999');
  assert.strictEqual(accounts[0].isPrimary, true);

  // Clean up
  multiAccountService.removeAccount('test-acc-1', testUserId);
});

test('One-Scan Attendance Engine: Batch Dispatch and Confirmation Pipeline', async () => {
  const testUserId = 'test-user-batch';
  const dummyAcc1 = {
    id: 'test-batch-acc-1',
    userId: testUserId,
    studentName: 'Student Alpha',
    prn: '26015000001',
    email: 'alpha@dypiu.ac.in',
    program: 'MCA',
    semester: 'SEM -1',
    isPrimary: true,
    connectionStatus: 'CONNECTED'
  };
  const dummyAcc2 = {
    id: 'test-batch-acc-2',
    userId: testUserId,
    studentName: 'Student Beta',
    prn: '26015000002',
    email: 'beta@dypiu.ac.in',
    program: 'MCA',
    semester: 'SEM -1',
    isPrimary: false,
    connectionStatus: 'CONNECTED'
  };

  multiAccountService.saveAccountsBulk(testUserId, [dummyAcc1, dummyAcc2]);

  // Mock mock-adapter in multiAccountService for test accounts
  const mockAdapter = {
    submitAttendance: async () => ({
      status: 'CONFIRMED',
      message: 'Attendance marked successfully on DYPIU Juno ERP.',
      confirmationRef: 'MOCK-REF-123',
      timestamp: new Date().toISOString()
    })
  };
  multiAccountService.setAdapter('test-batch-acc-1', mockAdapter);
  multiAccountService.setAdapter('test-batch-acc-2', mockAdapter);

  const qrMock = 'https://erp.dypiu.ac.in/stu_markStudentAttendanceByQR.htm?sessionId=DYP-TEST-SESSION-999&sub=MCA101';
  const batch = await groupAttendanceEngine.processOneScan({
    userId: testUserId,
    qrPayload: qrMock
  });

  assert.ok(batch.sessionId.startsWith('SESSION-'));
  assert.strictEqual(batch.subjectCode, 'MCA101');
  assert.strictEqual(batch.totalEligible, 2, 'Should process both target accounts in parallel');
  assert.strictEqual(batch.totalPresent, 2, 'Both mock accounts should receive CONFIRMED status');
  assert.strictEqual(batch.results.length, 2);
  assert.strictEqual(batch.results[0].status, 'PRESENT');
  assert.strictEqual(batch.results[1].status, 'PRESENT');

  // Clean up
  multiAccountService.removeAccount('test-batch-acc-1', testUserId);
  multiAccountService.removeAccount('test-batch-acc-2', testUserId);
});
