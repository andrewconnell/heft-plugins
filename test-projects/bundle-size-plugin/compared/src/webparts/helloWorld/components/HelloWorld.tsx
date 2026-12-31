import * as React from 'react';
import type { IHelloWorldProps } from './IHelloWorldProps';

// Loads a part of the code later, so that webpack writes a chunk.
export default class HelloWorld extends React.Component<IHelloWorldProps, { text: string }> {
  public state: { text: string } = { text: '' };

  public componentDidMount(): void {
    import(/* webpackChunkName: 'greeting' */ './greeting')
      .then(({ greeting }) => this.setState({ text: greeting }))
      .catch(() => this.setState({ text: 'Could not load the greeting' }));
  }

  public render(): React.ReactElement<IHelloWorldProps> {
    return <section>{this.state.text}</section>;
  }
}
