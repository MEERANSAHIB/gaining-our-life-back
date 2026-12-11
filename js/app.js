// =========================================================================
// Gaining Our Life Back — Main Application Orchestrator
// =========================================================================

// Firebase is loaded lazily (see loadFirebase) instead of with static imports,
// so the stopwatch, journal and analytics keep working from localStorage even
// when the CDN is offline or blocked (airplane mode, Brave Shields, firewalls).
const FIREBASE_VERSION = "11.6.1";
let initializeApp,
  getAuth, signInWithCredential, onAuthStateChanged,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, signOut, setPersistence, browserLocalPersistence,
  getFirestore, doc, addDoc, setDoc, deleteDoc, getDocs, onSnapshot, collection;

async function loadFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`)
  ]);
  ({ initializeApp } = appMod);
  ({
    getAuth, signInWithCredential, onAuthStateChanged,
    GoogleAuthProvider, signInWithPopup, signInWithRedirect,
    getRedirectResult, signOut, setPersistence, browserLocalPersistence
  } = authMod);
  ({ getFirestore, doc, addDoc, setDoc, deleteDoc, getDocs, onSnapshot, collection } = fsMod);
}

// Application State
const state = {
  user: null,
  userId: null,
  isCloudConnected: false,
  usingFallbackEnvironment: false,
  appId: window.DetoxConstants.STANDALONE_APP_ID,

  timer: {
    isRunning: false,
    currentLapStartTime: null,
    accumulatedMs: 0,
    streakInitialStartTime: null
  },

  urgesDefeated: 0,
  laps: [],
  activeTab: 'stopwatch',

  pendingRelapse: {
    durationMs: 0,
    timestampMs: Date.now(),
    timeBucket: "Afternoon",
    selectedPlatform: null,
    selectedTriggers: [],
    selectedFeelingBefore: null,
    selectedFeelingAfter: null,
    selectedRelapseDuration: null
  },

  resetConfirmPending: false,
  deleteConfirmLapId: null,
  searchQuery: "",
  filterBucket: "ALL"
};

// DOM References Cache
let el = {};
let db = null;
let auth = null;
let unsubscribeTimer = null;
let unsubscribeLaps = null;
let activeListenerUid = null;
let cloudInitPromise = null;
let cloudInitError = null;

function createIdleTimer() {
  return {
    isRunning: false,
    currentLapStartTime: null,
    accumulatedMs: 0,
    streakInitialStartTime: null
  };
}

function resetLocalSessionData() {
  state.timer = createIdleTimer();
  state.laps = [];
  state.urgesDefeated = 0;
  window.DetoxStorage.clearLocalState();
}

function queryElements() {
  el = {
    // Top Bar & Sync
    cloudStatusBadge: document.getElementById('cloudStatusBadge'),
    cloudStatusDot: document.getElementById('cloudStatusDot'),
    cloudStatusText: document.getElementById('cloudStatusText'),
    googleSignInBtn: document.getElementById('googleSignInBtn'),
    userProfileBar: document.getElementById('userProfileBar'),
    userAvatarImg: document.getElementById('userAvatarImg'),
    userDisplayName: document.getElementById('userDisplayName'),
    userEmailText: document.getElementById('userEmailText'),
    googleSignOutBtn: document.getElementById('googleSignOutBtn'),
    installAppBtn: document.getElementById('installAppBtn'),
    footerUserId: document.getElementById('footerUserId'),

    // Mobile Header Overflow Menu
    mobileMenuBtn: document.getElementById('mobileMenuBtn'),
    mobileMenuDropdown: document.getElementById('mobileMenuDropdown'),
    mobileUserItem: document.getElementById('mobileUserItem'),
    mobileUserAvatar: document.getElementById('mobileUserAvatar'),
    mobileUserDisplayName: document.getElementById('mobileUserDisplayName'),
    mobileUserEmail: document.getElementById('mobileUserEmail'),
    mobileCloudDot: document.getElementById('mobileCloudDot'),
    mobileCloudText: document.getElementById('mobileCloudText'),
    mobileSignInBtn: document.getElementById('mobileSignInBtn'),
    mobileSignOutBtn: document.getElementById('mobileSignOutBtn'),
    mobileBackupBtn: document.getElementById('mobileBackupBtn'),
    mobileInstallItem: document.getElementById('mobileInstallItem'),
    mobileInstallBtn: document.getElementById('mobileInstallBtn'),

    // Tab Navigation Buttons
    navTabs: document.querySelectorAll('[data-tab-target]'),
    viewStopwatch: document.getElementById('view-stopwatch'),
    viewAnalytics: document.getElementById('view-analytics'),
    viewJournal: document.getElementById('view-journal'),

    // Cloud Diagnostic Banner
    cloudDiagnosticBanner: document.getElementById('cloudDiagnosticBanner'),
    cloudDiagnosticTitle: document.getElementById('cloudDiagnosticTitle'),
    cloudDiagnosticMessage: document.getElementById('cloudDiagnosticMessage'),
    diagnosticOpenRulesBtn: document.getElementById('diagnosticOpenRulesBtn'),
    rulesHelperModal: document.getElementById('rulesHelperModal'),
    closeRulesHelperModalBtn: document.getElementById('closeRulesHelperModalBtn'),
    copyFirestoreRulesBtn: document.getElementById('copyFirestoreRulesBtn'),
    firestoreRulesCode: document.getElementById('firestoreRulesCode'),

    // Stopwatch Controls & Display
    streakLiveIndicator: document.getElementById('streakLiveIndicator'),
    streakPulseDot: document.getElementById('streakPulseDot'),
    streakStatusLabel: document.getElementById('streakStatusLabel'),
    currentLapNumberBadge: document.getElementById('currentLapNumberBadge'),
    cravingsDefeatedBadge: document.getElementById('cravingsDefeatedBadge'),
    cravingsDefeatedText: document.getElementById('cravingsDefeatedText'),
    timerDays: document.getElementById('timerDays'),
    timerHours: document.getElementById('timerHours'),
    timerMinutes: document.getElementById('timerMinutes'),
    timerSeconds: document.getElementById('timerSeconds'),
    currentLapTotalHours: document.getElementById('currentLapTotalHours'),
    lapStartedAtBadge: document.getElementById('lapStartedAtBadge'),
    pbProgressLabel: document.getElementById('pbProgressLabel'),
    pbProgressBar: document.getElementById('pbProgressBar'),
    toggleTimerBtn: document.getElementById('toggleTimerBtn'),
    toggleTimerText: document.getElementById('toggleTimerText'),
    relapseBtn: document.getElementById('relapseBtn'),
    resetTimerBtn: document.getElementById('resetTimerBtn'),
    resetTimerText: document.getElementById('resetTimerText'),
    openUrgeSurferBtn: document.getElementById('openUrgeSurferBtn'),

    // Backdate Drawer
    openBackdateBtn: document.getElementById('openBackdateBtn'),
    backdateDrawer: document.getElementById('backdateDrawer'),
    closeBackdateBtn: document.getElementById('closeBackdateBtn'),
    customStartTimeInput: document.getElementById('customStartTimeInput'),
    applyBackdateBtn: document.getElementById('applyBackdateBtn'),

    // KPIs & Reclaimed Life
    kpiTotalCleanTime: document.getElementById('kpiTotalCleanTime'),
    kpiTotalCleanSub: document.getElementById('kpiTotalCleanSub'),
    kpiLongestLap: document.getElementById('kpiLongestLap'),
    kpiLongestLapSub: document.getElementById('kpiLongestLapSub'),
    kpiAverageLap: document.getElementById('kpiAverageLap'),
    kpiAverageLapSub: document.getElementById('kpiAverageLapSub'),
    kpiTotalRelapses: document.getElementById('kpiTotalRelapses'),
    kpiTotalRelapsesSub: document.getElementById('kpiTotalRelapsesSub'),
    reclaimedTotalHoursText: document.getElementById('reclaimedTotalHoursText'),
    statBooksEquivalent: document.getElementById('statBooksEquivalent'),
    statWorkoutsEquivalent: document.getElementById('statWorkoutsEquivalent'),
    statDeepFocusCycles: document.getElementById('statDeepFocusCycles'),
    statUrgesDefeatedCount: document.getElementById('statUrgesDefeatedCount'),

    // Pattern Analytics
    vulnerabilitySummaryText: document.getElementById('vulnerabilitySummaryText'),
    timeOfDayBucketsContainer: document.getElementById('timeOfDayBucketsContainer'),
    vulnerabilityAdviceBox: document.getElementById('vulnerabilityAdviceBox'),
    topTriggersContainer: document.getElementById('topTriggersContainer'),
    topPlatformsContainer: document.getElementById('topPlatformsContainer'),
    emotionalPairsContainer: document.getElementById('emotionalPairsContainer'),
    emotionInsightText: document.getElementById('emotionInsightText'),
    loadDemoDataBtn: document.getElementById('loadDemoDataBtn'),

    // Consistency & Milestones
    consistencyHeatmapGrid: document.getElementById('consistencyHeatmapGrid'),
    milestonesContainer: document.getElementById('milestonesContainer'),

    // History & Search
    searchLapsInput: document.getElementById('searchLapsInput'),
    filterTimeBucketSelect: document.getElementById('filterTimeBucketSelect'),
    lapHistoryList: document.getElementById('lapHistoryList'),

    // Relapse Modal
    relapseModal: document.getElementById('relapseModal'),
    closeRelapseModalBtn: document.getElementById('closeRelapseModalBtn'),
    cancelRelapseModalBtn: document.getElementById('cancelRelapseModalBtn'),
    relapseForm: document.getElementById('relapseForm'),
    modalCapturedDurationText: document.getElementById('modalCapturedDurationText'),
    modalCapturedHoursDecimal: document.getElementById('modalCapturedHoursDecimal'),
    modalCapturedTimestampText: document.getElementById('modalCapturedTimestampText'),
    modalCapturedBucketBadge: document.getElementById('modalCapturedBucketBadge'),
    platformPillsContainer: document.getElementById('platformPillsContainer'),
    customPlatformContainer: document.getElementById('customPlatformContainer'),
    customPlatformInput: document.getElementById('customPlatformInput'),
    triggerPillsContainer: document.getElementById('triggerPillsContainer'),
    whatHappenedBeforeInput: document.getElementById('whatHappenedBeforeInput'),
    feelingBeforePillsContainer: document.getElementById('feelingBeforePillsContainer'),
    feelingBeforeNoteInput: document.getElementById('feelingBeforeNoteInput'),
    feelingAfterPillsContainer: document.getElementById('feelingAfterPillsContainer'),
    feelingAfterNoteInput: document.getElementById('feelingAfterNoteInput'),
    relapseDurationPillsContainer: document.getElementById('relapseDurationPillsContainer'),
    nextTimePlanInput: document.getElementById('nextTimePlanInput'),
    autoRestartNextLapCheckbox: document.getElementById('autoRestartNextLapCheckbox'),

    // Urge Surfer Modal
    urgeSurferModal: document.getElementById('urgeSurferModal'),
    closeUrgeSurferBtn: document.getElementById('closeUrgeSurferBtn'),
    urgeTimerDisplay: document.getElementById('urgeTimerDisplay'),
    urgeBreathingCue: document.getElementById('urgeBreathingCue'),
    urgeRealityCheckText: document.getElementById('urgeRealityCheckText'),
    urgeDefeatedBtn: document.getElementById('urgeDefeatedBtn'),
    urgeRelapsedBtn: document.getElementById('urgeRelapsedBtn'),

    // Backup & Export Modal
    openBackupModalBtn: document.getElementById('openBackupModalBtn'),
    backupModal: document.getElementById('backupModal'),
    closeBackupModalBtn: document.getElementById('closeBackupModalBtn'),
    backupModalCloudState: document.getElementById('backupModalCloudState'),
    backupModalLapCount: document.getElementById('backupModalLapCount'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    copyMarkdownReportBtn: document.getElementById('copyMarkdownReportBtn'),
    triggerImportJsonBtn: document.getElementById('triggerImportJsonBtn'),
    importJsonFileInput: document.getElementById('importJsonFileInput'),
    resetAllDataBtn: document.getElementById('resetAllDataBtn'),

    // Toast
    toastBanner: document.getElementById('toastBanner'),
    toastMessage: document.getElementById('toastMessage')
  };
}

// -------------------------------------------------------------------------
// Helpers & Notifications
// -------------------------------------------------------------------------
function showToast(message) {
  if (!el.toastMessage || !el.toastBanner) return;
  el.toastMessage.textContent = message;
  el.toastBanner.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    el.toastBanner.classList.add('hidden');
  }, 3200);
}

function triggerHaptic(type = 'start') {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
  try {
    switch (type) {
      case 'start':
        navigator.vibrate(40);
        break;
      case 'relapse':
        navigator.vibrate(100);
        break;
      case 'success':
        navigator.vibrate([50, 40, 50, 40, 100]);
        break;
      case 'tap':
        navigator.vibrate(25);
        break;
    }
  } catch (err) {
    // Vibration ignored if unavailable or blocked
  }
}

function getElapsedMs() {
  const { isRunning, currentLapStartTime, accumulatedMs } = state.timer;
  if (isRunning && currentLapStartTime) {
    return Math.max(0, accumulatedMs + (Date.now() - currentLapStartTime));
  }
  return Math.max(0, accumulatedMs);
}

// -------------------------------------------------------------------------
// Tab Navigation Controller (Modular 3-View Experience)
// -------------------------------------------------------------------------
function switchTab(targetTab) {
  state.activeTab = targetTab;
  window.DetoxStorage.saveActiveTab(targetTab);

  const views = {
    stopwatch: el.viewStopwatch,
    analytics: el.viewAnalytics,
    journal: el.viewJournal
  };

  Object.entries(views).forEach(([tabName, viewEl]) => {
    if (!viewEl) return;
    if (tabName === targetTab) {
      viewEl.classList.remove('hidden');
    } else {
      viewEl.classList.add('hidden');
    }
  });

  // Mark the active tab (desktop tabs and mobile bottom bar share the same state classes)
  if (el.navTabs) {
    el.navTabs.forEach(btn => {
      const isTarget = btn.getAttribute('data-tab-target') === targetTab;
      btn.classList.toggle('is-active', isTarget);
      btn.setAttribute('aria-selected', isTarget ? 'true' : 'false');
    });
  }

  // Trigger render on switch
  renderAll();
}

// -------------------------------------------------------------------------
// Stopwatch Rendering & Ticker
// -------------------------------------------------------------------------
function renderStopwatchTick() {
  const elapsedMs = getElapsedMs();
  const totalSeconds = Math.floor(elapsedMs / 1000);

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (el.timerDays) el.timerDays.textContent = String(days);
  if (el.timerHours) el.timerHours.textContent = String(hours);
  if (el.timerMinutes) el.timerMinutes.textContent = String(minutes).padStart(2, '0');
  if (el.timerSeconds) el.timerSeconds.textContent = String(seconds).padStart(2, '0');

  const totalHoursDecimal = (elapsedMs / (1000 * 60 * 60)).toFixed(2);
  if (el.currentLapTotalHours) el.currentLapTotalHours.textContent = `${totalHoursDecimal} hrs`;

  updatePersonalBestBar(elapsedMs);
}

function updatePersonalBestBar(currentElapsedMs) {
  if (!el.pbProgressBar || !el.pbProgressLabel) return;

  let maxPastLapMs = 0;
  state.laps.forEach(l => {
    if ((l.durationMs || 0) > maxPastLapMs) maxPastLapMs = l.durationMs;
  });

  if (maxPastLapMs <= 0) {
    const target24h = 24 * 3600 * 1000;
    const pct = Math.min(100, (currentElapsedMs / target24h) * 100);
    el.pbProgressBar.style.width = `${pct.toFixed(1)}%`;
    el.pbProgressLabel.textContent = `${pct.toFixed(1)}% of the 24-hour milestone`;
  } else if (currentElapsedMs >= maxPastLapMs) {
    el.pbProgressBar.style.width = `100%`;
    el.pbProgressLabel.textContent = `New personal best (${window.DetoxConstants.formatDurationCompact(currentElapsedMs)})`;
  } else {
    const pct = Math.min(100, (currentElapsedMs / maxPastLapMs) * 100);
    el.pbProgressBar.style.width = `${pct.toFixed(1)}%`;
    el.pbProgressLabel.textContent = `${pct.toFixed(1)}% of your best (${window.DetoxConstants.formatDurationCompact(maxPastLapMs)})`;
  }
}

function renderStopwatchUI() {
  renderStopwatchTick();
  const nextLapNum = state.laps.length + 1;
  if (el.currentLapNumberBadge) el.currentLapNumberBadge.textContent = `Lap ${nextLapNum}`;

  if (el.streakStatusLabel) {
    if (state.timer.isRunning) {
      el.streakStatusLabel.textContent = "Streak running";
      if (el.streakPulseDot) el.streakPulseDot.className = "dot dot-live";
      if (el.streakLiveIndicator) el.streakLiveIndicator.className = "status status-live";
      // Lap is running: hide Start button, prominently show Relapse & Reflect button
      if (el.toggleTimerBtn) el.toggleTimerBtn.classList.add('hidden');
      if (el.relapseBtn) {
        el.relapseBtn.classList.remove('hidden');
        el.relapseBtn.classList.add('flex');
      }
    } else {
      const hasElapsed = getElapsedMs() > 0;
      el.streakStatusLabel.textContent = hasElapsed ? "Ready to resume" : "Ready to start";
      if (el.streakPulseDot) el.streakPulseDot.className = "dot";
      if (el.streakLiveIndicator) el.streakLiveIndicator.className = "status status-idle";
      if (el.toggleTimerText) el.toggleTimerText.textContent = hasElapsed ? "Resume detox lap" : "Start detox lap";
      // Lap stopped: show Start button, hide Relapse button
      if (el.toggleTimerBtn) {
        el.toggleTimerBtn.classList.remove('hidden');
      }
      if (el.relapseBtn) {
        el.relapseBtn.classList.add('hidden');
        el.relapseBtn.classList.remove('flex');
      }
    }
  }

  if (el.lapStartedAtBadge) {
    if (state.timer.streakInitialStartTime) {
      el.lapStartedAtBadge.textContent = `Streak started ${window.DetoxConstants.formatDateTimeReadable(state.timer.streakInitialStartTime)}`;
    } else {
      el.lapStartedAtBadge.textContent = "Streak not started yet";
    }
  }
}

// -------------------------------------------------------------------------
// Dashboard & Analytics Coordinator
// -------------------------------------------------------------------------
function renderKPIsAndAnalytics() {
  const laps = state.laps;
  const currentElapsedMs = getElapsedMs();

  // 1. Total Clean Time
  const pastTotalMs = laps.reduce((acc, l) => acc + (Number(l.durationMs) || 0), 0);
  const grandTotalMs = pastTotalMs + currentElapsedMs;
  if (el.kpiTotalCleanTime) el.kpiTotalCleanTime.textContent = window.DetoxConstants.formatHoursLabel(grandTotalMs);
  if (el.kpiTotalCleanSub) el.kpiTotalCleanSub.textContent = `${(pastTotalMs / 3600000).toFixed(1)}h in past laps, ${(currentElapsedMs / 3600000).toFixed(1)}h in this one`;

  // 2. Longest Lap
  const maxPastMs = laps.reduce((max, l) => Math.max(max, Number(l.durationMs) || 0), 0);
  const longestOverallMs = Math.max(maxPastMs, currentElapsedMs);
  if (el.kpiLongestLap) el.kpiLongestLap.textContent = window.DetoxConstants.formatDurationCompact(longestOverallMs);
  if (el.kpiLongestLapSub) el.kpiLongestLapSub.textContent = `${(longestOverallMs / 3600000).toFixed(2)} hours in your longest lap`;

  // 3. Average Lap Duration
  if (el.kpiAverageLap) {
    if (laps.length > 0) {
      const avgMs = pastTotalMs / laps.length;
      el.kpiAverageLap.textContent = window.DetoxConstants.formatDurationCompact(avgMs);
      if (el.kpiAverageLapSub) el.kpiAverageLapSub.textContent = `${(avgMs / 3600000).toFixed(2)} hrs between slips`;
    } else {
      el.kpiAverageLap.textContent = "None yet";
      if (el.kpiAverageLapSub) el.kpiAverageLapSub.textContent = "Finish a lap to see this";
    }
  }

  // 4. Total Relapses Logged
  if (el.kpiTotalRelapses) el.kpiTotalRelapses.textContent = String(laps.length);
  if (el.backupModalLapCount) el.backupModalLapCount.textContent = String(laps.length);

  // 5. Cravings Defeated Badge
  if (el.cravingsDefeatedText) el.cravingsDefeatedText.textContent = `${state.urgesDefeated} ${state.urgesDefeated === 1 ? 'urge' : 'urges'} surfed`;

  // 6. Tangible Life Reclaimed Calculator
  const totalHoursNum = grandTotalMs / (1000 * 60 * 60);
  if (el.reclaimedTotalHoursText) el.reclaimedTotalHoursText.textContent = totalHoursNum.toFixed(1);
  if (el.statBooksEquivalent) el.statBooksEquivalent.textContent = (totalHoursNum / 5.0).toFixed(1);
  if (el.statWorkoutsEquivalent) el.statWorkoutsEquivalent.textContent = String(Math.floor(totalHoursNum));
  if (el.statDeepFocusCycles) el.statDeepFocusCycles.textContent = String(Math.floor(totalHoursNum / 1.5));
  if (el.statUrgesDefeatedCount) el.statUrgesDefeatedCount.textContent = String(state.urgesDefeated);

  // 7. Behavioral Pattern Cards
  window.DetoxAnalytics.renderVulnerabilityWindow(laps, el.timeOfDayBucketsContainer, el.vulnerabilitySummaryText, el.vulnerabilityAdviceBox);
  window.DetoxAnalytics.renderTopTriggersAndPlatforms(laps, el.topTriggersContainer, el.topPlatformsContainer);
  window.DetoxAnalytics.renderEmotionalLoop(laps, el.emotionalPairsContainer, el.emotionInsightText);

  // 8. Heatmap & Milestones
  window.DetoxAnalytics.renderConsistencyHeatmap(state.timer, laps, el.consistencyHeatmapGrid);
  // Milestones are about a single clean streak (as the badges and README describe),
  // not cumulative time across laps.
  window.DetoxAnalytics.renderMilestones(longestOverallMs, el.milestonesContainer);
}

// -------------------------------------------------------------------------
// Lap History Timeline & Journal
// -------------------------------------------------------------------------
function renderLapHistory() {
  if (!el.lapHistoryList) return;

  const query = (state.searchQuery || "").toLowerCase().trim();
  const bucketFilter = state.filterBucket || "ALL";

  const totalCount = state.laps.length;
  const numberedLaps = state.laps.map((lap, index) => ({
    ...lap,
    lapNumber: totalCount - index
  }));

  const filtered = numberedLaps.filter(lap => {
    if (bucketFilter !== 'ALL' && lap.timeOfDayBucket !== bucketFilter) return false;
    if (!query) return true;
    const haystack = [
      lap.platform,
      ...(lap.triggers || []),
      lap.whatHappenedBefore,
      lap.feelingBefore,
      lap.feelingBeforeNote,
      lap.feelingAfter,
      lap.feelingAfterNote,
      lap.timeOfDayBucket
    ].join(' ').toLowerCase();
    return haystack.includes(query);
  });

  if (filtered.length === 0) {
    el.lapHistoryList.innerHTML = `
      <div class="py-6 max-w-[48ch]">
        <p class="font-semibold text-ink">${totalCount === 0 ? 'No laps in your journal yet' : 'No laps match this search'}</p>
        <p class="text-mute text-sm mt-1">${totalCount === 0
          ? 'When you slip, save a reflection and it will appear here. Or open Patterns and fill in sample data to see how the insights look.'
          : 'Try a different word, or set the time of day back to any.'}</p>
      </div>
    `;
    return;
  }

  const esc = window.DetoxConstants.escapeHtml;

  el.lapHistoryList.innerHTML = filtered.map(lap => {
    const isConfirmingDelete = state.deleteConfirmLapId === lap.id;
    const triggersHtml = (lap.triggers || []).map(t => `<span class="tag tag-ember">${esc(t)}</span>`).join('');
    const notes = [
      lap.feelingBeforeNote ? `<p><span class="text-ink font-semibold">Before:</span> ${esc(lap.feelingBeforeNote)}</p>` : '',
      lap.feelingAfterNote ? `<p><span class="text-ink font-semibold">After:</span> ${esc(lap.feelingAfterNote)}</p>` : '',
      lap.nextTimePlan ? `<p><span class="text-lamp-text font-semibold">Next time:</span> ${esc(lap.nextTimePlan)}</p>` : ''
    ].join('');

    return `
      <article class="rail-item">
        <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h4 class="numeral text-ink text-[2rem]">Lap ${lap.lapNumber}</h4>
          <span class="text-lamp-text font-semibold tabular-nums">${window.DetoxConstants.formatDurationCompact(lap.durationMs)} clean <span class="text-mute font-normal">(${Number(lap.hoursAvoided || 0).toFixed(2)} hrs)</span></span>
        </div>
        <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
          <span>${window.DetoxConstants.formatDateTimeReadable(lap.relapsedAtMs)}</span>
          <span class="tag">${esc(lap.timeOfDayBucket || 'Day')}</span>
          <span class="tag">${esc(lap.platform || 'Social media')}</span>
          ${lap.relapseDuration ? `<span class="tag tag-ember">Scrolled ${esc(lap.relapseDuration)}</span>` : ''}
          <button type="button" data-delete-lap="${esc(lap.id)}" class="${isConfirmingDelete ? 'text-ember-text font-semibold underline' : 'link-btn'} ml-auto">${isConfirmingDelete ? 'Tap again to delete' : 'Delete'}</button>
        </div>

        <div class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 text-[0.95rem]">
          <div class="space-y-2.5">
            <div class="text-ink font-semibold">What set it off</div>
            ${triggersHtml ? `<div class="flex flex-wrap gap-1.5">${triggersHtml}</div>` : '<p class="text-mute">No trigger chosen</p>'}
            ${lap.whatHappenedBefore ? `<p class="text-mute border-l-2 border-line pl-3">${esc(lap.whatHappenedBefore)}</p>` : ''}
          </div>
          <div class="space-y-2.5">
            <div class="text-ink font-semibold">How it felt</div>
            <p class="text-mute">
              <span class="text-ink">${esc(lap.feelingBefore || 'Not noted')}</span> before,
              <span class="text-ink">${esc(lap.feelingAfter || 'not noted')}</span> after
            </p>
            ${notes ? `<div class="text-mute space-y-1">${notes}</div>` : ''}
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function renderAll() {
  renderStopwatchUI();
  renderKPIsAndAnalytics();
  renderLapHistory();
}

