import { createGuard } from '@intentlayer/dom';

interface Item {
  actionId: string;
  label: string;
}

const slot1 = document.getElementById('slot-1') as HTMLButtonElement;
const slot2 = document.getElementById('slot-2') as HTMLButtonElement;
const region = document.getElementById('region') as HTMLElement;
const swapBtn = document.getElementById('swap-btn') as HTMLButtonElement;
const resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;
const reviewBox = document.getElementById('review') as HTMLElement;
const reviewText = document.getElementById('review-text') as HTMLElement;
const reviewOptions = document.getElementById('review-options') as HTMLElement;
const reviewCancel = document.getElementById('review-cancel') as HTMLButtonElement;
const logEl = document.getElementById('log') as HTMLElement;

let items: [Item, Item] = [
  { actionId: 'contact-asha', label: 'Asha' },
  { actionId: 'contact-neha', label: 'Neha' }
];
const commits: string[] = [];

const guard = createGuard({
  root: region,
  lookbackMs: 300,
  onCommit: (actionId) => {
    commits.push(actionId);
    logEl.textContent = `Simulated log: ${JSON.stringify(commits)}`;
  }
});

function renderRows(): void {
  slot1.textContent = items[0].label;
  slot2.textContent = items[1].label;
  guard.updateBatch([
    { slotId: 'slot-1', actionId: items[0].actionId, element: slot1 },
    { slotId: 'slot-2', actionId: items[1].actionId, element: slot2 }
  ]);
}

function renderReview(): void {
  const pending = guard.getPendingReview();
  if (!pending) {
    reviewBox.hidden = true;
    reviewOptions.innerHTML = '';
    return;
  }
  reviewBox.hidden = false;
  reviewText.textContent = `Target changed from ${pending.previousActionId ?? 'unknown'} to ${pending.currentActionId ?? 'unknown'}.`;
  reviewOptions.innerHTML = '';
  for (const option of pending.options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `Confirm ${option.actionId}`;
    btn.addEventListener('click', () => {
      guard.resolve(pending.token, { type: 'confirm', actionId: option.actionId });
    });
    reviewOptions.appendChild(btn);
  }
}

guard.subscribe(() => {
  renderReview();
});

renderRows();

swapBtn.addEventListener('click', () => {
  items = [items[1], items[0]];
  renderRows();
});

resetBtn.addEventListener('click', () => {
  const pending = guard.getPendingReview();
  if (pending) {
    guard.resolve(pending.token, { type: 'cancel' });
  }
  items = [
    { actionId: 'contact-asha', label: 'Asha' },
    { actionId: 'contact-neha', label: 'Neha' }
  ];
  commits.length = 0;
  logEl.textContent = 'Simulated log: []';
  renderRows();
});

reviewCancel.addEventListener('click', () => {
  const pending = guard.getPendingReview();
  if (pending) {
    guard.resolve(pending.token, { type: 'cancel' });
  }
});

window.addEventListener('beforeunload', () => {
  guard.destroy();
});
