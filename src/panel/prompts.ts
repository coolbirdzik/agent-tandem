// Questions and approval requests from the agent.
import type { ViewState } from '../core/types';
import type { PromptAnswer } from '../providers/chat';
import { createElement as create, reconcileChildren } from '../ui/foundation/dom';
import { button, element, send } from './context';
import { approvalPrompts } from './dialogs';

let promptRevision = '';
export function renderPrompts(state: ViewState) {
  const prompts = JSON.stringify(state.chat?.prompts ?? []);
  if (prompts !== promptRevision) {
    promptRevision = prompts;
    const container = element('agent-prompts');
    const previous = new Map([...container.children, ...approvalPrompts.children].map(node => [(node as HTMLElement).dataset.prompt, node]));
    const questions: HTMLElement[] = [], approvals: HTMLElement[] = [];
    for (const prompt of state.chat?.prompts ?? []) {
      const cards = prompt.questions ? questions : approvals;
      const signature = JSON.stringify(prompt), existing = previous.get(signature);
      if (existing) { cards.push(existing as HTMLElement); continue; }
      const card = create('form', undefined, 'agent-prompt'); card.dataset.prompt = signature; card.append(create('h3', prompt.title));
      if (prompt.detail) { const detail = create('details'); detail.append(create('summary', 'View action'), create('pre', prompt.detail)); card.append(detail); }
      const fields = new Map<string, { text: HTMLInputElement; choices: HTMLInputElement[] }>();
      for (const q of prompt.questions ?? []) {
        const field = create('fieldset', undefined, 'agent-question'); field.dataset.questionId = q.id;
        if (q.header) field.append(create('div', q.header, 'question-header'));
        field.append(create('legend', q.question));
        if (q.multiSelect) field.append(create('p', 'Select one or more options.', 'question-description'));
        const choices: HTMLInputElement[] = [];
        for (const option of q.options ?? []) {
          const label = create('label', undefined, 'question-option'), choice = create('input');
          choice.type = q.multiSelect ? 'checkbox' : 'radio'; choice.name = `${prompt.id}:${q.id}`; choice.value = option.label;
          const copy = create('span', undefined, 'question-option-copy'); copy.append(create('span', option.label));
          if (option.description) copy.append(create('span', option.description, 'question-description'));
          label.append(choice, copy); field.append(label); choices.push(choice);
        }
        const label = create('label', q.options?.length ? 'Other answer' : 'Your answer', 'question-custom'), input = create('input');
        input.name = q.id; input.type = q.isSecret ? 'password' : 'text'; input.autocomplete = 'off';
        input.required = !choices.length; input.placeholder = q.options?.length ? 'Or type your own answer…' : 'Type your answer…';
        input.oninput = () => { input.setCustomValidity(''); if (!q.multiSelect && input.value.trim()) choices.forEach(choice => { choice.checked = false; }); };
        choices.forEach(choice => { choice.onchange = () => { input.setCustomValidity(''); if (!q.multiSelect) input.value = ''; }; });
        label.append(input); field.append(label); card.append(field); fields.set(q.id, { text: input, choices });
      }
      const actions = create('div', undefined, prompt.questions ? 'actions' : 'confirmation-actions');
      if (prompt.questions) {
        const answer = button('Reply', () => undefined); answer.type = 'submit'; actions.append(answer);
        card.onsubmit = event => {
          event.preventDefault(); const answers: NonNullable<PromptAnswer['answers']> = {};
          for (const q of prompt.questions!) {
            const { text, choices } = fields.get(q.id)!, custom = text.value.trim();
            const selected = choices.filter(choice => choice.checked).map(choice => choice.value);
            const values = q.multiSelect ? [...selected, ...(custom ? [custom] : [])] : custom ? [custom] : selected;
            if (!values.length) { text.setCustomValidity('Choose an option or type an answer.'); text.reportValidity(); return; }
            answers[q.id] = q.multiSelect ? values : values[0]!;
          }
          send('answerAgent', { id: prompt.id, answers });
        };
      } else {
        const decline = button('Decline', () => send('answerAgent', { id: prompt.id, allow: false })), allow = button('Allow once', () => send('answerAgent', { id: prompt.id, allow: true })); decline.type = allow.type = 'button'; actions.append(decline, allow);
        allow.classList.add('primary');
        for (const option of prompt.allowOptions ?? []) {
          const remember = button(option.label, () => send('answerAgent', { id: prompt.id, allow: true, allowScope: option.scope }));
          remember.type = 'button'; remember.title = option.description; actions.append(remember);
          card.append(create('p', `${option.label}: ${option.description}`, 'permission-scope'));
        }
      }
      card.append(actions); cards.push(card);
    }
    reconcileChildren(container, questions);
    reconcileChildren(approvalPrompts, approvals);
  }
}
