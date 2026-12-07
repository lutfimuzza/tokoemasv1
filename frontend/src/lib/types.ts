export type ItemStatus = "READY" | "CUCI_POLES" | "LEBUR";

export interface Item {
  id: string;
  code: string;
  series: string;
  image?: string | null;
  weight: string;
  stock: number;
  totalWeight: string;
  status: ItemStatus;
  itemType: { id: string; code: string; name: string };
  purity: { id: string; code: string; percent: string; sellPrice: string; laborPerGram?: string };
}

export interface Option {
  id: string;
  code?: string;
  name: string;
  type?: string;
  isMember?: boolean;
  percent?: string;
  sellPrice?: string;
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  READY: "Ready (Etalase)",
  CUCI_POLES: "Cuci / Poles",
  LEBUR: "Lebur",
};
