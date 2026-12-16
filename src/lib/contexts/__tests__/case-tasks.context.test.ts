import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '$lib/types/resources/task';

vi.mock('$lib/services/case-tasks.service', () => ({
	CaseTasksService: { get: vi.fn(), update: vi.fn(), list: vi.fn() }
}));

import { CaseTasksService } from '$lib/services/case-tasks.service';
import { createCaseTasksContext } from '../case-tasks.context.svelte';

const get = vi.mocked(CaseTasksService.get);
const update = vi.mocked(CaseTasksService.update);
const list = vi.mocked(CaseTasksService.list);
const task: Task = {
	id: 42,
	task_uuid: 'eb626d0e-ab81-4137-a8ee-33cfd452df21',
	task_title: 'Check the incident timeline',
	task_description: 'Review the logs',
	task_tags: 'timeline',
	task_open_date: '2026-01-07T13:57:05',
	task_status_id: 2,
	status: null,
	task_assignees: null,
	task_assignees_id: [3, 5],
	case: null,
	custom_attributes: null,
	modification_history: null
};
const attributes = { custom_attributes: { triage: { phase: 'review' } } };

beforeEach(() => {
	vi.resetAllMocks();
	get.mockResolvedValue({ ok: true, status: 200, data: task });
	update.mockResolvedValue({ ok: true, status: 200, data: { ...task, ...attributes } });
});

describe('patchTask', () => {
	it('sends the required PUT fields from the current task when saving custom attributes', async () => {
		const ctx = createCaseTasksContext(() => 7);
		ctx.byId[42] = { ...task, task_title: 'Old title', task_status_id: 1, task_assignees_id: [3] };
		const options = { headers: { 'Accept-Language': 'en' } };

		const saved = await ctx.patchTask(42, attributes, options);

		expect(get).toHaveBeenCalledWith(7, 42, options);
		expect(update).toHaveBeenCalledWith(
			7,
			42,
			{
				task_title: task.task_title,
				task_status_id: 2,
				task_assignees_id: [3, 5],
				...attributes
			},
			options
		);
		expect(saved?.custom_attributes).toEqual(attributes.custom_attributes);
		expect(ctx.byId[42]).toEqual(saved);
	});

	it('respects explicit status changes and an empty assignee list', async () => {
		const ctx = createCaseTasksContext(() => 7);
		const change = { ...attributes, task_status_id: 4, task_assignees_id: [] };
		await ctx.patchTask(42, change);
		expect(update).toHaveBeenCalledWith(7, 42, { task_title: task.task_title, ...change }, {});
	});

	it('does not fetch again for a complete edit', async () => {
		const ctx = createCaseTasksContext(() => 7);
		const body = { task_title: 'New title', task_status_id: 1, task_assignees_id: [8] };
		await ctx.patchTask(42, body);
		expect(get).not.toHaveBeenCalled();
		expect(update).toHaveBeenCalledWith(7, 42, body, {});
	});

	it('does not clear assignments when the current list is unknown', async () => {
		get.mockResolvedValue({ ok: true, status: 200, data: { ...task, task_assignees_id: null } });
		const ctx = createCaseTasksContext(() => 7);
		expect(await ctx.patchTask(42, attributes)).toBeNull();
		expect(update).not.toHaveBeenCalled();
	});

	it('does not write after a failed read', async () => {
		get.mockResolvedValue({ ok: false, status: 404, data: null });
		const ctx = createCaseTasksContext(() => 7);
		expect(await ctx.patchTask(42, attributes)).toBeNull();
		expect(update).not.toHaveBeenCalled();
	});

	it('reports a rejected save even if refreshing returns the original task', async () => {
		const ctx = createCaseTasksContext(() => 7);
		ctx.byId[42] = task;
		update.mockResolvedValue({ ok: false, status: 400, data: null });
		list.mockResolvedValue({
			ok: true,
			status: 200,
			data: { total: 1, data: [task], current_page: 1, next_page: null, last_page: 1 }
		});
		expect(await ctx.patchTask(42, attributes)).toBeNull();
		expect(ctx.byId[42].custom_attributes).toBeNull();
	});

	it('does not write if the active case changes during the read', async () => {
		let caseId = 7;
		const ctx = createCaseTasksContext(() => caseId);
		const result = ctx.patchTask(42, attributes);
		caseId = 8;
		expect(await result).toBeNull();
		expect(update).not.toHaveBeenCalled();
	});

	it('restores the previous task if both saving and refreshing fail', async () => {
		const ctx = createCaseTasksContext(() => 7);
		ctx.byId[42] = task;
		update.mockResolvedValue({ ok: false, status: 400, data: null });
		list.mockResolvedValue({ ok: false, status: 503, data: null });

		expect(await ctx.patchTask(42, attributes)).toBeNull();
		expect(ctx.byId[42]).toEqual(task);
	});

	it('does not fill in unrelated bulk status or assignment updates', async () => {
		const ctx = createCaseTasksContext(() => 7);
		await ctx.patchTask(42, { task_status_id: 3 });
		await ctx.patchTask(42, { task_assignees_id: [7] });

		expect(get).not.toHaveBeenCalled();
		expect(update).toHaveBeenNthCalledWith(1, 7, 42, { task_status_id: 3 }, {});
		expect(update).toHaveBeenNthCalledWith(2, 7, 42, { task_assignees_id: [7] }, {});
	});

	it('does not repopulate a reset case after the write completes', async () => {
		let caseId = 7;
		const ctx = createCaseTasksContext(() => caseId);
		update.mockImplementationOnce(async () => {
			caseId = 8;
			ctx.reset();
			return { ok: true, status: 200, data: task };
		});

		expect(await ctx.patchTask(42, attributes)).toBeNull();
		expect(ctx.byId[42]).toBeUndefined();
	});
});
