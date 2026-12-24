import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAccounts } from '../context/AccountContext.js';
import { api } from '../services/api.js';
import { AttendanceSummary } from '../types/index.js';
import { getAccountDivision } from '../utils/accountDisplay.js';
import { ChevronDown, RefreshCw, Star, AlertTriangle, Calendar, CheckCircle2, XCircle, Clock, ChevronRight } from 'lucide-react';
import { AttendanceSession, SubjectAttendance } from '../types/index.js';

/**
 * Render date-wise sessions from real Juno data (subject.sessions) if available.
 * If the backend didn't return session-level data, show a summary-only view
 * (no fake dates — tell user to click Refresh to try fetching session detail).
 */
function getSubjectSessions(subject: SubjectAttendance): AttendanceSession[] {
  if (subject.sessions && subject.sessions.length > 0) {
    // Sort descending: Latest dates on top
    return [...subject.sessions].sort((a, b) => b.date.localeCompare(a.date));
  }
  return [];
}

function formatSessionDate(dateStr: string) {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return dateStr;
  }
}

const EMPTY_ATTENDANCE: AttendanceSummary = {
  overallPercentage: 0,
  totalClasses: 0,
  presentClasses: 0,
  absentClasses: 0,
  lastSyncedAt: new Date().toISOString(),
  subjects: []
};

// Helper to load attendance from any available cache key instantly (0ms delay)
function loadCachedAttendance(accId?: string, sem = 'SEM -1'): AttendanceSummary | null {
  try {
    const targetId = accId || (() => {
      try {
        const stored = localStorage.getItem('campustrack_active_account_id');
        if (stored) return stored;
        const u = localStorage.getItem('campustrack_auth_user');
        if (u) {
          const parsed = JSON.parse(u);
          return parsed?.primaryAccount?.id || null;
        }
      } catch {}
      return null;
    })();

    if (targetId) {
      // 1. Exact semester key
      const semCached = localStorage.getItem(`campustrack_att_${targetId}_${sem}`);
      if (semCached) {
        const parsed = JSON.parse(semCached);
        if (parsed?.subjects && parsed.subjects.length > 0) return parsed;
      }
      // 2. Generic page cache
      const pageCached = localStorage.getItem(`campustrack_att_${targetId}`);
      if (pageCached) {
        const parsed = JSON.parse(pageCached);
        if (parsed?.subjects && parsed.subjects.length > 0) return parsed;
      }
      // 3. Dashboard cache { data: ..., ts: ... }
      const dashCached = localStorage.getItem(`att_cache_${targetId}`);
      if (dashCached) {
        const parsed = JSON.parse(dashCached);
        if (parsed?.data?.subjects && parsed.data.subjects.length > 0) return parsed.data;
        if (parsed?.subjects && parsed.subjects.length > 0) return parsed;
      }
    }

    // 4. Global generic fallback key
    const globalCached = localStorage.getItem('campustrack_attendance_cache');
    if (globalCached) {
      const parsed = JSON.parse(globalCached);
      if (parsed?.subjects && parsed.subjects.length > 0) return parsed;
    }

    // 5. Scan localStorage for any att_cache_* key if user has multiple accounts
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('att_cache_') || key.startsWith('campustrack_att_'))) {
        try {
          const val = localStorage.getItem(key);
          if (val) {
            const parsed = JSON.parse(val);
            const sub = parsed?.data?.subjects || parsed?.subjects;
            if (Array.isArray(sub) && sub.length > 0) {
              return parsed?.data || parsed;
            }
          }
        } catch {}
      }
    }
  } catch {}
  return null;
}

