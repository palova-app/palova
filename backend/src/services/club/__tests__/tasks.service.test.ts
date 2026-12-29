import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { TasksService } from '../tasks.service';
import { CounterSearchService } from '../counterSearch.service';

const tasks = new TasksService();
describe('task validation before database writes', () => {
  it.each([null, [], {}, { title: '' }, { title: 4 }, { title: 'x'.repeat(161) }, { title: 'A', note: 'x'.repeat(4001) },
    { title: 'A', status: 'UNKNOWN' }, { title: 'A', dueDate: '2026-02-30' }, { title: 'A', dueDate: '2026-1-2' },
    { title: 'A', dueDate: 2 }, { title: 'A', status: 'DEFERRED' }, { title: 'A', assigneeId: {} }, { title: 'A', clubId: 'foreign' },
  ])('rejects invalid creation %j', async (body) => {
    await expect(tasks.create('a', 'staff', body)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
  it.each([{ title: 'A' }, { version: 0, title: 'A' }, { version: 1.5, title: 'A' }, { version: '1', title: 'A' }, { version: 1 }, { version: 1, updatedById: 'other' }])('requires a valid expected version and mutable fields %j', async (body) => {
    await expect(tasks.update('a', 'staff', 'task', body)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
  it.each([{ page: '-1' }, { page: '1.5' }, { page: '1000000' }, { page: ['1'] }, { assignee: 'foreign' }, { view: 'all' }])('rejects unbounded or invalid filters %j', async (query) => {
    await expect(tasks.list('a', 'staff', query)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
describe('counter search validation', () => {
  it.each([null, ['Martin'], '', ' ', 'a', 'x'.repeat(101)])('rejects invalid query %j before reading private data', async (query) => {
    await expect(new CounterSearchService().search('a', query)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});
