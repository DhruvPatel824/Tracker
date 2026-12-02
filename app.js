"use strict";

const HABITS = [
  { id: "puja", name: "Puja" },
  { id: "swamini", name: "Read Swamini Vato" },
  { id: "vachanamrut", name: "Read Vachanamrut" },
  { id: "reading", name: "Reading", hint: "15 pages" },
  { id: "deepwork", name: "Deep work", hint: "Homework and other" },
  { id: "workout", name: "Workout", hint: "Jump rope or basketball, and 10 pushups morning and night" },
  { id: "darshan", name: "Watch Guruhari darshan", weekday: 0 },
  { id: "katha", name: "Listen to katha" },
];

const GRACE_HOURS = 2;
const STORAGE_KEY = "daily-habits-v1";
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const STATUS_MARKS = { done: "✓", complete: "✓", partial: "◐", missed: "–", open: "○" };
const STATUS_LABELS = { before: "before tracking started", open: "still open", future: "upcoming" };

const ui = {
  screen: "today",
  viewMonth: null,
};

let db = null;
let shownStamp = null;

function boundaryStamp(now) {
  return `${activeDateKey(now)}|${formatDate(now)}`;
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, amount) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + amount);
  return next;
}

function activeDateKey(now) {
  return formatDate(now.getHours() < GRACE_HOURS ? addDays(now, -1) : now);
}

function habitScheduled(habit, date) {
  return habit.weekday === undefined || parseDate(date).getDay() === habit.weekday;
}

function scheduledHabits(date) {
  return HABITS.filter((habit) => habitScheduled(habit, date));
}

function blankDay() {
  return Object.fromEntries(HABITS.map((habit) => [habit.id, false]));
}

function habitDone(data, date, id) {
  const day = data.days && data.days[date];
  return !!(day && day[id]);
}

function doneCount(data, date) {
  return scheduledHabits(date).filter((habit) => habitDone(data, date, habit.id)).length;
}

function dayComplete(data, date) {
  return doneCount(data, date) === scheduledHabits(date).length;
}

function datesInWindow(active, start, days) {
  const keys = [];
  const end = parseDate(active);
  for (let i = days - 1; i >= 0; i -= 1) {
    const key = formatDate(addDays(end, -i));
    if (key >= start) keys.push(key);
  }
  return keys;
}

function rate(data, active, start, days, predicate, scheduled = () => true) {
  const keys = datesInWindow(active, start, days);
  let done = 0;
  let total = 0;
  keys.forEach((key) => {
    if (!scheduled(key)) return;
    const complete = predicate(key);
    if (key === active && !complete) return;
    total += 1;
    if (complete) done += 1;
  });
  if (total === 0) return null;
  return { done, total, percent: Math.round((done / total) * 100) };
}

function currentStreak(data, active, start, predicate, scheduled = () => true) {
  let count = 0;
  for (let cursor = parseDate(active); formatDate(cursor) >= start; cursor = addDays(cursor, -1)) {
    const key = formatDate(cursor);
    if (!scheduled(key)) continue;
    if (predicate(key)) count += 1;
    else if (key !== active) break;
  }
  return count;
}

