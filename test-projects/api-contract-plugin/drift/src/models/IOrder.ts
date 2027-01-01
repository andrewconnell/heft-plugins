import type { IOrderLine } from './IOrderLine';

export interface IOrder {
  id: string;
  customer: string;
  status: 'new';
  created: Date;
  lines: IOrderLine[];
}
