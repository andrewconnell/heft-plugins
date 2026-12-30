import '@testing-library/jest-dom';
import * as React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { startWebPart } from '../../test/startWebPart';
import HelloWorld from './components/HelloWorld';
import HelloWorldWebPart from './HelloWorldWebPart';

describe('a web part with React', () => {
  it('renders its component with the page context', async () => {
    const webPart = new HelloWorldWebPart();
    const element = await startWebPart(webPart, { description: 'my text' });
    document.body.appendChild(element);
    act(() => webPart.render());

    expect(within(element).getByRole('heading', { name: 'Well done, Ada!' })).toBeInTheDocument();
    expect(within(element).getByText('my text')).toBeVisible();
    act(() => webPart.dispose());
    expect(element).toBeEmptyDOMElement();
  });

  it('renders the component alone, with its styles and image', () => {
    // SPFx 1.22 needs hasTeamsContext, and 1.24 does not have it
    const props = { description: 'my text', isDarkTheme: true, environmentMessage: 'here', hasTeamsContext: false, userDisplayName: 'Grace' };
    const { container } = render(<HelloWorld {...props} />);
    expect(screen.getByText('here')).toBeInTheDocument();
    expect(container.querySelector('section')).toHaveClass('helloWorld');
    expect(container.querySelector('img')).toHaveAttribute('src', expect.stringContaining('welcome-dark.png'));
  });

  it('starts each test with an empty page', () => {
    expect(document.querySelector('section')).toBeNull();
  });
});
