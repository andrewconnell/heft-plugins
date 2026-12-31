import { inert } from './stub';

// Nothing is logged. SPFx calculates with these results.
export = inert({
  _PerformanceLogger: inert({
    now: () => performance.now(),
    readFullEUPLBreakDown: () => ({}),
    getWebpartFlightsAndExperiments: () => '',
  }),
});