// -------------------------------------------------------------------------
// Stopwatch Actions
// -------------------------------------------------------------------------
// There is no pause: a detox lap only ever runs. The button is hidden while the
// timer is running and only starts a lap (or resumes one that was paused in an
// older version of the app).
function toggleStopwatch() {
  if (state.timer.isRunning) return;
  const now = Date.now();
  if (state.timer.accumulatedMs === 0) {
    state.timer.streakInitialStartTime = now;
  }
  state.timer.currentLapStartTime = now;
  state.timer.isRunning = true;
  if (!state.user) window.DetoxStorage.setOwnerUid('local-started');
  triggerHaptic('start');
  showToast("Lap started. The timer is running.");
  saveTimerStateToCloud();
}

function handleResetClick() {
  if (!state.resetConfirmPending) {
    state.resetConfirmPending = true;
    triggerHaptic('tap');
    if (el.resetTimerText) el.resetTimerText.textContent = "Tap again to discard";
    if (el.resetTimerBtn) el.resetTimerBtn.classList.add('text-ember-text', 'font-semibold');
    clearTimeout(window.__resetConfirmTimeout);
    window.__resetConfirmTimeout = setTimeout(() => {
      state.resetConfirmPending = false;
      if (el.resetTimerText) el.resetTimerText.textContent = "Discard lap and reset to zero";
      if (el.resetTimerBtn) el.resetTimerBtn.classList.remove('text-ember-text', 'font-semibold');
    }, 3500);
    return;
  }

  state.resetConfirmPending = false;
  triggerHaptic('relapse');
  if (el.resetTimerText) el.resetTimerText.textContent = "Discard lap and reset to zero";
  if (el.resetTimerBtn) el.resetTimerBtn.classList.remove('text-ember-text', 'font-semibold');

  const now = Date.now();
  state.timer = {
    isRunning: true,
    currentLapStartTime: now,
    accumulatedMs: 0,
    streakInitialStartTime: now
  };
  if (!state.user) window.DetoxStorage.setOwnerUid('local-started');
  if (el.backdateDrawer) el.backdateDrawer.classList.add('hidden');
  saveTimerStateToCloud();
  showToast("Lap discarded. Fresh lap started at 00:00:00.");
}

