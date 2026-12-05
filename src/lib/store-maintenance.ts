import { databasePool } from "@/lib/database-client";
import { cleanupDatabase, ensureDatabaseSchema } from "@/lib/database-schema.mjs";
import { logServerError } from "@/lib/server-diagnostics";

const globalMaintenance = globalThis as typeof globalThis & {
  __queueArcadeMaintenanceTimer?: ReturnType<typeof setInterval>;
  __queueArcadeMaintenanceTask?: Promise<void>;
  __queueArcadeMaintenanceStatus?: {
    lastAttemptAt: number | null;
    lastSucceededAt: number | null;
    lastFailedAt: number | null;
  };
};

export function getStoreMaintenanceStatus() {
  return {
    ...(globalMaintenance.__queueArcadeMaintenanceStatus ?? {
      lastAttemptAt: null,
      lastSucceededAt: null,
      lastFailedAt: null,
    }),
  };
}

async function runStoreMaintenance() {
  const status = (globalMaintenance.__queueArcadeMaintenanceStatus ??= {
    lastAttemptAt: null,
    lastSucceededAt: null,
    lastFailedAt: null,
  });
  status.lastAttemptAt = Date.now();
  try {
    const sql = databasePool();
    await ensureDatabaseSchema(sql);
    await cleanupDatabase(sql);
    status.lastSucceededAt = Date.now();
  } catch (error) {
    status.lastFailedAt = Date.now();
    throw error;
  }
}

export function startStoreMaintenance() {
  if (globalMaintenance.__queueArcadeMaintenanceTimer) return;
  const run = () => {
    globalMaintenance.__queueArcadeMaintenanceTask ??= runStoreMaintenance()
      .catch((error) => {
        logServerError("storage.maintenance", error);
      })
      .finally(() => {
        globalMaintenance.__queueArcadeMaintenanceTask = undefined;
      });
  };
  run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  globalMaintenance.__queueArcadeMaintenanceTimer = timer;
}
