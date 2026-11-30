import { ApiError, handle, json, readContext } from "@/lib/http/api";

export const GET = handle(async (req) => {
  const id = await readContext(req);
  if (id.kind !== "user") throw new ApiError(401, "unauthenticated", "Not signed in.");
  return json({ userId: id.userId, roles: id.roles });
});
