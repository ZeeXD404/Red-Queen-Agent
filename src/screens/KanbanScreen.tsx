import React, { useMemo, useState } from 'react';
import { Bot, Loader2, MessageSquare, Plus, Search, Trash2, X } from 'lucide-react';
import { ScreenTopBar } from '../components/AppShell';
import { useRedQueen } from '../context/RedQueenContext';
import { groupTasksByColumn, KANBAN_COLUMNS, validateKanbanTransition } from '../core/kanbanRules';
import type { KanbanColumnId, KanbanPriority, KanbanTask } from '../core/types';
import { gateway } from '../services/gatewayClient';

export const KanbanScreen: React.FC = () => {
  const { data, refresh, showToast } = useRedQueen();
  const [query, setQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<KanbanPriority | 'all'>('all');
  const [createBoardOpen, setCreateBoardOpen] = useState(false);
  const [boardName, setBoardName] = useState('');
  const [boardDesc, setBoardDesc] = useState('');
  const [boardWip, setBoardWip] = useState(3);

  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<KanbanPriority>('medium');
  const [taskColumn, setTaskColumn] = useState<KanbanColumnId>('todo');
  const [taskTags, setTaskTags] = useState('');

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  const boards = data?.kanbanBoards ?? [];
  const activeBoard = boards.find((b) => b.slug === data?.activeBoardSlug) ?? boards[0];
  const boardTasks = useMemo(
    () => (data?.kanbanTasks ?? []).filter((t) => t.boardSlug === activeBoard?.slug),
    [data?.kanbanTasks, activeBoard?.slug],
  );
  const grouped = useMemo(
    () => groupTasksByColumn(boardTasks, query, priorityFilter),
    [boardTasks, query, priorityFilter],
  );

  const selectedTask = useMemo(
    () => boardTasks.find((t) => t.id === selectedTaskId) ?? null,
    [boardTasks, selectedTaskId],
  );

  const switchBoard = async (slug: string) => {
    try {
      await gateway.rest(`/api/plugins/kanban/boards/${encodeURIComponent(slug)}/switch`, {
        method: 'POST',
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to switch board');
    }
  };

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/plugins/kanban/boards', {
        method: 'POST',
        body: JSON.stringify({
          name: boardName,
          description: boardDesc,
          wipLimitInProgress: boardWip,
        }),
      });
      setCreateBoardOpen(false);
      setBoardName('');
      setBoardDesc('');
      await refresh();
      showToast('Board created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create board');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await gateway.rest('/api/plugins/kanban/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle,
          description: taskDesc,
          priority: taskPriority,
          column: taskColumn,
          tags: taskTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      setCreateTaskOpen(false);
      setTaskTitle('');
      setTaskDesc('');
      setTaskTags('');
      await refresh();
      showToast('Task added to board');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create task');
    }
  };

  const moveTaskColumn = async (task: KanbanTask, targetCol: KanbanColumnId) => {
    if (!activeBoard) return;
    const check = validateKanbanTransition(task, targetCol, activeBoard, boardTasks);
    if (!check.allowed) {
      showToast(check.reason || 'Transition blocked');
      return;
    }
    try {
      await gateway.rest(`/api/plugins/kanban/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ column: targetCol }),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Move failed');
    }
  };

  const updateTaskField = async (taskId: string, patch: Partial<KanbanTask>) => {
    try {
      await gateway.rest(`/api/plugins/kanban/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const dispatchWorker = async (task: KanbanTask) => {
    setDispatchingId(task.id);
    try {
      await gateway.rest(`/api/plugins/kanban/tasks/${encodeURIComponent(task.id)}/dispatch`, {
        method: 'POST',
      });
      await refresh();
      showToast(`Worker completed execution on "${task.title}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Worker dispatch failed');
    } finally {
      setDispatchingId(null);
    }
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !commentInput.trim()) return;
    try {
      await gateway.rest(`/api/plugins/kanban/tasks/${encodeURIComponent(selectedTask.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentInput.trim(), author: 'Operator' }),
      });
      setCommentInput('');
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Comment failed');
    }
  };

  const deleteTask = async (id: string) => {
    try {
      await gateway.rest(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setSelectedTaskId(null);
      await refresh();
      showToast('Task removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const priorityTone = (p: KanbanPriority) => {
    if (p === 'urgent') return 'text-[var(--rq-error)]';
    if (p === 'high') return 'text-[var(--rq-warning)]';
    if (p === 'medium') return 'text-[var(--rq-info)]';
    return 'text-[var(--rq-on-surface-variant)]';
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <ScreenTopBar
        title="Kanban Orchestration"
        subtitle={
          activeBoard
            ? `${activeBoard.name} · WIP limit ${activeBoard.wipLimitInProgress} · ${boardTasks.length} tasks`
            : 'Task orchestration board'
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateBoardOpen(true)}
              className="min-h-[40px] px-3 rounded-xl border border-[var(--rq-outline-variant)] text-xs font-medium hover:bg-[var(--rq-surface-high)] whitespace-nowrap"
            >
              + Board
            </button>
            <button
              type="button"
              onClick={() => setCreateTaskOpen(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Task
            </button>
          </div>
        }
      />

      {/* Toolbar */}
      <div className="shrink-0 px-4 py-3 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] flex flex-wrap items-center gap-3">
        <select
          aria-label="Select Kanban Board"
          value={activeBoard?.slug ?? ''}
          onChange={(e) => switchBoard(e.target.value)}
          className="px-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm font-medium"
        >
          {boards.map((b) => (
            <option key={b.slug} value={b.slug}>
              {b.name}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--rq-on-surface-variant)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tasks…"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
          />
        </div>

        <select
          aria-label="Filter by Priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as KanbanPriority | 'all')}
          className="px-3 py-2 rounded-xl bg-[var(--rq-surface-container)] border border-[var(--rq-outline-variant)] text-sm"
        >
          <option value="all">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {/* 5-Column Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-4">
        <div className="h-full flex gap-3 min-w-[920px]">
          {KANBAN_COLUMNS.map((col) => {
            const colTasks = grouped[col.id];
            const wipWarning =
              col.id === 'in_progress' &&
              activeBoard &&
              colTasks.length >= activeBoard.wipLimitInProgress;
            return (
              <div
                key={col.id}
                className="flex-1 min-w-[180px] flex flex-col rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-low)] overflow-hidden"
              >
                <div className="px-3.5 py-2.5 border-b border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] flex items-center justify-between">
                  <span className="font-display text-sm font-semibold">{col.label}</span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      wipWarning ? 'text-[var(--rq-warning)] font-semibold' : 'text-[var(--rq-on-surface-variant)]'
                    }`}
                  >
                    {colTasks.length}
                    {col.id === 'in_progress' && activeBoard ? `/${activeBoard.wipLimitInProgress}` : ''}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
                  {colTasks.map((task) => {
                    const isDispatching = dispatchingId === task.id || task.workerStatus === 'running';
                    return (
                      <div
                        key={task.id}
                        onClick={() => setSelectedTaskId(task.id)}
                        className="cursor-pointer rounded-xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] hover:border-[var(--rq-primary)] p-3 space-y-2 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-medium leading-snug">{task.title}</h3>
                          <span className={`text-[11px] uppercase font-mono shrink-0 ${priorityTone(task.priority)}`}>
                            {task.priority}
                          </span>
                        </div>
                        {task.description && (
                          <p className="text-xs text-[var(--rq-on-surface-variant)] line-clamp-2">
                            {task.description}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--rq-on-surface-variant)]">
                          <span className="truncate">{task.assignee}</span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            {task.comments.length > 0 && (
                              <span className="inline-flex items-center gap-0.5">
                                <MessageSquare className="w-3 h-3" /> {task.comments.length}
                              </span>
                            )}
                            {isDispatching && (
                              <span className="inline-flex items-center gap-1 text-[var(--rq-primary)]">
                                <Loader2 className="w-3 h-3 animate-spin" /> Worker
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Task Detail Modal */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[88vh] rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--rq-outline-variant)] flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold truncate">{selectedTask.title}</h2>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={dispatchingId === selectedTask.id || selectedTask.workerStatus === 'running'}
                  onClick={() => dispatchWorker(selectedTask)}
                  className="min-h-[36px] px-3 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  {dispatchingId === selectedTask.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bot className="w-3.5 h-3.5" />
                  )}
                  Dispatch Worker
                </button>
                <button
                  type="button"
                  onClick={() => deleteTask(selectedTask.id)}
                  aria-label="Delete task"
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center text-[var(--rq-error)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTaskId(null)}
                  aria-label="Close modal"
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-[var(--rq-outline-variant)] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rq-on-surface-variant)]">Column</label>
                  <select
                    value={selectedTask.column}
                    onChange={(e) => moveTaskColumn(selectedTask, e.target.value as KanbanColumnId)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  >
                    {KANBAN_COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rq-on-surface-variant)]">Priority</label>
                  <select
                    value={selectedTask.priority}
                    onChange={(e) =>
                      updateTaskField(selectedTask.id, { priority: e.target.value as KanbanPriority })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rq-on-surface-variant)]">Assignee</label>
                  <input
                    value={selectedTask.assignee}
                    onChange={(e) => updateTaskField(selectedTask.id, { assignee: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--rq-on-surface-variant)]">Description</label>
                <p className="text-sm text-[var(--rq-on-surface)] bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] rounded-xl p-3 whitespace-pre-wrap">
                  {selectedTask.description || 'No description provided.'}
                </p>
              </div>

              {selectedTask.workerLog && selectedTask.workerLog.length > 0 && (
                <div className="space-y-1">
                  <label className="text-xs text-[var(--rq-on-surface-variant)]">Autonomous Worker Log</label>
                  <pre className="p-3 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-xs font-mono whitespace-pre-wrap max-h-40 overflow-auto">
                    {selectedTask.workerLog.join('\n')}
                  </pre>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs text-[var(--rq-on-surface-variant)]">
                  Activity & Comments ({selectedTask.comments.length})
                </label>
                <div className="space-y-2">
                  {selectedTask.comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs text-[var(--rq-on-surface-variant)]">
                        <span className="font-semibold text-[var(--rq-on-surface)]">{c.author}</span>
                        <span>{new Date(c.timestamp).toLocaleString()}</span>
                      </div>
                      <p className="text-sm whitespace-pre-wrap">{c.content}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={addComment} className="flex gap-2 pt-1">
                  <input
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder="Add operator note…"
                    className="flex-1 px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-xs font-medium"
                  >
                    Post
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Board Modal */}
      {createBoardOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateBoard}
            className="w-full max-w-md rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold">Create Kanban Board</h2>
            <input
              required
              value={boardName}
              onChange={(e) => setBoardName(e.target.value)}
              placeholder="Board name (e.g. Red Queen Sprint)"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <input
              value={boardDesc}
              onChange={(e) => setBoardDesc(e.target.value)}
              placeholder="Description"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <div className="space-y-1">
              <label className="text-xs text-[var(--rq-on-surface-variant)]">In-Progress WIP Limit</label>
              <input
                type="number"
                min={1}
                max={20}
                value={boardWip}
                onChange={(e) => setBoardWip(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateBoardOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Create Board
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Task Modal */}
      {createTaskOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTask}
            className="w-full max-w-lg rounded-2xl border border-[var(--rq-outline-variant)] bg-[var(--rq-surface-container)] p-5 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold">Create Kanban Task</h2>
            <input
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <textarea
              rows={3}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Execution specification and acceptance criteria…"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={taskColumn}
                onChange={(e) => setTaskColumn(e.target.value as KanbanColumnId)}
                className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              >
                {KANBAN_COLUMNS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as KanbanPriority)}
                className="px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <input
              value={taskTags}
              onChange={(e) => setTaskTags(e.target.value)}
              placeholder="Comma-separated tags (e.g. security, agent)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--rq-surface-low)] border border-[var(--rq-outline-variant)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateTaskOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--rq-outline-variant)] text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[var(--rq-primary)] text-[var(--rq-on-primary)] text-sm font-medium"
              >
                Add Task
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
