/* global SunCalc, luxon */
(() => {
  const { DateTime, Interval } = luxon;

  const selectors = {
    destinationName: document.getElementById('destination-name'),
    destinationTimeZone: document.getElementById('destination-timezone'),
    destinationTimeZoneSupport: document.getElementById('destination-timezone-support'),
    destinationDate: document.getElementById('destination-date'),
    travelerList: document.getElementById('traveler-list'),
    travelerTemplate: document.getElementById('traveler-template'),
    addTravelerButton: document.getElementById('add-traveler'),
    timezoneDataList: document.getElementById('timezones-datalist'),
    destinationSummary: document.getElementById('destination-summary'),
    travelerSummary: document.getElementById('traveler-summary'),
    timeline: document.getElementById('timeline'),
    timelineLegend: document.getElementById('timeline-legend'),
  };

  const state = {
    destination: {
      name: 'Hong Kong',
      timeZone: 'Asia/Hong_Kong',
      date: null,
    },
    travelers: [],
  };

  const WAKE_WINDOW = { start: 7, end: 23 };

  const timezoneMeta = new Map();
  const solarCache = new Map();
  const timezonePickers = new Set();
  let timezoneOptions = [];
  let timezoneOptionsLoaded = false;

  const SUPPORTED_TIMEZONES = typeof Intl.supportedValuesOf === 'function'
    ? new Set(Intl.supportedValuesOf('timeZone'))
    : null;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    bindDestinationEvents();
    selectors.addTravelerButton.addEventListener('click', handleAddTraveler);
    hydrateInitialDate();
    addInitialTravelers();
    ensureTimezonePicker(selectors.destinationTimeZone);

    loadTimezoneDataset()
      .then(() => {
        timezoneOptionsLoaded = true;
        finalizeInitialRender();
      })
      .catch((error) => {
        console.error('Failed to load timezone dataset', error);
        selectors.destinationTimeZoneSupport.textContent = 'Timezone metadata limited. Daylight windows are approximate.';
        primeFallbackTimezones();
        timezoneOptionsLoaded = true;
        finalizeInitialRender();
      });
  }

  function finalizeInitialRender() {
    if (!timezoneMeta.size) {
      primeFallbackTimezones();
    }
    timezoneOptions = buildTimezoneOptions();
    populateTimezoneOptions();
    updateTimezonePickers();
    syncFormsFromState();
    renderAll();
  }

  function hydrateInitialDate() {
    const todayInDestination = DateTime.now().setZone(state.destination.timeZone);
    state.destination.date = todayInDestination.toISODate();
  }

  function addInitialTravelers() {
    state.travelers = [
      createTraveler({ name: 'You · London', timeZone: 'Europe/London' }),
      createTraveler({ name: 'Friends · Christchurch', timeZone: 'Pacific/Auckland' }),
    ];
  }

  function bindDestinationEvents() {
    selectors.destinationName.addEventListener('input', (event) => {
      state.destination.name = event.target.value.trim();
      renderAll();
    });

    selectors.destinationTimeZone.addEventListener('input', (event) => {
      const value = event.target.value.trim();
      state.destination.timeZone = value;
      validateZoneField(event.target, selectors.destinationTimeZoneSupport);
      renderAll();
    });

    selectors.destinationDate.addEventListener('change', (event) => {
      state.destination.date = event.target.value;
      renderAll();
    });
  }

  function handleAddTraveler() {
    const traveler = createTraveler();
    state.travelers.push(traveler);
    renderTravelerList();
    renderAll();
    queueMicrotask(() => {
      const card = selectors.travelerList.querySelector('.traveler-card:last-of-type input[name="travelerName"]');
      if (card) {
        card.focus();
      }
    });
  }

  function createTraveler(overrides = {}) {
    return {
      id: typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `t-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: overrides.name || '',
      timeZone: overrides.timeZone || '',
    };
  }

  async function loadTimezoneDataset() {
    const response = await fetch('https://raw.githubusercontent.com/dmfilipenko/timezones.json/master/timezones.json');
    if (!response.ok) {
      throw new Error(`Failed to fetch timezone dataset: ${response.status}`);
    }
    const data = await response.json();
    data.forEach((entry) => {
      const zone = entry.zoneName;
      if (!zone || timezoneMeta.has(zone)) return;
      timezoneMeta.set(zone, {
        zoneName: zone,
        lat: entry.lat !== undefined ? Number(entry.lat) : null,
        lng: entry.lng !== undefined ? Number(entry.lng) : null,
        countryName: entry.countryName || '',
        cityName: entry.cityName || '',
        abbreviation: entry.abbreviation || '',
        gmtOffset: entry.gmtOffset || 0,
      });
    });
  }

  function primeFallbackTimezones() {
    if (!SUPPORTED_TIMEZONES) return;
    SUPPORTED_TIMEZONES.forEach((zone) => {
      if (!timezoneMeta.has(zone)) {
        timezoneMeta.set(zone, {
          zoneName: zone,
          lat: null,
          lng: null,
          countryName: '',
          cityName: '',
          abbreviation: '',
          gmtOffset: 0,
        });
      }
    });
  }

  function buildTimezoneOptions() {
    const options = [];
    timezoneMeta.forEach((meta) => {
      const label = formatTimezoneLabel(meta);
      const search = buildTimezoneSearch(meta);
      options.push({ value: meta.zoneName, label, search });
    });
    return options.sort((a, b) => a.value.localeCompare(b.value));
  }

  function populateTimezoneOptions() {
    if (!selectors.timezoneDataList) return;
    const fragment = document.createDocumentFragment();
    timezoneOptions.forEach((option) => {
      const element = document.createElement('option');
      element.value = option.value;
      element.label = option.label;
      fragment.appendChild(element);
    });
    selectors.timezoneDataList.innerHTML = '';
    selectors.timezoneDataList.appendChild(fragment);
  }

  function updateTimezonePickers() {
    timezonePickers.forEach((picker) => {
      picker.setOptions(timezoneOptions);
    });
  }

  function syncFormsFromState() {
    selectors.destinationName.value = state.destination.name;
    selectors.destinationTimeZone.value = state.destination.timeZone;
    selectors.destinationDate.value = state.destination.date;
    renderTravelerList();
  }

  function renderAll() {
    renderSummaries();
    renderTimeline();
  }

  function renderSummaries() {
    const destinationZoneValid = isValidZone(state.destination.timeZone);
    const destinationDateValid = Boolean(state.destination.date);

    if (!destinationZoneValid || !destinationDateValid) {
      selectors.destinationSummary.innerHTML = '<p class="empty-state">Provide a valid timezone and date for the destination to unlock insights.</p>';
    } else {
      const destDateTime = DateTime.fromISO(state.destination.date, { zone: state.destination.timeZone }).startOf('day');
      const nowInDest = DateTime.now().setZone(state.destination.timeZone);
      const meta = ensureZoneMeta(state.destination.timeZone);
      const solar = getSolarTimesForMoment(destDateTime.plus({ hours: 12 }), meta);
      const fmtTime = nowInDest.toFormat('cccc, dd LLL yyyy · HH:mm');
      const sunriseText = solar.sunrise ? solar.sunrise.toFormat('HH:mm') : '≈ 06:00';
      const sunsetText = solar.sunset ? solar.sunset.toFormat('HH:mm') : '≈ 18:00';
      const locationLabel = buildLocationLabel(meta, state.destination.name);

      selectors.destinationSummary.innerHTML = `
        <p><strong>${locationLabel}</strong></p>
        <p>Current local time: <strong>${fmtTime}</strong></p>
        <p>Daylight window: <strong>${sunriseText} – ${sunsetText}</strong> (${state.destination.timeZone})</p>
      `;
    }

    if (!state.travelers.length) {
      selectors.travelerSummary.innerHTML = '<p class="empty-state">Add travelers to compare schedules.</p>';
      return;
    }

    const destNow = DateTime.now().setZone(state.destination.timeZone);
    const travelerFragments = state.travelers.map((traveler) => {
      if (!traveler.timeZone || !isValidZone(traveler.timeZone)) {
        return `<p><strong>${traveler.name || 'Unnamed traveler'}</strong>: timezone missing or invalid.</p>`;
      }

      const travelerNow = destNow.setZone(traveler.timeZone);
      const diffMinutes = travelerNow.offset - destNow.offset;
      const diffHours = diffMinutes / 60;
      const sign = diffHours === 0 ? '' : diffHours > 0 ? '+' : '−';
      const absHours = Math.abs(diffHours);
      const diffLabel = diffHours === 0 ? 'same time' : `${sign}${absHours.toFixed(1)} h`;
      const overlap = computeOverlapWindow(traveler);

      return `
        <div>
          <p><strong>${traveler.name || 'Traveler'}</strong> · ${traveler.timeZone}</p>
          <p>Local time: <strong>${travelerNow.toFormat('ccc HH:mm')}</strong> (${diffLabel} vs destination)</p>
          <p>${overlap}</p>
        </div>
      `;
    });

    selectors.travelerSummary.innerHTML = travelerFragments.join('');
  }

  function computeOverlapWindow(traveler) {
    if (!isValidZone(state.destination.timeZone) || !isValidZone(traveler.timeZone) || !state.destination.date) {
      return 'Overlap unavailable.';
    }

    const destBase = DateTime.fromISO(state.destination.date, { zone: state.destination.timeZone }).startOf('day');
    const travelerBase = DateTime.fromISO(state.destination.date, { zone: traveler.timeZone }).startOf('day');

    if (!destBase.isValid || !travelerBase.isValid) {
      return 'Daylight overlap approximate only.';
    }

    const destMeta = ensureZoneMeta(state.destination.timeZone);
    const travelerMeta = ensureZoneMeta(traveler.timeZone);

    const destSolar = getSolarTimesForMoment(destBase.plus({ hours: 12 }), destMeta);
    const travelerSolar = getSolarTimesForMoment(travelerBase.plus({ hours: 12 }), travelerMeta);

    if (!destSolar.sunrise || !destSolar.sunset || !travelerSolar.sunrise || !travelerSolar.sunset) {
      return 'Daylight overlap approximate only.';
    }

    const destInterval = Interval.fromDateTimes(destSolar.sunrise, destSolar.sunset);
    const travelerInterval = Interval.fromDateTimes(
      travelerSolar.sunrise.setZone(state.destination.timeZone),
      travelerSolar.sunset.setZone(state.destination.timeZone),
    );

    const overlap = destInterval.intersection(travelerInterval);
    if (!overlap) {
      return 'No shared daylight on this date.';
    }

    const hours = overlap.length('hours');
    const startLabel = overlap.start.toFormat('HH:mm');
    const endLabel = overlap.end.toFormat('HH:mm');
    return `Shared daylight: <strong>${startLabel} – ${endLabel}</strong> (${hours.toFixed(1)} h in destination clock)`;
  }

  function renderTimeline() {
    selectors.timeline.innerHTML = '';

    if (!isValidZone(state.destination.timeZone) || !state.destination.date) {
      selectors.timeline.innerHTML = '<p class="empty-state" style="padding: 16px;">Timeline available once the destination timezone and date are set.</p>';
      selectors.timelineLegend.style.display = 'none';
      return;
    }

    const baseDate = DateTime.fromISO(state.destination.date, { zone: state.destination.timeZone }).startOf('day');
    if (!baseDate.isValid) {
      selectors.timeline.innerHTML = '<p class="empty-state" style="padding: 16px;">Timeline available once the destination timezone and date are set.</p>';
      selectors.timelineLegend.style.display = 'none';
      return;
    }

    const destMeta = ensureZoneMeta(state.destination.timeZone);
    const destWakeMap = buildWakeMap(baseDate);

    selectors.timeline.appendChild(createTimelineHeaderRow(baseDate));
    selectors.timeline.appendChild(createTimelineRow({
      label: state.destination.name || 'Destination',
      zone: state.destination.timeZone,
      baseDate,
      referenceWakeMap: destWakeMap,
      meta: destMeta,
      isDestination: true,
    }));

    state.travelers.forEach((traveler) => {
      selectors.timeline.appendChild(createTimelineRow({
        label: traveler.name || 'Traveler',
        zone: traveler.timeZone,
        baseDate,
        referenceWakeMap: destWakeMap,
        meta: isValidZone(traveler.timeZone) ? ensureZoneMeta(traveler.timeZone) : undefined,
        isDestination: false,
      }));
    });

    selectors.timelineLegend.style.display = 'flex';
  }

  function createTimelineHeaderRow(baseDate) {
    const row = document.createElement('div');
    row.className = 'timeline-row';
    const labelCell = document.createElement('div');
    labelCell.className = 'row-label';
    labelCell.innerHTML = '<strong>Hour (destination)</strong><span>(local)</span>';
    const hoursContainer = document.createElement('div');
    hoursContainer.className = 'timeline-hours';

    for (let hour = 0; hour < 24; hour += 1) {
      const time = baseDate.plus({ hours: hour });
      const cell = document.createElement('div');
      cell.className = 'hour-cell';
      cell.innerHTML = `
        <span class="hour-value">${time.toFormat('HH')}</span>
        <span class="dow-value">${time.toFormat('ccc')}</span>
      `;
      hoursContainer.appendChild(cell);
    }

    row.append(labelCell, hoursContainer);
    return row;
  }

  function createTimelineRow({ label, zone, baseDate, referenceWakeMap, meta, isDestination }) {
    const row = document.createElement('div');
    row.className = 'timeline-row';

    const labelCell = document.createElement('div');
    labelCell.className = 'row-label';
    const zoneSuffix = zone ? zone : 'Timezone missing';
    labelCell.innerHTML = `<strong>${label || '—'}</strong><span>${zoneSuffix}</span>`;

    const hoursContainer = document.createElement('div');
    hoursContainer.className = 'timeline-hours';

    for (let hour = 0; hour < 24; hour += 1) {
      const destinationMoment = baseDate.plus({ hours: hour });
      const instant = destinationMoment.toUTC();
      const hasValidZone = zone && isValidZone(zone);
      const localTime = hasValidZone ? instant.setZone(zone) : destinationMoment;

      const solar = hasValidZone ? getSolarTimesForMoment(localTime, meta) : {};
      const isSunlit = hasValidZone ? isDaytime(localTime, solar) : false;
      const isWaking = hasValidZone ? isWithinWindow(localTime, WAKE_WINDOW) : false;

      const prevLocalTime = hasValidZone ? localTime.minus({ hours: 1 }) : null;
      const prevSolar = hasValidZone && prevLocalTime ? getSolarTimesForMoment(prevLocalTime, meta) : {};
      const wasSunlit = hasValidZone && prevLocalTime ? isDaytime(prevLocalTime, prevSolar) : false;

      const cell = document.createElement('div');
      const classes = ['hour-cell'];

      if (hasValidZone) {
        classes.push(isWaking ? 'waking' : 'sleeping');
        if (!isDestination && referenceWakeMap && referenceWakeMap[hour] && isWaking) {
          classes.push('shared');
        }
      } else {
        classes.push('sleeping');
      }

      cell.className = classes.join(' ');
      cell.innerHTML = hasValidZone
        ? `
          <span class="hour-value">${localTime.toFormat('HH')}</span>
          <span class="dow-value">${localTime.toFormat('ccc')}</span>
        `
        : '<span class="hour-value">—</span>';

      if (isSunlit) {
        const sunStripe = document.createElement('span');
        sunStripe.className = 'sun-stripe';
        cell.appendChild(sunStripe);
      }

      if (hasValidZone && wasSunlit !== isSunlit) {
        const icon = document.createElement('span');
        icon.className = `transition-icon ${isSunlit ? 'transition-icon--sun' : 'transition-icon--moon'}`;
        icon.innerHTML = isSunlit ? '&#9728;' : '&#9790;';
        cell.appendChild(icon);
      }

      hoursContainer.appendChild(cell);
    }

    row.append(labelCell, hoursContainer);
    return row;
  }

  function buildWakeMap(baseDate) {
    return Array.from({ length: 24 }, (_, hour) => {
      const moment = baseDate.plus({ hours: hour });
      return isWithinWindow(moment, WAKE_WINDOW);
    });
  }

  function renderTravelerList() {
    selectors.travelerList.innerHTML = '';
    if (!state.travelers.length) {
      const placeholder = document.createElement('p');
      placeholder.className = 'empty-state';
      placeholder.textContent = 'No travelers yet — add your crew to compare.';
      selectors.travelerList.appendChild(placeholder);
      return;
    }

    const fragment = document.createDocumentFragment();
    state.travelers.forEach((traveler) => {
      const card = selectors.travelerTemplate.content.cloneNode(true);
      const article = card.querySelector('.traveler-card');
      const nameInput = article.querySelector('input[name="travelerName"]');
      const timezoneInput = article.querySelector('input[name="travelerTimeZone"]');
      const support = article.querySelector('.field__support');
      const removeButton = article.querySelector('[data-action="remove"]');

      nameInput.value = traveler.name;
      timezoneInput.value = traveler.timeZone;

      nameInput.addEventListener('input', (event) => {
        traveler.name = event.target.value.trim();
        renderAll();
      });

      timezoneInput.addEventListener('input', (event) => {
        traveler.timeZone = event.target.value.trim();
        validateZoneField(event.target, support);
        renderAll();
      });

      removeButton.addEventListener('click', () => {
        state.travelers = state.travelers.filter((item) => item.id !== traveler.id);
        renderTravelerList();
        renderAll();
      });

      ensureTimezonePicker(timezoneInput);
      fragment.appendChild(article);
      validateZoneField(timezoneInput, support);
    });

    selectors.travelerList.appendChild(fragment);
  }

  function getSolarTimesForMoment(moment, meta) {
    if (!moment || !moment.isValid) {
      return {};
    }

    const zone = moment.zoneName;
    const cacheKey = `${zone}|${moment.toISODate()}`;
    if (solarCache.has(cacheKey)) {
      return solarCache.get(cacheKey);
    }

    const dayStart = moment.startOf('day');
    let sunrise;
    let sunset;

    if (meta && meta.lat !== null && meta.lng !== null && !Number.isNaN(meta.lat) && !Number.isNaN(meta.lng)) {
      try {
        const times = SunCalc.getTimes(dayStart.toJSDate(), meta.lat, meta.lng);
        sunrise = DateTime.fromJSDate(times.sunrise, { zone: 'utc' }).setZone(zone);
        sunset = DateTime.fromJSDate(times.sunset, { zone: 'utc' }).setZone(zone);
        if (!sunrise.isValid || !sunset.isValid || sunset <= sunrise) {
          sunrise = dayStart.plus({ hours: 6 });
          sunset = dayStart.plus({ hours: 18 });
        }
      } catch (error) {
        sunrise = dayStart.plus({ hours: 6 });
        sunset = dayStart.plus({ hours: 18 });
      }
    } else {
      sunrise = dayStart.plus({ hours: 6 });
      sunset = dayStart.plus({ hours: 18 });
    }

    const result = { sunrise, sunset };
    solarCache.set(cacheKey, result);
    return result;
  }

  function isDaytime(moment, solar) {
    if (!moment || !moment.isValid || !solar) return false;
    if (!solar.sunrise || !solar.sunset) {
      const hour = moment.hour;
      return hour >= 6 && hour < 18;
    }
    return moment >= solar.sunrise && moment < solar.sunset;
  }

  function isWithinWindow(moment, window) {
    if (!moment || !moment.isValid || !window) {
      return false;
    }
    const hourValue = moment.hour + (moment.minute / 60);
    const start = typeof window.start === 'number' ? window.start : 0;
    const end = typeof window.end === 'number' ? window.end : 24;

    if (start <= end) {
      return hourValue >= start && hourValue <= end;
    }

    return hourValue >= start || hourValue <= end;
  }

  function buildLocationLabel(meta, fallbackName) {
    if (fallbackName && fallbackName.trim()) {
      return meta ? `${fallbackName} · ${meta.zoneName}` : `${fallbackName} · ${state.destination.timeZone}`;
    }
    if (!meta) {
      return state.destination.timeZone;
    }
    const parts = [meta.cityName, meta.countryName].filter(Boolean);
    return parts.length ? `${parts.join(', ')} · ${meta.zoneName}` : meta.zoneName;
  }

  function validateZoneField(input, support) {
    if (!input) return;
    const value = input.value.trim();
    if (!value) {
      input.classList.remove('invalid');
      if (support) support.textContent = '';
      return;
    }
    if (isValidZone(value)) {
      ensureZoneMeta(value);
      input.classList.remove('invalid');
      if (support) support.textContent = '';
    } else {
      input.classList.add('invalid');
      if (support) support.textContent = 'Timezone not recognised. Try typing a valid IANA timezone like Europe/London.';
    }
  }

  function isValidZone(zone) {
    if (!zone) return false;
    if (SUPPORTED_TIMEZONES) {
      return SUPPORTED_TIMEZONES.has(zone);
    }
    const test = DateTime.now().setZone(zone);
    return test.isValid;
  }

  function ensureZoneMeta(zone) {
    if (!zone || !isValidZone(zone)) {
      return timezoneMeta.get(zone);
    }
    if (timezoneMeta.has(zone)) {
      return timezoneMeta.get(zone);
    }
    const meta = {
      zoneName: zone,
      lat: null,
      lng: null,
      countryName: '',
      cityName: '',
      abbreviation: '',
      gmtOffset: 0,
    };
    timezoneMeta.set(zone, meta);
    if (timezoneOptionsLoaded) {
      timezoneOptions = buildTimezoneOptions();
      populateTimezoneOptions();
      updateTimezonePickers();
    }
    return meta;
  }

  function ensureTimezonePicker(input) {
    if (!input || input.dataset.comboAttached === 'true') {
      return;
    }
    const picker = new TimezonePicker(input);
    timezonePickers.add(picker);
    if (timezoneOptions.length) {
      picker.setOptions(timezoneOptions);
    }
  }

  function formatTimezoneLabel(meta) {
    if (!meta) return '';
    const locationParts = [];
    if (meta.cityName) locationParts.push(meta.cityName);
    if (meta.countryName && meta.countryName !== meta.cityName) {
      locationParts.push(meta.countryName);
    }
    const suffix = locationParts.length ? ` · ${locationParts.join(', ')}` : '';
    return `${meta.zoneName}${suffix}`;
  }

  function buildTimezoneSearch(meta) {
    if (!meta) return '';
    return [
      meta.zoneName,
      meta.cityName,
      meta.countryName,
      meta.abbreviation,
    ].filter(Boolean).join(' ').toLowerCase();
  }

  class TimezonePicker {
    constructor(input) {
      this.input = input;
      this.options = [];
      this.filtered = [];
      this.activeIndex = -1;
      this.suppress = false;

      this.input.dataset.comboAttached = 'true';
      this.wrapInput();
      this.bindEvents();
    }

    wrapInput() {
      const wrapper = document.createElement('div');
      wrapper.className = 'combo';
      this.wrapper = wrapper;

      const parent = this.input.parentNode;
      parent.insertBefore(wrapper, this.input);
      wrapper.appendChild(this.input);

      if (this.input.hasAttribute('list')) {
        this.input.removeAttribute('list');
      }

      const list = document.createElement('div');
      list.className = 'combo__list';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'Timezone suggestions');
      list.hidden = true;
      wrapper.appendChild(list);
      this.list = list;

      this.list.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });
    }

    bindEvents() {
      this.input.setAttribute('autocomplete', 'off');
      this.input.addEventListener('focus', this.handleFocus);
      this.input.addEventListener('input', this.handleInput);
      this.input.addEventListener('keydown', this.handleKeydown);
      this.input.addEventListener('blur', this.handleBlur);
    }

    setOptions(options) {
      this.options = Array.isArray(options) ? options.slice() : [];
      this.filter(this.input.value, { keepClosed: true });
    }

    handleFocus = () => {
      this.filter(this.input.value, { showDefault: true });
    };

    handleInput = (event) => {
      if (this.suppress) return;
      this.filter(event.target.value);
    };

    handleKeydown = (event) => {
      if (this.list.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        this.filter(this.input.value, { showDefault: true });
      }

      if (this.list.hidden) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.moveActive(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.moveActive(-1);
      } else if (event.key === 'Enter') {
        if (this.activeIndex >= 0) {
          event.preventDefault();
          this.select(this.activeIndex);
        }
      } else if (event.key === 'Escape') {
        this.hide();
      }
    };

    handleBlur = () => {
      window.setTimeout(() => this.hide(), 120);
    };

    filter(query, { keepClosed = false, showDefault = false } = {}) {
      if (!this.options.length) return;

      const normalized = (query || '').trim().toLowerCase();
      let results;
      if (normalized) {
        results = this.options.filter((option) => option.search.includes(normalized));
        if (!results.length && showDefault) {
          results = this.options.slice(0, 15);
        }
      } else if (showDefault) {
        results = this.options.slice(0, 15);
      } else {
        results = [];
      }

      this.filtered = results.slice(0, 15);
      this.activeIndex = -1;
      this.renderSuggestions();

      if (!keepClosed && this.filtered.length) {
        this.show();
      } else if (!this.filtered.length) {
        this.hide();
      }
    }

    renderSuggestions() {
      this.list.innerHTML = '';
      if (!this.filtered.length) return;

      const fragment = document.createDocumentFragment();
      this.filtered.forEach((option, index) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'combo__item';
        item.setAttribute('role', 'option');
        item.setAttribute('data-index', index);
        item.textContent = option.label;
        item.addEventListener('click', () => {
          this.select(index);
        });
        fragment.appendChild(item);
      });

      this.list.appendChild(fragment);
    }

    moveActive(delta) {
      if (!this.filtered.length) return;
      const count = this.filtered.length;
      const next = (this.activeIndex + delta + count) % count;
      this.activeIndex = next;
      this.highlightActive();
    }

    highlightActive() {
      const items = this.list.querySelectorAll('.combo__item');
      items.forEach((item, index) => {
        if (index === this.activeIndex) {
          item.classList.add('is-active');
          item.setAttribute('aria-selected', 'true');
          item.scrollIntoView({ block: 'nearest' });
        } else {
          item.classList.remove('is-active');
          item.setAttribute('aria-selected', 'false');
        }
      });
    }

    select(index) {
      if (!this.filtered[index]) return;
      const value = this.filtered[index].value;
      this.suppress = true;
      this.input.value = value;
      this.hide();
      this.suppress = false;
      this.input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    show() {
      this.list.hidden = false;
    }

    hide() {
      this.list.hidden = true;
      this.activeIndex = -1;
    }
  }
})();