function longestStreak(data, active, start, predicate, scheduled = () => true) {
  let best = 0;
  let run = 0;
  const end = parseDate(active);
  for (let cursor = parseDate(start); cursor <= end; cursor = addDays(cursor, 1)) {
    const key = formatDate(cursor);
    if (!scheduled(key)) continue;
    if (predicate(key)) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best;
}

function habitPredicate(data, id) {
  return (date) => habitDone(data, date, id);
}

function dayPredicate(data) {
  return (date) => dayComplete(data, date);
}

function buildStats(data, active) {
  const start = data.startDate;
  const yearStart = active.slice(0, 4) + "-01-01";
  function since(first, predicate, scheduled = () => true) {
    let done = 0;
    let total = 0;
    for (let cursor = parseDate(first); formatDate(cursor) <= active; cursor = addDays(cursor, 1)) {
      const key = formatDate(cursor);
      if (!scheduled(key)) continue;
      const complete = predicate(key);
      if (key === active && !complete) break;
      total += 1;
      if (complete) done += 1;
    }
    return total ? { done, total, percent: Math.round(done / total * 100) } : null;
  }
  const ytdStart = start > yearStart ? start : yearStart;
  const fullDay = dayPredicate(data);
  return {
    overall: {
      d7: rate(data, active, start, 7, dayPredicate(data)),
      d30: rate(data, active, start, 30, dayPredicate(data)),
      d90: rate(data, active, start, 90, fullDay),
      ytd: since(ytdStart, fullDay),
      all: since(start, fullDay),
      streak: currentStreak(data, active, start, dayPredicate(data)),
      best: longestStreak(data, active, start, dayPredicate(data)),
    },
    habits: HABITS.map((habit) => {
      const predicate = habitPredicate(data, habit.id);
      const scheduled = (date) => habitScheduled(habit, date);
      return {
        ...habit,
        percent30: rate(data, active, start, 30, predicate, scheduled),
        d7: rate(data, active, start, 7, predicate, scheduled),
        ytd: since(ytdStart, predicate, scheduled),
        all: since(start, predicate, scheduled),
        streak: currentStreak(data, active, start, predicate, scheduled),
        best: longestStreak(data, active, start, predicate, scheduled),
      };
    }),
  };
}

function dayStatus(data, key, active) {
  const count = doneCount(data, key);
  if (count === scheduledHabits(key).length) return "complete";
  if (count > 0) return "partial";
  if (key === active) return "open";
  if (key < data.startDate) return "before";
  if (key > active) return "future";
  return "missed";
}

function habitCellStatus(data, key, active, id) {
  if (key > active) return "future";
  if (key < data.startDate) return "before";
  if (habitDone(data, key, id)) return "done";
  if (key === active) return "open";
  return "missed";
}

function freshState(now) {
  return { startDate: activeDateKey(now), days: {} };
}

function load(now) {
  if (db) return db;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.startDate === "string" && parsed.days && typeof parsed.days === "object") {
        db = parsed;
        return db;
      }
    }
  } catch (error) {
    db = null;
  }
  db = freshState(now || new Date());
  save();
  return db;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (error) {
    /* Private mode can block storage; the session copy still works. */
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function prettyDate(key) {
  return parseDate(key).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function prettyMonth(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

function shortDate(key) {
  return parseDate(key).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function weekKeys(active) {
  const start = parseDate(active);
  start.setDate(start.getDate() - start.getDay());
  return Array.from({ length: 7 }, (_, index) => formatDate(addDays(start, index)));
}

function shiftMonth(monthKey, delta) {
  const [y, m] = monthKey.split("-").map(Number);
  const next = new Date(y, m - 1 + delta, 1);
  return formatDate(next).slice(0, 7);
}

function renderHabits(data, date) {
  return `<ul class="habits">${scheduledHabits(date).map((habit) => {
    const done = habitDone(data, date, habit.id);
    const hint = habit.hint ? `<span id="hint-${habit.id}" class="habit-hint">${esc(habit.hint)}</span>` : "";
    return `<li><button type="button" class="habit${done ? " done" : ""}" data-action="toggle" data-date="${date}" data-habit="${habit.id}" aria-pressed="${done}" aria-label="${esc(habit.name)}"${hint ? ` aria-describedby="hint-${habit.id}"` : ""}><span class="box" aria-hidden="true"></span><span><span class="habit-name">${esc(habit.name)}</span>${hint}</span></button></li>`;
  }).join("")}</ul>`;
}

function ringOffset(count, total) {
  return 100 * (total - count) / total;
}

function renderScore(count, total, note) {
  const complete = count === total;
  const ring = `<circle class="ring-fg" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="${ringOffset(count, total)}" transform="rotate(-90 18 18)"></circle>`;
  return `<section class="score"><svg class="ring${complete ? " complete" : ""}" viewBox="0 0 36 36" aria-hidden="true"><circle class="ring-bg" cx="18" cy="18" r="15.5"></circle>${ring}</svg><div class="score-copy"><div class="score-count">${count} of ${total}</div><div class="score-note">${esc(note)}</div></div></section>`;
}

function todayNote(data, active) {
  const predicate = dayPredicate(data);
  if (predicate(active)) return "All habits done";
  const streak = currentStreak(data, active, data.startDate, predicate);
  if (streak > 0) return `${streak} day streak`;
  const best = longestStreak(data, active, data.startDate, predicate);
  if (best > 0) return `Best streak was ${best} days`;
  return "Finish all scheduled habits";
}

function renderToday(data, now) {
  const active = activeDateKey(now);
  const clock = formatDate(now);
  const grace = clock !== active
    ? `<p class="grace now">Past midnight. ${esc(prettyDate(active))} stays open until 2:00 AM.</p>`
    : `<p class="grace">Late night still counts. The day turns over at 2:00 AM.</p>`;
  const note = todayNote(data, active);
  return `<p class="brand">Daily</p><h1 tabindex="-1">${esc(prettyDate(active))}</h1>${renderScore(doneCount(data, active), scheduledHabits(active).length, note)}${grace}${renderHabits(data, active)}`;
}

function renderDay(data, date) {
  const count = doneCount(data, date);
  const total = scheduledHabits(date).length;
  const note = count === total ? "All habits done" : "Tap a habit to update this day";
  return `<button type="button" class="back" data-action="nav" data-screen="progress">Back to Progress</button><p class="brand">Edit day</p><h1 tabindex="-1">${esc(prettyDate(date))}</h1>${renderScore(count, total, note)}${renderHabits(data, date)}`;
}

function renderWeek(data, active) {
  const keys = weekKeys(active);
  const head = `<div class="dow">${keys.map((key) => `<span>${WEEKDAYS[parseDate(key).getDay()]}</span>`).join("")}</div>`;
  const rows = HABITS.map((habit) => {
    const dots = keys.map((key) => {
      if (!habitScheduled(habit, key)) return '<span aria-hidden="true"></span>';
      const status = habitCellStatus(data, key, active, habit.id);
      const disabled = status === "future" || status === "before";
      const label = `${habit.name} on ${prettyDate(key)}, ${STATUS_LABELS[status] || status}`;
      return `<button type="button" class="dot ${status}" data-action="open-day" data-date="${key}" data-habit="${habit.id}" aria-label="${esc(label)}" ${disabled ? "disabled" : ""}><span class="status-mark" aria-hidden="true">${STATUS_MARKS[status] || ""}</span></button>`;
    }).join("");
    return `<div class="hrow"><div class="hrow-name">${esc(habit.name)}</div><div class="dots">${dots}</div></div>`;
  }).join("");
  return `<section class="panel"><h2>This week</h2>${head}${rows}</section>`;
}

function renderCalendar(data, active) {
  const month = ui.viewMonth || active.slice(0, 7);
  ui.viewMonth = month;
  const [year, monthNumber] = month.split("-").map(Number);
  const first = new Date(year, monthNumber - 1, 1);
  const count = new Date(year, monthNumber, 0).getDate();
  const blanks = Array.from({ length: first.getDay() }, () => `<span></span>`).join("");
  const cells = Array.from({ length: count }, (_, index) => {
    const key = formatDate(new Date(year, monthNumber - 1, index + 1));
    const status = dayStatus(data, key, active);
    const disabled = status === "future" || status === "before";
    const today = key === active ? " is-today" : "";
    return `<button type="button" class="cal-day ${status}${today}" data-action="open-day" data-date="${key}" aria-label="${esc(prettyDate(key))}, ${STATUS_LABELS[status] || status}" ${key === active ? 'aria-current="date"' : ""} ${disabled ? "disabled" : ""}>${index + 1}<span class="status-mark" aria-hidden="true">${STATUS_MARKS[status] || ""}</span></button>`;
  }).join("");
  return `<section id="progress-calendar" class="panel"><div class="month-bar"><button type="button" class="month-nav" data-action="month" data-delta="-1" aria-label="Previous month">Previous</button><h2 id="calendar-month">${esc(prettyMonth(month))}</h2><button type="button" class="month-nav" data-action="month" data-delta="1" aria-label="Next month">Next</button></div><div class="dow">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}</div><div class="cal">${blanks}${cells}</div><ul class="legend"><li><span class="swatch complete" aria-hidden="true">✓</span> Complete</li><li><span class="swatch partial" aria-hidden="true">◐</span> Partial</li><li><span class="swatch missed" aria-hidden="true">–</span> Missed</li></ul></section>`;
}

function renderProgress(data, active) {
  const stats = buildStats(data, active);
  const tile = (stat, label) => `<div class="tile"><div class="tile-value">${stat ? `${stat.percent}%` : "—"}</div><span class="tile-label">${label}</span>${stat ? `<span class="tile-label">${stat.done}/${stat.total} days</span>` : ""}</div>`;
  return `<p class="brand">Daily</p><h1 tabindex="-1">Progress</h1><div class="summary"><div class="tile streak"><div class="tile-value">${stats.overall.streak}</div><span class="tile-label">day streak${stats.overall.best ? ` · best ${stats.overall.best}` : ""}</span></div>${tile(stats.overall.d7, "7 days")}${tile(stats.overall.d30, "30 days")}${tile(stats.overall.d90, "90 days")}${tile(stats.overall.ytd, "Year to date")}${tile(stats.overall.all, "Since I started")}</div><p class="footnote">Full days, counting from ${esc(shortDate(data.startDate))}. An open day counts once all scheduled habits are checked or the day ends. Today is ${doneCount(data, active)} of ${scheduledHabits(active).length}.</p>${renderWeek(data, active)}${renderCalendar(data, active)}`;
}

function renderGuide() {
  return `<p class="brand">Daily</p><h1 tabindex="-1">How to use it</h1>
    <section class="panel guide"><h2>Check in each day</h2>
    <p>Open Today and tap each habit when you finish it. Tap it again to undo a check. For Reading, check it after 15 pages. For Workout, use the daily checklist note as your guide.</p>
    <p>Watch Guruhari darshan is scheduled for Sundays. A fresh checklist opens at 2:00 a.m. local time. The previous day stays open until then.</p></section>
    <section class="panel guide"><h2>See your consistency</h2>
    <p>Open Progress for your current and best full-day streaks and the share of days you finished all scheduled habits. Compare the last 7, 30, or 90 days, the current calendar year, or your history since you started.</p>
    <p>This week shows each habit’s daily checkmarks for the current week. Streaks count consecutive days, and an open day can still extend your streak.</p>
    <p>Use Previous and Next or swipe across the calendar to browse months. Tap a date to update past checkmarks. Counts begin on your first day of tracking. Your history is stored in this browser, so keep using the same browser to see it.</p></section>`;
}

function renderNav() {
  const current = ui.screen === "day" ? "progress" : ui.screen;
  const tab = (screen, label) => `<button type="button" data-action="nav" data-screen="${screen}" ${current === screen ? 'aria-current="page"' : ""}>${label}</button>`;
  return `<nav class="nav" aria-label="Tracker sections"><div class="nav-inner">${tab("today", "Today")}${tab("progress", "Progress")}${tab("guide", "Guide")}</div></nav>`;
}

function render() {
  const now = new Date();
  const data = load(now);
  const active = activeDateKey(now);
  shownStamp = boundaryStamp(now);
  if (!ui.viewMonth) ui.viewMonth = active.slice(0, 7);
  let body = "";
  if (ui.screen === "progress") body = renderProgress(data, active);
  else if (ui.screen === "guide") body = renderGuide();
  else if (ui.screen === "day") body = renderDay(data, ui.selectedDate);
  else body = renderToday(data, now);
  document.getElementById("view").innerHTML = `<main class="app" data-screen="${ui.screen}">${body}</main>${renderNav()}`;
}

function toggleHabit(button) {
  const { date, habit: habitId } = button.dataset;
  const now = new Date();
  const data = load(now);
  const active = activeDateKey(now);
  const scheduled = scheduledHabits(date);
  if (!scheduled.some((habit) => habit.id === habitId)) return;
  const total = scheduled.length;
  if (date < data.startDate || date > active) return;
  if (!data.days[date]) data.days[date] = blankDay();
  const next = !data.days[date][habitId];
  data.days[date][habitId] = next;
  save();
  if (next && typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(8);
  const count = doneCount(data, date);
  if (ui.screen === "today" && date === active) {
    button.classList.toggle("done", next);
    button.setAttribute("aria-pressed", String(next));
    document.querySelector(".ring").classList.toggle("complete", count === total);
    document.querySelector(".ring-fg").setAttribute("stroke-dashoffset", ringOffset(count, total));
    document.querySelector(".score-count").textContent = `${count} of ${total}`;
    document.querySelector(".score-note").textContent = todayNote(data, date);
  } else {
    render();
    document.querySelector(`[data-action="toggle"][data-habit="${habitId}"]`)?.focus({ preventScroll: true });
  }
  document.getElementById("announcement").textContent = `${count} of ${total} habits complete`;
}

function onClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  if (action === "toggle") {
    toggleHabit(button);
    return;
  }
  if (action === "nav") {
    const returnToDay = button.classList.contains("back") && ui.daySource;
    ui.screen = button.dataset.screen;
    render();
    if (returnToDay) {
      const source = document.querySelector(returnToDay);
      if (source) {
        source.focus();
        return;
      }
    }
    window.scrollTo(0, 0);
    document.querySelector("h1").focus({ preventScroll: true });
    return;
  }
  if (action === "open-day") {
    const now = new Date();
    const active = activeDateKey(now);
    const date = button.dataset.date;
    if (date === active) ui.screen = "today";
    else {
      const { habit } = button.dataset;
      ui.daySource = habit ? `.dot[data-date="${date}"][data-habit="${habit}"]` : `.cal-day[data-date="${date}"]`;
      ui.selectedDate = date;
      ui.screen = "day";
    }
    render();
    window.scrollTo(0, 0);
    document.querySelector("h1").focus({ preventScroll: true });
    return;
  }
  if (action === "month") changeMonth(button.dataset.delta, true);
}

function changeMonth(delta, restoreFocus = false) {
  const calendar = document.getElementById("progress-calendar");
  if (!calendar) return;
  const now = new Date();
  ui.viewMonth = shiftMonth(ui.viewMonth, Number(delta));
  calendar.outerHTML = renderCalendar(load(now), activeDateKey(now));
  if (restoreFocus) document.querySelector(`.month-nav[data-delta="${delta}"]`).focus({ preventScroll: true });
  document.getElementById("announcement").textContent = prettyMonth(ui.viewMonth);
}

function boot() {
  const root = document.getElementById("app");
  root.addEventListener("click", onClick);
  let swipeStart;
  root.addEventListener("touchstart", (event) => {
    swipeStart = event.touches.length === 1 && event.target.closest("#progress-calendar")
      ? event.touches[0]
      : null;
  }, { passive: true });
  root.addEventListener("touchcancel", () => { swipeStart = null; });
  root.addEventListener("touchend", (event) => {
    if (!swipeStart) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - swipeStart.clientX;
    const dy = end.clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    if (event.cancelable) event.preventDefault();
    changeMonth(dx < 0 ? 1 : -1);
  }, { passive: false });
  render();
  window.setInterval(() => {
    if (boundaryStamp(new Date()) !== shownStamp) render();
  }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && boundaryStamp(new Date()) !== shownStamp) render();
  });
}

const api = {
  HABITS,
  GRACE_HOURS,
  formatDate,
  activeDateKey,
  blankDay,
  habitDone,
  doneCount,
  dayComplete,
  rate,
  currentStreak,
  longestStreak,
  buildStats,
  dayStatus,
  freshState,
};

if (typeof document !== "undefined") boot();

if (typeof module !== "undefined" && module.exports) module.exports = api;
