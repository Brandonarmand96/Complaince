import{describe,expect,it}from'@jest/globals';import{TaskConflict,nextTaskOccurrence}from'@complyos/runtime/tasks';
describe('recurring task next occurrence',()=>{
 it('preserves Lagos local time across a weekly boundary',()=>{const next=nextTaskOccurrence({frequency:'WEEKLY',interval:1,timezone:'Africa/Lagos',localTime:'09:30',after:new Date('2026-12-11T12:00:00Z')});expect(next.toISOString()).toBe('2026-12-18T08:30:00.000Z')});
 it('uses the new offset across a daylight-saving boundary',()=>{const next=nextTaskOccurrence({frequency:'DAILY',interval:1,timezone:'America/New_York',localTime:'09:00',after:new Date('2026-03-07T15:00:00Z')});expect(next.toISOString()).toBe('2026-03-08T13:00:00.000Z')});
 it('clamps month-end without skipping an occurrence',()=>{const next=nextTaskOccurrence({frequency:'MONTHLY',interval:1,timezone:'UTC',localTime:'09:00',after:new Date('2027-01-31T12:00:00Z')});expect(next.toISOString()).toBe('2027-02-28T09:00:00.000Z')});
 it('rejects invalid timezone and zero interval',()=>{expect(()=>nextTaskOccurrence({frequency:'DAILY',interval:0,timezone:'UTC',localTime:'09:00',after:new Date()})).toThrow(TaskConflict);expect(()=>nextTaskOccurrence({frequency:'DAILY',interval:1,timezone:'Mars/Base',localTime:'09:00',after:new Date()})).toThrow(TaskConflict)});
});
