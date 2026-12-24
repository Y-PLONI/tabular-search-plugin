/*
 * Small DOM helpers and the inline SVG icon set (stroke = currentColor, so
 * icons follow the theme). Otzaria does not render icons inside a plugin page.
 */
(function (root) {
  'use strict';

  /** h('button', { class: 'x', onclick: fn, title: 't' }, 'text', child) */
  function h(tag, attrs) {
    const el = document.createElement(tag);
    const props = attrs || {};
    Object.keys(props).forEach(function (key) {
      const value = props[key];
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') el.className = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key.slice(0, 2) === 'on' && typeof value === 'function') {
        el.addEventListener(key.slice(2), value);
      } else if (key === 'value') el.value = value;
      else if (key === 'checked') el.checked = !!value;
      else if (value === true) el.setAttribute(key, '');
      else el.setAttribute(key, String(value));
    });
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  function append(parent, child) {
    if (child === undefined || child === null || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (c) { append(parent, c); });
      return;
    }
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // 24×24 outline paths drawn for this plugin.
  const ICONS = {
    recenter: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20 20',
    table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M9.3 5v14M14.7 5v14',
    flash: 'M13 3 6 13h5l-1 8 7-10h-5z',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
    chat: 'M4 5h16v11H9l-4 3v-3H4zM8 9.5h8M8 12.5h5',
    bookstack: 'M4 4.5h16v4H4zM6 10h14v4H6zM4 15.5h16v4H4zM8 6.5h5M10 12h5M8 17.5h5',
    library: 'M4 4h3v16H4zM9 4h3v16H9zM14.2 5.1l2.9-.8 3.9 15.3-2.9.8z',
    history: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4M12 8v4.5l3 2',
    star: 'M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6L12 16.5l-5 2.7 1-5.6-4.1-3.9 5.6-.7z',
    family: 'M8.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c.5-3.2 2.7-5 5.5-5s5 1.8 5.5 5M16 11a2.5 2.5 0 1 0 0-5M17.5 14c2 .4 3.2 2 3.5 4.5',
    bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.2a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.6M12 16.6v.4',
    keyboard: 'M3 7h18v10H3zM6.5 10h1M9.5 10h1M12.5 10h1M15.5 10h1M8 14h8',
    both: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
    forward: 'M20 12H4M8 8l-4 4 4 4',
    toRight: 'M5 12h14M15 7l5 5-5 5',
    toLeft: 'M19 12H5M9 7l-5 5 5 5',
    close: 'M6 6l12 12M18 6 6 18',
    pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6M9 10h2',
    open: 'M4 6.5C6.5 5.2 9.5 5.2 12 7c2.5-1.8 5.5-1.8 8-.5V19c-2.5-1.3-5.5-1.3-8 .5-2.5-1.8-5.5-1.8-8-.5zM12 7v12.5',
    side: 'M3 5h18v14H3zM10 5v14',
    stop: 'M7 7h10v10H7z',
    prev: 'M9 6l6 6-6 6',
    next: 'M15 6l-6 6 6 6',
    back: 'M5 12h14M15 8l4 4-4 4',
    save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
    trash: 'M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13',
    add: 'M12 5v14M5 12h14',
    erase: 'M8 20h12M4.5 15.5l9-9 5 5-6.5 6.5H8.5z',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    chevron: 'M8 10l4 4 4-4',
    arrowDown: 'M12 4v15M6 13l6 6 6-6',
    filter: 'M4 5h16l-6 7.5V19l-4-2v-4.5z',
    external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    niqqud: 'M6 8h12M9 4h6M8 12h8v8M8 16h8',
    panel: 'M3 5h18v14H3zM15 5v14M17.5 9h.01M17.5 12h.01',
    eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    more: 'M6 12h.01M12 12h.01M18 12h.01',
    settings: 'M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h11M19 17h1M17 15v4',
  };

  function icon(name, extraClass) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'icon' + (extraClass ? ' ' + extraClass : ''));
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[name] || ICONS.help);
    svg.appendChild(path);
    return svg;
  }

  /** Icon-only button: always with tooltip and accessible name. */
  function iconButton(name, label, onclick, extraClass) {
    return h('button', {
      type: 'button',
      class: 'icon-btn' + (extraClass ? ' ' + extraClass : ''),
      title: label,
      'aria-label': label,
      onclick,
    }, icon(name));
  }

  function button(label, opts) {
    const o = opts || {};
    return h('button', {
      type: 'button',
      class: 'btn ' + (o.variant || 'tonal') + (o.class ? ' ' + o.class : ''),
      title: o.title,
      disabled: o.disabled,
      onclick: o.onclick,
      'aria-disabled': o.disabled ? 'true' : null,
    }, o.icon ? icon(o.icon) : null, h('span', { class: 'btn-label' }, label));
  }

  /** Whitelist renderer for search snippets: text + <b>/<strong>/<mark>/<em>/<i>/<br>. */
  function safeSnippet(html) {
    const template = document.createElement('template');
    template.innerHTML = String(html || '');
    const out = document.createDocumentFragment();
    (function copy(from, to) {
      from.childNodes.forEach(function (node) {
        if (node.nodeType === 3) {
          to.appendChild(document.createTextNode(node.nodeValue));
        } else if (node.nodeType === 1) {
          const tag = node.tagName.toLowerCase();
          if (tag === 'br') to.appendChild(document.createElement('br'));
          else if (tag === 'b' || tag === 'strong' || tag === 'mark' || tag === 'font') {
            const mark = document.createElement('mark');
            copy(node, mark);
            to.appendChild(mark);
          } else if (tag === 'em' || tag === 'i') {
            const em = document.createElement('em');
            copy(node, em);
            to.appendChild(em);
          } else if (tag !== 'script' && tag !== 'style' && tag !== 'template') copy(node, to);
        }
      });
    })(template.content, out);
    return out;
  }

  function debounce(fn, ms) {
    let timer = 0;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  /** Inserts text at the caret of an input and fires `input`. */
  function insertAtCaret(input, text) {
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? start : input.selectionEnd;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    const caret = start + text.length;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Bar-Ilan syntax with each token bidi-isolated, so operators stay next to their word. */
  function syntaxNode(text) {
    const code = h('code', { class: 'syntax', dir: 'rtl' });
    String(text || '').split(/\s+/).filter(Boolean).forEach(function (token, i) {
      if (i) code.appendChild(document.createTextNode(' '));
      code.appendChild(h('span', { class: 'syntax-token', dir: /^[\[\d]/.test(token) ? 'ltr' : null }, token));
    });
    return code;
  }

  /** "Together / each category apart" + how many at once (empty = no limit). */
  let perCategorySerial = 0;
  function perCategoryControls(onchange) {
    const Store = root.BIStore;
    const value = Store.perCategory();
    const name = 'per-category-' + (++perCategorySerial);
    function radio(checked) { return h('input', { type: 'radio', name, checked }); }
    const together = radio(!value.on);
    const apart = radio(value.on && !value.custom);
    const custom = radio(value.custom);
    const boxes = [];
    const chooser = h('div', { class: 'per-category-chooser', role: 'group', 'aria-label': 'קטגוריות לחיפוש במקביל' });
    const chosen = function () {
      // before the library is read the saved choice is kept as it is
      if (!boxes.length) return value.chosen;
      return boxes.filter(function (b) { return b.input.checked; }).map(function (b) { return b.path; });
    };
    const count = h('input', {
      class: 'input number', type: 'text', inputmode: 'numeric', placeholder: 'ללא הגבלה',
      'aria-label': 'מספר קטגוריות בו זמנית', value: value.max ? String(value.max) : '',
    });
    const row = h('label', { class: 'per-category-count' }, h('span', null, 'מספר קטגוריות בו זמנית:'), count);
    const read = function () {
      return { on: apart.checked || custom.checked, custom: custom.checked, chosen: chosen(), max: parseInt(count.value, 10) || 0 };
    };
    const refresh = function () {
      count.disabled = together.checked;
      chooser.hidden = !custom.checked;
    };
    function changed() { refresh(); if (onchange) onchange(read()); }
    together.addEventListener('change', changed);
    apart.addEventListener('change', changed);
    custom.addEventListener('change', changed);
    root.BILibrary.loadTree().then(function () {
      root.BILibrary.topCategories().forEach(function (path) {
        const input = h('input', { type: 'checkbox', checked: value.chosen.indexOf(path) !== -1 });
        input.addEventListener('change', changed);
        boxes.push({ path, input });
        chooser.appendChild(h('label', { class: 'checkbox' }, input, h('span', null, root.BILibrary.pathLabel(path) || path)));
      });
    }, function () { chooser.textContent = 'רשימת הקטגוריות לא נטענה.'; });
    count.addEventListener('input', function () {
      const digits = count.value.replace(/[^0-9]/g, '');
      if (digits !== count.value) count.value = digits;
      if (onchange) onchange(read());
    });
    refresh();
    const el = h('div', { class: 'per-category', role: 'radiogroup', 'aria-label': 'חיפוש לפי קטגוריות' },
      h('label', { class: 'radio' }, together, h('span', null, 'בכל הקטגוריות יחד')),
      h('label', { class: 'radio', title: 'כל קטגוריה שנבחרה נשלחת כחיפוש נפרד. המגבלה של 10,000 תוצאות חלה אז על כל קטגוריה בנפרד.' },
        apart, h('span', null, 'בכל קטגוריה בנפרד, במקביל')),
      h('label', { class: 'radio', title: 'כל קטגוריה מסומנת נשלחת כחיפוש נפרד, וכל השאר יחד בחיפוש אחד' },
        custom, h('span', null, 'מותאם אישית')),
      chooser,
      row);
    return { el, read };
  }

  root.BIDom = {
    perCategoryControls, h, clear, icon, iconButton, button, safeSnippet, debounce, insertAtCaret, syntaxNode };
})(window);
