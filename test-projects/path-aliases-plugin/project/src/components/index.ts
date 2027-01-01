import styles from '@Components/Card.module.scss';

export const card = (text: string): string => `<div class="${styles.aliasCard}">${text}</div>`;
