import * as React from 'react';
import type { IHelloWorldProps } from './IHelloWorldProps';
import * as libraries from './libraries';
import styles from './Plain.scss';
import './Global.scss';

export default class HelloWorld extends React.Component<IHelloWorldProps> {
  public render(): React.ReactElement<IHelloWorldProps> {
    return <section className={styles.box}>{Object.keys(libraries).join()}</section>;
  }
}
