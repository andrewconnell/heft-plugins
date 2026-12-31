// Adds the matchers of Testing Library, such as toBeInTheDocument.
try {
  require('@testing-library/jest-dom');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
  throw new Error(
    '@andrewconnell/jest-config-spfx/lib/react.json needs Testing Library, and could not load @testing-library/jest-dom. ' +
      `Install it with @testing-library/react, or extend @andrewconnell/jest-config-spfx. ${(error as Error).message}`
  );
}