// -------------------------------------------------------------------------
// Relapse Reflection Modal Logic
// -------------------------------------------------------------------------
function openRelapseModal() {
  const capturedMs = getElapsedMs();
  const now = Date.now();
  const bucket = window.DetoxConstants.getTimeOfDayBucket(new Date(now));

  state.pendingRelapse = {
    durationMs: capturedMs,
    timestampMs: now,
    timeBucket: bucket,
    // Nothing is pre-selected: pre-filled answers would skew the pattern analytics.
    selectedPlatform: null,
    selectedTriggers: [],
    selectedFeelingBefore: null,
    selectedFeelingAfter: null,
    selectedRelapseDuration: null
  };

  // The lap is saved exactly as measured; it is shown as hours.minutes (hh.mm).
  const totalMinutes = Math.floor(capturedMs / 60000);
  const hhmm = `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}.${String(totalMinutes % 60).padStart(2, '0')}`;
  if (el.modalCapturedDurationText) el.modalCapturedDurationText.textContent = hhmm;
  if (el.modalCapturedHoursDecimal) el.modalCapturedHoursDecimal.textContent = 'hh.mm';
  if (el.modalCapturedTimestampText) el.modalCapturedTimestampText.textContent = window.DetoxConstants.formatDateTimeReadable(now);
  if (el.modalCapturedBucketBadge) el.modalCapturedBucketBadge.textContent = bucket;
  const nextLapNumberEl = document.getElementById('nextLapNumberText');
  if (nextLapNumberEl) nextLapNumberEl.textContent = String(state.laps.length + 2);

  if (el.whatHappenedBeforeInput) el.whatHappenedBeforeInput.value = "";
  if (el.feelingBeforeNoteInput) el.feelingBeforeNoteInput.value = "";
  if (el.feelingAfterNoteInput) el.feelingAfterNoteInput.value = "";
  if (el.nextTimePlanInput) el.nextTimePlanInput.value = "";
  if (el.customPlatformInput) el.customPlatformInput.value = "";
  if (el.customPlatformContainer) el.customPlatformContainer.classList.add('hidden');

  renderModalPills();
  if (el.relapseModal) el.relapseModal.classList.remove('hidden');
}

