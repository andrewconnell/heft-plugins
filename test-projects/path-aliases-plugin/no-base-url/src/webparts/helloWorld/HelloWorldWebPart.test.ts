import { settings } from '@settings';
import { items } from '@Store/Store';

it('finds aliases', () => {
  expect(items[0].title).toBe('upper: FROM THE STORE');
  expect(settings.label).toBe('from the settings');
});
