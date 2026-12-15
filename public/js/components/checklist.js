// The Checklist panel (spec 3.8).
//
// Exports
//   mountChecklist(section)   fills the <section class="panel checklist"> with its title and body and
//                             returns { destroy() }.
//
// A tick is optimistic and changes its row in place (no re-render), so the check-pop finishes and the
// keyboard focus stays on the check. Every other change re-renders the list from state.tasks.

import { h, wrapField } from '../util.js';
import { api } from '../api.js';
import { state, subscribe, setState, refreshStats } from '../store.js';
import { icons } from '../icons.js';
import { deferredDelete, showError } from '../ui.js';
import { clearedMessage, taskStatus } from '../panel-text.js';

const byPosition = (a, b) => a.position - b.position || a.id - b.id;

export function mountChecklist(section) {
  const status = h('p', { class: 'panel-meta' });
  const meterFill = h('span');
  const list = h('ul', { class: 'tasks', 'aria-label': 'Tasks' });
  const input = h('input', { class: 'add-input', placeholder: 'Add a task', 'aria-label': 'New task', maxlength: 200, autocomplete: 'off' });
  const clearButton = h('button', { class: 'link-btn', type: 'button' }, 'Clear finished tasks');
  const form = h('form', { class: 'add-row' }, input, h('button', { class: 'btn small', type: 'submit' }, icons.plus(16), h('span', {}, 'Add')));
  section.append(
    h('h2', { class: 'panel-title', id: 'checklist-title' }, 'Checklist'),
    h('div', { class: 'panel-body' }, h('div', { class: 'panel-status' }, status, h('div', { class: 'meter', 'aria-hidden': 'true' }, meterFill)), list, form, clearButton),
  );

  const setTasks = (tasks) => setState({ tasks });

  function paintStatus() {
    const { tasks } = state;
    const done = tasks.filter((task) => task.done).length;
    status.textContent = taskStatus(tasks);
    meterFill.style.width = tasks.length ? `${(done / tasks.length) * 100}%` : '0%';
    clearButton.hidden = done === 0;
  }

  function paintRow(row, task) {
    row.classList.toggle('done', task.done);
    const check = row.querySelector('input[type=checkbox]');
    check.checked = task.done;
    check.setAttribute('aria-label', `Done: ${task.text}`);
    check.closest('.check').title = task.done ? 'Mark as not done' : 'Mark as done';
    row.querySelector('.icon-btn').setAttribute('aria-label', `Delete task: ${task.text}`);
  }

  async function tick(row, task, done) {
    task.done = done;
    row.classList.remove('pop');
    if (done) {
      void row.offsetWidth; // restart the animation if the row popped a moment ago
      row.classList.add('pop');
    }
    paintRow(row, task);
    paintStatus();
    try {
      Object.assign(task, await api.tasks.update(task.id, { done }));
      refreshStats().catch(showError);
    } catch (error) {
      task.done = !done;
      row.classList.remove('pop');
      paintRow(row, task);
      paintStatus();
      showError(error);
    }
  }

  async function rename(row, task, text) {
    try {
      Object.assign(task, await api.tasks.update(task.id, { text }));
      paintRow(row, task);
    } catch (error) {
      showError(error);
      renderList(); // state still holds the old text
    }
  }

  function remove(task) {
    deferredDelete({
      message: 'Task deleted.',
      remove: () => setTasks(state.tasks.filter((t) => t !== task)),
      restore: () => setTasks([...state.tasks, task].sort(byPosition)),
      commit: () => api.tasks.remove(task.id),
    });
  }

  function row(task) {
    const li = h('li', { class: 'task' });
    li.append(
      wrapField({ value: task.text, label: 'Task', className: 'task-text', onCommit: (text) => rename(li, task, text) }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (event) => tick(li, task, event.target.checked) }), h('span', { class: 'check-box', 'aria-hidden': 'true' }, icons.check(14))),
      h('button', { class: 'icon-btn quiet', type: 'button', onclick: () => remove(task) }, icons.close(16)),
    );
    paintRow(li, task);
    return li;
  }

  function renderList() {
    list.replaceChildren(...(state.tasks.length ? state.tasks.map(row) : [h('li', { class: 'empty-note' }, 'Write the first small step below.')]));
    paintStatus();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return input.focus();
    try {
      const task = await api.tasks.create(text);
      input.value = '';
      setTasks([...state.tasks, task]);
      list.lastElementChild?.classList.add('arrive');
    } catch (error) {
      showError(error);
    }
  });

  clearButton.addEventListener('click', () => {
    const finished = state.tasks.filter((task) => task.done);
    if (!finished.length) return;
    deferredDelete({
      message: clearedMessage(finished.length),
      remove: () => setTasks(state.tasks.filter((task) => !finished.includes(task))),
      restore: () => setTasks([...state.tasks, ...finished].sort(byPosition)),
      commit: () => Promise.all(finished.map((task) => api.tasks.remove(task.id))),
    });
  });

  const unsubscribe = subscribe((patch) => {
    if ('tasks' in patch) renderList();
  });
  renderList();
  return { destroy: unsubscribe };
}
