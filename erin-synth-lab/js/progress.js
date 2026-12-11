/* =====================================================================
 * progress.js — everything saved on the tablet (localStorage)
 * ---------------------------------------------------------------------
 * One JSON object under KEY. Export/import uses the very same object,
 * so a backup file can be moved to another tablet or kept safe.
 * Bump `version` and add a migration in load() if the shape changes.
 * ===================================================================== */
(function (NS) {
  'use strict';

  const KEY = 'erinSynthLab.v1';
  const P = {};
  NS.Progress = P;

  const blank = () => ({
    version: 1,
    name: 'Erin',
    missions: {},          // id -> { stars, done, plays, firstDone, lastDone }
    minutes: {},           // 'YYYY-MM-DD' -> minutes practised that day
    streak: { count: 0, best: 0, last: null },
    badges: {},            // id -> date earned
    explored: {},          // cheat-sheet layers opened
    midiUsed: false,
    settings: { volume: 0.8, unlockAll: false }
  });

  let data = blank();
  P.get = () => data;

  P.load = function () {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) data = Object.assign(blank(), JSON.parse(raw));
    } catch (e) { console.warn('progress load failed', e); }
    data.settings = Object.assign(blank().settings, data.settings || {});
    return data;
  };
  P.save = function () {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('progress save failed', e); }
  };

  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  P.today = today;

  /** Called by the practice timer. Also keeps the day streak alive. */
  P.addMinutes = function (min) {
    const t = today();
    data.minutes[t] = Math.round(((data.minutes[t] || 0) + min) * 100) / 100;
    touchStreak(t);
    P.save();
  };
  function touchStreak(t) {
    const s = data.streak;
    if (s.last === t) return;
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yest = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
    s.count = s.last === yest ? s.count + 1 : 1;
    s.best = Math.max(s.best || 0, s.count);
    s.last = t;
  }
  P.streak = function () { // a streak that missed yesterday is shown as 0
    const s = data.streak;
    if (!s.last) return 0;
    const diff = Math.round((new Date(today()) - new Date(s.last)) / 864e5);
    return diff <= 1 ? s.count : 0;
  };
  P.totalMinutes = () => Object.values(data.minutes).reduce((a, b) => a + b, 0);
  P.lastDays = function (n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      out.push({ day: k, label: 'SMTWTFS'[d.getDay()], min: data.minutes[k] || 0 });
    }
    return out;
  };

  P.completeMission = function (id, stars) {
    const m = data.missions[id] || { stars: 0, plays: 0 };
    m.done = true; m.plays = (m.plays || 0) + 1;
    m.stars = Math.max(m.stars || 0, stars);
    m.firstDone = m.firstDone || today(); m.lastDone = today();
    data.missions[id] = m;
    touchStreak(today());
    const newBadges = checkBadges();
    P.save();
    return newBadges;
  };
  P.missionDone = (id) => !!(data.missions[id] && data.missions[id].done);
  P.stars = (id) => (data.missions[id] && data.missions[id].stars) || 0;
  P.doneCount = () => Object.values(data.missions).filter((m) => m.done).length;
  P.totalStars = () => Object.values(data.missions).reduce((a, m) => a + (m.stars || 0), 0);

  P.explore = function (layer) { data.explored[layer] = true; const b = checkBadges(); P.save(); return b; };
  P.markMidi = function () { data.midiUsed = true; const b = checkBadges(); P.save(); return b; };

  /* ---------- "Sound Explorer" badges (add more here!) ---------- */
  P.BADGES = [
    { id: 'first-beat', icon: '🥁', name: 'First Beat', how: 'Finish Level 1', test: () => levelDone('L1') },
    { id: 'bass-boss', icon: '🎸', name: 'Bass Boss', how: 'Finish Level 2', test: () => levelDone('L2') },
    { id: 'chord-wizard', icon: '🪄', name: 'Chord Wizard', how: 'Finish Level 3', test: () => levelDone('L3') },
    { id: 'dj-hands', icon: '🎧', name: 'DJ Hands', how: 'Finish Level 4', test: () => levelDone('L4') },
    { id: 'glue-master', icon: '🏆', name: 'Glue Master', how: 'Finish Level 5', test: () => levelDone('L5') },
    { id: 'explorer', icon: '🧭', name: 'Sound Explorer', how: 'Open every button in the Cheat Sheet', test: () => ['FX', 'SEL', 'EDIT', 'ARP', 'SEQ', 'GLO', 'SAVE'].every((k) => data.explored[k]) },
    { id: 'star-5', icon: '🌟', name: 'Superstar', how: 'Get 3 stars on 5 missions', test: () => Object.values(data.missions).filter((m) => m.stars >= 3).length >= 5 },
    { id: 'streak-3', icon: '🔥', name: 'On Fire', how: 'Practise 3 days in a row', test: () => (data.streak.best || 0) >= 3 },
    { id: 'streak-7', icon: '🌋', name: 'Volcano', how: 'Practise 7 days in a row', test: () => (data.streak.best || 0) >= 7 },
    { id: 'time-30', icon: '⏰', name: 'Half Hour Hero', how: 'Practise 30 minutes in total', test: () => P.totalMinutes() >= 30 },
    { id: 'time-120', icon: '🕹️', name: 'Studio Rat', how: 'Practise 2 hours in total', test: () => P.totalMinutes() >= 120 },
    { id: 'midi-pilot', icon: '🔌', name: 'Cable Pilot', how: 'Play with the FM-1 plugged in (USB)', test: () => data.midiUsed }
  ];
  function levelDone(lid) {
    const L = NS.LEVELS.find((l) => l.id === lid);
    return L && L.missions.every((m) => P.missionDone(m.id));
  }
  function checkBadges() {
    const earned = [];
    P.BADGES.forEach((b) => {
      if (!data.badges[b.id] && b.test()) { data.badges[b.id] = today(); earned.push(b); }
    });
    return earned;
  }
  P.checkBadges = () => { const b = checkBadges(); if (b.length) P.save(); return b; };

  /* ---------- parent tools ---------- */
  P.exportJSON = () => JSON.stringify(Object.assign({ exportedAt: new Date().toISOString(), app: 'erin-synth-lab' }, data), null, 2);
  P.importJSON = function (text) {
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || !obj.missions) throw new Error('This file does not look like a Synth Lab backup.');
    delete obj.exportedAt; delete obj.app;
    data = Object.assign(blank(), obj);
    data.settings = Object.assign(blank().settings, obj.settings || {});
    P.save();
  };
  P.reset = function () { const s = data.settings; data = blank(); data.settings = s; P.save(); };
})(window.SynthLab = window.SynthLab || {});
