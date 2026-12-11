import { describe, expect, it } from '@jest/globals';
import { AssessmentConflict, assessmentResponseTypes, validateQuestionConstraints, validateResponseValue } from '@complyos/runtime/assessments';

describe('assessment question definitions', () => {
  it('represents every supported response type', () => {
    expect(assessmentResponseTypes).toEqual([
      'YES_NO','MULTIPLE_CHOICE','FREE_TEXT','NUMERIC','DATE','FILE_UPLOAD',
      'RISK_RATING','MATURITY','COMPLIANCE_STATUS'
    ]);
  });

  it.each([
    ['YES_NO',{}],
    ['MULTIPLE_CHOICE',{options:['Pass','Fail'],allowMultiple:false}],
    ['FREE_TEXT',{minLength:2,maxLength:500}],
    ['NUMERIC',{min:0,max:100,precision:2}],
    ['DATE',{minDate:'2026-01-01',maxDate:'2026-12-31'}],
    ['FILE_UPLOAD',{allowedMimeTypes:['application/pdf'],maxFiles:2}],
    ['RISK_RATING',{scale:['Low','Medium','High']}],
    ['MATURITY',{scale:['Initial','Managed','Optimized']}],
    ['COMPLIANCE_STATUS',{statuses:['Compliant','Partial','Non-compliant']}]
  ])('accepts valid %s constraints', (type, constraints) => {
    expect(validateQuestionConstraints(type,constraints)).toEqual(constraints);
  });

  it.each([
    ['MULTIPLE_CHOICE',{options:[]}],
    ['FREE_TEXT',{minLength:10,maxLength:2}],
    ['NUMERIC',{min:5,max:1}],
    ['DATE',{minDate:'not-a-date'}],
    ['FILE_UPLOAD',{maxFiles:0}],
    ['RISK_RATING',{}],
    ['MATURITY',{scale:[]}],
    ['COMPLIANCE_STATUS',{statuses:[]}],
    ['YES_NO',{options:['yes']}]
  ])('rejects invalid %s constraints', (type, constraints) => {
    expect(() => validateQuestionConstraints(type,constraints)).toThrow(AssessmentConflict);
  });

  it.each([
    ['YES_NO',{},true],['MULTIPLE_CHOICE',{options:['A','B']},'A'],['FREE_TEXT',{maxLength:5},'ok'],
    ['NUMERIC',{min:0,max:10,precision:1},2.5],['DATE',{},'2026-12-11'],['FILE_UPLOAD',{},['11111111-1111-4111-8111-111111111111']],
    ['RISK_RATING',{scale:['LOW','HIGH']},'LOW'],['MATURITY',{scale:['INITIAL','MANAGED']},'MANAGED'],['COMPLIANCE_STATUS',{statuses:['COMPLIANT','GAP']},'GAP']
  ])('validates a typed %s response', (type,constraints,value)=>expect(validateResponseValue(type,constraints,value)).toEqual(value));
});
