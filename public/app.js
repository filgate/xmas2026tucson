(() => {
  const STORAGE_USER_KEY = 'fc2026_current_user';
  const STORAGE_DAY_KEY = 'fc2026_selected_day';

  const DAY_NUM_MAP = {
    'mon-21': 21,
    'tue-22': 22,
    'wed-23': 23,
    'thu-24': 24,
    'fri-25': 25,
    'sat-26': 26,
  };

  function getTodayDayNum() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    if (y < 2026 || (y === 2026 && m < 12)) return 21;
    if (y > 2026 || (y === 2026 && m === 12 && d > 26)) return 27;
    return d;
  }

  function getDefaultDayId() {
    const todayNum = getTodayDayNum();
    if (todayNum <= 21) return 'mon-21';
    if (todayNum >= 26) return 'sat-26';
    const match = Object.entries(DAY_NUM_MAP).find(([, num]) => num === todayNum);
    return match ? match[0] : 'mon-21';
  }

  function splitDays(days) {
    const todayNum = getTodayDayNum();
    const upcoming = [];
    const past = [];
    days.forEach((d) => {
      const num = DAY_NUM_MAP[d.id] ?? 21;
      if (num < todayNum) past.push(d);
      else upcoming.push(d);
    });
    return { upcoming, past };
  }

  let state = null;
  let currentUser = localStorage.getItem(STORAGE_USER_KEY) || '';
  let activeTab = 'days'; // 'days' | 'meals' | 'ideas' | 'travel'
  let selectedDayId = getDefaultDayId();
  let showMonMorning = false;
  let showPastDays = false;
  let editContext = null; // { kind, id, isNew }
  let pendingActionAfterIdentity = null;

  const $ = (sel) => document.querySelector(sel);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function linkify(str) {
    const escaped = escapeHtml(str);
    return escaped.replace(
      /(https?:\/\/[^\s<]+)/g,
      '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
    );
  }

  function withTucson(query) {
    const q = (query || '').trim();
    if (!q) return '';
    return /tucson/i.test(q) ? q : `${q}, Tucson, AZ`;
  }

  function googleMapsRouteUrl(query) {
    const full = withTucson(query);
    return full ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(full)}` : '';
  }

  function appleMapsRouteUrl(query) {
    const full = withTucson(query);
    return full ? `https://maps.apple.com/?daddr=${encodeURIComponent(full)}` : '';
  }

  function renderLocationLink(where) {
    if (!where) return '';
    return `
      <div class="location-block">
        <button type="button" class="location-btn" data-open-maps="${escapeHtml(where)}">
          📍 ${escapeHtml(where)} ↗
        </button>
      </div>
    `;
  }

  function openMapsModal(where) {
    $('#maps-address-label').textContent = where;
    $('#maps-google-link').href = googleMapsRouteUrl(where);
    $('#maps-apple-link').href = appleMapsRouteUrl(where);
    $('#maps-modal').classList.remove('hidden');
  }

  const FAMILY_LOCATIONS = [
    {
      label: "Josie's House",
      address: "Josie's House, 1835 North Santa Rita Ave, Tucson, AZ 85719",
      sub: '1835 North Santa Rita Ave, Tucson, AZ 85719',
    },
    {
      label: "Taymar's House",
      address: "Taymar's House, 350 E Limberlost Dr, Tucson, AZ 85705",
      sub: '350 E Limberlost Dr, Tucson, AZ 85705',
    },
    {
      label: "Max's House",
      address: "Max's House, 6651 N. Campbell Ave, Apt 162, Tucson, AZ 85718",
      sub: '6651 N. Campbell Ave, Apt 162, Tucson, AZ 85718',
    },
    {
      label: "Leise's Rental",
      address: "Leise's Rental, 420 N Santa Rita Ave, Tucson, AZ 85719",
      sub: '420 N Santa Rita Ave, Tucson, AZ 85719',
    },
  ];

  function buildWhereFieldHtml(whereValue, fallbackId) {
    return `
      <div class="field-group autocomplete-wrap">
        <label class="field-label" for="f-where">Where / address</label>
        <div class="preset-loc-row">
          ${FAMILY_LOCATIONS.map(
            (loc) =>
              `<button type="button" class="preset-loc-btn" data-preset-address="${escapeHtml(loc.address)}">🏠 ${escapeHtml(loc.label)}</button>`
          ).join('')}
        </div>
        <div class="input-with-reset">
          <input id="f-where" class="input" type="text" autocomplete="off" value="${escapeHtml(whereValue || '')}" placeholder="Start typing Tucson place or street…" />
          <button type="button" class="reset-field-btn" id="clear-where-btn" title="Reset location">Reset</button>
        </div>
        <div class="address-suggestions hidden" id="address-suggestions"></div>
        <div class="map-lookup-row">
          <button type="button" class="map-lookup-btn" data-map-provider="google" data-map-fallback="${fallbackId}">🗺️ Search Google Maps</button>
          <button type="button" class="map-lookup-btn" data-map-provider="apple" data-map-fallback="${fallbackId}">🍎 Search Apple Maps</button>
        </div>
      </div>
    `;
  }

  async function fetchTucsonSuggestions(query) {
    const q = query.trim();
    if (q.length < 2) return [];
    const ql = q.toLowerCase();
    const localMatches = FAMILY_LOCATIONS.filter(
      (loc) =>
        loc.label.toLowerCase().includes(ql) ||
        loc.address.toLowerCase().includes(ql)
    ).map((loc) => ({ title: loc.label, sub: loc.sub, full: loc.address }));

    let remoteResults = [];
    try {
      const res = await fetch(`/api/places?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        remoteResults = data.results || [];
      }
    } catch {
      // keep localMatches
    }
    const seen = new Set(localMatches.map((m) => m.full));
    return [...localMatches, ...remoteResults.filter((r) => !seen.has(r.full))];
  }

  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function formatTimeAgo(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function statusClass(status) {
    const s = (status || '').toLowerCase();
    if (s === 'confirmed') return 'status-confirmed';
    if (s === 'tentative') return 'status-tentative';
    if (s === 'idea') return 'status-idea';
    if (s === 'date known') return 'status-date';
    if (s === 'not this time') return 'status-not';
    return '';
  }

  function updateUserPill() {
    const pill = $('#user-pill-btn');
    const label = $('#current-user-label');
    if (currentUser) {
      label.textContent = currentUser;
      pill.classList.remove('needs-name');
    } else {
      label.textContent = 'Pick your name';
      pill.classList.add('needs-name');
    }
  }

  function requireUser(callback) {
    if (currentUser) {
      callback();
      return;
    }
    pendingActionAfterIdentity = callback;
    openIdentityModal();
  }

  function openIdentityModal() {
    if (!state) return;
    const grid = $('#identity-grid');
    grid.innerHTML = state.people
      .map(
        (name) => `
        <button type="button" class="person-pick-btn ${name === currentUser ? 'selected' : ''}" data-name="${escapeHtml(name)}">
          ${escapeHtml(name)}
        </button>`
      )
      .join('');
    grid.querySelectorAll('.person-pick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentUser = btn.dataset.name;
        localStorage.setItem(STORAGE_USER_KEY, currentUser);
        updateUserPill();
        $('#identity-modal').classList.add('hidden');
        render();
        showToast(`Signed in as ${currentUser}`);
        if (pendingActionAfterIdentity) {
          const fn = pendingActionAfterIdentity;
          pendingActionAfterIdentity = null;
          fn();
        }
      });
    });
    $('#identity-modal').classList.remove('hidden');
  }

  async function fetchState(silent = false) {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load');
      state = await res.json();
      const now = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      $('#sync-status').textContent = `Dec 21–26 • Tucson, AZ • Synced ${now}`;
      render();
      if (!currentUser && !silent) {
        openIdentityModal();
      }
    } catch (err) {
      if (!silent) {
        $('#sync-status').textContent = 'Offline / retrying…';
      }
    }
  }

  async function apiPost(path, payload) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || 'Request failed');
    }
    state = await res.json();
    const now = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    $('#sync-status').textContent = `Dec 21–26 • Tucson, AZ • Synced ${now}`;
    render();
  }

  async function togglePersonOnItem(kind, id, field) {
    requireUser(async () => {
      try {
        await apiPost('/api/toggle-person', {
          kind,
          id,
          field,
          person: currentUser,
        });
        showToast('Updated!');
      } catch (e) {
        showToast('Could not save — please try again');
      }
    });
  }

  function renderChips(peopleList, label) {
    if (!peopleList || peopleList.length === 0) return '';
    return `
      <div class="chips-row">
        <span class="chip-label">${escapeHtml(label)}:</span>
        ${peopleList
          .map(
            (p) =>
              `<span class="person-chip ${p === currentUser ? 'is-me' : ''}">${escapeHtml(p)}</span>`
          )
          .join('')}
      </div>
    `;
  }

  function renderNotes(notes, label) {
    if (!notes || notes.length === 0) return '';
    return `
      <div class="notes-list">
        ${notes
          .map(
            (n) => `
          <div class="note-item">
            <span class="note-author">${escapeHtml(n.author || 'Family')}${label ? ` (${escapeHtml(label)})` : ''}:</span>
            <span>${linkify(n.text)}</span>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  function renderItineraryCard(item) {
    const isEmpty = !item.activity && !item.where && !item.time && (!item.notes || item.notes.length === 0);
    const isJoined = currentUser && (item.who || []).includes(currentUser);
    const updated = item.updatedBy
      ? `Updated by ${escapeHtml(item.updatedBy)}${item.updatedAt ? ` • ${formatTimeAgo(item.updatedAt)}` : ''}`
      : 'Tap Edit to add';

    return `
      <article class="card ${isEmpty ? 'is-empty' : ''}">
        <div class="card-top">
          <div class="slot-badges">
            <span class="slot-badge">${escapeHtml(item.partOfDay)}</span>
            ${item.time ? `<span class="time-badge">🕒 ${escapeHtml(item.time)}</span>` : ''}
          </div>
          ${item.status ? `<span class="status-badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span>` : ''}
        </div>
        ${
          item.activity
            ? `<h3 class="card-title">${escapeHtml(item.activity)}</h3>`
            : `<p class="card-placeholder">Nothing planned yet — tap Edit to add an activity</p>`
        }
        ${renderLocationLink(item.where)}
        ${renderChips(item.who, 'Who / Host')}
        ${renderNotes(item.notes)}
        <div class="card-actions">
          <span class="updated-by">${updated}</span>
          <div class="action-btns">
            <button type="button" class="mini-btn ${isJoined ? 'joined' : ''}" data-action="toggle-person" data-kind="itinerary" data-id="${escapeHtml(item.id)}" data-field="who">
              ${isJoined ? '✓ In' : '+ Join'}
            </button>
            <button type="button" class="mini-btn edit-btn" data-action="edit" data-kind="itinerary" data-id="${escapeHtml(item.id)}">
              Edit
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderMealCard(item) {
    const isEmpty = !item.menu && !item.where && (!item.hosts || item.hosts.length === 0) && (!item.bringing || item.bringing.length === 0) && (!item.dietary || item.dietary.length === 0);
    const isHost = currentUser && (item.hosts || []).includes(currentUser);
    const updated = item.updatedBy
      ? `Updated by ${escapeHtml(item.updatedBy)}${item.updatedAt ? ` • ${formatTimeAgo(item.updatedAt)}` : ''}`
      : 'No menu yet';

    return `
      <article class="card ${isEmpty ? 'is-empty' : ''}">
        <div class="card-top">
          <div class="slot-badges">
            <span class="slot-badge">🍽️ ${escapeHtml(item.meal)}</span>
          </div>
        </div>
        ${
          item.menu
            ? `<h3 class="card-title">${escapeHtml(item.menu)}</h3>`
            : `<p class="card-placeholder">No menu yet — tap Edit to suggest or host</p>`
        }
        ${renderLocationLink(item.where)}
        ${renderChips(item.hosts, 'Host / Cook')}
        ${renderNotes(item.bringing, 'Bringing')}
        ${renderNotes(item.dietary, 'Dietary')}
        <div class="card-actions">
          <span class="updated-by">${updated}</span>
          <div class="action-btns">
            <button type="button" class="mini-btn ${isHost ? 'joined' : ''}" data-action="toggle-person" data-kind="meals" data-id="${escapeHtml(item.id)}" data-field="hosts">
              ${isHost ? '✓ Hosting' : '+ Host'}
            </button>
            <button type="button" class="mini-btn edit-btn" data-action="edit" data-kind="meals" data-id="${escapeHtml(item.id)}">
              Edit
            </button>
          </div>
        </div>
      </article>
    `;
  }

  const PART_ORDER = { Morning: 0, Afternoon: 1, Evening: 2 };
  const MEAL_ORDER = { Breakfast: 0, Lunch: 1, Dinner: 2, Snack: 3 };

  function renderDayContent(day) {
    let dayItin = state.itinerary
      .filter((x) => x.dayId === day.id)
      .sort((a, b) => (PART_ORDER[a.partOfDay] ?? 9) - (PART_ORDER[b.partOfDay] ?? 9));
    let dayMeals = state.meals
      .filter((x) => x.dayId === day.id)
      .sort((a, b) => (MEAL_ORDER[a.meal] ?? 9) - (MEAL_ORDER[b.meal] ?? 9));
    let earlierBtn = '';

    if (day.id === 'mon-21' && !showMonMorning) {
      dayItin = dayItin.filter((x) => x.partOfDay !== 'Morning');
      dayMeals = dayMeals.filter((x) => x.meal === 'Dinner');
      earlierBtn = `
        <button type="button" class="toggle-earlier-btn" id="toggle-mon-morning">
          Show Mon 12/21 Morning &amp; Lunch (Benny at camp)
        </button>
      `;
    } else if (day.id === 'mon-21' && showMonMorning) {
      earlierBtn = `
        <button type="button" class="toggle-earlier-btn" id="toggle-mon-morning">
          Hide Mon 12/21 Morning &amp; Lunch
        </button>
      `;
    }

    return `
      ${earlierBtn}
      <div class="section-header">
        <div class="section-title">🗓️ Itinerary</div>
      </div>
      ${dayItin.map(renderItineraryCard).join('')}
      <div class="section-header">
        <div class="section-title">🍽️ Meals</div>
      </div>
      ${dayMeals.map(renderMealCard).join('')}
    `;
  }

  function renderDaysTab() {
    $('#day-bar-wrap').style.display = 'block';
    const dayBar = $('#day-bar');
    const { upcoming, past } = splitDays(state.days);
    const pills = [
      ...upcoming.map(
        (d) =>
          `<button type="button" class="day-pill ${selectedDayId === d.id ? 'active' : ''}" data-day="${d.id}">${escapeHtml(d.label)}</button>`
      ),
      `<button type="button" class="day-pill ${selectedDayId === 'all' ? 'active' : ''}" data-day="all">All Days</button>`,
      ...(past.length > 0
        ? [
            `<button type="button" class="day-pill past-toggle-pill ${showPastDays ? 'active' : ''}" id="toggle-past-days-bar">${
              showPastDays ? 'Hide Past' : `Past (${past.length})`
            }</button>`,
          ]
        : []),
      ...(showPastDays
        ? past.map(
            (d) =>
              `<button type="button" class="day-pill is-past ${selectedDayId === d.id ? 'active' : ''}" data-day="${d.id}">${escapeHtml(d.label)}</button>`
          )
        : []),
    ];
    dayBar.innerHTML = pills.join('');
    dayBar.querySelectorAll('.day-pill[data-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDayId = btn.dataset.day;
        render();
      });
    });
    const pastBarBtn = $('#toggle-past-days-bar');
    if (pastBarBtn) {
      pastBarBtn.addEventListener('click', () => {
        showPastDays = !showPastDays;
        render();
      });
    }

    if (selectedDayId === 'all') {
      const upcomingHtml = upcoming
        .map(
          (d) => `
          <div class="day-banner"><span>${escapeHtml(d.fullLabel)}</span></div>
          ${renderDayContent(d)}
        `
        )
        .join('');
      const pastHtml =
        past.length > 0
          ? `
          <button type="button" class="toggle-earlier-btn" id="toggle-past-days-list">
            ${showPastDays ? `Hide ${past.length} previous day(s)` : `Show ${past.length} previous day(s)`}
          </button>
          ${
            showPastDays
              ? `<div class="is-past-section">
                  ${past
                    .map(
                      (d) => `
                    <div class="day-banner is-past-banner"><span>${escapeHtml(d.fullLabel)} (Past)</span></div>
                    ${renderDayContent(d)}
                  `
                    )
                    .join('')}
                </div>`
              : ''
          }
        `
          : '';
      return `
        <button type="button" class="add-banner-btn" id="add-day-item-btn">
          ＋ Add New Item (Activity, Meal, Idea, Travel)
        </button>
        ${upcomingHtml + pastHtml}
      `;
    }
    const day = state.days.find((d) => d.id === selectedDayId) || upcoming[0] || state.days[0];
    const isPastDay = past.some((d) => d.id === day.id);
    const addBtn = `
      <button type="button" class="add-banner-btn" id="add-day-item-btn">
        ＋ Add New Item (Activity, Meal, Idea, Travel)
      </button>
    `;
    return addBtn + (isPastDay ? `<div class="is-past-section">${renderDayContent(day)}</div>` : renderDayContent(day));
  }

  function renderMealsTab() {
    $('#day-bar-wrap').style.display = 'none';
    const { upcoming, past } = splitDays(state.days);
    const renderMealsForDay = (d) => {
      let dayMeals = state.meals
        .filter((x) => x.dayId === d.id)
        .sort((a, b) => (MEAL_ORDER[a.meal] ?? 9) - (MEAL_ORDER[b.meal] ?? 9));
      if (d.id === 'mon-21' && !showMonMorning) {
        dayMeals = dayMeals.filter((x) => x.meal === 'Dinner');
      }
      return `
        <div class="day-banner"><span>${escapeHtml(d.fullLabel)}</span></div>
        ${dayMeals.map(renderMealCard).join('')}
      `;
    };
    const addBtn = `
      <button type="button" class="add-banner-btn" id="add-meal-item-btn">
        ＋ Add New Meal
      </button>
    `;
    const upcomingHtml = upcoming.map(renderMealsForDay).join('');
    const pastHtml =
      past.length > 0
        ? `
        <button type="button" class="toggle-earlier-btn" id="toggle-past-days-list">
          ${showPastDays ? `Hide ${past.length} previous day(s)` : `Show ${past.length} previous day(s)`}
        </button>
        ${showPastDays ? `<div class="is-past-section">${past.map(renderMealsForDay).join('')}</div>` : ''}
      `
        : '';
    return addBtn + upcomingHtml + pastHtml;
  }

  function renderIdeasTab() {
    $('#day-bar-wrap').style.display = 'none';
    const addBtn = `
      <button type="button" class="add-banner-btn" id="add-idea-btn">
        ＋ Add an Idea or Request
      </button>
    `;
    const cards = state.ideas
      .map((item) => {
        const isIn = currentUser && (item.interested || []).includes(currentUser);
        const count = (item.interested || []).length;
        return `
          <article class="card">
            <div class="card-top">
              <div class="slot-badges">
                ${item.suggestedBy ? `<span class="slot-badge">By ${escapeHtml(item.suggestedBy)}</span>` : `<span class="slot-badge">Family Idea</span>`}
              </div>
              ${item.status ? `<span class="status-badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span>` : ''}
            </div>
            <h3 class="card-title">${escapeHtml(item.idea)}</h3>
            ${renderLocationLink(item.where)}
            ${
              item.preferredTime
                ? `<div class="card-meta"><span class="meta-item">🕒 ${escapeHtml(item.preferredTime)}</span></div>`
                : ''
            }
            ${renderChips(item.interested, 'Interested')}
            ${renderNotes(item.details, 'Details')}
            <div class="card-actions">
              <span class="updated-by">${item.updatedBy ? `Updated by ${escapeHtml(item.updatedBy)}` : ''}</span>
              <div class="action-btns">
                <button type="button" class="mini-btn ${isIn ? 'joined' : ''}" data-action="toggle-person" data-kind="ideas" data-id="${escapeHtml(item.id)}" data-field="interested">
                  ${isIn ? `✓ I'm in (${count})` : `👍 I'm in (${count})`}
                </button>
                <button type="button" class="mini-btn edit-btn" data-action="edit" data-kind="ideas" data-id="${escapeHtml(item.id)}">
                  Edit
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
    return addBtn + cards;
  }

  function renderTravelTab() {
    $('#day-bar-wrap').style.display = 'none';
    const addBtn = `
      <button type="button" class="add-banner-btn" id="add-travel-btn">
        ＋ Add Person / Travel Group
      </button>
    `;
    const cards = state.travel
      .map(
        (item) => `
        <article class="card">
          <div class="card-top">
            <div class="slot-badges">
              <span class="slot-badge">👥 ${escapeHtml(item.peopleCount || '?')}</span>
            </div>
          </div>
          <h3 class="card-title">${escapeHtml(item.group)}</h3>
          <div class="card-meta">
            <span class="meta-item">🛬 Arrive: <strong>${escapeHtml(item.arrival || 'TBD')}</strong></span>
            <span class="meta-item">🛫 Depart: <strong>${escapeHtml(item.departure || 'TBD')}</strong></span>
          </div>
          ${renderNotes(item.notes)}
          <div class="card-actions">
            <span class="updated-by">${item.updatedBy ? `Updated by ${escapeHtml(item.updatedBy)}` : ''}</span>
            <div class="action-btns">
              <button type="button" class="mini-btn edit-btn" data-action="edit" data-kind="travel" data-id="${escapeHtml(item.id)}">
                Edit
              </button>
            </div>
          </div>
        </article>
      `
      )
      .join('');
    return addBtn + cards;
  }

  function render() {
    if (!state) return;
    const main = $('#main-content');
    if (activeTab === 'days') main.innerHTML = renderDaysTab();
    else if (activeTab === 'meals') main.innerHTML = renderMealsTab();
    else if (activeTab === 'ideas') main.innerHTML = renderIdeasTab();
    else if (activeTab === 'travel') main.innerHTML = renderTravelTab();

    // Wire dynamic buttons
    const monBtn = $('#toggle-mon-morning');
    if (monBtn) {
      monBtn.addEventListener('click', () => {
        showMonMorning = !showMonMorning;
        render();
      });
    }
    const pastListBtn = $('#toggle-past-days-list');
    if (pastListBtn) {
      pastListBtn.addEventListener('click', () => {
        showPastDays = !showPastDays;
        render();
      });
    }
    const addDayItemBtn = $('#add-day-item-btn');
    if (addDayItemBtn) {
      addDayItemBtn.addEventListener('click', () => requireUser(() => openEditModal('itinerary', null, true)));
    }
    const addMealItemBtn = $('#add-meal-item-btn');
    if (addMealItemBtn) {
      addMealItemBtn.addEventListener('click', () => requireUser(() => openEditModal('meals', null, true)));
    }
    const addIdeaBtn = $('#add-idea-btn');
    if (addIdeaBtn) {
      addIdeaBtn.addEventListener('click', () => requireUser(() => openEditModal('ideas', null, true)));
    }
    const addTravelBtn = $('#add-travel-btn');
    if (addTravelBtn) {
      addTravelBtn.addEventListener('click', () => requireUser(() => openEditModal('travel', null, true)));
    }

    main.querySelectorAll('[data-open-maps]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openMapsModal(btn.dataset.openMaps);
      });
    });

    main.querySelectorAll('[data-action="toggle-person"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        togglePersonOnItem(btn.dataset.kind, btn.dataset.id, btn.dataset.field);
      });
    });

    main.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        requireUser(() => openEditModal(btn.dataset.kind, btn.dataset.id, false));
      });
    });
  }

  function buildChipPicker(id, selectedList) {
    const selected = new Set(selectedList || []);
    const allNames = [...state.people];
    // Include any non-standard group labels already in the list (e.g. "Kids", "Helpers")
    (selectedList || []).forEach((n) => {
      if (!allNames.includes(n)) allNames.push(n);
    });
    return `
      <div class="chip-picker" data-chip-field="${id}">
        ${allNames
          .map(
            (name) => `
          <button type="button" class="chip-toggle ${selected.has(name) ? 'selected' : ''}" data-person="${escapeHtml(name)}">
            ${escapeHtml(name)}
          </button>`
          )
          .join('')}
      </div>
    `;
  }

  function buildExistingNotes(notes, fieldName) {
    if (!notes || notes.length === 0) return '';
    return `
      <div class="existing-notes-box" data-notes-box="${fieldName}">
        ${notes
          .map(
            (n) => `
          <div class="existing-note-row" data-note-id="${escapeHtml(n.id)}">
            <div><span class="note-author">${escapeHtml(n.author || 'Family')}:</span> ${escapeHtml(n.text)}</div>
            <button type="button" class="remove-note-btn" data-remove-note="${escapeHtml(n.id)}" title="Remove note">✕</button>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  function openEditModal(kind, id, isNew) {
    editContext = { kind, id, isNew };
    const fieldsEl = $('#edit-fields');
    let item = null;
    if (!isNew) {
      item = state[kind].find((x) => x.id === id);
      if (!item) return;
    }

    const defaultDayId = selectedDayId !== 'all' ? selectedDayId : getDefaultDayId();
    const defaultDayObj = state.days.find((d) => d.id === defaultDayId) || state.days[0];

    const typeSelectorHtml = isNew
      ? `
        <div class="field-group">
          <label class="field-label" for="f-new-type">Item type</label>
          <select id="f-new-type" class="select">
            <option value="itinerary" ${kind === 'itinerary' ? 'selected' : ''}>🗓️ Activity (Itinerary)</option>
            <option value="meals" ${kind === 'meals' ? 'selected' : ''}>🍽️ Meal</option>
            <option value="ideas" ${kind === 'ideas' ? 'selected' : ''}>💡 Idea / Request</option>
            <option value="travel" ${kind === 'travel' ? 'selected' : ''}>✈️ Travel Group</option>
          </select>
        </div>
      `
      : '';

    if (kind === 'itinerary') {
      item = item || {
        dayId: defaultDayObj.id,
        date: defaultDayObj.fullLabel,
        partOfDay: 'Afternoon',
        time: '',
        activity: '',
        where: '',
        who: [currentUser],
        status: 'Idea',
        notes: [],
      };
      $('#edit-title').textContent = isNew ? 'Add New Activity' : `${item.date} — ${item.partOfDay}`;
      $('#edit-subtitle').textContent = `Updating as ${currentUser}`;
      fieldsEl.innerHTML = `
        ${typeSelectorHtml}
        ${
          isNew
            ? `
          <div class="field-group">
            <label class="field-label" for="f-day-id">Date</label>
            <select id="f-day-id" class="select">
              ${state.days
                .map((d) => `<option value="${d.id}" ${item.dayId === d.id ? 'selected' : ''}>${escapeHtml(d.fullLabel)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="f-part-of-day">Part of day</label>
            <select id="f-part-of-day" class="select">
              ${['Morning', 'Afternoon', 'Evening']
                .map((p) => `<option value="${p}" ${item.partOfDay === p ? 'selected' : ''}>${p}</option>`)
                .join('')}
            </select>
          </div>
        `
            : ''
        }
        <div class="field-group">
          <label class="field-label" for="f-activity">Activity / plan</label>
          <input id="f-activity" class="input" type="text" value="${escapeHtml(item.activity)}" placeholder="e.g. Lights at Botanical Gardens" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-time">Time</label>
          <input id="f-time" class="input" type="text" value="${escapeHtml(item.time)}" placeholder="e.g. 5:30 PM" />
        </div>
        ${buildWhereFieldHtml(item.where, 'f-activity')}
        <div class="field-group">
          <label class="field-label" for="f-status">Status</label>
          <select id="f-status" class="select">
            <option value="">— Select status —</option>
            ${['Idea', 'Tentative', 'Confirmed', 'Date known']
              .map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field-group">
          <span class="field-label">Who / host (tap to toggle)</span>
          ${buildChipPicker('who', item.who)}
        </div>
        <div class="field-group">
          <label class="field-label" for="f-new-note">Notes</label>
          ${buildExistingNotes(item.notes, 'notes')}
          <textarea id="f-new-note" class="textarea" placeholder="Add a note as ${escapeHtml(currentUser)} (appends without erasing others)…"></textarea>
        </div>
      `;
    } else if (kind === 'meals') {
      item = item || {
        dayId: defaultDayObj.id,
        date: defaultDayObj.fullLabel,
        meal: 'Dinner',
        menu: '',
        hosts: [currentUser],
        bringing: [],
        dietary: [],
      };
      $('#edit-title').textContent = isNew ? 'Add New Meal' : `${item.date} — ${item.meal}`;
      $('#edit-subtitle').textContent = `Updating as ${currentUser}`;
      fieldsEl.innerHTML = `
        ${typeSelectorHtml}
        ${
          isNew
            ? `
          <div class="field-group">
            <label class="field-label" for="f-day-id">Date</label>
            <select id="f-day-id" class="select">
              ${state.days
                .map((d) => `<option value="${d.id}" ${item.dayId === d.id ? 'selected' : ''}>${escapeHtml(d.fullLabel)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="f-meal-slot">Meal</label>
            <select id="f-meal-slot" class="select">
              ${['Breakfast', 'Lunch', 'Dinner', 'Snack']
                .map((m) => `<option value="${m}" ${item.meal === m ? 'selected' : ''}>${m}</option>`)
                .join('')}
            </select>
          </div>
        `
            : ''
        }
        <div class="field-group">
          <label class="field-label" for="f-menu">Menu / plan</label>
          <textarea id="f-menu" class="textarea" placeholder="What's on the menu?">${escapeHtml(item.menu)}</textarea>
        </div>
        ${buildWhereFieldHtml(item.where, 'f-menu')}
        <div class="field-group">
          <span class="field-label">Host / cook (tap to toggle)</span>
          ${buildChipPicker('hosts', item.hosts)}
        </div>
        <div class="field-group">
          <label class="field-label" for="f-new-bringing">Who is bringing what?</label>
          ${buildExistingNotes(item.bringing, 'bringing')}
          <input id="f-new-bringing" class="input" type="text" placeholder="Add what you're bringing as ${escapeHtml(currentUser)}…" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-new-dietary">Dietary needs / notes</label>
          ${buildExistingNotes(item.dietary, 'dietary')}
          <input id="f-new-dietary" class="input" type="text" placeholder="Add dietary note as ${escapeHtml(currentUser)}…" />
        </div>
      `;
    } else if (kind === 'ideas') {
      item = item || { idea: '', suggestedBy: currentUser, preferredTime: '', details: [], interested: [currentUser], status: 'Idea' };
      $('#edit-title').textContent = isNew ? 'Add New Idea' : 'Edit Idea';
      $('#edit-subtitle').textContent = `Updating as ${currentUser}`;
      fieldsEl.innerHTML = `
        ${typeSelectorHtml}
        <div class="field-group">
          <label class="field-label" for="f-idea">Idea / request</label>
          <input id="f-idea" class="input" type="text" required value="${escapeHtml(item.idea)}" placeholder="e.g. Desert Museum" />
        </div>
        ${buildWhereFieldHtml(item.where, 'f-idea')}
        <div class="field-group">
          <label class="field-label" for="f-pref-time">Preferred day / time</label>
          <input id="f-pref-time" class="input" type="text" value="${escapeHtml(item.preferredTime)}" placeholder="e.g. Wed afternoon or lunch" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-status">Status</label>
          <select id="f-status" class="select">
            ${['Idea', 'Tentative', 'Confirmed', 'Not this time']
              .map((s) => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field-group">
          <span class="field-label">Who is interested? (tap to toggle)</span>
          ${buildChipPicker('interested', item.interested)}
        </div>
        <div class="field-group">
          <label class="field-label" for="f-new-details">Link / cost / details</label>
          ${buildExistingNotes(item.details, 'details')}
          <textarea id="f-new-details" class="textarea" placeholder="Add a link, cost, or detail as ${escapeHtml(currentUser)}…"></textarea>
        </div>
      `;
    } else if (kind === 'travel') {
      item = item || { group: currentUser, peopleCount: '1', arrival: '', departure: '', notes: [] };
      $('#edit-title').textContent = isNew ? 'Add Travel Group' : `Travel — ${item.group}`;
      $('#edit-subtitle').textContent = `Updating as ${currentUser}`;
      fieldsEl.innerHTML = `
        ${typeSelectorHtml}
        <div class="field-group">
          <label class="field-label" for="f-group">Family member / group</label>
          <input id="f-group" class="input" type="text" required value="${escapeHtml(item.group)}" placeholder="e.g. Max" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-count">Number of people</label>
          <input id="f-count" class="input" type="text" value="${escapeHtml(item.peopleCount)}" placeholder="e.g. 2" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-arrival">Arrival</label>
          <input id="f-arrival" class="input" type="text" value="${escapeHtml(item.arrival)}" placeholder="e.g. Dec 21 at 3pm" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-departure">Departure</label>
          <input id="f-departure" class="input" type="text" value="${escapeHtml(item.departure)}" placeholder="e.g. Dec 26 morning" />
        </div>
        <div class="field-group">
          <label class="field-label" for="f-new-note">Availability / needs / notes</label>
          ${buildExistingNotes(item.notes, 'notes')}
          <textarea id="f-new-note" class="textarea" placeholder="Add travel or accommodation note as ${escapeHtml(currentUser)}…"></textarea>
        </div>
      `;
    }

    // Wire item type switcher when creating new item
    const typeSelect = $('#f-new-type');
    if (typeSelect) {
      typeSelect.addEventListener('change', () => {
        openEditModal(typeSelect.value, null, true);
      });
    }

    // Wire location Reset, autofill suggestions, and Google/Apple Maps lookup buttons
    const whereInput = $('#f-where');
    const suggestionsBox = $('#address-suggestions');
    let acTimer = null;
    if (whereInput && suggestionsBox) {
      whereInput.addEventListener('input', () => {
        clearTimeout(acTimer);
        const val = whereInput.value.trim();
        if (val.length < 2) {
          suggestionsBox.classList.add('hidden');
          suggestionsBox.innerHTML = '';
          return;
        }
        acTimer = setTimeout(async () => {
          try {
            const items = await fetchTucsonSuggestions(val);
            if (!items.length || whereInput.value.trim() !== val) {
              suggestionsBox.classList.add('hidden');
              return;
            }
            suggestionsBox.innerHTML = items
              .map(
                (s) => `
                <button type="button" class="suggestion-item" data-full="${escapeHtml(s.full)}">
                  <div class="suggestion-main">${escapeHtml(s.title)}</div>
                  ${s.sub ? `<div class="suggestion-sub">${escapeHtml(s.sub)}</div>` : ''}
                </button>`
              )
              .join('');
            suggestionsBox.classList.remove('hidden');
            suggestionsBox.querySelectorAll('.suggestion-item').forEach((btn) => {
              btn.addEventListener('click', () => {
                whereInput.value = btn.dataset.full;
                suggestionsBox.classList.add('hidden');
              });
            });
          } catch {
            suggestionsBox.classList.add('hidden');
          }
        }, 280);
      });
    }

    // Wire preset family location buttons
    fieldsEl.querySelectorAll('.preset-loc-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (whereInput) {
          whereInput.value = btn.dataset.presetAddress;
        }
        if (suggestionsBox) suggestionsBox.classList.add('hidden');
      });
    });

    const clearWhereBtn = $('#clear-where-btn');
    if (clearWhereBtn) {
      clearWhereBtn.addEventListener('click', () => {
        if (whereInput) {
          whereInput.value = '';
          whereInput.focus();
        }
        if (suggestionsBox) suggestionsBox.classList.add('hidden');
      });
    }
    fieldsEl.querySelectorAll('.map-lookup-btn').forEach((mapBtn) => {
      mapBtn.addEventListener('click', () => {
        const whereVal = ($('#f-where')?.value || '').trim();
        const fallbackId = mapBtn.dataset.mapFallback;
        const fallbackVal = fallbackId ? ($(`#${fallbackId}`)?.value || '').trim() : '';
        const query = whereVal || fallbackVal || 'Tucson, AZ';
        const url =
          mapBtn.dataset.mapProvider === 'apple'
            ? appleMapsRouteUrl(query)
            : googleMapsRouteUrl(query);
        window.open(url, '_blank', 'noopener,noreferrer');
      });
    });

    // Wire chip toggles
    fieldsEl.querySelectorAll('.chip-toggle').forEach((btn) => {
      btn.addEventListener('click', () => btn.classList.toggle('selected'));
    });

    // Wire remove note buttons (marks for removal on save)
    fieldsEl.querySelectorAll('.remove-note-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = btn.closest('.existing-note-row');
        row.dataset.removed = 'true';
        row.style.display = 'none';
      });
    });

    const deleteBtn = $('#edit-delete-btn');
    if (deleteBtn) {
      deleteBtn.classList.toggle('hidden', Boolean(isNew));
      deleteBtn.classList.remove('confirming');
      deleteBtn.textContent = '🗑️ Delete Item';
      deleteBtn.disabled = false;
    }

    $('#edit-modal').classList.remove('hidden');
  }

  function closeEditModal() {
    $('#edit-modal').classList.add('hidden');
    editContext = null;
  }

  function getSelectedChips(field) {
    const picker = document.querySelector(`[data-chip-field="${field}"]`);
    if (!picker) return [];
    return Array.from(picker.querySelectorAll('.chip-toggle.selected')).map((b) => b.dataset.person);
  }

  function getRemovedNoteIds(field) {
    const box = document.querySelector(`[data-notes-box="${field}"]`);
    if (!box) return [];
    return Array.from(box.querySelectorAll('.existing-note-row[data-removed="true"]')).map(
      (r) => r.dataset.noteId
    );
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (!editContext) return;
    const { kind, id, isNew } = editContext;
    const saveBtn = $('#edit-save-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';

    try {
      const payload = { kind, id, isNew, updatedBy: currentUser, fields: {}, appendNotes: {}, removeNoteIds: {} };

      if (kind === 'itinerary') {
        payload.fields = {
          activity: $('#f-activity').value.trim(),
          time: $('#f-time').value.trim(),
          where: $('#f-where').value.trim(),
          status: $('#f-status').value,
          who: getSelectedChips('who'),
        };
        if (isNew) {
          const dayId = $('#f-day-id').value;
          const dayObj = state.days.find((d) => d.id === dayId);
          payload.fields.dayId = dayId;
          payload.fields.date = dayObj ? dayObj.fullLabel : 'Mon, Dec 21';
          payload.fields.partOfDay = $('#f-part-of-day').value;
        }
        const newNote = $('#f-new-note').value.trim();
        if (newNote) payload.appendNotes.notes = newNote;
        payload.removeNoteIds.notes = getRemovedNoteIds('notes');
      } else if (kind === 'meals') {
        payload.fields = {
          menu: $('#f-menu').value.trim(),
          where: $('#f-where').value.trim(),
          hosts: getSelectedChips('hosts'),
        };
        if (isNew) {
          const dayId = $('#f-day-id').value;
          const dayObj = state.days.find((d) => d.id === dayId);
          payload.fields.dayId = dayId;
          payload.fields.date = dayObj ? dayObj.fullLabel : 'Mon, Dec 21';
          payload.fields.meal = $('#f-meal-slot').value;
        }
        const newBringing = $('#f-new-bringing').value.trim();
        const newDietary = $('#f-new-dietary').value.trim();
        if (newBringing) payload.appendNotes.bringing = newBringing;
        if (newDietary) payload.appendNotes.dietary = newDietary;
        payload.removeNoteIds.bringing = getRemovedNoteIds('bringing');
        payload.removeNoteIds.dietary = getRemovedNoteIds('dietary');
      } else if (kind === 'ideas') {
        payload.fields = {
          idea: $('#f-idea').value.trim(),
          where: $('#f-where').value.trim(),
          preferredTime: $('#f-pref-time').value.trim(),
          status: $('#f-status').value,
          interested: getSelectedChips('interested'),
          suggestedBy: isNew ? currentUser : undefined,
        };
        const newDetails = $('#f-new-details').value.trim();
        if (newDetails) payload.appendNotes.details = newDetails;
        payload.removeNoteIds.details = getRemovedNoteIds('details');
      } else if (kind === 'travel') {
        payload.fields = {
          group: $('#f-group').value.trim(),
          peopleCount: $('#f-count').value.trim(),
          arrival: $('#f-arrival').value.trim(),
          departure: $('#f-departure').value.trim(),
        };
        const newNote = $('#f-new-note').value.trim();
        if (newNote) payload.appendNotes.notes = newNote;
        payload.removeNoteIds.notes = getRemovedNoteIds('notes');
      }

      await apiPost('/api/update', payload);
      closeEditModal();
      showToast('Saved for everyone!');
    } catch (err) {
      showToast('Save failed — please try again');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Update';
    }
  }

  // Event listeners
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });

  $('#user-pill-btn').addEventListener('click', openIdentityModal);
  $('#edit-close-btn').addEventListener('click', closeEditModal);
  $('#edit-cancel-btn').addEventListener('click', closeEditModal);
  $('#edit-delete-btn').addEventListener('click', async () => {
    if (!editContext || editContext.isNew) return;
    const btn = $('#edit-delete-btn');
    if (!btn.classList.contains('confirming')) {
      btn.classList.add('confirming');
      btn.textContent = 'Tap again to confirm delete';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Deleting…';
    try {
      await apiPost('/api/delete', { kind: editContext.kind, id: editContext.id });
      closeEditModal();
      showToast('Item deleted');
    } catch {
      btn.disabled = false;
      btn.classList.remove('confirming');
      btn.textContent = '🗑️ Delete Item';
      showToast('Delete failed — please try again');
    }
  });
  $('#edit-form').addEventListener('submit', handleFormSubmit);

  // Close modals on backdrop click
  $('#identity-modal').addEventListener('click', (e) => {
    if (e.target === $('#identity-modal') && currentUser) {
      $('#identity-modal').classList.add('hidden');
    }
  });
  $('#edit-modal').addEventListener('click', (e) => {
    if (e.target === $('#edit-modal')) closeEditModal();
  });
  $('#maps-cancel-btn').addEventListener('click', () => {
    $('#maps-modal').classList.add('hidden');
  });
  $('#maps-modal').addEventListener('click', (e) => {
    if (e.target === $('#maps-modal')) $('#maps-modal').classList.add('hidden');
  });

  // Periodic background sync when no modal is open
  setInterval(() => {
    if (
      $('#edit-modal').classList.contains('hidden') &&
      $('#identity-modal').classList.contains('hidden')
    ) {
      fetchState(true);
    }
  }, 12000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) fetchState(true);
  });

  updateUserPill();
  fetchState(false);
})();
