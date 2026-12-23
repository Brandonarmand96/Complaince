import{describe,expect,test}from'@jest/globals';
import{ingestFixture,normalizeIngestRecord,validateIngestPayload}from'@complyos/runtime/security-ingest';
import{evaluateAutomatedCheck}from'@complyos/runtime/automated-checks';
describe('generic security ingest fixtures',()=>{
 for(const type of['SIEM','EDR','VULNERABILITY_SCANNER','TICKETING','SECURITY_AWARENESS'])test(`${type} fixture validates and preserves provenance`,()=>{const fixture=ingestFixture(type);expect(validateIngestPayload(fixture)).toEqual(fixture);expect(normalizeIngestRecord(type,fixture)).toMatchObject({sourceType:type,sourceReference:'fixture://security-event',occurredAt:fixture.occurredAt})});
 test('invalid payloads are rejected',()=>{expect(()=>validateIngestPayload({messageId:'x'})).toThrow();expect(()=>validateIngestPayload({...ingestFixture('SIEM'),occurredAt:'not-a-date'})).toThrow();expect(()=>validateIngestPayload({...ingestFixture('SIEM'),controlReferences:[3]})).toThrow()});
});
describe('automated check evaluators',()=>{
 const now=new Date('2026-06-01T00:00:00Z'),fresh='2026-05-31T00:00:00Z';
 const cases=[
  ['ADMIN_MFA_ENABLED',{isAdmin:true,mfaEnrolled:true},{isAdmin:true,mfaEnrolled:false}],
  ['CLOUD_STORAGE_NOT_PUBLIC',{public:false},{public:true}],
  ['BACKUPS_ENABLED',true,false],
  ['AUDIT_LOGS_ENABLED','ENABLED','DISABLED'],
  ['PASSWORD_POLICY_MET',{minimumLength:14,mfaRequired:true},{minimumLength:8,mfaRequired:false}],
  ['CRITICAL_VULNERABILITIES_RESOLVED',{openCritical:0},{openCritical:1}],
  ['GITHUB_BRANCH_PROTECTION_ENABLED',true,false],
  ['ENCRYPTION_ENABLED','COMPLIANT','DISABLED'],
  ['NO_RISKY_PUBLIC_SECURITY_GROUP_PORTS',{publicPorts:[443]},{publicPorts:[22,443]}],
  ['USERS_REVIEWED_RECENTLY',{reviewedAt:'2026-05-01T00:00:00Z'},{reviewedAt:'2025-01-01T00:00:00Z'}]
 ];
 for(const[key,good,bad]of cases)test(`${key} distinguishes pass, fail, missing, stale and provider error`,()=>{const observation=value=>[{state:'OBSERVED',observedAt:fresh,value}];expect(evaluateAutomatedCheck(key,observation(good),{now}).status).toBe('PASS');expect(evaluateAutomatedCheck(key,observation(bad),{now}).status).toBe('FAIL');expect(evaluateAutomatedCheck(key,[],{now}).status).toBe('UNKNOWN');expect(evaluateAutomatedCheck(key,[{state:'OBSERVED',observedAt:'2020-01-01T00:00:00Z',value:good}],{now}).status).toBe('UNKNOWN');expect(evaluateAutomatedCheck(key,[{state:'ERROR',observedAt:fresh,error:'provider failed'}],{now}).status).toBe('ERROR')});
});
