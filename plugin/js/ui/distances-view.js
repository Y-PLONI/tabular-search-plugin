/*
 * "מרחקים": which kind of nearness is searched. The distance and order between
 * each two neighbouring words are set under the word sheet (table-view.js).
 */
(function (root) {
  'use strict';

  const Ch = root.BIChain;
  const D = root.BIDom;
  const h = D.h;

  function createDistancesView(app) {
    const radios = {};

    function choose(kind) {
      app.state.table.proximity = Ch.cleanProximity({ kind, n: parseInt(rangeInput.value, 10) });
      app.changed('distances');
    }

    function radio(kind, label, title) {
      const input = h('input', { type: 'radio', name: 'proximity', value: kind, onchange: function () { choose(kind); } });
      radios[kind] = input;
      return h('label', { class: 'radio', title }, input, h('span', null, label));
    }

    const rangeInput = h('input', {
      class: 'input number',
      type: 'number',
      min: '1',
      max: String(Ch.MAX_RANGE),
      inputmode: 'numeric',
      value: String(Ch.DEFAULT_RANGE),
      'aria-label': 'טווח מילים',
      oninput: function () { choose('range'); },
      onkeydown: function (event) { if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); } },
    });

    const list = h('div', { class: 'dist-list', role: 'radiogroup', 'aria-label': 'מרחקים' },
      radio('pairs', 'התאמה אישית', 'לפי התיבות והמשולשים שמתחת למילים, בין כל שתי מילים: ריק = צמודות, 5 = עד 4 מילים ביניהן'),
      h('span', { class: 'pair' }, radio('range', 'טווח מילים',
        '≈ כל המילים בטווח של N מילים, בכל סדר. אוצריא בודקת את המרחק בין כל שתי מילים סמוכות.'), rangeInput),
      radio('paragraph', 'בתוך פסקה', 'כל המילים באותה פסקה (באוצריא: אותה שורה – הלכה, סעיף, דיבור המתחיל)'),
      radio('document', 'באותה כותרת', 'כל המילים תחת אותה כותרת (פרק, סימן)'));
    const el = h('section', { class: 'card dist-card', 'aria-label': 'מרחקים' },
      h('h3', { class: 'card-title' }, 'מרחקים'),
      list);

    function refresh() {
      const proximity = app.state.table.proximity;
      Object.keys(radios).forEach(function (kind) { radios[kind].checked = kind === proximity.kind; });
      if (proximity.kind === 'range' && document.activeElement !== rangeInput) rangeInput.value = String(proximity.n);
    }

    return { el, refresh };
  }

  root.BIDistancesView = { createDistancesView };
})(window);
