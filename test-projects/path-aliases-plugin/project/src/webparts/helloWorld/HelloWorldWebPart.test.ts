import * as strings from 'HelloWorldWebPartStrings';
import { card } from '@Components/index';
import { settings } from '@settings';
import { items } from '@Store/Store';
import HelloWorldWebPart from '@Webparts/helloWorld/HelloWorldWebPart';

it('finds aliases, styles and localized strings', () => {
  expect(items[0].title).toBe('upper: FROM THE STORE');
  expect(card('x')).toBe('<div class="aliasCard">x</div>');
  expect(settings.label).toBe('from the settings');
  expect(strings.PropertyPaneDescription).toBe('Description');
  expect(typeof HelloWorldWebPart).toBe('function');
});
