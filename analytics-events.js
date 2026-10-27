/**
 * analytics-events.js — дополнительные события GA4 для «Такси Go»
 *
 * Подключается в index.html ПОСЛЕ script.js. Сам GA4 не загружает:
 * события уходят через sendAnalyticsEvent() из script.js, поэтому
 * до согласия пользователя ничего не отправляется (события ждут в памяти),
 * а при отказе отбрасываются.
 *
 * Отладка: откройте сайт с ?ga_debug=1 — события будут дублироваться в консоль
 * и попадут в GA4 → Администратор → DebugView.
 *
 * Имена событий намеренно НЕ совпадают с автособытиями расширенных измерений GA4
 * (scroll, click, file_download, form_start, form_submit, video_*), чтобы не было дублей.
 * Персональные данные (введённые адреса, тексты полей) не передаются.
 */
(function () {
  'use strict';

  var DEBUG = /[?&]ga_debug=1/.test(location.search);

  // ---------- Отправка ----------
  function track(name, params) {
    params = params || {};
    if (DEBUG) {
      params.debug_mode = true;
      console.log('[GA4]', name, params);
    }
    if (typeof window.sendAnalyticsEvent === 'function') {
      window.sendAnalyticsEvent(name, params);
    } else if (typeof window.gtag === 'function') {
      window.gtag('event', name, params);
    }
  }
  window.trackEvent = track; // вручную: trackEvent('my_event', { key: 'value' })

  function text(el) {
    return (el.getAttribute('aria-label') || el.innerText || el.value || el.alt || '')
      .trim().replace(/\s+/g, ' ').slice(0, 100);
  }

  // ---------- 1. Клики ----------
  // data-ga-event="имя" (+ data-ga-label, data-ga-category) — своё событие на любом элементе.
  // Остальные кнопки и ссылки: click_element, click_phone, click_email, click_outbound, download_click.
  var FILE_RE = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|csv|txt|mp3|mp4)(\?|#|$)/i;

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-ga-event], a, button, [role="button"], input[type="submit"]');
    if (!el) return;
    if (el.closest('#consentBanner')) return; // кнопки баннера согласия не отслеживаем

    if (el.hasAttribute('data-ga-event')) {
      track(el.getAttribute('data-ga-event'), {
        event_label: el.getAttribute('data-ga-label') || text(el),
        event_category: el.getAttribute('data-ga-category') || 'custom',
        page_path: location.pathname
      });
      return;
    }

    if (el.tagName === 'A' && el.getAttribute('href')) {
      var href = el.getAttribute('href');

      if (/^tel:/i.test(href)) {
        return track('click_phone', { link_text: text(el) });
      }
      if (/^mailto:/i.test(href)) {
        return track('click_email', { link_text: text(el) });
      }
      if (FILE_RE.test(el.pathname)) {
        return track('download_click', {
          file_name: el.pathname.split('/').pop(),
          link_text: text(el)
        });
      }
      if (el.hostname && el.hostname !== location.hostname) {
        return track('click_outbound', {
          link_url: el.href, link_domain: el.hostname, link_text: text(el)
        });
      }
    }

    track('click_element', {
      element_tag: el.tagName.toLowerCase(),
      element_id: el.id || '',
      element_text: text(el),
      page_path: location.pathname
    });
  }, true);

  // ---------- 2. Глубина прокрутки (25 / 50 / 75 / 90 / 100 %) ----------
  var scrollMarks = [25, 50, 75, 90, 100], scrollSent = {}, maxScroll = 0;
  function onScroll() {
    var scrollable = document.documentElement.scrollHeight - window.innerHeight;
    if (scrollable <= 0) return;
    var pct = Math.min(100, Math.round((window.scrollY / scrollable) * 100));
    scrollMarks.forEach(function (m) {
      if (pct >= m && !scrollSent[m]) {
        scrollSent[m] = true;
        maxScroll = Math.max(maxScroll, m);
        track('scroll_depth', { percent_scrolled: m, page_path: location.pathname });
      }
    });
  }
  var scrollTimer;
  window.addEventListener('scroll', function () {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(onScroll, 100);
  }, { passive: true });

  // ---------- 3. Время на странице (только пока вкладка активна) ----------
  var timeMarks = [10, 30, 60, 120, 300], seconds = 0;
  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    seconds += 1;
    if (timeMarks.indexOf(seconds) !== -1) {
      track('time_on_page', { seconds: seconds, page_path: location.pathname });
    }
  }, 1000);

  // ---------- 4. Просмотр секций ----------
  // Блок с data-ga-section="название" → section_view, когда виден хотя бы наполовину (один раз).
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          track('section_view', { section_name: en.target.getAttribute('data-ga-section') });
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.4 });
    document.querySelectorAll('[data-ga-section]').forEach(function (s) { io.observe(s); });
  }

  // ---------- 5. Форма заказа (только id формы, без значений полей) ----------
  var formStarted = new WeakSet();
  function formId(f) { return f.id || f.getAttribute('name') || 'unnamed'; }

  document.addEventListener('focusin', function (e) {
    var f = e.target.form;
    if (f && !formStarted.has(f)) {
      formStarted.add(f);
      track('form_begin', { form_id: formId(f) });
    }
  });
  document.addEventListener('submit', function (e) {
    track('form_send', { form_id: formId(e.target) });
  }, true);

  // ---------- 6. Копирование текста (только длина) ----------
  document.addEventListener('copy', function () {
    var sel = String(window.getSelection() || '').trim();
    if (sel) track('copy_text', { text_length: sel.length });
  });

  // ---------- 7. Ошибки JS и битые изображения ----------
  window.addEventListener('error', function (e) {
    if (e.target && e.target.tagName === 'IMG') {
      track('image_error', { image_src: e.target.src });
    } else {
      track('js_error', {
        error_message: String(e.message || '').slice(0, 100),
        error_source: (e.filename || '').split('/').pop(),
        error_line: e.lineno
      });
    }
  }, true);

  // ---------- 8. Уход со страницы / смена вкладки ----------
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      track('page_hidden', { active_seconds: seconds, max_scroll: maxScroll });
    }
  });

  if (DEBUG) console.log('[GA4] analytics-events.js загружен, режим отладки включён');
})();
