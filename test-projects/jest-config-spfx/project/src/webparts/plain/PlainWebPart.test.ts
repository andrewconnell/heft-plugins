import * as strings from 'PlainWebPartStrings';
import { startWebPart } from '../../test/startWebPart';
import PlainWebPart from './PlainWebPart';
import styles from './PlainWebPart.module.scss';

describe('a web part without a framework', () => {
  it('renders its properties, the page context, strings and styles', async () => {
    const webPart = new PlainWebPart();
    const element = await startWebPart(webPart, { description: 'my text' });
    webPart.render();

    expect(element.querySelector('h2')!.textContent).toBe('Well done, Ada!');
    expect(element.querySelector('strong')!.textContent).toBe('my text');
    expect(element.textContent).toContain('The app is running on SharePoint page');
    expect(element.querySelector('section')!.className).toBe('plain');
    expect(styles.links).toBe('links');
  });

  it('has a property pane with the real strings and fields', () => {
    // eslint-disable-next-line dot-notation
    const { pages } = new PlainWebPart()['getPropertyPaneConfiguration']();
    expect(pages[0].header!.description).toBe('Description');
    expect(pages[0].groups[0]).toMatchObject({
      groupName: strings.BasicGroupName,
      groupFields: [{ targetProperty: 'description', properties: { label: 'Description Field' } }]
    });
    expect(strings.BasicGroupName).toBe('Group Name');
  });
});
