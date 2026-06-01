import React, { useState, useEffect, useRef } from 'react';

const getLocalString = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTodayString = () => getLocalString(new Date());

const DEFAULT_SETTINGS = {
  title: "CAT 2026 Focus Dashboard",
  subtitle: "Endurance mode. Front-load your work. 15-day rolling debt.",
  sections: ["VARC", "DILR", "QA"],
  sectionTargets: { "VARC": 6, "DILR": 6, "QA": 6 }, // Individual targets
  baseBlockMinutes: 15,
  breakMinutes: 5,
  startDate: getTodayString()
};

export default function App() {
  const todayStr = getTodayString();
  const currentMonth = new Date().getMonth();
  const currentYear = new Date().getFullYear();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const currentDayNum = new Date().getDate();

  // --- STATE: SETTINGS ---
  const [settings, setSettings] = useState(() => {
    const saved = localStorage.getItem('cat_custom_settings');
    const parsed = saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    // Ensure all current sections have a target
    parsed.sections.forEach(sec => {
      if (!parsed.sectionTargets[sec]) parsed.sectionTargets[sec] = 6; // Default fallback
    });
    return parsed;
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // --- STATE: HISTORY & DATE ---
  const [history, setHistory] = useState(() => {
    const saved = localStorage.getItem('cat_calendar_history');
    return saved ? JSON.parse(saved) : {};
  });

  const [activeDateStr, setActiveDateStr] = useState(todayStr);

  useEffect(() => {
    if (!history[todayStr]) {
      setHistory(prev => ({ ...prev, [todayStr]: {} }));
    }
  }, [todayStr]);

  const BASE_BLOCK_MINUTES = settings.baseBlockMinutes;

  // --- STATE: TIME DEBT ENGINE (15-Day Rolling Per Section) ---
  const [sectionBlockSeconds, setSectionBlockSeconds] = useState({});

  useEffect(() => {
    const newBlockSeconds = {};

    settings.sections.forEach(sec => {
      let extraMinutesForToday = 0;
      const targetForSection = settings.sectionTargets[sec] || 6;

      // Look back EXACTLY 15 days across month boundaries
      for (let i = 1; i <= 15; i++) {
        const pastDateObj = new Date();
        pastDateObj.setDate(pastDateObj.getDate() - i);
        const pastDateStr = getLocalString(pastDateObj);
        
        // Ignore days before the user's Start Date
        if (settings.startDate && pastDateStr < settings.startDate) continue;

        const pastDayData = history[pastDateStr] || {};
        
        // Count how many of THIS specific section were completed that day
        let completedOnPastDay = 0;
        Object.keys(pastDayData).forEach(key => {
          if (key.startsWith(`${sec}-`)) completedOnPastDay++;
        });

        const missedBlocks = targetForSection - completedOnPastDay;

        if (missedBlocks > 0) {
          const missedMinutes = missedBlocks * BASE_BLOCK_MINUTES;
          // Distribute the missed time over the 15-day rolling window
          extraMinutesForToday += (missedMinutes / 15);
        }
      }

      // Add the debt to the base block time for this section
      const extraMinutesPerBlock = targetForSection > 0 ? (extraMinutesForToday / targetForSection) : 0;
      newBlockSeconds[sec] = Math.round((BASE_BLOCK_MINUTES + extraMinutesPerBlock) * 60);
    });

    setSectionBlockSeconds(newBlockSeconds);
    
    if (!isTimerRunning && !selectedBlock && activeSection) {
       setTimeLeft(newBlockSeconds[activeSection] || BASE_BLOCK_MINUTES * 60);
    }
  }, [history, settings, todayStr]);

  useEffect(() => {
    localStorage.setItem('cat_calendar_history', JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    localStorage.setItem('cat_custom_settings', JSON.stringify(settings));
    if (!settings.sections.includes(activeSection) && settings.sections.length > 0) {
      setActiveSection(settings.sections[0]);
    }
  }, [settings]);

  // --- STATE: AUDIO ---
  const audioRef = useRef(null);
  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio('/alarm.mp3');
      audioRef.current.loop = true;
    }
  }, []);

  const playAlarm = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(e => console.log("Audio play prevented:", e));
    }
  };

  const stopAlarm = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  // --- STATE: TIMERS & UI ---
  const [activeSection, setActiveSection] = useState(settings.sections[0] || 'Task 1');
  const [selectedBlock, setSelectedBlock] = useState(null); 
  
  const [timeLeft, setTimeLeft] = useState(sectionBlockSeconds[activeSection] || BASE_BLOCK_MINUTES * 60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const timerRef = useRef(null);

  const [isBreakRunning, setIsBreakRunning] = useState(false);
  const [breakTimeLeft, setBreakTimeLeft] = useState(0);
  const breakTimerRef = useRef(null);

  const [completionModal, setCompletionModal] = useState(null);

  useEffect(() => {
    if (!isTimerRunning && !selectedBlock) {
       setTimeLeft(sectionBlockSeconds[activeSection] || BASE_BLOCK_MINUTES * 60);
    }
  }, [activeSection, sectionBlockSeconds, isTimerRunning, selectedBlock]);

  useEffect(() => {
    if (isTimerRunning && timeLeft > 0) {
      timerRef.current = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
    } else if (timeLeft === 0 && isTimerRunning) {
      handleBlockComplete();
    }
    return () => clearInterval(timerRef.current);
  }, [isTimerRunning, timeLeft]);

  useEffect(() => {
    if (isBreakRunning && breakTimeLeft > 0) {
      breakTimerRef.current = setInterval(() => setBreakTimeLeft(prev => prev - 1), 1000);
    } else if (breakTimeLeft === 0 && isBreakRunning) {
      handleBreakComplete();
    }
    return () => clearInterval(breakTimerRef.current);
  }, [isBreakRunning, breakTimeLeft]);

  const startTimer = (section, index) => {
    const activeData = history[activeDateStr] || {};
    if (activeData[`${section}-${index}`]) return;
    
    clearInterval(timerRef.current);
    clearInterval(breakTimerRef.current);
    setIsBreakRunning(false);
    
    setSelectedBlock({ section, index });
    setTimeLeft(sectionBlockSeconds[section]);
    setIsTimerRunning(true);
  };

  const togglePause = () => setIsTimerRunning(!isTimerRunning);

  const handleBlockComplete = () => {
    setIsTimerRunning(false);
    clearInterval(timerRef.current);
    playAlarm();

    if (selectedBlock) {
      const key = `${selectedBlock.section}-${selectedBlock.index}`;
      setHistory(prev => ({
        ...prev,
        [activeDateStr]: { ...(prev[activeDateStr] || {}), [key]: true }
      }));
      setSelectedBlock(null);
      setTimeLeft(sectionBlockSeconds[activeSection]);
    }
    
    setCompletionModal('block_complete');
  };

  const handleBreakComplete = () => {
    setIsBreakRunning(false);
    clearInterval(breakTimerRef.current);
    playAlarm();
    setCompletionModal('break_complete');
  };

  const formatTime = (seconds) => {
    if (!seconds) return "00:00";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getNextAvailableBlock = () => {
    const activeData = history[activeDateStr] || {};
    const target = settings.sectionTargets[activeSection];
    for (let i = 1; i <= target; i++) {
      if (!activeData[`${activeSection}-${i}`]) return { section: activeSection, index: i };
    }
    for (let sec of settings.sections) {
      if (sec === activeSection) continue;
      const secTarget = settings.sectionTargets[sec];
      for (let i = 1; i <= secTarget; i++) {
        if (!activeData[`${sec}-${i}`]) return { section: sec, index: i };
      }
    }
    return null; 
  };

  const actionStopAlarm = () => {
    stopAlarm();
    setCompletionModal(null);
  };

  const actionStartNext = () => {
    stopAlarm();
    setCompletionModal(null);
    const next = getNextAvailableBlock();
    if (next) {
      setActiveSection(next.section);
      startTimer(next.section, next.index);
    } else {
      alert(`All blocks completed for ${activeDateStr}!`);
    }
  };

  const actionStartBreak = () => {
    stopAlarm();
    setCompletionModal(null);
    setBreakTimeLeft(settings.breakMinutes * 60);
    setIsBreakRunning(true);
  };

  const handleResetToday = () => {
    if (window.confirm(`Are you sure you want to delete progress for ${activeDateStr}?`)) {
      setHistory(prev => {
        const newHistory = { ...prev };
        delete newHistory[activeDateStr];
        return newHistory;
      });
      stopAlarm();
      setIsTimerRunning(false);
      setIsBreakRunning(false);
      setSelectedBlock(null);
      setTimeLeft(sectionBlockSeconds[activeSection]);
    }
  };

  const handleResetAll = () => {
    if (window.confirm("WARNING: This will permanently delete your entire calendar history. Are you absolutely sure?")) {
      setHistory({ [todayStr]: {} });
      setSettings(prev => ({ ...prev, startDate: todayStr }));
      stopAlarm();
      setIsTimerRunning(false);
      setIsBreakRunning(false);
      setSelectedBlock(null);
    }
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const rawSections = formData.get('sections').toString();
    const newSections = rawSections.split(',').map(s => s.trim()).filter(s => s !== '');
    
    // Ensure new sections have a target
    const newTargets = { ...settings.sectionTargets };
    newSections.forEach(sec => {
      if (!newTargets[sec]) newTargets[sec] = 6;
    });

    setSettings(prev => ({
      ...prev,
      title: formData.get('title').toString(),
      subtitle: formData.get('subtitle').toString(),
      sections: newSections,
      sectionTargets: newTargets,
      baseBlockMinutes: parseInt(formData.get('baseBlockMinutes')),
      breakMinutes: parseInt(formData.get('breakMinutes')) || 5
    }));
    
    setIsSettingsOpen(false);
    setIsTimerRunning(false);
    setIsBreakRunning(false);
    setSelectedBlock(null);
    stopAlarm();
  };

  // Dynamically add a block to the active section
  const addBlockToSection = () => {
    setSettings(prev => ({
      ...prev,
      sectionTargets: {
        ...prev.sectionTargets,
        [activeSection]: (prev.sectionTargets[activeSection] || 6) + 1
      }
    }));
  };

  // Progress Calculations for Active Date
  const activeData = history[activeDateStr] || {};
  const getSectionProgress = (section) => {
    let done = 0;
    const target = settings.sectionTargets[section] || 6;
    for (let i = 1; i <= target; i++) {
      if (activeData[`${section}-${i}`]) done++;
    }
    return done;
  };

  const totalTargetToday = settings.sections.reduce((acc, sec) => acc + (settings.sectionTargets[sec] || 6), 0);
  const totalCompletedToday = Object.keys(activeData).length;
  const totalPercent = totalTargetToday === 0 ? 0 : Math.min(100, Math.round((totalCompletedToday / totalTargetToday) * 100));

  // Determine if any section has debt
  const isDebtActive = Object.values(sectionBlockSeconds).some(time => time > (BASE_BLOCK_MINUTES * 60));

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans p-6 pb-20">
      
      {/* ALARM COMPLETION MODAL */}
      {completionModal && (
        <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[100] flex items-center justify-center p-4">
          <div className="bg-slate-800 p-8 rounded-2xl w-full max-w-md border-2 border-emerald-500 shadow-[0_0_50px_-12px_rgba(16,185,129,0.5)] text-center animate-pulse-slow">
            <h2 className="text-3xl font-extrabold mb-2 text-white">
              {completionModal === 'block_complete' ? 'Block Completed!' : 'Break Over!'}
            </h2>
            <p className="text-slate-400 mb-8">
              {completionModal === 'block_complete' 
                ? `Logged to ${activeDateStr}.` 
                : 'Time to get back to the grind.'}
            </p>
            
            <div className="flex flex-col gap-3">
              <button onClick={actionStartNext} className="w-full py-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-lg transition">
                Start Next Block
              </button>
              {completionModal === 'block_complete' && (
                <button onClick={actionStartBreak} className="w-full py-3 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-bold transition">
                  Take a {settings.breakMinutes}-Min Break
                </button>
              )}
              <button onClick={actionStopAlarm} className="w-full py-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-300 font-medium transition">
                Stop Alarm & View Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS OVERLAY */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-800 p-8 rounded-2xl w-full max-w-lg border border-slate-700 shadow-2xl overflow-y-auto max-h-[90vh]">
            <h2 className="text-2xl font-bold mb-6">Global Settings</h2>
            
            <form onSubmit={handleSaveSettings} className="space-y-4 mb-8">
              <div>
                <label className="block text-sm font-medium text-slate-400 mb-1">Dashboard Title</label>
                <input name="title" defaultValue={settings.title} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-400 mb-1">Subtitle / Motivation</label>
                <input name="subtitle" defaultValue={settings.subtitle} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-400 mb-1">Tasks / Sections (Comma Separated)</label>
                <input name="sections" defaultValue={settings.sections.join(', ')} placeholder="e.g. Math, Reading, Coding" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white" required />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">Base Focus Mins</label>
                  <input name="baseBlockMinutes" type="number" min="1" max="120" defaultValue={settings.baseBlockMinutes} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-400 mb-1">Break Mins</label>
                  <input name="breakMinutes" type="number" min="1" max="60" defaultValue={settings.breakMinutes || 5} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white" required />
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-8 border-b border-slate-700 pb-8">
                <button type="button" onClick={() => setIsSettingsOpen(false)} className="px-5 py-2 rounded-lg text-slate-300 hover:bg-slate-700 transition">Cancel</button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold transition">Save Changes</button>
              </div>
            </form>

            <div>
              <h3 className="text-sm font-bold text-red-400 uppercase tracking-wider mb-4">Danger Zone</h3>
              <div className="flex flex-col sm:flex-row gap-3">
                <button onClick={handleResetToday} className="flex-1 py-2.5 rounded-lg border border-red-900 hover:bg-red-900/30 text-red-400 text-sm font-medium transition">
                  Clear Viewed Day
                </button>
                <button onClick={handleResetAll} className="flex-1 py-2.5 rounded-lg bg-red-950/50 border border-red-800 hover:bg-red-900 text-red-300 text-sm font-bold transition">
                  Wipe All History
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-8 relative">
        <button onClick={() => setIsSettingsOpen(true)} className="absolute -top-2 right-0 p-2 text-slate-500 hover:text-slate-300 transition" title="Customize App">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
        </button>

        <header className="bg-slate-800 p-6 rounded-2xl shadow-xl border border-slate-700 pr-12 relative overflow-hidden">
          {activeDateStr !== todayStr && (
            <div className="absolute top-0 left-0 w-full bg-blue-600/20 border-b border-blue-500/30 text-blue-300 text-xs font-bold text-center py-1 tracking-wider uppercase">
              Time Travel Active: Modifying {activeDateStr}
            </div>
          )}
          <div className={`flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4 ${activeDateStr !== todayStr ? 'mt-4' : ''}`}>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{settings.title}</h1>
              <p className="text-sm text-slate-400">{settings.subtitle}</p>
              {isDebtActive && activeDateStr === todayStr && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 bg-red-950/50 text-red-400 border border-red-900/50 rounded-full text-xs font-semibold">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                  </span>
                  Rolling Debt Active. Sections dynamically adjusted.
                </div>
              )}
            </div>
            <div className="text-left md:text-right">
              <span className="text-3xl font-extrabold text-emerald-400">{totalPercent}%</span>
              <p className="text-xs text-slate-400 font-medium">Target for {activeDateStr === todayStr ? 'Today' : activeDateStr}</p>
            </div>
          </div>
          <div className="w-full bg-slate-700 h-3 rounded-full overflow-hidden">
            <div className="bg-emerald-500 h-full transition-all duration-500 ease-out" style={{ width: `${totalPercent}%` }}></div>
          </div>
        </header>

        {/* Future-Ready Calendar Grid */}
        <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">Consistency Matrix</h2>
            <button onClick={() => setActiveDateStr(todayStr)} className="text-xs px-3 py-1 bg-slate-700 hover:bg-slate-600 rounded-full text-slate-300 transition">Jump to Today</button>
          </div>
          <div className="grid grid-cols-7 sm:grid-cols-10 gap-2">
            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const dayData = history[dateKey] || {};
              const completed = Object.keys(dayData).length;
              
              let statusColor = "bg-slate-700 text-slate-500 border-slate-600 hover:bg-slate-600";
              let isClickable = true;

              if (settings.startDate && dateKey < settings.startDate) {
                statusColor = "bg-slate-800/50 text-slate-600 border-slate-800";
                isClickable = false;
              } else if (completed >= totalTargetToday && totalTargetToday > 0) {
                statusColor = "bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/30";
              } else if (completed > 0) {
                statusColor = "bg-amber-500/20 text-amber-400 border-amber-500/30 hover:bg-amber-500/30";
              } else if (dateKey < todayStr) {
                statusColor = "bg-red-500/20 text-red-400 border-red-500/30 hover:bg-red-500/30";
              }

              if (dateKey === activeDateStr) {
                statusColor += " ring-2 ring-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)]";
              } else if (dateKey === todayStr && dateKey !== activeDateStr) {
                statusColor += " ring-1 ring-slate-400";
              }

              return (
                <button 
                  key={day} 
                  disabled={!isClickable}
                  onClick={() => setActiveDateStr(dateKey)}
                  className={`text-xs font-bold text-center p-2 rounded border transition-all flex flex-col items-center justify-center ${statusColor} ${isClickable ? 'cursor-pointer' : 'cursor-default opacity-50'}`}
                >
                  <span>{day}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Central Timer Unit */}
        <div className="bg-slate-800 p-8 rounded-2xl shadow-xl border border-slate-700 text-center flex flex-col items-center justify-center min-h-[240px]">
          {isBreakRunning ? (
            <div className="animate-fade-in">
              <div className="text-xs font-semibold tracking-wider text-blue-400 uppercase bg-blue-900/30 border border-blue-800/50 px-3 py-1 rounded-full inline-block mb-3">
                Rest Mode Active
              </div>
              <div className="text-7xl font-mono font-bold tracking-tight mb-8 text-blue-100">{formatTime(breakTimeLeft)}</div>
              <div className="flex gap-4 justify-center">
                <button onClick={() => { setIsBreakRunning(false); setBreakTimeLeft(0); }} className="px-6 py-2.5 rounded-xl border border-slate-600 hover:bg-slate-700 text-slate-300 transition">
                  Skip Break
                </button>
              </div>
            </div>
          ) : selectedBlock ? (
            <div>
              <div className="text-xs font-semibold tracking-wider text-slate-400 uppercase bg-slate-700 px-3 py-1 rounded-full inline-block mb-3">
                Current Block: {selectedBlock.section} — Block #{selectedBlock.index}
              </div>
              <div className="text-7xl font-mono font-bold tracking-tight mb-8">{formatTime(timeLeft)}</div>
              <div className="flex gap-4 justify-center">
                <button onClick={togglePause} className={`px-8 py-3 rounded-xl font-bold shadow-lg transition text-lg ${isTimerRunning ? 'bg-amber-500 hover:bg-amber-600 text-slate-950' : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'}`}>
                  {isTimerRunning ? 'Pause Session' : 'Resume Work'}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-slate-400">
              <svg className="w-12 h-12 mx-auto mb-3 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              <p className="text-lg font-medium">Select a pending block below to initiate focus for {activeDateStr}.</p>
            </div>
          )}
        </div>

        {/* Section Navigation Tabs */}
        <div className="flex flex-wrap bg-slate-800 p-1.5 rounded-xl border border-slate-700 gap-1.5">
          {settings.sections.map((sec) => {
            const count = getSectionProgress(sec);
            const target = settings.sectionTargets[sec] || 6;
            const blockTime = sectionBlockSeconds[sec] || BASE_BLOCK_MINUTES * 60;
            const hasDebt = blockTime > BASE_BLOCK_MINUTES * 60;

            return (
              <button
                key={sec}
                onClick={() => setActiveSection(sec)}
                className={`flex-1 py-3 px-4 min-w-[100px] text-center font-bold rounded-lg transition flex items-center justify-center gap-2 ${activeSection === sec ? 'bg-slate-700 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <div className="flex flex-col items-center">
                  <div className="flex items-center gap-2">
                    <span className="truncate">{sec}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-900 text-slate-300 shrink-0">{count}/{target}</span>
                  </div>
                  {hasDebt && activeDateStr === todayStr && (
                    <span className="text-[10px] text-red-400 mt-1 uppercase tracking-wider">{Math.floor(blockTime/60)}m blocks</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Blocks Grid Matrix */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {Array.from({ length: settings.sectionTargets[activeSection] || 6 }, (_, idx) => {
            const blockIndex = idx + 1;
            const isCompleted = activeData[`${activeSection}-${blockIndex}`];
            const isActive = selectedBlock?.section === activeSection && selectedBlock?.index === blockIndex;
            const blockTime = sectionBlockSeconds[activeSection] || BASE_BLOCK_MINUTES * 60;

            return (
              <button
                key={blockIndex}
                onClick={() => startTimer(activeSection, blockIndex)}
                disabled={isCompleted || isBreakRunning}
                className={`p-5 rounded-xl border text-left flex flex-col justify-between transition h-32 relative overflow-hidden group ${
                  isCompleted ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300 cursor-not-allowed'
                    : isActive ? 'bg-slate-800 border-amber-500 text-amber-400 ring-2 ring-amber-500/20'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500 hover:bg-slate-750'
                } ${isBreakRunning && !isCompleted ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <div>
                  <div className="text-xs font-bold tracking-wider uppercase opacity-60">Block {blockIndex}</div>
                  <div className="text-lg font-bold mt-1">
                    {Math.floor(blockTime / 60)}m {blockTime % 60 > 0 ? `${blockTime % 60}s` : ''}
                  </div>
                </div>
                <div className="text-xs font-medium mt-auto flex items-center gap-1.5">
                  {isCompleted ? <><span className="w-2 h-2 rounded-full bg-emerald-400"></span>Done</>
                    : isActive ? <><span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>Active</>
                    : <><span className="w-2 h-2 rounded-full bg-slate-500 group-hover:bg-slate-400"></span>Ready</>}
                </div>
              </button>
            );
          })}
          
          {/* Dynamic Plus Button */}
          <button 
            onClick={addBlockToSection}
            className="p-5 rounded-xl border border-dashed border-slate-600 bg-slate-800/30 text-slate-500 hover:border-slate-400 hover:text-slate-300 hover:bg-slate-800 flex flex-col items-center justify-center transition h-32 group"
          >
            <svg className="w-8 h-8 mb-2 opacity-50 group-hover:opacity-100 group-hover:scale-110 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path></svg>
            <span className="text-xs font-bold uppercase tracking-wider">Add Block</span>
          </button>
        </div>

      </div>
    </div>
  );
}