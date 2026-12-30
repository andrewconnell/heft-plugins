import { names } from './test/telemetryMock';

interface ITelemetry {
  _QosMonitor: new (name: string) => unknown;
}

it('uses the mock of the project, and keeps the others', () => {
  const telemetry = jest.requireActual<ITelemetry>('@msinternal/sp-telemetry');
  expect(new telemetry._QosMonitor('from a test')).toBeDefined();
  expect(names).toEqual(['from a test']);

  const flights = jest.requireActual<{ isEcsFlightEnabled(): unknown }>('@msinternal/ecs-flight');
  expect(flights.isEcsFlightEnabled()).toBeUndefined();
});
