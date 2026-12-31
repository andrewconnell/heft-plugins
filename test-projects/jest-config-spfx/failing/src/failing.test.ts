import { startWebPart } from './test/startWebPart';
import PlainWebPart from './webparts/plain/PlainWebPart';

it('renders another name', async () => {
  const webPart = new PlainWebPart();
  const element = await startWebPart(webPart, { description: '' });
  webPart.render();
  expect(element.querySelector('h2')!.textContent).toBe('Well done, Grace!');
});
