import { disconnectDatabase, prisma } from "@applyflow/database";
import { env } from "../src/config/env.js";
import { repairUserProfileRecords } from "../src/modules/profile/profileRepair.js";
import { prismaProfileRepository } from "../src/repositories/prisma.repositories.js";
import { localDiskResumeStorage } from "../src/utils/fileStorage.js";

async function main() {
  const dbUrl = env.DATABASE_URL ?? "";
  if (!dbUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }
  if (/neon\.tech/i.test(dbUrl)) {
    throw new Error("Refusing to run automatic repair script against a remote Neon URL.");
  }

  const targetUserId = process.argv[2]?.trim();
  const users = targetUserId
    ? await prisma.user.findMany({ where: { id: targetUserId }, select: { id: true } })
    : await prisma.user.findMany({ select: { id: true } });

  console.log(`Inspecting ${users.length} local user(s) for misclassified profile records...`);

  for (const user of users) {
    const report = await repairUserProfileRecords(
      user.id,
      prismaProfileRepository,
      localDiskResumeStorage,
    );
    console.log(
      JSON.stringify({
        userId: user.id,
        ...report,
      }),
    );
  }
}

main()
  .catch((error) => {
    console.error("Repair failed:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
