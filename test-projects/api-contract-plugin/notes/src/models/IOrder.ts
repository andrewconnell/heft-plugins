import type { IOrderLine } from './IOrderLine';

export interface IOrder {
  id: string;
  selected?: boolean;
  status: 'new' | 'sent';
  created: any;
  comment?: string | null;
  lines: IOrderLine[];
}
