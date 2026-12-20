// Restored & upgraded Interactive Q&A Card (always mounted above the active composer).
import { svgIcon } from './icons.js';

export function createQuestionView({ hostEl, composerEl, tools, client, notify, onShow }) {
  const panel = document.createElement('section');
  panel.id = 'agent-question';
  panel.className = 'qa-card';
  panel.hidden = true;
  panel.setAttribute('aria-label', '交互式问答');
  hostEl.prepend(panel);

  let current = null;
  let drafts = [];

  function render(value) {
    if (current?.id === value?.id) return;
    current = value || null;
    panel.hidden = !current;
    if (composerEl) composerEl.hidden = Boolean(current);
    panel.replaceChildren();
    if (!current) return;

    onShow?.();
    drafts = current.questions.map(() => ({ selected: [], custom: '', skipped: false }));

    const head = document.createElement('div');
    head.className = 'qa-head';
    head.innerHTML = `${svgIcon('question', 'ic sm')}<strong>待确认</strong>`;
    panel.append(head);

    const form = document.createElement('form');
    for (const [i, q] of current.questions.entries()) {
      const fs = document.createElement('fieldset');
      fs.className = 'qa-fieldset';
      const legend = document.createElement('legend');
      legend.textContent = (current.questions.length > 1 ? `${i + 1}. ` : '') + q.question;
      fs.append(legend);

      const opts = document.createElement('div');
      opts.className = 'qa-options';
      const input = document.createElement('textarea');
      input.className = 'qa-input';
      input.rows = 1;
      input.maxLength = 8000;
      input.placeholder = q.options.length ? '补充说明（可选）…' : '输入回答…';

      const sync = () => {
        opts.querySelectorAll('input').forEach((n) => {
          n.checked = drafts[i].selected.includes(n.value);
        });
      };

      for (const label of q.options) {
        const opt = document.createElement('label');
        opt.className = 'qa-opt';
        const ctrl = document.createElement('input');
        ctrl.type = q.multiSelect ? 'checkbox' : 'radio';
        ctrl.name = `qa-${i}`;
        ctrl.value = label;
        const text = document.createElement('span');
        text.textContent = label;
        const check = document.createElement('span');
        check.className = 'qa-opt-check';
        opt.append(ctrl, text, check);
        ctrl.onchange = () => {
          drafts[i].skipped = false;
          if (q.multiSelect) {
            drafts[i].selected = ctrl.checked
              ? [...drafts[i].selected, label]
              : drafts[i].selected.filter((v) => v !== label);
          } else {
            drafts[i].selected = [label];
            drafts[i].custom = '';
            input.value = '';
          }
          sync();
        };
        opts.append(opt);
      }

      input.oninput = () => {
        drafts[i].custom = input.value;
        drafts[i].skipped = false;
        if (!q.multiSelect && input.value.trim()) drafts[i].selected = [];
        sync();
      };

      fs.append(opts, input);
      form.append(fs);
    }

    const actions = document.createElement('div');
    actions.className = 'qa-actions';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'qa-ghost-btn';
    stopBtn.textContent = '取消';
    stopBtn.onclick = () => void client.stop();

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'qa-submit-btn';
    submitBtn.textContent = '确认';

    actions.append(stopBtn, submitBtn);
    form.append(actions);
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        tools.answer(current.id, drafts);
      } catch (err) {
        notify?.(err?.message || '请完成选择或输入');
      }
    };
    panel.append(form);
  }

  return { render };
}
