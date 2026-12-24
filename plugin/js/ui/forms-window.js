/*
 * "ניהול הצורות": the word forms that were found (the highlighted words of the
 * result lines), each with its count. Unwanted forms are removed from the
 * results, and the chosen ones can be saved as a word family.
 */
(function (root) {
  'use strict';

  const V = root.BIVerify;
  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const Store = root.BIStore;
  const h = D.h;

  const plain = function (word) { return word.replace(/["'״׳]/g, ''); };

  /** -> { forms: [{ word, count }], of: per hit its highlighted forms } */
  function collect(hits) {
    const counts = new Map();
    const of = hits.map(function (hit) {
      const words = [];
      V.tokenize(hit.text).forEach(function (t) {
        if (!t.highlighted) return;
        const word = (plain(t.word).match(/^[א-ת]+/) || [''])[0];
        if (!word) return;
        counts.set(word, (counts.get(word) || 0) + 1);
        words.push(word);
      });
      return words;
    });
    const forms = Array.from(counts, function (e) { return { word: e[0], count: e[1] }; });
    return { forms, of };
  }

  /** onApply(hits): the lines that are left after removing the unchecked forms. */
  function open(app, hits, onApply) {
    const found = collect(hits);
    if (!found.forms.length) return;
    let byCount = true;
    const off = new Set();
    const list = h('div', { class: 'forms-list' });
    const summary = h('span', { class: 'muted small' });

    function kept() {
      return hits.filter(function (hit, i) { return !found.of[i].some(function (w) { return off.has(w); }); });
    }
    function refreshSummary() {
      summary.textContent = found.forms.length + ' צורות, ' + off.size + ' מוסרות · יוצגו ' + kept().length + ' מתוך ' + hits.length + ' שורות';
    }
    function render() {
      D.clear(list);
      found.forms.sort(byCount
        ? function (a, b) { return b.count - a.count || a.word.localeCompare(b.word, 'he'); }
        : function (a, b) { return a.word.localeCompare(b.word, 'he'); });
      found.forms.forEach(function (form) {
        const box = h('input', {
          type: 'checkbox', checked: !off.has(form.word),
          onchange: function () {
            if (box.checked) off.delete(form.word);
            else off.add(form.word);
            refreshSummary();
          },
        });
        list.appendChild(h('label', { class: 'checkbox' }, box, h('span', null, form.word), h('span', { class: 'muted small' }, String(form.count))));
      });
      refreshSummary();
    }
    const order = D.button('סדר אלפביתי', { onclick: function () {
      byCount = !byCount;
      order.textContent = byCount ? 'סדר אלפביתי' : 'לפי שכיחות';
      render();
    } });
    const invert = D.button('היפוך הבחירה', { onclick: function () {
      found.forms.forEach(function (f) { if (off.has(f.word)) off.delete(f.word); else off.add(f.word); });
      render();
    } });
    const family = D.button('שמור צורות כמשפחה', { icon: 'save', onclick: function () {
      const words = found.forms.filter(function (f) { return !off.has(f.word); }).map(function (f) { return f.word; });
      if (!words.length) return;
      Dlg.prompt('שמירת צורות', 'שם המשפחה', '').then(function (name) {
        if (!name) return;
        const families = Object.assign({}, Store.data.families);
        families[name] = words;
        Store.setFamilies(families);
        app.changed('families');
        root.BIHost.notify('המשפחה "' + name + '" נשמרה (' + words.length + ' מילים).');
      });
    } });
    render();
    Dlg.openDialog({
      title: 'ניהול הצורות',
      size: 'md',
      body: h('div', { class: 'dialog-stack' },
        h('p', { class: 'muted small' }, 'המילים שסומנו בתוצאות (עד ' + hits.length + ' שורות ראשונות). ביטול הסימון ליד צורה מסתיר את השורות שבהן היא סומנה.'),
        h('div', { class: 'check-row' }, order, invert, family),
        list,
        summary),
      actions: ['spacer', { label: 'ביטול' }, { label: 'הצג תוצאות', variant: 'filled', onclick: function (close) {
        const left = kept();
        if (!left.length) { root.BIHost.notifyError('לא נשארו תוצאות. השאירו לפחות צורה אחת.'); return false; }
        close();
        if (left.length !== hits.length) onApply(left);
        return false;
      } }],
    });
  }

  root.BIFormsWindow = { open, collect };
})(window);