function closeRelapseModal() {
  if (el.relapseModal) el.relapseModal.classList.add('hidden');
}

function renderModalPills() {
  if (!el.platformPillsContainer) return;

  el.platformPillsContainer.innerHTML = window.DetoxConstants.PLATFORM_OPTIONS.map(plat => {
    const active = state.pendingRelapse.selectedPlatform === plat;
    return `
      <button type="button" data-platform="${plat}" class="chip ${active ? 'chip-on' : ''}" aria-pressed="${active}">
        ${plat}
      </button>
    `;
  }).join('');

  if (el.customPlatformContainer) {
    if (state.pendingRelapse.selectedPlatform === 'Other') {
      el.customPlatformContainer.classList.remove('hidden');
      if (el.customPlatformInput && document.activeElement !== el.customPlatformInput) {
        setTimeout(() => el.customPlatformInput.focus(), 50);
      }
    } else {
      el.customPlatformContainer.classList.add('hidden');
    }
  }

  el.triggerPillsContainer.innerHTML = window.DetoxConstants.TRIGGER_OPTIONS.map(trig => {
    const active = state.pendingRelapse.selectedTriggers.includes(trig);
    return `
      <button type="button" data-trigger="${trig}" class="chip ${active ? 'chip-on-ember' : ''}" aria-pressed="${active}">
        ${trig}
      </button>
    `;
  }).join('');

  el.feelingBeforePillsContainer.innerHTML = window.DetoxConstants.FEELING_BEFORE_OPTIONS.map(feel => {
    const active = state.pendingRelapse.selectedFeelingBefore === feel;
    return `
      <button type="button" data-before="${feel}" class="chip ${active ? 'chip-on' : ''}" aria-pressed="${active}">
        ${feel}
      </button>
    `;
  }).join('');

  el.feelingAfterPillsContainer.innerHTML = window.DetoxConstants.FEELING_AFTER_OPTIONS.map(feel => {
    const active = state.pendingRelapse.selectedFeelingAfter === feel;
    return `
      <button type="button" data-after="${feel}" class="chip ${active ? 'chip-on' : ''}" aria-pressed="${active}">
        ${feel}
      </button>
    `;
  }).join('');

  if (el.relapseDurationPillsContainer) {
    el.relapseDurationPillsContainer.innerHTML = window.DetoxConstants.RELAPSE_DURATION_OPTIONS.map(dur => {
      const active = state.pendingRelapse.selectedRelapseDuration === dur;
      return `
        <button type="button" data-relapse-duration="${dur}" class="chip ${active ? 'chip-on' : ''}" aria-pressed="${active}">
          ${dur}
        </button>
      `;
    }).join('');
  }
}

async function handleRelapseFormSubmit(e) {
  e.preventDefault();

  const missing = [];
  if (!state.pendingRelapse.selectedPlatform) missing.push('the app or site');
  if (!state.pendingRelapse.selectedFeelingBefore) missing.push('how you felt before');
  if (!state.pendingRelapse.selectedFeelingAfter) missing.push('how you feel now');
  if (missing.length > 0) {
    showToast(`Please choose ${missing.join(', ')}`);
    return;
  }

  const finalDurationMs = state.pendingRelapse.durationMs;

  const finalHours = Number((finalDurationMs / (1000 * 60 * 60)).toFixed(2));
  const now = Date.now();

  let chosenPlatform = state.pendingRelapse.selectedPlatform || "Other";
  if (chosenPlatform === "Other" && el.customPlatformInput && el.customPlatformInput.value.trim()) {
    chosenPlatform = el.customPlatformInput.value.trim();
  }

  const lapRecord = {
    durationMs: finalDurationMs,
    hoursAvoided: finalHours,
    startedAtMs: state.timer.streakInitialStartTime || (now - finalDurationMs),
    relapsedAtMs: state.pendingRelapse.timestampMs || now,
    timeOfDayBucket: state.pendingRelapse.timeBucket,
    platform: chosenPlatform,
    triggers: state.pendingRelapse.selectedTriggers.length > 0 ? state.pendingRelapse.selectedTriggers : ["Unspecified"],
    whatHappenedBefore: el.whatHappenedBeforeInput ? el.whatHappenedBeforeInput.value.trim() : "",
    feelingBefore: state.pendingRelapse.selectedFeelingBefore,
    feelingBeforeNote: el.feelingBeforeNoteInput ? el.feelingBeforeNoteInput.value.trim() : "",
    feelingAfter: state.pendingRelapse.selectedFeelingAfter,
    feelingAfterNote: el.feelingAfterNoteInput ? el.feelingAfterNoteInput.value.trim() : "",
    relapseDuration: state.pendingRelapse.selectedRelapseDuration || "",
    nextTimePlan: el.nextTimePlanInput ? el.nextTimePlanInput.value.trim() : ""
  };

  closeRelapseModal();
  triggerHaptic('relapse');

  const shouldAutoRestart = el.autoRestartNextLapCheckbox ? el.autoRestartNextLapCheckbox.checked : true;
  state.timer = {
    isRunning: shouldAutoRestart,
    currentLapStartTime: shouldAutoRestart ? now : null,
    accumulatedMs: 0,
    streakInitialStartTime: shouldAutoRestart ? now : null
  };

  await Promise.all([
    addLapRecordToCloud(lapRecord),
    saveTimerStateToCloud()
  ]);

  showToast(`Lap saved: ${window.DetoxConstants.formatDurationCompact(finalDurationMs)} clean. Next lap started.`);
}

// -------------------------------------------------------------------------
// Urge Surfer Integration
// -------------------------------------------------------------------------
function openUrgeSurfer() {
  window.DetoxUrgeSurfer.startSession(state.laps, {
    timerDisplay: el.urgeTimerDisplay,
    breathingCue: el.urgeBreathingCue,
    realityCheckText: el.urgeRealityCheckText,
    defeatedBtn: el.urgeDefeatedBtn
  });
  if (el.urgeSurferModal) el.urgeSurferModal.classList.remove('hidden');
}

function closeUrgeSurfer() {
  window.DetoxUrgeSurfer.stopSession();
  if (el.urgeSurferModal) el.urgeSurferModal.classList.add('hidden');
}

async function handleUrgeDefeated() {
  closeUrgeSurfer();
  triggerHaptic('success');
  state.urgesDefeated = (state.urgesDefeated || 0) + 1;
  window.DetoxStorage.saveStats(state.urgesDefeated);
  renderKPIsAndAnalytics();
  saveTimerStateToCloud();
  showToast(`Urge surfed. That is ${state.urgesDefeated} so far.`);
}

function handleUrgeRelapsed() {
  closeUrgeSurfer();
  triggerHaptic('tap');
  openRelapseModal();
}

// -------------------------------------------------------------------------
// Firebase Cloud Synchronization
// -------------------------------------------------------------------------
function updateCloudBadge(status, label) {
  const dotClasses = status === 'online'
    ? ['dot', 'bg-lamp']
    : status === 'syncing'
      ? ['dot', 'bg-faint', 'dot-live']
      : ['dot', 'bg-mute'];

  if (el.cloudStatusText && el.cloudStatusDot) {
    el.cloudStatusText.textContent = label;
    el.cloudStatusDot.className = dotClasses.join(' ');
  }
  if (el.mobileCloudText && el.mobileCloudDot) {
    el.mobileCloudText.textContent = label;
    el.mobileCloudDot.className = dotClasses.join(' ');
  }
  if (status === 'online' && el.backupModalCloudState) {
    el.backupModalCloudState.textContent = "Connected and synced";
    el.backupModalCloudState.className = "font-semibold text-lamp-text";
  } else if (status !== 'online' && status !== 'syncing' && el.backupModalCloudState) {
    el.backupModalCloudState.textContent = "Offline / Local Storage Mode";
    el.backupModalCloudState.className = "font-semibold text-ink";
  }
}

