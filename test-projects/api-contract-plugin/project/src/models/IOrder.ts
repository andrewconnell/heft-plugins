import type { IOrderLine } from './IOrderLine';

export interface IOrder {
  id: string;
  status: 'new' | 'sent';
  created: string;
  comment?: string | null;
  lines: IOrderLine[];
}
