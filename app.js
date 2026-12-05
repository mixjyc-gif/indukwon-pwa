/*
 * 일광읍 대시보드 — app.js
 * - 기준 지역: 부산광역시 기장군 일광읍 (35.2639, 129.2323)
 * - 빌드 도구 없이 동작하는 순수 정적 PWA
 * - 문법 수준: ES2017 이하 (객체 전개, 옵셔널 체이닝, null 병합 연산자 사용 금지)
 * - 모든 API 키는 localStorage에만 저장하며 코드에 하드코딩하지 않는다.
 */
(function () {
  'use strict';

  /* =========================================================
   * 1. 상수 / 기본값
   * =======================================================*/
  var APP_VERSION = 'v1.1.0';
  /* 저장 키 이름은 이전 버전과 동일하게 유지한다.
     브라우저에 이미 저장된 API 키·설정·대화를 그대로 이어 쓰기 위해서다. */
  var STORAGE_SETTINGS = 'indukwon.settings.v1';
  var STORAGE_CHAT = 'indukwon.chat.v1';
  var STORAGE_ALERT_PREFIX = 'indukwon.alertSent.';

  /* 기준 지역: 부산광역시 기장군 일광읍
     - 좌표: 카카오맵 지오코딩 35.2639388886532, 129.232263335522 → 소수 4자리
     - 기상청 단기예보 격자: LCC 변환 결과 nx 101, ny 78
     - 에어코리아: sidoName '부산', 최근접 측정소 '기장읍'(기장초등학교 옥상) */
  var LOCATION = {
    name: '일광읍',
    label: '기장군 일광읍',
    full: '부산광역시 기장군 일광읍',
    lat: 35.2639,
    lon: 129.2323
  };

  var DEFAULT_SETTINGS = {
    dataKey: '',
    openaiKey: '',
    openaiModel: 'gpt-4o-mini',
    theme: 'auto',
    keywords: ['육아', '주거', '청년'],
    thresholds: { pm25: 36, pm10: 81, tempDiff: 10, pop: 60 },
    notifyEnabled: false
  };

  var NEWS_CATEGORIES = [
    { id: '주요', label: '주요', url: 'https://news.google.com/rss?hl=ko&gl=KR&ceid=KR:ko' },
    { id: '경제', label: '경제', url: 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ko&gl=KR&ceid=KR:ko' },
    { id: '기술', label: '기술', url: 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=ko&gl=KR&ceid=KR:ko' },
    { id: '세계', label: '세계', url: 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=ko&gl=KR&ceid=KR:ko' },
    { id: '스포츠', label: '스포츠', url: 'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=ko&gl=KR&ceid=KR:ko' }
  ];

  var WMO = {
    0: ['맑음', '☀️'], 1: ['대체로 맑음', '🌤️'], 2: ['부분적으로 흐림', '⛅'], 3: ['흐림', '☁️'],
    45: ['안개', '🌫️'], 48: ['안개', '🌫️'],
    51: ['약한 이슬비', '🌦️'], 53: ['이슬비', '🌦️'], 55: ['강한 이슬비', '🌧️'],
    56: ['어는 이슬비', '🌧️'], 57: ['어는 이슬비', '🌧️'],
    61: ['약한 비', '🌦️'], 63: ['비', '🌧️'], 65: ['강한 비', '🌧️'],
    66: ['어는 비', '🌧️'], 67: ['어는 비', '🌧️'],
    71: ['약한 눈', '🌨️'], 73: ['눈', '🌨️'], 75: ['강한 눈', '🌨️'], 77: ['눈알갱이', '🌨️'],
    80: ['소나기', '🌦️'], 81: ['소나기', '🌧️'], 82: ['강한 소나기', '⛈️'],
    85: ['눈 소나기', '🌨️'], 86: ['눈 소나기', '🌨️'],
    95: ['뇌우', '⛈️'], 96: ['뇌우·우박', '⛈️'], 99: ['뇌우·우박', '⛈️']
  };

  var PM25_LIMITS = [15, 35, 75];      /* 좋음 / 보통 / 나쁨 / 매우나쁨 (환경부 기준) */
  var PM10_LIMITS = [30, 80, 150];

  var QUICK_FALLBACK_NEWS = [];

  /* =========================================================
   * 2. 상태
   * =======================================================*/
  var state = {
    settings: null,
    view: 'home',
    weather: null,
    weatherError: '',
    news: { category: '주요', items: [], loading: false, error: '', loadedAt: 0 },
    gov: {
      all: [], query: '', field: '', keyword: '', loading: false, error: '',
      hasKey: false, loadedAt: 0, examples: false
    },
    chat: [],
    chatBusy: false,
    loadingWeather: false,
    newsFirstLoad: false,
    govFirstLoad: false,
    toastTimer: 0,
    installEvent: null
  };

  /* =========================================================
   * 3. 유틸
   * =======================================================*/
  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripTags(html) {
    var text = String(html === null || html === undefined ? '' : html);
    text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
    text = text.replace(/<[^>]*>/g, ' ');
    text = text.replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    return text.replace(/\s+/g, ' ').trim();
  }

  function clampText(text, max) {
    var s = String(text || '');
    if (s.length <= max) return s;
    return s.slice(0, max - 1) + '…';
  }

  function num(value, fallback) {
    var n = Number(value);
    if (isNaN(n) || value === null || value === '' || value === undefined) return fallback;
    return n;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function pad2(value) {
    return String(value).length < 2 ? '0' + value : String(value);
  }

  function dateKey(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function kstNow() {
    /* 기기 시간대와 무관하게 한국 표준시(KST, UTC+9)를 UTC 게터로 읽기 위한 Date */
    return new Date(Date.now() + 9 * 3600000);
  }

  function formatTimeLabel(iso) {
    if (!iso) return '';
    var parts = String(iso).split('T');
    if (parts.length < 2) return String(iso);
    return parts[1].slice(0, 5);
  }

  function formatDateLabel(dateStr) {
    if (!dateStr) return '';
    var parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var names = ['일', '월', '화', '수', '목', '금', '토'];
    return names[d.getDay()] + '요일';
  }

  function todayLabel() {
    var now = new Date();
    var names = ['일', '월', '화', '수', '목', '금', '토'];
    return now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 (' + names[now.getDay()] + ')';
  }

  function timeAgo(ts) {
    if (!ts) return '';
    var diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 30) return '방금 전';
    if (diff < 60) return diff + '초 전';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    return Math.floor(diff / 86400) + '일 전';
  }

  function showToast(message) {
    var el = byId('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () {
      el.hidden = true;
    }, 3200);
  }

  function setStatus(id, message, kind) {
    var el = byId(id);
    if (!el) return;
    el.textContent = message || '';
    el.className = 'status inline' + (kind ? ' ' + kind : '');
  }

  /* =========================================================
   * 4. 저장소 (localStorage)
   * =======================================================*/
  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      showToast('저장 공간을 사용할 수 없습니다. 시크릿 모드인지 확인해 주세요.');
      return false;
    }
  }

  function safeRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (err) {
      /* 무시 */
    }
  }

  function readJSON(key, fallback) {
    var raw = safeGet(key);
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object') return fallback;
      return parsed;
    } catch (err) {
      return fallback;
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function loadSettings() {
    var stored = readJSON(STORAGE_SETTINGS, {});
    var merged = Object.assign({}, DEFAULT_SETTINGS, isPlainObject(stored) ? stored : {});
    var th = isPlainObject(stored) && isPlainObject(stored.thresholds) ? stored.thresholds : {};
    merged.thresholds = Object.assign({}, DEFAULT_SETTINGS.thresholds, th);
    merged.keywords = Array.isArray(stored && stored.keywords) ?
      stored.keywords.filter(function (k) { return typeof k === 'string' && k.trim() !== ''; }) :
      DEFAULT_SETTINGS.keywords.slice();
    if (!merged.keywords.length) merged.keywords = DEFAULT_SETTINGS.keywords.slice();
    merged.thresholds.pm25 = num(merged.thresholds.pm25, DEFAULT_SETTINGS.thresholds.pm25);
    merged.thresholds.pm10 = num(merged.thresholds.pm10, DEFAULT_SETTINGS.thresholds.pm10);
    merged.thresholds.tempDiff = num(merged.thresholds.tempDiff, DEFAULT_SETTINGS.thresholds.tempDiff);
    merged.thresholds.pop = num(merged.thresholds.pop, DEFAULT_SETTINGS.thresholds.pop);
    merged.theme = ['auto', 'light', 'dark'].indexOf(merged.theme) >= 0 ? merged.theme : 'auto';
    merged.notifyEnabled = merged.notifyEnabled === true;
    merged.openaiKey = typeof merged.openaiKey === 'string' ? merged.openaiKey : '';
    merged.dataKey = typeof merged.dataKey === 'string' ? merged.dataKey : '';
    merged.openaiModel = typeof merged.openaiModel === 'string' && merged.openaiModel ? merged.openaiModel : DEFAULT_SETTINGS.openaiModel;
    return merged;
  }

  function saveSettings() {
    var payload = {
      dataKey: state.settings.dataKey,
      openaiKey: state.settings.openaiKey,
      openaiModel: state.settings.openaiModel,
      theme: state.settings.theme,
      keywords: state.settings.keywords,
      thresholds: state.settings.thresholds,
      notifyEnabled: state.settings.notifyEnabled
    };
    safeSet(STORAGE_SETTINGS, JSON.stringify(payload));
  }

  function maskKey(key) {
    if (!key) return '저장된 키 없음';
    var k = String(key);
    if (k.length <= 8) return '••••••';
    return k.slice(0, 4) + '••••••••' + k.slice(-4);
  }

  /* data.go.kr 인증키: '%' 포함(Encoding)이면 그대로, 아니면(Decoding) 인코딩 */
  function serviceKeyParam(rawKey) {
    var key = String(rawKey === null || rawKey === undefined ? '' : rawKey).trim();
    if (!key) return '';
    if (key.indexOf('%') >= 0) return key;
    return encodeURIComponent(key);
  }

  /* =========================================================
   * 5. 네트워크 유틸
   * =======================================================*/
  function fetchWithTimeout(url, options, timeoutMs) {
    var opts = options || {};
    var timeout = timeoutMs || 15000;
    if (typeof window.AbortController !== 'function') {
      return window.fetch(url, opts);
    }
    var controller = new window.AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, timeout);
    var merged = Object.assign({}, opts, { signal: controller.signal });
    return window.fetch(url, merged).then(function (res) {
      window.clearTimeout(timer);
      return res;
    }, function (err) {
      window.clearTimeout(timer);
      throw err;
    });
  }

  function errorDetailFromPayload(data) {
    if (!data || typeof data !== 'object') return '';
    /* data.go.kr 공통 오류 형식 */
    var envelope = data.OpenAPI_ServiceResponse || data;
    var header = envelope.cmmMsgHeader || null;
    if (header) {
      var text = header.returnAuthMsg || header.errMsg || '';
      if (header.returnReasonCode) text += ' (' + header.returnReasonCode + ')';
      return text;
    }
    if (typeof data.msg === 'string') return data.msg;
    if (typeof data.message === 'string') return data.message;
    if (typeof data.error_description === 'string') return data.error_description;
    if (typeof data.error === 'string') return data.error;
    if (data.error && typeof data.error.message === 'string') return data.error.message;
    return '';
  }

  function fetchJSON(url, options, timeoutMs) {
    return fetchWithTimeout(url, options, timeoutMs).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (err) {
          data = null;
        }
        if (!res.ok) {
          var detail = errorDetailFromPayload(data);
          var error = new Error('HTTP ' + res.status + (detail ? ' · ' + detail : ''));
          error.status = res.status;
          error.payload = data;
          throw error;
        }
        if (data === null) throw new Error('JSON 응답을 해석할 수 없습니다.');
        return data;
      });
    });
  }

  function fetchText(url, timeoutMs) {
    return fetchWithTimeout(url, {}, timeoutMs).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    });
  }

  /* =========================================================
   * 6. 미세먼지 등급
   * =======================================================*/
  function gradeOf(value, limits) {
    var v = Number(value);
    if (value === null || value === undefined || value === '' || isNaN(v)) {
      return { label: '정보없음', level: 0 };
    }
    if (v <= limits[0]) return { label: '좋음', level: 1 };
    if (v <= limits[1]) return { label: '보통', level: 2 };
    if (v <= limits[2]) return { label: '나쁨', level: 3 };
    return { label: '매우나쁨', level: 4 };
  }

  function weatherInfo(code) {
    var info = WMO[Number(code)];
    if (!info) return { desc: '정보 없음', icon: '🌡️' };
    return { desc: info[0], icon: info[1] };
  }

  /* =========================================================
   * 7. 위경도 → 기상청 격자(nx, ny) 변환 (Lambert Conformal Conic)
   * =======================================================*/
  function latLonToGrid(lat, lon) {
    var RE = 6371.00877;
    var GRID = 5.0;
    var SLAT1 = 30.0;
    var SLAT2 = 60.0;
    var OLON = 126.0;
    var OLAT = 38.0;
    var XO = 43;
    var YO = 136;
    var DEGRAD = Math.PI / 180.0;

    var re = RE / GRID;
    var slat1 = SLAT1 * DEGRAD;
    var slat2 = SLAT2 * DEGRAD;
    var olon = OLON * DEGRAD;
    var olat = OLAT * DEGRAD;

    var sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
    var sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sf = Math.pow(sf, sn) * Math.cos(slat1) / sn;
    var ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
    ro = re * sf / Math.pow(ro, sn);

    var ra = Math.tan(Math.PI * 0.25 + (lat * DEGRAD) * 0.5);
    ra = re * sf / Math.pow(ra, sn);
    var theta = lon * DEGRAD - olon;
    if (theta > Math.PI) theta -= 2.0 * Math.PI;
    if (theta < -Math.PI) theta += 2.0 * Math.PI;
    theta *= sn;

    var nx = Math.floor(ra * Math.sin(theta) + XO + 0.5);
    var ny = Math.floor(ro - ra * Math.cos(theta) + YO + 0.5);
    return { nx: nx, ny: ny };
  }

  /* =========================================================
   * 8. Open-Meteo (기본 소스, 키 불필요)
   * =======================================================*/
  function openMeteoUrls() {
    var base = 'https://api.open-meteo.com/v1/forecast?latitude=' + LOCATION.lat + '&longitude=' + LOCATION.lon;
    var forecast = base +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation_probability' +
      '&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FSeoul&forecast_days=7&past_days=0';
    var air = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + LOCATION.lat + '&longitude=' + LOCATION.lon +
      '&current=pm2_5,pm10,us_aqi' +
      '&hourly=pm2_5,pm10' +
      '&timezone=Asia%2FSeoul&forecast_days=2';
    return { forecast: forecast, air: air };
  }

  function normalizeOpenMeteo(forecast, air) {
    var cur = forecast.current || {};
    var h = forecast.hourly || {};
    var d = forecast.daily || {};
    var hTimes = Array.isArray(h.time) ? h.time : [];
    var nowHourKey = String(cur.time || '').slice(0, 13);

    var hourly = [];
    var startIndex = -1;
    var i;
    for (i = 0; i < hTimes.length; i += 1) {
      if (String(hTimes[i]).slice(0, 13) >= nowHourKey) { startIndex = i; break; }
    }
    if (startIndex < 0) startIndex = 0;

    for (i = startIndex; i < hTimes.length && hourly.length < 12; i += 1) {
      hourly.push({
        time: hTimes[i],
        temp: h.temperature_2m ? h.temperature_2m[i] : null,
        pop: h.precipitation_probability ? h.precipitation_probability[i] : null,
        code: h.weather_code ? h.weather_code[i] : null
      });
    }

    var daily = [];
    var dTimes = Array.isArray(d.time) ? d.time : [];
    for (i = 0; i < dTimes.length && daily.length < 7; i += 1) {
      daily.push({
        date: dTimes[i],
        code: d.weather_code ? d.weather_code[i] : null,
        max: d.temperature_2m_max ? d.temperature_2m_max[i] : null,
        min: d.temperature_2m_min ? d.temperature_2m_min[i] : null,
        pop: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null
      });
    }

    var aCur = air.current || {};
    var aH = air.hourly || {};
    var aTimes = Array.isArray(aH.time) ? aH.time : [];
    var airNowKey = String(aCur.time || '').slice(0, 13);
    var trend = [];
    var airIndex = -1;
    for (i = 0; i < aTimes.length; i += 1) {
      if (String(aTimes[i]).slice(0, 13) <= airNowKey) airIndex = i;
    }
    if (airIndex >= 0) {
      var from = Math.max(0, airIndex - 5);
      for (i = from; i <= airIndex; i += 1) {
        trend.push({
          time: aTimes[i],
          pm25: aH.pm2_5 ? aH.pm2_5[i] : null,
          pm10: aH.pm10 ? aH.pm10[i] : null
        });
      }
    }

    return {
      source: 'open-meteo',
      sourceLabel: 'Open-Meteo',
      updatedAt: new Date(),
      current: {
        time: cur.time || '',
        temp: cur.temperature_2m,
        feels: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        wind: cur.wind_speed_10m,
        pop: cur.precipitation_probability,
        code: cur.weather_code
      },
      hourly: hourly,
      daily: daily,
      air: {
        pm25: aCur.pm2_5,
        pm10: aCur.pm10,
        usAqi: aCur.us_aqi,
        station: 'Open-Meteo 모델',
        time: aCur.time || '',
        trend: trend,
        trendNote: '최근 6시간 (모델값)'
      }
    };
  }

  function loadOpenMeteo() {
    var urls = openMeteoUrls();
    return Promise.all([fetchJSON(urls.forecast, {}, 15000), fetchJSON(urls.air, {}, 15000)])
      .then(function (results) {
        return normalizeOpenMeteo(results[0], results[1]);
      });
  }

  /* =========================================================
   * 9. 기상청 단기예보 + 에어코리아 (data.go.kr 키가 있을 때)
   * =======================================================*/
  function kmaBaseDateTime() {
    var now = kstNow();
    var year = now.getUTCFullYear();
    var month = now.getUTCMonth();
    var day = now.getUTCDate();
    var hour = now.getUTCHours();
    var minute = now.getUTCMinutes();
    var bases = [23, 20, 17, 14, 11, 8, 5, 2];
    var chosen = null;
    var i;
    for (i = 0; i < bases.length; i += 1) {
      if (hour > bases[i] || (hour === bases[i] && minute >= 10)) {
        chosen = bases[i];
        break;
      }
    }
    var baseDate = new Date(Date.UTC(year, month, day));
    if (chosen === null) {
      chosen = 23;
      baseDate = new Date(Date.UTC(year, month, day) - 86400000);
    }
    return {
      baseDate: baseDate.getUTCFullYear() + pad2(baseDate.getUTCMonth() + 1) + pad2(baseDate.getUTCDate()),
      baseTime: pad2(chosen) + '00'
    };
  }

  function parseKmaItems(payload) {
    var response = payload ? payload.response : null;
    if (!response) throw new Error('기상청 응답 형식이 아닙니다.');
    var header = response.header || {};
    if (header.resultCode && String(header.resultCode) !== '00') {
      throw new Error('기상청 오류: ' + (header.resultMsg || header.resultCode));
    }
    var body = response.body || {};
    var items = body.items && body.items.item ? body.items.item : [];
    if (!Array.isArray(items) || !items.length) throw new Error('기상청 예보 항목이 비어 있습니다.');
    return items;
  }

  function kmaForecast(payload) {
    var items = parseKmaItems(payload);
    var byDateTime = {};
    var dayMap = {};
    items.forEach(function (row) {
      var key = row.fcstDate + 'T' + String(row.fcstTime).slice(0, 2);
      if (!byDateTime[key]) byDateTime[key] = {};
      byDateTime[key][row.category] = row.fcstValue;
      if (!dayMap[row.fcstDate]) dayMap[row.fcstDate] = {};
      if (row.category === 'TMX' || row.category === 'TMN') {
        dayMap[row.fcstDate][row.category] = num(row.fcstValue, null);
      }
    });

    var now = kstNow();
    var nowKey = now.getUTCFullYear() + pad2(now.getUTCMonth() + 1) + pad2(now.getUTCDate()) + 'T' + pad2(now.getUTCHours());
    var keys = Object.keys(byDateTime).sort();
    var nearest = null;
    keys.forEach(function (key) {
      if (key <= nowKey) nearest = key;
    });
    if (!nearest) nearest = keys[0];
    var curRaw = byDateTime[nearest] || {};

    var hourly = [];
    keys.forEach(function (key) {
      if (hourly.length >= 12) return;
      if (key < nowKey) return;
      var slot = byDateTime[key];
      var hh = key.slice(-2);
      var datePart = key.slice(0, 8);
      hourly.push({
        time: datePart.slice(0, 4) + '-' + datePart.slice(4, 6) + '-' + datePart.slice(6, 8) + 'T' + hh + ':00',
        temp: num(slot.TMP, null),
        pop: num(slot.POP, null),
        code: num(slot.PTY, 0) > 0 ? 61 : (num(slot.SKY, 1) === 1 ? 0 : (num(slot.SKY, 1) === 3 ? 2 : 3))
      });
    });

    var daily = Object.keys(dayMap).sort().slice(0, 7).map(function (date) {
      var slot = dayMap[date];
      var codes = [];
      Object.keys(byDateTime).forEach(function (key) {
        if (key.slice(0, 8) === date) codes.push(byDateTime[key]);
      });
      var popMax = null;
      var ptyMax = 0;
      var skyAvg = 0;
      var skyCount = 0;
      codes.forEach(function (slot2) {
        if (slot2.POP !== undefined) popMax = Math.max(popMax === null ? 0 : popMax, num(slot2.POP, 0));
        if (slot2.PTY !== undefined) ptyMax = Math.max(ptyMax, num(slot2.PTY, 0));
        if (slot2.SKY !== undefined) { skyAvg += num(slot2.SKY, 1); skyCount += 1; }
      });
      var code = 0;
      if (ptyMax > 0) code = 61;
      else if (skyCount > 0) {
        skyAvg = skyAvg / skyCount;
        code = skyAvg <= 1.5 ? 0 : (skyAvg <= 2.5 ? 2 : 3);
      }
      return {
        date: date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6, 8),
        code: code,
        max: slot.TMX === undefined ? null : slot.TMX,
        min: slot.TMN === undefined ? null : slot.TMN,
        pop: popMax
      };
    });

    return {
      current: {
        time: nearest ? nearest.slice(0, 4) + '-' + nearest.slice(4, 6) + '-' + nearest.slice(6, 8) + 'T' + nearest.slice(9) + ':00' : '',
        temp: num(curRaw.TMP, null),
        feels: num(curRaw.TMP, null),
        humidity: num(curRaw.REH, null),
        wind: num(curRaw.WSD, null),
        pop: num(curRaw.POP, null),
        code: num(curRaw.PTY, 0) > 0 ? 61 : (num(curRaw.SKY, 1) === 1 ? 0 : (num(curRaw.SKY, 1) === 3 ? 2 : 3))
      },
      hourly: hourly,
      daily: daily
    };
  }

  function loadKma(key) {
    var grid = latLonToGrid(LOCATION.lat, LOCATION.lon);
    var base = kmaBaseDateTime();
    var url = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst' +
      '?serviceKey=' + serviceKeyParam(key) +
      '&pageNo=1&numOfRows=1000&dataType=JSON' +
      '&base_date=' + base.baseDate + '&base_time=' + base.baseTime +
      '&nx=' + grid.nx + '&ny=' + grid.ny;
    return fetchJSON(url, {}, 20000).then(function (payload) {
      return kmaForecast(payload);
    });
  }

  function pickAirStation(items) {
    if (!Array.isArray(items) || !items.length) return null;
    /* 일광읍에는 자체 측정소가 없어 인접한 기장읍 측정소를 우선 사용한다.
       (부산 측정소: 기장읍, 용수리(정관), 좌동, 재송동 …) */
    var preferred = ['일광', '기장', '용수리', '좌동', '재송동', '광안동'];
    var i;
    var j;
    for (i = 0; i < preferred.length; i += 1) {
      for (j = 0; j < items.length; j += 1) {
        var name = String(items[j].stationName || '');
        if (name.indexOf(preferred[i]) >= 0) return items[j];
      }
    }
    for (j = 0; j < items.length; j += 1) {
      if (num(items[j].pm25Value, null) !== null || num(items[j].pm10Value, null) !== null) return items[j];
    }
    return items[0];
  }

  function loadAirKorea(key) {
    var url = 'https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getCtprvnRltmMesureDnsty' +
      '?serviceKey=' + serviceKeyParam(key) +
      '&returnType=json&numOfRows=100&pageNo=1&sidoName=' + encodeURIComponent('부산') + '&dataTerm=DAILY&ver=1.3';
    return fetchJSON(url, {}, 20000).then(function (payload) {
      var body = payload && payload.response ? payload.response.body : null;
      if (!body || !Array.isArray(body.items)) throw new Error('에어코리아 응답 형식이 아닙니다.');
      var station = pickAirStation(body.items);
      if (!station) throw new Error('에어코리아 측정소를 찾지 못했습니다.');
      var pm25 = num(station.pm25Value, null);
      var pm10 = num(station.pm10Value, null);
      return {
        pm25: pm25,
        pm10: pm10,
        station: String(station.stationName || '부산') + ' 측정소',
        time: station.dataTime || '',
        trend: [],
        trendNote: '에어코리아 실시간 측정값'
      };
    }).then(function (result) {
      return loadAirKoreaTrend(key, result).then(function (trend) {
        if (trend && trend.length) {
          result.trend = trend;
          result.trendNote = '최근 ' + trend.length + '시간 (에어코리아)';
        }
        return result;
      }, function () {
        return result;
      });
    });
  }

  function loadAirKoreaTrend(key, result) {
    var stationName = String(result.station || '').replace(/\s*측정소$/, '');
    if (!stationName) return Promise.resolve([]);
    var url = 'https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty' +
      '?serviceKey=' + serviceKeyParam(key) +
      '&returnType=json&numOfRows=12&pageNo=1&stationName=' + encodeURIComponent(stationName) +
      '&dataTerm=DAILY&ver=1.3';
    return fetchJSON(url, {}, 15000).then(function (payload) {
      var body = payload && payload.response ? payload.response.body : null;
      var items = body && Array.isArray(body.items) ? body.items : [];
      if (!items.length) return [];
      var rows = items.slice(0, 6).reverse();
      return rows.map(function (row) {
        var t = String(row.dataTime || '');
        return {
          time: t.replace(' ', 'T'),
          pm25: num(row.pm25Value, null),
          pm10: num(row.pm10Value, null)
        };
      });
    });
  }

  function loadKmaWeather(key) {
    return Promise.all([
      loadKma(key),
      loadAirKorea(key).catch(function (err) {
        return { pm25: null, pm10: null, station: '에어코리아 오류', time: '', trend: [], trendNote: err.message };
      })
    ]).then(function (results) {
      var forecast = results[0];
      var air = results[1];
      return {
        source: 'kma',
        sourceLabel: '기상청 단기예보',
        updatedAt: new Date(),
        current: forecast.current,
        hourly: forecast.hourly,
        daily: forecast.daily,
        air: air
      };
    });
  }

  /* =========================================================
   * 10. 날씨 로딩 / 렌더
   * =======================================================*/
  function refreshWeather() {
    if (state.loadingWeather) return Promise.resolve();
    state.loadingWeather = true;
    var btns = document.querySelectorAll('#refreshBtn');
    if (btns.length) btns[0].classList.add('spin');

    var key = state.settings.dataKey;
    var promise;
    if (key) {
      state.weatherError = '';
      promise = loadKmaWeather(key).catch(function (err) {
        state.weatherError = '공공데이터포털 호출 실패: ' + (err.message || '알 수 없는 오류');
        showToast('공공데이터포털 호출에 실패해 Open-Meteo 값으로 표시합니다.');
        return loadOpenMeteo().then(function (data) {
          data.fallbackReason = state.weatherError;
          return data;
        });
      });
    } else {
      promise = loadOpenMeteo();
    }

    return promise.then(function (data) {
      state.weather = data;
      state.loadingWeather = false;
      if (btns.length) btns[0].classList.remove('spin');
      renderWeather();
      renderAlerts();
    }).catch(function (err) {
      state.loadingWeather = false;
      if (btns.length) btns[0].classList.remove('spin');
      state.weatherError = err.message || '날씨를 불러오지 못했습니다.';
      renderWeatherError(state.weatherError);
      renderAlerts();
    });
  }

  function renderWeatherError(message) {
    var desc = byId('weatherDesc');
    if (desc) desc.textContent = '날씨를 불러오지 못했습니다';
    var updated = byId('weatherUpdated');
    if (updated) updated.textContent = message;
    var list = byId('hourlyList');
    if (list) list.innerHTML = '<p class="empty">' + escapeHtml(message) + '</p>';
    var daily = byId('dailyList');
    if (daily) daily.innerHTML = '<li class="empty">' + escapeHtml(message) + '</li>';
  }

  function renderWeather() {
    var w = state.weather;
    if (!w) return;
    var cur = w.current || {};
    var info = weatherInfo(cur.code);

    byId('weatherLocation').textContent = LOCATION.label + ' · 지금';
    byId('weatherTemp').textContent = (num(cur.temp, null) === null ? '--' : Math.round(cur.temp)) + '°';
    byId('weatherDesc').textContent = info.desc;
    byId('weatherIcon').textContent = info.icon;
    byId('weatherFeels').textContent = (num(cur.feels, null) === null ? '--' : Math.round(cur.feels)) + '°';
    byId('weatherHumidity').textContent = (num(cur.humidity, null) === null ? '--' : Math.round(cur.humidity)) + '%';
    byId('weatherWind').textContent = num(cur.wind, null) === null ? '--' : round1(cur.wind) + ' km/h';
    byId('weatherPop').textContent = num(cur.pop, null) === null ? '--' : Math.round(cur.pop) + '%';
    byId('weatherSource').textContent = w.sourceLabel || 'Open-Meteo';
    byId('weatherUpdated').textContent = '업데이트 ' + timeAgo(w.updatedAt && w.updatedAt.getTime ? w.updatedAt.getTime() : Date.now());

    var mode = byId('weatherModeInfo');
    if (mode) mode.textContent = w.source === 'kma' ? '기상청 단기예보 (data.go.kr 키 사용)' : 'Open-Meteo (키 없음)';

    renderAir(w.air || {});
    renderHourly(w.hourly || []);
    renderDaily(w.daily || []);
    var fb = byId('airFallbackBtn');
    if (fb) {
      fb.hidden = !w.fallbackReason;
      fb.textContent = 'Open-Meteo 값으로 보기';
    }
  }

  function renderAir(air) {
    var g25 = gradeOf(air.pm25, PM25_LIMITS);
    var g10 = gradeOf(air.pm10, PM10_LIMITS);

    var v25 = byId('pm25Value');
    v25.innerHTML = (num(air.pm25, null) === null ? '--' : Math.round(air.pm25)) + '<span class="unit">㎍/㎥</span>';
    var v10 = byId('pm10Value');
    v10.innerHTML = (num(air.pm10, null) === null ? '--' : Math.round(air.pm10)) + '<span class="unit">㎍/㎥</span>';

    var e25 = byId('pm25Grade');
    e25.textContent = g25.label;
    e25.className = 'grade g' + g25.level;
    var e10 = byId('pm10Grade');
    e10.textContent = g10.label;
    e10.className = 'grade g' + g10.level;

    byId('airStation').textContent = air.station || '측정소 —';
    byId('airUpdated').textContent = air.time ? ('측정 ' + String(air.time).replace('T', ' ').slice(5, 16)) : '업데이트 대기';

    renderAirTrend(air.trend || [], air.trendNote || '');
  }

  function renderAirTrend(trend, note) {
    var box = byId('airTrendChart');
    if (!box) return;
    if (!trend.length) {
      box.innerHTML = '<p class="empty">' + escapeHtml(note || '추세 데이터가 없습니다.') + '</p>';
      return;
    }
    var maxValue = 1;
    trend.forEach(function (row) {
      maxValue = Math.max(maxValue, num(row.pm25, 0), num(row.pm10, 0));
    });
    var html = '';
    trend.forEach(function (row, index) {
      var h25 = Math.max(3, Math.round((num(row.pm25, 0) / maxValue) * 52));
      var h10 = Math.max(3, Math.round((num(row.pm10, 0) / maxValue) * 52));
      html += '<div class="trend-col' + (index === trend.length - 1 ? ' is-now' : '') + '">' +
        '<div class="trend-bars">' +
        '<span class="trend-bar pm10" style="height:' + h10 + 'px" title="PM10 ' + escapeHtml(num(row.pm10, '-')) + '"></span>' +
        '<span class="trend-bar pm25" style="height:' + h25 + 'px" title="PM2.5 ' + escapeHtml(num(row.pm25, '-')) + '"></span>' +
        '</div>' +
        '<span class="trend-time">' + escapeHtml(formatTimeLabel(row.time)) + '</span>' +
        '</div>';
    });
    box.innerHTML = html;
    var legend = '<div class="trend-legend"><span><i class="legend-dot" style="background:#2f6bff"></i>PM2.5</span>' +
      '<span><i class="legend-dot" style="background:#7c93ff"></i>PM10</span>' +
      '<span>' + escapeHtml(note) + '</span></div>';
    box.innerHTML = html + legend;
  }

  function renderHourly(hourly) {
    var box = byId('hourlyList');
    if (!box) return;
    if (!hourly.length) {
      box.innerHTML = '<p class="empty">시간별 예보가 없습니다.</p>';
      return;
    }
    var html = '';
    hourly.forEach(function (row, index) {
      var info = weatherInfo(row.code);
      html += '<div class="hour-cell' + (index === 0 ? ' is-now' : '') + '">' +
        '<span class="hour-time">' + escapeHtml(index === 0 ? '지금' : formatTimeLabel(row.time)) + '</span>' +
        '<span class="hour-ico" aria-hidden="true">' + info.icon + '</span>' +
        '<span class="hour-temp">' + (num(row.temp, null) === null ? '-' : Math.round(row.temp)) + '°</span>' +
        '<span class="hour-pop">' + (num(row.pop, 0) > 0 ? Math.round(row.pop) + '%' : '') + '</span>' +
        '</div>';
    });
    box.innerHTML = html;
  }

  function renderDaily(daily) {
    var list = byId('dailyList');
    if (!list) return;
    if (!daily.length) {
      list.innerHTML = '<li class="empty">주간 예보가 없습니다.</li>';
      return;
    }
    var minAll = null;
    var maxAll = null;
    daily.forEach(function (row) {
      if (num(row.min, null) !== null) minAll = minAll === null ? row.min : Math.min(minAll, row.min);
      if (num(row.max, null) !== null) maxAll = maxAll === null ? row.max : Math.max(maxAll, row.max);
    });
    var span = (maxAll === null || minAll === null || maxAll === minAll) ? 1 : (maxAll - minAll);

    var html = '';
    daily.forEach(function (row, index) {
      var info = weatherInfo(row.code);
      var hasTemp = num(row.max, null) !== null && num(row.min, null) !== null && minAll !== null;
      var left = hasTemp ? Math.round(((row.min - minAll) / span) * 100) : 0;
      var width = hasTemp ? Math.max(8, Math.round(((row.max - row.min) / span) * 100)) : 0;
      html += '<li class="daily-row">' +
        '<span class="daily-day">' + escapeHtml(index === 0 ? '오늘' : formatDateLabel(row.date)) + '</span>' +
        '<span class="daily-ico" aria-hidden="true">' + info.icon + '</span>' +
        '<span class="daily-bar"><span style="left:' + left + '%;width:' + width + '%"></span></span>' +
        '<span class="daily-temp">' +
        (num(row.min, null) === null ? '-' : '<span class="min">' + Math.round(row.min) + '°</span>') +
        (num(row.max, null) === null ? '-' : Math.round(row.max) + '°') +
        (num(row.pop, 0) > 0 ? ' <span class="daily-pop">' + Math.round(row.pop) + '%</span>' : '') +
        '</span>' +
        '</li>';
    });
    list.innerHTML = html;
  }

  /* =========================================================
   * 11. 알림 (배지 + Service Worker 알림)
   * =======================================================*/
  function computeAlerts() {
    var w = state.weather;
    if (!w) return [];
    var th = state.settings.thresholds;
    var alerts = [];
    var air = w.air || {};

    if (num(air.pm25, null) !== null && air.pm25 >= th.pm25) {
      alerts.push({ id: 'pm25', text: '초미세먼지 ' + Math.round(air.pm25) + '㎍/㎥ (' + gradeOf(air.pm25, PM25_LIMITS).label + ') — 기준 ' + th.pm25 + ' 초과' });
    }
    if (num(air.pm10, null) !== null && air.pm10 >= th.pm10) {
      alerts.push({ id: 'pm10', text: '미세먼지 ' + Math.round(air.pm10) + '㎍/㎥ (' + gradeOf(air.pm10, PM10_LIMITS).label + ') — 기준 ' + th.pm10 + ' 초과' });
    }
    var today = (w.daily && w.daily.length) ? w.daily[0] : null;
    if (today && num(today.max, null) !== null && num(today.min, null) !== null) {
      var diff = today.max - today.min;
      if (diff >= th.tempDiff) {
        alerts.push({ id: 'tempDiff', text: '일교차 ' + round1(diff) + '°C — 기준 ' + th.tempDiff + '°C 이상' });
      }
    }
    if (today && num(today.pop, null) !== null && today.pop >= th.pop) {
      alerts.push({ id: 'pop', text: '강수확률 ' + Math.round(today.pop) + '% — 기준 ' + th.pop + '% 이상' });
    }
    return alerts;
  }

  function renderAlerts() {
    var bar = byId('alertBar');
    if (!bar) return;
    var alerts = computeAlerts();
    if (!alerts.length) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    var html = '<span class="alert-title">오늘의 주의</span><ul>';
    alerts.forEach(function (alert) {
      html += '<li>' + escapeHtml(alert.text) + '</li>';
    });
    html += '</ul>';
    bar.innerHTML = html;
    bar.hidden = false;
    maybeNotify(alerts);
  }

  function notifySupported() {
    return typeof window.Notification === 'function' && 'serviceWorker' in navigator;
  }

  function maybeNotify(alerts) {
    if (!state.settings.notifyEnabled) return;
    if (!notifySupported() || window.Notification.permission !== 'granted') return;
    var today = dateKey();
    var fresh = alerts.filter(function (alert) {
      return safeGet(STORAGE_ALERT_PREFIX + today + '.' + alert.id) !== '1';
    });
    if (!fresh.length) return;

    var body = fresh.map(function (alert) { return alert.text; }).join(' / ');
    var title = '일광읍 대시보드 · 오늘의 주의';
    var options = {
      body: body,
      icon: 'icon.svg',
      badge: 'icon.svg',
      tag: 'indukwon-' + today,
      renotify: false,
      data: { url: './' }
    };

    var send = function (registration) {
      if (!registration) return Promise.reject(new Error('no registration'));
      return registration.showNotification(title, options);
    };

    navigator.serviceWorker.ready.then(function (registration) {
      return send(registration);
    }).then(function () {
      fresh.forEach(function (alert) {
        safeSet(STORAGE_ALERT_PREFIX + today + '.' + alert.id, '1');
      });
    }).catch(function () {
      /* 알림 실패는 화면 배지로 대체된다. 발송 기록도 남기지 않는다. */
    });
  }

  var notifyBound = false;

  function setupNotifications() {
    var btn = byId('notifyEnableBtn');
    var status = byId('notifyStatus');
    if (!btn || !status) return;

    var sync = function () {
      var granted = notifySupported() && window.Notification.permission === 'granted';
      if (!notifySupported()) {
        status.textContent = '이 브라우저는 알림을 지원하지 않습니다.';
        btn.textContent = '알림 켜기';
        btn.disabled = true;
        return;
      }
      if (granted && state.settings.notifyEnabled) {
        status.textContent = '알림이 켜져 있습니다. (하루 1회)';
        btn.textContent = '알림 끄기';
      } else if (granted) {
        status.textContent = '브라우저 권한은 허용됨 · 앱 알림이 꺼져 있습니다.';
        btn.textContent = '알림 켜기';
      } else if (window.Notification.permission === 'denied') {
        status.textContent = '브라우저에서 알림이 차단되었습니다. 사이트 설정에서 허용해 주세요.';
        btn.textContent = '알림 켜기';
      } else {
        status.textContent = '알림이 꺼져 있습니다.';
        btn.textContent = '알림 켜기';
      }
      btn.disabled = false;
    };

    if (!notifyBound) {
      notifyBound = true;
      btn.addEventListener('click', function () {
        if (!notifySupported()) {
          showToast('이 브라우저는 알림을 지원하지 않습니다.');
          return;
        }
        if (state.settings.notifyEnabled) {
          state.settings.notifyEnabled = false;
          saveSettings();
          sync();
          showToast('알림을 껐습니다.');
          return;
        }
        var enable = function () {
          state.settings.notifyEnabled = true;
          saveSettings();
          sync();
          showToast('알림을 켰습니다. 기준을 넘으면 하루 한 번 알려드립니다.');
          renderAlerts();
        };
        if (window.Notification.permission === 'granted') {
          enable();
          return;
        }
        window.Notification.requestPermission().then(function (permission) {
          if (permission === 'granted') enable();
          else {
            sync();
            showToast('알림 권한이 허용되지 않았습니다.');
          }
        }).catch(function () {
          sync();
          showToast('알림 권한 요청에 실패했습니다.');
        });
      });
    }

    sync();
  }

  /* =========================================================
   * 12. 뉴스
   * =======================================================*/
  function findCategory(id) {
    var found = NEWS_CATEGORIES[0];
    NEWS_CATEGORIES.forEach(function (cat) {
      if (cat.id === id) found = cat;
    });
    return found;
  }

  function sourceFromTitle(title) {
    var text = String(title || '');
    var index = text.lastIndexOf(' - ');
    if (index > 4 && text.length - index < 30) {
      return { title: text.slice(0, index), source: text.slice(index + 3) };
    }
    return { title: text, source: '' };
  }

  function mapRss2Json(json) {
    if (!json || json.status !== 'ok' || !Array.isArray(json.items)) {
      throw new Error('rss2json 응답이 올바르지 않습니다.');
    }
    return json.items.map(function (item) {
      var t = sourceFromTitle(item.title);
      return {
        title: t.title,
        link: item.link,
        source: item.author || t.source || 'Google 뉴스',
        date: item.pubDate || '',
        summary: clampText(stripTags(item.description || ''), 160),
        thumb: item.thumbnail || ''
      };
    }).filter(function (item) { return item.title && item.link; });
  }

  function parseRssXml(text) {
    if (!text || text.indexOf('<') < 0) throw new Error('XML 응답이 비어 있습니다.');
    var doc = new window.DOMParser().parseFromString(text, 'application/xml');
    var errors = doc.getElementsByTagName('parsererror');
    if (errors && errors.length) throw new Error('RSS XML 파싱 오류');
    var nodes = doc.getElementsByTagName('item');
    var items = [];
    var i;
    for (i = 0; i < nodes.length && items.length < 20; i += 1) {
      var node = nodes[i];
      var title = textOf(node, 'title');
      var link = textOf(node, 'link');
      var pub = textOf(node, 'pubDate');
      var source = textOf(node, 'source');
      if (!link) {
        var linkNode = node.getElementsByTagName('link')[0];
        if (linkNode && linkNode.getAttribute) link = linkNode.getAttribute('href') || linkNode.textContent;
      }
      var t = sourceFromTitle(title);
      var desc = textOf(node, 'description');
      items.push({
        title: t.title,
        link: link,
        source: source || t.source || 'Google 뉴스',
        date: pub,
        summary: clampText(stripTags(desc), 160),
        thumb: ''
      });
    }
    items = items.filter(function (item) { return item.title && item.link; });
    if (!items.length) throw new Error('RSS 항목이 없습니다.');
    return items;
  }

  function textOf(node, tag) {
    var el = node.getElementsByTagName(tag)[0];
    if (!el) return '';
    return el.textContent || '';
  }

  function requestRss2Json(feedUrl) {
    var url = 'https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(feedUrl) + '&count=20';
    return fetchJSON(url, {}, 15000).then(mapRss2Json);
  }

  function requestRssViaProxies(feedUrl) {
    var proxies = [
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(feedUrl),
      'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(feedUrl),
      'https://api.allorigins.win/get?url=' + encodeURIComponent(feedUrl)
    ];
    var index = 0;
    var lastError = null;

    function attempt() {
      if (index >= proxies.length) {
        return Promise.reject(lastError || new Error('모든 프록시가 실패했습니다.'));
      }
      var url = proxies[index];
      index += 1;
      return fetchText(url, 15000).then(function (text) {
        if (url.indexOf('/get?url=') >= 0) {
          var data = JSON.parse(text);
          text = data && data.contents ? data.contents : '';
        }
        return parseRssXml(text);
      }).catch(function (err) {
        lastError = err;
        return attempt();
      });
    }

    return attempt();
  }

  function loadNews(category, options) {
    var opts = options || {};
    var cat = findCategory(category || state.news.category);
    if (state.news.loading && !opts.force) return Promise.resolve();
    state.news.loading = true;
    state.news.category = cat.id;
    state.news.error = '';
    renderNewsStatus('뉴스를 불러오는 중…');
    renderNewsTabs();

    return requestRss2Json(cat.url)
      .catch(function (firstError) {
        return requestRssViaProxies(cat.url).catch(function (proxyError) {
          throw new Error((firstError.message || 'rss2json 실패') + ' / ' + (proxyError.message || '프록시 실패'));
        });
      })
      .then(function (items) {
        state.news.items = items;
        state.news.loadedAt = Date.now();
        state.news.loading = false;
        state.news.error = '';
        renderNews();
        renderHomeNews();
      })
      .catch(function (err) {
        state.news.loading = false;
        state.news.items = [];
        state.news.error = err.message || '뉴스를 불러오지 못했습니다.';
        renderNews();
        renderHomeNews();
      });
  }

  function renderNewsStatus(message, kind) {
    var el = byId('newsStatus');
    if (!el) return;
    el.textContent = message;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function renderNewsTabs() {
    var tabs = document.querySelectorAll('#newsTabs .tab');
    var i;
    for (i = 0; i < tabs.length; i += 1) {
      var active = tabs[i].getAttribute('data-cat') === state.news.category;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    var heading = byId('newsHeading');
    if (heading) heading.textContent = state.news.category + ' 뉴스';
  }

  function renderNews() {
    var list = byId('newsList');
    if (!list) return;
    if (state.news.loading) {
      renderNewsStatus('뉴스를 불러오는 중…');
      return;
    }
    if (state.news.error) {
      renderNewsStatus('뉴스를 불러오지 못했습니다: ' + state.news.error, 'error');
      list.innerHTML = '<li class="empty">잠시 후 “새로고침”을 눌러 다시 시도해 주세요.</li>';
      return;
    }
    if (!state.news.items.length) {
      renderNewsStatus('표시할 뉴스가 없습니다.');
      list.innerHTML = '';
      return;
    }
    renderNewsStatus(state.news.items.length + '건 · ' + timeAgo(state.news.loadedAt) + ' 업데이트');
    var html = '';
    state.news.items.forEach(function (item) {
      html += '<li><a class="news-item" href="' + escapeHtml(item.link) + '" target="_blank" rel="noopener noreferrer">' +
        (item.thumb ? '<img class="news-thumb" src="' + escapeHtml(item.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') +
        '<div class="news-body">' +
        '<div class="news-title">' + escapeHtml(item.title) + '</div>' +
        '<div class="news-meta"><span class="src">' + escapeHtml(item.source) + '</span>' +
        (item.date ? '<span>' + escapeHtml(String(item.date).slice(0, 16)) + '</span>' : '') +
        '</div>' +
        (item.summary ? '<div class="news-meta"><span>' + escapeHtml(clampText(item.summary, 90)) + '</span></div>' : '') +
        '</div>' +
        '</a></li>';
    });
    list.innerHTML = html;
  }

  function renderHomeNews() {
    var list = byId('homeNewsList');
    var empty = byId('homeNewsEmpty');
    if (!list) return;
    if (state.news.error || !state.news.items.length) {
      list.innerHTML = '<li class="empty">' + (state.news.error ? '뉴스를 불러오지 못했습니다.' : '불러오는 중…') + '</li>';
      if (empty) empty.hidden = !state.news.error;
      return;
    }
    if (empty) empty.hidden = true;
    var html = '';
    state.news.items.slice(0, 5).forEach(function (item) {
      html += '<li><a href="' + escapeHtml(item.link) + '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(clampText(item.title, 80)) +
        '<span class="news-src">' + escapeHtml(item.source) + '</span></a></li>';
    });
    list.innerHTML = html;
  }

  /* =========================================================
   * 13. 정부지원사업 (보조금24)
   * =======================================================*/
  var GOV_FIELDS = ['생활안정', '보육·교육', '고용·창업', '주거·자립', '보건·의료', '문화·여가', '농림·수산', '기타'];

  var GOV_EXAMPLES = [
    {
      id: 'example-1',
      title: '청년월세 한시 특별지원 (예시)',
      org: '국토교통부',
      field: '주거·자립',
      summary: '무주택 청년에게 월세를 매달 지원하는 사업입니다. 실제 신청 전 공고문을 확인하세요.',
      target: '만 19~34세 무주택 청년',
      deadline: '예시 데이터',
      url: 'https://www.gov.kr/',
      example: true
    },
    {
      id: 'example-2',
      title: '아이돌봄서비스 지원 (예시)',
      org: '여성가족부',
      field: '보육·교육',
      summary: '맞벌이 가정의 자녀 돌봄을 시간제로 지원합니다. 소득 기준에 따라 본인부담금이 달라집니다.',
      target: '만 12세 이하 자녀를 둔 가정',
      deadline: '예시 데이터',
      url: 'https://www.gov.kr/',
      example: true
    },
    {
      id: 'example-3',
      title: '청년도약계좌 (예시)',
      org: '금융위원회',
      field: '생활안정',
      summary: '청년의 중장기 자산 형성을 돕는 적금 상품입니다. 정부 기여금이 함께 적립됩니다.',
      target: '만 19~34세 청년',
      deadline: '예시 데이터',
      url: 'https://www.gov.kr/',
      example: true
    }
  ];

  function pickField(row, keys) {
    var i;
    for (i = 0; i < keys.length; i += 1) {
      var value = row[keys[i]];
      if (value !== undefined && value !== null && String(value).trim() !== '') return value;
    }
    return '';
  }

  function normalizeGovRow(row) {
    var url = String(pickField(row, ['상세조회URL', '온라인신청사이트URL']) || '');
    var id = String(pickField(row, ['서비스ID', 'SVC_ID', 'svcId']) || '');
    if (!id && !url) id = 'gov-' + Math.random().toString(36).slice(2, 9);
    if (!url && id) url = 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/' + encodeURIComponent(id);
    return {
      id: id,
      title: String(pickField(row, ['서비스명', '서비스명칭']) || '지원사업'),
      org: String(pickField(row, ['소관기관명', '부서명']) || ''),
      field: String(pickField(row, ['서비스분야']) || ''),
      summary: String(pickField(row, ['서비스목적요약', '지원내용']) || ''),
      target: String(pickField(row, ['지원대상']) || ''),
      type: String(pickField(row, ['지원유형']) || ''),
      deadline: String(pickField(row, ['신청기한']) || ''),
      tel: String(pickField(row, ['문의처전화번호', '전화문의']) || ''),
      url: url,
      example: false
    };
  }

  function fetchGovPage(key, page) {
    var url = 'https://api.odcloud.kr/api/gov24/v3/serviceList?page=' + page +
      '&perPage=100&returnType=JSON&serviceKey=' + serviceKeyParam(key);
    return fetchJSON(url, {}, 20000).then(function (payload) {
      if (!payload || typeof payload !== 'object') throw new Error('응답 형식 오류');
      if (typeof payload.code === 'number' && payload.code !== 0) {
        throw new Error(payload.msg || ('오류 코드 ' + payload.code));
      }
      if (!Array.isArray(payload.data)) throw new Error('응답에 data 배열이 없습니다.');
      return payload;
    });
  }

  function loadGov(options) {
    var opts = options || {};
    if (state.gov.loading && !opts.force) return Promise.resolve();
    state.gov.loading = true;
    state.gov.error = '';
    var key = state.settings.dataKey;
    state.gov.hasKey = !!key;

    if (!key) {
      state.gov.loading = false;
      state.gov.examples = true;
      state.gov.all = GOV_EXAMPLES.slice();
      renderGov();
      renderHomeGov();
      return Promise.resolve();
    }

    state.gov.examples = false;
    renderGovStatus('지원사업을 불러오는 중…');
    var jobs = [1, 2, 3].map(function (page) {
      return fetchGovPage(key, page).catch(function (err) {
        if (page === 1) throw err;
        return { data: [] };
      });
    });

    return Promise.all(jobs).then(function (pages) {
      var rows = [];
      pages.forEach(function (page) {
        if (Array.isArray(page.data)) rows = rows.concat(page.data);
      });
      var seen = {};
      var items = [];
      rows.forEach(function (row) {
        var item = normalizeGovRow(row);
        if (!item.title || item.title === '지원사업') return;
        if (seen[item.id]) return;
        seen[item.id] = true;
        items.push(item);
      });
      state.gov.all = items;
      state.gov.loading = false;
      state.gov.loadedAt = Date.now();
      state.gov.error = '';
      renderGov();
      renderHomeGov();
    }).catch(function (err) {
      state.gov.loading = false;
      state.gov.all = [];
      state.gov.error = err.message || '지원사업을 불러오지 못했습니다.';
      renderGov();
      renderHomeGov();
    });
  }

  function matchesNeedle(item, needle) {
    var q = String(needle || '').toLowerCase();
    if (!q) return true;
    var hay = [item.title, item.summary, item.target, item.field, item.org, item.type].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function filteredGov(items) {
    var g = state.gov;
    var query = g.query.trim();
    return items.filter(function (item) {
      if (g.field && String(item.field).indexOf(g.field) < 0) return false;
      if (g.keyword && !matchesNeedle(item, g.keyword)) return false;
      if (query && !matchesNeedle(item, query)) return false;
      return true;
    });
  }

  function renderGovStatus(message, kind) {
    var el = byId('govStatus');
    if (!el) return;
    el.textContent = message;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function renderGov() {
    var g = state.gov;
    var setup = byId('govSetup');
    if (setup) setup.hidden = g.hasKey;

    renderGovFields();
    renderGovChips();

    var countEl = byId('govCount');
    var list = byId('govList');
    if (!list) return;

    if (g.loading) {
      renderGovStatus('지원사업을 불러오는 중…');
      if (countEl) countEl.textContent = '';
      return;
    }
    if (g.error) {
      renderGovStatus('불러오지 못했습니다: ' + g.error, 'error');
      var msg = String(g.error).indexOf('인증키') >= 0 || String(g.error).indexOf('401') >= 0 ?
        '인증키를 확인해 주세요. 설정에서 공공데이터포털 인증키(Encoding/Decoding 모두 가능)를 다시 저장해 보세요.' :
        '잠시 후 새로고침을 눌러 주세요.';
      list.innerHTML = '<li class="gov-item"><p class="gov-summary">' + escapeHtml(msg) + '</p></li>';
      if (countEl) countEl.textContent = '';
      return;
    }

    var items = filteredGov(g.all);
    if (countEl) {
      countEl.textContent = g.examples ? '예시 ' + items.length + '건' : items.length + '건 / 불러온 ' + g.all.length + '건';
    }
    if (g.examples) {
      renderGovStatus('인증키가 없어 예시 카드를 표시합니다. 실제 데이터가 아닙니다.');
    } else {
      renderGovStatus('공공데이터포털에서 최근 300건을 불러와 필터링했습니다. ' + timeAgo(g.loadedAt));
    }

    if (!items.length) {
      list.innerHTML = '<li class="gov-item"><p class="gov-summary">조건에 맞는 지원사업이 없습니다. 검색어나 필터를 바꿔 보세요.</p></li>';
      return;
    }

    var html = '';
    items.slice(0, 60).forEach(function (item) {
      html += '<li class="gov-item">' +
        '<p class="gov-title">' + escapeHtml(item.title) + '</p>' +
        (item.org ? '<p class="gov-org">' + escapeHtml(item.org) + '</p>' : '') +
        (item.summary ? '<p class="gov-summary">' + escapeHtml(clampText(stripTags(item.summary), 140)) + '</p>' : '') +
        '<div class="gov-tags">' +
        (item.field ? '<span class="tag">' + escapeHtml(item.field) + '</span>' : '') +
        (item.target ? '<span class="tag">' + escapeHtml(clampText(stripTags(item.target), 28)) + '</span>' : '') +
        (item.example ? '<span class="tag" style="color:var(--warn)">예시</span>' : '') +
        '</div>' +
        '<div class="gov-foot">' +
        '<span class="deadline">' + escapeHtml(item.deadline ? '신청기한: ' + clampText(stripTags(item.deadline), 40) : '') + '</span>' +
        '<a class="link-btn" href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">자세히</a>' +
        '</div>' +
        '</li>';
    });
    list.innerHTML = html;
  }

  function renderGovFields() {
    var select = byId('govFieldSelect');
    if (!select) return;
    var fields = {};
    state.gov.all.forEach(function (item) {
      if (item.field) fields[item.field] = true;
    });
    var names = Object.keys(fields);
    if (!names.length) names = GOV_FIELDS.slice();
    var current = state.gov.field;
    var html = '<option value="">전체 분야</option>';
    names.sort().forEach(function (name) {
      html += '<option value="' + escapeHtml(name) + '"' + (name === current ? ' selected' : '') + '>' + escapeHtml(name) + '</option>';
    });
    select.innerHTML = html;
    select.value = current;
  }

  function renderGovChips() {
    var box = byId('govKeywordChips');
    if (!box) return;
    var keywords = state.settings.keywords;
    var html = '<button class="chip' + (state.gov.keyword === '' ? ' is-on' : '') + '" type="button" data-keyword="">전체</button>';
    keywords.forEach(function (kw) {
      html += '<button class="chip' + (state.gov.keyword === kw ? ' is-on' : '') + '" type="button" data-keyword="' + escapeHtml(kw) + '">' + escapeHtml(kw) + '</button>';
    });
    box.innerHTML = html;
  }

  function renderHomeGov() {
    var list = byId('homeGovList');
    var empty = byId('homeGovEmpty');
    if (!list) return;
    var g = state.gov;
    if (!g.all.length) {
      list.innerHTML = '<li class="empty">' + (g.error ? '지원사업을 불러오지 못했습니다.' : '불러오는 중…') + '</li>';
      if (empty) empty.hidden = true;
      return;
    }
    var matched = g.examples ? g.all : g.all.filter(function (item) {
      var hit = false;
      state.settings.keywords.forEach(function (kw) {
        if (matchesNeedle(item, kw)) hit = true;
      });
      return hit;
    });
    if (!matched.length) matched = g.all;
    if (empty) empty.hidden = true;
    var html = '';
    matched.slice(0, 3).forEach(function (item) {
      html += '<li><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="t">' + escapeHtml(clampText(item.title, 60)) + '</span>' +
        '<span class="o">' + escapeHtml(item.org || item.field || '') + (item.example ? ' · 예시' : '') + '</span></a></li>';
    });
    list.innerHTML = html;
  }

  /* =========================================================
   * 14. AI 비서 (OpenAI)
   * =======================================================*/
  function buildSystemPrompt() {
    var lines = [];
    var kmaGrid = latLonToGrid(LOCATION.lat, LOCATION.lon);
    lines.push('너는 ' + LOCATION.full + '에 사는 사용자의 생활 비서다. 오늘은 ' + todayLabel() + '이다.');
    lines.push('[지역] 기준 지역은 ' + LOCATION.full + '(기상청 격자 nx ' + kmaGrid.nx + ', ny ' + kmaGrid.ny + ' / 에어코리아 sidoName 부산, 기장읍 측정소)이다. 지역을 말할 때는 부산·기장 맥락을 우선한다.');
    lines.push('아래는 지금 앱에 표시된 실제 데이터다. 모르는 값은 "--"로 표시되어 있다. 이 데이터에 없는 내용은 추측하지 말고 확인이 필요하다고 말해라.');

    var w = state.weather;
    if (w) {
      var cur = w.current || {};
      var air = w.air || {};
      lines.push('[날씨] 출처 ' + (w.sourceLabel || '') + ', 현재 ' + (num(cur.temp, null) === null ? '--' : round1(cur.temp)) + '°C' +
        ', 체감 ' + (num(cur.feels, null) === null ? '--' : round1(cur.feels)) + '°C' +
        ', 습도 ' + (num(cur.humidity, null) === null ? '--' : Math.round(cur.humidity)) + '%' +
        ', 바람 ' + (num(cur.wind, null) === null ? '--' : round1(cur.wind)) + 'km/h' +
        ', 강수확률 ' + (num(cur.pop, null) === null ? '--' : Math.round(cur.pop)) + '%' +
        ', 상태 ' + weatherInfo(cur.code).desc);
      lines.push('[미세먼지] PM2.5 ' + (num(air.pm25, null) === null ? '--' : Math.round(air.pm25)) + ' (' + gradeOf(air.pm25, PM25_LIMITS).label + ')' +
        ', PM10 ' + (num(air.pm10, null) === null ? '--' : Math.round(air.pm10)) + ' (' + gradeOf(air.pm10, PM10_LIMITS).label + ')' +
        ', 측정소 ' + (air.station || '--'));
      if (w.daily && w.daily.length) {
        var d = w.daily[0];
        lines.push('[오늘 예보] 최고 ' + (num(d.max, null) === null ? '--' : round1(d.max)) + '°C, 최저 ' + (num(d.min, null) === null ? '--' : round1(d.min)) + '°C, 강수확률 ' + (num(d.pop, null) === null ? '--' : Math.round(d.pop)) + '%');
      }
      if (w.hourly && w.hourly.length) {
        var hours = w.hourly.slice(0, 6).map(function (row) {
          return formatTimeLabel(row.time) + ' ' + (num(row.temp, null) === null ? '--' : Math.round(row.temp)) + '°' + (num(row.pop, 0) > 0 ? '/' + Math.round(row.pop) + '%' : '');
        });
        lines.push('[시간별] ' + hours.join(', '));
      }
      if (w.daily && w.daily.length > 1) {
        var days = w.daily.map(function (row) {
          return row.date.slice(5) + ' ' + (num(row.min, null) === null ? '--' : Math.round(row.min)) + '~' + (num(row.max, null) === null ? '--' : Math.round(row.max)) + '°';
        });
        lines.push('[주간] ' + days.join(', '));
      }
      var alerts = computeAlerts();
      if (alerts.length) lines.push('[주의 알림] ' + alerts.map(function (a) { return a.text; }).join(' / '));
    } else {
      lines.push('[날씨] 아직 불러오지 못했다.');
    }

    if (state.news.items && state.news.items.length) {
      var headlines = state.news.items.slice(0, 5).map(function (item) {
        return item.title + ' (' + item.source + ')';
      });
      lines.push('[주요 뉴스] ' + headlines.join(' | '));
    } else {
      lines.push('[주요 뉴스] 아직 불러오지 못했다.');
    }

    if (state.gov.all && state.gov.all.length) {
      var govMatched = filteredGov(state.gov.all).slice(0, 3).map(function (item) {
        return item.title + ' / ' + (item.org || '기관 미상') + ' / ' + (item.deadline || '기한 미상');
      });
      lines.push('[지원사업] ' + (govMatched.length ? govMatched.join(' | ') : '조건에 맞는 항목 없음') +
        (state.gov.examples ? ' (예시 데이터이므로 실제 공고 확인 필요)' : ''));
    }

    lines.push('답변 규칙: 한국어로 짧고 실용적으로. 모바일 화면 기준 6줄 이내 권장. 숫자와 단위를 정확히. 의료·법률·금융 판단은 단정하지 말고 전문가 확인을 권한다. 지원사업은 부산광역시·기장군 소관 공고를 우선 확인하고, 신청 전 공고 원문 확인을 안내한다.');
    return lines.join('\n');
  }

  function renderChat() {
    var log = byId('chatLog');
    if (!log) return;
    if (!state.chat.length) {
      log.innerHTML = '<div class="msg system">날씨·미세먼지·뉴스·지원사업을 반영해 답합니다. 빠른 질문을 눌러 시작해 보세요.</div>';
      return;
    }
    var html = '';
    state.chat.forEach(function (msg) {
      if (msg.role === 'user') {
        html += '<div class="msg user">' + escapeHtml(msg.content) + '</div>';
      } else if (msg.role === 'assistant') {
        html += '<div class="msg assistant">' + escapeHtml(msg.content) + '</div>';
      } else if (msg.role === 'system') {
        html += '<div class="msg system">' + escapeHtml(msg.content) + '</div>';
      }
    });
    if (state.chatBusy) html += '<div class="msg assistant typing">답변을 작성하는 중…</div>';
    log.innerHTML = html;
    log.scrollIntoView({ block: 'end' });
    window.scrollTo(0, document.body.scrollHeight);
  }

  function setAssistantStatus(message, kind) {
    var el = byId('assistantStatus');
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function saveChat() {
    var trimmed = state.chat.slice(-20);
    safeSet(STORAGE_CHAT, JSON.stringify(trimmed));
  }

  function loadChat() {
    var stored = readJSON(STORAGE_CHAT, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter(function (msg) {
      return msg && typeof msg.content === 'string' && (msg.role === 'user' || msg.role === 'assistant');
    }).slice(-20);
  }

  function askAssistant(question) {
    var text = String(question || '').trim();
    if (!text || state.chatBusy) return;
    var key = state.settings.openaiKey;
    if (!key) {
      setAssistantStatus('OpenAI API 키가 필요합니다. 설정에서 저장해 주세요.', 'error');
      return;
    }
    setAssistantStatus('');
    state.chat.push({ role: 'user', content: text });
    state.chatBusy = true;
    saveChat();
    renderChat();

    var history = state.chat.filter(function (msg) {
      return msg.role === 'user' || msg.role === 'assistant';
    }).slice(-8);
    var messages = [{ role: 'system', content: buildSystemPrompt() }].concat(history);
    var payload = {
      model: state.settings.openaiModel || 'gpt-4o-mini',
      messages: messages,
      temperature: 0.4,
      max_tokens: 700
    };

    var fail = function (message) {
      state.chatBusy = false;
      state.chat.push({ role: 'system', content: message });
      renderChat();
      setAssistantStatus(message, 'error');
    };

    fetchJSON('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify(payload)
    }, 45000).then(function (data) {
      var choice = data && data.choices && data.choices[0];
      var content = choice && choice.message ? choice.message.content : '';
      if (!content) throw new Error('빈 응답을 받았습니다.');
      state.chatBusy = false;
      state.chat.push({ role: 'assistant', content: String(content).trim() });
      saveChat();
      renderChat();
      setAssistantStatus('');
    }).catch(function (err) {
      var status = err.status;
      var message;
      if (status === 401) message = 'API 키가 올바르지 않습니다. 설정에서 다시 확인해 주세요.';
      else if (status === 429) message = '요청 한도 또는 크레딧이 부족합니다 (429). OpenAI 결제/한도를 확인해 주세요.';
      else if (status === 404) message = '선택한 모델에 접근할 수 없습니다 (404). 모델을 바꿔 보세요.';
      else if (status === 403) message = '이 키로는 해당 모델을 사용할 수 없습니다 (403).';
      else message = '요청 실패: ' + (err.message || '알 수 없는 오류');
      fail(message);
    });
  }

  function testOpenAi() {
    var key = state.settings.openaiKey;
    if (!key) {
      setStatus('openaiTestResult', '키를 먼저 저장해 주세요.', 'error');
      return;
    }
    setStatus('openaiTestResult', '확인 중…');
    fetchJSON('https://api.openai.com/v1/models', {
      headers: { 'Authorization': 'Bearer ' + key }
    }, 20000).then(function (data) {
      var models = data && Array.isArray(data.data) ? data.data : [];
      var wanted = state.settings.openaiModel;
      var found = false;
      models.forEach(function (model) {
        if (model.id === wanted) found = true;
      });
      if (found) setStatus('openaiTestResult', '연결 성공 · ' + wanted + ' 사용 가능 (' + models.length + '개 모델 조회)', 'ok');
      else setStatus('openaiTestResult', '연결 성공 · ' + wanted + '은(는) 목록에 없습니다. 다른 모델을 선택해 보세요.', 'error');
    }).catch(function (err) {
      var status = err.status;
      var message = status === 401 ? '키가 올바르지 않습니다 (401).' : ('실패: ' + (err.message || '알 수 없음'));
      setStatus('openaiTestResult', message, 'error');
    });
  }

  /* =========================================================
   * 15. 테마 / 설정 UI
   * =======================================================*/
  function applyTheme(mode) {
    var theme = ['auto', 'light', 'dark'].indexOf(mode) >= 0 ? mode : 'auto';
    document.documentElement.setAttribute('data-theme', theme);
    var select = byId('themeSelect');
    if (select) select.value = theme;
  }

  function cycleTheme() {
    var order = ['auto', 'light', 'dark'];
    var index = order.indexOf(state.settings.theme);
    var next = order[(index + 1) % order.length];
    state.settings.theme = next;
    saveSettings();
    applyTheme(next);
    var label = next === 'auto' ? '자동' : (next === 'light' ? '라이트' : '다크');
    showToast('테마: ' + label);
  }

  function fillSettingsForm() {
    var s = state.settings;
    var fields = { thPm25: s.thresholds.pm25, thPm10: s.thresholds.pm10, thTempDiff: s.thresholds.tempDiff, thPop: s.thresholds.pop };
    Object.keys(fields).forEach(function (id) {
      var el = byId(id);
      if (el) el.value = String(fields[id]);
    });
    var kw = byId('keywordsInput');
    if (kw) kw.value = s.keywords.join(', ');
    var model = byId('modelSelect');
    if (model) model.value = s.openaiModel;
    var theme = byId('themeSelect');
    if (theme) theme.value = s.theme;
    var openai = byId('openaiKeyPreview');
    if (openai) openai.textContent = maskKey(s.openaiKey);
    var data = byId('dataKeyPreview');
    if (data) data.textContent = maskKey(s.dataKey);
    var openaiInput = byId('openaiKeyInput');
    if (openaiInput) openaiInput.placeholder = s.openaiKey ? '저장됨 · 변경하려면 새 키 입력' : 'sk-…';
    var dataInput = byId('dataKeyInput');
    if (dataInput) dataInput.placeholder = s.dataKey ? '저장됨 · 변경하려면 새 키 입력' : 'Encoding 또는 Decoding 인증키';
    var pill = byId('assistantModelPill');
    if (pill) pill.textContent = s.openaiModel;
    var hint = byId('assistantHint');
    if (hint) hint.hidden = !!s.openaiKey;
    var mode = byId('weatherModeInfo');
    if (mode) mode.textContent = s.dataKey ? '기상청 단기예보 (키 설정됨)' : 'Open-Meteo (키 없음)';
    applyTheme(s.theme);
    setupNotifications();
  }

  function bindKeyField(options) {
    var input = byId(options.input);
    var toggle = byId(options.toggle);
    var saveBtn = byId(options.save);
    var clearBtn = byId(options.clear);
    var status = byId(options.status);
    var preview = byId(options.preview);
    var field = options.field;
    var validate = options.validate;

    if (!input || !saveBtn || !clearBtn) return;

    if (toggle) {
      toggle.addEventListener('click', function () {
        var showing = input.getAttribute('type') === 'text';
        input.setAttribute('type', showing ? 'password' : 'text');
        toggle.textContent = showing ? '보기' : '숨기기';
        toggle.setAttribute('aria-pressed', showing ? 'false' : 'true');
      });
    }

    saveBtn.addEventListener('click', function () {
      var value = input.value.trim();
      if (!value) {
        if (status) { status.textContent = '값을 입력해 주세요.'; status.className = 'status inline error'; }
        return;
      }
      var problem = validate ? validate(value) : '';
      if (problem) {
        if (status) { status.textContent = problem; status.className = 'status inline error'; }
        return;
      }
      state.settings[field] = value;
      saveSettings();
      input.value = '';
      input.setAttribute('type', 'password');
      if (toggle) { toggle.textContent = '보기'; toggle.setAttribute('aria-pressed', 'false'); }
      if (preview) preview.textContent = maskKey(value);
      input.placeholder = '저장됨 · 변경하려면 새 키 입력';
      if (status) { status.textContent = '저장했습니다. 이 기기에만 보관됩니다.'; status.className = 'status inline ok'; }
      if (field === 'dataKey') {
        fillSettingsForm();
        refreshWeather();
        loadGov({ force: true });
      }
    });

    clearBtn.addEventListener('click', function () {
      state.settings[field] = '';
      saveSettings();
      input.value = '';
      if (preview) preview.textContent = '저장된 키 없음';
      if (status) { status.textContent = '삭제했습니다.'; status.className = 'status inline'; }
      input.placeholder = field === 'openaiKey' ? 'sk-…' : 'Encoding 또는 Decoding 인증키';
      if (field === 'dataKey') {
        fillSettingsForm();
        refreshWeather();
        loadGov({ force: true });
      }
      if (field === 'openaiKey') {
        var hint = byId('assistantHint');
        if (hint) hint.hidden = false;
      }
    });
  }

  function saveThresholds() {
    var values = {
      pm25: num(byId('thPm25').value, null),
      pm10: num(byId('thPm10').value, null),
      tempDiff: num(byId('thTempDiff').value, null),
      pop: num(byId('thPop').value, null)
    };
    var invalid = null;
    if (values.pm25 === null || values.pm25 <= 0) invalid = 'PM2.5 기준을 1 이상으로 입력해 주세요.';
    else if (values.pm10 === null || values.pm10 <= 0) invalid = 'PM10 기준을 1 이상으로 입력해 주세요.';
    else if (values.tempDiff === null || values.tempDiff <= 0) invalid = '일교차 기준을 1 이상으로 입력해 주세요.';
    else if (values.pop === null || values.pop <= 0 || values.pop > 100) invalid = '강수확률 기준은 1~100 사이로 입력해 주세요.';
    if (invalid) {
      setStatus('thresholdStatus', invalid, 'error');
      return;
    }
    state.settings.thresholds = values;
    saveSettings();
    setStatus('thresholdStatus', '저장했습니다.', 'ok');
    renderAlerts();
  }

  function saveKeywords() {
    var input = byId('keywordsInput');
    var parts = String(input.value || '').split(',');
    var keywords = [];
    parts.forEach(function (part) {
      var value = part.trim();
      if (value && keywords.indexOf(value) < 0) keywords.push(value);
    });
    if (!keywords.length) {
      setStatus('keywordsStatus', '키워드를 1개 이상 입력해 주세요.', 'error');
      return;
    }
    state.settings.keywords = keywords.slice(0, 12);
    saveSettings();
    setStatus('keywordsStatus', '저장했습니다. (' + state.settings.keywords.length + '개)', 'ok');
    renderGovChips();
    renderHomeGov();
  }

  /* =========================================================
   * 16. 탭 / 뷰
   * =======================================================*/
  var VIEW_IDS = ['home', 'news', 'gov', 'assistant', 'settings'];

  function setView(name) {
    if (VIEW_IDS.indexOf(name) < 0) name = 'home';
    state.view = name;
    VIEW_IDS.forEach(function (view) {
      var section = byId('view-' + view);
      if (section) section.hidden = view !== name;
      var tab = byId('tab' + view.charAt(0).toUpperCase() + view.slice(1));
      if (tab) {
        tab.classList.toggle('is-active', view === name);
        tab.setAttribute('aria-selected', view === name ? 'true' : 'false');
      }
    });
    window.scrollTo(0, 0);

    if (name === 'news' && !state.news.loadedAt && !state.news.loading) loadNews(state.news.category);
    if (name === 'gov' && !state.gov.loadedAt && !state.gov.loading && !state.gov.error) {
      if (state.settings.dataKey) loadGov();
      else renderGov();
    }
    if (name === 'assistant') renderChat();

    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState(null, '', '#' + name);
    }
  }

  function viewFromHash() {
    var hash = String(window.location.hash || '').replace('#', '');
    return VIEW_IDS.indexOf(hash) >= 0 ? hash : 'home';
  }

  function refreshCurrentView() {
    if (state.view === 'home') {
      refreshWeather();
      loadNews(state.news.category, { force: true });
      loadGov({ force: true });
    } else if (state.view === 'news') {
      loadNews(state.news.category, { force: true });
    } else if (state.view === 'gov') {
      loadGov({ force: true });
    } else if (state.view === 'assistant') {
      refreshWeather();
    } else {
      showToast('설정은 자동 저장됩니다.');
    }
  }

  /* =========================================================
   * 17. 이벤트 바인딩
   * =======================================================*/
  function bindEvents() {
    var tabButtons = document.querySelectorAll('.tab-btn');
    var i;
    for (i = 0; i < tabButtons.length; i += 1) {
      tabButtons[i].addEventListener('click', function (event) {
        setView(event.currentTarget.getAttribute('data-view'));
      });
    }

    var gotoButtons = document.querySelectorAll('[data-goto]');
    for (i = 0; i < gotoButtons.length; i += 1) {
      gotoButtons[i].addEventListener('click', function (event) {
        setView(event.currentTarget.getAttribute('data-goto'));
      });
    }

    byId('themeToggle').addEventListener('click', cycleTheme);
    byId('refreshBtn').addEventListener('click', function () {
      refreshCurrentView();
      showToast('새로고침 중…');
    });

    var tabs = document.querySelectorAll('#newsTabs .tab');
    for (i = 0; i < tabs.length; i += 1) {
      tabs[i].addEventListener('click', function (event) {
        var cat = event.currentTarget.getAttribute('data-cat');
        state.news.items = [];
        loadNews(cat, { force: true });
      });
    }
    byId('newsRefreshBtn').addEventListener('click', function () {
      loadNews(state.news.category, { force: true });
    });

    byId('govSearchBtn').addEventListener('click', function () {
      state.gov.query = byId('govSearchInput').value;
      renderGov();
    });
    byId('govSearchInput').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        state.gov.query = byId('govSearchInput').value;
        renderGov();
      }
    });
    byId('govFieldSelect').addEventListener('change', function (event) {
      state.gov.field = event.currentTarget.value;
      renderGov();
    });
    byId('govKeywordChips').addEventListener('click', function (event) {
      var button = event.target.closest('[data-keyword]');
      if (!button) return;
      state.gov.keyword = button.getAttribute('data-keyword');
      renderGov();
    });
    byId('govRefreshBtn').addEventListener('click', function () {
      loadGov({ force: true });
    });

    byId('quickQuestions').addEventListener('click', function (event) {
      var button = event.target.closest('.quick-q');
      if (!button) return;
      askAssistant(button.getAttribute('data-q'));
    });

    byId('chatForm').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = byId('chatInput');
      var text = input.value;
      input.value = '';
      input.style.height = 'auto';
      askAssistant(text);
    });

    byId('chatInput').addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        var form = byId('chatForm');
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else byId('chatSendBtn').click();
      }
    });

    byId('chatInput').addEventListener('input', function (event) {
      var el = event.currentTarget;
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    });

    byId('themeSelect').addEventListener('change', function (event) {
      state.settings.theme = event.currentTarget.value;
      saveSettings();
      applyTheme(state.settings.theme);
    });

    byId('modelSelect').addEventListener('change', function (event) {
      state.settings.openaiModel = event.currentTarget.value;
      saveSettings();
      byId('assistantModelPill').textContent = state.settings.openaiModel;
      setStatus('openaiTestResult', '모델을 ' + state.settings.openaiModel + '(으)로 저장했습니다.', 'ok');
    });

    byId('testOpenaiBtn').addEventListener('click', testOpenAi);
    byId('saveThresholdsBtn').addEventListener('click', saveThresholds);
    byId('saveKeywordsBtn').addEventListener('click', saveKeywords);

    byId('airFallbackBtn').addEventListener('click', function () {
      var key = state.settings.dataKey;
      if (key) {
        showToast('Open-Meteo 값으로 표시합니다. (설정의 인증키는 유지)');
        state.weatherError = '';
        loadOpenMeteo().then(function (data) {
          data.fallbackReason = '사용자가 Open-Meteo로 전환';
          state.weather = data;
          renderWeather();
          renderAlerts();
        }).catch(function (err) {
          showToast('Open-Meteo 호출 실패: ' + err.message);
        });
      }
    });

    bindKeyField({
      field: 'dataKey',
      input: 'dataKeyInput',
      toggle: 'dataKeyToggle',
      save: 'dataKeySave',
      clear: 'dataKeyClear',
      status: 'dataKeyStatus',
      preview: 'dataKeyPreview'
    });

    bindKeyField({
      field: 'openaiKey',
      input: 'openaiKeyInput',
      toggle: 'openaiKeyToggle',
      save: 'openaiKeySave',
      clear: 'openaiKeyClear',
      status: 'openaiKeyStatus',
      preview: 'openaiKeyPreview',
      validate: function (value) {
        if (value.length < 20) return '키가 너무 짧습니다. 전체 키를 붙여넣었는지 확인해 주세요.';
        return '';
      }
    });

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.installEvent = event;
      var btn = byId('installBtn');
      var status = byId('installStatus');
      if (btn) btn.hidden = false;
      if (status) status.textContent = '홈 화면에 추가할 수 있습니다.';
    });

    byId('installBtn').addEventListener('click', function () {
      var prompt = state.installEvent;
      if (!prompt) {
        showToast('브라우저 메뉴의 “홈 화면에 추가”를 사용해 주세요.');
        return;
      }
      prompt.prompt();
      state.installEvent = null;
      byId('installBtn').hidden = true;
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.weather) {
        var updated = state.weather.updatedAt && state.weather.updatedAt.getTime ? state.weather.updatedAt.getTime() : 0;
        if (Date.now() - updated > 10 * 60 * 1000) refreshWeather();
      }
    });
  }

  /* =========================================================
   * 18. 서비스 워커 / 초기화
   * =======================================================*/
  function registerServiceWorker() {
    var status = byId('swStatus');
    if (!('serviceWorker' in navigator)) {
      if (status) status.textContent = '지원하지 않음';
      return;
    }
    navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (registration) {
      if (status) status.textContent = '등록됨';
      if (registration.waiting) {
        showToast('새 버전이 준비되었습니다. 앱을 다시 열면 적용됩니다.');
      }
      registration.addEventListener('updatefound', function () {
        var worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showToast('새 버전이 준비되었습니다. 앱을 다시 열면 적용됩니다.');
          }
        });
      });
    }).catch(function (err) {
      if (status) status.textContent = '등록 실패';
      if (window.location.protocol === 'file:') {
        showToast('file://에서는 서비스 워커가 동작하지 않습니다. GitHub Pages(HTTPS)에서 사용해 주세요.');
      }
      void err;
    });
  }

  function init() {
    state.settings = loadSettings();
    state.chat = loadChat();

    var build = byId('buildInfo');
    if (build) build.textContent = APP_VERSION;
    var locInfo = byId('locationInfo');
    if (locInfo) {
      locInfo.textContent = LOCATION.full + ' (' + LOCATION.lat + ', ' + LOCATION.lon + ')';
    }

    applyTheme(state.settings.theme);
    fillSettingsForm();
    bindEvents();
    setView(viewFromHash());
    renderChat();
    renderAlerts();

    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (media && typeof media.addEventListener === 'function') {
      media.addEventListener('change', function () {
        if (state.settings.theme === 'auto') applyTheme('auto');
      });
    }

    registerServiceWorker();
    refreshWeather();
    loadNews(state.news.category).then(function () {
      state.newsFirstLoad = true;
    });
    loadGov();

    window.setInterval(function () {
      if (state.view === 'home' && state.weather) renderWeather();
    }, 60000);
  }

  /* 테스트/검증용 (브라우저 동작에는 영향 없음) */
  window.IndukwonApp = {
    init: init,
    LOCATION: LOCATION,
    setView: setView,
    errorDetailFromPayload: errorDetailFromPayload,
    latLonToGrid: latLonToGrid,
    gradeOf: gradeOf,
    serviceKeyParam: serviceKeyParam,
    normalizeOpenMeteo: normalizeOpenMeteo,
    mapRss2Json: mapRss2Json,
    parseRssXml: parseRssXml,
    normalizeGovRow: normalizeGovRow,
    computeAlerts: computeAlerts,
    buildSystemPrompt: buildSystemPrompt,
    kmaBaseDateTime: kmaBaseDateTime,
    kmaForecast: kmaForecast,
    state: state,
    maskKey: maskKey
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
