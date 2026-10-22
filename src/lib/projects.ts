/**
 * What can be recorded against a site project, and which fields each kind of
 * entry needs. Costs with a quantity and a rate are priced automatically
 * (workers × daily wage, litres × price, hours × rate, trips × rate).
 */
export type EntryType = {
  label: string;
  group: "cost" | "production" | "money" | "note";
  /** Label for the quantity field; absent when the entry has no quantity. */
  qty?: string;
  units?: string[];
  rate?: string;
  /** The amount is typed directly (food, other costs, payments, sale value). */
  amount?: string;
  mineral?: boolean;
  party?: string;
  hint: string;
};

export const ENTRY_TYPES: Record<string, EntryType> = {
  labour: { label: "Labour", group: "cost", qty: "Workers", units: ["workers"], rate: "Daily wage per worker (PKR)", party: "Crew / contractor", hint: "Workers on site today and their daily wage." },
  machinery: { label: "Machinery", group: "cost", qty: "Hours or days", units: ["hours", "days"], rate: "Rate (PKR)", party: "Machine / owner", hint: "Excavator, compressor, drill: time worked and the hire rate." },
  fuel: { label: "Fuel", group: "cost", qty: "Litres", units: ["litres"], rate: "Price per litre (PKR)", party: "Pump / supplier", hint: "Diesel or petrol bought for machines and vehicles." },
  transport: { label: "Transport", group: "cost", qty: "Trips", units: ["trips"], rate: "Rate per trip (PKR)", party: "Vehicle / transporter", hint: "Vehicle trips for people, supplies or material." },
  food: { label: "Food & beverages", group: "cost", amount: "Amount (PKR)", party: "Supplier", hint: "Meals, tea and water for the site." },
  other_cost: { label: "Other expense", group: "cost", amount: "Amount (PKR)", party: "Paid to", hint: "Tools, explosives, rent, repairs and anything else." },
  extraction: { label: "Mineral extracted", group: "production", qty: "Quantity", units: ["kg", "ton"], mineral: true, hint: "What came out of the ground today." },
  dispatch: { label: "Material dispatched", group: "production", qty: "Quantity", units: ["kg", "ton"], mineral: true, amount: "Sale value (PKR, optional)", party: "Buyer / destination, vehicle no.", hint: "Material that left the site." },
  payment_out: { label: "Payment made", group: "money", amount: "Amount (PKR)", party: "Paid to", hint: "Wages paid, supplier and transporter payments." },
  payment_in: { label: "Payment received", group: "money", amount: "Amount (PKR)", party: "Received from", hint: "Money received for dispatched material." },
  note: { label: "Progress note", group: "note", hint: "What happened on site: work done, problems, visits." },
};

export const COST_TYPES = Object.entries(ENTRY_TYPES).filter(([, t]) => t.group === "cost").map(([k]) => k);

export const PROJECT_STATUS: Record<string, string> = {
  planning: "Planning",
  active: "Active",
  paused: "Paused",
  closed: "Closed",
};

/** Kilograms from a quantity in kg or tonnes. */
export const toKg = (qty: number, unit: string | null) => (unit === "ton" ? qty * 1000 : qty);

/** "850 kg" or "12.4 t". */
export const formatWeight = (kg: number) =>
  Math.abs(kg) >= 1000 ? `${(kg / 1000).toLocaleString("en-PK", { maximumFractionDigits: 2 })} t` : `${Math.round(kg).toLocaleString("en-PK")} kg`;

/** "PKR 1,250,000". */
export const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;
