// Card-by-Card Stepper Interactive Q&A (Typeform / Linear / Claude mobile pattern)
// Single question -> clean single card. Multiple questions -> smooth horizontal card stepper (never a long vertical wall).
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
  let activeStep = 0;
  let autoAdvanceTimer = null;

  function isStepAnswered(idx) {
    const d = drafts[idx];
    return Boolean(d && (d.selected.length > 0 || d.custom.trim().length > 0));
  }

  function render(value) {
    if (current?.id === value?.id) return;
    if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; }
    current = value || null;
    panel.hidden = !current;
    if (composerEl) composerEl.hidden = Boolean(current);
    panel.replaceChildren();
    if (!current) return;

    onShow?.();
    const total = current.questions.length;
    const isMulti = total > 1;
    activeStep = 0;
    drafts = current.questions.map(() => ({ selected: [], custom: '', skipped: false }));

    // Header: title + compact step counter + clickable segmented progress rail
    const head = document.createElement('div');
    head.className = 'qa-head';
    const headLeft = document.createElement('div');
    headLeft.className = 'qa-head-left';
    headLeft.innerHTML = `${svgIcon('question', 'ic sm')}<strong>待确认</strong>`;
    head.append(headLeft);

    const stepBadge = document.createElement('span');
    stepBadge.className = 'qa-step-badge';
    if (isMulti) {
      stepBadge.textContent = `1 / ${total}`;
      head.append(stepBadge);
    }
    panel.append(head);

    let stepBars = [];
    if (isMulti) {
      const rail = document.createElement('div');
      rail.className = 'qa-progress-rail';
      rail.setAttribute('role', 'tablist');
      for (let s = 0; s < total; s++) {
        const seg = document.createElement('button');
        seg.type = 'button';
        seg.className = 'qa-progress-seg';
        seg.setAttribute('aria-label', `第 ${s + 1} 题`);
        seg.onclick = () => goToStep(s);
        rail.append(seg);
        stepBars.push(seg);
      }
      panel.append(rail);
    }

    const form = document.createElement('form');
    form.className = 'qa-form';

    const viewport = document.createElement('div');
    viewport.className = 'qa-viewport';
    const track = document.createElement('div');
    track.className = 'qa-track';

    const slides = [];
    for (const [i, q] of current.questions.entries()) {
      const slide = document.createElement('div');
      slide.className = 'qa-slide';

      const fs = document.createElement('fieldset');
      fs.className = 'qa-fieldset';
      const legend = document.createElement('legend');
      legend.textContent = q.question;
      fs.append(legend);

      const opts = document.createElement('div');
      opts.className = 'qa-options';
      const input = document.createElement('textarea');
      input.className = 'qa-input';
      input.rows = 1;
      input.maxLength = 8000;
      input.placeholder = q.options.length ? '其他想法或补充（可选）…' : '输入回答…';

      const sync = () => {
        opts.querySelectorAll('input').forEach((n) => {
          n.checked = drafts[i].selected.includes(n.value);
        });
        syncStepperChrome();
      };

      for (const label of q.options) {
        const opt = document.createElement('label');
        opt.className = 'qa-opt';
        const ctrl = document.createElement('input');
        ctrl.type = q.multiSelect ? 'checkbox' : 'radio';
        ctrl.name = `qa-${i}`;
        ctrl.value = label;
        const text = document.createElement('span');
        text.className = 'qa-opt-text';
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
          // Smooth auto-advance on single-select when more cards remain
          if (!q.multiSelect && isMulti && i === activeStep && activeStep < total - 1) {
            if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
            autoAdvanceTimer = setTimeout(() => {
              autoAdvanceTimer = null;
              if (activeStep === i && activeStep < total - 1) goToStep(activeStep + 1);
            }, 220);
          }
        };
        opts.append(opt);
      }

      input.oninput = () => {
        if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; }
        drafts[i].custom = input.value;
        drafts[i].skipped = false;
        if (!q.multiSelect && input.value.trim()) drafts[i].selected = [];
        sync();
      };

      fs.append(opts, input);
      slide.append(fs);
      track.append(slide);
      slides.push(slide);
    }

    // Touch horizontal swipe support on multi-card stepper
    if (isMulti) {
      let sx = null, sy = null;
      viewport.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
      }, { passive: true });
      viewport.addEventListener('touchend', (e) => {
        if (sx == null || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - sx;
        const dy = e.changedTouches[0].clientY - sy;
        sx = sy = null;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0 && activeStep < total - 1) goToStep(activeStep + 1);
          else if (dx > 0 && activeStep > 0) goToStep(activeStep - 1);
        }
      }, { passive: true });
    }

    viewport.append(track);
    form.append(viewport);

    // Footer navigation bar
    const actions = document.createElement('div');
    actions.className = 'qa-actions';

    const leftBtn = document.createElement('button');
    leftBtn.type = 'button';
    leftBtn.className = 'qa-ghost-btn';

    const cancelLink = document.createElement('button');
    cancelLink.type = 'button';
    cancelLink.className = 'qa-ghost-btn qa-cancel-subtle';
    cancelLink.textContent = '取消';
    cancelLink.onclick = () => void client.stop();

    const rightBtn = document.createElement('button');
    rightBtn.type = 'button';
    rightBtn.className = 'qa-submit-btn';

    actions.append(leftBtn);
    if (isMulti) actions.append(cancelLink);
    actions.append(rightBtn);
    form.append(actions);

    function syncStepperChrome() {
      track.style.transform = `translate3d(-${activeStep * 100}%, 0, 0)`;
      slides.forEach((sl, idx) => {
        sl.classList.toggle('is-active', idx === activeStep);
        sl.setAttribute('aria-hidden', String(idx !== activeStep));
      });
      if (isMulti) {
        stepBadge.textContent = `${activeStep + 1} / ${total}`;
        stepBars.forEach((seg, idx) => {
          seg.classList.toggle('is-current', idx === activeStep);
          seg.classList.toggle('is-done', isStepAnswered(idx));
        });
        const isFirst = activeStep === 0;
        const isLast = activeStep === total - 1;
        leftBtn.textContent = isFirst ? '取消' : '上一题';
        leftBtn.onclick = isFirst ? () => void client.stop() : () => goToStep(activeStep - 1);
        cancelLink.hidden = isFirst;
        rightBtn.type = isLast ? 'submit' : 'button';
        rightBtn.textContent = isLast ? '提交' : '下一题';
        rightBtn.onclick = isLast ? null : () => goToStep(activeStep + 1);
      } else {
        leftBtn.textContent = '取消';
        leftBtn.onclick = () => void client.stop();
        rightBtn.type = 'submit';
        rightBtn.textContent = '确认';
        rightBtn.onclick = null;
      }
    }

    function goToStep(nextIdx) {
      if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; }
      activeStep = Math.max(0, Math.min(total - 1, nextIdx));
      syncStepperChrome();
    }

    form.onsubmit = (e) => {
      e.preventDefault();
      // If any earlier question wasn't answered yet, jump to it gently
      const firstUnanswered = drafts.findIndex((_, idx) => !isStepAnswered(idx));
      if (isMulti && firstUnanswered >= 0 && firstUnanswered !== activeStep) {
        goToStep(firstUnanswered);
        notify?.(`请先完成第 ${firstUnanswered + 1} 题`);
        return;
      }
      try {
        tools.answer(current.id, drafts);
      } catch (err) {
        notify?.(err?.message || '请完成选择或输入');
      }
    };

    panel.append(form);
    syncStepperChrome();
  }

  return { render };
}