function updateAuthUI(user) {
  const isGoogleLinked = user && !user.isAnonymous && (
    (user.providerData && user.providerData.some(p => p.providerId === 'google.com')) ||
    user.displayName ||
    user.email
  );

  const displayName = user && (user.displayName || (user.email ? user.email.split('@')[0] : 'Google Account'));
  const email = user && (user.email || 'Synced');
  const initials = displayName ? encodeURIComponent(displayName.charAt(0).toUpperCase()) : 'U';
  const photo = (user && user.photoURL) || `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='16' fill='%23F2B705'/%3E%3Ctext x='16' y='21.5' text-anchor='middle' font-family='sans-serif' font-size='15' font-weight='700' fill='%23231800'%3E${initials}%3C/text%3E%3C/svg%3E`;

  if (isGoogleLinked) {
    if (el.googleSignInBtn) {
      el.googleSignInBtn.classList.add('hidden');
      el.googleSignInBtn.style.display = 'none';
    }
    if (el.userProfileBar) {
      el.userProfileBar.classList.remove('hidden');
      el.userProfileBar.classList.add('flex');
      el.userProfileBar.style.display = 'flex';
    }
    if (el.userAvatarImg) el.userAvatarImg.src = photo;
    if (el.userDisplayName) el.userDisplayName.textContent = displayName;
    if (el.userEmailText) el.userEmailText.textContent = email;

    // Mobile Menu updates
    if (el.mobileSignInBtn) {
      el.mobileSignInBtn.classList.add('hidden');
      el.mobileSignInBtn.style.display = 'none';
    }
    if (el.mobileUserItem) {
      el.mobileUserItem.classList.remove('hidden');
      el.mobileUserItem.style.display = 'block';
    }
    if (el.mobileSignOutBtn) {
      el.mobileSignOutBtn.classList.remove('hidden');
      el.mobileSignOutBtn.classList.add('flex');
      el.mobileSignOutBtn.style.display = 'flex';
    }
    if (el.mobileUserAvatar) el.mobileUserAvatar.src = photo;
    if (el.mobileUserDisplayName) el.mobileUserDisplayName.textContent = displayName;
    if (el.mobileUserEmail) el.mobileUserEmail.textContent = email;
  } else {
    if (el.googleSignInBtn) {
      el.googleSignInBtn.classList.remove('hidden');
      el.googleSignInBtn.style.display = '';
    }
    if (el.userProfileBar) {
      el.userProfileBar.classList.add('hidden');
      el.userProfileBar.classList.remove('flex');
      el.userProfileBar.style.display = 'none';
    }

    // Mobile Menu updates
    if (el.mobileSignInBtn) {
      el.mobileSignInBtn.classList.remove('hidden');
      el.mobileSignInBtn.style.display = 'flex';
    }
    if (el.mobileUserItem) {
      el.mobileUserItem.classList.add('hidden');
      el.mobileUserItem.style.display = 'none';
    }
    if (el.mobileSignOutBtn) {
      el.mobileSignOutBtn.classList.add('hidden');
      el.mobileSignOutBtn.classList.remove('flex');
      el.mobileSignOutBtn.style.display = 'none';
    }
  }
}

async function saveTimerStateToCloud() {
  window.DetoxStorage.saveTimer(state.timer);
  renderStopwatchUI();
  if (!state.user || !db) return;
  try {
    updateCloudBadge('syncing', 'Syncing...');
    const timerDocRef = doc(db, 'artifacts', state.appId, 'users', state.userId, 'detox_state', 'active_timer');
    await setDoc(timerDocRef, {
      isRunning: state.timer.isRunning,
      currentLapStartTime: state.timer.currentLapStartTime,
      accumulatedMs: state.timer.accumulatedMs,
      streakInitialStartTime: state.timer.streakInitialStartTime,
      urgesDefeated: state.urgesDefeated,
      updatedAt: Date.now()
    });
    updateCloudBadge('online', 'Synced');
  } catch (err) {
    console.error("Failed to save timer state:", err);
    updateCloudBadge('offline', 'Cached Locally');
  }
}

async function addLapRecordToCloud(lapRecord) {
  if (!state.user || !db) {
    state.laps.unshift({ id: 'local-' + Date.now(), ...lapRecord });
    window.DetoxStorage.saveLaps(state.laps);
    renderAll();
    return;
  }
  try {
    updateCloudBadge('syncing', 'Saving Lap...');
    const lapsColRef = collection(db, 'artifacts', state.appId, 'users', state.userId, 'detox_laps');
    const docRef = await addDoc(lapsColRef, lapRecord);
    if (!state.laps.some(l => l.relapsedAtMs === lapRecord.relapsedAtMs)) {
      state.laps.unshift({ id: docRef.id, ...lapRecord });
    }
    window.DetoxStorage.saveLaps(state.laps);
    updateCloudBadge('online', 'Synced');
  } catch (err) {
    console.error("Failed to add lap record:", err);
    state.laps.unshift({ id: 'local-' + Date.now(), ...lapRecord });
    window.DetoxStorage.saveLaps(state.laps);
    renderAll();
    updateCloudBadge('offline', 'Saved Locally');
  }
}

async function deleteLapFromCloud(lapId) {
  state.laps = state.laps.filter(l => l.id !== lapId);
  window.DetoxStorage.saveLaps(state.laps);
  renderAll();
  if (!state.user || !db || String(lapId).startsWith('local-')) {
    showToast("Deleted lap entry from local storage");
    return;
  }
  try {
    updateCloudBadge('syncing', 'Deleting...');
    const lapDocRef = doc(db, 'artifacts', state.appId, 'users', state.userId, 'detox_laps', lapId);
    await deleteDoc(lapDocRef);
    updateCloudBadge('online', 'Synced');
    showToast("Deleted lap entry from cloud");
  } catch (err) {
    console.error("Failed to delete lap:", err);
  }
}

const syncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('detox_sync_v1') : null;
if (syncChannel) {
  syncChannel.onmessage = (event) => {
    const msg = event && event.data;
    if (msg && msg.type === 'reset' && (!msg.uid || msg.uid === state.userId)) {
      resetLocalSessionData();
      if (msg.uid) window.DetoxStorage.setOwnerUid(msg.uid);
      renderAll();
    }
  };
}

async function resetAllAccountData() {
  const signedInUid = state.user ? state.userId : null;
  // Clear local memory + storage before deleting cloud docs so onSnapshot cannot re-upload old laps.
  resetLocalSessionData();
  if (signedInUid) window.DetoxStorage.setOwnerUid(signedInUid);
  if (syncChannel) syncChannel.postMessage({ type: 'reset', uid: signedInUid });
  renderAll();

  if (!signedInUid || !db) {
    if (el.backupModal) el.backupModal.classList.add('hidden');
    showToast("All local data reset to a clean slate.");
    return;
  }

  try {
    updateCloudBadge('syncing', 'Resetting account...');
    const lapsColRef = collection(db, 'artifacts', state.appId, 'users', signedInUid, 'detox_laps');
    const timerDocRef = doc(db, 'artifacts', state.appId, 'users', signedInUid, 'detox_state', 'active_timer');
    const snap = await getDocs(lapsColRef);
    await Promise.all([
      ...snap.docs.map(d => deleteDoc(d.ref)),
      setDoc(timerDocRef, {
        isRunning: false,
        currentLapStartTime: null,
        accumulatedMs: 0,
        streakInitialStartTime: null,
        urgesDefeated: 0,
        updatedAt: Date.now()
      })
    ]);
    updateCloudBadge('online', 'Synced');
    if (el.backupModal) el.backupModal.classList.add('hidden');
    showToast("All cloud and local data reset.");
  } catch (err) {
    console.error("Failed to reset account data:", err);
    updateCloudBadge('offline', 'Reset partially failed');
    showToast("Could not erase cloud data. Check connection or permissions.");
  }
}

function showPermissionDeniedBanner() {
  updateCloudBadge('offline', 'Rules Setup Needed');
  if (el.cloudDiagnosticBanner) {
    if (el.cloudDiagnosticTitle) el.cloudDiagnosticTitle.textContent = 'Firestore Permission Denied';
    if (el.cloudDiagnosticMessage) {
      el.cloudDiagnosticMessage.textContent = 'Signed in as Google account, but Firestore rules rejected access. Click "See setup steps" to copy and deploy the required rules.';
    }
    el.cloudDiagnosticBanner.classList.remove('hidden');
  }
}

