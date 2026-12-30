import core = require('./odsp-core-bundle');
import inertModule = require('./inert');
import telemetry = require('./sp-telemetry');
import unpublishedModule = require('./unpublished');

type Any = any; // reason: the mocks answer for names that no type lists

describe('the inert mock', () => {
  const mock = inertModule as Any;

  it('answers every name with a function that does nothing', () => {
    expect(mock.isEcsFlightEnabled('x')).toBeUndefined();
    expect(mock.Features.isFeatureEnabled()).toBeUndefined();
    expect(mock.Some.deep.name()).toBeUndefined();
    expect(mock.Some).toBe(mock.Some);
  });

  it('can be constructed, extended and used as text', () => {
    const monitor = new mock.Monitor('name');
    expect(monitor.writeSuccess()).toBeUndefined();
    expect(`${mock.NAME}`).toBe('');
    class Child extends mock.Base {}
    expect(() => new Child()).not.toThrow();
  });

  it('works as an ES module, also when it is imported later', async () => {
    expect(mock.__esModule).toBe(true);
    await expect(Promise.resolve(mock)).resolves.toBe(mock);
  });
});

describe('the mock for everything else', () => {
  const mock = unpublishedModule as Any;

  it('can be imported, read and extended', async () => {
    expect(mock.__esModule).toBe(true);
    expect(typeof mock.getThumbnailProvider).toBe('function');
    expect(mock.Kind.Unknown).toBe(mock.Kind.Unknown);
    expect(mock.Kind.Unknown).not.toBe(mock.Kind.Other);
    expect(() => class extends mock.Base {}).not.toThrow();
    await expect(Promise.resolve(mock)).resolves.toBe(mock);
  });

  it('fails when it is used, and says what and what to do', () => {
    expect(() => mock.getThumbnailProvider()).toThrow(/"getThumbnailProvider".*not on npm.*Mock the SPFx module/);
    expect(() => mock.SafeHtml.clean('<b>')).toThrow(/"SafeHtml\.clean"/);
    expect(() => new mock.Thing()).toThrow(/"Thing"/);
    expect(() => `${mock.Kind.Unknown}`).toThrow(/"Kind\.Unknown/);
  });
});

describe('the mock for telemetry', () => {
  const mock = telemetry as Any;

  it('logs nothing, and gives the results that SPFx calculates with', () => {
    expect(mock._PerformanceLogger.markComponent('a', 'init')).toBeUndefined();
    expect(mock._PerformanceLogger.now()).toEqual(expect.any(Number));
    expect(Object.keys(mock._PerformanceLogger.readFullEUPLBreakDown())).toEqual([]);
    expect(() => new mock._QosMonitor('x').writeUnexpectedFailure('tag', new Error('x'))).not.toThrow();
  });
});

describe('the mock for the core bundle', () => {
  const mock = core as Any;

  it('has the error class that SPFx throws', () => {
    const inner = new Error('inner');
    const error = new mock.CustomError({ message: 'outer', innerError: inner });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(mock.CustomError);
    expect(error.message).toBe('outer');
    expect(error.innerError).toBe(inner);
    expect(new mock.CustomError('text').message).toBe('text');
    expect(mock.getErrorMessage(error)).toBe('outer');
    expect(mock.getErrorMessage('text')).toBe('text');
    expect(mock.markPrivacyData('text', 'safe')).toBe('text');
  });

  it('has no experiments, and fails for the rest', () => {
    expect(mock.__esModule).toBe(true);
    expect(mock.getVariantAndLogExposure(1)).toBeUndefined();
    expect(mock._getVariantWithoutLogging(1)).toBeUndefined();
    expect(() => mock.somethingElse()).toThrow(/"somethingElse"/);
  });
});
