export const rupiah = (n: number | string | null | undefined) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n ?? 0));

export const gram = (n: number | string | null | undefined) =>
  `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 }).format(Number(n ?? 0))} g`;