function setupFirestoreListeners() {
  if (!state.user || !db) return;
  if (activeListenerUid === state.userId && unsubscribeTimer && unsubscribeLaps) return;

  if (typeof unsubscribeTimer === 'function') unsubscribeTimer();
  if (typeof unsubscribeLaps === 'function') unsubscribeLaps();
  activeListenerUid = state.userId;

  const timerDocRef = doc(db, 'artifacts', state.appId, 'users', state.userId, 'detox_state', 'active_timer');
  unsubscribeTimer = onSnapshot(
    timerDocRef,
    (docSnap) => {
      if (el.cloudDiagnosticBanner) el.cloudDiagnosticBanner.classList.add('hidden');
      if (docSnap.exists()) {
        const data = docSnap.data();
        state.timer = {
          isRunning: Boolean(data.isRunning),
          currentLapStartTime: data.currentLapStartTime || null,
          accumulatedMs: Number(data.accumulatedMs || 0),
          streakInitialStartTime: data.streakInitialStartTime || data.currentLapStartTime || null
        };
        if (data.urgesDefeated !== undefined) {
          state.urgesDefeated = Number(data.urgesDefeated || 0);
          window.DetoxStorage.saveStats(state.urgesDefeated);
        }
        window.DetoxStorage.saveTimer(state.timer);
      } else {
        // New cloud account: never auto-start the timer; preserve current state (idle by default).
        saveTimerStateToCloud();
      }
      renderStopwatchUI();
      renderKPIsAndAnalytics();
    },
    (error) => {
      console.error("Error listening to timer state:", error);
      showPermissionDeniedBanner();
      renderAll();
    }
  );

  const lapsColRef = collection(db, 'artifacts', state.appId, 'users', state.userId, 'detox_laps');
  let hasMergedInitialLocalLaps = false;
  unsubscribeLaps = onSnapshot(
    lapsColRef,
    (querySnapshot) => {
      const loadedLaps = [];
      querySnapshot.forEach((docItem) => {
        loadedLaps.push({ id: docItem.id, ...docItem.data() });
      });

      // Only merge unsynced offline laps (id starting with 'local-') once on initial connect.
      // Never re-upload cloud-backed laps that were deleted from another tab or reset.
      if (!hasMergedInitialLocalLaps) {
        hasMergedInitialLocalLaps = true;
        for (const localLap of state.laps) {
          if (
            String(localLap.id || '').startsWith('local-') &&
            !loadedLaps.some(cl => cl.relapsedAtMs === localLap.relapsedAtMs)
          ) {
            const { id, ...lapData } = localLap;
            addDoc(lapsColRef, lapData).catch(e => console.error("Sync error:", e));
            loadedLaps.push(localLap);
          }
        }
      }

      loadedLaps.sort((a, b) => (b.relapsedAtMs || 0) - (a.relapsedAtMs || 0));
      state.laps = loadedLaps;
      window.DetoxStorage.saveLaps(state.laps);
      renderAll();
    },
    (error) => {
      console.error("Error listening to laps:", error);
      if (error && error.code === 'permission-denied') {
        showPermissionDeniedBanner();
      }
    }
  );
}

function applyLocalAuthState() {
  state.user = null;
  state.userId = "local";
  state.isCloudConnected = false;
  activeListenerUid = null;
  if (el.footerUserId) el.footerUserId.textContent = "Local Storage Mode";
  updateAuthUI(null);
  updateCloudBadge('offline', 'This device only');
}

function applySignedInUser(user, showGreeting = false) {
  if (!user || user.isAnonymous) return;

  // Clear local cache from any previous Google account so its timer/laps never
  // leak or auto-start on the newly signed-in account. If the cache wasn't
  // explicitly started locally in this build ('local-started'), ensure the timer
  // doesn't auto-start from legacy localStorage data either.
  const cachedOwner = window.DetoxStorage.getOwnerUid();
  if (cachedOwner && cachedOwner !== user.uid && cachedOwner !== 'local-started') {
    resetLocalSessionData();
  } else if (cachedOwner !== 'local-started' && cachedOwner !== user.uid) {
    state.timer = createIdleTimer();
  }

  state.user = user;
  state.userId = user.uid;
  state.isCloudConnected = true;
  if (el.footerUserId) el.footerUserId.textContent = state.userId;
  updateAuthUI(user);
  updateCloudBadge('online', 'Synced');
  window.DetoxStorage.setOwnerUid(user.uid);
  if (showGreeting) {
    showToast(`Signed in as ${user.displayName || user.email}`);
  }
  setupFirestoreListeners();
}

async function executeGoogleRedirect(provider) {
  updateCloudBadge('syncing', 'Connecting');
  showToast("Opening Google Sign-In...");
  
  // Persist local state securely before leaving page
  window.DetoxStorage.saveTimer(state.timer);
  window.DetoxStorage.saveLaps(state.laps);
  window.DetoxStorage.saveStats(state.urgesDefeated);
  window.DetoxStorage.saveActiveTab(state.activeTab);

  await signInWithRedirect(auth, provider);
}

async function handleGoogleSignIn(forceRedirect = false) {
  // Tapped while Firebase is still starting up: wait briefly instead of failing.
  if (!auth && cloudInitPromise) {
    await Promise.race([cloudInitPromise, new Promise(resolve => setTimeout(resolve, 5000))]);
  }
  if (!auth) {
    const reason = cloudInitError ? `: ${cloudInitError.slice(0, 140)}` : '';
    showToast(`Cloud sync unavailable${reason}`);
    return;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // 1. Proactive Detection: Brave Shields blocks popups aggressively
  let isBrave = false;
  if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
    try {
      isBrave = await navigator.brave.isBrave();
    } catch (e) {
      isBrave = false;
    }
  }

  // If Brave or explicitly requested redirect, route directly to zero-popup redirect
  if (forceRedirect || isBrave) {
    try {
      await executeGoogleRedirect(provider);
      return;
    } catch (rErr) {
      console.error("Direct redirect sign-in error:", rErr);
      if (rErr.code === 'auth/unauthorized-domain') {
        const domain = window.location.hostname || 'your domain';
        showToast(`Domain unauthorized: Add ${domain} to Firebase Authorized Domains`);
        if (el.rulesHelperModal) el.rulesHelperModal.classList.remove('hidden');
      } else {
        showToast(`Google Sign-In: ${rErr.message || 'Redirect error'}`);
      }
      return;
    }
  }

  // 2. Standard flow: Attempt popup first for seamless in-page auth without page unload
  try {
    updateCloudBadge('syncing', 'Signing in with Google...');
    const signInResult = await signInWithPopup(auth, provider);
    const resultUser = signInResult.user;

    if (resultUser) {
      applySignedInUser(resultUser, true);
    }
  } catch (err) {
    console.warn("Popup sign-in note:", err);

    if (err.code === 'auth/credential-already-in-use') {
      const credential = GoogleAuthProvider.credentialFromError(err);
      if (credential) {
        try {
          const credRes = await signInWithCredential(auth, credential);
          applySignedInUser(credRes.user, true);
          return;
        } catch (credErr) {
          console.error("Sign-in with credential error:", credErr);
        }
      }
    }

    // 3. Fallback: If browser/extension blocks the popup, fall back immediately to redirect
    if (err.code === 'auth/popup-blocked' || err.code === 'auth/cancelled-popup-request') {
      try {
        await executeGoogleRedirect(provider);
        return;
      } catch (fallbackErr) {
        console.error("Silent redirect fallback error:", fallbackErr);
        if (fallbackErr.code === 'auth/unauthorized-domain') {
          const domain = window.location.hostname || 'your domain';
          showToast(`Domain unauthorized: Add ${domain} to Firebase Authorized Domains`);
          if (el.rulesHelperModal) el.rulesHelperModal.classList.remove('hidden');
          return;
        }
      }
    }

    updateCloudBadge(state.user ? 'online' : 'offline', state.user ? 'Synced' : 'This device only');

    if (err.code === 'auth/unauthorized-domain') {
      const domain = window.location.hostname || 'your domain';
      showToast(`Domain unauthorized: Add ${domain} to Firebase Console > Auth > Settings > Authorized Domains`);
      if (el.rulesHelperModal) el.rulesHelperModal.classList.remove('hidden');
      return;
    }

    if (err.code !== 'auth/popup-closed-by-user') {
      showToast(`Google Sign-In: ${err.message || 'Cancelled'}`);
    }
  }
}

async function handleGoogleSignOut() {
  if (!auth) return;
  try {
    updateCloudBadge('syncing', 'Signing out...');
    if (typeof unsubscribeTimer === 'function') {
      unsubscribeTimer();
      unsubscribeTimer = null;
    }
    if (typeof unsubscribeLaps === 'function') {
      unsubscribeLaps();
      unsubscribeLaps = null;
    }
    await signOut(auth);
    resetLocalSessionData();
    applyLocalAuthState();
    renderAll();
    showToast("Signed out of Google account.");
  } catch (err) {
    console.error("Sign-out error:", err);
  }
}

async function initCloudSync() {
  try {
    await loadFirebase();
    const app = initializeApp(window.DetoxConstants.USER_FIREBASE_CONFIG);
    auth = getAuth(app);
    db = getFirestore(app);

    // Set local persistence so user remains signed in across sessions
    try {
      if (typeof setPersistence === 'function' && browserLocalPersistence) {
        await setPersistence(auth, browserLocalPersistence);
      }
    } catch (persistErr) {
      console.warn("Persistence setup note:", persistErr);
    }

    updateCloudBadge('syncing', 'Connecting');

    // Wait for existing auth session to be restored from IndexedDB / persistence
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }

    // Clean up any lingering anonymous sessions from earlier versions so they never pollute Google auth
    if (auth.currentUser && auth.currentUser.isAnonymous) {
      try {
        await signOut(auth);
      } catch (cleanErr) {
        console.warn("Sign out anonymous session note:", cleanErr);
      }
    }

    // Process redirect sign-in completion (when returning from Google redirect)
    try {
      const redirectResult = await getRedirectResult(auth);
      if (redirectResult && redirectResult.user && !redirectResult.user.isAnonymous) {
        applySignedInUser(redirectResult.user, true);
      }
    } catch (redirectErr) {
      console.warn("Redirect check note:", redirectErr);
      if (redirectErr.code === 'auth/credential-already-in-use') {
        const credential = GoogleAuthProvider.credentialFromError(redirectErr);
        if (credential) {
          try {
            const credRes = await signInWithCredential(auth, credential);
            applySignedInUser(credRes.user, true);
          } catch (credErr) {
            console.error("Sign-in with credential error:", credErr);
          }
        }
      } else if (redirectErr.code === 'auth/unauthorized-domain') {
        const domain = window.location.hostname || 'your domain';
        showToast(`Domain unauthorized: Add ${domain} to Firebase Authorized Domains`);
        if (el.rulesHelperModal) el.rulesHelperModal.classList.remove('hidden');
      } else if (redirectErr.code !== 'auth/popup-closed-by-user') {
        showToast(`Google Sign-In: ${redirectErr.message || 'Redirect error'}`);
      }
    }

    onAuthStateChanged(auth, (user) => {
      if (user && !user.isAnonymous) {
        applySignedInUser(user);
      } else {
        applyLocalAuthState();
      }
    });

    if (auth.currentUser && !auth.currentUser.isAnonymous) {
      applySignedInUser(auth.currentUser);
    } else {
      applyLocalAuthState();
    }
  } catch (err) {
    console.warn("Firebase init note:", err);
    cloudInitError = [err && err.code, err && err.message].filter(Boolean).join(' - ') || String(err);
    if (el.cloudDiagnosticBanner) {
      if (el.cloudDiagnosticTitle) el.cloudDiagnosticTitle.textContent = 'Cloud sync could not start';
      if (el.cloudDiagnosticMessage) {
        el.cloudDiagnosticMessage.textContent = `Your data is safe in local storage. Reason: ${cloudInitError.slice(0, 200)}`;
      }
      el.cloudDiagnosticBanner.classList.remove('hidden');
    }
    applyLocalAuthState();
    renderAll();
  }
}

