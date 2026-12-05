import { currentUser, fail } from "@/lib/access";

export async function GET() {
  const user = await currentUser();
  return user ? Response.json({ user }, { headers: { "Cache-Control": "no-store" } }) : fail(401, "Sign in first");
}
