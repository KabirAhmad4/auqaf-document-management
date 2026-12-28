import type { Tx } from "./prisma";
import { karachiYear } from "./time";

const PREFIX = { DOC: "AQR", SUB: "SUB", SIG: "SIG" } as const;
export type CounterKind = keyof typeof PREFIX;

/** Atomic, gap-free per-year counter. Row is locked by the upsert for the transaction. */
export async function nextId(tx: Tx, kind: CounterKind): Promise<string> {
  const year = karachiYear();
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO counters (kind, year, value) VALUES (${kind}, ${year}, 1)
    ON CONFLICT (kind, year) DO UPDATE SET value = counters.value + 1
    RETURNING value`;
  return `${PREFIX[kind]}-${year}-${String(rows[0].value).padStart(6, "0")}`;
}
