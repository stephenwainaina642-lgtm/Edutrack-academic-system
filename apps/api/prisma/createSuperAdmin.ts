/**
 * Creates (or resets) a platform administrator without loading any demo data.
 *
 *   SUPERADMIN_EMAIL=you@example.com SUPERADMIN_PASSWORD='a long password' npm run create-superadmin -w apps/api
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!email || !password) throw new Error("Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD");
  if (password.length < 12) throw new Error("Use a password of at least 12 characters");
  // Used at server start-up: create the account the first time only, never overwrite it on later restarts.
  if (process.env.SUPERADMIN_ONLY_IF_MISSING === "1" && (await prisma.user.findUnique({ where: { email } }))) {
    console.log(`Platform administrator ${email} already exists; leaving it unchanged.`);
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.role !== "SUPER_ADMIN") throw new Error("That email belongs to a school user");
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, active: true, mustChangePassword: false },
    create: { email, passwordHash, firstName: "Platform", lastName: "Admin", role: "SUPER_ADMIN" },
  });
  console.log(`Platform administrator ready: ${email}`);
}

main().finally(() => prisma.$disconnect());
