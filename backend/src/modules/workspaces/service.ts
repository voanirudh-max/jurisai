import { desc, eq } from "drizzle-orm";
import { withUserContext } from "../../db/index.js";
import { organizationMemberships, organizations } from "../../db/schema.js";

export async function listWorkspacesForUser(userSubject: string) {
  return withUserContext(userSubject, (tx) =>
    tx
      .select({
        id: organizations.id,
        name: organizations.name,
        role: organizationMemberships.role,
        createdAt: organizations.createdAt,
      })
      .from(organizationMemberships)
      .innerJoin(
        organizations,
        eq(organizations.id, organizationMemberships.organizationId),
      )
      .where(eq(organizationMemberships.userSubject, userSubject))
      .orderBy(desc(organizations.createdAt)),
  );
}

export async function createWorkspaceForUser(
  userSubject: string,
  name: string,
) {
  return withUserContext(userSubject, async (tx) => {
    const [created] = await tx
      .insert(organizations)
      .values({
        name,
        createdBySubject: userSubject,
      })
      .returning({
        id: organizations.id,
        name: organizations.name,
        createdAt: organizations.createdAt,
      });
    if (!created) throw new Error("Workspace insert returned no row");

    await tx.insert(organizationMemberships).values({
      organizationId: created.id,
      userSubject,
      role: "owner",
    });
    return { ...created, role: "owner" as const };
  });
}