// -------------------------------------------------------------------------
// Backup & JSON File Import
// -------------------------------------------------------------------------
// Imported files are untrusted: coerce every field to a safe type and length.
function sanitizeImportedLap(lap) {
  const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);
  const validBuckets = ["Morning", "Afternoon", "Evening", "Late Night"];

  const now = Date.now();
  const durationMs = num(lap.durationMs, 0);
  const relapsedAtMs = num(lap.relapsedAtMs, now);

  return {
    durationMs,
    hoursAvoided: Number((durationMs / 3600000).toFixed(2)),
    startedAtMs: num(lap.startedAtMs, relapsedAtMs - durationMs),
    relapsedAtMs,
    timeOfDayBucket: validBuckets.includes(lap.timeOfDayBucket)
      ? lap.timeOfDayBucket
      : window.DetoxConstants.getTimeOfDayBucket(new Date(relapsedAtMs)),
    platform: str(lap.platform, 60) || "Other",
    triggers: Array.isArray(lap.triggers)
      ? lap.triggers.map(t => str(t, 60)).filter(Boolean).slice(0, 12)
      : ["Unspecified"],
    whatHappenedBefore: str(lap.whatHappenedBefore),
    feelingBefore: str(lap.feelingBefore, 40) || "Unspecified",
    feelingBeforeNote: str(lap.feelingBeforeNote),
    feelingAfter: str(lap.feelingAfter, 40) || "Unspecified",
    feelingAfterNote: str(lap.feelingAfterNote),
    relapseDuration: str(lap.relapseDuration, 20),
    nextTimePlan: str(lap.nextTimePlan)
  };
}

function handleJsonFileImport(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      const rawLaps = Array.isArray(data) ? data : (Array.isArray(data.laps) ? data.laps : null);
      if (!rawLaps) {
        showToast("Invalid JSON backup: missing laps array.");
        return;
      }

      let newCount = 0;
      for (const lap of rawLaps) {
        const exists = state.laps.some(existing =>
          (lap.id && existing.id === lap.id) ||
          (lap.relapsedAtMs && existing.relapsedAtMs === lap.relapsedAtMs)
        );
        if (!exists) {
          const importedRecord = sanitizeImportedLap(lap);
          await addLapRecordToCloud(importedRecord);
          newCount++;
        }
      }

      if (data.currentStreakTimer && (!state.timer.isRunning && state.timer.accumulatedMs === 0)) {
        state.timer = {
          isRunning: Boolean(data.currentStreakTimer.isRunning),
          currentLapStartTime: data.currentStreakTimer.currentLapStartTime || null,
          accumulatedMs: Number(data.currentStreakTimer.accumulatedMs || 0),
          streakInitialStartTime: data.currentStreakTimer.streakInitialStartTime || null
        };
        saveTimerStateToCloud();
      }

      window.DetoxStorage.saveLaps(state.laps);
      renderAll();
      if (el.backupModal) el.backupModal.classList.add('hidden');
      showToast(`Imported ${newCount} new lap(s)`);
    } catch (err) {
      console.error("JSON restore error:", err);
      showToast("Failed to parse JSON backup file.");
    } finally {
      if (el.importJsonFileInput) el.importJsonFileInput.value = "";
    }
  };
  reader.readAsText(file);
}

