import type { KanbanBoard, KanbanColumnId, KanbanPriority, KanbanTask } from './types';

export const KANBAN_COLUMNS: Array<{ id: KanbanColumnId; label: string }> = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'review', label: 'Review' },
  { id: 'done', label: 'Done' },
];

const PRIORITY_RANK: Record<KanbanPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export interface TransitionCheckResult {
  allowed: boolean;
  reason?: string;
}

export function validateKanbanTransition(
  task: KanbanTask,
  targetColumn: KanbanColumnId,
  board: KanbanBoard,
  allBoardTasks: KanbanTask[],
): TransitionCheckResult {
  if (task.column === targetColumn) {
    return { allowed: true };
  }

  // Do not allow moving a currently running autonomous worker directly back to backlog
  if (task.workerStatus === 'running' && targetColumn === 'backlog') {
    return {
      allowed: false,
      reason: 'Cannot move task to Backlog while an agent worker is actively running on it.',
    };
  }

  // Check WIP limit when moving into in_progress
  if (targetColumn === 'in_progress' && board.wipLimitInProgress > 0) {
    const activeCount = allBoardTasks.filter(
      (t) => t.id !== task.id && t.column === 'in_progress',
    ).length;
    if (activeCount >= board.wipLimitInProgress) {
      return {
        allowed: false,
        reason: `In Progress WIP limit (${board.wipLimitInProgress}) reached on "${board.name}".`,
      };
    }
  }

  return { allowed: true };
}

export function sortKanbanTasks(tasks: KanbanTask[]): KanbanTask[] {
  return [...tasks].sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    return b.updatedAt - a.updatedAt;
  });
}

export function groupTasksByColumn(
  tasks: KanbanTask[],
  query = '',
  priorityFilter: KanbanPriority | 'all' = 'all',
): Record<KanbanColumnId, KanbanTask[]> {
  const q = query.trim().toLowerCase();
  const grouped: Record<KanbanColumnId, KanbanTask[]> = {
    backlog: [],
    todo: [],
    in_progress: [],
    review: [],
    done: [],
  };

  for (const task of tasks) {
    if (priorityFilter !== 'all' && task.priority !== priorityFilter) continue;
    if (
      q &&
      !task.title.toLowerCase().includes(q) &&
      !task.description.toLowerCase().includes(q) &&
      !task.assignee.toLowerCase().includes(q) &&
      !task.tags.some((tag) => tag.toLowerCase().includes(q))
    ) {
      continue;
    }
    grouped[task.column].push(task);
  }

  for (const col of KANBAN_COLUMNS) {
    grouped[col.id] = sortKanbanTasks(grouped[col.id]);
  }
  return grouped;
}