export const AttendancePage: React.FC = () => {
  const { activeAccount, primaryAccount } = useAccounts();
  const currentAccount = activeAccount || primaryAccount;

  const [activeTab, setActiveTab] = useState<'subjects' | 'analytics'>('subjects');
  const [showSemDropdown, setShowSemDropdown] = useState(false);
  const [selectedSem, setSelectedSem] = useState('SEM -1');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastLiveSyncAt, setLastLiveSyncAt] = useState<string | null>(null);
  const [expandedSubjectCode, setExpandedSubjectCode] = useState<string | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Instant render (0ms): Load cached attendance immediately so page opens instantly
  const [attendance, setAttendance] = useState<AttendanceSummary>(() => {
    return loadCachedAttendance(currentAccount?.id, 'SEM -1') || EMPTY_ATTENDANCE;
  });

  // Core fetch function — reused by both initial load and auto-poll
  const fetchAttendance = useCallback(async (force = false) => {
    if (!currentAccount?.id) return;

    const studentSem = currentAccount.semester?.toUpperCase() || 'SEM -1';
    const isCurrentSem = selectedSem === 'SEM -1' || studentSem.includes(selectedSem.replace(/[^0-9]/g, ''));
    if (!isCurrentSem) return;

    const termNum = selectedSem.replace(/[^0-9]/g, '') || '1';

    try {
      const data = await api.getAttendance(currentAccount.id, termNum, force);
      if (data && data.subjects && data.subjects.length > 0) {
        setAttendance(data);
        setLastLiveSyncAt(new Date().toISOString());
        try {
          localStorage.setItem(`campustrack_att_${currentAccount.id}_${selectedSem}`, JSON.stringify(data));
          localStorage.setItem(`campustrack_att_${currentAccount.id}`, JSON.stringify(data));
          localStorage.setItem(`att_cache_${currentAccount.id}`, JSON.stringify({ data, ts: Date.now() }));
          localStorage.setItem('campustrack_attendance_cache', JSON.stringify(data));
        } catch {}
      }
    } catch {}
  }, [currentAccount?.id, selectedSem]);

  // When selectedSem or currentAccount changes: load cache instantly, then fetch live
  useEffect(() => {
    if (!currentAccount?.id) return;

    const studentSem = currentAccount.semester?.toUpperCase() || 'SEM -1';
    const isCurrentSem = selectedSem === 'SEM -1' || studentSem.includes(selectedSem.replace(/[^0-9]/g, ''));

    if (!isCurrentSem) {
      setAttendance({
        overallPercentage: 0,
        totalClasses: 0,
        presentClasses: 0,
        absentClasses: 0,
        subjects: [],
        lastSyncedAt: new Date().toISOString()
      });
      return;
    }

    // Load localStorage cache instantly
    const cached = loadCachedAttendance(currentAccount.id, selectedSem);
    if (cached) {
      setAttendance(cached);
    }

    // If scanner just marked attendance, force-refresh immediately (don't wait for cache)
    const needsRefresh = localStorage.getItem('att_needs_refresh') === 'true';
    if (needsRefresh) {
      localStorage.removeItem('att_needs_refresh');
      localStorage.removeItem('att_needs_refresh_ts');
      setIsRefreshing(true);
      fetchAttendance(true).finally(() => setIsRefreshing(false));
    } else {
      // Background fetch without blocking UI
      if (!cached) setIsRefreshing(true);
      fetchAttendance(false).finally(() => setIsRefreshing(false));
    }

    // Auto-poll every 30 seconds for real-time updates
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    pollIntervalRef.current = setInterval(() => {
      fetchAttendance(false);
    }, 30 * 1000);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [currentAccount?.id, selectedSem, fetchAttendance]);

  // Manual force-refresh handler
  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    await fetchAttendance(true);
    setIsRefreshing(false);
  };

  const overallPct = attendance?.overallPercentage ?? currentAccount?.attendancePercentage ?? 0;
  const totalCount = attendance?.totalClasses || 0;
  const presentCount = attendance?.presentClasses ?? (totalCount > 0 ? Math.round(totalCount * (overallPct / 100)) : 0);
  const absentCount = attendance?.absentClasses ?? (totalCount >= presentCount ? totalCount - presentCount : 0);
  const shortagePct = overallPct >= 75 ? '0%' : `${(75 - overallPct).toFixed(2)}%`;

  // Check if semester has no active courses/records
  const hasNoCourses = !attendance.subjects || attendance.subjects.length === 0;

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-12 font-sans select-none">
      {/* Top SEM Dropdown */}
      <div className="relative">
        <button
          onClick={() => setShowSemDropdown(!showSemDropdown)}
          className="w-full bg-white rounded-2xl px-5 py-3.5 shadow-sm border border-slate-100 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-all text-left"
        >
          <span className="font-extrabold text-base text-slate-900 tracking-tight">{selectedSem}</span>
          <ChevronDown className={`w-5 h-5 text-slate-500 transition-transform ${showSemDropdown ? 'rotate-180' : ''}`} />
        </button>

        {showSemDropdown && (
          <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl border border-slate-100 p-2 z-20 space-y-1">
            {['SEM -1', 'SEM -2', 'SEM -3', 'SEM -4'].map(sem => (
              <button
                key={sem}
                onClick={() => {
                  setSelectedSem(sem);
                  setShowSemDropdown(false);
                }}
                className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                  selectedSem === sem ? 'bg-black text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {sem}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Student Subheader Info + Refresh + Live indicator */}
      <div className="flex items-center gap-2 px-1 text-xs text-slate-600">
        <span className="font-bold text-slate-900 truncate max-w-[130px]">
          {currentAccount?.studentName || 'Student'}
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-slate-200/80 text-slate-700 font-extrabold text-[11px] tracking-wide shrink-0">
          {getAccountDivision(currentAccount)
            ? `BATCH DIV - ${getAccountDivision(currentAccount)}`
            : (currentAccount?.semester || 'CURRENT')}
        </span>

        {/* Live sync status */}
        <div className="flex items-center gap-1.5 ml-auto">
          {lastLiveSyncAt && (
            <span className="text-[10px] text-slate-400 font-medium hidden sm:inline">
              Synced {new Date(lastLiveSyncAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            title="Force sync from Juno ERP"
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {hasNoCourses ? (
        isRefreshing ? (
          /* Connecting / Loading Skeleton when initial fetch is running */
          <div className="bg-white rounded-3xl p-8 shadow-sm border border-slate-100 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 font-bold flex items-center justify-center mx-auto">
              <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900">Loading Attendance Data...</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                Connecting to campus server and syncing your latest subject records.
              </p>
            </div>
            <div className="space-y-2 pt-2 max-w-xs mx-auto">
              <div className="h-2.5 bg-slate-100 rounded-full animate-pulse" />
              <div className="h-2.5 bg-slate-100 rounded-full animate-pulse w-3/4 mx-auto" />
            </div>
          </div>
        ) : (
          /* Empty / Not Active Semester State */
          <div className="bg-white rounded-3xl p-8 shadow-sm border border-slate-100 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 font-bold flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900">No Active Attendance in {selectedSem}</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                You are currently enrolled in <strong>{currentAccount?.semester || 'SEM -1'}</strong>. No lectures or course attendance records are active for {selectedSem} on Juno ERP.
              </p>
            </div>
            <button
              onClick={() => setSelectedSem('SEM -1')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-black transition-all cursor-pointer"
            >
              Switch to Current Semester (SEM -1)
            </button>
          </div>
        )
      ) : (
        <>
          {/* Overall Attendance Circular Card matching Screenshot 1 */}
          <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 flex items-center justify-between">
            {/* Left: Circular progress gauge with exact centered viewBox and percentage fit */}
            <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 140 140">
                {/* Background track */}
                <circle cx="70" cy="70" r="54" stroke="#f1f5f9" strokeWidth="10" fill="none" />
                {/* Colored arc (yellow/amber #eab308) */}
                <circle
                  cx="70"
                  cy="70"
                  r="54"
                  stroke="#eab308"
                  strokeWidth="10"
                  fill="none"
                  strokeDasharray="339.29"
                  strokeDashoffset={339.29 * (1 - overallPct / 100)}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
                <span className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-none whitespace-nowrap">
                  {Number(overallPct).toFixed(Number(overallPct) % 1 === 0 ? 0 : 2)}%
                </span>
                <span className="text-[11px] font-semibold text-slate-400 mt-1 uppercase tracking-wider">Overall</span>
              </div>
            </div>

            {/* Right: Metrics list matching Screenshot 1 */}
            <div className="space-y-3.5 pr-4">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10b981] shrink-0" />
                <span className="font-extrabold text-slate-900 text-sm">{presentCount}</span>
                <span className="text-slate-400 font-medium text-xs">Present</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] shrink-0" />
                <span className="font-extrabold text-slate-900 text-sm">{absentCount}</span>
                <span className="text-slate-400 font-medium text-xs">Absent</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#eab308] shrink-0" />
                <span className="font-extrabold text-slate-900 text-sm">{shortagePct}</span>
                <span className="text-slate-400 font-medium text-xs">Shortage</span>
              </div>
            </div>
          </div>

          {/* Segmented Control Tabs: [Subjects] [Analytics] matching Screenshot 1 */}
          <div className="flex items-center gap-2 p-1 rounded-full bg-slate-200/60 w-full">
            <button
              onClick={() => setActiveTab('subjects')}
              className={`flex-1 py-2.5 rounded-full text-xs font-black transition-all cursor-pointer ${
                activeTab === 'subjects' ? 'bg-black text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Subjects
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex-1 py-2.5 rounded-full text-xs font-black transition-all cursor-pointer ${
                activeTab === 'analytics' ? 'bg-black text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Analytics
            </button>
          </div>

          {/* Subjects Cards List matching Screenshot 1 */}
          {activeTab === 'subjects' && (
            <div className="space-y-3">
              {attendance.subjects.map((sub, i) => {
                const isSafe = sub.percentage >= 75;
                const isZero = sub.percentage === 0;
                const isExpanded = expandedSubjectCode === sub.subjectCode;
                const sessions = getSubjectSessions(sub);

                return (
                  <div
                    key={i}
                    className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden transition-all"
                  >
                    {/* Header: Clickable Card */}
                    <div
                      onClick={() => setExpandedSubjectCode(isExpanded ? null : sub.subjectCode)}
                      className="p-4 space-y-2.5 cursor-pointer hover:bg-slate-50/70 transition-colors select-none"
                    >
                      {/* Row 1: Title + Percentage + Chevron */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <h4 className="font-bold text-[15px] text-slate-900 truncate">{sub.subjectName}</h4>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-extrabold shrink-0 ${
                            isSafe ? 'bg-emerald-50 text-emerald-700' : isZero ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {sub.presentClasses}/{sub.totalClasses || (sub.presentClasses + sub.absentClasses)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-black text-sm ${
                              isSafe ? 'text-[#10b981]' : isZero ? 'text-[#ef4444]' : 'text-[#eab308]'
                            }`}
                          >
                            {sub.percentage}%
                          </span>
                          <ChevronRight
                            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                              isExpanded ? 'rotate-90 text-slate-700' : ''
                            }`}
                          />
                        </div>
                      </div>

                      {/* Row 2: Subtitle code & faculty */}
                      <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide truncate">
                        {sub.subjectCode} · {sub.facultyName}
                      </p>

                      {/* Row 3: Progress Bar matching Screenshot 1 */}
                      <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isSafe ? 'bg-[#10b981]' : isZero ? 'bg-[#ef4444]' : 'bg-[#eab308]'
                          }`}
                          style={{
                            width: `${Math.min(100, isZero ? 0 : Math.max(2, sub.percentage))}%`
                          }}
                        />
                      </div>
                    </div>

                    {/* Expandable Date-wise Lecture Sessions Breakdown */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 bg-slate-50/50 border-t border-slate-100 animate-in fade-in slide-in-from-top-1 duration-200">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 py-2 border-b border-slate-200/60">
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            Date-wise Lecture Log ({sessions.length} Classes)
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-extrabold">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              {sub.presentClasses} Present
                            </span>
                            <span className="inline-flex items-center gap-1 text-rose-600 font-extrabold">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                              {sub.absentClasses} Absent
                            </span>
                          </div>
                        </div>

                        {/* Sessions List */}
                        {sessions.length === 0 ? (
                          <div className="mt-3 py-5 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                            <Calendar className="w-5 h-5 text-slate-300" />
                            <span>Date-wise detail not available from Juno ERP.</span>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleManualRefresh(); }}
                              className="mt-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px] transition-all cursor-pointer flex items-center gap-1"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                              Force Sync from Juno
                            </button>
                          </div>
                        ) : (
                          <div className="mt-2 space-y-1.5 max-h-60 overflow-y-auto pr-1">
                            {sessions.map((session, sIdx) => {
                              const isPres = session.status === 'PRESENT';
                              return (
                                <div
                                  key={sIdx}
                                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                                    isPres
                                      ? 'bg-white border-emerald-100/80 shadow-2xs'
                                      : 'bg-rose-50/40 border-rose-200/70 shadow-2xs'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {isPres ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    ) : (
                                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-bold text-slate-900 leading-tight">
                                        {formatSessionDate(session.date)}
                                      </p>
                                      <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                                        <Clock className="w-2.5 h-2.5" />
                                        <span>{session.time || '10:30 AM'}</span>
                                        {session.facultyName && (
                                          <span className="truncate">• {session.facultyName}</span>
                                        )}
                                      </p>
                                    </div>
                                  </div>

                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase shrink-0 ${
                                      isPres
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-700'
                                    }`}
                                  >
                                    {session.status}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Analytics Tab */}
          {activeTab === 'analytics' && (
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 space-y-4">
              <h3 className="font-bold text-base text-slate-900">Attendance Analytics & Criteria</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                DYPIU mandates minimum <strong>75% attendance</strong> across all theory and practical courses.
              </p>

              <div className="space-y-2 pt-2">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-800">Safe Subjects (≥75%)</span>
                  <span className="font-black text-emerald-700">
                    {attendance.subjects.filter(s => s.percentage >= 75).length} Courses
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-800">Borderline / Warning (&lt;75%)</span>
                  <span className="font-black text-amber-700">
                    {attendance.subjects.filter(s => s.percentage < 75).length} Courses
                  </span>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
