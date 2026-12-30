import * as React from 'react';
import type { IHelloWorldProps } from './IHelloWorldProps';

// Loads two parts later. The names of their chunks look like hashes.
export default class HelloWorld extends React.Component<IHelloWorldProps, { text: string }> {
  public state: { text: string } = { text: '' };

  public componentDidMount(): void {
    Promise.all([
      import(/* webpackChunkName: 'part_0123456789abcdef0123' */ './first'),
      import(/* webpackChunkName: 'part_fedcba98765432100000' */ './second')
    ])
      .then(([{ first }, { second }]) => this.setState({ text: first + second }))
      .catch(() => this.setState({ text: 'Could not load the parts' }));
  }

  public render(): React.ReactElement<IHelloWorldProps> {
    return <section>{this.state.text}</section>;
  }
}
