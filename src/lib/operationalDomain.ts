import {getHolidayInfo} from './holidays';
import type {BoardFilter, OperationalBoard, OperationalDetail, OperationalPieceSummary} from './operational';

export const stages = [
  ['sold', 'Vendido'], ['measurement', 'Medição'], ['executive', 'Projeto Executivo'],
  ['approval', 'Aprovação'], ['ready', 'Executivo Pronto'], ['cutting', 'Corte'],
  ['finishing', 'Acabamento'], ['assembly', 'Montagem'], ['inspection', 'Conferência'],
  ['final_finishing', 'Acabamento Final'], ['delivery', 'Entrega'], ['installation', 'Instalação'],
  ['completed', 'Finalizado'], ['aftercare', 'Pós-Instalação'],
] as const;
export type Stage = typeof stages[number][0];
export const stageLabel = (key: string) => stages.find(([id]) => id === key)?.[1] || key;
export function summarizeOperationalPieces(detail: OperationalDetail): OperationalPieceSummary {
  const summary: OperationalPieceSummary = {pending: 0, installed: 0, stages: {}};
  if (detail.card.stage === 'completed') return summary;
  for (const piece of detail.pieces) {
    if (piece.installed) summary.installed++;
    else {
      summary.pending++;
      summary.stages[piece.stage] = (summary.stages[piece.stage] || 0) + 1;
    }
  }
  return summary;
}
export function updateOperationalPieceSummary(summary: OperationalPieceSummary | undefined, previous: OperationalDetail | undefined, next: OperationalDetail): OperationalPieceSummary | undefined {
  if (!summary || !previous) return summary;
  const before = summarizeOperationalPieces(previous), after = summarizeOperationalPieces(next);
  return {
    pending: summary.pending - before.pending + after.pending,
    installed: summary.installed - before.installed + after.installed,
    stages: Object.fromEntries(stages.map(([stage]) => [stage, (summary.stages[stage] || 0) - (before.stages[stage] || 0) + (after.stages[stage] || 0)])),
  };
}
const flowStages = stages.filter(([id]) => id !== 'aftercare').map(([id]) => id);
export const stageTargets = (current: Stage): Stage[] => {
  if (current === 'aftercare') return ['aftercare'];
  return flowStages as Stage[];
};
export const isNormalStageMove = (current: Stage, target: Stage) => {
  if (current === 'aftercare' || target === 'aftercare') return false;
  const currentIndex = flowStages.indexOf(current);
  const targetIndex = flowStages.indexOf(target);
  return currentIndex >= 0 && targetIndex === currentIndex + 1;
};
export const canScheduleMeasurement = (stage: Stage) => ['sold', 'measurement'].includes(stage);
export const canScheduleInstallation = (stage: Stage) => ['delivery', 'installation'].includes(stage);
export const canRegisterInstallation = (stage: Stage) => stage === 'installation';
export const canRegisterPieceInstallation = (contractStage: Stage, pieceStage: Stage) => contractStage === 'installation' || pieceStage === 'installation';
export const canFinalize = (stage: Stage, installed: number, total: number) => stage === 'installation' && total > 0 && installed === total;
export const priorities = {normal: 'Normal', high: 'Alta', urgent: 'Urgente'} as const;
export const dependencyTypes = {furniture: 'Móveis', sink: 'Cuba', appliance: 'Eletrodoméstico', metalwork: 'Serralheria', civil: 'Obra civil', client: 'Cliente', other: 'Outro'};
export const blockTypes = {client: 'Cliente', furniture: 'Móveis', material: 'Material', civil: 'Obra civil', supplier: 'Fornecedor', payment: 'Pagamento', other: 'Outro'};
export const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const parseDay = (key: string) => new Date(`${key}T12:00:00`);
export const isBusinessDay = (date: Date, city = '') => date.getDay() !== 0 && date.getDay() !== 6 && !getHolidayInfo(date, city).isHoliday;
export function addBusinessDays(key: string, days: number, city = '') {
  const date = parseDay(key);
  for (let count = 0; count < days;) {
    date.setDate(date.getDate() + 1);
    if (isBusinessDay(date, city)) count++;
  }
  return dateKey(date);
}
export function businessDaysBetween(from: string, to: string, city = '') {
  if (from > to) return -businessDaysBetween(to, from, city);
  const date = parseDay(from);
  let count = 0;
  while (dateKey(date) < to) {
    date.setDate(date.getDate() + 1);
    if (isBusinessDay(date, city)) count++;
  }
  return count;
}
export const deadlineStatus = (days: number | null, attention: number, urgent: number) => days === null ? 'none' : days < 0 ? 'late' : days <= urgent ? 'urgent' : days <= attention ? 'attention' : 'normal';
export type StructuredDeadlineInput = {
  measurement_date?: string | null;
  executive_budget_days?: number | string | null;
  executive_signed_on?: string | null;
  production_budget_days?: number | string | null;
};
const toPositiveInteger = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 365 ? parsed : null;
};
const validDeadlineDay = (value?: string | null) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parseDay(value).getTime()) && dateKey(parseDay(value)) === value;
export function calculateStructuredDeadlines(input: StructuredDeadlineInput, city = '') {
  const executiveDays = toPositiveInteger(input.executive_budget_days);
  const productionDays = toPositiveInteger(input.production_budget_days);
  return {
    executive_due_date: validDeadlineDay(input.measurement_date) && executiveDays ? addBusinessDays(input.measurement_date!, executiveDays, city) : null,
    production_due_date: validDeadlineDay(input.executive_signed_on) && productionDays ? addBusinessDays(input.executive_signed_on!, productionDays, city) : null,
  };
}

export const safeDriveUrl = (value?: string | null) => {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(url.hostname) ? url.href : null;
  } catch { return null; }
};
export function filterOperationalBoard(board: OperationalBoard, filter: BoardFilter, today = new Date()): OperationalBoard {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const start = new Date(today); start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const end = new Date(start); end.setDate(start.getDate() + 6);
  const key = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const inWeek = (value: string | null) => !!value && value >= key(start) && value <= key(end);
  const cards = board.cards.filter(card =>
    (!filter.search || normalize(`${card.client_name} ${card.contract_number}`).includes(normalize(filter.search))) &&
    (!filter.stage || card.stage === filter.stage) && (!filter.priority || card.priority === filter.priority) &&
    (filter.completed || filter.stage === 'completed' || card.stage !== 'completed') &&
    (!filter.situation || (filter.situation === 'late' ? (card.remaining_days ?? 0) < 0 :
      filter.situation === 'blocked' ? card.blocked || card.dependent_count > 0 :
      filter.situation === 'measurement' ? inWeek(card.measurement_date) :
      filter.situation === 'installation' ? inWeek(card.installation_date) : card.stage !== 'completed')));
  return {...board, total: cards.length, cards: cards.slice(filter.offset || 0, (filter.offset || 0) + 100)};
}