// -------------------------------------------------------------------------
// Event Listeners Binding
// -------------------------------------------------------------------------
function bindEvents() {
  // Navigation Tabs (Stopwatch / Patterns / Journal)
  if (el.navTabs) {
    el.navTabs.forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.getAttribute('data-tab-target');
        switchTab(target);
      });
    });
  }

  // Google Sign-In & Out
  // Arrow wrapper: passing the handler directly would hand it the click event as
  // `forceRedirect` (always truthy) and permanently skip the popup flow.
  if (el.googleSignInBtn) el.googleSignInBtn.addEventListener('click', () => handleGoogleSignIn());
  if (el.googleSignOutBtn) el.googleSignOutBtn.addEventListener('click', handleGoogleSignOut);

  // Stopwatch Controls
  if (el.toggleTimerBtn) el.toggleTimerBtn.addEventListener('click', toggleStopwatch);
  if (el.relapseBtn) el.relapseBtn.addEventListener('click', openRelapseModal);
  if (el.resetTimerBtn) el.resetTimerBtn.addEventListener('click', handleResetClick);

  // Urge Surfer Lifeline
  if (el.openUrgeSurferBtn) el.openUrgeSurferBtn.addEventListener('click', openUrgeSurfer);
  if (el.closeUrgeSurferBtn) el.closeUrgeSurferBtn.addEventListener('click', closeUrgeSurfer);
  if (el.urgeDefeatedBtn) el.urgeDefeatedBtn.addEventListener('click', handleUrgeDefeated);
  if (el.urgeRelapsedBtn) el.urgeRelapsedBtn.addEventListener('click', handleUrgeRelapsed);

  // Backdate Start Time
  const toLocalInputVal = (ms) => {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  if (el.openBackdateBtn && el.backdateDrawer) {
    el.openBackdateBtn.addEventListener('click', () => {
      const isOpening = el.backdateDrawer.classList.contains('hidden');
      el.backdateDrawer.classList.toggle('hidden');
      if (isOpening && el.customStartTimeInput) {
        el.customStartTimeInput.max = toLocalInputVal(Date.now());
        el.customStartTimeInput.value = toLocalInputVal(state.timer.streakInitialStartTime || Date.now());
      }
    });
  }
  if (el.closeBackdateBtn) el.closeBackdateBtn.addEventListener('click', () => el.backdateDrawer.classList.add('hidden'));
  if (el.applyBackdateBtn) {
    el.applyBackdateBtn.addEventListener('click', () => {
      const val = el.customStartTimeInput.value;
      if (!val) {
        showToast("Please pick a valid start date and time");
        return;
      }
      const chosenMs = new Date(val).getTime();
      if (isNaN(chosenMs) || chosenMs > Date.now()) {
        showToast("Start time must be in the past");
        return;
      }
      state.timer = {
        isRunning: true,
        currentLapStartTime: chosenMs,
        accumulatedMs: 0,
        streakInitialStartTime: chosenMs
      };
      if (!state.user) window.DetoxStorage.setOwnerUid('local-started');
      el.backdateDrawer.classList.add('hidden');
      saveTimerStateToCloud();
      showToast("Start time updated");
    });
  }

  // Relapse Modal
  if (el.closeRelapseModalBtn) el.closeRelapseModalBtn.addEventListener('click', closeRelapseModal);
  if (el.cancelRelapseModalBtn) el.cancelRelapseModalBtn.addEventListener('click', closeRelapseModal);
  if (el.relapseForm) el.relapseForm.addEventListener('submit', handleRelapseFormSubmit);

  if (el.platformPillsContainer) {
    el.platformPillsContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-platform]');
      if (!btn) return;
      state.pendingRelapse.selectedPlatform = btn.getAttribute('data-platform');
      renderModalPills();
    });
  }

  if (el.triggerPillsContainer) {
    el.triggerPillsContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-trigger]');
      if (!btn) return;
      const trig = btn.getAttribute('data-trigger');
      const list = state.pendingRelapse.selectedTriggers;
      if (list.includes(trig)) {
        state.pendingRelapse.selectedTriggers = list.filter(item => item !== trig);
      } else {
        state.pendingRelapse.selectedTriggers.push(trig);
      }
      renderModalPills();
    });
  }

  if (el.feelingBeforePillsContainer) {
    el.feelingBeforePillsContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-before]');
      if (!btn) return;
      state.pendingRelapse.selectedFeelingBefore = btn.getAttribute('data-before');
      renderModalPills();
    });
  }

  if (el.feelingAfterPillsContainer) {
    el.feelingAfterPillsContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-after]');
      if (!btn) return;
      state.pendingRelapse.selectedFeelingAfter = btn.getAttribute('data-after');
      renderModalPills();
    });
  }

  if (el.relapseDurationPillsContainer) {
    el.relapseDurationPillsContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-relapse-duration]');
      if (!btn) return;
      state.pendingRelapse.selectedRelapseDuration = btn.getAttribute('data-relapse-duration');
      renderModalPills();
    });
  }

  // Cloud Diagnostics Modal (opened only via diagnostic banner / unauthorized-domain errors)
  const openRulesModal = () => el.rulesHelperModal && el.rulesHelperModal.classList.remove('hidden');
  const closeRulesModal = () => el.rulesHelperModal && el.rulesHelperModal.classList.add('hidden');
  if (el.diagnosticOpenRulesBtn) el.diagnosticOpenRulesBtn.addEventListener('click', openRulesModal);
  if (el.closeRulesHelperModalBtn) el.closeRulesHelperModalBtn.addEventListener('click', closeRulesModal);
  if (el.copyFirestoreRulesBtn && el.firestoreRulesCode) {
    el.copyFirestoreRulesBtn.addEventListener('click', () => {
      const ta = document.createElement('textarea');
      ta.value = el.firestoreRulesCode.textContent;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast("Rules copied");
    });
  }

  // Search & Filter in Journal Tab
  if (el.searchLapsInput) {
    el.searchLapsInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderLapHistory();
    });
  }
  if (el.filterTimeBucketSelect) {
    el.filterTimeBucketSelect.addEventListener('change', (e) => {
      state.filterBucket = e.target.value;
      renderLapHistory();
    });
  }

  // Delete Lap Action
  if (el.lapHistoryList) {
    el.lapHistoryList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-delete-lap]');
      if (!btn) return;
      const lapId = btn.getAttribute('data-delete-lap');
      if (state.deleteConfirmLapId === lapId) {
        state.deleteConfirmLapId = null;
        deleteLapFromCloud(lapId);
      } else {
        state.deleteConfirmLapId = lapId;
        renderLapHistory();
        clearTimeout(window.__deleteLapTimeout);
        window.__deleteLapTimeout = setTimeout(() => {
          state.deleteConfirmLapId = null;
          renderLapHistory();
        }, 3500);
      }
    });
  }

  // Demo Data Loader
  if (el.loadDemoDataBtn) {
    el.loadDemoDataBtn.addEventListener('click', async () => {
      const sample = window.DetoxStorage.getSampleLogs();
      for (const item of sample) {
        await addLapRecordToCloud(item);
      }
      showToast("Added 3 sample laps");
    });
  }

  // Backup Modal & Exports
  if (el.openBackupModalBtn) el.openBackupModalBtn.addEventListener('click', () => el.backupModal.classList.remove('hidden'));
  if (el.closeBackupModalBtn) el.closeBackupModalBtn.addEventListener('click', () => el.backupModal.classList.add('hidden'));
  if (el.exportCsvBtn) {
    el.exportCsvBtn.addEventListener('click', () => {
      const ok = window.DetoxStorage.exportCSV(state.laps);
      if (ok) showToast("CSV downloaded");
      else showToast("No laps to export yet.");
    });
  }
  if (el.exportJsonBtn) {
    el.exportJsonBtn.addEventListener('click', () => {
      window.DetoxStorage.exportJSON(state.timer, state.laps, state.urgesDefeated);
      showToast("Backup downloaded");
    });
  }
  if (el.copyMarkdownReportBtn) {
    el.copyMarkdownReportBtn.addEventListener('click', () => {
      window.DetoxStorage.copySummaryReport(getElapsedMs(), state.laps, state.urgesDefeated);
      showToast("Report copied");
    });
  }

  if (el.triggerImportJsonBtn && el.importJsonFileInput) {
    el.triggerImportJsonBtn.addEventListener('click', () => el.importJsonFileInput.click());
    el.importJsonFileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleJsonFileImport(e.target.files[0]);
      }
    });
  }

  if (el.resetAllDataBtn) {
    let resetAllConfirmPending = false;
    const clearConfirm = () => {
      resetAllConfirmPending = false;
      el.resetAllDataBtn.textContent = "Reset all data";
      clearTimeout(window.__resetAllConfirmTimeout);
    };
    el.resetAllDataBtn.addEventListener('click', async () => {
      if (!resetAllConfirmPending) {
        resetAllConfirmPending = true;
        triggerHaptic('tap');
        el.resetAllDataBtn.textContent = "Tap again to erase everything";
        clearTimeout(window.__resetAllConfirmTimeout);
        window.__resetAllConfirmTimeout = setTimeout(clearConfirm, 4000);
        return;
      }
      clearConfirm();
      triggerHaptic('relapse');
      await resetAllAccountData();
    });
  }

  // PWA Install Prompt Handler
  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (el.installAppBtn) {
      el.installAppBtn.classList.remove('hidden');
      el.installAppBtn.classList.add('inline-flex');
    }
    if (el.mobileInstallItem) {
      el.mobileInstallItem.classList.remove('hidden');
    }
  });

  if (el.installAppBtn) {
    el.installAppBtn.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') {
          showToast("LifeBack added to your home screen");
          el.installAppBtn.classList.add('hidden');
          if (el.mobileInstallItem) el.mobileInstallItem.classList.add('hidden');
        }
        deferredInstallPrompt = null;
      } else {
        showToast("To install on iOS: tap Share, then Add to Home Screen.");
      }
    });
  }

  // Mobile Header Overflow Menu Actions
  if (el.mobileMenuBtn && el.mobileMenuDropdown) {
    el.mobileMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.mobileMenuDropdown.classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
      if (!el.mobileMenuDropdown.classList.contains('hidden') && !el.mobileMenuDropdown.contains(e.target) && e.target !== el.mobileMenuBtn) {
        el.mobileMenuDropdown.classList.add('hidden');
      }
    });
  }
  if (el.mobileSignInBtn) {
    el.mobileSignInBtn.addEventListener('click', () => {
      if (el.mobileMenuDropdown) el.mobileMenuDropdown.classList.add('hidden');
      handleGoogleSignIn();
    });
  }
  if (el.mobileSignOutBtn) {
    el.mobileSignOutBtn.addEventListener('click', () => {
      if (el.mobileMenuDropdown) el.mobileMenuDropdown.classList.add('hidden');
      handleGoogleSignOut();
    });
  }
  if (el.mobileBackupBtn) {
    el.mobileBackupBtn.addEventListener('click', () => {
      if (el.mobileMenuDropdown) el.mobileMenuDropdown.classList.add('hidden');
      if (el.backupModal) el.backupModal.classList.remove('hidden');
    });
  }
  if (el.mobileInstallBtn) {
    el.mobileInstallBtn.addEventListener('click', () => {
      if (el.mobileMenuDropdown) el.mobileMenuDropdown.classList.add('hidden');
      if (el.installAppBtn) el.installAppBtn.click();
    });
  }

  // Backdrop click and Escape key dismiss for modals and menu
  [el.relapseModal, el.backupModal, el.rulesHelperModal, el.urgeSurferModal].forEach(modal => {
    if (!modal) return;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        if (modal === el.urgeSurferModal) {
          closeUrgeSurfer();
        } else {
          modal.classList.add('hidden');
        }
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (el.mobileMenuDropdown) el.mobileMenuDropdown.classList.add('hidden');
    if (el.urgeSurferModal && !el.urgeSurferModal.classList.contains('hidden')) closeUrgeSurfer();
    [el.relapseModal, el.backupModal, el.rulesHelperModal].forEach(modal => {
      if (modal && !modal.classList.contains('hidden')) modal.classList.add('hidden');
    });
  });

  // Swipe gesture navigation between tabs
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;

  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    // Don't intercept when touching inputs, sliders, scrollable pre, or open modals
    if (e.target.closest('input, textarea, select, pre, button, .overflow-y-auto, .overflow-x-auto, #backdateDrawer, #relapseModal, #backupModal, #rulesHelperModal, #urgeSurferModal')) return;
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchStartTime = Date.now();
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    if (e.changedTouches.length !== 1) return;
    if (e.target.closest('input, textarea, select, pre, button, .overflow-y-auto, .overflow-x-auto, #backdateDrawer, #relapseModal, #backupModal, #rulesHelperModal, #urgeSurferModal')) return;
    const t = e.changedTouches[0];
    const deltaX = t.clientX - touchStartX;
    const deltaY = t.clientY - touchStartY;
    const deltaTime = Date.now() - touchStartTime;

    if (deltaTime < 500 && Math.abs(deltaX) > 55 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      const tabs = ['stopwatch', 'analytics', 'journal'];
      const currentIndex = tabs.indexOf(state.activeTab);
      if (deltaX < 0 && currentIndex < tabs.length - 1) {
        triggerHaptic('tap');
        switchTab(tabs[currentIndex + 1]);
      } else if (deltaX > 0 && currentIndex > 0) {
        triggerHaptic('tap');
        switchTab(tabs[currentIndex - 1]);
      }
    }
  }, { passive: true });
}

// -------------------------------------------------------------------------
// PWA Service Worker & Initial Boot
// -------------------------------------------------------------------------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.log('SW registration note:', err);
    });
  });
}

window.addEventListener('DOMContentLoaded', () => {
  queryElements();
  bindEvents();

  // Load from local storage immediately (Zero delay)
  const cached = window.DetoxStorage.loadLocalState();
  if (cached.timer) {
    state.timer = {
      isRunning: Boolean(cached.timer.isRunning),
      currentLapStartTime: cached.timer.currentLapStartTime || null,
      accumulatedMs: Number(cached.timer.accumulatedMs || 0),
      streakInitialStartTime: cached.timer.streakInitialStartTime || null
    };
  } else {
    state.timer = createIdleTimer();
  }
  if (cached.laps && cached.laps.length > 0) state.laps = cached.laps;
  state.urgesDefeated = cached.urgesDefeated || 0;

  // Restore active tab or default to stopwatch
  switchTab(cached.activeTab || 'stopwatch');

  // Connect Firebase in background
  cloudInitPromise = initCloudSync();

  // Start real-time 1-second ticker
  setInterval(() => {
    renderStopwatchTick();
  }, 1000);
});
