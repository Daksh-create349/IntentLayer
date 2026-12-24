export type ScenarioId = 'contacts' | 'files';

export interface ScenarioItem {
  readonly actionId: string;
  readonly label: string;
  readonly meta: string;
  readonly badge: string;
}

export interface ScenarioConfig {
  readonly id: ScenarioId;
  readonly tabLabel: string;
  readonly regionTitle: string;
  readonly operationLabel: string;
  readonly notice: string;
  readonly initialItems: readonly [ScenarioItem, ScenarioItem];
  readonly reviewQuestion: string;
  readonly reviewDescription: (fromLabel: string, toLabel: string) => string;
  readonly confirmVerb: (label: string) => string;
  readonly commitVerb: (label: string) => string;
}

export const SCENARIOS: Record<ScenarioId, ScenarioConfig> = {
  contacts: {
    id: 'contacts',
    tabLabel: 'Contacts',
    regionTitle: 'Demo message recipients',
    operationLabel: 'Send demo message',
    notice: 'Local simulation with fictional contacts. No messages are sent.',
    initialItems: [
      {
        actionId: 'contact-asha',
        label: 'Asha',
        meta: 'ID: contact-asha',
        badge: 'A'
      },
      {
        actionId: 'contact-neha',
        label: 'Neha',
        meta: 'ID: contact-neha',
        badge: 'N'
      }
    ],
    reviewQuestion: 'Confirm recipient',
    reviewDescription: (fromLabel, toLabel) =>
      `The first row changed from ${fromLabel} to ${toLabel}. Who should receive this demo message?`,
    confirmVerb: (label) => `Send to ${label}`,
    commitVerb: (label) => `Demo message logged for ${label}`
  },
  files: {
    id: 'files',
    tabLabel: 'Files',
    regionTitle: 'Demo project files',
    operationLabel: 'Move to demo trash',
    notice: 'Local simulation with fictional files. No real files are touched.',
    initialItems: [
      {
        actionId: 'file-report',
        label: 'Report.pdf',
        meta: 'ID: file-report',
        badge: 'R'
      },
      {
        actionId: 'file-budget',
        label: 'Budget.pdf',
        meta: 'ID: file-budget',
        badge: 'B'
      }
    ],
    reviewQuestion: 'Confirm file action',
    reviewDescription: (fromLabel, toLabel) =>
      `The first row changed from ${fromLabel} to ${toLabel}. Which file should move to demo trash?`,
    confirmVerb: (label) => `Move ${label} to demo trash`,
    commitVerb: (label) => `Demo trash action logged for ${label}`
  }
};

export function findItemLabel(
  scenario: ScenarioConfig,
  actionId: string | null | undefined,
  extraItems?: readonly ScenarioItem[]
): string {
  if (!actionId) return 'Unknown item';
  const pool = extraItems ? [...extraItems, ...scenario.initialItems] : scenario.initialItems;
  const found = pool.find((item) => item.actionId === actionId);
  return found ? found.label : actionId;
}
